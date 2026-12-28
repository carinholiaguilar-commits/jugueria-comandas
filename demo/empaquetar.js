// npm run html: arma entrega/frutoping-sistema-demo.html, el sistema funcionando en un solo archivo, sin internet ni instalación.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { crearBase, semilla } from './base.js';

const RAIZ = join(import.meta.dirname, '..');
const leer = (f) => readFileSync(join(RAIZ, 'public', f));
const TIPOS = { woff2: 'font/woff2', webp: 'image/webp' };
const incrustar = (s) => s.replace(/\/((?:fuentes|img)\/[\w-]+\.(woff2|webp))/g, (_, f, ext) => `data:${TIPOS[ext]};base64,${leer(f).toString('base64')}`);
const sinCierre = (s) => s.replace(/<\/script/gi, '<\\/script');
const empaquetar = async (entrada, format) => {
  const r = await build({ entryPoints: [join(RAIZ, entrada)], bundle: true, write: false, minify: true, format, target: 'es2022', charset: 'utf8', logLevel: 'error',
    plugins: [{ name: 'config', setup: (b) => b.onLoad({ filter: /[\\/]public[\\/]js[\\/]config\.js$/ }, () => ({ contents: "export const SUPABASE_URL = 'demo', SUPABASE_KEY = 'demo', DOMINIO = 'demo.invalid';" })) }] });
  return sinCierre(incrustar(r.outputFiles[0].text));
};

const db = await crearBase();
const datos = await semilla(db);
await db.close();
const json = (x) => JSON.stringify(x).replace(/</g, '\\u003c');
const marca = incrustar(leer('marca.css').toString());

// Las fotos van una sola vez; la carta del cliente las toma de la página que la contiene.
const fotos = Object.fromEntries(readdirSync(join(RAIZ, 'public/img/carta')).map((f) => [f.slice(0, -5), `data:image/webp;base64,${leer(`img/carta/${f}`).toString('base64')}`]));
const cartaJs = await empaquetar('public/js/carta.js', 'iife');
// La carta del cliente va en un marco aparte: recibe los datos del momento en vez de pedirlos a internet.
const carta = incrustar(leer('carta.html').toString())
  .replace(/<link[^>]*>\s*/g, '').replace(/<script[\s\S]*?<\/script>\s*/g, '').replace(/<noscript[\s\S]*?<\/noscript>\s*/g, '')
  .replace('</head>', () => `<style>/*ESTILOS*/</style><style>${incrustar(leer('carta.css').toString())}</style></head>`)
  .replace('</body>', () => `<script>/*DATOS*/window.FOTOS=parent.FOTOS;window.fetch=async()=>({ok:true,json:async()=>window.CARTA});
document.addEventListener('click',(e)=>{const a=e.target.closest('a[href^="#"]');if(a){e.preventDefault();document.querySelector(a.getAttribute('href')).scrollIntoView({behavior:'smooth'})}})</script><script>${cartaJs}</script></body>`);

const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Frutoping · Comandas</title>
<link rel="icon" href="data:image/png;base64,${leer('icono.png').toString('base64')}">
<style id="marca">${marca}</style><style>${incrustar(leer('estilos.css').toString())}</style><style>${readFileSync(join(import.meta.dirname, 'pagina.css'), 'utf8')}</style>
</head><body><div id="demo"></div><div id="app"></div><div id="visor" hidden><iframe title="Carta virtual que ve el cliente"></iframe></div>
<div id="avisos" role="status" aria-live="polite"></div><div id="ticket" aria-hidden="true"></div>
<noscript>Abre este archivo con Chrome, Edge o Safari para usar la demostración.</noscript>
<script type="application/json" id="semilla">${json(datos)}</script><script type="application/json" id="carta-html">${json(carta)}</script>
<script>window.FOTOS=${json(fotos)}</script><script type="module">${await empaquetar('demo/pagina.js', 'esm')}</script></body></html>`;
mkdirSync(join(RAIZ, 'entrega'), { recursive: true });
const salida = join(RAIZ, 'entrega', 'frutoping-sistema-demo.html');
writeFileSync(salida, html);
console.log(`${salida} · ${Math.round(html.length / 1024)} KB`);
