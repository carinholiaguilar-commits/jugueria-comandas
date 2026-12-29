// Ventas del administrador: por día, semana, mes, año o de fecha a fecha, comparadas con el periodo anterior.
import { h, rpc, soles, fechaHora, hoyLima, nombreMetodo, hacer, errorDeCampo } from './base.js';
import { refrescar } from './estado.js';
import { rango, rangoLibre, sumarDias, nombreFecha, barras } from './periodos.js';

const PERIODOS = { dia: 'Hoy', semana: 'Semana', mes: 'Mes', anio: 'Año', fechas: 'Fechas' };
const ANTES = { dia: 'el día anterior', semana: 'la semana anterior', mes: 'el mes anterior', anio: 'el año anterior', fechas: 'los días anteriores' };
let periodo = 'dia';
let fecha = hoyLima(); // un día dentro del periodo que se mira
let libre = [hoyLima(), hoyLima()];
let sigueHoy = true; // si se deja la pantalla abierta de un día para otro, "Hoy" avanza solo
let r = null;
let rep = null;
let antes = null;

/** Los cierres antiguos solo contaban el efectivo; los nuevos dicen en qué forma de pago estuvo la diferencia. */
const diferenciaDe = (c) => (c.conteo ?? [{ esperado: c.esperado, contado: c.contado }]).filter((x) => x.contado !== x.esperado)
  .map((x) => `${x.contado > x.esperado ? 'Sobran' : 'Faltan'} ${soles(Math.abs(x.contado - x.esperado))}${x.metodo ? ` en ${nombreMetodo(x.metodo)}` : ''}`).join(' y ') || 'Cuadra';
const largo = (f) => nombreFecha(f, { weekday: 'long', day: 'numeric', month: 'long' });
const corto = (f) => nombreFecha(f, { day: 'numeric', month: 'short', year: 'numeric' });
function titulo() {
  if (periodo === 'dia') return largo(r.desde);
  if (periodo === 'mes') return nombreFecha(r.desde, { month: 'long', year: 'numeric' });
  if (periodo === 'anio') return `Año ${r.desde.slice(0, 4)}`;
  return r.desde === r.hasta ? corto(r.desde) : `Del ${corto(r.desde)} al ${corto(r.hasta)}`;
}

// ---------- Piezas ----------
function cambio(ahora, previo, formato, menosEsMejor = false) {
  if (ahora === null || !previo) return h`<small>Sin datos previos para comparar</small>`;
  const p = Math.round(((ahora - previo) / previo) * 100);
  const bien = p === 0 ? '' : (p > 0) !== menosEsMejor ? 'sube' : 'baja';
  return h`<small><b class="cambio ${bien}">${p > 0 ? '▲' : p < 0 ? '▼' : '='} ${Math.abs(p)} %</b> antes ${formato(previo)}</small>`;
}
const promedio = (x) => (x.ventas ? Math.round(x.total / x.ventas) : null);
const tabla = (nombre, columnas, filas, vacio) => h`<section class="papel"><h2>${nombre}</h2>${filas.length
  ? h`<div class="desliza"><table><thead><tr>${columnas.map((c) => h`<th>${c}</th>`)}</tr></thead><tbody>${filas.map((f) => h`<tr>${f.map((v) => h`<td>${v}</td>`)}</tr>`)}</tbody></table></div>`
  : h`<p class="vacio">${vacio}</p>`}</section>`;
/** Lista con una barra que muestra qué parte del total es cada cosa. */
const reparto = (nombre, filas, vacio) => {
  const total = filas.reduce((s, [, , v]) => s + v, 0);
  return h`<section class="papel"><h2>${nombre}</h2>${total ? h`<ul class="partes-de">${filas.map(([n, detalle, v]) => h`<li><p class="linea"><span><b>${n}</b>${detalle && h` <span class="vacio">${detalle}</span>`}</span><span>${soles(v)} · ${Math.round((v / total) * 100)} %</span></p>
    <i style="width:${Math.max(1, (v / total) * 100)}%"></i></li>`)}</ul>` : h`<p class="vacio">${vacio}</p>`}</section>`;
};

function grafico(bs, unidad) {
  const tope = Math.max(0, ...bs.map((b) => b.total)); // con el 0, un día todavía sin ventas no rompe la pantalla
  if (!tope) return '';
  const mejor = bs.findIndex((b) => b.total === tope);
  const cada = Math.ceil(bs.length / 12); // que las etiquetas no se encimen
  return h`<section class="papel"><h2>Ventas por ${unidad}</h2><p>Lo mejor: <b>${bs[mejor].largo}</b>, con ${soles(tope)}.</p>
    <div class="grafico" role="group" aria-label="Ventas por ${unidad}">${bs.map((b, i) => h`<div class="columna ${i < bs.length / 3 ? 'izq' : i > (bs.length * 2) / 3 && 'der'}" tabindex="0" aria-label="${b.largo}: ${soles(b.total)}, ${b.ventas} cuentas">
      <span class="globito"><b>${soles(b.total)}</b>${b.largo}<br>${b.ventas} ${b.ventas === 1 ? 'cuenta' : 'cuentas'}</span><span class="zona"><i style="height:${(b.total / tope) * 100}%"></i></span><small>${i % cada === 0 ? b.corto : ''}</small></div>`)}</div>
    <details><summary>Ver en tabla</summary><div class="desliza"><table><thead><tr><th>${unidad[0].toUpperCase() + unidad.slice(1)}</th><th>Cuentas</th><th>Venta</th></tr></thead><tbody>${bs.filter((b) => b.total).map((b) => h`<tr><td>${b.largo}</td><td>${b.ventas}</td><td>${soles(b.total)}</td></tr>`)}</tbody></table></div></details></section>`;
}

const NADA = 'Sin ventas en estas fechas.';
export const resumen = {
  cargar: async () => {
    const hoy = hoyLima();
    if (sigueHoy) fecha = hoy;
    const nuevo = periodo === 'fechas' ? rangoLibre(...libre) : rango(periodo, fecha, hoy);
    [rep, antes] = await Promise.all([nuevo, nuevo.antes].map((x) => rpc('reporte', { p_desde: x.desde, p_hasta: x.hasta })));
    r = nuevo;
  },
  html: () => {
    const bs = barras(r, rep);
    const unDia = r.desde === r.fin;
    const punta = rep.horas.reduce((m, x) => (!m || x.total > m.total ? x : m), null);
    const hora = (n) => `${n % 12 || 12} ${n < 12 ? 'a. m.' : 'p. m.'}`;
    const vendidos = rep.secciones.reduce((s, x) => s + x.cantidad, 0);
    return h`<div class="titulo"><h1>Ventas</h1></div>
    <nav class="partes-nav periodos" aria-label="Qué fechas ver">${Object.entries(PERIODOS).map(([k, n]) => h`<button data-a="periodo" data-id="${k}" aria-pressed="${String(k === periodo)}">${n}</button>`)}</nav>
    ${periodo === 'fechas' ? h`<div class="linea fechas"><label>Desde <input type="date" id="desde" value="${libre[0]}" max="${hoyLima()}"></label><label>Hasta <input type="date" id="hasta" value="${libre[1]}" max="${hoyLima()}"></label><button class="principal" data-a="ver">Ver</button></div>`
    : h`<div class="mover"><button data-a="mover" data-id="-1" aria-label="Ver ${ANTES[periodo]}">‹</button><b>${titulo()}</b><button data-a="mover" data-id="1" aria-label="Ver el siguiente" ${r.fin >= hoyLima() && h`disabled`}>›</button></div>`}
    <div class="cifras tres">
      <div><span>Se vendió</span><b>${soles(rep.total)}</b>${cambio(rep.total, antes.total, soles)}</div>
      <div><span>Cuentas cobradas</span><b>${rep.ventas}</b>${cambio(rep.ventas, antes.ventas, String)}</div>
      <div><span>Promedio por cuenta</span><b>${rep.ventas ? soles(promedio(rep)) : '—'}</b>${cambio(promedio(rep), promedio(antes), soles)}</div>
      <div><span>Demora de cocina</span><b>${rep.minutos === null ? '—' : `${rep.minutos} min`}</b>${cambio(rep.minutos, antes.minutos, (m) => `${m} min`, true)}</div>
      <div><span>Productos vendidos</span><b>${vendidos}</b><small>${rep.ventas ? `${(vendidos / rep.ventas).toFixed(1)} por cuenta` : 'Todavía ninguno'}</small></div>
      <div><span>Hora con más venta</span><b>${punta ? hora(punta.hora) : '—'}</b><small>${punta ? `${soles(punta.total)} en esa hora` : 'Todavía sin ventas'}</small></div></div>
    <p class="vacio">Se compara con ${ANTES[periodo]}${r.antes.desde === r.antes.hasta ? ` (${largo(r.antes.desde)}, completo)` : ` (del ${corto(r.antes.desde)} al ${corto(r.antes.hasta)})`}.</p>
    ${grafico(bs, unDia ? 'hora' : bs[0]?.largo.includes(',') ? 'día' : 'mes')}
    <div class="dos">
      ${tabla('Lo más pedido', ['Producto', 'Sección', 'Cantidad', 'Venta'], rep.productos.map((p) => [p.nombre, p.categoria, p.cantidad, soles(p.monto)]), NADA)}
      ${reparto('Ventas por sección', rep.secciones.map((x) => [x.nombre, `${x.cantidad} vendidos`, x.monto]), NADA)}
      ${reparto('Cómo pagaron', rep.metodos.map((m) => [nombreMetodo(m.metodo), '', m.monto]), 'Sin cobros en estas fechas.')}
      ${tabla('Quién tomó los pedidos', ['Nombre', 'Cuentas', 'Venta'], rep.equipo.map((e) => [e.nombre, e.ventas, soles(e.monto)]), NADA)}
      ${tabla('Cierres de caja', ['Cierre', 'Cajero', 'Debía haber', 'Contó', 'Diferencia'], rep.cierres.map((c) => [fechaHora(c.cerrada_en), c.usuario, `${soles(c.esperado)}${c.conteo ? '' : ' (solo efectivo)'}`, soles(c.contado), diferenciaDe(c)]), 'Sin cierres en estas fechas.')}
      ${tabla('Anulaciones', ['Comanda', 'Producto', 'Monto', 'Quién', 'Motivo'], rep.anulados.map((a) => [`N.º ${a.numero}`, `${a.cantidad} × ${a.nombre}`, soles(a.monto), a.usuario, a.motivo]), 'Nadie anuló nada en estas fechas.')}
    </div>`;
  },
  acciones: {
    periodo: ({ id }, el) => hacer(el, async () => { periodo = id; fecha = hoyLima(); sigueHoy = true; await refrescar(); }),
    mover: ({ id }, el) => hacer(el, async () => { fecha = id === '1' ? sumarDias(r.fin, 1) : r.antes.desde; sigueHoy = false; await refrescar(); }),
    ver: (_, el) => hacer(el, async () => {
      const [d, a] = ['desde', 'hasta'].map((id) => document.getElementById(id).value);
      if (!d || !a || d > a) throw errorDeCampo('Revisa las fechas.');
      libre = [d, a];
      await refrescar();
    }),
  },
};
