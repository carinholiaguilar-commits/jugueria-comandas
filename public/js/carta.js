// Carta virtual: lo que ve el cliente al escanear el QR. Lee la carta en vivo, sin sesión.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { LOGO } from './marca.js';
import { h, rutaFoto } from './plantilla.js';

const GUARDADA = 'frutoping-carta-2';
const main = document.getElementById('carta');
const indice = document.getElementById('indice');
document.getElementById('logo').innerHTML = LOGO;

const soles = (c) => `S/\u00a0${(c / 100).toFixed(2)}`;
const producto = (p, c) => h`<li class="${p.precio > 0 && !p.disponible && 'agotado'}">${p.foto ? h`<img src="${rutaFoto(p.foto)}" alt="" width="320" height="320" loading="lazy">` : h`<span class="sin-foto" aria-hidden="true">${c.icono}</span>`}
  <strong>${p.nombre}</strong>${p.descripcion && h`<small>${p.descripcion}</small>`}${p.precio > 0 && h`<b>${!p.disponible ? 'Agotado' : h`${soles(p.precio)}${c.jarras && h` <small>la jarra</small>`}`}</b>`}</li>`;

function mostrar({ categorias }) {
  // Cada sección se reconoce en el menú por la foto de su primer producto.
  const imagen = (c) => { const p = c.productos.find((x) => x.foto); return p ? h`<img src="${rutaFoto(p.foto)}" alt="" width="50" height="50">` : h`<i aria-hidden="true">${c.icono}</i>`; };
  indice.innerHTML = h`${categorias.map((c, i) => h`<a href="#s${i}" style="--color:${c.color}">${imagen(c)}<span>${c.nombre}</span></a>`)}`;
  main.innerHTML = h`${categorias.map((c, i) => h`<section id="s${i}" style="--color:${c.color}"><h2>${c.nombre}</h2><ul>${c.productos.map((p) => producto(p, c))}</ul></section>`)}
    <p class="nota">Precios en soles. Fotos referenciales. Pide sin azúcar o helado, como más te guste.</p>`;
  marcar();
}

// El menú señala la sección que se está mirando. Si se tocó una, manda esa hasta que la persona vuelva a deslizar.
let tocada = null;
function marcar() {
  const enlaces = [...indice.children];
  if (!enlaces.length) return;
  const secciones = [...main.querySelectorAll('section')];
  const vistas = secciones.filter((s) => s.getBoundingClientRect().top <= innerHeight * 0.35).length;
  const alFinal = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  const actual = tocada ?? enlaces[alFinal ? enlaces.length - 1 : Math.max(0, vistas - 1)];
  if (actual.hasAttribute('aria-current')) return;
  enlaces.forEach((a) => a.toggleAttribute('aria-current', a === actual));
  actual.setAttribute('aria-current', 'true');
  // Se mueve solo el menú, sin tocar la página.
  indice.scrollTo({ top: actual.offsetTop - (indice.clientHeight - actual.offsetHeight) / 2 });
}
indice.addEventListener('click', (e) => { const a = e.target.closest('a'); if (a) { tocada = a; marcar(); } });
for (const tipo of ['wheel', 'touchmove', 'keydown']) addEventListener(tipo, () => { tocada = null; }, { passive: true });
addEventListener('scroll', marcar, { passive: true });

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
