// Boletas, facturas y notas de crédito: elegirlas al cobrar, enviarlas, imprimirlas y ver qué dijo SUNAT.
import { h, crudo, sb, rpc, soles, aCampo, fechaHora, hoyLima, dialogo, hacer, aviso, amigable, errorDeCampo } from './base.js';
import { estado, refrescar } from './estado.js';
import { qrSvg } from './qr.js';

const TIPOS = { boleta: 'Boleta', factura: 'Factura', nota_credito: 'Nota de crédito' };
const MOTIVOS = [['01', 'Se anula la venta'], ['06', 'El cliente devolvió todo'], ['02', 'El RUC está equivocado']];
export const numeroDe = (c) => (c.numero ? `${c.serie}-${String(c.numero).padStart(8, '0')}` : 'sin número todavía');
const nombreDe = (c) => `${TIPOS[c.tipo]} ${numeroDe(c)}`;
const emitido = (c) => ['aceptado', 'anulado'].includes(c.estado);

// ---------- Funciones del servidor ----------
async function invocar(nombre, body) {
  const { data, error } = await sb.functions.invoke(nombre, { body });
  if (error) throw errorDeCampo(`No responde la función "${nombre}". Revisa el internet y que esté desplegada en Supabase.`);
  return data;
}
export const conexion = () => invocar('comprobante', { accion: 'estado' });
const enviar = (id, confirmado = false) => invocar('comprobante', { accion: 'emitir', id, confirmado });

/** Prepara y envía el comprobante de una venta ya cobrada. Nunca lanza error: la venta ya está hecha y no debe repetirse. */
export async function facturar(comanda_id, cliente) {
  try {
    const c = await rpc('crear_comprobante', { p: { comanda_id, ...cliente } });
    return emitido(c) ? { ok: true, comprobante: c } : await enviar(c.id);
  } catch (e) {
    return { ok: false, mensaje: `${amigable(e)} La venta sí quedó cobrada; puedes emitir el comprobante después.` };
  }
}

// ---------- Datos del cliente ----------
export function rucValido(v) {
  if (!/^(10|15|16|17|20)\d{9}$/.test(v)) return false;
  const suma = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((s, p, i) => s + p * Number(v[i]), 0);
  return (11 - (suma % 11)) % 10 === Number(v[10]);
}
const tarjeta = (valor, titulo, texto, marcada) => h`<label class="destino"><input type="radio" name="comprobante" value="${valor}" ${marcada && h`checked`}><span><b>${titulo}</b><small>${texto}</small></span></label>`;

/** Ticket, boleta o factura, con los datos que pide cada una. */
export const camposComprobante = ({ ticket = true, previo } = {}) => h`<fieldset class="comprobante"><legend>¿Qué le das al cliente?</legend>
    <div class="destinos">${ticket && tarjeta('ticket', 'Ticket', 'Sin SUNAT', true)}
      ${(!previo?.numero || previo.tipo === 'boleta') && tarjeta('boleta', 'Boleta', 'DNI opcional', !ticket && previo?.tipo !== 'factura')}
      ${(!previo?.numero || previo.tipo === 'factura') && tarjeta('factura', 'Factura', 'Con RUC', previo?.tipo === 'factura')}</div>
    <div class="cliente" hidden><label><span data-doc></span> <span class="con-boton"><input name="cliente_doc" maxlength="12" inputmode="numeric" autocomplete="off" value="${previo?.cliente_doc ?? ''}"><button type="button" data-buscar>Buscar</button></span></label>
      <label><span data-nombre></span> <input name="cliente_nombre" maxlength="100" autocomplete="off" value="${previo?.cliente_nombre ?? ''}"></label>
      <label data-direccion>Dirección <input name="cliente_direccion" maxlength="100" autocomplete="off" value="${previo?.cliente_direccion ?? ''}"></label></div></fieldset>`;

export function montarComprobante(f) {
  const actualizar = () => {
    const tipo = f.comprobante.value;
    f.querySelector('.cliente').hidden = tipo === 'ticket';
    f.querySelector('[data-direccion]').hidden = tipo !== 'factura';
    f.querySelector('[data-doc]').textContent = tipo === 'factura' ? 'RUC' : 'DNI (vacío si no lo da)';
    f.querySelector('[data-nombre]').textContent = tipo === 'factura' ? 'Razón social' : 'Nombre';
  };
  f.querySelectorAll('[name=comprobante]').forEach((r) => r.addEventListener('change', actualizar));
  f.querySelector('[data-buscar]').onclick = (e) => hacer(e.target, async () => {
    const numero = f.cliente_doc.value.trim();
    if (!/^(\d{8}|\d{11})$/.test(numero)) throw errorDeCampo('El DNI tiene 8 números y el RUC, 11.');
    const r = await invocar('consulta-documento', { numero }).catch(() => ({ mensaje: 'La búsqueda no está disponible. Escribe los datos a mano.' }));
    if (r.mensaje) aviso(r.mensaje, 'mal');
    if (!r.ok) return;
    f.cliente_nombre.value = r.nombre;
    f.cliente_direccion.value = r.direccion;
  });
  actualizar();
}

/** null si eligió ticket. Se revisa antes de cobrar, para no cobrar y recién ahí descubrir que falta un dato. */
export function leerComprobante(d, total) {
  const tipo = d.comprobante;
  if (!tipo || tipo === 'ticket') return null;
  const doc = d.cliente_doc.trim().toUpperCase();
  const cliente_tipo = !doc ? 'ninguno' : /^\d{11}$/.test(doc) ? 'ruc' : /^\d{8}$/.test(doc) ? 'dni' : 'ce';
  if (tipo === 'factura' && cliente_tipo !== 'ruc') throw errorDeCampo('La factura necesita el RUC del cliente: 11 números.');
  if (cliente_tipo === 'ruc' && !rucValido(doc)) throw errorDeCampo('El RUC no es válido. Revisa los 11 números.');
  if (cliente_tipo === 'ce' && !/^[A-Z0-9]{6,12}$/.test(doc)) throw errorDeCampo('Revisa el documento. El DNI tiene 8 números.');
  if (!doc && d.cliente_nombre.trim()) throw errorDeCampo('Escribe también el documento, o borra el nombre.');
  if (doc && !d.cliente_nombre.trim()) throw errorDeCampo(tipo === 'factura' ? 'Escribe la razón social.' : 'Escribe el nombre del cliente.');
  if (tipo === 'factura' && !d.cliente_direccion.trim()) throw errorDeCampo('La factura necesita la dirección del cliente.');
  if (!doc && total > 70000) throw errorDeCampo('Una boleta de más de S/ 700 necesita el documento y el nombre del cliente.');
  return { tipo, cliente_tipo, cliente_doc: doc, cliente_nombre: d.cliente_nombre.trim(), cliente_direccion: tipo === 'factura' ? d.cliente_direccion.trim() : '' };
}

// ---------- Impresión ----------
const TITULOS = { boleta: 'BOLETA DE VENTA ELECTRÓNICA', factura: 'FACTURA ELECTRÓNICA', nota_credito: 'NOTA DE CRÉDITO ELECTRÓNICA' };
const DOCS = { dni: 'DNI', ruc: 'RUC', ce: 'C. E.' };
export async function imprimirComprobante(c) {
  const f = await rpc('ver_facturacion');
  const t = document.getElementById('ticket');
  t.className = 'hoja-ticket';
  t.innerHTML = h`${window.DEMO && h`<p><b>DEMOSTRACIÓN. SIN VALOR.</b></p>`}<h1>${f.nombre_comercial || estado.tablero.config.negocio}</h1>
    <p>${f.razon_social}<br>RUC ${f.ruc}<br>${[f.direccion, f.distrito, f.provincia, f.departamento].filter(Boolean).join(', ')}</p>
    <p><b>${TITULOS[c.tipo]}<br>${numeroDe(c)}</b><br>${fechaHora(c.emitido_en)}</p>
    ${c.ref && h`<p>Corrige: ${nombreDe(c.ref)}<br>Motivo: ${c.sustento}</p>`}
    <p>${c.cliente_tipo === 'ninguno' ? 'Cliente: CLIENTES VARIOS' : h`Cliente: ${c.cliente_nombre}<br>${DOCS[c.cliente_tipo]}: ${c.cliente_doc}${c.cliente_direccion && h`<br>${c.cliente_direccion}`}`}</p>
    <table>${c.items.map((i) => h`<tr><td>${i.cantidad}</td><td>${i.nombre}</td><td>${aCampo(i.total)}</td></tr>`)}</table>
    <p class="linea"><span>${c.tasa ? 'Op. gravada' : 'Op. exonerada'}</span><span>${soles(c.base)}</span></p>
    <p class="linea"><span>IGV${c.tasa > 0 && ` (${c.tasa / 100} %)`}</span><span>${soles(c.igv)}</span></p>
    <p class="total"><span>TOTAL</span><span>${soles(c.total)}</span></p>
    <p>SON: ${c.letras}</p>${c.tipo !== 'nota_credito' && h`<p>Al contado</p>`}
    <div class="qr">${crudo(qrSvg(c.qr, '#000', 'M'))}</div>
    ${c.hash && h`<p><small>Resumen: ${c.hash}</small></p>`}
    <p><small>Representación impresa de la ${TITULOS[c.tipo].toLowerCase()}.</small></p><p>¡Gracias!</p>`;
  window.print();
}

// ---------- Emitir después de cobrar ----------
function avisarResultado(r) {
  if (r.ok) return aviso(`${nombreDe(r.comprobante)}: emitida`);
  if (r.codigo === 'confirmar') {
    return dialogo({ titulo: 'Revisa antes de reintentar', boton: 'Ya revisé y no salió. Reintentar',
      cuerpo: h`<p>${r.mensaje}</p><p>Si ya salió, no lo reintentes: se repetiría.</p>`,
      alEnviar: async () => { avisarResultado(await enviar(r.comprobante.id, true)); await refrescar(); } });
  }
  return aviso(r.mensaje, 'mal');
}
const formEmitir = (comanda_id, total, previo) => dialogo({
  titulo: previo ? 'Corregir y enviar' : 'Boleta o factura', boton: 'Emitir',
  cuerpo: h`<p class="monto">${soles(total)}</p>${previo?.mensaje && h`<p class="alerta">${previo.mensaje}</p>`}${camposComprobante({ ticket: false, previo })}`,
  alMontar: montarComprobante,
  alEnviar: async (d) => { avisarResultado(await facturar(comanda_id, leerComprobante(d, total))); await refrescar(); },
});
/** Desde Caja: muestra el comprobante de la venta o deja emitirlo. */
export async function abrirComprobante({ id, total }) {
  const c = await rpc('comprobante_de', { p_comanda: id });
  if (!c) return formEmitir(id, total);
  const [texto] = situacion(c);
  dialogo({ titulo: nombreDe(c), cuerpo: h`<p class="monto">${soles(c.total)}</p><p>${texto}. ${c.mensaje}</p>${emitido(c) ? h`<button type="button" class="ancho" data-imprimir>Imprimir</button>` : h`<p>Termina de enviarlo en Comprobantes.</p>`}`,
    alMontar: (f) => { const b = f.querySelector('[data-imprimir]'); if (b) b.onclick = () => hacer(b, () => imprimirComprobante(c)); } });
}

// ---------- Lista ----------
function situacion(c) {
  if (c.estado === 'pendiente') return ['Falta enviarlo', 'mal'];
  if (c.estado === 'enviando') return ['Enviando', ''];
  if (c.estado === 'error') return ['No sabemos si llegó', 'mal'];
  if (c.estado === 'rechazado') return ['No se emitió: hay que corregirlo', 'mal'];
  if (c.estado === 'anulado') return ['Anulado con nota de crédito', ''];
  return { observado: ['SUNAT tiene un aviso', 'mal'], rechazado: ['SUNAT lo rechazó', 'mal'], aceptado: ['Aceptado por SUNAT', 'bien'], anulado: ['Anulado en SUNAT', ''] }[c.sunat] ?? ['Emitido, SUNAT por responder', ''];
}
let lista = [];
let desde = hoyLima();
let hasta = hoyLima();
const buscar = (id) => lista.find((c) => c.id === Number(id));
const boton = (a, c, texto, clase = '') => h`<button class="chico ${clase}" data-a="${a}" data-id="${c.id}">${texto}</button>`;

function fila(c) {
  const [texto, clase] = situacion(c);
  const vale = c.estado === 'aceptado' && c.sunat !== 'rechazado';
  const atascado = c.estado === 'enviando' && Date.now() + (estado.desfase ?? 0) - new Date(c.enviado_en) > 120_000;
  return h`<li class="fila-admin"><span><b>${nombreDe(c)}</b> <span class="sello ${clase}">${texto}</span>
      <small>${fechaHora(c.emitido_en ?? c.creado)} · ${c.cliente_nombre || 'Clientes varios'} · venta N.º ${c.comanda} · <b>${soles(c.total)}</b></small>
      ${c.mensaje && !(vale && c.sunat === 'aceptado') && h`<small>${c.mensaje}</small>`}${c.ref && h`<small>Corrige ${nombreDe(c.ref)}: ${c.sustento}</small>`}</span>
    <span class="botones">${['pendiente', 'error'].includes(c.estado) || atascado || (c.estado === 'rechazado' && c.tipo === 'nota_credito') ? boton('enviar', c, c.estado === 'pendiente' ? 'Enviar' : 'Reintentar', 'principal') : ''}
      ${c.tipo !== 'nota_credito' && ['pendiente', 'rechazado'].includes(c.estado) && boton('corregir', c, 'Corregir datos')}
      ${c.tipo !== 'nota_credito' && c.estado === 'aceptado' && c.sunat === 'rechazado' && boton('otro', c, 'Hacer otro', 'principal')}
      ${emitido(c) && boton('imprimir', c, 'Imprimir')}${c.pdf_url && h`<a class="boton chico" href="${c.pdf_url}" target="_blank" rel="noopener">PDF</a>`}
      ${vale && c.tipo !== 'nota_credito' && !c.nota && estado.yo.rol === 'admin' && boton('nota', c, 'Nota de crédito', 'borrar')}</span></li>`;
}

export const comprobantes = {
  cargar: async () => { lista = await rpc('ver_comprobantes', { p_desde: desde, p_hasta: hasta }); },
  alEntrar: () => { if (estado.tablero.factura) invocar('comprobante', { accion: 'actualizar' }).catch(() => {}); }, // lo nuevo llega por el aviso en vivo
  html: () => {
    const porResolver = lista.filter((c) => situacion(c)[1] === 'mal');
    const resto = lista.filter((c) => !porResolver.includes(c));
    return h`<div class="titulo"><h1>Comprobantes</h1>
        <div class="linea fechas"><label>Desde <input type="date" id="desde" value="${desde}" max="${hoyLima()}"></label><label>Hasta <input type="date" id="hasta" value="${hasta}" max="${hoyLima()}"></label><button data-a="ver">Ver</button></div></div>
      ${!estado.tablero.factura && h`<p class="alerta">La facturación todavía no está activada. El administrador la activa en Inicio, Facturación.</p>`}
      ${porResolver.length > 0 && h`<section class="grupo"><h2>Por resolver <span class="conteo">${porResolver.length}</span></h2><ul class="papel">${porResolver.map(fila)}</ul></section>`}
      ${resto.length ? h`<section class="grupo"><div class="linea"><h2>Emitidos</h2><button class="chico" data-a="consultar">Consultar a SUNAT</button></div><ul class="papel">${resto.map(fila)}</ul></section>` : !porResolver.length && h`<p class="vacio grande">No hay comprobantes en estas fechas.</p>`}`;
  },
  acciones: {
    ver: (_, el) => hacer(el, async () => {
      const [d, a] = ['desde', 'hasta'].map((id) => document.getElementById(id).value);
      if (!d || !a || d > a) throw errorDeCampo('Revisa las fechas.');
      [desde, hasta] = [d, a];
      await refrescar();
    }),
    consultar: (_, el) => hacer(el, async () => {
      const r = await invocar('comprobante', { accion: 'actualizar' });
      if (!r.ok) throw errorDeCampo(r.mensaje);
      await refrescar();
      aviso('Estados al día');
    }),
    enviar: ({ id }, el) => hacer(el, async () => { const r = await enviar(Number(id)); await refrescar(); avisarResultado(r); }),
    corregir: ({ id }) => { const c = buscar(id); formEmitir(c.comanda_id, c.total, c); },
    otro: ({ id }, el) => hacer(el, async () => { const c = buscar(id); await abrirComprobante({ id: c.comanda_id, total: c.total }); }),
    imprimir: ({ id }, el) => hacer(el, () => imprimirComprobante(buscar(id))),
    nota: ({ id }) => {
      const c = buscar(id);
      dialogo({
        titulo: `Anular ${nombreDe(c)}`, boton: 'Emitir nota de crédito', peligro: true,
        cuerpo: h`<p>Una boleta o factura emitida no se borra: se anula con una nota de crédito por ${soles(c.total)}, que también va a SUNAT.</p>
          <label>Motivo <select name="motivo">${MOTIVOS.filter(([m]) => m !== '02' || c.tipo === 'factura').map(([m, texto]) => h`<option value="${m}">${texto}</option>`)}</select></label>
          <label>Explícalo en pocas palabras <input name="sustento" maxlength="100" autocomplete="off" placeholder="Ej.: el cliente pidió factura"></label>
          <p>Si devuelves el dinero, anula también la venta en Caja.</p>`,
        alEnviar: async ({ motivo, sustento }) => {
          const n = await rpc('crear_nota', { p_id: c.id, p_motivo: motivo, p_sustento: sustento });
          const r = await enviar(n.id).catch((e) => ({ ok: false, mensaje: `${amigable(e)} La nota quedó guardada para enviarla después.` }));
          await refrescar();
          avisarResultado(r);
        },
      });
    },
  },
};

// ---------- Datos de facturación (administrador) ----------
const PROVEEDORES = [['ninguno', 'Todavía no facturo por aquí'], ['nubefact', 'Nubefact'], ['factus', 'Factus'], ['otro', 'Inkafact u otro']];
const REGIMENES = [['general', 'General: 18 %'], ['mype', 'Restaurante MYPE: 10.5 % en 2026 y 15 % en 2027'], ['exonerado', 'Exonerado de IGV (Amazonía)']];
const TEXTOS = [['ruc', 'RUC del negocio', 11], ['razon_social', 'Razón social', 100], ['nombre_comercial', 'Nombre comercial', 100], ['direccion', 'Dirección fiscal', 100], ['departamento', 'Departamento', 40], ['provincia', 'Provincia', 40], ['distrito', 'Distrito', 40],
  ['ubigeo', 'Ubigeo (6 números)', 6], ['establecimiento', 'Código de establecimiento (0000 si es el principal)', 4]];
const SERIES = [['boleta', 'serie_boleta', 'Boletas'], ['factura', 'serie_factura', 'Facturas'], ['nc_boleta', 'serie_nc_boleta', 'Notas de boletas'], ['nc_factura', 'serie_nc_factura', 'Notas de facturas']];
let datos = null;
const elegir = (id, opciones, valor) => h`<select id="${id}">${opciones.map(([v, t]) => h`<option value="${v}" ${v === valor && h`selected`}>${t}</option>`)}</select>`;
async function mostrarConexion() {
  const r = await conexion().catch((e) => ({ mensaje: e.message }));
  const el = document.getElementById('conexion');
  if (!el) return;
  el.className = r.listo ? 'conectado' : 'alerta';
  el.textContent = r.listo ? (window.DEMO ? 'Demostración: el envío es de mentira, nada llega a SUNAT.' : 'El proveedor tiene sus claves puestas. Haz la primera prueba con tu cuenta de pruebas.')
    : r.faltan?.length ? `Falta poner en Supabase: ${r.faltan.join(', ')}. Mientras tanto los comprobantes quedan guardados sin enviar.` : r.mensaje ?? 'Elige tu proveedor para empezar.';
}
export const facturacion = {
  cargar: async () => { datos = await rpc('ver_facturacion'); },
  alEntrar: () => { setTimeout(mostrarConexion); },
  html: () => h`<section class="papel angosto"><h1>Facturación</h1>
    <label>Proveedor que envía a SUNAT ${elegir('proveedor', PROVEEDORES, datos.proveedor)}</label><p id="conexion" class="alerta">Revisando la conexión…</p>
    <h2>Tu negocio</h2>${TEXTOS.map(([k, texto, max]) => h`<label>${texto} <input id="${k}" maxlength="${max}" autocomplete="off" value="${datos[k]}"></label>`)}
    <h2>IGV</h2><label>Régimen ${elegir('regimen', REGIMENES, datos.regimen)}</label><small>Pregúntale a tu contador cuál te toca. Los precios de la carta ya incluyen el IGV: el cliente paga lo mismo.</small>
    <h2>Series</h2><p>Si ya emitías con otro sistema, pon el último número que usaste para seguir desde ahí.</p>
    ${SERIES.map(([k, s, texto]) => h`<div class="serie"><label>${texto} <input id="${s}" maxlength="4" autocapitalize="characters" autocomplete="off" value="${datos[s]}"></label><label>Último número <input id="ultimo_${k}" type="number" inputmode="numeric" min="0" value="${datos.ultimos[k]}"></label></div>`)}
    <button class="principal ancho" data-a="guardar">Guardar facturación</button></section>`,
  acciones: {
    guardar: (_, el) => hacer(el, async () => {
      const v = (id) => document.getElementById(id).value.trim();
      if (!/^\d{4}$/.test(v('establecimiento'))) throw errorDeCampo('El código de establecimiento tiene 4 números.');
      if (!/^(\d{6})?$/.test(v('ubigeo'))) throw errorDeCampo('El ubigeo tiene 6 números.');
      await rpc('guardar_facturacion', { p: { proveedor: v('proveedor'), regimen: v('regimen'), ...Object.fromEntries([...TEXTOS.map(([k]) => k), ...SERIES.map(([, s]) => s)].map((k) => [k, v(k)])),
        ultimos: Object.fromEntries(SERIES.map(([k]) => [k, Math.trunc(Number(v(`ultimo_${k}`)))])) } });
      await refrescar();
      await mostrarConexion();
      aviso('Facturación guardada');
    }),
  },
};
