// Carta virtual: lo que ve el cliente al escanear el QR. Lee la carta en vivo, sin sesión.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { LOGO } from './marca.js';
import { h, rutaFoto } from './plantilla.js';

const GUARDADA = 'frutoping-carta';
const main = document.getElementById('carta');
document.getElementById('logo').innerHTML = LOGO;

const soles = (c) => `S/\u00a0${(c / 100).toFixed(2)}`;
const fila = (p, jarras) => h`<li class="${p.precio > 0 && !p.disponible && 'agotado'}">${p.foto ? h`<img src="${rutaFoto(p.foto)}" alt="" width="76" height="76" loading="lazy">` : h`<span></span>`}
  <div><strong>${p.nombre}</strong>${p.descripcion && h`<small>${p.descripcion}</small>`}</div>${p.precio > 0 && h`<b>${!p.disponible ? 'Agotado' : jarras ? h`<span><small>Jarra</small>${soles(p.precio)}</span>` : soles(p.precio)}</b>`}</li>`;

function mostrar({ categorias }) {
  document.getElementById('indice').innerHTML = h`${categorias.map((c, i) => h`<a href="#s${i}" style="--color:${c.color}">${c.nombre}</a>`)}`;
  main.innerHTML = h`${categorias.map((c, i) => h`<section id="s${i}"><h2 style="--color:${c.color}"><span aria-hidden="true">${c.icono}</span>${c.nombre}</h2><ul>${c.productos.map((p) => fila(p, c.jarras))}</ul></section>`)}`;
  if (!document.querySelector('.nota')) main.insertAdjacentHTML('afterend', '<p class="nota">Precios en soles. Fotos referenciales. Pide sin azúcar o helado, como más te guste.</p>');
}

async function cargar() {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/carta_publica`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: '{}' });
    if (!r.ok) throw new Error(r.status);
    const carta = await r.json();
    mostrar(carta);
    try { localStorage.setItem(GUARDADA, JSON.stringify(carta)); } catch { /* modo privado: no pasa nada */ }
  } catch (e) {
    console.error('No se pudo cargar la carta:', e);
    let guardada;
    try { guardada = localStorage.getItem(GUARDADA); } catch { /* modo privado */ }
    if (guardada) return mostrar(JSON.parse(guardada));
    main.innerHTML = '<p class="mensaje">No pudimos cargar la carta. Pídela en caja, con gusto te atendemos.<button type="button">Intentar otra vez</button></p>';
    main.querySelector('button').onclick = cargar;
  } finally {
    main.removeAttribute('aria-busy');
  }
}
cargar();
