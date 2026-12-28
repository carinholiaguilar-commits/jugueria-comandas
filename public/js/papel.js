// Papeles en PDF: el ticket de la venta y el armado del archivo. Se dibuja en un lienzo con la letra y el logo del negocio.
// El ticket mide 80 mm de ancho: cuando llegue la tickera, ese mismo PDF se imprime sin cambiar nada.
import { soles, aCampo, nombreMetodo, destino, fechaHora, hoyLima } from './base.js';
import { estado } from './estado.js';
import { LEMA } from './marca.js';

export const TINTA = '#2f4238';
export const VERDE = '#4a7460';
export const NARANJA = '#a9522c';
export const SUAVE = '#63706a';
const MENTA = '#d3e5d3';

export function descargar(blob, nombre) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000); // en el celular la descarga puede tardar en empezar
}
/** `deFuera`: las fotos que subió la dueña están en otro servidor, y sin este permiso no se podría guardar el dibujo. */
export async function imagen(src, deFuera = false) {
  const img = new Image();
  if (deFuera) img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  return img;
}
/** El lienzo no espera a la letra: hay que tenerla cargada antes de dibujar. */
export const letras = () => Promise.all(['400 40px Lobster', '500 40px Montserrat', '700 40px Montserrat'].map((f) => document.fonts.load(f)));
export const lienzo = (ancho, alto) => Object.assign(document.createElement('canvas'), { width: ancho, height: alto });

/** Un PDF con una imagen JPG a todo el tamaño en cada página: [{ jpg, ancho, alto }]. */
export function pdfDeJpg(paginas, mm) {
  const w = +(mm * 72 / 25.4).toFixed(2);
  const partes = [];
  const inicios = [];
  let largo = 0;
  const poner = (x) => { const b = typeof x === 'string' ? new TextEncoder().encode(x) : x; partes.push(b); largo += b.length; };
  const objeto = (...cuerpo) => { inicios.push(largo); poner(`${inicios.length} 0 obj\n`); cuerpo.forEach(poner); poner('\nendobj\n'); };
  poner('%PDF-1.4\n');
  objeto('<< /Type /Catalog /Pages 2 0 R >>');
  objeto(`<< /Type /Pages /Kids [${paginas.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${paginas.length} >>`);
  paginas.forEach(({ jpg, ancho, alto }, i) => {
    const n = 3 + i * 3;
    const alt = +(w * alto / ancho).toFixed(2);
    const dibujo = `q ${w} 0 0 ${alt} 0 0 cm /I Do Q`;
    objeto(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${alt}] /Contents ${n + 1} 0 R /Resources << /XObject << /I ${n + 2} 0 R >> >> >>`);
    objeto(`<< /Length ${dibujo.length} >>\nstream\n${dibujo}\nendstream`);
    objeto(`<< /Type /XObject /Subtype /Image /Width ${ancho} /Height ${alto} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream');
  });
  const tabla = largo;
  poner(`xref\n0 ${inicios.length + 1}\n0000000000 65535 f \n${inicios.map((i) => `${String(i).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${inicios.length + 1} /Root 1 0 R >>\nstartxref\n${tabla}\n%%EOF\n`);
  return new Blob(partes, { type: 'application/pdf' });
}
export async function aJpg(c) {
  const jpg = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.93));
  return new Uint8Array(await jpg.arrayBuffer());
}
export const aPdf = async (c, mm) => pdfDeJpg([{ jpg: await aJpg(c), ancho: c.width, alto: c.height }], mm);

// ---------- Ticket ----------
const ANCHO = 960; // 80 mm a 12 puntos por milímetro
const BORDE = 60;

export function renglones(g, texto, ancho) {
  const salida = [''];
  for (const palabra of texto.split(/\s+/)) {
    const junto = `${salida.at(-1)} ${palabra}`.trim();
    if (salida.at(-1) && g.measureText(junto).width > ancho) salida.push(palabra);
    else salida[salida.length - 1] = junto;
  }
  return salida;
}

/** Dibuja el ticket y devuelve hasta dónde llegó. Se llama dos veces: la primera solo mide el alto. */
function dibujarTicket(g, c, logo) {
  let y = 50;
  const cobrada = c.pagos.length > 0;
  const texto = (t, { x = ANCHO / 2, f = '500 32px Montserrat', color = TINTA, alinear = 'center', ancho = ANCHO - 2 * BORDE, alto = 1.3 } = {}) => {
    g.font = f; g.fillStyle = color; g.textAlign = alinear; g.textBaseline = 'top';
    const paso = parseInt(f.match(/(\d+)px/)[1], 10) * alto;
    for (const r of renglones(g, t, ancho)) { g.fillText(r, x, y); y += paso; }
  };
  const par = (a, b, f, color = TINTA) => { // dos textos en el mismo renglón: el de la derecha no se parte
    g.font = f;
    const y0 = y;
    texto(b, { x: ANCHO - BORDE, f, color, alinear: 'right' });
    const y1 = y;
    y = y0;
    texto(a, { x: BORDE, f, color, alinear: 'left', ancho: ANCHO - 2 * BORDE - g.measureText(b).width - 30 });
    y = Math.max(y, y1);
  };
  const franja = (alto, color) => { g.fillStyle = color; g.beginPath(); g.roundRect(BORDE - 20, y, ANCHO - 2 * BORDE + 40, alto, 28); g.fill(); };
  const corte = () => {
    y += 22;
    g.strokeStyle = '#a9b5ac'; g.lineWidth = 3; g.setLineDash([12, 10]);
    g.beginPath(); g.moveTo(BORDE, y); g.lineTo(ANCHO - BORDE, y); g.stroke();
    g.setLineDash([]);
    y += 26;
  };

  g.drawImage(logo, (ANCHO - 500) / 2, y, 500, 500 * logo.naturalHeight / logo.naturalWidth);
  y += 500 * logo.naturalHeight / logo.naturalWidth + 22;
  texto(estado.tablero.config.negocio, { f: '400 70px Lobster', color: VERDE, alto: 1.2 });
  texto(LEMA, { f: '500 28px Montserrat', color: SUAVE });
  y += 26;

  g.font = '700 46px Montserrat';
  const lugar = renglones(g, destino(c), 530);
  const alto = Math.max(lugar.length * 56 + 44, 100);
  franja(alto, MENTA);
  const y0 = y;
  y += (alto - lugar.length * 56) / 2 + 4;
  lugar.forEach((r) => { g.font = '700 46px Montserrat'; g.fillStyle = TINTA; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(r, BORDE + 14, y); y += 56; });
  y = y0 + (alto - 34) / 2;
  texto(`${cobrada ? 'Ticket' : 'Cuenta'} N.º ${c.numero}`, { x: ANCHO - BORDE - 14, f: '700 34px Montserrat', color: VERDE, alinear: 'right' });
  y = y0 + alto + 24;
  par(fechaHora(c.cobrado_en ?? c.creado), `Atendió: ${c.usuario}`, '500 30px Montserrat', SUAVE);
  corte();

  for (const i of c.items.filter((x) => x.estado !== 'anulado')) {
    par(`${i.cantidad} × ${i.nombre}`, aCampo(i.precio * i.cantidad), '700 36px Montserrat');
    const detalle = [i.categoria, i.jarra && 'Jarra', ...i.opciones.filter((o) => !o.habitual).map((o) => o.nombre), i.cantidad > 1 && `${soles(i.precio)} cada uno`].filter(Boolean).join(' · ');
    texto(detalle, { x: BORDE, f: '500 28px Montserrat', color: SUAVE, alinear: 'left' });
    y += 16;
  }
  corte();

  franja(120, VERDE);
  y += 34;
  g.font = '700 48px Montserrat'; g.fillStyle = '#fff'; g.textBaseline = 'top';
  g.textAlign = 'left'; g.fillText('TOTAL', BORDE + 14, y);
  g.textAlign = 'right'; g.fillText(soles(c.total), ANCHO - BORDE - 14, y);
  y += 114;
  c.pagos.forEach((p) => par(`Pagó con ${nombreMetodo(p.metodo)}`, soles(p.monto), '500 34px Montserrat'));
  const efectivo = c.pagos.find((p) => p.metodo === 'efectivo')?.monto ?? 0;
  if (c.recibido > efectivo) {
    par('Entregó', soles(c.recibido), '500 34px Montserrat');
    par('Vuelto', soles(c.recibido - efectivo), '700 34px Montserrat');
  }
  y += 34;
  texto(cobrada ? '¡Gracias por tu visita!' : '¡Buen provecho!', { f: '400 60px Lobster', color: NARANJA, alto: 1.25 });
  y += 8;
  texto('Documento interno. No es comprobante de pago. Solicita tu boleta o factura.', { f: '500 26px Montserrat', color: SUAVE });
  return y + 50;
}

export async function ticketPdf(c) {
  const [logo] = await Promise.all([imagen('/img/logo.webp'), letras()]);
  const alto = Math.ceil(dibujarTicket(lienzo(ANCHO, 10).getContext('2d'), c, logo));
  const hoja = lienzo(ANCHO, alto);
  const g = hoja.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, ANCHO, alto);
  dibujarTicket(g, c, logo);
  descargar(await aPdf(hoja, 80), `${c.pagos.length ? 'ticket' : 'cuenta'}-frutoping-${hoyLima()}-n${c.numero}.pdf`);
}
