// El formato exacto que recibe cada proveedor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatoNubefact, formatoFactus, formatoOtro, enLetras, textoQr, leerAvisoFactus } from '../supabase/functions/comprobante/conectores.js';

const emisor = { ruc: '20000000001', razon_social: 'Negocio SAC', nombre_comercial: '', direccion: 'Jr. Uno 1', ubigeo: '150101', departamento: 'Lima', provincia: 'Lima', distrito: 'Lima', establecimiento: '0000' };
const boleta = { tipo: 'boleta', serie: 'B001', numero: 7, cliente_tipo: 'ninguno', cliente_doc: '', cliente_nombre: '', cliente_direccion: '', emitido_en: '2027-01-01T03:30:00.000Z', // en Lima todavía es 31 de diciembre
  tasa: 1050, base: 1448, igv: 152, total: 1600, items: [{ codigo: 'P1', nombre: 'Papaya (Jugos, jarra)', cantidad: 2, precio: 800, base: 1448, igv: 152, total: 1600 }] };
const factura = { ...boleta, tipo: 'factura', serie: 'F001', cliente_tipo: 'ruc', cliente_doc: '20131312955', cliente_nombre: 'Cliente  SAC', cliente_direccion: 'Av. Dos 2' };
const nota = { ...factura, tipo: 'nota_credito', serie: 'FC01', numero: 1, motivo: '01', sustento: 'se anuló', ref: { tipo: 'factura', serie: 'F001', numero: 7, emitido_en: boleta.emitido_en } };

test('Nubefact: campos obligatorios, fecha de Lima y totales que cuadran', () => {
  const b = formatoNubefact(boleta);
  assert.deepEqual([b.operacion, b.tipo_de_comprobante, b.serie, b.numero, b.fecha_de_emision, b.cliente_tipo_de_documento, b.cliente_numero_de_documento, b.cliente_denominacion], ['generar_comprobante', 2, 'B001', 7, '31-12-2026', '-', '-', 'CLIENTES VARIOS']);
  assert.deepEqual([b.porcentaje_de_igv, b.total_gravada, b.total_igv, b.total], [10.5, 14.48, 1.52, 16]);
  assert.deepEqual(b.items[0], { unidad_de_medida: 'NIU', codigo: 'P1', descripcion: 'PAPAYA (JUGOS, JARRA)', cantidad: 2, valor_unitario: 7.24, precio_unitario: 8, subtotal: 14.48, tipo_de_igv: 1, igv: 1.52, total: 16, anticipo_regularizacion: false });
  const f = formatoNubefact(factura);
  assert.deepEqual([f.tipo_de_comprobante, f.cliente_tipo_de_documento, f.cliente_denominacion], [1, '6', 'CLIENTE SAC']);
  const n = formatoNubefact(nota);
  assert.deepEqual([n.tipo_de_comprobante, n.documento_que_se_modifica_tipo, n.documento_que_se_modifica_serie, n.documento_que_se_modifica_numero, n.tipo_de_nota_de_credito], [3, 1, 'F001', 7, 1]);
  const x = formatoNubefact({ ...boleta, tasa: 0, base: 1600, igv: 0 });
  assert.deepEqual([x.total_gravada, x.total_exonerada, x.items[0].tipo_de_igv], ['', 16, 8]);
});

test('Factus: estructura de la guía para factura, boleta y nota de crédito', () => {
  const f = formatoFactus(factura, emisor);
  assert.deepEqual([f['tipo-comprobante'], f['serie-correlativo'], f['fecha-emision'], f['hora-emision'], f['tipo-operacion']], ['01', 'F001-00000007', '2026-12-31', '22:30:00', '0101']);
  assert.deepEqual(f['forma-pago'], { 'medio-pago': 'Contado' });
  assert.equal(f.emisor['nombre-comercial'], 'NEGOCIO SAC');
  assert.deepEqual([f.totales['total-items'], f.totales['total-impuestos'], f.totales['importe-total']], [14.48, 1.52, 16]);
  assert.equal(f['propiedades-adicionales'][0].valor, 'DIECISEIS CON 00/100 SOLES');
  const b = formatoFactus(boleta, emisor);
  assert.deepEqual([b.cliente['numero-documento'], b.cliente['tipo-documento'], b['forma-pago']], ['-', '0', undefined]);
  const n = formatoFactus(nota, emisor);
  assert.deepEqual([n['motivo-nc-dc'], n['tipo-operacion'], n['documentos-relacionados'][0].id, n['montos-adicionales'][0].id], ['01', undefined, 'F001-00000007', '1001']);
  assert.deepEqual([['1', '0', '06'], ['1', '4287'], ['1', '2335'], ['1', '98'], ['2', '0'], ['0', '0']].map(([tipo, codigo, status]) => leerAvisoFactus({ tipo, codigo, status })), ['aceptado', 'aceptado', 'rechazado', 'observado', 'anulado', 'enviado']);
});

test('formato propio, monto en letras y QR', () => {
  assert.equal(formatoOtro(nota, emisor).comprobante.modifica.numero, 7);
  assert.deepEqual([0, 100, 2150, 10000, 100000, 2100050, 100000000].map(enLetras), ['CERO CON 00/100 SOLES', 'UNO CON 00/100 SOLES', 'VEINTIUNO CON 50/100 SOLES', 'CIEN CON 00/100 SOLES', 'MIL CON 00/100 SOLES', 'VEINTIUN MIL CON 50/100 SOLES', 'UN MILLON CON 00/100 SOLES']);
  assert.equal(textoQr(factura, emisor, 'h'), '20000000001|01|F001|7|1.52|16.00|2026-12-31|6|20131312955|h|');
});
