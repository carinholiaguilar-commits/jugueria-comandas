// Pantalla de cocina y lista de agotados.
import { h, rpc, hacer, foto, destino, hora, dialogo, aviso, errorDeCampo, buscador, cuantoQueda, conJarra } from './base.js';
import { estado, refrescar, pintar, juntas, minutosDesde } from './estado.js';
import { chips, porSeccion, enCuadros } from './salon.js';

// Un ticket es una tanda: lo que se pidió de una sola vez.
function tickets() {
  // Primero lo que llegó primero: así cocina prepara y el mozo lleva en el orden en que pidieron.
  return juntas().flatMap((c) => [...new Set(c.items.map((i) => i.tanda))].map((tanda) => {
    const items = c.items.filter((i) => i.tanda === tanda);
    return { c, tanda, items, desde: items[0].enviado_en };
  })).sort((a, b) => new Date(a.desde) - new Date(b.desde) || a.items[0].id - b.items[0].id);
}
const tiene = (t, ...estados) => t.items.some((i) => estados.includes(i.estado));

function ticket(t, i) {
  const min = minutosDesde(t.desde);
  const { min_aviso: pronto, min_demora: demora } = estado.tablero.config;
  const nivel = min >= demora ? 'nivel-rojo' : min >= pronto ? 'nivel-naranja' : 'nivel-verde';
  const de = (...e) => t.items.filter((i) => e.includes(i.estado)).map((i) => i.id).join();
  return h`<article class="ticket ${nivel}">
    <header><span class="turno" aria-label="Turno ${i + 1}">${i + 1}</span><div>${i === 0 && h`<small class="primero">Atender primero</small>`}<strong>${destino(t.c)}</strong><span>Pidió ${hora(t.desde)} · N.º ${t.c.numero}${t.tanda > 1 && ' · agregado'} · ${t.items[0].usuario}${t.c.estado === 'pagada' && ' · ya pagó'}</span></div>
      <b>${min} min${nivel === 'nivel-rojo' && h`<small>Demorado</small>`}</b></header>
    <ul>${t.items.filter((i) => i.estado !== 'entregado').map((i) => h`<li><button class="${i.estado}" data-a="item" data-id="${i.id}" data-estado="${i.estado}" ${i.estado === 'anulado' && h`disabled`}>
      <span class="cuanto">${i.cantidad}</span>
      <span><small class="tipo" style="--color:${i.color}">${i.categoria}</small><strong>${i.nombre}</strong>
        ${i.jarra && h`<mark class="jarra">Jarra</mark>`}${i.llevar && t.c.mesa && h`<mark class="llevar">Para llevar</mark>`}${i.opciones.filter((o) => !o.habitual).map((o) => h`<mark>${o.nombre}</mark>`)}
        ${i.nota && h`<em>${i.nota}</em>`}
        ${i.estado === 'listo' && h`<small>Salió ${hora(i.listo_en)}, marcó ${i.listo_por}</small>`}
        ${i.estado === 'anulado' && h`<em>Anulado, no preparar</em>`}</span>
      <span class="marca" aria-label="${i.estado}">${i.estado === 'listo' ? '✓' : ''}</span>
    </button></li>`)}</ul>
    <footer>${tiene(t, 'pendiente') && h`<button data-a="avanzar" data-ids="${de('pendiente')}" data-estado="preparando">Empezar</button>`}
      <button class="principal" data-a="avanzar" data-ids="${de('pendiente', 'preparando')}" data-estado="listo">Todo listo</button></footer>
  </article>`;
}

/** Para ponerse al día: saca de cocina lo que ya se sirvió y nadie marcó. No anula nada, la venta queda igual. */
function yaEntregados() {
  const pendientes = tickets().filter((t) => tiene(t, 'pendiente', 'preparando'));
  dialogo({
    titulo: '¿Cuáles ya se entregaron?', boton: 'Marcar entregados',
    cuerpo: h`<p>Salen de la pantalla de Cocina. No se anulan: la venta queda igual.</p>${pendientes.map((t) => {
      const items = t.items.filter((i) => !['entregado', 'anulado'].includes(i.estado));
      return h`<label class="casilla"><input type="checkbox" name="listo" value="${items.map((i) => i.id).join()}"><span><b>${destino(t.c)}</b> · pidió ${hora(t.desde)}${t.c.estado === 'pagada' && ' · ya pagó'}<br>${items.map((i) => `${i.cantidad} ${conJarra(i)}`).join(', ')}</span></label>`;
    })}`,
    alEnviar: async (_, f) => {
      const elegidos = [...f.querySelectorAll('input:checked')];
      if (!elegidos.length) throw errorDeCampo('Marca los pedidos que ya se entregaron.');
      await rpc('avanzar_items', { p_ids: elegidos.flatMap((x) => x.value.split(',').map(Number)), p_estado: 'entregado' });
      await refrescar();
      aviso(elegidos.length === 1 ? 'Un pedido entregado' : `${elegidos.length} pedidos entregados`);
    },
  });
}

const avanzar = (el, ids, p_estado) => hacer(el, async () => { await rpc('avanzar_items', { p_ids: ids, p_estado }); await refrescar(); });

export const cocina = {
  html() {
    const todos = tickets();
    const activos = todos.filter((t) => tiene(t, 'pendiente', 'preparando'));
    const listos = todos.filter((t) => tiene(t, 'listo') && !tiene(t, 'pendiente', 'preparando'));
    return h`<div class="titulo"><h1>Por preparar</h1><p>${activos.length ? `${activos.length} ${activos.length === 1 ? 'pedido' : 'pedidos'}, en orden de llegada` : ''}</p>${activos.length > 0 && h`<button data-a="yaEntregados">Marcar los ya entregados</button>`}</div>
      ${activos.length ? h`<div class="tickets">${activos.map(ticket)}</div>` : h`<p class="vacio grande">Todo al día. Los pedidos nuevos aparecen aquí solos.</p>`}
      ${listos.length > 0 && h`<div><h2>Salieron de cocina, falta entregar</h2><p>Llévalos en este orden.</p></div><div class="listos">${listos.map((t, i) => { const ids = t.items.filter((x) => x.estado === 'listo').map((x) => x.id).join(); return h`<div class="papel linea">
        <span class="salio"><i>${i + 1}</i><span><b>${destino(t.c)}</b> · pidió ${hora(t.desde)} · ${t.items.filter((i) => i.estado === 'listo').map((i) => `${i.cantidad} ${conJarra(i)} (${i.categoria})`).join(', ')}<small>${t.items.filter((i) => i.estado === 'listo').slice(-1).map((i) => `Salió ${hora(i.listo_en)}, marcó ${i.listo_por}`)}</small></span></span>
        <span class="hechos"><button class="chico suave" data-a="avanzar" data-ids="${ids}" data-estado="preparando">Deshacer</button><button class="chico" data-a="avanzar" data-ids="${ids}" data-estado="entregado">Entregado</button></span></div>`; })}</div>`}`;
  },
  acciones: {
    yaEntregados,
    item: ({ id, estado: e }, el) => avanzar(el, [Number(id)], e === 'listo' ? 'preparando' : 'listo'),
    avanzar: ({ ids, estado: e }, el) => avanzar(el, ids.split(',').map(Number), e),
  },
};

let seccion = 0;
let busqueda = '';
const situacion = (p, c) => ({ hoy: 'Agotado hoy', indefinido: 'Sin fecha de vuelta' }[p.agotado] ?? (p.quedan != null ? cuantoQueda(p.quedan, c) : 'Hay'));

const ficha = (p, c) => h`<button class="producto ${p.agotado && 'agotado'}" data-a="abrir" data-id="${p.id}">${foto(p, c)}<strong>${p.nombre}</strong>
  <span class="precio">${situacion(p, c)}</span>${p.ayer && !p.agotado && h`<small>Ayer se agotó</small>`}</button>`;

// Una sola pregunta con respuestas grandes: se entiende sin explicación y sirve para agotar y para volver a habilitar.
function preguntar(p) {
  const c = estado.carta.categorias.find((x) => x.id === p.categoria_id);
  const marcar = (d, boton, p_estado, p_quedan = null) => hacer(boton, async () => {
    await rpc('marcar_agotado', { p_id: p.id, p_estado, p_quedan });
    d.close();
    await refrescar();
    aviso(`${p.nombre}: ${p_estado === 'hay' ? (p_quedan ? cuantoQueda(p_quedan, c).toLowerCase() : 'sí hay') : p_estado === 'hoy' ? 'agotado por hoy' : 'agotado hasta nuevo aviso'}`);
  });
  dialogo({
    titulo: `${p.nombre}: ¿hay?`, clase: 'pregunta',
    cuerpo: h`<div class="ficha">${foto(p, c)}<p><b>${situacion(p, c)}</b><small>${c.nombre}</small></p></div>
      <button type="button" class="respuesta si" data-m="hay"><b>Sí hay</b><span>Se vende normal</span></button>
      <div class="respuesta pocos"><b>Quedan pocos</b><span>Toca ${c.jarras ? 'cuántas jarras' : 'cuántos'} quedan. Al venderse se descuentan solos y, al llegar a cero, se marca agotado.</span>
        <div class="numeros">${[1, 2, 3, 4, 5, 6, 8, 10].map((n) => h`<button type="button" data-n="${n}" aria-pressed="${String(p.quedan === n)}">${n}</button>`)}</div>
        <div class="linea"><input name="otro" inputmode="numeric" maxlength="3" autocomplete="off" aria-label="Otra cantidad" placeholder="Otra cantidad"><button type="button" data-otro>Guardar</button></div></div>
      <button type="button" class="respuesta no" data-m="hoy"><b>Se acabó por hoy</b><span>Vuelve solo mañana a las 3 a. m.</span></button>
      <button type="button" class="respuesta no" data-m="indefinido"><b>Va a demorar</b><span>Queda agotado hasta que lo habilites</span></button>`,
    alMontar: (f, d) => {
      f.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => marcar(d, b, b.dataset.m); });
      f.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => marcar(d, b, 'hay', Number(b.dataset.n)); });
      const otro = f.querySelector('[data-otro]');
      otro.onclick = () => {
        const n = Number(f.otro.value.trim());
        if (!Number.isInteger(n) || n < 1) return aviso('Escribe un número. Ejemplo: 12', 'mal');
        return marcar(d, otro, 'hay', n);
      };
      f.onsubmit = (e) => { e.preventDefault(); otro.click(); };
    },
  });
}

export const agotados = {
  buscar: (t) => { busqueda = t; },
  resultados() {
    const { categorias, productos } = estado.carta;
    const suya = (p) => categorias.find((c) => c.id === p.categoria_id);
    const grupo = (titulo, texto, ps) => ps.length > 0 && h`<section class="grupo"><h2>${titulo} <span class="conteo">${ps.length}</span></h2><p>${texto}</p><div class="productos">${ps.map((p) => ficha(p, suya(p)))}</div></section>`;
    const todo = porSeccion(estado.carta, seccion, busqueda, enCuadros(ficha));
    if (busqueda.trim() || seccion) return todo;
    return h`${estado.tablero.falta_revisar && grupo('Ayer se agotaron', 'Pregunta si hoy ya hay.', productos.filter((p) => p.ayer && !p.agotado))}
      ${grupo('Agotados ahora', 'Toca uno cuando vuelva a haber.', productos.filter((p) => p.agotado))}
      ${grupo('Quedan pocos', 'Se descuentan solos con cada pedido.', productos.filter((p) => !p.agotado && p.quedan != null))}${todo}`;
  },
  html: () => h`<div><h1>¿Qué hay hoy?</h1><p>Toca un producto para decir si hay, si quedan pocos o si se acabó.</p></div>
    <div class="filtros">${buscador(busqueda, 'Buscar un producto')}${chips(estado.carta.categorias, busqueda.trim() ? null : seccion, 'seccion')}</div>
    <div id="resultados">${agotados.resultados()}</div>`,
  alEntrar: () => { seccion = 0; busqueda = ''; },
  acciones: {
    seccion: ({ id }) => { seccion = Number(id); busqueda = ''; document.activeElement?.blur(); pintar(); },
    abrir: ({ id }) => preguntar(estado.carta.productos.find((p) => p.id === Number(id))),
  },
};
