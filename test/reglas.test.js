// Prueba las migraciones de Supabase en un Postgres real.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearBase, guardarFoto, llamar, EQUIPO } from '../demo/base.js';

const pulso = async () => (await db.query('select n from pulso')).rows[0].n;

let db, carta;
const idDe = (rol) => EQUIPO.find((u) => u.rol === rol)?.id ?? null;
const ANA = EQUIPO[4].id;
const como = (rol, fn, args) => llamar(db, idDe(rol), fn, args);
const falla = (patron, rol, fn, args) => assert.rejects(como(rol, fn, args), patron);

function linea(nombre, cambios = [], cantidad = 1) {
  const p = carta.productos.find((x) => x.nombre === nombre);
  const opciones = carta.categorias.find((c) => c.id === p.categoria_id).grupos.flatMap((id) => {
    const todas = carta.opciones.filter((o) => o.grupo_id === id);
    const pedidas = todas.filter((o) => cambios.includes(o.nombre));
    return pedidas.length || carta.grupos.find((g) => g.id === id).tipo === 'varias' ? pedidas : [todas[0]];
  }).map((o) => o.id);
  return { producto_id: p.id, cantidad, opciones };
}
const pedido = (extra, ...items) => ({ p: { clave: randomUUID(), items, ...extra } });
const ids = (c) => c.items.map((i) => i.id);

before(async () => {
  db = await crearBase();
  const extras = (await como('mesero', 'carta')).grupos.find((g) => g.nombre === 'Extras');
  await como('admin', 'guardar_opcion', { p: { grupo_id: extras.id, nombre: 'Algarrobina', precio: 200, activo: true } });
  carta = await como('mesero', 'carta');
});
after(() => db.close());

test('sin sesión, sin perfil o desactivado no se entra; y cada rol tiene sus límites', async () => {
  await falla(/permission denied/, null, 'tablero');
  await falla(/permission denied/, null, 'yo');
  await assert.rejects(llamar(db, randomUUID(), 'tablero'), /no tiene acceso/);
  await falla(/permiso/, 'mesero', 'ver_caja');
  await falla(/permiso/, 'cocina', 'enviar_pedido', pedido({ mesa: 'Mesa 1' }, linea('Papaya')));
  for (const rol of ['mesero', 'cocina', 'caja']) {
    await falla(/permiso/, rol, 'ver_admin');
    await falla(/permiso/, rol, 'anular_comanda', { p_id: 1, p_motivo: 'x' });
    await falla(/permiso/, rol, 'guardar_perfil', { p: { id: idDe(rol), nombre: 'Yo', rol: 'admin', activo: true } });
  }
});

test('las tablas no se pueden leer ni escribir directo; el pulso solo lo ve el equipo', async () => {
  const { rows } = await db.query("select tablename, rowsecurity from pg_tables where schemaname = 'public'");
  assert.ok(rows.length >= 14);
  assert.deepEqual(rows.filter((t) => !t.rowsecurity), []);
  const leer = (uid, sql) => db.transaction(async (t) => {
    await t.query("select set_config('request.jwt.sub', $1, true)", [uid]);
    await t.exec('set local role authenticated');
    return (await t.query(sql)).rows;
  });
  for (const { tablename } of rows.filter((t) => t.tablename !== 'pulso')) {
    await assert.rejects(leer(idDe('admin'), `select * from public.${tablename}`), /permission denied/, tablename);
  }
  assert.equal((await leer(idDe('cocina'), 'select * from public.pulso')).length, 1);
  assert.equal((await leer(randomUUID(), 'select * from public.pulso')).length, 0);
  await assert.rejects(leer(idDe('admin'), "select private.hacer_admin('x', 'x')"), /permission denied/);
  await assert.rejects(leer(idDe('mesero'), "update public.pulso set n = 0"), /permission denied/);
});

test('mesa: pedir, preparar, entregar, cobrar con pago mixto y cerrar caja', async () => {
  let c = await como('mesero', 'enviar_pedido', pedido({ mesa: 'Mesa 1' }, linea('Papaya', ['Algarrobina', 'Sin azúcar'], 2), linea('Choripán')));
  assert.equal(c.total, 2 * 700 + 500);
  assert.deepEqual(c.items[0].opciones.filter((o) => !o.habitual).map((o) => o.nombre), ['Sin azúcar', 'Algarrobina']);
  await falla(/ya está abierta/, 'mesero', 'enviar_pedido', pedido({ mesa: ' mesa  1' }, linea('Infusión de anís')));
  await falla(/Mesa 1 ya está abierta/, 'mesero', 'enviar_pedido', pedido({ mesa: '01' }, linea('Infusión de anís')));
  const c2 = await llamar(db, ANA, 'enviar_pedido', pedido({ comanda_id: c.id }, { ...linea('Infusión de anís'), llevar: true }));
  assert.equal(c2.id, c.id, 'la mesa sigue con la misma comanda');
  assert.deepEqual(c2.items.map((i) => [i.usuario, i.llevar]), [['Luis', false], ['Luis', false], ['Ana', true]], 'queda quién tomó cada pedido');
  assert.equal(c2.items[2].tanda, 2);
  c = c2;

  await falla(/permiso/, 'mesero', 'avanzar_items', { p_ids: ids(c), p_estado: 'listo' });
  await falla(/cambió de estado/, 'mesero', 'avanzar_items', { p_ids: ids(c), p_estado: 'entregado' });
  await como('cocina', 'avanzar_items', { p_ids: ids(c), p_estado: 'preparando' });
  await falla(/solo el administrador/, 'mesero', 'anular_item', { p_id: ids(c)[0], p_motivo: 'cambió de idea' });
  await como('cocina', 'avanzar_items', { p_ids: ids(c), p_estado: 'listo' });
  await como('mesero', 'avanzar_items', { p_ids: ids(c), p_estado: 'entregado' });
  const entregada = (await como('caja', 'ver_comanda', { p_id: c.id })).items[0];
  assert.ok(entregada.listo_en && entregada.entregado_en);
  assert.deepEqual([entregada.listo_por, entregada.entregado_por], ['Rosa', 'Luis']);

  const cobro = (pagos, extra = {}) => ['caja', 'cobrar', { p_id: c.id, p_total: 2100, p_pagos: pagos, ...extra }];
  const mixto = [{ metodo: 'efectivo', monto: 1100 }, { metodo: 'yape', monto: 1000 }];
  await falla(/abre la caja/, ...cobro([{ metodo: 'yape', monto: 2100 }]));
  await como('caja', 'abrir_caja', { p_inicial: 5000 });
  await falla(/ya está abierta/, 'caja', 'abrir_caja', { p_inicial: 0 });
  await falla(/permiso/, 'mesero', ...cobro(mixto).slice(1));
  await falla(/no suman/, ...cobro([{ metodo: 'yape', monto: 2000 }]));
  await falla(/pagos_monto_check/, ...cobro([{ metodo: 'yape', monto: 3100 }, { metodo: 'efectivo', monto: -1000 }]));
  await falla(/cambió mientras/, ...cobro([{ metodo: 'yape', monto: 2100 }], { p_total: 1800 }));
  await falla(/no alcanza/, ...cobro(mixto, { p_recibido: 1000 }));
  assert.equal((await como(...cobro(mixto, { p_recibido: 5000 }))).estado, 'pagada');
  await falla(/ya fue cobrada/, ...cobro([{ metodo: 'yape', monto: 2100 }]));

  await como('caja', 'mover_caja', { p_tipo: 'gasto', p_monto: 600, p_motivo: 'Hielo' });
  await falla(/tanto efectivo/, 'caja', 'mover_caja', { p_tipo: 'gasto', p_monto: 999999, p_motivo: 'x' });
  assert.equal((await como('caja', 'ver_caja')).esperado, 5000 + 1100 - 600);
  assert.equal((await como('caja', 'cerrar_caja', { p_contado: 5400 })).diferencia, -100);
  await falla(/ya se cerró/, 'admin', 'anular_comanda', { p_id: c.id, p_motivo: 'error' });

  const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  const r = await como('admin', 'reporte', { p_desde: hoy, p_hasta: hoy });
  assert.equal(r.total, 2100);
  assert.equal(r.metodos.reduce((s, m) => s + m.monto, 0), 2100);
  assert.equal(r.cierres[0].contado, 5400);
});

test('reintentar un envío no duplica el pedido', async () => {
  const p = pedido({ cliente: 'Rosa' }, linea('Guanábana'));
  const a = await como('mesero', 'enviar_pedido', p);
  const b = await como('mesero', 'enviar_pedido', p);
  assert.equal(a.id, b.id);
  assert.equal(b.items.length, 1);
});

test('para llevar cobrado antes de entregar sigue en cocina', async () => {
  await como('caja', 'abrir_caja', { p_inicial: 0 });
  const c = await como('caja', 'enviar_pedido', pedido({ cliente: 'Luis' }, linea('Surtido')));
  await como('caja', 'cobrar', { p_id: c.id, p_total: 600, p_pagos: [{ metodo: 'plin', monto: 600 }] });
  const visible = async () => (await como('cocina', 'tablero')).comandas.some((x) => x.id === c.id);
  assert.ok(await visible());
  for (const p_estado of ['listo', 'preparando', 'listo']) await como('cocina', 'avanzar_items', { p_ids: ids(c), p_estado });
  await como('caja', 'avanzar_items', { p_ids: ids(c), p_estado: 'entregado' });
  assert.ok(!(await visible()));
  await falla(/ya se cerró/, 'mesero', 'enviar_pedido', pedido({ comanda_id: c.id }, linea('Piña')));
});

test('anular: descuenta, cierra la comanda vacía y saca la venta de la caja', async () => {
  const c = await como('mesero', 'enviar_pedido', pedido({ mesa: 'Mesa 2' }, linea('Fresa'), linea('Huevo')));
  await falla(/motivo/, 'mesero', 'anular_item', { p_id: ids(c)[0], p_motivo: ' ' });
  await como('mesero', 'anular_item', { p_id: ids(c)[0], p_motivo: 'cambió de idea' });
  assert.equal((await como('mesero', 'ver_comanda', { p_id: c.id })).total, 300);
  await como('mesero', 'anular_item', { p_id: ids(c)[1], p_motivo: 'se fue' });
  assert.equal((await como('mesero', 'ver_comanda', { p_id: c.id })).estado, 'anulada');

  const v = await como('caja', 'enviar_pedido', pedido({}, linea('Huevo')));
  const antes = (await como('caja', 'ver_caja')).esperado;
  await como('caja', 'cobrar', { p_id: v.id, p_total: 300, p_pagos: [{ metodo: 'efectivo', monto: 300 }] });
  assert.equal((await como('caja', 'ver_caja')).esperado, antes + 300);
  await como('admin', 'anular_comanda', { p_id: v.id, p_motivo: 'cobro por error' });
  assert.equal((await como('caja', 'ver_caja')).esperado, antes);
});

test('no se vende lo agotado ni se aceptan opciones inválidas, y un error no deja el pedido a medias', async () => {
  const sandia = linea('Sandía');
  await falla(/permiso/, 'mesero', 'marcar_agotado', { p_id: sandia.producto_id, p_estado: 'hoy' });
  await como('cocina', 'marcar_agotado', { p_id: sandia.producto_id, p_estado: 'hoy' });
  await falla(/agotado/, 'mesero', 'enviar_pedido', pedido({ mesa: 'Mesa 3' }, linea('Piña'), sandia));
  await falla(/Azúcar/, 'mesero', 'enviar_pedido', pedido({ mesa: 'Mesa 3' }, { ...linea('Papaya'), opciones: [] }));
  const helado = carta.opciones.find((o) => o.nombre === 'Helado').id;
  await falla(/opción/, 'mesero', 'enviar_pedido', pedido({ mesa: 'Mesa 3' }, { ...linea('Choripán'), opciones: [helado] }));
  await falla(/cantidad/, 'mesero', 'enviar_pedido', pedido({ mesa: 'Mesa 3' }, { ...linea('Papaya'), cantidad: -1 }));
  assert.ok(!(await como('mesero', 'tablero')).comandas.some((c) => c.mesa === 'Mesa 3'));
});

test('lo agotado hoy vuelve solo a las 3 a. m.; lo indefinido no, y cada día se pide revisar la carta', async () => {
  const id = (n) => carta.productos.find((x) => x.nombre === n).id;
  const ver = async (n) => (await como('mesero', 'carta')).productos.find((x) => x.nombre === n);
  await como('cocina', 'marcar_agotado', { p_id: id('Naranja'), p_estado: 'hoy' });
  await como('cocina', 'marcar_agotado', { p_id: id('Queso'), p_estado: 'indefinido' });
  await falla(/no válido/, 'cocina', 'marcar_agotado', { p_id: id('Queso'), p_estado: 'x' });
  assert.deepEqual([(await ver('Naranja')).agotado, (await ver('Queso')).agotado], ['hoy', 'indefinido']);
  assert.equal((await como('cocina', 'tablero')).falta_revisar, true);
  await como('cocina', 'confirmar_carta');
  const antes = await como('cocina', 'tablero');
  assert.equal(antes.falta_revisar, false);
  // Un día después.
  const { rows } = await db.query("select (agotado_hasta at time zone 'America/Lima')::time::text as h, agotado_hasta > now() and agotado_hasta <= now() + interval '1 day' as pronto from productos where nombre = 'Naranja'");
  assert.deepEqual(rows[0], { h: '03:00:00', pronto: true });
  await db.exec("update productos set agotado_hasta = agotado_hasta - interval '1 day' where agotado_hasta < 'infinity'; update config set carta_revisada = carta_revisada - 1");
  assert.deepEqual([(await ver('Naranja')).disponible, (await ver('Naranja')).ayer, (await ver('Queso')).agotado], [true, true, 'indefinido']);
  const despues = await como('cocina', 'tablero');
  assert.equal(despues.falta_revisar, true);
  assert.notEqual(despues.carta_v, antes.carta_v, 'las pantallas vuelven a bajar la carta');
  await como('cocina', 'marcar_agotado', { p_id: id('Queso'), p_estado: 'hay' });
  await como('cocina', 'marcar_agotado', { p_id: id('Sandía'), p_estado: 'hoy' });
});

test('los jugos van por jarra, sin tamaños, y "quedan N" baja con cada pedido', async () => {
  const id = carta.productos.find((x) => x.nombre === 'Mango con leche').id;
  const ver = async () => (await como('mesero', 'carta')).productos.find((x) => x.id === id);
  assert.deepEqual(carta.categorias.filter((c) => c.jarras).map((c) => c.nombre), ['Jugos']);
  await falla(/permiso/, 'caja', 'guardar_precios', { p: [] });
  await falla(/Precio/, 'admin', 'guardar_precios', { p: [{ id, precio: -1 }] });
  await como('admin', 'guardar_precios', { p: [{ id, precio: 1100 }] });
  await falla(/cuántos/, 'cocina', 'marcar_agotado', { p_id: id, p_estado: 'hay', p_quedan: 0 });
  await como('cocina', 'marcar_agotado', { p_id: id, p_estado: 'hoy' });
  await como('cocina', 'marcar_agotado', { p_id: id, p_estado: 'hay', p_quedan: 5 });
  assert.deepEqual([(await ver()).disponible, (await ver()).quedan], [true, 5]);
  const v = (await como('mesero', 'tablero')).carta_v;
  await falla(/solo queda para 4 jarras/, 'mesero', 'enviar_pedido', pedido({ mesa: 'J1' }, linea('Mango con leche'), linea('Mango con leche', [], 5)));
  assert.equal((await ver()).quedan, 5, 'un pedido rechazado no descuenta');
  const c = await como('mesero', 'enviar_pedido', pedido({ mesa: 'J1' }, linea('Mango con leche', [], 3), linea('Mango con leche', [], 2), linea('Choripán')));
  assert.deepEqual(c.items.map((i) => [i.jarra, i.precio]), [[true, 1100], [true, 1100], [false, 500]]);
  assert.deepEqual([(await ver()).quedan, (await ver()).agotado], [0, 'hoy']);
  assert.notEqual((await como('mesero', 'tablero')).carta_v, v);
  await como('mesero', 'anular_item', { p_id: ids(c)[0], p_motivo: 'se equivocó' });
  assert.equal((await ver()).quedan, 3, 'lo anulado sin empezar vuelve');
  await como('admin', 'anular_comanda', { p_id: c.id, p_motivo: 'x' });
  await como('cocina', 'marcar_agotado', { p_id: id, p_estado: 'hay' });
  assert.equal((await ver()).quedan, null);
});

test('cobrar por separado: baja el total de la mesa, no cobra dos veces y cocina no pierde nada', async () => {
  const c = await como('mesero', 'enviar_pedido', pedido({ mesa: 'Amigos' }, linea('Choripán', [], 4), linea('Huevo'), linea('Papaya')));
  const [chori, huevo, papaya] = ids(c);
  const parte = (items, total, extra = {}) => ['caja', 'cobrar_parte', { p_clave: randomUUID(), p_id: c.id, p_items: items, p_total: total, p_pagos: [{ metodo: 'efectivo', monto: total }], ...extra }];
  const antes = (await como('caja', 'ver_caja')).esperado;
  await falla(/permiso/, 'mesero', ...parte([{ id: huevo, cantidad: 1 }], 300).slice(1));
  await falla(/Elige qué/, ...parte([], 0));
  await falla(/cambió/, ...parte([{ id: chori, cantidad: 5 }], 2500));
  await falla(/repetido/, ...parte([{ id: huevo, cantidad: 1 }, { id: huevo, cantidad: 1 }], 600));
  await falla(/cambió/, ...parte([{ id: huevo, cantidad: 1 }], 200));
  const pago = parte([{ id: chori, cantidad: 1 }, { id: huevo, cantidad: 1 }], 800, { p_recibido: 1000 });
  const a = await como(...pago);
  assert.deepEqual([a.estado, a.mesa, a.total, a.recibido, a.parte_de], ['pagada', 'Amigos', 800, 1000, c.id]);
  assert.equal((await como(...pago)).id, a.id, 'reintentar no cobra otra vez');
  let resto = await como('caja', 'ver_comanda', { p_id: c.id });
  assert.deepEqual([resto.estado, resto.total, resto.partes.map((x) => x.total)], ['abierta', c.total - 800, [800]]);
  assert.equal((await como('caja', 'ver_caja')).esperado, antes + 800);
  const enCocina = (await como('mesero', 'tablero')).comandas.filter((x) => x.mesa === 'Amigos').flatMap((x) => x.items);
  assert.equal(enCocina.filter((i) => i.nombre === 'Choripán').reduce((s, i) => s + i.cantidad, 0), 4);
  // El último paga todo lo que queda: se cierra la mesa.
  const fin = await como(...parte([{ id: chori, cantidad: 3 }, { id: papaya, cantidad: 1 }], resto.total));
  assert.deepEqual([fin.id, fin.estado], [c.id, 'pagada']);
  await falla(/ya fue cobrada/, ...parte([{ id: chori, cantidad: 1 }], 500));
});

test('secciones: crear, editar, eliminar y restaurar', async () => {
  const [azucar] = carta.grupos;
  const s = { nombre: 'Postres', icono: '🍰', color: '#f3cfcb', jarras: false, activo: true, grupos: [azucar.id] };
  await como('admin', 'guardar_categoria', { p: s });
  await falla(/Ya hay/, 'admin', 'guardar_categoria', { p: { ...s, nombre: 'postres' } });
  const nueva = async () => (await como('admin', 'ver_admin')).categorias.find((x) => x.nombre === 'Postres');
  const { id } = await nueva();
  assert.deepEqual((await nueva()).grupos, [azucar.id]);
  await como('admin', 'guardar_producto', { p: { categoria_id: id, nombre: 'Flan', precio: 400, colores: '#f4f1e4', foto: 'p51', activo: true } });
  assert.equal((await como('mesero', 'carta')).productos.find((x) => x.nombre === 'Flan').foto, 'p51');
  await como('admin', 'guardar_categoria', { p: { ...s, id, activo: false } });
  const c = await como('mesero', 'carta');
  assert.ok(!c.categorias.some((x) => x.id === id) && !c.productos.some((x) => x.nombre === 'Flan'), 'se van la sección y lo suyo');
});

test('equipo: desactivar corta el acceso al instante y el administrador no se bloquea solo', async () => {
  const perfil = (rol, cambios) => ({ p: { id: idDe(rol), nombre: rol, rol, activo: true, ...cambios } });
  await falla(/quitarte/, 'admin', 'guardar_perfil', perfil('admin', { activo: false }));
  await falla(/quitarte/, 'admin', 'guardar_perfil', perfil('admin', { rol: 'caja' }));
  await como('admin', 'guardar_perfil', perfil('cocina', { activo: false }));
  await falla(/no tiene acceso/, 'cocina', 'tablero');
  assert.equal(await como('cocina', 'yo'), null);
});

test('administrar la carta y los ajustes', async () => {
  const base = { categoria_id: carta.categorias[0].id, nombre: 'Lúcuma', precio: 1000, colores: '#f4f1e4', activo: true };
  await como('admin', 'guardar_producto', { p: base });
  const p = (await como('mesero', 'carta')).productos.find((x) => x.nombre === 'Lúcuma');
  await como('admin', 'guardar_producto', { p: { ...base, id: p.id, activo: false } });
  assert.ok(!(await como('mesero', 'carta')).productos.some((x) => x.id === p.id));
  await falla(/colores/, 'admin', 'guardar_producto', { p: { ...base, colores: 'red;x' } });
  await falla(/rojo/, 'admin', 'guardar_config', { p: { negocio: 'X', min_aviso: 8, min_demora: 8 } });
  const antes = await pulso();
  await como('admin', 'guardar_config', { p: { negocio: 'Juguería Prueba', min_aviso: 4, min_demora: 8 } });
  assert.ok((await pulso()) > antes, 'avisa a las pantallas');
});

test('la carta virtual se ve sin sesión y no muestra nada interno', async () => {
  const c = await como(null, 'carta_publica');
  assert.equal(c.categorias.length, 8);
  assert.equal(c.categorias.flatMap((x) => x.productos).length, 77);
  assert.deepEqual(Object.keys(c.categorias[0].productos[0]).sort(), ['descripcion', 'disponible', 'foto', 'nombre', 'precio']);
  assert.ok(!c.categorias[0].productos.some((p) => p.nombre === 'Lúcuma'), 'lo retirado no aparece');
  assert.equal(c.categorias[0].productos.find((p) => p.nombre === 'Sandía').disponible, false);
  await falla(/todavía no tiene precio/, 'mesero', 'enviar_pedido', pedido({ mesa: 'Mesa 4' }, linea('Caldo de gallina')));
});

test('solo el administrador sube fotos, y solo con el nombre esperado', async () => {
  const nombre = () => `f-${randomUUID()}.jpg`;
  await guardarFoto(db, idDe('admin'), nombre());
  for (const rol of ['mesero', 'cocina', 'caja', 'nadie']) await assert.rejects(guardarFoto(db, idDe(rol), nombre()), /row-level security|permission denied/);
  await assert.rejects(guardarFoto(db, idDe('admin'), '../otro.html'), /row-level security/);
});

test('el reporte reparte la misma venta por día, por hora y por sección', async () => {
  const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  const r = await como('admin', 'reporte', { p_desde: hoy, p_hasta: hoy });
  assert.ok(r.total > 0);
  const suma = (l, k) => l.reduce((s, x) => s + x[k], 0);
  assert.deepEqual([suma(r.dias, 'total'), suma(r.horas, 'total'), suma(r.secciones, 'monto')], [r.total, r.total, r.total]);
  assert.equal(r.dias[0].dia, hoy);
  assert.equal(r.dias[0].ventas, r.ventas);
  const vacio = await como('admin', 'reporte', { p_desde: '2020-01-01', p_hasta: '2020-01-31' });
  assert.deepEqual([vacio.dias, vacio.horas, vacio.secciones], [[], [], []]);
});
