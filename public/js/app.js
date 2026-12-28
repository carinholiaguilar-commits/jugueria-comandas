// Arranque: sesión, navegación por rol y actualización en vivo.
import { h, crudo, FACTURACION_LISTA, sb, hacer, rpc, configurado, amigable, aviso, sonar, ROLES, destino } from './base.js';
import { DOMINIO } from './config.js';
import { estado, conectar } from './estado.js';
import { LOGO } from './marca.js';
import { pedir, mesas, reposar, recordar, recuperar } from './salon.js';
import caja from './caja.js';
import { cocina, agotados } from './cocina.js';
import { cobrar } from './cobro.js';
import { comprobantes, facturacion } from './comprobantes.js';
import { cartaQr } from './qr.js';
import { resumen } from './ventas.js';
import { historial } from './historial.js';
import { inicio, productos, personas, ajustes } from './admin.js';
import { icono } from './iconos.js';

const proximamente = (titulo) => ({ acciones: {}, html: () => h`<section class="papel angosto proximamente">${icono('facturacion')}<h1>${titulo}</h1><p class="sello">Próximamente</p>
  <p>Aquí podrás emitir boletas y facturas electrónicas. Mientras tanto, cada venta tiene su ticket en PDF.</p></section>` });
const VISTAS = {
  inicio: ['Inicio', inicio], resumen: ['Ventas', resumen], pedir: ['Carta', pedir], mesas: ['Mesas', mesas], historial: ['Historial', historial], cocina: ['Cocina', cocina], agotados: ['Agotados', agotados],
  cobrar: ['Cobrar', cobrar], caja: ['Caja', caja], productos: ['Productos', productos], qr: ['Carta QR', cartaQr], personas: ['Personal', personas], ajustes: ['Ajustes', ajustes],
  comprobantes: ['Comprobantes', FACTURACION_LISTA ? comprobantes : proximamente('Comprobantes')], facturacion: ['Facturación', FACTURACION_LISTA ? facturacion : proximamente('Facturación')],
};
const PESTANAS = {
  mesero: ['pedir', 'mesas', 'cocina'], cocina: ['cocina', 'agotados'], caja: ['cobrar', 'pedir', 'mesas', 'caja', 'comprobantes', 'agotados'],
  admin: ['inicio', 'pedir', 'mesas', 'cocina', 'cobrar'], // el resto se abre desde Inicio
};

const app = document.getElementById('app');
let actual = null;
let pintado = '';
let conectado = true;
let canal = null;

function poner(contenido) {
  const nuevo = contenido.toString();
  const escribiendo = document.activeElement?.id === 'buscar' && document.activeElement;
  if (nuevo === pintado) return; // nada cambió: no se pierde el foco ni un toque a medias
  pintado = nuevo;
  const tiras = '.barra nav, .categorias, aside';
  const donde = [...app.querySelectorAll(tiras)].map((x) => [x.scrollLeft, x.scrollTop]);
  app.innerHTML = nuevo;
  app.querySelectorAll(tiras).forEach((x, i) => { if (donde[i]) [x.scrollLeft, x.scrollTop] = donde[i]; });
  if (escribiendo) { // se reusa el mismo campo: no se pierde lo escrito ni el teclado
    const campo = document.getElementById('buscar');
    if (campo) { campo.replaceWith(escribiendo); escribiendo.focus({ preventScroll: true }); }
  }
}

function pagina() {
  const [, vista] = VISTAS[actual];
  const pestanas = PESTANAS[estado.yo.rol].filter((v) => v !== 'comprobantes' || (FACTURACION_LISTA && estado.tablero.factura));
  const marcada = pestanas.includes(actual) ? actual : pestanas[0];
  return h`<header class="barra"><img class="marca-barra" src="/img/logo.webp" alt="${estado.tablero.config.negocio}">
      <nav aria-label="Secciones">${pestanas.map((v) => h`<button data-ir="${v}" ${v === marcada && h`aria-current="page"`}>${icono(v)}${VISTAS[v][0]}</button>`)}</nav>
      <span class="quien"><span>${estado.yo.nombre}${ROLES[estado.yo.rol] !== estado.yo.nombre && h`<small>${ROLES[estado.yo.rol]}</small>`}</span><button data-salir>Salir</button></span></header>
    ${!conectado && h`<p class="sin-conexion" role="alert">Sin conexión. Lo que ves puede estar desactualizado; se reintenta solo.</p>`}
    ${estado.tablero.falta_revisar && estado.yo.rol !== 'mesero' && [pestanas[0], 'agotados'].includes(actual) && h`<div class="revisar"><p><b>Empieza el día: ¿qué sale hoy y qué no?</b> Lo agotado de ayer volvió a la carta. Pregunta en cocina y marca lo que falte.</p>
      ${actual === 'agotados' ? h`<button class="principal" data-revisado>Ya revisé la carta</button>` : h`<button class="principal" data-ir="agotados">Revisar ahora</button>`}</div>`}
    <main class="vista-${actual}">${marcada !== actual && h`<button class="volver" data-ir="${marcada}">‹ ${VISTAS[marcada][0]}</button>`}${vista.html()}</main>`;
}

function pintar() {
  if (!estado.yo || !estado.tablero || !actual) return;
  recordar();
  document.title = `${VISTAS[actual][0]} · ${estado.tablero.config.negocio}`;
  poner(pagina());
}

async function irA(vista) {
  const destinoVista = VISTAS[vista][1];
  try {
    await destinoVista.cargar?.();
  } catch (e) {
    return aviso(amigable(e), 'mal');
  }
  actual = vista;
  destinoVista.alEntrar?.();
  pintar();
  app.querySelector('.barra [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  scrollTo(0, 0);
}

// Suena lo que le importa a cada uno: pedido nuevo en cocina, lo que salió de cocina en salón.
function avisarCambios(antes, ahora) {
  if (!antes) return;
  const previos = new Map(antes.comandas.flatMap((c) => c.items).map((i) => [i.id, i.estado]));
  const { rol } = estado.yo;
  const items = ahora.comandas.flatMap((c) => c.items.map((i) => ({ ...i, c })));
  if (rol === 'cocina' && items.some((i) => i.estado === 'pendiente' && !previos.has(i.id) && !i.c.parte_de)) sonar([660, 880]);
  if (rol !== 'cocina') {
    const listos = items.filter((i) => i.estado === 'entregado' && i.listo_en && previos.has(i.id) && previos.get(i.id) !== 'entregado' && i.listo_por !== estado.yo.nombre);
    if (listos.length) {
      sonar([880, 1175, 1568]);
      for (const d of new Set(listos.map((i) => destino(i.c)))) aviso(`✓ ${d}: salió de cocina`);
    }
  }
}

let enCurso = null;
let otraVez = false;
// Si llegan varios avisos juntos se hace una consulta, y una más al final para no quedarse con datos viejos.
function refrescar() {
  if (enCurso) { otraVez = true; return enCurso; }
  enCurso = (async () => {
    try {
      do {
        otraVez = false;
        const t = await rpc('tablero');
        if (t.carta_v !== estado.tablero?.carta_v) estado.carta = await rpc('carta');
        estado.desfase = new Date(t.ahora) - Date.now();
        avisarCambios(estado.tablero, t);
        estado.tablero = t;
        if (actual) await VISTAS[actual][1].cargar?.();
      } while (otraVez);
      conectado = true;
    } catch (e) {
      conectado = false;
      if (/no tiene acceso/.test(e.message)) { await salir(); aviso(e.message, 'mal'); }
      else throw e;
    } finally {
      enCurso = null;
      pintar();
    }
  })();
  return enCurso;
}
const enSilencio = () => { if (estado.yo) refrescar().catch((e) => console.warn('No se pudo actualizar:', e.message)); };

function escuchar() {
  canal = sb.channel('pulso')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'pulso' }, enSilencio)
    .subscribe((s) => { canal && (canal.vivo = s === 'SUBSCRIBED'); if (s === 'SUBSCRIBED') enSilencio(); });
}

async function salir() {
  estado.yo = estado.tablero = estado.carta = actual = null;
  if (canal) { sb.removeChannel(canal); canal = null; }
  document.querySelectorAll('dialog').forEach((d) => d.close());
  await sb.auth.signOut({ scope: 'local' });
  pantallaEntrada();
}

function pantallaEntrada(mensaje) {
  document.title = 'Frutoping · Comandas';
  pintado = '';
  poner(h`<main class="entrada"><img class="portada" src="/img/portada.webp" alt=""><form>${crudo(LOGO)}<h1>Bienvenido</h1><p>Entra con tu usuario para empezar el turno.</p>
    ${configurado ? h`<label>Usuario <input name="usuario" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
      <label>Contraseña <input name="clave" type="password" autocomplete="current-password" required></label>
      <p class="alerta" role="alert" ${!mensaje && h`hidden`}>${mensaje}</p>
      <button class="principal ancho">Entrar</button>`
    : h`<p>Falta conectar la base de datos. Completa <code>public/js/config.js</code> con los datos de tu proyecto de Supabase.</p>`}
  </form></main>`);
  app.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const boton = f.querySelector('button');
    const alerta = f.querySelector('.alerta');
    boton.disabled = true;
    alerta.hidden = true;
    try {
      const u = f.usuario.value.trim().toLowerCase();
      // El dueño entra con su correo; el equipo, solo con su usuario.
      const { error } = await sb.auth.signInWithPassword({ email: u.includes('@') ? u : `${u}@${DOMINIO}`, password: f.clave.value });
      if (error) throw error;
      await entrar();
    } catch (err) {
      alerta.textContent = amigable(err);
      alerta.hidden = false;
      boton.disabled = false;
    }
  };
}

export async function entrar() {
  if (canal) { sb.removeChannel(canal); canal = null; }
  estado.tablero = null;
  const yo = await rpc('yo');
  if (!yo) {
    await sb.auth.signOut({ scope: 'local' });
    return pantallaEntrada('Tu cuenta todavía no tiene acceso. Habla con el administrador.');
  }
  estado.yo = yo;
  actual = null;
  reposar(true);
  ultimoToque = Date.now();
  await refrescar();
  recuperar();
  await irA(PESTANAS[yo.rol][0]);
  escuchar();
}

conectar({ refrescar, pintar, irA });

// Al buscar solo cambia la lista: si se repintara todo, el teclado del celular se cerraría en cada letra.
app.addEventListener('input', (e) => {
  if (e.target.id !== 'buscar') return;
  const vista = VISTAS[actual][1];
  vista.buscar(e.target.value);
  document.getElementById('resultados').innerHTML = vista.resultados();
  pintado = pagina().toString();
});

app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a],[data-ir],[data-salir],[data-revisado]');
  if (!el) return;
  if (el.dataset.ir) irA(el.dataset.ir);
  else if ('salir' in el.dataset) salir();
  else if ('revisado' in el.dataset) hacer(el, async () => { await rpc('confirmar_carta'); await refrescar(); aviso('Carta del día confirmada'); });
  else VISTAS[actual][1].acciones[el.dataset.a](el.dataset, el);
});

// Los minutos de los tickets corren solos. Si Realtime se cayó, se consulta cada 20 segundos.
const CON_FORMULARIO = ['ajustes', 'resumen', 'historial', 'caja', 'qr', 'productos', 'comprobantes', 'facturacion'];
setInterval(() => { if (estado.yo && !CON_FORMULARIO.includes(actual)) pintar(); }, 15_000);
setInterval(() => { if (estado.yo && !canal?.vivo) enSilencio(); }, 20_000);
setInterval(enSilencio, 300_000); // a las 3 a. m. vuelve lo agotado sin que nadie toque nada

// El celular del mozo vuelve solo a la carta después de 5 minutos sin uso, salvo que esté mirando Cocina.
const REPOSO = 5 * 60_000;
let ultimoToque = Date.now();
for (const ev of ['pointerdown', 'keydown', 'scroll']) addEventListener(ev, () => { ultimoToque = Date.now(); }, { capture: true, passive: true });
function revisarReposo() {
  if (estado.yo?.rol !== 'mesero' || actual === 'cocina' || Date.now() - ultimoToque < REPOSO) return;
  ultimoToque = Date.now();
  document.querySelectorAll('dialog').forEach((d) => d.close());
  reposar();
  irA('pedir');
}
setInterval(revisarReposo, 5_000);
addEventListener('online', enSilencio);
addEventListener('offline', () => { conectado = false; pintar(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { revisarReposo(); enSilencio(); } });

(async () => {
  if (!configurado) return pantallaEntrada();
  const { data } = await sb.auth.getSession();
  if (!data.session) return pantallaEntrada();
  try { await entrar(); } catch (e) { pantallaEntrada(amigable(e)); }
})();
