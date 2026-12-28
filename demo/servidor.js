// Demo local: la misma web y el mismo SQL, sin crear nada en Supabase. Los datos se borran al cerrar.
// Usuarios: admin, caja, cocina, mesero, ana. Contraseña de cada uno: demo-usuario (demo-caja). Solo escucha en esta PC.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { crearBase, crearUsuario, guardarFoto, llamar, servicio, EQUIPO } from './base.js';
import { proveedorFalso, secretoDemo, NEGOCIO_DEMO } from './proveedor.js';
import { crearEmisor } from '../supabase/functions/comprobante/emitir.js';

const PUERTO = Number(process.env.PORT) || 3000;
const PUBLICO = join(import.meta.dirname, '..', 'public');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const CONFIG = "export const SUPABASE_URL = location.origin + '/demo'; export const SUPABASE_KEY = 'demo'; export const DOMINIO = 'demo.invalid';";

const db = await crearBase();
await llamar(db, EQUIPO[0].id, 'guardar_facturacion', { p: NEGOCIO_DEMO });
const emisor = crearEmisor({ rpc: (nombre, args) => servicio(db, nombre, args), pedir: proveedorFalso(), secreto: secretoDemo });
const fotos = new Map(); // las que se suben en esta demo
const pantallas = new Set();
const avisar = () => pantallas.forEach((p) => p.write('data: 1\n\n'));
const claves = new Map((await db.query('select id, usuario from public.perfiles')).rows.map((u) => [u.id, `demo-${u.usuario}`]));
// Las mismas cabeceras de seguridad que usará Cloudflare.
const cabeceras = Object.fromEntries((await readFile(join(PUBLICO, '_headers'), 'utf8')).split(/\r?\n\r?\n/)[0].split(/\r?\n/).slice(1).filter((l) => l.trim())
  .map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));

const acciones = {
  async entrar({ email, password }) {
    const { rows } = await db.query('select id from auth.users where email = $1', [email]);
    if (!rows.length || password !== claves.get(rows[0].id)) throw new Error('Invalid login credentials');
    return rows[0].id;
  },
  async rpc({ yo, nombre, args }) {
    const antes = (await db.query('select n from public.pulso')).rows[0].n;
    const r = await llamar(db, yo, nombre, args);
    if ((await db.query('select n from public.pulso')).rows[0].n !== antes) avisar();
    return r;
  },
  async equipo({ yo, accion, id = randomUUID(), clave, nombre, usuario, rol }) {
    if ((await llamar(db, yo, 'yo'))?.rol !== 'admin') return { error: 'Solo el administrador puede hacer eso.' };
    if (!(clave?.length >= 8 && clave.length <= 72)) return { error: 'La contraseña debe tener entre 8 y 72 caracteres.' };
    if (accion === 'crear') await crearUsuario(db, id, nombre, usuario.trim().toLowerCase(), rol);
    claves.set(id, clave);
    return { ok: true };
  },
  async comprobante({ yo, accion, id, confirmado }) {
    if (!['caja', 'admin'].includes((await llamar(db, yo, 'yo'))?.rol)) return { ok: false, mensaje: 'Tu usuario no tiene permiso para eso.' };
    try { return await emisor[accion](id, confirmado); } catch (e) { return { ok: false, mensaje: e.message }; } finally { avisar(); }
  },
  'consulta-documento': async () => ({ ok: false, mensaje: 'En la demostración no se buscan documentos. Escribe los datos a mano.' }),
};

createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://local');
  try {
    if (pathname === '/demo/eventos') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      res.write(': hola\n\n');
      pantallas.add(res);
      return res.on('close', () => pantallas.delete(res));
    }
    const accion = /^\/demo\/(entrar|rpc|equipo|comprobante|consulta-documento)$/.exec(pathname)?.[1];
    if (accion && req.method === 'POST') {
      let cuerpo = '';
      for await (const parte of req) cuerpo += parte;
      let r;
      try { r = { data: await acciones[accion](JSON.parse(cuerpo)), error: null }; }
      catch (e) { r = { data: null, error: { message: e.message, code: e.code } }; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(r));
    }
    if (pathname === '/demo/rest/v1/rpc/carta_publica') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(await llamar(db, null, 'carta_publica')));
    }
    const subida = /^\/demo\/subir\/([\w.-]+)$/.exec(pathname)?.[1];
    if (subida && req.method === 'POST') {
      try { await guardarFoto(db, searchParams.get('yo'), subida); } catch (e) { return res.writeHead(403).end(e.message); }
      const partes = [];
      for await (const parte of req) partes.push(parte);
      fotos.set(subida, Buffer.concat(partes));
      return res.writeHead(200).end();
    }
    const foto = fotos.get(pathname.replace('/demo/storage/v1/object/public/fotos/', ''));
    if (foto) return res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(foto);
    let datos;
    let ruta = normalize(join(PUBLICO, { '/': 'index.html', '/carta': 'carta.html' }[pathname] ?? pathname));
    if (pathname === '/js/config.js') datos = CONFIG;
    if (pathname === '/vendor/supabase.js') ruta = join(import.meta.dirname, 'cliente.js');
    else if (!ruta.startsWith(PUBLICO + sep)) throw new Error('fuera');
    datos ??= await readFile(ruta);
    res.writeHead(200, { ...cabeceras, 'Content-Type': TIPOS[extname(ruta)] ?? 'text/plain' });
    res.end(datos);
  } catch {
    res.writeHead(404).end('No existe');
  }
}).listen(PUERTO, '127.0.0.1', () => console.log(`Demo en http://localhost:${PUERTO}`));
