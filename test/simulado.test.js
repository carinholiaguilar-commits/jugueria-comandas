// El simulado de la demo tiene que cumplir las mismas reglas que el SQL y devolver datos con la misma forma.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearBase, llamar, semilla, EQUIPO } from '../demo/base.js';
import { crearSimulado } from '../demo/simulado.js';

process.env.SIMULADO = '1';
await import('./reglas.test.js');

test('devuelve los mismos campos y totales que el SQL', async () => {
  const db = await crearBase();
  const sim = crearSimulado(await semilla(db));
  const [admin, , , mesero] = EQUIPO.map((u) => u.id);
  const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  const recorrer = async (f) => {
    const salida = {};
    const carta = await f(admin, 'carta');
    const p = carta.productos.find((x) => x.nombre === 'Papaya');
    const opciones = carta.categorias.find((c) => c.id === p.categoria_id).grupos.map((g) => [carta.grupos.find((x) => x.id === g), carta.opciones.filter((o) => o.grupo_id === g)]).filter(([g]) => g.tipo === 'una').map(([, o]) => o[1].id);
    const pedir = (mesa, n) => f(mesero, 'enviar_pedido', { p: { clave: `00000000-0000-4000-8000-00000000000${mesa}`, mesa: String(mesa), items: [{ producto_id: p.id, cantidad: n, opciones, nota: 'x', llevar: mesa === 3 }] } });
    await f(admin, 'abrir_caja', { p_inicial: 1000 });
    const a = await pedir(1, 2);
    await f(admin, 'avanzar_items', { p_ids: a.items.map((i) => i.id), p_estado: 'listo' });
    salida.cobrada = await f(admin, 'cobrar', { p_id: a.id, p_total: a.total, p_pagos: [{ metodo: 'efectivo', monto: a.total }], p_recibido: 5000 });
    await f(admin, 'mover_caja', { p_tipo: 'ingreso', p_monto: 100, p_motivo: 'x' });
    const b = await pedir(2, 1);
    await f(admin, 'anular_comanda', { p_id: b.id, p_motivo: 'x' });
    const d = await pedir(3, 3);
    await f(admin, 'marcar_agotado', { p_id: p.id, p_estado: 'hay', p_quedan: 4 });
    salida.parte = await f(admin, 'cobrar_parte', { p_clave: '00000000-0000-4000-8000-000000000009', p_id: d.id, p_items: [{ id: d.items[0].id, cantidad: 1 }], p_total: d.total / 3, p_pagos: [{ metodo: 'yape', monto: d.total / 3 }] });
    Object.assign(salida, { carta, tablero: await f(admin, 'tablero'), caja: await f(admin, 'ver_caja'), publica: await f(null, 'carta_publica'), admin: await f(admin, 'ver_admin') });
    await f(admin, 'cerrar_caja', { p_contado: 2000 });
    salida.reporte = await f(admin, 'reporte', { p_desde: hoy, p_hasta: hoy });
    return salida;
  };
  // Ids, horas y minutos cambian en cada corrida; lo demás debe ser idéntico.
  const limpiar = (x) => JSON.parse(JSON.stringify(x, (k, v) => (['id', 'comanda_id', 'caja_id', 'usuario_id', 'parte_de', 'creado', 'ahora', 'carta_v', 'minutos'].includes(k) || k.endsWith('_en') ? typeof v : v)));
  try { assert.deepEqual(limpiar(await recorrer(async (...a) => sim.llamar(...a))), limpiar(await recorrer((...a) => llamar(db, ...a)))); } finally { await db.close(); }
});
