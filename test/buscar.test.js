import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buscarProductos } from '../public/js/buscar.js';

// La carta de verdad, leída de las migraciones.
const sql = ['20261215000003_carta_frutoping', '20261228000005_fotos_y_platillos'].map((f) => readFileSync(new URL(`../supabase/migrations/${f}.sql`, import.meta.url), 'utf8')).join('\n');
const filas = [...sql.matchAll(/^ {2}\((\d+), '([^']+)', '([^']+)', '([^']*)', \d+, '#/gm)];
const nombres = [...new Set(filas.map((f) => f[2]))];
const carta = { categorias: nombres.map((nombre, id) => ({ id, nombre })), productos: filas.filter((f, i) => filas.findIndex((x) => x[2] === f[2] && x[3] === f[3]) === i).map(([, , c, nombre, descripcion], id) => ({ id, categoria_id: nombres.indexOf(c), nombre, descripcion })) };
const ver = (t) => { const r = buscarProductos(carta, t); const n = (p) => `${nombres[p.categoria_id]}: ${p.nombre}`; return { exactos: r.exactos.map(n), otros: r.otros.map(n) }; };

test('cada producto aparece al buscar su nombre, su nombre con la sección y cada palabra que lleva', () => {
  assert.equal(carta.productos.length, 77);
  for (const p of carta.productos) {
    const seccion = nombres[p.categoria_id];
    for (const t of [p.nombre, `${seccion} de ${p.nombre}`, `${p.nombre} ${seccion}`.toUpperCase()]) assert.ok(buscarProductos(carta, t).exactos.includes(p), t);
    for (const w of `${p.nombre} ${p.descripcion}`.split(/[^\p{L}]+/u).filter((x) => x.length > 3)) {
      const r = buscarProductos(carta, w);
      assert.ok(r.exactos.includes(p), `${w} → ${p.nombre}`);
      if (w === 'refresco') continue; // es una sección: "refresco de piña" no debe traer el chicharrón
      for (const q of carta.productos.filter((x) => x !== p)) { // mezclado con otro, los dos salen
        const m = buscarProductos(carta, `${w} con ${q.nombre}`);
        assert.ok(m.exactos.includes(p) || m.otros.includes(p), `${w} con ${q.nombre} → ${p.nombre}`);
      }
    }
  }
});

test('como habla la gente', () => {
  for (const [t, primero] of [['pan con pollo', 'Sándwich: Pollo'], ['pan con huevo', 'Sándwich: Huevo'], ['panes con queso', 'Sándwich: Queso'], ['sanguche de pollo', 'Sándwich: Pollo'], ['pan con chorizo', 'Sándwich: Choripán'],
    ['jugos de fresa', 'Jugos: Fresa'], ['hamburgesa de carne', 'Hamburguesas: Carne'], ['refresco de maracuya', 'Refrescos: Maracuyá'], ['pescado', 'Desayunos: Pango maparate'], ['pan con polo', 'Sándwich: Pollo'], ['te de anis', 'Calientes: Infusión de anís']]) assert.equal(ver(t).exactos[0], primero, t);
  const pollo = ver('pollo').exactos;
  for (const x of ['Sándwich: Pollo', 'Hamburguesas: Pollo', 'Desayunos: Pechuga', 'Sándwich: Quesadillas Rapiditas']) assert.ok(pollo.includes(x), x);
  assert.deepEqual(ver('pan').exactos, ['Sándwich: Pollo', 'Sándwich: Huevo', 'Sándwich: Queso', 'Sándwich: Choripán', 'Sándwich: Salchipán', 'Hamburguesas: Pollo', 'Hamburguesas: Carne']);
  assert.ok(ver('pan con pollo').otros.includes('Desayunos: Pechuga') && ver('pan con pollo').otros.includes('Sándwich: Huevo'));
  assert.ok(ver('jugo de fresa').otros.includes('Frappes: Fresa') && !ver('jugo de fresa').otros.includes('Jugos: Piña'));
  assert.deepEqual(ver('xyz'), { exactos: [], otros: [] });
});
