// Worker de Cloudflare: cada 4 horas lee la carta para que Supabase (plan gratuito) no pause la base por falta de uso.
// Va aparte de la web. Se pega en Workers & Pages > Create > Worker, con un Cron Trigger "0 */4 * * *".
// La clave es la pública, la misma de public/js/config.js: solo puede ver la carta.
const URL_CARTA = 'https://cljzqxyzveeoulatwjir.supabase.co/rest/v1/rpc/carta_publica';
const CLAVE = 'sb_publishable_FwDQiuAf2FWXhkZck3K97w_3d2jlxcW';

async function despertar() {
  const r = await fetch(URL_CARTA, { method: 'POST', headers: { apikey: CLAVE, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) throw new Error(`Supabase respondió ${r.status}`);
  const { categorias } = await r.json();
  return `Base activa: ${categorias.length} secciones en la carta.`;
}

export default {
  // Si falla, el error se ve en Cloudflare, en los eventos del Cron Trigger.
  async scheduled() { console.log(await despertar()); },
  // Abrir la dirección del Worker sirve para comprobar que funciona.
  async fetch() {
    try { return new Response(await despertar(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }
    catch (e) { return new Response(e.message, { status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }); }
  },
};
