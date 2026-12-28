// Buscar como habla la gente: "pan con pollo", "jugos de fresa", sin tildes, en plural o con una letra mal.
const RELLENO = new Set(['de', 'del', 'con', 'la', 'el', 'los', 'las', 'un', 'una', 'al', 'en', 'para', 'sin', 'que', 'por', 'quiero', 'dame']);
// Lo que se sabe de un producto por su nombre o sección, aunque la carta no lo diga.
// Lo propio de la casa se escribe en "Qué lleva" del producto: también se busca ahí.
const LLEVA = {
  sandwich: 'pan sanguche emparedado', hamburguesa: 'pan', choripan: 'pan chorizo', salchipan: 'pan salchicha', keke: 'torta queque',
  pechuga: 'pollo', mollejita: 'pollo molleja', chicharron: 'chancho cerdo', cecina: 'chancho cerdo',
  pango: 'pescado', tilapia: 'pescado', tacacho: 'platano', inchicapi: 'mani sopa', caldo: 'sopa',
  tamal: 'maiz', humita: 'maiz', mazato: 'yuca', infusion: 'te mate', oreo: 'galleta', galleta: 'oreo', milo: 'chocolate', jugo: 'licuado batido', frappe: 'frape',
};
const SIN_PAN = ['keke', 'quesadilla']; // están en Sándwich, pero no son pan

const partir = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const singular = (p) => (p.length < 4 ? p : p.replace(/([nrld])es$/, '$1').replace(/s$/, ''));

function palabrasDe(p, seccion) {
  const suyas = partir(`${p.nombre} ${p.descripcion} ${seccion.nombre}`).map(singular);
  const todas = new Set(suyas.flatMap((w) => [w, ...(LLEVA[w]?.split(' ') ?? [])]));
  if (partir(p.nombre).map(singular).some((w) => SIN_PAN.includes(w))) todas.delete('pan');
  return todas;
}

function distancia(a, b) {
  let fila = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const nueva = [i];
    for (let j = 1; j <= b.length; j += 1) nueva[j] = Math.min(nueva[j - 1] + 1, fila[j] + 1, fila[j - 1] + (a[i - 1] !== b[j - 1]));
    fila = nueva;
  }
  return fila[b.length];
}

// Palabras de la carta a las que se refiere lo escrito: la misma; si no, las que empiezan así; si no, la más parecida.
function quisoDecir(escrita, carta) {
  const w = singular(escrita);
  if (carta.has(w)) return [w];
  const empiezan = [...carta].filter((c) => c.startsWith(escrita) || c.startsWith(w));
  if (empiezan.length || w.length < 4) return empiezan;
  return [...carta].filter((c) => c.length > 3 && distancia(w, c) <= (w.length > 7 ? 2 : 1));
}

/** { exactos, otros }: los que cumplen todo lo escrito y, aparte, los que llevan al menos uno de los ingredientes. */
export function buscarProductos({ categorias, productos }, texto) {
  const fichas = productos.flatMap((p) => { const c = categorias.find((x) => x.id === p.categoria_id); return c ? [{ p, palabras: palabrasDe(p, c) }] : []; });
  const carta = new Set(fichas.flatMap((f) => [...f.palabras]));
  const escritas = partir(texto);
  const utiles = escritas.filter((w) => w.length > 1 && !RELLENO.has(w));
  const pedidas = (utiles.length ? utiles : escritas).map((w) => quisoDecir(w, carta));
  const lleva = (f, opciones) => opciones.some((w) => f.palabras.has(w));
  const exactos = pedidas.length ? fichas.filter((f) => pedidas.every((o) => lleva(f, o))) : [];
  // "jugo de fresa": los otros son los que llevan fresa, no todos los jugos.
  const secciones = new Set(categorias.flatMap((c) => partir(c.nombre).map(singular)));
  const ingredientes = pedidas.filter((o) => o.length && !o.every((w) => secciones.has(w)));
  const otros = fichas.filter((f) => !exactos.includes(f) && (ingredientes.length ? ingredientes : pedidas).some((o) => lleva(f, o)));
  return { exactos: exactos.map((f) => f.p), otros: otros.map((f) => f.p) };
}
