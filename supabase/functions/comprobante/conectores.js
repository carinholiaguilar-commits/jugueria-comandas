// Un conector por proveedor de facturación. Es lo único que cambia de uno a otro: la base, las pantallas y el flujo son los mismos.
//
// Cada conector tiene:
//   secretos                     nombres de los secretos que necesita (Supabase > Edge Functions > Secrets)
//   emitir(c, emisor, red)       envía el comprobante y devuelve { estado: 'aceptado' | 'rechazado', sunat?, mensaje?, hash?, qr?, pdf_url?, xml_url?, respuesta }
//   consultar?(c, emisor, red)   lo mismo sobre uno ya enviado, o null si el proveedor no lo tiene
//   avisos?(emisor, red, guardar) lee los avisos de SUNAT cuando el proveedor los entrega en lote
// Si no se sabe si el envío llegó (se cayó la red, error 500), se lanza un error: el flujo lo marca "en duda" y nunca lo da por rechazado.
// Los importes llegan en céntimos enteros y con el IGV ya separado por línea.

export class SinRespuesta extends Error {}
const exigirRespuesta = (ok, mensaje) => { if (!ok) throw new SinRespuesta(mensaje); };

const s2 = (centimos) => centimos / 100;
const redondear = (n, d) => Number(n.toFixed(d));
const mayus = (v, n = 250) => String(v ?? '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, n);
const enLima = (iso) => new Date(new Date(iso) - 5 * 3600_000).toISOString(); // Perú no tiene horario de verano
export const fechaLima = (iso) => enLima(iso).slice(0, 10);
const TIPO_SUNAT = { factura: '01', boleta: '03', nota_credito: '07' };
const DOC_SUNAT = { ninguno: '0', dni: '1', ce: '4', ruc: '6' };
export const MOTIVOS = { '01': 'Anulación de la operación', '02': 'Anulación por error en el RUC', '06': 'Devolución total' };

/** Texto del QR que pide SUNAT. */
export const textoQr = (c, emisor, hash) => [emisor.ruc, TIPO_SUNAT[c.tipo], c.serie, c.numero, s2(c.igv).toFixed(2), s2(c.total).toFixed(2), fechaLima(c.emitido_en),
  DOC_SUNAT[c.cliente_tipo], c.cliente_doc || '-', hash ?? '', ''].join('|');

export function enLetras(centimos) {
  const U = ['', 'UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISEIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE',
    'VEINTE', 'VEINTIUNO', 'VEINTIDOS', 'VEINTITRES', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISEIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
  const D = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
  const C = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];
  const decenas = (x) => (x < 30 ? U[x] : D[Math.floor(x / 10)] + (x % 10 ? ` Y ${U[x % 10]}` : ''));
  const cientos = (x) => (x === 100 ? 'CIEN' : `${C[Math.floor(x / 100)]} ${decenas(x % 100)}`.trim());
  const un = (t) => t.replace(/UNO$/, 'UN');
  const soles = Math.floor(centimos / 100);
  const [millones, miles, resto] = [Math.floor(soles / 1e6), Math.floor((soles % 1e6) / 1000), soles % 1000];
  const partes = [millones && (millones === 1 ? 'UN MILLON' : `${un(cientos(millones))} MILLONES`), miles && (miles === 1 ? 'MIL' : `${un(cientos(miles))} MIL`), resto && cientos(resto)].filter(Boolean);
  return `${partes.join(' ') || 'CERO'} CON ${String(centimos % 100).padStart(2, '0')}/100 SOLES`;
}

async function enviarJson(red, url, { headers = {}, ...opciones }) {
  let r;
  try { r = await red.pedir(url, { headers: { 'Content-Type': 'application/json', ...headers }, signal: AbortSignal.timeout(30_000), ...opciones }); }
  catch (e) { throw new SinRespuesta(`No respondió: ${String(e?.message ?? e).slice(0, 150)}`); }
  const datos = await r.json().catch(() => null);
  return { http: r.status, ok: r.ok, datos };
}

// ---------- Nubefact ----------
// Formato: "Manual de integración, archivo JSON" de Nubefact, versión 3.1 (https://www.nubefact.com/integracion).
const TIPO_NUBEFACT = { factura: 1, boleta: 2, nota_credito: 3 };

export function formatoNubefact(c) {
  const exonerado = c.tasa === 0;
  const [a, m, d] = fechaLima(c.emitido_en).split('-');
  return {
    operacion: 'generar_comprobante',
    tipo_de_comprobante: TIPO_NUBEFACT[c.tipo], serie: c.serie, numero: c.numero, sunat_transaction: 1,
    cliente_tipo_de_documento: c.cliente_tipo === 'ninguno' ? '-' : DOC_SUNAT[c.cliente_tipo],
    cliente_numero_de_documento: c.cliente_doc || '-',
    cliente_denominacion: mayus(c.cliente_nombre, 100) || 'CLIENTES VARIOS',
    cliente_direccion: mayus(c.cliente_direccion, 100),
    fecha_de_emision: `${d}-${m}-${a}`, moneda: 1, porcentaje_de_igv: c.tasa === 0 ? 18 : c.tasa / 100, // el campo es obligatorio aunque no haya IGV
    total_gravada: exonerado ? '' : s2(c.base), total_exonerada: exonerado ? s2(c.base) : '', total_igv: exonerado ? '' : s2(c.igv), total: s2(c.total),
    ...(c.tipo === 'nota_credito' ? { documento_que_se_modifica_tipo: TIPO_NUBEFACT[c.ref.tipo], documento_que_se_modifica_serie: c.ref.serie, documento_que_se_modifica_numero: c.ref.numero,
      tipo_de_nota_de_credito: Number(c.motivo), observaciones: c.sustento } : {}),
    detraccion: false, enviar_automaticamente_a_la_sunat: true, enviar_automaticamente_al_cliente: false, formato_de_pdf: 'TICKET',
    items: c.items.map((i) => ({ unidad_de_medida: 'NIU', codigo: i.codigo, descripcion: mayus(i.nombre), cantidad: i.cantidad,
      valor_unitario: redondear(s2(i.base) / i.cantidad, 10), precio_unitario: s2(i.precio), subtotal: s2(i.base), tipo_de_igv: exonerado ? 8 : 1, igv: s2(i.igv), total: s2(i.total), anticipo_regularizacion: false })),
  };
}

function leerNubefact(d) {
  const codigo = Number(d.sunat_responsecode);
  const rechazado = !d.aceptada_por_sunat && codigo >= 2000 && codigo < 4000;
  return { estado: 'aceptado', sunat: d.anulado ? 'anulado' : d.aceptada_por_sunat ? 'aceptado' : rechazado ? 'rechazado' : d.sunat_soap_error ? 'observado' : 'enviado',
    mensaje: d.sunat_description || d.sunat_soap_error || 'Emitido. SUNAT todavía no responde.', hash: d.codigo_hash || null, qr: d.cadena_para_codigo_qr || null,
    pdf_url: d.enlace_del_pdf || null, xml_url: d.enlace_del_xml || null, respuesta: d };
}
async function llamarNubefact(cuerpo, red) {
  const r = await enviarJson(red, red.secreto('NUBEFACT_RUTA'), { method: 'POST', headers: { Authorization: red.secreto('NUBEFACT_TOKEN') }, body: JSON.stringify(cuerpo) });
  // 40 = "error interno desconocido": no dice si lo guardó.
  exigirRespuesta(r.datos && r.http < 500 && Number(r.datos.codigo) !== 40, `Nubefact respondió con error ${r.http}.`);
  exigirRespuesta(r.datos.errors || r.datos.serie, 'Nubefact dio una respuesta que no se entiende.');
  return r.datos;
}
const nubefact = {
  secretos: ['NUBEFACT_RUTA', 'NUBEFACT_TOKEN'],
  async emitir(c, _, red) {
    const d = await llamarNubefact(formatoNubefact(c), red);
    if (!d.errors) return leerNubefact(d);
    if (Number(d.codigo) === 23) { // ya lo tenía: un intento anterior sí llegó
      const previo = await nubefact.consultar(c, _, red);
      if (previo) return previo;
    }
    return { estado: 'rechazado', mensaje: String(d.errors), respuesta: d };
  },
  async consultar(c, _, red) {
    const d = await llamarNubefact({ operacion: 'consultar_comprobante', tipo_de_comprobante: TIPO_NUBEFACT[c.tipo], serie: c.serie, numero: c.numero }, red);
    if (Number(d.codigo) === 24) return null;
    exigirRespuesta(!d.errors, String(d.errors));
    return leerNubefact(d);
  },
};

// ---------- Factus ----------
// Formato: guía "Facturación electrónica SUNAT con Factus + Supabase", secciones 4, 5, 7 y 17.
const docFactus = (c) => `${c.serie}-${String(c.numero).padStart(8, '0')}`;

export function formatoFactus(c, emisor) {
  const nc = c.tipo === 'nota_credito';
  const lima = enLima(c.emitido_en);
  const impuesto = c.tasa === 0 ? { id: 'VAT', 'sunat-id': '9997', nombre: 'EXO' } : { id: 'VAT', 'sunat-id': '1000', nombre: 'IGV' };
  const doc = { 'tipo-comprobante': TIPO_SUNAT[c.tipo], 'serie-correlativo': docFactus(c), 'fecha-emision': lima.slice(0, 10) };
  if (nc) doc['fecha-vencimiento'] = lima.slice(0, 10);
  Object.assign(doc, { 'hora-emision': lima.slice(11, 19), 'tipo-moneda': 'PEN' }, nc ? { 'motivo-nc-dc': c.motivo, sustento: mayus(c.sustento) } : { 'tipo-operacion': '0101' });
  const cliente = c.cliente_tipo === 'ninguno' ? { 'numero-documento': '-', 'tipo-documento': '0', 'razon-social': 'CLIENTES VARIOS', pais: 'PE' }
    : { 'numero-documento': c.cliente_doc, 'tipo-documento': DOC_SUNAT[c.cliente_tipo], 'razon-social': mayus(c.cliente_nombre), pais: 'PE' };
  if (c.cliente_direccion) cliente.direccion = mayus(c.cliente_direccion);
  Object.assign(doc, {
    emisor: { 'numero-documento': emisor.ruc, 'tipo-documento': '6', 'razon-social': mayus(emisor.razon_social), 'nombre-comercial': mayus(emisor.nombre_comercial || emisor.razon_social), urbanizacion: '-',
      ubigeo: emisor.ubigeo, pais: 'PE', departamento: mayus(emisor.departamento), provincia: mayus(emisor.provincia), distrito: mayus(emisor.distrito), direccion: mayus(emisor.direccion), establecimiento: emisor.establecimiento },
    cliente,
    items: c.items.map((i, n) => ({ id: n + 1, cantidad: i.cantidad, 'unidad-medida': 'NIU', 'codigo-producto': i.codigo, descripcion: mayus(i.nombre),
      'precio-unitario': redondear(s2(i.base) / i.cantidad, 4), 'precio-venta': s2(i.precio), 'tipo-precio': '01', 'total-item': s2(i.base), 'total-impuestos': s2(i.igv),
      impuestos: [{ ...impuesto, 'base-imponible': s2(i.base), 'total-impuesto': s2(i.igv), porcentaje: c.tasa / 100, 'afectacion-igv': c.tasa === 0 ? '20' : '10' }] })),
    impuestos: [{ ...impuesto, 'base-imponible': s2(c.base), 'total-impuesto': s2(c.igv) }],
    totales: { 'total-impuestos': s2(c.igv), 'total-descuentos': 0, 'total-cargos': 0, 'importe-total': s2(c.total), 'total-items': s2(c.base), 'total-con-impuestos': s2(c.total), 'total-anticipo': 0 },
  });
  if (c.tipo === 'factura') doc['forma-pago'] = { 'medio-pago': 'Contado' }; // sin esto SUNAT la rechaza
  if (nc) doc['montos-adicionales'] = [{ ...(c.tasa === 0 ? { id: '1003', nombre: 'Operacion Exonerada' } : { id: '1001', nombre: 'Operacion Gravada' }), 'importe-total': s2(c.base).toFixed(2) }];
  doc['propiedades-adicionales'] = [{ id: '1000', valor: enLetras(c.total), nombre: 'MONTO EN LETRAS' }];
  if (nc) doc['documentos-relacionados'] = [{ id: docFactus(c.ref), fecha: fechaLima(c.ref.emitido_en), 'tipo-documento': TIPO_SUNAT[c.ref.tipo], descripcion: mayus(c.sustento) }];
  return doc;
}

const baseFactus = (red) => red.secreto('FACTUS_URL').replace(/\/?$/, '/');
function cabecerasFactus(red) {
  const [token, id, clave] = ['FACTUS_TOKEN', 'CF_ACCESS_CLIENT_ID', 'CF_ACCESS_CLIENT_SECRET'].map(red.secreto);
  return { ...(token && { Authorization: `Bearer ${token}` }), ...(id && clave && { 'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': clave }) };
}
// tipo: 0 portal Factus, 1 SUNAT, 2 anulación. Código 0 = bien; 4000 o más = aceptado con observaciones; 2000 a 3999 = rechazado; otro = no llegó.
export function leerAvisoFactus(n) {
  const codigo = String(n.codigo ?? '').trim();
  const bien = codigo === '' || codigo === '0';
  const num = Number(codigo);
  if (String(n.tipo) === '2') return bien ? 'anulado' : 'observado';
  if (String(n.tipo) === '0') return bien ? 'enviado' : 'observado';
  if (String(n.tipo) !== '1') return null;
  if (bien) return String(n.status) === '06' || n.cdr ? 'aceptado' : 'enviado';
  return num >= 4000 ? 'aceptado' : num >= 2000 ? 'rechazado' : 'observado';
}
const factus = {
  // El agente no tiene clave propia: FACTUS_TOKEN es la del túnel que lo protege. Con Cloudflare Access se agregan CF_ACCESS_CLIENT_ID y CF_ACCESS_CLIENT_SECRET.
  secretos: ['FACTUS_URL', 'FACTUS_TOKEN'],
  async emitir(c, emisor, red) {
    const r = await enviarJson(red, `${baseFactus(red)}comprobantes/generar`, { method: 'POST', headers: cabecerasFactus(red), body: JSON.stringify({ Comprobante: formatoFactus(c, emisor) }) });
    const d = r.datos?.respuesta;
    exigirRespuesta(d, `El agente Factus respondió con error ${r.http}.`);
    const codigo = String(d.codigoError ?? '').trim();
    if (r.ok && ['', '0', '00'].includes(codigo) && (d.hash || d.archivoXML || d.archivoEntrada)) return { estado: 'aceptado', sunat: 'enviado', mensaje: 'Firmado y enviado. SUNAT todavía no responde.', hash: d.hash || null, respuesta: r.datos };
    exigirRespuesta(d.mensajeError || codigo, 'El agente Factus dio una respuesta que no se entiende.');
    return { estado: 'rechazado', mensaje: d.mensajeError || `Error ${codigo} de Factus.`, respuesta: r.datos };
  },
  async avisos(emisor, red, guardar) {
    const headers = cabecerasFactus(red);
    for (let vuelta = 0; vuelta < 5; vuelta += 1) {
      const { ok, datos } = await enviarJson(red, `${baseFactus(red)}notificaciones`, { method: 'GET', headers });
      exigirRespuesta(ok && datos, 'El agente Factus no entregó los avisos.');
      const lote = datos.notificaciones ?? [];
      if (!lote.length) return;
      const propios = lote.filter((n) => String(n.comprobante ?? '').startsWith(`${emisor.ruc}-`));
      // Primero se guardan; si eso falla no se da acuse y el agente los vuelve a entregar.
      await guardar(String(datos.uuid ?? ''), propios.map((n) => {
        const [, tipo, serie, numero] = /^\d{11}-(\d{2})-([A-Z0-9]{4})-(\d{1,8})$/i.exec(n.comprobante) ?? [];
        return { nid: String(n.nid ?? n.comprobante), tipo: Object.keys(TIPO_SUNAT).find((t) => TIPO_SUNAT[t] === tipo) ?? null, serie: serie?.toUpperCase() ?? null, numero: numero ? Number(numero) : null,
          sunat: leerAvisoFactus(n), mensaje: String(n.descripcion ?? '').trim() || null, datos: n };
      }));
      // El agente puede ser compartido: con avisos de otra empresa en el lote no se da acuse, porque se los quitaríamos.
      if (propios.length < lote.length || lote.length > 500 || !/^[0-9a-f-]{8,64}$/i.test(datos.uuid ?? '')) return;
      const acuse = await enviarJson(red, `${baseFactus(red)}notificaciones/${datos.uuid}`, { method: 'DELETE', headers });
      if (!acuse.ok) return;
    }
  },
};

// ---------- Otro proveedor ----------
// Formato propio y sencillo, para enganchar cualquier proveedor (Inkafact u otro) con un intermediario que traduzca a su API.
// Está descrito en docs/facturacion.md. Con el manual del proveedor se puede escribir aquí un conector directo como los de arriba.
export const formatoOtro = (c, emisor) => ({
  emisor: Object.fromEntries(['ruc', 'razon_social', 'nombre_comercial', 'direccion', 'ubigeo', 'departamento', 'provincia', 'distrito', 'establecimiento'].map((k) => [k, emisor[k]])),
  comprobante: { tipo: TIPO_SUNAT[c.tipo], serie: c.serie, numero: c.numero, fecha: fechaLima(c.emitido_en), hora: enLima(c.emitido_en).slice(11, 19), moneda: 'PEN',
    cliente: { tipo_documento: DOC_SUNAT[c.cliente_tipo], documento: c.cliente_doc || '-', nombre: c.cliente_nombre || 'CLIENTES VARIOS', direccion: c.cliente_direccion },
    igv_porcentaje: c.tasa / 100, afectacion_igv: c.tasa === 0 ? '20' : '10', base: s2(c.base), igv: s2(c.igv), total: s2(c.total), total_en_letras: enLetras(c.total), forma_pago: 'Contado',
    items: c.items.map((i) => ({ codigo: i.codigo, descripcion: i.nombre, unidad: 'NIU', cantidad: i.cantidad, precio_con_igv: s2(i.precio), base: s2(i.base), igv: s2(i.igv), total: s2(i.total) })),
    ...(c.tipo === 'nota_credito' ? { modifica: { tipo: TIPO_SUNAT[c.ref.tipo], serie: c.ref.serie, numero: c.ref.numero, fecha: fechaLima(c.ref.emitido_en) }, motivo: c.motivo, sustento: c.sustento } : {}) },
});
const otro = {
  secretos: ['FACTURADOR_URL', 'FACTURADOR_TOKEN'],
  async emitir(c, emisor, red) {
    const r = await enviarJson(red, red.secreto('FACTURADOR_URL'), { method: 'POST', headers: { Authorization: `Bearer ${red.secreto('FACTURADOR_TOKEN')}` }, body: JSON.stringify(formatoOtro(c, emisor)) });
    exigirRespuesta(r.http < 500 && typeof r.datos?.aceptado === 'boolean', `El proveedor respondió con error ${r.http}.`);
    const { aceptado, sunat, mensaje, hash, qr, pdf_url, xml_url } = r.datos;
    if (!aceptado) return { estado: 'rechazado', mensaje: mensaje || 'El proveedor lo rechazó sin decir por qué.', respuesta: r.datos };
    return { estado: 'aceptado', sunat: ['enviado', 'observado', 'aceptado', 'rechazado'].includes(sunat) ? sunat : 'enviado', mensaje: mensaje ?? '', hash, qr, pdf_url, xml_url, respuesta: r.datos };
  },
};

export const CONECTORES = { nubefact, factus, otro };
