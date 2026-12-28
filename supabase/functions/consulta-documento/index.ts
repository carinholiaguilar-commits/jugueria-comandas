// Opcional: busca el nombre de un DNI o RUC en Decolecta para no escribirlo a mano. Secreto: DECOLECTA_TOKEN. El rol se revisa abajo ("Verify JWT" va apagado).
// Si no está desplegada o no responde, los datos se escriben a mano.
import { createClient } from 'npm:@supabase/supabase-js@2';

// Claves que Supabase entrega solo a sus funciones: las nuevas y, si el proyecto es antiguo, las de antes.
const llave = (nuevas: string, antigua: string): string => JSON.parse(Deno.env.get(nuevas) || '{}').default ?? Deno.env.get(antigua)!;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const responder = (datos: unknown) => new Response(JSON.stringify(datos), { headers: { ...CORS, 'Content-Type': 'application/json' } });
const aMano = (motivo: string) => responder({ ok: false, mensaje: `${motivo} Escribe los datos a mano.` });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const quienLlama = createClient(Deno.env.get('SUPABASE_URL')!, llave('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: yo } = await quienLlama.rpc('yo');
    if (!['caja', 'admin'].includes(yo?.rol)) return responder({ ok: false, mensaje: 'Tu usuario no tiene permiso para eso.' });
    const numero = String((await req.json().catch(() => ({}))).numero ?? '');
    if (!/^(\d{8}|\d{11})$/.test(numero)) return responder({ ok: false, mensaje: 'El DNI tiene 8 números y el RUC, 11.' });
    const token = Deno.env.get('DECOLECTA_TOKEN');
    if (!token) return aMano('La búsqueda no está activada.');

    const ruc = numero.length === 11;
    const r = await fetch(`https://api.decolecta.com/v1/${ruc ? 'sunat/ruc' : 'reniec/dni'}?numero=${numero}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    if (r.status === 429) return aMano('Se acabaron las búsquedas del plan.');
    if (r.status === 401 || r.status === 403) return aMano('La clave de búsqueda no es válida.');
    if (!r.ok) return aMano('No se encontró ese documento.');
    const d = await r.json();
    const nombre = ruc ? d.razon_social : d.full_name || [d.first_name, d.first_last_name, d.second_last_name].filter(Boolean).join(' ');
    if (!nombre) return aMano('No se encontró ese documento.');
    const direccion = ruc ? [d.direccion, d.distrito, d.provincia, d.departamento].filter((x) => x && x !== '-').join(', ') : '';
    const alerta = ruc && d.estado && d.estado !== 'ACTIVO' ? `Ojo: SUNAT muestra este RUC como ${d.estado}.` : '';
    return responder({ ok: true, nombre: nombre.slice(0, 100), direccion: direccion.slice(0, 100), mensaje: alerta });
  } catch (e) {
    console.error('consulta-documento:', String((e as Error)?.message ?? e).slice(0, 200));
    return aMano('La búsqueda no respondió.');
  }
});
