// El sistema completo en un solo HTML para mostrarlo: mismas pantallas, con los datos en memoria (simulado.js).
import { crearSimulado } from './simulado.js';
import { proveedorFalso, secretoDemo, NEGOCIO_DEMO } from './proveedor.js';
import { crearEmisor } from '../supabase/functions/comprobante/emitir.js';

const SEMILLA = JSON.parse(document.getElementById('semilla').textContent);
const CARTA = JSON.parse(document.getElementById('carta-html').textContent);
const sim = crearSimulado(SEMILLA);
const PERFILES = [['mesero', 'Mozo'], ['cocina', 'Cocina'], ['caja', 'Caja'], ['admin', 'Admin<span>istrador</span>']];
const idDe = (u) => SEMILLA.usuarios.find((x) => x.usuario === u).id;
const emisor = crearEmisor({ rpc: async (nombre, args) => sim.servicio(nombre, args), pedir: proveedorFalso(), secreto: secretoDemo });
window.DEMO = true; // lo impreso sale marcado como demostración
let sesion = null;
// Cuentas de mentira, solo de este archivo: cada persona con su usuario y su contraseña.
const cuentas = new Map(SEMILLA.usuarios.map((u) => [u.usuario, { id: u.id, clave: `demo-${u.usuario}` }]));

if (!crypto.randomUUID) crypto.randomUUID = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
addEventListener('offline', (e) => e.stopImmediatePropagation()); // aquí no hace falta internet

const responder = async (fn) => {
  try { return { data: fn(), error: null }; } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
};
window.supabase = { createClient: () => ({
  auth: {
    signInWithPassword: async ({ email, password }) => {
      const u = cuentas.get(email.split('@')[0]);
      if (!u || u.clave !== password) return { error: new Error('Invalid login') };
      sesion = u.id;
      setTimeout(marcar);
      return { error: null };
    },
    getSession: async () => ({ data: { session: null } }),
    signOut: async () => { sesion = null; marcar(); return {}; },
  },
  rpc: (nombre, args) => responder(() => sim.llamar(sesion, nombre, args)),
  functions: { invoke: async (nombre, { body }) => {
    if (nombre === 'comprobante') return { data: await emisor[body.accion](body.id, body.confirmado).catch((e) => ({ ok: false, mensaje: e.message })), error: null };
    if (nombre === 'consulta-documento') return { data: { ok: false, mensaje: 'En la demostración no se buscan documentos. Escribe los datos a mano.' }, error: null };
    const { error } = await responder(() => {
      if (!(body.clave?.length >= 8 && body.clave.length <= 72)) throw Object.assign(new Error('La contraseña debe tener entre 8 y 72 caracteres.'), { code: 'P0001' });
      if (body.accion === 'crear') { const { id, usuario } = sim.crearUsuario(body); cuentas.set(usuario, { id, clave: body.clave }); }
      else [...cuentas.values()].find((c) => c.id === body.id).clave = body.clave;
    });
    return { data: error ? { error: error.message } : { ok: true }, error: null };
  } },
  channel: () => {
    const canal = { on: (_, __, fn) => { canal.fn = fn; return canal; }, subscribe: (fn) => { canal.baja = sim.escuchar(() => setTimeout(canal.fn)); setTimeout(() => fn('SUBSCRIBED')); return canal; } };
    return canal;
  },
  removeChannel: (c) => c.baja(),
}) };

// ---------- Un día de trabajo de ejemplo ----------
(() => {
  const limaMin = Math.floor(((Date.now() - 5 * 3600_000) % 86_400_000) / 60_000);
  const hace = (m) => sim.haceMinutos(Math.min(m, Math.max(0, limaMin - 1))); // que todo sea de hoy
  const [mozo, cocina, caja] = ['mesero', 'cocina', 'caja'].map(idDe);
  const ana = idDe('ana');
  const carta = sim.llamar(mozo, 'carta');
  const it = (cat, nombre, cantidad = 1, cambios = [], nota = '') => {
    const c = carta.categorias.find((x) => x.nombre === cat);
    const opciones = c.grupos.flatMap((id) => {
      const todas = carta.opciones.filter((o) => o.grupo_id === id);
      const si = todas.filter((o) => cambios.includes(o.nombre));
      return si.length || carta.grupos.find((g) => g.id === id).tipo === 'varias' ? si : todas.slice(0, 1);
    }).map((o) => o.id);
    return { producto_id: carta.productos.find((x) => x.categoria_id === c.id && x.nombre === nombre).id, cantidad, opciones, nota };
  };
  const pedir = (m, quien, d, ...items) => { hace(m); return sim.llamar(quien, 'enviar_pedido', { p: { clave: crypto.randomUUID(), ...d, items } }); };
  const pasar = (m, c, p_estado) => { hace(m); sim.llamar(p_estado === 'entregado' ? mozo : cocina, 'avanzar_items', { p_ids: c.items.map((i) => i.id), p_estado }); };
  const agotar = (quien, cat, nombre, p_estado) => sim.llamar(quien, 'marcar_agotado', { p_id: it(cat, nombre).producto_id, p_estado });
  sim.llamar(idDe('admin'), 'guardar_facturacion', { p: NEGOCIO_DEMO });
  sim.haceMinutos(1440); // ayer
  agotar(cocina, 'Jugos', 'Fresa', 'hoy');
  agotar(cocina, 'Desayunos', 'Pango paiche', 'hoy');
  agotar(cocina, 'Frappes', 'Arándanos', 'indefinido');
  hace(300);
  sim.llamar(caja, 'abrir_caja', { p_inicial: 5000 });
  [
    [['efectivo'], it('Jugos', 'Surtido', 2), it('Desayunos', 'Tacacho con cecina', 2)],
    [['yape'], it('Frappes', 'Fresa', 2), it('Sándwich', 'Pollo', 2)],
    [['efectivo'], it('Desayunos', 'Pango paiche'), it('Refrescos', 'Cocona', 2)],
    [['plin'], it('Jugos', 'Papaya con leche', 2), it('Hamburguesas', 'Carne', 2)],
    [['yape'], it('Frappes', 'Oreo'), it('Frappes', 'Fresa'), it('Jugos', 'Surtido')],
    [['tarjeta'], it('Desayunos', 'Chicharrón', 3), it('Calientes', 'Café con leche', 3)],
  ].forEach(([[metodo], ...items], i) => {
    const m = 270 - i * 36;
    const c = pedir(m, i % 3 ? mozo : caja, i % 2 ? { cliente: '' } : { mesa: `Mesa ${i + 1}` }, ...items);
    pasar(m - 5 - (i % 3), c, 'listo');
    pasar(m - 9, c, 'entregado');
    hace(m - 25);
    sim.llamar(caja, 'cobrar', { p_id: c.id, p_total: c.total, p_pagos: [{ metodo, monto: c.total }] });
  });
  hace(60);
  sim.llamar(caja, 'mover_caja', { p_tipo: 'gasto', p_monto: 1200, p_motivo: 'Compra de hielo' });
  const cuenta = pedir(34, mozo, { mesa: 'Mesa 6' }, it('Frappes', 'Oreo', 2), it('Jugos', 'Naranja'));
  pasar(28, cuenta, 'listo');
  pasar(27, cuenta, 'entregado');
  hace(1);
  sim.llamar(mozo, 'pedir_cuenta', { p_id: cuenta.id });
  pedir(11, mozo, { mesa: 'Mesa 1' }, it('Jugos', 'Papaya con leche', 2, ['Sin azúcar', 'Helado'], 'Bien espeso'), it('Desayunos', 'Tacacho con cecina'));
  sim.llamar(cocina, 'marcar_agotado', { p_id: it('Refrescos', 'Maracuyá').producto_id, p_estado: 'hay', p_quedan: 5 });
  const mesa1 = sim.llamar(ana, 'tablero').comandas.find((c) => c.mesa === 'Mesa 1');
  pedir(4, ana, { comanda_id: mesa1.id }, it('Calientes', 'Café con leche', 2), { ...it('Sándwich', 'Pollo'), llevar: true });
  const listo = pedir(9, mozo, { mesa: 'Mesa 5' }, it('Desayunos', 'Juane con 1 huevo', 2), it('Calientes', 'Café', 2));
  pasar(2, listo, 'listo');
  pedir(6, mozo, { mesa: 'Mesa 3' }, it('Refrescos', 'Cocona'), it('Hamburguesas', 'Pollo', 2, ['Sin mayonesa']));
  pedir(2, caja, { cliente: 'Rosa' }, it('Jugos', 'Surtido', 1, ['Poca azúcar']), it('Sándwich', 'Choripán'));
  sim.haceMinutos(0);
})();

// ---------- Selector de usuario ----------
const barra = document.getElementById('demo');
barra.innerHTML = `<b>Demostración</b><div role="group" aria-label="Ver como">${PERFILES.map(([u, n]) => `<button data-u="${u}">${n}<i hidden></i></button>`).join('')}<button data-u="cliente">Carta<span> del cliente</span></button></div>`;
const visor = document.getElementById('visor');

function marcar() {
  const activo = !visor.hidden ? 'cliente' : PERFILES.find(([u]) => idDe(u) === sesion)?.[0];
  barra.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.u === activo)));
}
// Cuántos pedidos esperan a cada uno: se ve cómo el trabajo pasa de una pantalla a otra.
function contar() {
  const { comandas } = sim.llamar(idDe('admin'), 'tablero');
  const con = (...e) => comandas.filter((c) => c.items.some((i) => e.includes(i.estado))).length;
  const n = { mesero: con('listo'), cocina: con('pendiente', 'preparando'), caja: comandas.filter((c) => c.pide_cuenta).length };
  for (const [u, v] of Object.entries(n)) { const i = barra.querySelector(`[data-u=${u}] i`); i.textContent = v; i.hidden = !v; }
}
sim.escuchar(contar);
contar();

const { entrar } = await import('../public/js/app.js');

async function verComo(u) {
  document.querySelectorAll('dialog').forEach((d) => d.close());
  visor.hidden = u !== 'cliente';
  if (u === 'cliente') {
    const datos = JSON.stringify(sim.llamar(null, 'carta_publica')).replace(/</g, '\\u003c');
    visor.querySelector('iframe').srcdoc = CARTA.replace('/*DATOS*/', () => `window.CARTA=${datos};`).replace('/*ESTILOS*/', () => document.getElementById('marca').textContent);
  } else {
    visor.querySelector('iframe').srcdoc = '';
    sesion = idDe(u);
    await entrar();
  }
  marcar();
  scrollTo(0, 0);
}
barra.onclick = (e) => { const b = e.target.closest('button'); if (b) verComo(b.dataset.u); };
document.addEventListener('click', (e) => { if (e.target.closest('.qr-vista a')) { e.preventDefault(); verComo('cliente'); } });

// En la entrada se ven las cuentas de ejemplo; un toque las llena.
function accesos() {
  const f = document.querySelector('.entrada form');
  if (!f || f.dataset.listo) return;
  f.dataset.listo = '1';
  const { usuarios } = sim.llamar(idDe('admin'), 'ver_admin');
  const ROL = { admin: 'Administrador', caja: 'Caja', cocina: 'Cocina', mesero: 'Mozo' };
  const llenar = (u) => { f.usuario.value = u; f.clave.value = cuentas.get(u).clave; f.querySelectorAll('[data-entrar]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.entrar === u))); };
  f.insertAdjacentHTML('beforeend', `<div class="elige"><p>Cuentas de ejemplo, solo en esta demostración. Toca una para llenarla.</p><div class="cuentas"></div></div>`);
  f.querySelector('.cuentas').append(...usuarios.filter((u) => u.activo).map((u) => {
    const b = Object.assign(document.createElement('button'), { type: 'button' });
    b.dataset.entrar = u.usuario;
    for (const [etiqueta, texto] of [['b', u.nombre === ROL[u.rol] ? u.nombre : `${u.nombre} · ${ROL[u.rol]}`], ['span', `Usuario: ${u.usuario}`], ['span', `Contraseña: ${cuentas.get(u.usuario).clave}`]]) b.append(Object.assign(document.createElement(etiqueta), { textContent: texto }));
    return b;
  }));
  f.addEventListener('click', (e) => { const b = e.target.closest('[data-entrar]'); if (b) llenar(b.dataset.entrar); });
}
new MutationObserver(accesos).observe(document.getElementById('app'), { childList: true });
accesos();
marcar();
