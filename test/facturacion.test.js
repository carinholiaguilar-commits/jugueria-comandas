// Facturación: las mismas pruebas para el SQL real y para el simulado de la demo, con proveedores de mentira.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearBase, llamar, servicio, semilla, EQUIPO } from '../demo/base.js';
import { crearSimulado } from '../demo/simulado.js';
import { proveedorFalso, NEGOCIO_DEMO } from '../demo/proveedor.js';
import { crearEmisor } from '../supabase/functions/comprobante/emitir.js';

const idDe = (rol) => EQUIPO.find((u) => u.rol === rol).id;
const RUC = '20131312955'; // el de SUNAT, público: sirve para probar el dígito verificador
const FACTURA = { tipo: 'factura', cliente_tipo: 'ruc', cliente_doc: RUC, cliente_nombre: 'Cliente SAC', cliente_direccion: 'Av. Uno 123' };
const HOY = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const campos = {};

for (const modo of ['SQL', 'simulado']) describe(modo, () => {
  let db, sim, carta, red;
  const como = async (rol, fn, args) => (sim ? sim.llamar(idDe(rol), fn, args) : llamar(db, idDe(rol), fn, args));
  const interno = async (fn, args) => (sim ? sim.servicio(fn, args) : servicio(db, fn, args));
  const falla = (patron, ...a) => assert.rejects(como(...a), patron);
  const emisor = (pedir, secreto = () => 'x') => crearEmisor({ rpc: interno, pedir, secreto });
  const vender = async (nombre = 'Papaya', cantidad = 1, lineas = 1) => {
    const p = carta.productos.find((x) => x.nombre === nombre);
    const opciones = carta.categorias.find((c) => c.id === p.categoria_id).grupos.filter((g) => carta.grupos.find((x) => x.id === g).tipo === 'una').map((g) => carta.opciones.find((o) => o.grupo_id === g).id);
    const c = await como('mesero', 'enviar_pedido', { p: { clave: randomUUID(), cliente: 'x', items: Array(lineas).fill({ producto_id: p.id, cantidad, opciones }) } });
    return como('caja', 'cobrar', { p_id: c.id, p_total: c.total, p_pagos: [{ metodo: 'yape', monto: c.total }] });
  };
  const preparar = (v, datos = { tipo: 'boleta' }) => como('caja', 'crear_comprobante', { p: { comanda_id: v.id, ...datos } });

  before(async () => {
    db = await crearBase();
    if (modo === 'simulado') sim = crearSimulado(await semilla(db));
    carta = await como('mesero', 'carta');
    await como('caja', 'abrir_caja', { p_inicial: 0 });
    red = proveedorFalso();
  });
  after(() => db.close());

  test('apagada no estorba; al activarla pide datos válidos y las series no retroceden', async () => {
    const v = await vender();
    assert.equal((await como('caja', 'tablero')).factura, false);
    await falla(/no está activada/, 'caja', 'crear_comprobante', { p: { comanda_id: v.id, tipo: 'boleta' } });
    await falla(/permiso/, 'caja', 'guardar_facturacion', { p: NEGOCIO_DEMO });
    await falla(/permiso/, 'mesero', 'ver_comprobantes', { p_desde: HOY, p_hasta: HOY });
    await falla(/RUC del negocio/, 'admin', 'guardar_facturacion', { p: { ...NEGOCIO_DEMO, ruc: '20000000002' } });
    await falla(/ubigeo/, 'admin', 'guardar_facturacion', { p: { ...NEGOCIO_DEMO, ubigeo: '' } });
    await falla(/empiezan con F/, 'admin', 'guardar_facturacion', { p: { ...NEGOCIO_DEMO, serie_factura: 'B001' } });
    await como('admin', 'guardar_facturacion', { p: { ...NEGOCIO_DEMO, ultimos: { boleta: 41 } } });
    await falla(/no puede bajar/, 'admin', 'guardar_facturacion', { p: { ...NEGOCIO_DEMO, ultimos: { boleta: 40 } } });
    assert.equal((await como('caja', 'ver_facturacion')).ultimos.boleta, 41);
    assert.equal((await como('caja', 'tablero')).factura, true);
  });

  test('valida al cliente y separa el IGV sin cambiar lo que pagó', async () => {
    const v = await vender('Papaya', 3);
    const mal = (patron, datos) => falla(patron, 'caja', 'crear_comprobante', { p: { comanda_id: v.id, ...datos } });
    await mal(/RUC del cliente/, { tipo: 'factura' });
    await mal(/RUC no es válido/, { ...FACTURA, cliente_doc: '20131312954' });
    await mal(/dirección/, { ...FACTURA, cliente_direccion: ' ' });
    await mal(/DNI tiene 8/, { tipo: 'boleta', cliente_tipo: 'dni', cliente_doc: '123', cliente_nombre: 'Ana' });
    await mal(/Escribe el nombre/, { tipo: 'boleta', cliente_tipo: 'dni', cliente_doc: '12345678' });
    const c = await preparar(v);
    campos[modo] = Object.keys(c).sort();
    assert.equal(c.numero, null, 'no gasta número hasta enviar');
    assert.equal(c.total, v.total);
    assert.equal(c.base + c.igv, v.total);
    const tasa = { 2026: 1050, 2027: 1500 }[HOY.slice(0, 4)] ?? 1800;
    assert.deepEqual([c.tasa, c.base], [tasa, Math.round((v.total * 10000) / (10000 + tasa))]);
    assert.match(c.items[0].nombre, /^Papaya \(Jugos, jarra\)$/);
    const f = await preparar(v, FACTURA);
    assert.deepEqual([f.id, f.tipo, f.serie], [c.id, 'factura', 'F001'], 'antes de enviar se puede cambiar');
    const grande = await vender('Tacacho con cecina', 50, 3);
    assert.ok(grande.total > 70000);
    await falla(/más de S\/ 700/, 'caja', 'crear_comprobante', { p: { comanda_id: grande.id, tipo: 'boleta' } });
  });

  test('emite una sola vez, sigue la numeración y SUNAT responde después', async () => {
    const c = await preparar(await vender());
    const e = emisor(red);
    const r = await e.emitir(c.id);
    assert.deepEqual([r.ok, r.comprobante.serie, r.comprobante.numero, r.comprobante.estado, r.comprobante.sunat], [true, 'B001', 42, 'aceptado', 'enviado']);
    assert.match(r.comprobante.qr, /^20000000001\|03\|B001\|42\|/);
    assert.match(r.comprobante.letras, /SOLES$/);
    assert.equal((await e.emitir(c.id)).comprobante.numero, 42);
    assert.equal((await preparar({ id: c.comanda_id })).numero, 42, 'pedirlo otra vez devuelve el mismo');
    await e.actualizar();
    assert.equal((await como('caja', 'comprobante_de', { p_comanda: c.comanda_id })).sunat, 'aceptado');
    await interno('emision_guardar', { p_id: c.id, p: { sunat: 'observado', estado: 'rechazado' } });
    const fin = await como('caja', 'comprobante_de', { p_comanda: c.comanda_id });
    assert.deepEqual([fin.estado, fin.sunat], ['aceptado', 'aceptado'], 'nunca retrocede');
  });

  test('si falta la conexión queda guardado; si la red se cae, reintenta con el mismo número y no duplica', async () => {
    const c = await preparar(await vender(), FACTURA);
    const sin = await emisor(red, () => '').emitir(c.id);
    assert.deepEqual([sin.ok, sin.codigo, sin.comprobante.numero], [false, 'sin_conectar', null]);
    // El envío llega al proveedor, pero la respuesta se pierde.
    const corte = await emisor(async (...a) => { await red(...a); throw new Error('timeout'); }).emitir(c.id);
    assert.deepEqual([corte.ok, corte.codigo, corte.comprobante.estado, corte.comprobante.numero], [false, 'duda', 'error', 1]);
    let generados = 0;
    const r = await emisor((u, o) => { if (JSON.parse(o.body).operacion === 'generar_comprobante') generados += 1; return red(u, o); }).emitir(c.id);
    assert.deepEqual([r.ok, r.comprobante.numero, generados], [true, 1, 0], 'pregunta antes de volver a enviar');
    // La red se cae antes de llegar: el proveedor no lo tiene y se envía con el mismo número.
    const d = await preparar(await vender(), FACTURA);
    await emisor(async () => { throw new Error('fetch failed'); }).emitir(d.id);
    assert.deepEqual((await emisor(red).emitir(d.id)).comprobante.numero, 2);
  });

  test('un rechazo del proveedor se corrige sin gastar otro número', async () => {
    const c = await preparar(await vender(), FACTURA);
    const r = await emisor(async () => ({ ok: false, status: 400, json: async () => ({ errors: 'RUC de baja', codigo: 21 }) })).emitir(c.id);
    assert.deepEqual([r.ok, r.comprobante.estado, r.mensaje], [false, 'rechazado', 'RUC de baja']);
    await falla(/no cambies el tipo/, 'caja', 'crear_comprobante', { p: { comanda_id: c.comanda_id, tipo: 'boleta' } });
    const bien = await preparar({ id: c.comanda_id }, { ...FACTURA, cliente_nombre: 'Otro SAC' });
    assert.deepEqual([bien.numero, bien.cliente_nombre], [3, 'Otro SAC']);
    assert.equal((await emisor(red).emitir(c.id)).comprobante.numero, 3);
  });

  test('dos clics a la vez no emiten dos veces', async () => {
    const c = await preparar(await vender());
    await interno('emision_tomar', { p_id: c.id, p_proveedor: 'nubefact' });
    await assert.rejects(interno('emision_tomar', { p_id: c.id, p_proveedor: 'nubefact' }), /Ya se está enviando/);
    await assert.rejects(emisor(red).emitir(c.id), /Ya se está enviando/);
  });

  test('nota de crédito: anula, tiene su propia cuenta y recién ahí se puede anular la venta', async () => {
    const v = await vender();
    const c = await preparar(v, FACTURA);
    await falla(/ya emitido/, 'admin', 'crear_nota', { p_id: c.id, p_motivo: '01', p_sustento: 'se equivocó' });
    await emisor(red).emitir(c.id);
    await falla(/nota de crédito/, 'admin', 'anular_comanda', { p_id: v.id, p_motivo: 'x' });
    await falla(/permiso/, 'caja', 'crear_nota', { p_id: c.id, p_motivo: '01', p_sustento: 'se equivocó' });
    await falla(/5 letras/, 'admin', 'crear_nota', { p_id: c.id, p_motivo: '01', p_sustento: 'x' });
    const n = await como('admin', 'crear_nota', { p_id: c.id, p_motivo: '01', p_sustento: 'se equivocó' });
    assert.equal((await como('admin', 'crear_nota', { p_id: c.id, p_motivo: '01', p_sustento: 'se equivocó' })).id, n.id);
    const r = await emisor(red).emitir(n.id);
    assert.deepEqual([r.ok, r.comprobante.serie, r.comprobante.numero, r.comprobante.ref.numero], [true, 'FC01', 1, (await como('admin', 'ver_comprobantes', { p_desde: HOY, p_hasta: HOY })).find((x) => x.id === c.id).numero]);
    assert.equal(await como('caja', 'comprobante_de', { p_comanda: v.id }), null);
    // Si SUNAT rechaza la nota, la factura vuelve a valer.
    await interno('emision_guardar', { p_id: n.id, p: { sunat: 'rechazado' } });
    assert.equal((await como('caja', 'comprobante_de', { p_comanda: v.id })).id, c.id);
    const n2 = await como('admin', 'crear_nota', { p_id: c.id, p_motivo: '01', p_sustento: 'se equivocó' });
    await emisor(red).emitir(n2.id);
    await como('admin', 'anular_comanda', { p_id: v.id, p_motivo: 'x' });
  });

  test('Factus: sin consulta directa pide confirmar, y los avisos de SUNAT se aplican por lote', async () => {
    await como('admin', 'guardar_facturacion', { p: { ...NEGOCIO_DEMO, proveedor: 'factus', ultimos: (await como('admin', 'ver_facturacion')).ultimos } });
    const c = await preparar(await vender());
    const bien = async () => ({ ok: true, status: 200, json: async () => ({ respuesta: { codigoError: '0', hash: 'abc' } }) });
    await emisor(async () => { throw new Error('timeout'); }).emitir(c.id);
    assert.equal((await emisor(bien).emitir(c.id)).codigo, 'confirmar');
    const r = await emisor(bien).emitir(c.id, true);
    assert.deepEqual([r.ok, r.comprobante.sunat], [true, 'enviado']);
    const borrados = [];
    const aviso = { nid: '1', comprobante: `20000000001-03-B001-${String(r.comprobante.numero).padStart(8, '0')}`, tipo: 1, codigo: '0', status: '06', descripcion: 'Aceptada' };
    const agente = (lotes) => async (url, { method }) => { if (method === 'DELETE') borrados.push(url); return { ok: true, status: 200, json: async () => (method === 'DELETE' ? {} : lotes.shift() ?? { notificaciones: [] }) }; };
    await emisor(agente([{ uuid: 'aaaaaaaa-1', notificaciones: [aviso, { ...aviso, nid: '2', comprobante: '20131312955-01-F001-00000001' }] }])).actualizar();
    assert.equal(borrados.length, 0, 'con avisos de otra empresa no se da acuse');
    await emisor(agente([{ uuid: 'aaaaaaaa-1', notificaciones: [aviso] }])).actualizar();
    assert.equal(borrados.length, 1);
    assert.equal((await como('caja', 'comprobante_de', { p_comanda: c.comanda_id })).sunat, 'aceptado');
  });

  test('en la base no se borra ni renumera, y la web no puede tocar la emisión', { skip: modo !== 'SQL' }, async () => {
    const { id } = (await db.query('select id from comprobantes where numero is not null limit 1')).rows[0];
    await assert.rejects(db.query('delete from comprobantes where id = $1', [id]), /no se puede borrar/);
    await assert.rejects(db.query('update comprobantes set numero = 999 where id = $1', [id]), /no se puede cambiar/);
    for (const [fn, args] of [['emision_ver', { p_id: id }], ['emision_tomar', { p_id: id, p_proveedor: 'x' }], ['emision_guardar', { p_id: id, p: {} }]]) await falla(/permission denied/, 'admin', fn, args);
    const { rows: [t] } = await db.query("select private.tasa_igv('mype', '2026-12-31') a, private.tasa_igv('mype', '2027-01-01') b, private.tasa_igv('mype', '2028-01-01') c, private.tasa_igv('general', '2027-01-01') d, private.tasa_igv('exonerado', '2027-01-01') e");
    assert.deepEqual(Object.values(t), [1050, 1500, 1800, 1800, 0]);
  });
});

test('el simulado devuelve los mismos campos que el SQL', () => assert.deepEqual(campos.simulado, campos.SQL));
