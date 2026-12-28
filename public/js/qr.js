// Carta QR: el cartel con el QR de la carta virtual y la carta física para imprimir.
import qrcode from '../vendor/qrcode.js';
import { h, rpc, hacer, hoyLima, errorDeCampo } from './base.js';
import { icono } from './iconos.js';
import { refrescar } from './estado.js';
import { LEMA } from './marca.js';
import { TINTA, VERDE, NARANJA, imagen, letras, lienzo, descargar, aPdf, pdfDeJpg } from './papel.js';
import { paginasDeCarta } from './carta-fisica.js';

const CLAVE = 'frutoping-url-carta';
const guardada = () => { try { return localStorage.getItem(CLAVE); } catch { return null; } };
let url = guardada() ?? (location.protocol.startsWith('http') ? `${location.origin}/carta` : 'https://ejemplo.invalid/carta');

function matriz(texto = url, nivel = 'Q') { // nivel Q: se lee aunque el cartel se ensucie o se moje un poco
  const qr = qrcode(0, nivel);
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount();
  const puntos = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) puntos.push([x + 4, y + 4]); // 4 = margen que piden los lectores
  return { lado: n + 8, puntos };
}
export function qrSvg(texto, color = '#2f4238', nivel) {
  const { lado, puntos } = matriz(texto, nivel);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" shape-rendering="crispEdges"><rect width="${lado}" height="${lado}" fill="#fff"/><path d="${puntos.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join('')}" fill="${color}"/></svg>`;
}
const svg = () => qrSvg();

// ---------- QR y cartel con los colores de la juguería ----------
/** QR de puntos redondos con el logo al centro. Nivel H: se lee aunque el logo tape esa parte. */
function dibujarQr(g, x0, y0, tamano, logo) {
  const { lado, puntos } = matriz(url, 'H');
  const m = tamano / lado;
  const n = lado - 8;
  const caja = (x, y, w, r, color) => { g.fillStyle = color; g.beginPath(); g.roundRect(x0 + x * m, y0 + y * m, w * m, w * m, r * m); g.fill(); };
  const enOjo = (x, y) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  const ancho = n * 0.27;
  const alto = ancho * logo.naturalHeight / logo.naturalWidth;
  const tapa = (x, y) => Math.abs(x + 0.5 - n / 2) < ancho / 2 + 0.6 && Math.abs(y + 0.5 - n / 2) < alto / 2 + 0.6;
  for (const [x, y] of puntos) if (!enOjo(x - 4, y - 4) && !tapa(x - 4, y - 4)) caja(x, y, 1, 0.3, TINTA);
  for (const [x, y] of [[4, 4], [n - 3, 4], [4, n - 3]]) {
    caja(x, y, 7, 1.6, VERDE);
    caja(x + 1, y + 1, 5, 0.9, '#fff');
    caja(x + 2, y + 2, 3, 0.7, NARANJA);
  }
  g.drawImage(logo, x0 + (4 + (n - ancho) / 2) * m, y0 + (4 + (n - alto) / 2) * m, ancho * m, alto * m);
}
async function qrSolo() {
  const c = lienzo(1200, 1200);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1200, 1200);
  dibujarQr(g, 0, 0, 1200, await imagen('/img/logo.webp'));
  return c;
}
/** Cartel A5 para poner en las mesas. */
async function dibujarCartel() {
  const [logo, portada] = await Promise.all([imagen('/img/logo.webp'), imagen('/img/portada.webp'), letras()]);
  const [W, H] = [1480, 2100];
  const c = lienzo(W, H);
  const g = c.getContext('2d');
  const centro = (t, y, f, color) => { g.font = f; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, W / 2, y); };
  // La foto va abajo y el papel crema la tapa con una curva.
  const k = W / portada.naturalWidth;
  g.drawImage(portada, 0, H - portada.naturalHeight * k + 200, W, portada.naturalHeight * k);
  const curva = (y, color) => { g.fillStyle = color; g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0); g.lineTo(W, y); g.quadraticCurveTo(W / 2, y + 190, 0, y); g.fill(); };
  curva(1446, '#e8a33d');
  curva(1424, VERDE);
  curva(1396, '#fffaf0');
  g.drawImage(logo, (W - 620) / 2, 50, 620, 620 * logo.naturalHeight / logo.naturalWidth);
  centro('Nuestra carta', 580, '400 118px Lobster', VERDE);
  const lado = 700;
  const [x, y] = [(W - lado) / 2, 672];
  g.save();
  g.shadowColor = 'rgb(47 66 56 / .22)'; g.shadowBlur = 50; g.shadowOffsetY = 16;
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(x, y, lado, lado, 60); g.fill();
  g.restore();
  g.strokeStyle = '#e8a33d'; g.lineWidth = 10; g.beginPath(); g.roundRect(x, y, lado, lado, 60); g.stroke();
  dibujarQr(g, x + 15, y + 15, lado - 30, logo);
  g.fillStyle = NARANJA; g.beginPath(); g.roundRect((W - 980) / 2, 1404, 980, 104, 52); g.fill();
  centro('Escanéame con la cámara de tu celular', 1458, '700 42px Montserrat', '#fff');
  g.fillStyle = 'rgb(47 66 56 / .82)'; g.fillRect(0, H - 116, W, 116);
  centro(LEMA, H - 58, '400 56px Lobster', '#fff');
  return c;
}
let cartel = null; // { url, c, src }: se dibuja una vez por dirección

// Cloudflare da además una dirección con código (abc123.proyecto.pages.dev) por cada versión: esa no sirve para imprimir.
const dePrueba = () => /localhost|127\.0\.0\.1|\.invalid|\/\/[^/.]+\.[^/.]+\.pages\.dev/.test(url);

// La misma carta que ven los clientes: sin Porciones ni Envases. Solo se vuelve a dibujar si algo cambió.
let fisica = null; // { clave, paginas }
async function cargarFisica() {
  const carta = await rpc('carta_publica');
  // Lo agotado de hoy sí se imprime: mañana vuelve a haber.
  const clave = JSON.stringify([url, carta.categorias.map((c) => [c.nombre, c.color, c.jarras, c.productos.map((p) => [p.nombre, p.descripcion, p.precio, p.foto])])]);
  if (fisica?.clave === clave) return;
  fisica = { clave, paginas: await paginasDeCarta(carta, !dePrueba() && dibujarQr) };
}

export const cartaQr = {
  cargar: async () => {
    if (cartel?.url !== url) {
      const c = await dibujarCartel();
      cartel = { url, c, src: c.toDataURL('image/jpeg', 0.92) };
    }
    await cargarFisica();
  },
  html: () => h`<h1>Carta QR</h1><div class="qr-vista"><section class="papel">
      <p>El cliente escanea y ve la carta en su celular. Si cambias un precio o marcas algo como agotado, la carta se actualiza sola: no hace falta imprimir otro QR.</p>
      <label>Dirección de la carta <input id="url-carta" type="url" inputmode="url" autocomplete="off" value="${url}"></label>
      <button data-a="actualizar">Actualizar QR</button>
      ${dePrueba() && h`<p class="alerta">Esta dirección es de prueba. Antes de imprimir, pon la dirección definitiva: si después cambia, el QR impreso deja de funcionar.</p>`}
      <button class="principal" data-a="pdf">${icono('descargar')}Descargar cartel (PDF)</button>
      <button data-a="imprimir">Imprimir cartel</button>
      <div class="linea"><button data-a="png">Solo el QR (PNG)</button><button data-a="svg">Para imprenta (SVG)</button></div>
      <a href="${url}" target="_blank" rel="noopener">Ver la carta como la ve el cliente</a>
    </section><img class="cartel" src="${cartel.src}" width="1480" height="2100" alt="Cartel con el QR de la carta"></div>
    <section class="carta-fisica"><div class="papel"><h2>Carta física</h2>
      <p>Tu carta en papel, con los productos y precios que tienes ahora en el sistema. Cuando cambies algo, vuelve aquí y descárgala de nuevo.</p>
      <button class="principal" data-a="fisica">${icono('descargar')}Descargar carta (PDF)</button>
      <p><small>${fisica.paginas.length > 1 ? `Son ${fisica.paginas.length} páginas tamaño A4. Imprime a color, por los dos lados de la hoja.` : 'Es una página tamaño A4. Imprime a color.'}</small></p></div>
      <div class="paginas">${fisica.paginas.map((p, i) => h`<img src="${p.src}" width="1000" height="1414" alt="Página ${i + 1} de la carta física">`)}</div></section>`,
  acciones: {
    actualizar: (_, el) => hacer(el, async () => {
      const v = document.getElementById('url-carta').value.trim();
      if (!/^https?:\/\/[^\s]+$/.test(v) || v.length > 200) throw errorDeCampo('Escribe la dirección completa. Ejemplo: https://frutoping.com/carta');
      url = v;
      try { localStorage.setItem(CLAVE, v); } catch { /* navegación privada */ }
      await refrescar();
    }),
    imprimir: () => { const t = document.getElementById('ticket'); t.className = 'hoja-cartel'; t.innerHTML = h`<img src="${cartel.src}" alt="">`; t.firstChild.decode().then(() => window.print()); },
    pdf: (_, el) => hacer(el, async () => descargar(await aPdf(cartel.c, 148), 'cartel-carta-frutoping.pdf')),
    fisica: () => descargar(pdfDeJpg(fisica.paginas, 210), `carta-frutoping-${hoyLima()}.pdf`),
    png: (_, el) => hacer(el, async () => { const c = await qrSolo(); descargar(await new Promise((ok) => c.toBlob(ok, 'image/png')), 'qr-carta-frutoping.png'); }),
    svg: () => descargar(new Blob([svg()], { type: 'image/svg+xml' }), 'qr-carta-frutoping.svg'),
  },
};
