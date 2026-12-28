// Historial: las mesas y los pedidos para llevar que ya se fueron, por día. Lo activo está en Mesas.
import { h, rpc, soles, hora, hoyLima, METODOS, nombreMetodo, conJarra, hacer } from './base.js';
import { estado, refrescar, pintar } from './estado.js';
import { sumarDias, nombreFecha } from './periodos.js';
import { ticket, anularMesa } from './cobro.js';

let elegido = null; // null = hoy: si la pantalla queda abierta de un día para otro, avanza sola
let abierta = null;
let lista = [];
let metodo = ''; // '' = todos los pagos
const dia = () => elegido ?? hoyLima();
const ir = (f) => { elegido = f >= hoyLima() ? null : f; abierta = null; return refrescar(); };

const totalDe = (c) => c.partes.reduce((s, x) => s + x.total, c.estado === 'pagada' ? c.total : 0);
/** Todo lo que se cobró de verdad en una mesa, también lo que alguien pagó aparte. */
const pagosDe = (c) => [...c.partes.flatMap((x) => x.pagos ?? []), ...(c.estado === 'pagada' ? c.pagos : [])];
const pagadoCon = (c, m) => pagosDe(c).reduce((s, p) => s + (p.metodo === m ? p.monto : 0), 0);
const cuanto = (c) => (metodo ? pagadoCon(c, metodo) : totalDe(c));
const unicos = (xs) => [...new Set(xs)];

function detalle(c) {
  return h`<div class="detalle-historial">
    ${c.motivo && h`<p class="alerta">Anulada por ${c.items.findLast((i) => i.anulado_por)?.anulado_por ?? c.usuario}: ${c.motivo}</p>`}
    <ul>${c.items.map((i) => h`<li class="${i.estado === 'anulado' && 'anulado'}"><div class="linea"><span>${i.cantidad} × ${conJarra(i)}</span><span>${soles(i.precio * i.cantidad)}</span></div>
      <small>${[i.categoria, c.mesa && i.llevar && 'Para llevar', i.nota, `pidió ${hora(i.enviado_en)}, ${i.usuario}`, i.estado === 'anulado' && `anulado: ${i.motivo}`].filter(Boolean).join(' · ')}</small></li>`)}
      ${c.partes.map((x) => h`<li><div class="linea"><span>Pagó aparte: ${x.items.map((i) => `${i.cantidad} ${conJarra(i)}`).join(', ')}</span><span>${soles(x.total)}</span></div>
        <div class="linea"><small>N.º ${x.numero} · ${hora(x.cobrado_en)}${x.pagos?.length > 0 && ` · ${x.pagos.map((p) => `${nombreMetodo(p.metodo)} ${soles(p.monto)}`).join(', ')}`}</small><button class="chico suave" data-a="ticket" data-id="${x.id}">Ticket PDF</button></div></li>`)}</ul>
    ${c.estado === 'pagada' && h`<div class="linea"><small>Cobró ${c.cajero}${c.pagos.length > 1 && `: ${c.pagos.map((p) => `${nombreMetodo(p.metodo)} ${soles(p.monto)}`).join(', ')}`}</small><button class="chico" data-a="ticket" data-id="${c.id}">Ticket PDF</button></div>`}
    ${(c.estado === 'pagada' || c.partes.length > 0) && estado.yo.rol === 'admin' && h`<button class="chico anular-mesa" data-a="anular" data-id="${c.id}">Anular ${c.mesa ? 'esta mesa' : 'este pedido'}</button>`}</div>`;
}

function visita(c) {
  const ver = abierta === c.id;
  const mozos = unicos(c.items.map((i) => i.usuario)).join(', ') || c.usuario;
  return h`<li><button class="visita" data-a="ver" data-id="${c.id}" aria-expanded="${String(ver)}">
      <span><strong>${c.mesa ?? (c.cliente || 'Barra')}</strong><small>N.º ${c.numero} · ${hora(c.creado)}${c.cobrado_en && ` a ${hora(c.cobrado_en)}`} · Atendió ${mozos}</small></span>
      <span class="cuanto-fue"><b>${soles(cuanto(c))}</b><small>${c.estado === 'anulada' && !metodo ? 'Anulada' : metodo && cuanto(c) !== totalDe(c) ? `${nombreMetodo(metodo)}, de ${soles(totalDe(c))}` : unicos(pagosDe(c).map((p) => nombreMetodo(p.metodo))).join(' y ')}</small></span></button>
    ${ver && detalle(c)}</li>`;
}

const grupo = (titulo, cs, vacio) => h`<section class="papel"><h2>${titulo} <span class="conteo">${cs.length}</span></h2>
  ${cs.length ? h`<p>${metodo ? `Pagado con ${nombreMetodo(metodo)}` : 'Total'}: <b>${soles(cs.reduce((s, c) => s + cuanto(c), 0))}</b></p><ul class="visitas">${cs.map(visita)}</ul>` : h`<p class="vacio">${vacio}</p>`}</section>`;

/** Filtro por forma de pago, con lo cobrado en el día con cada una. */
const filtro = () => h`<nav class="partes-nav por-pago" aria-label="Filtrar por forma de pago">${[['', 'Todos'], ...METODOS].map(([m, n]) => h`<button data-a="metodo" data-id="${m}" aria-pressed="${String(m === metodo)}">${n}<small>${soles(lista.reduce((s, c) => s + (m ? pagadoCon(c, m) : totalDe(c)), 0))}</small></button>`)}</nav>`;
const seVe = (c) => !metodo || pagadoCon(c, metodo) > 0;
const vacio = (que) => (metodo ? `${que} pagado con ${nombreMetodo(metodo)} este día.` : `${que} cobrado este día.`);

export const historial = {
  cargar: async () => { lista = await rpc('historial', { p_dia: dia() }); },
  html: () => h`<div><h1>Historial</h1><p>Mesas y pedidos para llevar que ya se cobraron. Toca uno para ver qué pidió.</p></div>
    <div class="mover"><button data-a="mover" data-id="-1" aria-label="Día anterior">‹</button><b>${dia() === hoyLima() && 'Hoy, '}${nombreFecha(dia(), { weekday: 'long', day: 'numeric', month: 'long' })}</b><button data-a="mover" data-id="1" aria-label="Día siguiente" ${dia() >= hoyLima() && h`disabled`}>›</button></div>
    <div class="linea fechas"><label>Ir a otra fecha <input type="date" id="fecha-historial" value="${dia()}" max="${hoyLima()}"></label><button data-a="buscar">Ver</button></div>
    ${filtro()}
    <div class="dos">${grupo('Mesas', lista.filter((c) => c.mesa && seVe(c)), vacio('Ningún pedido de mesa'))}
      ${grupo('Para llevar', lista.filter((c) => !c.mesa && seVe(c)), vacio('Ningún pedido para llevar'))}</div>`,
  alEntrar: () => { abierta = null; metodo = ''; },
  acciones: {
    mover: ({ id }, el) => hacer(el, () => ir(sumarDias(dia(), Number(id)))),
    buscar: (_, el) => hacer(el, () => ir(document.getElementById('fecha-historial').value || hoyLima())),
    metodo: ({ id }) => { metodo = id; abierta = null; pintar(); },
    ver: ({ id }) => { abierta = abierta === Number(id) ? null : Number(id); pintar(); },
    anular: ({ id }, el) => hacer(el, () => anularMesa(id)),
    ticket: ({ id }, el) => hacer(el, async () => ticket(await rpc('ver_comanda', { p_id: Number(id) }))),
  },
};
