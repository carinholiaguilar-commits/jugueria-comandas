// Carta física: la carta en hojas A4 para imprimir, siempre con los productos y precios del momento.
// Las medidas están en milímetros. La letra crece o se achica sola para que todo entre en una hoja por los dos lados.
import { soles } from './base.js';
import { rutaFoto } from './plantilla.js';
import { LEMA } from './marca.js';
import { TINTA, VERDE, NARANJA, SUAVE, imagen, letras, lienzo, renglones, aJpg } from './papel.js';

const [ANCHO, ALTO] = [210, 297];
const PUNTOS = 2480 / ANCHO; // 300 puntos por pulgada
const BORDE = 13;
const COLUMNA = 87;
const COLUMNAS = [BORDE, ANCHO - BORDE - COLUMNA];
const FONDO = 277; // hasta aquí llegan los productos: debajo va el lema
const INICIO = (pagina) => (pagina ? 17 : 84);
const PAPEL = '#fffaf0';

/** Hasta tres fotos repartidas por la sección. Si una no carga, la carta sale sin ella. */
async function fotosDe(c) {
  const con = c.productos.filter((p) => p.foto);
  const elegidas = con.length <= 3 ? con : [0, 0.5, 1].map((x) => con[Math.round(x * (con.length - 1))]);
  const fotos = await Promise.all(elegidas.map((p) => imagen(p.foto.startsWith('f-') ? `${rutaFoto(p.foto)}?impresa` : rutaFoto(p.foto), true).catch(() => null)));
  return fotos.filter(Boolean);
}

/** Reparte los productos en columnas con la letra a escala `s`. Devuelve qué dibujar y dónde. */
function repartir(g, secciones, s, conQr) {
  const puestos = [];
  let col = 0;
  let y = INICIO(0);
  const libre = () => FONDO - y;
  const vacia = () => y === INICIO(col >> 1);
  const siguiente = () => { col += 1; y = INICIO(col >> 1); };
  const poner = (alto, dibujar) => { puestos.push({ col, y, dibujar }); y += alto; };

  for (const c of secciones) {
    const filas = c.productos.map((p) => {
      const precio = p.precio > 0 ? soles(p.precio) : '';
      g.font = `700 ${4.3 * s}px Montserrat`;
      const anchoPrecio = precio ? g.measureText(precio).width : 0;
      g.font = `600 ${4.1 * s}px Montserrat`;
      const nombre = renglones(g, p.nombre, COLUMNA - anchoPrecio - 8);
      g.font = `500 ${3.1 * s}px Montserrat`;
      const detalle = p.descripcion ? renglones(g, p.descripcion, COLUMNA - anchoPrecio - 8) : [];
      return { precio, anchoPrecio, nombre, detalle, alto: (nombre.length * 5 + detalle.length * 3.9 + 2.1) * s };
    });
    const antes = () => (vacia() ? 0 : 5 * s);
    // El título no se queda solo al final de una columna.
    if (libre() < antes() + 23 * s + filas.slice(0, 2).reduce((t, f) => t + f.alto, 0)) siguiente();
    y += antes();
    poner(23 * s, (x, y0) => titulo(g, c, x, y0, s));
    for (const [i, f] of filas.entries()) {
      // El penúltimo pasa junto con el último: nadie queda solo en la otra columna.
      const junto = i > 1 && i === filas.length - 2 ? filas[i + 1].alto : 0;
      if (libre() < f.alto + junto) {
        siguiente();
        poner(11 * s, (x, y0) => sigue(g, c, x, y0, s));
      }
      poner(f.alto, (x, y0) => fila(g, f, x, y0, s));
    }
  }
  if (conQr) {
    if (libre() < 39) siguiente();
    puestos.push({ col, y: FONDO - 33, dibujar: conQr });
  }
  return { puestos, paginas: (col >> 1) + 1 };
}

function escribir(g, t, x, y, f, color, alinear = 'left') {
  g.font = f; g.fillStyle = color; g.textAlign = alinear; g.textBaseline = 'alphabetic';
  g.fillText(t, x, y);
}

function titulo(g, c, x, y, s) {
  const lado = 19 * s;
  const paso = 14.5 * s;
  let letra = (c.jarras ? 7.4 : 8.4) * s;
  g.font = `400 ${letra}px Lobster`;
  const ancho = g.measureText(c.nombre).width;
  const caben = Math.max(1, Math.floor((COLUMNA - ancho - 12 * s - (lado - paso)) / paso));
  const fotos = c.fotos.slice(0, caben);
  const sitio = COLUMNA - (fotos.length ? fotos.length * paso + lado - paso + 7 * s : 10 * s);
  letra *= Math.min(1, sitio / ancho);
  g.fillStyle = c.color; g.beginPath(); g.roundRect(x, y + 3 * s, COLUMNA, 13.5 * s, [6.7 * s, 6.7 * s, 6.7 * s, 1.5 * s]); g.fill();
  escribir(g, c.nombre, x + 5 * s, y + (c.jarras ? 9.7 : 12.4) * s, `400 ${letra}px Lobster`, TINTA);
  if (c.jarras) escribir(g, 'Precio por jarra', x + 5 * s, y + 14.6 * s, `600 ${2.8 * s}px Montserrat`, TINTA);
  fotos.forEach((foto, i) => {
    const cx = x + COLUMNA - lado / 2 - (fotos.length - 1 - i) * paso;
    const cy = y + lado / 2;
    g.fillStyle = PAPEL; g.beginPath(); g.arc(cx, cy, lado / 2, 0, 7); g.fill();
    g.save();
    g.beginPath(); g.arc(cx, cy, lado / 2 - 0.9 * s, 0, 7); g.clip();
    const k = lado / Math.min(foto.naturalWidth, foto.naturalHeight);
    g.drawImage(foto, cx - foto.naturalWidth * k / 2, cy - foto.naturalHeight * k / 2, foto.naturalWidth * k, foto.naturalHeight * k);
    g.restore();
  });
}

function sigue(g, c, x, y, s) {
  g.font = `400 ${5.4 * s}px Lobster`;
  const ancho = g.measureText(c.nombre).width;
  g.fillStyle = c.color; g.beginPath(); g.roundRect(x, y, ancho + 9 * s, 8 * s, [4 * s, 4 * s, 4 * s, 1 * s]); g.fill();
  escribir(g, c.nombre, x + 4.5 * s, y + 5.8 * s, `400 ${5.4 * s}px Lobster`, TINTA);
}

function fila(g, f, x, y, s) {
  f.nombre.forEach((r, i) => escribir(g, r, x, y + (3.9 + i * 5) * s, `600 ${4.1 * s}px Montserrat`, TINTA));
  const base = y + (3.9 + (f.nombre.length - 1) * 5) * s;
  if (f.precio) {
    g.font = `600 ${4.1 * s}px Montserrat`;
    const desde = x + g.measureText(f.nombre.at(-1)).width + 2 * s;
    const hasta = x + COLUMNA - f.anchoPrecio - 2 * s;
    g.strokeStyle = '#a9b5ac'; g.lineWidth = 0.42 * s; g.lineCap = 'round'; g.setLineDash([0, 1.7 * s]);
    g.beginPath(); g.moveTo(desde, base - 0.3 * s); g.lineTo(hasta, base - 0.3 * s); g.stroke();
    g.setLineDash([]);
    escribir(g, f.precio, x + COLUMNA, base, `700 ${4.3 * s}px Montserrat`, VERDE, 'right');
  }
  f.detalle.forEach((r, i) => escribir(g, r, x, base + (4.1 + i * 3.9) * s, `500 ${3.1 * s}px Montserrat`, SUAVE));
}

function fondo(g, pagina, { logo, portada }) {
  g.fillStyle = PAPEL; g.fillRect(0, 0, ANCHO, ALTO);
  if (!pagina) {
    // La foto de portada arriba, y el papel sube al centro como un arco para recibir el logo.
    const k = ANCHO / portada.naturalWidth;
    const alto = portada.naturalHeight * k;
    g.save();
    g.beginPath(); g.rect(0, 0, ANCHO, 58); g.clip();
    g.drawImage(portada, 0, Math.min(0, (58 - alto) * 0.7), ANCHO, alto);
    g.restore();
    const arco = (y, color) => { g.fillStyle = color; g.beginPath(); g.moveTo(0, y + 22); g.quadraticCurveTo(ANCHO / 2, y - 22, ANCHO, y + 22); g.lineTo(ANCHO, 58.5); g.lineTo(0, 58.5); g.fill(); };
    arco(28, '#e8a33d'); arco(29.6, VERDE); arco(31.8, PAPEL);
    g.fillStyle = PAPEL; g.fillRect(0, 57, ANCHO, 6); // tapa la unión
    const ancho = 60;
    g.drawImage(logo, (ANCHO - ancho) / 2, 20, ancho, ancho * logo.naturalHeight / logo.naturalWidth);
    escribir(g, 'Nuestra carta', ANCHO / 2, 75.5, '400 12px Lobster', VERDE, 'center');
  }
  g.fillStyle = VERDE; g.fillRect(0, ALTO - 13, ANCHO, 13);
  g.fillStyle = '#e8a33d'; g.fillRect(0, ALTO - 13.9, ANCHO, 0.9);
  escribir(g, LEMA, ANCHO / 2, ALTO - 5, '400 6.4px Lobster', '#fff', 'center');
}

/** Devuelve las páginas en JPG. `dibujarQr` es opcional: con él, al final va el QR de la carta virtual. */
export async function paginasDeCarta(carta, dibujarQr) {
  const [logo, portada, , ...fotos] = await Promise.all([imagen('/img/logo.webp'), imagen('/img/portada.webp'), letras(), ...carta.categorias.map(fotosDe)]);
  const secciones = carta.categorias.map((c, i) => ({ ...c, fotos: fotos[i] }));
  const hoja = lienzo(2480, 3508);
  const g = hoja.getContext('2d');
  g.scale(PUNTOS, PUNTOS);
  const qr = dibujarQr && ((x, y) => {
    g.fillStyle = '#fff'; g.beginPath(); g.roundRect(x, y, COLUMNA, 32, 5); g.fill();
    dibujarQr(g, x + 1, y + 1, 30, logo);
    escribir(g, 'Mira todas las fotos', x + 34, y + 14.5, '400 6.2px Lobster', NARANJA);
    escribir(g, 'Escanea con la cámara', x + 34, y + 20.5, '500 3.3px Montserrat', TINTA);
    escribir(g, 'de tu celular.', x + 34, y + 25, '500 3.3px Montserrat', TINTA);
  });
  // La letra más grande con la que entra en una hoja por los dos lados; si son demasiados productos, en más hojas.
  let plan;
  for (let tope = 2; !plan; tope += 2) {
    for (let s = 1.35; s >= 0.8 && !plan; s -= 0.01) {
      const p = repartir(g, secciones, s, qr);
      if (p.paginas <= tope) plan = p;
    }
  }
  const paginas = [];
  for (let n = 0; n < plan.paginas; n++) {
    fondo(g, n, { logo, portada });
    for (const p of plan.puestos.filter((x) => x.col >> 1 === n)) p.dibujar(COLUMNAS[p.col % 2], p.y);
    const vista = lienzo(1000, 1414);
    vista.getContext('2d').drawImage(hoja, 0, 0, 1000, 1414);
    paginas.push({ jpg: await aJpg(hoja), ancho: hoja.width, alto: hoja.height, src: vista.toDataURL('image/jpeg', 0.85) });
  }
  return paginas;
}
