import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rango, rangoLibre, barras } from '../public/js/periodos.js';

const HOY = '2026-12-28'; // lunes
test('cada periodo llega hasta hoy y se compara con el anterior a la misma altura', () => {
  assert.deepEqual(rango('dia', HOY, HOY), { desde: HOY, hasta: HOY, fin: HOY, antes: { desde: '2026-12-27', hasta: '2026-12-27' } });
  assert.deepEqual(rango('semana', '2026-12-31', '2026-12-31'), { desde: '2026-12-28', hasta: '2026-12-31', fin: '2027-01-03', antes: { desde: '2026-12-21', hasta: '2026-12-24' } });
  assert.deepEqual(rango('mes', HOY, HOY), { desde: '2026-12-01', hasta: HOY, fin: '2026-12-31', antes: { desde: '2026-11-01', hasta: '2026-11-28' } });
  assert.deepEqual(rango('anio', HOY, HOY).antes, { desde: '2025-01-01', hasta: '2025-12-28' });
});
test('un periodo ya terminado se compara con el anterior completo, aunque tenga menos días', () => {
  assert.deepEqual(rango('mes', '2027-03-10', '2027-05-01'), { desde: '2027-03-01', hasta: '2027-03-31', fin: '2027-03-31', antes: { desde: '2027-02-01', hasta: '2027-02-28' } });
  assert.deepEqual(rango('mes', '2027-03-30', '2027-03-30').antes, { desde: '2027-02-01', hasta: '2027-02-28' });
  assert.deepEqual(rango('semana', '2026-12-27', HOY).desde, '2026-12-21'); // el domingo cierra la semana
});
test('de fecha a fecha se compara con la misma cantidad de días', () => {
  assert.deepEqual(rangoLibre('2026-12-10', '2026-12-12').antes, { desde: '2026-12-07', hasta: '2026-12-09' });
});
test('el gráfico no se salta los días sin ventas y agrupa por mes si son muchos', () => {
  const dias = [{ dia: '2026-12-02', total: 500, ventas: 1 }, { dia: '2026-11-30', total: 300, ventas: 2 }];
  const mes = barras(rango('mes', HOY, HOY), { dias, horas: [] });
  assert.equal(mes.length, 28);
  assert.deepEqual(mes.slice(0, 3).map((b) => b.total), [0, 500, 0]);
  const anio = barras(rango('anio', HOY, HOY), { dias, horas: [] });
  assert.equal(anio.length, 12);
  assert.deepEqual(anio.slice(-2).map((b) => [b.total, b.ventas]), [[300, 2], [500, 1]]);
  assert.deepEqual(barras(rango('dia', HOY, HOY), { dias, horas: [{ hora: 11, total: 5, ventas: 1 }, { hora: 13, total: 9, ventas: 1 }] }).map((b) => b.largo), ['11 a. m.', '12 p. m.', '1 p. m.']);
});
