// Piezas comunes: plantillas seguras, conexión con Supabase, dinero, diálogos y avisos.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { h, crudo, rutaFoto } from './plantilla.js';

export { h, crudo };

// ---------- Supabase ----------
export const configurado = !!(SUPABASE_URL && SUPABASE_KEY);
export const sb = configurado ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;

export function amigable(e) {
  const m = String(e?.message ?? e);
  if (e?.code === 'P0001') return m; // mensajes escritos por nosotros en las funciones SQL
  if (/invalid login/i.test(m)) return 'Usuario o contraseña incorrectos.';
  if (!navigator.onLine || /fetch|network|timeout/i.test(m)) return 'Sin internet. Revisa el wifi e intenta otra vez.';
  if (/rate limit|too many/i.test(m)) return 'Demasiados intentos. Espera un momento.';
  if (/jwt|permission denied/i.test(m)) return 'Tu sesión terminó. Sal y vuelve a entrar.';
  console.error(e);
  return 'No se pudo completar. Intenta otra vez.';
}

export async function rpc(nombre, args) {
  const { data, error } = await sb.rpc(nombre, args);
  if (error) throw error;
  return data;
}

export async function equipo(datos) {
  const { data, error } = await sb.functions.invoke('equipo', { body: datos });
  if (error) throw Object.assign(new Error('No responde la función "equipo". ¿Ya la desplegaste en Supabase?'), { code: 'P0001' });
  if (data.error) throw Object.assign(new Error(data.error), { code: 'P0001' });
}

// ---------- Dinero (céntimos enteros) y horas ----------
/** Precio en la carta: 0 significa que el dueño todavía no lo puso. */
export const soles = (c) => `S/\u00a0${(c / 100).toFixed(2)}`;
/** "12", "12.5", "S/ 12,50" -> céntimos. null si no se entiende. */
export function aCentimos(txt) {
  const m = /^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(String(txt).replace(/S\/\.?|\s/gi, '').replace(',', '.'));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}
export const aCampo = (c) => (c / 100).toFixed(2);
export const hora = (iso) => new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' });
export const fechaHora = (iso) => new Date(iso).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Lima' });
export const hoyLima = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);

// Por ahora no se cobra con tarjeta. Para volver a ofrecerla basta con agregar ['tarjeta', 'Tarjeta']: la base ya la acepta.
export const METODOS = [['efectivo', 'Efectivo'], ['yape', 'Yape'], ['plin', 'Plin']];
export const nombreMetodo = (m) => METODOS.find(([x]) => x === m)?.[1] ?? 'Tarjeta';
// Boletas y facturas por SUNAT: todo está hecho y guardado, pero todavía no se usa. Con true vuelven a verse.
export const FACTURACION_LISTA = false;
export const ROLES = { admin: 'Administrador', caja: 'Caja', cocina: 'Cocina', mesero: 'Mozo' };
// Lo que no es de una mesa se pide y se recoge en la barra.
export const destino = (c) => c.mesa ?? (c.cliente ? `Barra, para llevar: ${c.cliente}` : 'Barra, para llevar');

// Jarra, vaso o plato lleno con el color de la fruta: se reconoce el producto antes de leerlo.
export function dibujo(colores, forma) {
  const c = colores.split(',');
  const capas = c.map((x, i) => `${x} ${(i * 100) / c.length}% ${((i + 1) * 100) / c.length}%`).join(', ');
  return h`<span class="dibujo ${forma}" aria-hidden="true"><i style="background:linear-gradient(0deg, ${capas})"></i></span>`;
}

// ---------- Jarras ----------
/** Los jugos se venden por jarra: "Fresa, jarra". Lo demás, solo su nombre. */
export const conJarra = (i) => (i.jarra ? `${i.nombre}, jarra` : i.nombre);
export const cuantoQueda = (n, cat) => `${n === 1 ? 'Queda' : 'Quedan'} ${n}${cat.jarras ? (n === 1 ? ' jarra' : ' jarras') : ''}`;

// ---------- Buscar ----------
export { buscarProductos } from './buscar.js';
export const buscador = (valor, ejemplo) => h`<label class="buscador"><span class="oculto">Buscar</span><svg class="icono" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.500 15.500 5 5"/></svg><input id="buscar" type="search" enterkeyhint="search" autocomplete="off" placeholder="${ejemplo}" value="${valor}"></label>`;

/** Foto del producto, o el dibujo si todavía no tiene. */
export const foto = (p, categoria) => (p.foto ? h`<img class="foto" src="${rutaFoto(p.foto)}" alt="" width="320" height="320" decoding="sync">` : h`<span class="foto">${dibujo(p.colores, categoria.jarras ? 'jarra' : categoria.forma)}</span>`);

// ---------- Avisos ----------
export function aviso(mensaje, tipo = 'bien') {
  const el = document.createElement('div');
  el.className = `aviso ${tipo}`;
  el.textContent = mensaje;
  // Un diálogo abierto tapa el resto de la página: el error va dentro para que se vea.
  const abierto = tipo === 'mal' && [...document.querySelectorAll('dialog[open]')].at(-1);
  (abierto || document.getElementById('avisos')).append(el);
  setTimeout(() => el.remove(), tipo === 'mal' ? 6000 : 3000);
}

let audio;
addEventListener('pointerdown', () => { audio ??= new AudioContext(); audio.resume(); });
export function sonar(notas) {
  if (audio?.state !== 'running') return;
  notas.forEach((frecuencia, i) => {
    const osc = audio.createOscillator();
    const vol = audio.createGain();
    const t = audio.currentTime + i * 0.18;
    osc.frequency.value = frecuencia;
    vol.gain.setValueAtTime(0.25, t);
    vol.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
    osc.connect(vol).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.18);
  });
}

/** Ejecuta una acción mostrando el error si falla y evitando el doble toque. */
export const SIN_AVISO = new Error('ya avisado'); // para cancelar cuando el mensaje ya se mostró
export async function hacer(boton, fn) {
  if (boton?.disabled) return;
  if (boton) boton.disabled = true;
  try {
    await fn();
  } catch (e) {
    if (e !== SIN_AVISO) aviso(amigable(e), 'mal');
  } finally {
    if (boton) boton.disabled = false;
  }
}

/** Abre un diálogo. `alEnviar(datos, formulario)` corre al confirmar; si no falla, se cierra. */
export function dialogo({ titulo, cuerpo, boton = 'Guardar', peligro = false, clase = '', alEnviar, alMontar }) {
  const d = document.createElement('dialog');
  d.className = clase;
  d.innerHTML = h`<form novalidate>
    <header><h2>${titulo}</h2><button type="button" class="cerrar" aria-label="Cerrar">×</button></header>
    <div class="cuerpo">${cuerpo}</div>
    ${alEnviar && h`<footer><button class="${peligro ? 'peligro' : 'principal'}">${boton}</button></footer>`}
  </form>`;
  document.body.append(d);
  const f = d.querySelector('form');
  d.querySelector('.cerrar').onclick = () => d.close();
  d.onclick = (e) => { if (e.target === d) d.close(); };
  d.onclose = () => d.remove();
  f.onsubmit = (e) => {
    e.preventDefault();
    hacer(f.querySelector('footer button'), async () => {
      await alEnviar?.(Object.fromEntries(new FormData(f)), f);
      d.close();
    });
  };
  alMontar?.(f, d);
  d.showModal();
  return d;
}

export const pedirMotivo = (titulo, fn) => dialogo({
  titulo, boton: 'Anular', peligro: true,
  cuerpo: h`<label>Motivo <input name="motivo" maxlength="100" autocomplete="off" autofocus placeholder="Ej.: el cliente cambió de idea"></label>`,
  alEnviar: ({ motivo }) => fn(motivo),
});

export const errorDeCampo = (mensaje) => Object.assign(new Error(mensaje), { code: 'P0001' });
export const leerMonto = (txt, nombre = 'el monto') => {
  const c = aCentimos(txt);
  if (c === null) throw errorDeCampo(`Escribe bien ${nombre}. Ejemplo: 12.50`);
  return c;
};
