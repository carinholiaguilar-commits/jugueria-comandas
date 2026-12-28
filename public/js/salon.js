// Salón: la carta (donde se toma el pedido) y las mesas abiertas con su historial.
import { h, rpc, soles, foto, cuantoQueda, buscarProductos, buscador, dialogo, hacer, pedirMotivo, aviso, destino, hora, errorDeCampo, SIN_AVISO } from './base.js';
import { estado, refrescar, pintar, irA, juntas, minutosDesde } from './estado.js';
import { abrirCobro, abrirPartes, anularMesa } from './cobro.js';

const nuevoCarrito = () => ({ envio: crypto.randomUUID(), items: [], destino: null, dudoso: false });
let carrito = nuevoCarrito();
let fija = null; // id de la comanda a la que se está agregando, si se vino desde una mesa
let categoria = 0; // 0 = Todo
let busqueda = '';
let hojaAbierta = false; // en celular el pedido sube como una hoja
let mesaVista = null;

const vivos = (c) => c.items.filter((i) => i.estado !== 'anulado');
const total = (items) => items.reduce((s, i) => s + i.precio * i.cantidad, 0);
const cuenta = (items) => items.reduce((s, i) => s + i.cantidad, 0);
const unicos = (l) => [...new Set(l)];
const textoOpciones = (ops) => ops.filter((o) => !o.habitual).map((o) => o.nombre).join(' · ');
const comandaDe = (id) => juntas().find((c) => c.id === id);
const mozosDe = (c) => unicos(vivos(c).map((i) => i.usuario)).join(' y ') || c.usuario;

// El taper es un producto de la carta (config.taper_id) y se agrega a mano con su botón.
const taperDe = () => estado.carta.productos.find((p) => p.id === estado.tablero.config.taper_id);
const hayTaper = () => { const t = taperDe(); return t?.disponible && t.precio > 0; };
const tapersMarcados = () => cuenta(carrito.items.filter((i) => i.producto_id === taperDe()?.id));
function ponerTapers(n) {
  const t = taperDe();
  carrito.items = carrito.items.filter((i) => i.producto_id !== t.id);
  if (n > 0) carrito.items.push({ producto_id: t.id, nombre: t.nombre, categoria: estado.carta.categorias.find((c) => c.id === t.categoria_id).nombre, jarra: false, opciones: [], ops: [], precio: t.precio, cantidad: n, nota: '', llevar: true });
}
const pasos = (valor, nombre) => h`<div class="cantidad grande"><button type="button" data-paso="-1" aria-label="Uno menos">−</button><input name="${nombre}" value="${valor}" readonly aria-label="Cantidad"><button type="button" data-paso="1" aria-label="Uno más">+</button></div>`;
const montarPasos = (f, campo, min, max, alCambiar) => f.querySelectorAll('[data-paso]').forEach((b) => { b.onclick = () => { campo.value = Math.min(max, Math.max(min, Number(campo.value) + Number(b.dataset.paso))); alCambiar(); }; });

/** Solo si alguna sección tiene encendido el taper automático (hoy ninguna): suma uno por producto para llevar. */
function conTapers(items, todoLlevar = false) {
  const lista = todoLlevar ? items.map((i) => ({ ...i, llevar: true })) : items;
  const taper = taperDe();
  if (!taper?.disponible || !taper.precio) return lista;
  const usa = new Set(estado.carta.productos.filter((p) => estado.carta.categorias.find((c) => c.id === p.categoria_id).taper).map((p) => p.id));
  let faltan = cuenta(lista.filter((i) => i.llevar && usa.has(i.producto_id))) - cuenta(lista.filter((i) => i.producto_id === taper.id));
  const extra = [];
  for (; faltan > 0; faltan -= 50) extra.push({ producto_id: taper.id, nombre: taper.nombre, precio: taper.precio, cantidad: Math.min(50, faltan), opciones: [], nota: '', llevar: true, automatico: true }); // 50 = máximo por línea
  return [...lista, ...extra];
}
const enBarra = (c) => !!c && !c.mesa;
const comida = () => carrito.items.filter((i) => i.producto_id !== taperDe()?.id);
const todoParaLlevar = () => comida().length > 0 && comida().every((i) => i.llevar);

// ---------- El pedido a medio marcar se guarda en el aparato: recargar o cerrar la página no lo borra ----------
const DURA = 12 * 60 * 60_000; // lo que quedó de otro turno ya no sirve
const lugar = () => `frutoping-pedido-${estado.yo.id}`; // cada persona tiene el suyo, aunque compartan el celular
let guardado = null;

/** Se llama en cada repintado; solo escribe si algo cambió. */
export function recordar() {
  const { enviando, ...c } = carrito;
  // Si la página se cierra a mitad del envío no se sabe si llegó: al volver se reenvía con la misma clave y no se duplica.
  const texto = c.items.length ? JSON.stringify({ carrito: { ...c, dudoso: c.dudoso || !!enviando }, fija }) : '';
  if (texto === guardado) return;
  guardado = texto;
  try {
    if (texto) localStorage.setItem(lugar(), JSON.stringify({ hora: Date.now(), texto }));
    else localStorage.removeItem(lugar());
  } catch { /* navegación privada o sin espacio: sigue en memoria */ }
}

/** Al entrar, con la carta ya cargada: devuelve lo que esta persona estaba marcando. */
export function recuperar() {
  guardado = null;
  let previo;
  try {
    const { hora: cuando, texto } = JSON.parse(localStorage.getItem(lugar()));
    if (Date.now() - cuando < DURA) previo = JSON.parse(texto);
  } catch { /* no había nada guardado */ }
  if (!previo?.carrito?.items?.length) return;
  carrito = previo.carrito;
  fija = previo.fija;
  if (carrito.dudoso) return aviso('Tu último pedido quedó a medio enviar. Toca "Enviar otra vez": no se duplicará.', 'mal');
  carrito.envio = crypto.randomUUID(); // nunca se envió: clave nueva, por si hay otra pestaña con lo mismo
  // La carta pudo cambiar mientras tanto: se actualizan precios y sale lo que ya no se vende.
  const { productos, opciones } = estado.carta;
  const quitados = [];
  carrito.items = carrito.items.filter((i) => {
    const p = productos.find((x) => x.id === i.producto_id);
    const ops = i.opciones.map((id) => opciones.find((o) => o.id === id));
    if (!p || ops.includes(undefined)) { quitados.push(i.nombre); return false; }
    i.precio = p.precio + ops.reduce((s, o) => s + o.precio, 0);
    return true;
  });
  if (quitados.length) aviso(`Ya no está en la carta y se quitó del pedido: ${quitados.join(', ')}`, 'mal');
  if (carrito.items.length) aviso('Tu pedido sigue aquí, puedes continuar');
  else fija = null;
}

/** Después de 5 minutos sin tocar nada se vuelve a la carta. Lo que ya estaba marcado no se pierde, ni su mesa. */
export function reposar(otraPersona = false) {
  if (otraPersona) carrito = nuevoCarrito();
  if (!carrito.items.length) fija = null;
  hojaAbierta = false;
  mesaVista = null;
  categoria = 0;
  busqueda = '';
}

// ---------- Carta ----------
const TODO = { id: 0, nombre: 'Todo', icono: '', color: '#d3e5d3' };
export const chips = (categorias, actual, accion = 'categoria') => h`<nav class="categorias" aria-label="Secciones de la carta">${[TODO, ...categorias].map((c) => h`<button data-a="${accion}" data-id="${c.id}" aria-pressed="${String(c.id === actual)}" style="--color:${c.color}">${c.icono && h`<span aria-hidden="true">${c.icono}</span>`}${c.nombre}</button>`)}</nav>`;

/** Productos por sección, según el botón elegido o lo que se busca (la búsqueda mira toda la carta). */
export function porSeccion(carta, actual, texto, lista) {
  const grupos = (ps) => carta.categorias.map((c) => [c, ps.filter((p) => p.categoria_id === c.id)]).filter(([, suyos]) => suyos.length).map(([c, suyos]) => lista(c, suyos));
  if (!texto.trim()) {
    const ps = carta.productos.filter((p) => !actual || p.categoria_id === actual);
    return ps.length ? h`${grupos(ps)}` : h`<p class="vacio grande">Esta sección no tiene productos.</p>`;
  }
  const { exactos, otros } = buscarProductos(carta, texto);
  if (!exactos.length && !otros.length) return h`<p class="vacio grande">No encontramos “${texto.trim()}”. Prueba con otra palabra.</p>`;
  return h`${grupos(exactos)}${exactos.length > 0 && otros.length > 0 && h`<p class="otros">También te puede servir</p>`}${grupos(otros)}`;
}
export const enCuadros = (pintarUno) => (c, ps) => h`<section class="grupo"><h2>${c.nombre}</h2><div class="productos">${ps.map((p) => pintarUno(p, c))}</div></section>`;

const linea = (i, n) => h`<li class="renglon">
  <div class="linea"><b>${i.nombre}</b><span>${soles(i.precio * i.cantidad)}</span></div>
  <small>${[i.categoria, i.jarra && 'Jarra', textoOpciones(i.ops), i.nota].filter(Boolean).join(' · ')}</small>
  <div class="linea"><div class="cantidad"><button data-a="menos" data-n="${n}" aria-label="Quitar uno de ${i.nombre}">−</button><b>${i.cantidad}</b><button data-a="mas" data-n="${n}" aria-label="Agregar uno de ${i.nombre}">+</button></div>
    ${i.producto_id !== taperDe()?.id && h`<button class="chico interruptor" data-a="llevar" data-n="${n}" aria-pressed="${String(i.llevar)}">Para llevar</button>`}</div>
</li>`;

// Cuánto de un producto contado ("quedan 5") está ya en este pedido. 
const marcado = (id) => cuenta(carrito.items.filter((i) => i.producto_id === id));
function alcanza(id, cantidad) {
  const p = estado.carta.productos.find((x) => x.id === id);
  if (p?.quedan == null || marcado(id) + cantidad <= p.quedan) return true;
  const cat = estado.carta.categorias.find((c) => c.id === p.categoria_id);
  aviso(`${p.nombre}: ${cuantoQueda(p.quedan, cat).toLowerCase()} y no alcanza para más.`, 'mal');
  return false;
}

function casilla(p, cat) {
  const n = cuenta(carrito.items.filter((i) => i.producto_id === p.id));
  return h`<button class="producto ${!p.disponible && 'agotado'}" data-a="producto" data-id="${p.id}" ${(!p.disponible || !p.precio) && h`disabled`}>
    ${foto(p, cat)}${n > 0 && h`<span class="globo" aria-label="${n} en el pedido">${n}</span>`}
    <strong>${p.nombre}</strong>${p.descripcion && h`<small>${p.descripcion}</small>`}
    <span class="precio">${!p.disponible ? 'Agotado' : p.precio ? soles(p.precio) : 'Sin precio'}</span>
    ${p.disponible && cat.jarras && h`<small>Jarra</small>`}
    ${p.disponible && p.quedan != null && h`<span class="quedan">${cuantoQueda(p.quedan, cat)}</span>`}</button>`;
}

export const pedir = {
  buscar: (t) => { busqueda = t; },
  resultados: () => porSeccion(estado.carta, categoria, busqueda, enCuadros(casilla)),
  html() {
    const { categorias } = estado.carta;
    if (!categorias.some((c) => c.id === categoria)) categoria = 0;
    const mesa = fija && comandaDe(fija);
    const { items, dudoso } = carrito;
    const completo = conTapers(items, enBarra(mesa));
    const tapers = completo.filter((i) => i.automatico);
    const enviarA = dudoso ? 'Enviar otra vez' : mesa ? `Enviar a ${destino(mesa)}` : todoParaLlevar() ? 'Enviar para llevar (barra)' : 'Elegir mesa o barra y enviar';
    return h`${mesa && h`<p class="franja"><span>Agregando a <b>${destino(mesa)}</b></span><button class="chico" data-a="soltar">Cambiar</button></p>`}
    <div class="pedido">
      <div>
        <div class="filtros">${buscador(busqueda, 'Buscar en la carta')}${chips(categorias, busqueda.trim() ? null : categoria)}</div>
        <div id="resultados">${pedir.resultados()}</div>
      </div>
      <aside class="${hojaAbierta && 'abierta'}" aria-label="Pedido">
        <section class="papel"><div class="linea"><h2>Pedido${mesa && ` · ${destino(mesa)}`}</h2><button class="chico suave cerrar-hoja" data-a="hoja">Seguir eligiendo</button></div>
          ${items.length ? h`${!mesa && h`<button class="ancho interruptor" data-a="todoLlevar" aria-pressed="${String(todoParaLlevar())}">Todo para llevar (barra)</button>`}<ul>${items.map(linea)}${tapers.map((i) => h`<li><div class="linea"><b>${i.cantidad} × ${i.nombre}</b><span>${soles(i.precio * i.cantidad)}</span></div><small>Se agrega solo: uno por cada producto para llevar</small></li>`)}</ul>
            ${hayTaper() && !dudoso && !tapersMarcados() && (enBarra(mesa) || comida().some((i) => i.llevar)) && h`<button class="ancho" data-a="taper">Agregar taper · ${soles(taperDe().precio)}</button>`}
            <p class="linea total"><b>Total</b><b>${soles(total(completo))}</b></p>
            ${dudoso && h`<p class="alerta">No sabemos si el pedido llegó. Envíalo otra vez: no se duplicará.</p>`}
            <button class="principal ancho grande" data-a="enviar">${enviarA}</button>
            ${!dudoso && h`<button class="suave chico" data-a="vaciar">Vaciar pedido</button>`}`
          : h`<p class="vacio">Toca un producto de la carta para agregarlo.</p>`}
        </section>
      </aside>
    </div>
    ${items.length > 0 && !hojaAbierta && h`<button class="flotante principal" data-a="hoja"><span>Ver pedido (${cuenta(items)})</span><b>${soles(total(completo))}</b></button>`}`;
  },
  acciones: {
    categoria: ({ id }) => { categoria = Number(id); busqueda = ''; document.activeElement?.blur(); pintar(); document.querySelector('.categorias [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); scrollTo(0, 0); },
    producto: ({ id }) => { if (editable()) elegirProducto(estado.carta.productos.find((p) => p.id === Number(id))); },
    hoja: () => { hojaAbierta = !hojaAbierta; pintar(); },
    soltar: () => { if (editable()) { fija = null; pintar(); } },
    mas: ({ n }) => { const i = carrito.items[n]; if (editable() && i.cantidad < 50 && alcanza(i.producto_id, 1)) { i.cantidad += 1; pintar(); } },
    menos: ({ n }) => {
      if (!editable()) return;
      carrito.items[n].cantidad -= 1;
      if (!carrito.items[n].cantidad) carrito.items.splice(n, 1);
      if (!carrito.items.length) hojaAbierta = false;
      pintar();
    },
    llevar: ({ n }) => { if (editable()) { carrito.items[n].llevar = !carrito.items[n].llevar; pintar(); } },
    todoLlevar: () => { if (editable()) { const llevar = !todoParaLlevar(); comida().forEach((i) => { i.llevar = llevar; }); pintar(); } },
    taper: () => { if (editable() && alcanza(taperDe().id, 1)) { ponerTapers(tapersMarcados() + 1); pintar(); } },
    vaciar: () => dialogo({ titulo: '¿Vaciar el pedido?', boton: 'Vaciar', peligro: true, cuerpo: h`<p>Se quitarán los ${cuenta(carrito.items)} productos marcados. Lo que ya se envió a cocina no cambia.</p>`, alEnviar: () => { carrito = nuevoCarrito(); hojaAbierta = false; pintar(); } }),
    enviar: (_, el) => {
      const mesa = fija && comandaDe(fija);
      if (carrito.dudoso) return hacer(el, () => enviar(carrito.destino));
      if (mesa?.estado === 'abierta') return hacer(el, () => enviar({ comanda_id: mesa.id }));
      elegirDestino();
    },
  },
};

// Si el envío quedó en duda, cambiarlo ahora podría perder productos: primero hay que confirmarlo.
const editable = () => {
  if (carrito.dudoso) aviso('Primero toca "Enviar otra vez" para confirmar el pedido.', 'mal');
  return !carrito.dudoso;
};

async function enviar(d) {
  const actual = carrito;
  actual.destino = d;
  actual.enviando = true;
  recordar();
  const barra = d.comanda_id ? enBarra(comandaDe(d.comanda_id)) : !d.mesa;
  let c;
  try {
    c = await rpc('enviar_pedido', { p: { clave: actual.envio, ...d, items: conTapers(actual.items, barra).map(({ producto_id, cantidad, opciones, nota, llevar }) => ({ producto_id, cantidad, opciones, nota, llevar })) } });
  } catch (e) {
    actual.enviando = false;
    actual.dudoso = e.code !== 'P0001'; // si la base lo rechazó, no se guardó nada
    if (!actual.dudoso) refrescar().catch(() => {}); // quizá algo se agotó mientras tanto
    pintar();
    throw e;
  }
  carrito = nuevoCarrito();
  fija = null;
  hojaAbierta = false;
  recordar();
  aviso(`${destino(c)}: pedido enviado a cocina`);
  await refrescar();
}

function elegirDestino() {
  const abiertas = estado.tablero.comandas.filter((c) => c.estado === 'abierta').sort((a, b) => (a.mesa ?? '').localeCompare(b.mesa ?? '', 'es', { numeric: true }));
  const usadas = new Set(abiertas.map((c) => c.mesa?.toLowerCase()));
  let libre = 1;
  while (usadas.has(`mesa ${libre}`)) libre += 1;
  const opcion = (valor, titulo, detalle, marcada) => h`<label class="destino"><input type="radio" name="destino" value="${valor}" ${marcada && h`checked`}><span><b>${titulo}</b><small>${detalle}</small></span></label>`;
  const lista = (titulo, cs) => cs.length > 0 && h`<fieldset><legend>${titulo}</legend><div class="destinos">${cs.map((c) => opcion(c.id, c.mesa ?? (c.cliente || `N.º ${c.numero}`), `${mozosDe(c)} · ${soles(c.total)} · ${minutosDesde(c.creado)} min`))}</div></fieldset>`;
  dialogo({
    titulo: '¿Mesa o barra?', boton: 'Enviar a cocina', clase: 'elegir-destino',
    cuerpo: h`<div class="destinos">${opcion('nueva', 'Mesa nueva', 'Para comer aquí', !abiertas.length && !todoParaLlevar())}${opcion('llevar', 'Barra', 'Para llevar, sin mesa', todoParaLlevar())}</div>
      <label data-para="nueva">Número o nombre de la mesa <input name="mesa" maxlength="30" autocomplete="off" value="${libre}"></label>
      <label data-para="llevar">Nombre del cliente (opcional) <input name="cliente" maxlength="40" autocomplete="off"></label>
      ${hayTaper() && h`<fieldset data-tapers><legend>Tapers, a ${soles(taperDe().precio)} cada uno</legend>${pasos(tapersMarcados(), 'tapers')}</fieldset>`}
      ${lista('Mesas abiertas', abiertas.filter((c) => c.mesa))}${lista('En la barra, para llevar', abiertas.filter((c) => !c.mesa))}`,
    alMontar: (f) => {
      const actualizar = () => {
        const v = f.destino.value;
        f.querySelectorAll('[data-para]').forEach((x) => { x.hidden = x.dataset.para !== v; });
        const c = comandaDe(Number(v));
        const nombre = v === 'nueva' ? (/^\d+$/.test(f.mesa.value.trim()) ? `Mesa ${Number(f.mesa.value)}` : f.mesa.value.trim() || 'mesa nueva') : v === 'llevar' ? 'barra, para llevar' : c && destino(c);
        const b = f.querySelector('footer button');
        b.disabled = !v;
        const barra = v === 'llevar' || enBarra(c);
        if (f.tapers) f.querySelector('[data-tapers]').hidden = !barra;
        const extra = barra && f.tapers ? (Number(f.tapers.value) - tapersMarcados()) * taperDe().precio : 0;
        b.textContent = v ? `Enviar: ${nombre} · ${soles(total(conTapers(carrito.items, barra)) + extra)}` : 'Elige una mesa o la barra';
      };
      f.oninput = actualizar;
      if (f.tapers) montarPasos(f, f.tapers, 0, 50, actualizar);
      actualizar();
    },
    alEnviar: ({ destino: v, mesa, cliente, tapers }) => {
      if (v === 'nueva' && !mesa.trim()) throw errorDeCampo('Escribe el número o nombre de la mesa.');
      if (tapers !== undefined && (v === 'llevar' || enBarra(comandaDe(Number(v))))) ponerTapers(Number(tapers));
      return enviar(v === 'nueva' ? { mesa: mesa.trim() } : v === 'llevar' ? { cliente: cliente.trim() } : { comanda_id: Number(v) });
    },
  });
}

function elegirProducto(p) {
  const cat = estado.carta.categorias.find((c) => c.id === p.categoria_id);
  const grupos = [p.grupo_id, ...cat.grupos].filter(Boolean).map((id) => estado.carta.grupos.find((g) => g.id === id))
    .map((g) => ({ ...g, opciones: estado.carta.opciones.filter((o) => o.grupo_id === g.id) })).filter((g) => g.opciones.length);
  const leer = (f) => {
    const ids = [...f.querySelectorAll('input[data-op]:checked')].map((i) => Number(i.value));
    const ops = grupos.flatMap((g) => g.opciones.filter((o) => ids.includes(o.id))
      .map((o) => ({ ...o, habitual: g.tipo === 'una' && o.id === g.opciones[0].id })));
    return { ids, ops, precio: p.precio + ops.reduce((s, o) => s + o.precio, 0), cantidad: Number(f.cantidad.value) };
  };
  dialogo({
    titulo: p.nombre, boton: 'Agregar', clase: 'producto-dialogo',
    cuerpo: h`<div class="ficha">${foto(p, cat)}<p><b>${soles(p.precio)}${cat.jarras && ' la jarra'}</b><small>${cat.nombre}${p.descripcion && `: ${p.descripcion}`}</small>${p.quedan != null && h`<span class="quedan">${cuantoQueda(p.quedan, cat)}</span>`}</p></div>
      ${grupos.map((g) => h`<fieldset data-grupo="${g.id}"><legend>${g.nombre}${g.maximo && h` <small>elige hasta ${g.maximo}</small>`}</legend><div class="opciones">${g.opciones.map((o, i) => h`<label>
        <input data-op type="${g.tipo === 'una' ? 'radio' : 'checkbox'}" name="g${g.id}" value="${o.id}" ${g.tipo === 'una' && i === 0 && h`checked`}>
        <span>${o.nombre}${o.precio > 0 && ` +${soles(o.precio)}`}</span></label>`)}</div></fieldset>`)}
      <label>Nota para cocina <input name="nota" maxlength="140" autocomplete="off" placeholder="Ej.: sin hielo, bien espeso"></label>
      <div class="cantidad grande"><button type="button" data-d="-1" aria-label="Uno menos">−</button><input name="cantidad" value="1" readonly aria-label="Cantidad"><button type="button" data-d="1" aria-label="Uno más">+</button></div>`,
    alMontar: (f) => {
      const actualizar = () => {
        // Al llegar al máximo se apagan las demás: se quita una para cambiarla.
        for (const g of grupos.filter((x) => x.maximo)) {
          const casillas = [...f.querySelectorAll(`[data-grupo="${g.id}"] input`)];
          const lleno = casillas.filter((i) => i.checked).length >= g.maximo;
          casillas.forEach((i) => { i.disabled = lleno && !i.checked; });
          f.querySelector(`[data-grupo="${g.id}"] small`).textContent = lleno ? `ya elegiste ${g.maximo}, quita una para cambiar` : `elige hasta ${g.maximo}`;
        }
        const l = leer(f); f.querySelector('footer button').textContent = `Agregar · ${soles(l.precio * l.cantidad)}`;
      };
      f.oninput = actualizar;
      f.querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => { f.cantidad.value = Math.min(50, Math.max(1, Number(f.cantidad.value) + Number(b.dataset.d))); actualizar(); }; });
      actualizar();
    },
    alEnviar: ({ nota }, f) => {
      const l = leer(f);
      for (const g of grupos) if (l.ops.filter((o) => o.grupo_id === g.id).length < g.minimo) throw errorDeCampo(`Elige al menos ${g.minimo} en ${g.nombre}.`);
      if (!alcanza(p.id, l.cantidad)) throw SIN_AVISO;
      const igual = carrito.items.find((i) => i.producto_id === p.id && !i.llevar && i.nota === nota.trim() && i.opciones.join() === l.ids.join());
      if (igual && igual.cantidad + l.cantidad <= 50) igual.cantidad += l.cantidad;
      else carrito.items.push({ producto_id: p.id, nombre: p.nombre, categoria: cat.nombre, jarra: cat.jarras, opciones: l.ids, ops: l.ops, precio: l.precio, cantidad: l.cantidad, nota: nota.trim(), llevar: false });
      pintar();
    },
  });
}

// ---------- Mesas ----------
function situacion(c) {
  const items = vivos(c);
  if (c.pide_cuenta) return ['cuenta', 'Pide la cuenta'];
  if (items.some((i) => i.estado !== 'entregado')) return ['espera', 'En cocina'];
  return ['atendida', 'Atendida'];
}

function tarjeta(c) {
  const [clase, texto] = situacion(c);
  const items = vivos(c);
  const servidos = items.filter((i) => i.estado === 'entregado').length;
  const numero = /^Mesa (\d+)$/.exec(c.mesa ?? '')?.[1];
  return h`<button class="mesa ${clase}" data-a="ver" data-id="${c.id}">
    <span class="cabeza"><span class="numero" aria-hidden="true">${numero ?? (c.mesa ? c.mesa[0].toUpperCase() : h`<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 11V7a3 3 0 0 1 6 0v4" stroke-linecap="round"/></svg>`)}</span>
      <span><strong>${c.mesa ?? (c.cliente || 'Barra')}</strong><small>${mozosDe(c)}</small></span><em>${minutosDesde(c.creado)} min</em></span>
    <span class="avance" role="img" aria-label="${servidos} de ${items.length} entregados">${items.map((i) => h`<i class="${i.estado}"></i>`)}</span>
    <span class="pie"><span class="sello">${texto}</span><b>${soles(c.total)}</b></span>
  </button>`;
}

function rastro(i) {
  if (i.estado === 'anulado') return `Anulado por ${i.anulado_por}: ${i.motivo}`;
  return i.entregado_en && `Entregado ${hora(i.entregado_en)}, marcó ${i.entregado_por}`;
}
const puedeCambiar = (c, i) => c.mesa && !i.pagado && i.estado !== 'anulado' && i.nombre !== taperDe()?.nombre;

/** Un producto ya enviado pasa a "para llevar" o vuelve a la mesa. La base ajusta los tapers. */
function cambiarLlevar(i) {
  const llevar = !i.llevar;
  const taper = estado.carta.categorias.find((c) => c.nombre === i.categoria)?.taper && taperDe();
  const texto = (n) => `${llevar ? 'Pasar a llevar' : 'Comer aquí'}: ${n} de ${i.cantidad}`;
  dialogo({
    titulo: `${i.nombre}: ${llevar ? 'para llevar' : 'comer aquí'}`, boton: llevar ? 'Pasar a llevar' : 'Comer aquí',
    cuerpo: h`${i.cantidad > 1 && h`<p>¿Cuántos?</p><div class="cantidad grande"><button type="button" data-d="-1" aria-label="Uno menos">−</button><input name="cantidad" value="${i.cantidad}" readonly aria-label="Cantidad"><button type="button" data-d="1" aria-label="Uno más">+</button></div>`}
      <p>${!llevar ? (taper ? 'Se quita su taper de la cuenta.' : 'No cambia la cuenta. Si ya pusiste un taper, anúlalo aparte.') : taper?.precio ? `Se agrega un taper por cada uno, a ${soles(taper.precio)}.` : 'No cambia la cuenta. Si necesita taper, agrégalo con el botón "Agregar taper".'}</p>`,
    alMontar: (f) => f.querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => {
      f.cantidad.value = Math.min(i.cantidad, Math.max(1, Number(f.cantidad.value) + Number(b.dataset.d)));
      f.querySelector('footer button').textContent = texto(f.cantidad.value);
    }; }),
    alEnviar: async ({ cantidad }) => {
      const n = await rpc('cambiar_llevar', { p_id: i.id, p_llevar: llevar, p_cantidad: Number(cantidad ?? 1), p_de: i.cantidad });
      await refrescar();
      const tapers = n && ` ${n > 0 ? (n > 1 ? 'Se agregaron' : 'Se agregó') : n < -1 ? 'Se quitaron' : 'Se quitó'} ${Math.abs(n)} ${Math.abs(n) === 1 ? 'taper' : 'tapers'}.`;
      aviso(`${i.nombre}: ${llevar ? 'para llevar' : 'comer aquí'}.${tapers || ''}`);
    },
  });
}
/** Tapers para un pedido que ya se envió. */
function agregarTapers(c) {
  const t = taperDe();
  const clave = crypto.randomUUID(); // si el wifi falla y se toca otra vez, no se agrega doble
  dialogo({
    titulo: `Tapers para ${destino(c)}`, boton: `Agregar 1 · ${soles(t.precio)}`,
    cuerpo: h`<p>¿Cuántos? Cada uno cuesta ${soles(t.precio)}.</p>${pasos(1, 'tapers')}`,
    alMontar: (f) => montarPasos(f, f.tapers, 1, 50, () => { f.querySelector('footer button').textContent = `Agregar ${f.tapers.value} · ${soles(t.precio * f.tapers.value)}`; }),
    alEnviar: async ({ tapers }) => {
      await rpc('enviar_pedido', { p: { clave, comanda_id: c.id, items: [{ producto_id: t.id, cantidad: Number(tapers), opciones: [], nota: '', llevar: true }] } });
      await refrescar();
      aviso(tapers === '1' ? 'Se agregó 1 taper' : `Se agregaron ${tapers} tapers`);
    },
  });
}
const ESTADOS = { pendiente: 'En cola', preparando: 'Preparando' };

function detalle(c) {
  const tandas = unicos(c.items.map((i) => i.tanda)).map((t) => c.items.filter((i) => i.tanda === t)).reverse();
  return h`<div class="titulo"><button data-a="volver">‹ Mesas</button><h1>${destino(c)}</h1><span class="sello ${situacion(c)[0]}">${situacion(c)[1]}</span></div>
  <div class="pedido">
    <section class="historial"><h2>Historial de pedidos</h2>
      <ol>${tandas.map((items) => h`<li><p class="firma"><span class="inicial" aria-hidden="true">${items[0].usuario[0]}</span><span><b>${items[0].usuario}</b> tomó este pedido<small>${hora(items[0].enviado_en)} · hace ${minutosDesde(items[0].enviado_en)} min</small></span></p>
        <ul class="papel">${items.map((i) => h`<li class="${i.estado}"><div class="linea"><b>${i.cantidad} × ${i.nombre}</b><span>${soles(i.precio * i.cantidad)}</span></div>
          <small>${[i.categoria, i.jarra && 'Jarra', c.mesa && i.llevar && 'Para llevar', i.pagado && 'Ya pagado', textoOpciones(i.opciones), i.nota].filter(Boolean).join(' · ')}</small>
          <div class="linea"><span class="estado ${i.estado}">${rastro(i) || ESTADOS[i.estado]}</span>
            <span>${puedeCambiar(c, i) && h`<button class="chico suave" data-a="cambiarLlevar" data-id="${i.id}">${i.llevar ? 'Comer aquí' : 'Para llevar'}</button>`}${!i.pagado && i.estado !== 'anulado' && (i.estado === 'pendiente' || estado.yo.rol === 'admin') && h`<button class="chico suave" data-a="anular" data-id="${i.id}" data-nombre="${i.nombre}">Anular</button>`}</span></div></li>`)}</ul></li>`)}</ol>
    </section>
    <aside class="fijo"><section class="papel"><small>Comanda N.º ${c.numero} · abierta ${hora(c.creado)}</small>
      <p class="linea"><b>Total</b><span class="monto">${soles(c.total)}</span></p>
      ${c.partes.length > 0 && h`<p class="pagado">Ya pagaron aparte ${soles(total(c.partes.map((x) => ({ precio: x.total, cantidad: 1 }))))}</p>`}
      <button class="ancho grande principal" data-a="agregar" data-id="${c.id}">Agregar productos</button>
      ${hayTaper() && (enBarra(c) || vivos(c).some((i) => i.llevar)) && h`<button class="ancho grande" data-a="taper" data-id="${c.id}">Agregar taper</button>`}
        ${estado.yo.rol === 'mesero' ? h`<button class="ancho grande" data-a="cuenta" data-id="${c.id}" ${c.pide_cuenta && h`disabled`}>${c.pide_cuenta ? 'Cuenta pedida a caja' : 'Pedir la cuenta'}</button>`
          : h`<button class="ancho grande" data-a="cobrar" data-id="${c.id}">Cobrar todo</button><button class="ancho grande" data-a="partes" data-id="${c.id}">Cobrar por separado</button>`}
        ${estado.yo.rol === 'admin' && h`<button class="ancho anular-mesa" data-a="anularMesa" data-id="${c.id}">Anular ${c.mesa ? 'mesa' : 'pedido'}</button>`}</section></aside>
  </div>`;
}

export const mesas = {
  html() {
    // Solo las que faltan cobrar: lo pagado queda en Historial y Ventas, y si aún no sale, en Cocina.
    const comandas = juntas().filter((c) => c.estado === 'abierta');
    const vista = comandas.find((c) => c.id === mesaVista);
    if (vista) return detalle(vista);
    const grupo = (titulo, cs, vacio) => h`<section><h2>${titulo} <span class="conteo">${cs.length}</span></h2>${cs.length ? h`<div class="rejilla-mesas">${cs.map(tarjeta)}</div>` : h`<p class="vacio">${vacio}</p>`}</section>`;
    const orden = { cuenta: 0, espera: 1, atendida: 2 };
    const ordenadas = [...comandas].sort((a, b) => orden[situacion(a)[0]] - orden[situacion(b)[0]] || a.id - b.id);
    return h`<div class="titulo"><h1>Mesas</h1><span class="hechos">${['admin', 'caja'].includes(estado.yo.rol) && h`<button data-ir="historial">Ver historial</button>`}<button class="principal" data-a="nuevo">Nuevo pedido</button></span></div>
      ${grupo('Comiendo aquí', ordenadas.filter((c) => c.mesa), 'No hay mesas abiertas. Se crean al enviar un pedido desde la carta.')}
      ${grupo('Barra, para llevar', ordenadas.filter((c) => !c.mesa), 'No hay pedidos para llevar.')}`;
  },
  alEntrar: () => { mesaVista = null; },
  acciones: {
    ver: ({ id }) => { mesaVista = Number(id); pintar(); scrollTo(0, 0); },
    volver: () => { mesaVista = null; pintar(); scrollTo(0, 0); },
    nuevo: () => { if (!carrito.dudoso) fija = null; irA('pedir'); },
    agregar: ({ id }) => { if (editable()) { fija = Number(id); irA('pedir'); } },
    cuenta: ({ id }, el) => hacer(el, async () => { await rpc('pedir_cuenta', { p_id: Number(id) }); await refrescar(); }),
    cobrar: ({ id }) => abrirCobro(Number(id)),
    partes: ({ id }) => abrirPartes(Number(id)),
    taper: ({ id }) => agregarTapers(comandaDe(Number(id))),
    cambiarLlevar: ({ id }) => cambiarLlevar(comandaDe(mesaVista).items.find((i) => i.id === Number(id))),
    anularMesa: ({ id }, el) => hacer(el, () => anularMesa(id)),
    anular: ({ id, nombre }) => pedirMotivo(`Anular ${nombre}`, async (p_motivo) => { await rpc('anular_item', { p_id: Number(id), p_motivo }); await refrescar(); }),
  },
};
