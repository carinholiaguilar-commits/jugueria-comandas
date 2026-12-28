// QR de la carta virtual: cartel para imprimir y archivos para descargar.
import qrcode from '../vendor/qrcode.js';
import { h, crudo, hacer, errorDeCampo } from './base.js';
import { pintar } from './estado.js';
import { LOGO, LEMA } from './marca.js';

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
function png() {
  const { lado, puntos } = matriz();
  const escala = Math.ceil(1200 / lado);
  const c = document.createElement('canvas');
  c.width = c.height = lado * escala;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#2f4238';
  puntos.forEach(([x, y]) => g.fillRect(x * escala, y * escala, escala, escala));
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}
function descargar(blob, nombre) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const cartel = () => h`<div class="cartel"><div class="cartel-logo">${crudo(LOGO)}</div><h2>Nuestra carta</h2><p>Escanea con tu celular</p>
  <div class="qr">${crudo(svg())}</div><p class="lema">${LEMA}</p><img class="portada" src="/img/portada.webp" alt=""></div>`;

const dePrueba = () => /localhost|127\.0\.0\.1|\.pages\.dev|\.invalid/.test(url);

export const cartaQr = {
  html: () => h`<h1>Carta QR</h1><div class="qr-vista"><section class="papel">
      <p>El cliente escanea y ve la carta en su celular. Si cambias un precio o marcas algo como agotado, la carta se actualiza sola: no hace falta imprimir otro QR.</p>
      <label>Dirección de la carta <input id="url-carta" type="url" inputmode="url" autocomplete="off" value="${url}"></label>
      <button data-a="actualizar">Actualizar QR</button>
      ${dePrueba() && h`<p class="alerta">Esta dirección es de prueba. Antes de imprimir, pon la dirección definitiva: si después cambia, el QR impreso deja de funcionar.</p>`}
      <button class="principal" data-a="imprimir">Imprimir cartel para las mesas</button>
      <div class="linea"><button data-a="png">Descargar QR (PNG)</button><button data-a="svg">Para imprenta (SVG)</button></div>
      <a href="${url}" target="_blank" rel="noopener">Ver la carta como la ve el cliente</a>
    </section>${cartel()}</div>`,
  acciones: {
    actualizar: (_, el) => hacer(el, async () => {
      const v = document.getElementById('url-carta').value.trim();
      if (!/^https?:\/\/[^\s]+$/.test(v) || v.length > 200) throw errorDeCampo('Escribe la dirección completa. Ejemplo: https://frutoping.com/carta');
      url = v;
      try { localStorage.setItem(CLAVE, v); } catch { /* navegación privada */ }
      pintar();
    }),
    imprimir: () => { const t = document.getElementById('ticket'); t.className = 'hoja-cartel'; t.innerHTML = cartel().toString(); window.print(); },
    png: (_, el) => hacer(el, async () => descargar(await png(), 'qr-carta-frutoping.png')),
    svg: () => descargar(new Blob([svg()], { type: 'image/svg+xml' }), 'qr-carta-frutoping.svg'),
  },
};
