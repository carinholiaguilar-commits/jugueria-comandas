// Íconos de línea para el menú y los botones: ayudan a reconocer cada cosa sin leer.
import { crudo } from './plantilla.js';

const TRAZOS = {
  inicio: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',
  pedir: '<path d="M4 4h11l-1 5c2 2 2.5 4 2.5 6 0 2.500-1 5-2 5h-8c-1 0-2-2.500-2-5 0-2 .5-4 2.500-6L6 6zM15 8h2.500a3 3 0 0 1 3 3v1a4 4 0 0 1-4 4M4.700 13h11.600"/>',
  mesas: '<path d="M3 9h18M5 9l-1 11M19 9l1 11M8 9V5h8v4"/>',
  cocina: '<path d="M7 11a4 4 0 1 1 1.5-7.7 4.5 4.5 0 0 1 7 0A4 4 0 1 1 17 11v9H7zM7 16h10"/>',
  cobrar: '<path d="M3 6h18v12H3z"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9v.01M18 15v.01"/>',
  caja: '<path d="M4 10h16v10H4zM7 10V4h10v6M9 14h6"/>',
  agotados: '<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>',
  productos: '<path d="M4 4h16v16H4zM4 9h16M8 13h8M8 16.5h5"/>',
  personas: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-4 2.5-6 6-6s6 2 6 6M16 5a3.5 3.5 0 0 1 0 6.5M17.500 14.500c2.300.8 3.500 2.700 3.500 5.500"/>',
  qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14v.01M14 19v.01"/>',
  historial: '<path d="M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500M12 8v4.500l3 2"/>',
  resumen: '<path d="M4 20V4M4 20h16M8 16v-4M12.500 16V7M17 16v-6"/>',
  comprobantes: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
  facturacion: '<path d="M5 3h9l5 5v13H5zM14 3v5h5M9 13h6M9 17h4"/>',
  ajustes: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  editar: '<path d="m4 20 1-4.500L16 4.500l3.500 3.500L8.500 19zM13.500 7l3.500 3.500"/>',
  eliminar: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  nuevo: '<path d="M12 5v14M5 12h14"/>',
  restaurar: '<path d="M5 12a7.500 7.500 0 1 0 2.500-5.500L4 10M4 4.500V10h5.500"/>',
  camara: '<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.6"/>',
  subir: '<path d="M12 15V4M7.500 8.500 12 4l4.500 4.500M4 15v5h16v-5"/>',
  descargar: '<path d="M12 4v11M7.500 10.500 12 15l4.500-4.500M4 15v5h16v-5"/>',
  clave: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l2.500 2.500"/>',
};
export const icono = (n) => crudo(`<svg class="icono" viewBox="0 0 24 24" aria-hidden="true">${TRAZOS[n]}</svg>`);
