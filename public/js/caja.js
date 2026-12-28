// Apertura, gastos, ventas del turno y cierre de caja.
import { h, rpc, soles, aCampo, hora, METODOS, FACTURACION_LISTA, dialogo, leerMonto, hacer, aviso, destino } from './base.js';
import { estado, refrescar } from './estado.js';
import { ticket, anularMesa } from './cobro.js';
import { abrirComprobante } from './comprobantes.js';

let k = null;

const movimiento = (p_tipo, titulo, ejemplo) => dialogo({
  titulo,
  cuerpo: h`<label>Monto <input name="monto" inputmode="decimal" autocomplete="off" placeholder="0.00" autofocus></label>
    <label>Motivo <input name="motivo" maxlength="100" autocomplete="off" placeholder="${ejemplo}"></label>`,
  alEnviar: async ({ monto, motivo }) => { await rpc('mover_caja', { p_tipo, p_monto: leerMonto(monto), p_motivo: motivo }); await refrescar(); },
});

/** Cuánto sencillo se queda para la próxima apertura y cuánto se retira. */
function sencillo(efectivo) {
  const chica = estado.tablero.config.caja_chica;
  return h`<p class="linea"><span>Dejar de caja chica</span><b>${soles(chica)}</b></p>
    <p class="linea"><span>${efectivo >= chica ? 'Retirar' : 'Falta completar'}</span><b>${soles(Math.abs(efectivo - chica))}</b></p>`;
}

export default {
  cargar: async () => { k = await rpc('ver_caja'); },
  html() {
    if (!k) {
      return h`<div class="papel angosto"><h1>La caja está cerrada</h1><p>Cuenta el sencillo de la caja chica. Si no es este monto, corrígelo antes de abrir.</p>
        <label>Caja chica <input id="inicial" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${aCampo(estado.tablero.config.caja_chica)}"></label>
        <button class="principal ancho" data-a="abrir">Abrir caja</button></div>`;
    }
    const vendido = Object.values(k.por_metodo).reduce((s, v) => s + v, 0);
    return h`<div class="titulo"><div><h1>Caja abierta</h1><p>${k.usuario}, desde las ${hora(k.abierta_en)}</p></div>
        <div class="linea"><button data-a="gasto">Registrar gasto</button><button data-a="ingreso">Ingresar efectivo</button><button class="principal" data-a="cerrar">Cerrar caja</button></div></div>
      <div class="dos">
        <div class="apilado"><section class="papel"><h2>Efectivo que debe haber</h2><p class="monto">${soles(k.esperado)}</p>
          <p class="linea"><span>Caja chica</span><span>${soles(k.inicial)}</span></p>
          <p class="linea"><span>Ventas en efectivo</span><span>${soles(k.por_metodo.efectivo ?? 0)}</span></p>
          <p class="linea"><span>Ingresos</span><span>${soles(k.ingresos)}</span></p>
          <p class="linea"><span>Gastos</span><span>− ${soles(k.gastos)}</span></p>
          ${k.movimientos.length > 0 && h`<h2>Movimientos</h2><ul>${k.movimientos.map((m) => h`<li><div class="linea"><span>${m.motivo}</span><span>${m.tipo === 'gasto' && '− '}${soles(m.monto)}</span></div><small>${hora(m.creado)} · ${m.usuario}</small></li>`)}</ul>`}
        </section>
        ${estado.tablero.config.caja_chica > 0 && h`<section class="papel"><h2>Sencillo para la próxima apertura</h2>
          <p>Si cierras la caja ahora, de los ${soles(k.esperado)} en efectivo:</p>${sencillo(k.esperado)}</section>`}</div>
        <section class="papel"><h2>Ventas del turno</h2>
          ${METODOS.map(([m, nombre]) => h`<p class="linea"><span>${nombre}</span><span>${soles(k.por_metodo[m] ?? 0)}</span></p>`)}
          <p class="linea"><b>Total vendido</b><b>${soles(vendido)}</b></p>
          <p class="linea"><span>Caja chica</span><span>+ ${soles(k.inicial)}</span></p>
          ${k.ingresos > 0 && h`<p class="linea"><span>Ingresos</span><span>+ ${soles(k.ingresos)}</span></p>`}
          ${k.gastos > 0 && h`<p class="linea"><span>Gastos</span><span>− ${soles(k.gastos)}</span></p>`}
          <p class="linea total"><b>Total con caja chica</b><b>${soles(vendido + k.inicial + k.ingresos - k.gastos)}</b></p>
          ${k.ventas.length ? h`<ul>${k.ventas.map((v) => h`<li class="${v.estado}"><div class="linea"><span>N.º ${v.numero} · ${destino(v)}${v.parte && ' (una parte)'}</span><b>${soles(v.total)}</b></div>
            <div class="linea"><small>${hora(v.cobrado_en)} · ${v.metodos ?? ''}${v.estado === 'anulada' && ' · Anulada'}</small>
            <span>${v.estado === 'pagada' && h`<button class="chico suave" data-a="ticket" data-id="${v.id}">Ticket PDF</button>`}${v.estado === 'pagada' && estado.tablero.factura && FACTURACION_LISTA && h`<button class="chico suave" data-a="comprobante" data-id="${v.id}">Comprobante</button>`}${v.estado === 'pagada' && estado.yo.rol === 'admin' && h`<button class="chico suave" data-a="anular" data-id="${v.id}">Anular</button>`}</span></div></li>`)}</ul>` : h`<p class="vacio">Todavía no hay ventas en este turno.</p>`}
        </section>
      </div>`;
  },
  acciones: {
    abrir: (_, el) => hacer(el, async () => { await rpc('abrir_caja', { p_inicial: leerMonto(document.getElementById('inicial').value || '0') }); await refrescar(); }),
    gasto: () => movimiento('gasto', 'Registrar gasto', 'Ej.: fruta, hielo, servilletas'),
    ingreso: () => movimiento('ingreso', 'Ingresar efectivo', 'Ej.: más sencillo'),
    ticket: ({ id }, el) => hacer(el, async () => ticket(await rpc('ver_comanda', { p_id: Number(id) }))),
    comprobante: ({ id }, el) => hacer(el, () => abrirComprobante(k.ventas.find((v) => v.id === Number(id)))),
    anular: ({ id }, el) => hacer(el, () => anularMesa(id)),
    cerrar: () => {
      const abiertas = estado.tablero.comandas.filter((c) => c.estado === 'abierta').length;
      dialogo({
        titulo: 'Cerrar caja', boton: 'Cerrar caja',
        cuerpo: h`${abiertas > 0 && h`<p class="alerta">Quedan ${abiertas} comandas sin cobrar.</p>`}
          <p>Cuenta los billetes y monedas y escribe el total.</p>
          <label>Efectivo contado <input name="contado" inputmode="decimal" autocomplete="off" placeholder="0.00" autofocus></label>`,
        alEnviar: async ({ contado }) => {
          const r = await rpc('cerrar_caja', { p_contado: leerMonto(contado) });
          await refrescar();
          aviso(r.diferencia === 0 ? 'Caja cerrada. Cuadra exacto.' : `Caja cerrada. ${r.diferencia > 0 ? 'Sobran' : 'Faltan'} ${soles(Math.abs(r.diferencia))}.`, r.diferencia ? 'mal' : 'bien');
          if (estado.tablero.config.caja_chica > 0) dialogo({ titulo: 'Sencillo para la próxima apertura', cuerpo: h`<p>De los ${soles(r.contado)} que contaste:</p>${sencillo(r.contado)}` });
        },
      });
    },
  },
};
