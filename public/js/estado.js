// Lo que comparten todas las pantallas. app.js conecta las funciones.
export const estado = { yo: null, tablero: null, carta: null, desfase: 0 };

const enlaces = {};
export const conectar = (e) => Object.assign(enlaces, e);
export const refrescar = () => enlaces.refrescar();
export const pintar = () => enlaces.pintar();
export const irA = (vista) => enlaces.irA(vista);

// Se mide con la hora del servidor: no importa si el reloj de la tablet está mal.
export const minutosDesde = (iso) => Math.max(0, Math.floor((Date.now() + estado.desfase - new Date(iso)) / 60_000));

/** Las comandas con lo que alguien ya pagó aparte, reunido en su mesa: para cocina y mozos sigue siendo el mismo pedido. */
export function juntas() {
  const todas = estado.tablero.comandas;
  const deOtra = (c) => c.parte_de && todas.some((x) => x.id === c.parte_de);
  return todas.filter((c) => !deOtra(c)).map((c) => {
    const partes = todas.filter((x) => x.parte_de === c.id);
    return partes.length ? { ...c, items: [...c.items, ...partes.flatMap((x) => x.items.map((i) => ({ ...i, pagado: true })))].sort((a, b) => a.tanda - b.tanda || a.id - b.id) } : c;
  });
}
