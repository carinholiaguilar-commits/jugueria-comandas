// Fechas de los reportes. Todo con textos "2026-12-28": no depende de la zona horaria del equipo.
const MS_DIA = 86_400_000;
const aMs = (f) => Date.parse(`${f}T00:00:00Z`);
const aTexto = (ms) => new Date(ms).toISOString().slice(0, 10);
export const sumarDias = (f, n) => aTexto(aMs(f) + n * MS_DIA);
export const cuantosDias = (desde, hasta) => Math.round((aMs(hasta) - aMs(desde)) / MS_DIA) + 1;
export const nombreFecha = (f, opciones) => new Date(aMs(f)).toLocaleDateString('es-PE', { timeZone: 'UTC', ...opciones });

function limites(periodo, fecha) {
  const [a, m] = fecha.split('-').map(Number);
  if (periodo === 'semana') { const lunes = sumarDias(fecha, -((new Date(aMs(fecha)).getUTCDay() + 6) % 7)); return [lunes, sumarDias(lunes, 6)]; }
  if (periodo === 'mes') return [aTexto(Date.UTC(a, m - 1, 1)), aTexto(Date.UTC(a, m, 0))];
  if (periodo === 'anio') return [`${a}-01-01`, `${a}-12-31`];
  return [fecha, fecha];
}

/** El periodo que contiene `fecha`, sin pasarse de hoy, y con qué se compara: el anterior hasta la misma altura. */
export function rango(periodo, fecha, hoy) {
  const [desde, fin] = limites(periodo, fecha);
  const hasta = fin > hoy ? hoy : fin;
  const [antesDesde, antesFin] = limites(periodo, sumarDias(desde, -1));
  const misma = sumarDias(antesDesde, cuantosDias(desde, hasta) - 1);
  return { desde, hasta, fin, antes: { desde: antesDesde, hasta: hasta < fin && misma < antesFin ? misma : antesFin } };
}
/** De fecha a fecha: se compara con la misma cantidad de días, justo antes. */
export const rangoLibre = (desde, hasta) => ({ desde, hasta, fin: hasta, antes: { desde: sumarDias(desde, -cuantosDias(desde, hasta)), hasta: sumarDias(desde, -1) } });

/** Barras del gráfico, también los días en cero: por hora si es un día, por día hasta 31 y por mes si es más. */
export function barras({ desde, hasta, fin }, { dias, horas }) {
  if (desde === hasta && fin === hasta) {
    if (!horas.length) return [];
    const [a, b] = [horas[0].hora, horas.at(-1).hora];
    return Array.from({ length: b - a + 1 }, (_, i) => { const x = horas.find((y) => y.hora === a + i); const h = (a + i) % 12 || 12; const t = a + i < 12 ? 'a. m.' : 'p. m.';
      return { corto: `${h} ${t[0]}m`, largo: `${h} ${t}`, total: x?.total ?? 0, ventas: x?.ventas ?? 0 }; });
  }
  const porDia = new Map(dias.map((d) => [d.dia, d]));
  const todos = Array.from({ length: cuantosDias(desde, hasta) }, (_, i) => sumarDias(desde, i));
  if (todos.length <= 31) {
    return todos.map((f) => ({ corto: todos.length <= 7 ? nombreFecha(f, { weekday: 'short' }) : String(Number(f.slice(8))), largo: nombreFecha(f, { weekday: 'long', day: 'numeric', month: 'long' }), total: porDia.get(f)?.total ?? 0, ventas: porDia.get(f)?.ventas ?? 0 }));
  }
  const meses = new Map();
  for (const f of todos) {
    const k = f.slice(0, 7);
    if (!meses.has(k)) meses.set(k, { corto: nombreFecha(f, { month: 'short' }), largo: nombreFecha(f, { month: 'long', year: 'numeric' }), total: 0, ventas: 0 });
    const m = meses.get(k);
    m.total += porDia.get(f)?.total ?? 0;
    m.ventas += porDia.get(f)?.ventas ?? 0;
  }
  return [...meses.values()];
}
