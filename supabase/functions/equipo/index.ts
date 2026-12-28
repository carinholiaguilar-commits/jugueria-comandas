// Crea cuentas del equipo y cambia contraseñas. Solo la puede usar un administrador activo.
// Se despliega con "Verify JWT" apagado: ese control es para las claves antiguas; el permiso se revisa abajo, con el rol de quien llama.
// No necesita secretos propios: Supabase ya le entrega sus claves.
import { createClient } from 'npm:@supabase/supabase-js@2';

// Claves que Supabase entrega solo a sus funciones: las nuevas y, si el proyecto es antiguo, las de antes.
const llave = (nuevas: string, antigua: string): string => JSON.parse(Deno.env.get(nuevas) || '{}').default ?? Deno.env.get(antigua)!;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const ROLES = ['mesero', 'cocina', 'caja', 'admin'];

class Aviso extends Error {}
const exigir = (condicion: unknown, mensaje: string) => { if (!condicion) throw new Aviso(mensaje); };
// Siempre 200 con { error }: así la web muestra el mensaje tal cual.
const responder = (datos: unknown) => new Response(JSON.stringify(datos), { headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const quienLlama = createClient(url, llave('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: yo } = await quienLlama.rpc('yo');
    exigir(yo?.rol === 'admin', 'Solo el administrador puede hacer eso.');

    const d = await req.json().catch(() => ({}));
    const clave = String(d.clave ?? '');
    exigir(clave.length >= 8 && clave.length <= 72, 'La contraseña debe tener entre 8 y 72 caracteres.');
    const admin = createClient(url, llave('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

    if (d.accion === 'clave') {
      const { data: perfil } = await admin.from('perfiles').select('id').eq('id', String(d.id)).maybeSingle();
      exigir(perfil, 'Ese usuario no existe.');
      const { error } = await admin.auth.admin.updateUserById(perfil!.id, { password: clave });
      exigir(!error, 'No se pudo cambiar la contraseña. Prueba con una más segura.');
      return responder({ ok: true });
    }

    exigir(d.accion === 'crear', 'Acción no válida.');
    const usuario = String(d.usuario ?? '').trim().toLowerCase();
    const nombre = String(d.nombre ?? '').trim();
    exigir(/^[a-z0-9._-]{3,20}$/.test(usuario), 'El usuario lleva de 3 a 20 letras o números, sin espacios ni tildes.');
    exigir(nombre.length >= 1 && nombre.length <= 40, 'Escribe un nombre de hasta 40 caracteres.');
    exigir(ROLES.includes(d.rol), 'Rol no válido.');
    const { data: repetido } = await admin.from('perfiles').select('id').eq('usuario', usuario).maybeSingle();
    exigir(!repetido, 'Ese usuario ya existe.');

    // Correo interno que no existe: el equipo entra solo con su usuario. Debe coincidir con DOMINIO en public/js/config.js.
    const { data, error } = await admin.auth.admin.createUser({ email: `${usuario}@jugueria.invalid`, password: clave, email_confirm: true });
    if (error) console.error(error);
    exigir(data?.user, 'No se pudo crear la cuenta. Prueba con otro usuario o una contraseña más segura.');
    const { error: fallo } = await admin.from('perfiles').insert({ id: data.user!.id, nombre, usuario, rol: d.rol });
    if (fallo) {
      console.error(fallo);
      await admin.auth.admin.deleteUser(data.user!.id);
      throw new Aviso('No se pudo guardar el perfil. Intenta otra vez.');
    }
    return responder({ ok: true });
  } catch (e) {
    if (!(e instanceof Aviso)) console.error(e);
    return responder({ error: e instanceof Aviso ? e.message : 'Algo falló en el servidor. Intenta otra vez.' });
  }
});
