// Emite boletas, facturas y notas de crédito. Solo la usan caja y el administrador: el rol se revisa abajo ("Verify JWT" va apagado).
// Las claves del proveedor van en Edge Functions > Secrets, nunca aquí. Cuáles son: conectores.js y docs/facturacion.md.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { crearEmisor } from './emitir.js';

// Claves que Supabase entrega solo a sus funciones: las nuevas y, si el proyecto es antiguo, las de antes.
const llave = (nuevas: string, antigua: string): string => JSON.parse(Deno.env.get(nuevas) || '{}').default ?? Deno.env.get(antigua)!;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
// Siempre 200 con { ok, mensaje }: así la web muestra el mensaje tal cual.
const responder = (datos: unknown) => new Response(JSON.stringify(datos), { headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const quienLlama = createClient(url, llave('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: yo } = await quienLlama.rpc('yo');
    if (!['caja', 'admin'].includes(yo?.rol)) return responder({ ok: false, codigo: 'permiso', mensaje: 'Tu usuario no tiene permiso para eso.' });

    const db = createClient(url, llave('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
    const emisor = crearEmisor({
      rpc: async (nombre: string, args: unknown) => { const { data, error } = await db.rpc(nombre, args as never); if (error) throw error; return data; },
      pedir: fetch,
      secreto: (n: string) => Deno.env.get(n)?.trim() ?? '',
    });
    const { accion, id, confirmado } = await req.json().catch(() => ({}));
    if (accion === 'estado') return responder(await emisor.estado());
    if (accion === 'actualizar') return responder(await emisor.actualizar());
    if (accion === 'emitir' && Number.isInteger(id)) return responder(await emisor.emitir(id, confirmado === true));
    return responder({ ok: false, codigo: 'datos', mensaje: 'Acción no válida.' });
  } catch (e) {
    const propio = (e as { code?: string })?.code === 'P0001'; // mensajes escritos por nosotros en el SQL
    if (!propio) console.error('comprobante:', String((e as Error)?.message ?? e).slice(0, 300));
    return responder({ ok: false, codigo: 'error', mensaje: propio ? (e as Error).message : 'Algo falló en el servidor. Intenta otra vez.' });
  }
});
