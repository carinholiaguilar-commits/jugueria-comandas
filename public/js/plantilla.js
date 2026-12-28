// Plantillas HTML: todo lo que se inserta se escapa solo.
import { SUPABASE_URL } from './config.js';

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

/** Foto del producto: las "f-…" las subió el administrador; las demás vienen con la web. */
export const rutaFoto = (nombre) =>
  (nombre.startsWith('f-') ? `${SUPABASE_URL}/storage/v1/object/public/fotos/${nombre}.jpg` : `/img/carta/${nombre}.webp`);
