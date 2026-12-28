// Plantillas HTML: todo lo que se inserta se escapa solo.
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const aTexto = (v) => {
  if (v === null || v === undefined || v === false || v === true) return '';
  if (v instanceof Html) return v.s;
  if (Array.isArray(v)) return v.map(aTexto).join('');
  return String(v).replace(/[&<>"']/g, (c) => ESCAPES[c]);
};
export const h = (partes, ...valores) => new Html(partes.reduce((s, p, i) => s + aTexto(valores[i - 1]) + p));
/** Solo para HTML escrito por nosotros (logo, QR): nunca con datos. */
export const crudo = (s) => new Html(s);

/** Foto del producto. La demo de un solo archivo las trae dentro, en window.FOTOS. */
export const rutaFoto = (nombre) => globalThis.FOTOS?.[nombre] ?? `/img/carta/${nombre}.webp`;
