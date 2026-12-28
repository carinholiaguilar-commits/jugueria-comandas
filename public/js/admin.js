// Pantallas del administrador. Todas funcionan igual: ver la lista, Nuevo, Editar y Eliminar.
// Eliminar nunca borra la historia: lo eliminado sale del sistema y se puede restaurar.
import { h, rpc, equipo, soles, aCampo, ROLES, buscador, dialogo, leerMonto, hacer, aviso, foto as dibujarFoto, errorDeCampo, FACTURACION_LISTA } from './base.js';
import { estado, refrescar, pintar } from './estado.js';
import { rutaFoto } from './plantilla.js';
import { icono } from './iconos.js';
import { porSeccion } from './salon.js';
import { prepararFoto, subirFoto } from './fotos.js';

let datos = null;
const cargarAdmin = async () => { datos = await rpc('ver_admin'); };
const buscarId = (lista, id) => lista.find((x) => String(x.id) === id);
const guardado = async (texto) => { await refrescar(); aviso(texto); };

// ---------- Piezas iguales en todas las listas ----------
const acciones = (tipo, x, otras) => h`<span class="botones">${otras}
  <button class="chico" data-a="editar" data-tipo="${tipo}" data-id="${x.id}">${icono('editar')}Editar</button>
  <button class="chico borrar" data-a="eliminar" data-tipo="${tipo}" data-id="${x.id}">${icono('eliminar')}Eliminar</button></span>`;
const eliminados = (tipo, lista) => lista.length > 0 && h`<details class="papel"><summary>Eliminados (${lista.length})</summary><ul>${lista.map((x) => h`<li class="fila-admin"><span><b>${x.nombre}</b></span>
  <span class="botones"><button class="chico" data-a="restaurar" data-tipo="${tipo}" data-id="${x.id}">${icono('restaurar')}Restaurar</button></span></li>`)}</ul></details>`;
const interruptor = (nombre, marcada, texto) => h`<label class="casilla"><input type="checkbox" name="${nombre}" ${marcada && h`checked`}> ${texto}</label>`;

// Cada cosa que se puede crear, editar y eliminar, con la función que la guarda.
const COSAS = {
  producto: { lista: () => datos.productos, guardar: (x, activo) => rpc('guardar_producto', { p: { ...x, activo } }), nota: 'Dejará de salir en la carta. Las ventas anteriores no cambian.', editar: formProducto },
  seccion: { lista: () => datos.categorias, guardar: (x, activo) => rpc('guardar_categoria', { p: { ...x, activo } }), nota: 'También dejarán de salir todos sus productos.', editar: formSeccion },
  opcion: { lista: () => datos.opciones, guardar: (x, activo) => rpc('guardar_opcion', { p: { ...x, activo } }), nota: 'El mozo ya no podrá elegirla.', editar: formOpcion },
  persona: { lista: () => datos.usuarios, guardar: (x, activo) => rpc('guardar_perfil', { p: { ...x, activo } }), nota: 'Ya no podrá entrar al sistema. Sus pedidos anteriores se conservan.', editar: formPersona },
};
const COMUNES = {
  editar: ({ tipo, id }) => COSAS[tipo].editar(buscarId(COSAS[tipo].lista(), id)),
  eliminar: ({ tipo, id }) => {
    const x = buscarId(COSAS[tipo].lista(), id);
    dialogo({
      titulo: `¿Eliminar ${x.nombre}?`, boton: 'Sí, eliminar', peligro: true,
      cuerpo: h`<p>${COSAS[tipo].nota}</p><p>Si te equivocas, lo encuentras en “Eliminados” para restaurarlo.</p>`,
      alEnviar: async () => { await COSAS[tipo].guardar(x, false); await guardado(`${x.nombre}: eliminado`); },
    });
  },
  restaurar: ({ tipo, id }, el) => hacer(el, async () => { const x = buscarId(COSAS[tipo].lista(), id); await COSAS[tipo].guardar(x, true); await guardado(`${x.nombre}: restaurado`); }),
};

// ---------- Inicio ----------
const PUERTAS = [
  ['El día a día', 'diario', [
    ['pedir', 'Tomar un pedido', 'Elegir de la carta y enviar a cocina'], ['cobrar', 'Cobrar', 'Todo junto o por separado'],
    ['mesas', 'Mesas', 'Ver qué pidió cada mesa'], ['cocina', 'Cocina', 'Marcar lo que va saliendo'],
    ['agotados', '¿Qué hay hoy?', 'Marcar lo agotado o lo que queda poco'], ['caja', 'Caja', 'Abrir, cerrar y anotar gastos']]],
  ['Tu negocio', 'negocio', [
    ['resumen', 'Ventas', 'Cuánto se vendió y qué se pidió más'], ['historial', 'Historial', 'Mesas y pedidos para llevar que ya se fueron'], ['productos', 'Productos y precios', 'Crear, editar o eliminar de la carta'],
    ['comprobantes', 'Comprobantes', 'Boletas, facturas y notas de crédito'], ['personas', 'Personal de trabajo', 'Tu equipo: quién entra y qué hace'],
    ['qr', 'Carta QR', 'El cartel para las mesas'], ['facturacion', 'Facturación', 'Tu RUC, tus series y el proveedor'],
    ['ajustes', 'Ajustes', 'Nombre del negocio y tiempos de cocina']]],
];
export const inicio = {
  html: () => h`<div><h1>Hola, ${estado.yo.nombre}</h1><p>¿Qué quieres hacer?</p></div>
    ${PUERTAS.map(([grupo, clase, puertas]) => h`<section><h2>${grupo}</h2><div class="puertas ${clase}">${puertas.map(([v, titulo, texto]) => h`<button data-ir="${v}">${icono(v)}<span><b>${titulo}</b><small>${!FACTURACION_LISTA && ['comprobantes', 'facturacion'].includes(v) ? 'Próximamente' : texto}</small></span></button>`)}</div></section>`)}`,
  acciones: {},
};

// ---------- Productos, precios, secciones y opciones ----------
const FOTOS = Array.from({ length: 83 }, (_, i) => `p${String(i + 1).padStart(2, '0')}`); // public/img/carta
const leerPrecio = (v, nombre) => (v?.trim() ? leerMonto(v, nombre) : 0);
const campoPrecio = (nombre, valor, texto) => h`<label>${texto} <input name="${nombre}" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${valor ? aCampo(valor) : ''}"></label>`;
const seccionesActivas = () => datos.categorias.filter((c) => c.activo);

function formProducto(p) {
  let foto = p?.foto ?? '';
  let nueva = null; // la que se acaba de tomar; se sube recién al guardar
  dialogo({
    titulo: p ? `Editar ${p.nombre}` : 'Nuevo producto', clase: 'alto',
    cuerpo: h`<label>Nombre <input name="nombre" maxlength="60" autocomplete="off" placeholder="Ej.: Jugo de lúcuma" value="${p?.nombre ?? ''}"></label>
      <label>Sección <span class="con-boton"><select name="categoria_id">${datos.categorias.filter((c) => c.activo || c.id === p?.categoria_id).map((c) => h`<option value="${c.id}" ${c.id === p?.categoria_id && h`selected`}>${c.nombre}</option>`)}</select><button type="button" data-seccion-nueva>${icono('nuevo')}Nueva</button></span></label>
      ${campoPrecio('precio', p?.precio, h`<span data-precio></span>`)}<small>Vacío significa que todavía no se vende.</small>
      <label>Qué lleva (ayuda a encontrarlo al buscar) <input name="descripcion" maxlength="120" autocomplete="off" placeholder="Ej.: lúcuma, leche y hielo" value="${p?.descripcion ?? ''}"></label>
      <fieldset class="elegir-foto"><legend>Foto</legend>
        <div class="foto-actual"><img alt="Foto del producto" width="132" height="132"><span>Todavía sin foto</span>
          <div><label class="boton principal"><input class="oculto" type="file" accept="image/*" capture="environment">${icono('camara')}Tomar foto</label>
            <label class="boton"><input class="oculto" type="file" accept="image/*">${icono('subir')}Subir foto</label></div></div>
        <details><summary>Elegir una foto ya cargada</summary><div class="galeria">${['', ...FOTOS].map((x) => h`<label><input type="radio" name="foto" value="${x}" ${x === foto && h`checked`}>${x ? h`<img src="${rutaFoto(x)}" alt="Foto ${x.slice(1)}" width="72" height="72" loading="lazy">` : h`<span>Sin foto</span>`}</label>`)}</div></details></fieldset>`,
    alMontar: (f) => {
      const ver = (src) => { const img = f.querySelector('.foto-actual img'); img.hidden = !src; if (src) img.src = src; f.querySelector('.foto-actual > span').hidden = !!src; };
      ver(foto && rutaFoto(foto));
      f.querySelectorAll('[type=file]').forEach((campo) => {
        campo.onchange = () => campo.files[0] && hacer(null, async () => {
          nueva = await prepararFoto(campo.files[0]);
          campo.value = ''; // para poder elegir otra vez el mismo archivo
          f.querySelectorAll('[name=foto]:checked').forEach((r) => { r.checked = false; });
          ver(nueva.toDataURL('image/jpeg', 0.85));
        });
      });
      f.querySelector('.galeria').onchange = (e) => { nueva = null; foto = e.target.value; ver(foto && rutaFoto(foto)); };
      f.querySelector('[data-seccion-nueva]').onclick = () => formSeccion(null, (c) => { f.categoria_id.add(new Option(c.nombre, c.id, true, true)); actualizar(); });
      const actualizar = () => {
        const { jarras } = datos.categorias.find((c) => c.id === Number(f.categoria_id.value));
        f.querySelector('[data-precio]').textContent = jarras ? 'Precio de la jarra' : 'Precio en soles';
      };
      f.categoria_id.onchange = actualizar;
      actualizar();
    },
    alEnviar: async (d) => {
      if (!d.nombre.trim()) throw errorDeCampo('Escribe el nombre del producto.');
      const precio = leerPrecio(d.precio, 'el precio');
      if (nueva) { foto = await subirFoto(nueva); nueva = null; }
      await rpc('guardar_producto', { p: { id: p?.id, nombre: d.nombre, descripcion: d.descripcion, categoria_id: Number(d.categoria_id), foto, colores: p?.colores ?? '#f2a33a', activo: p?.activo ?? true, precio } });
      await guardado(`${d.nombre.trim()}: guardado`);
    },
  });
}

const COLORES = ['#cfe3c8', '#cbdfee', '#f9dbc3', '#dde7bd', '#f3cfcb', '#ddd2ed', '#f6e6ac', '#e5d5c5'];
const ICONOS = ['🍹', '🥤', '☕', '🍳', '🥪', '🍔', '🧋', '🍲', '🍰', '🍦', '🍓', '🍍', '🥗', '🍟', '🍕', '⭐'];
function formSeccion(c, alCrear) {
  const deSeccion = datos.grupos.filter((g) => !datos.productos.some((p) => p.grupo_id === g.id)); // las frutas son solo de Maxifrutas
  const elegir = (nombre, valores, actual, dibujar) => h`<div class="paleta">${[...new Set([actual, ...valores])].filter(Boolean).map((v) => h`<label><input type="radio" name="${nombre}" value="${v}" ${v === actual && h`checked`}>${dibujar(v)}</label>`)}</div>`;
  dialogo({
    titulo: c ? `Editar ${c.nombre}` : 'Nueva sección',
    cuerpo: h`<label>Nombre <input name="nombre" maxlength="30" autocomplete="off" placeholder="Ej.: Postres" value="${c?.nombre ?? ''}"></label>
      <fieldset><legend>Dibujo</legend>${elegir('icono', ICONOS, c?.icono || ICONOS[0], (v) => h`<span>${v}</span>`)}</fieldset>
      <fieldset><legend>Color</legend>${elegir('color', COLORES, c?.color ?? COLORES[0], (v) => h`<span style="background:${v}"></span>`)}</fieldset>
      ${interruptor('jarras', c?.jarras, 'Se vende por jarra')}
      ${interruptor('interna', c?.interna, 'Solo para el personal: no sale en la carta de los clientes')}
      <fieldset><legend>Qué puede elegir el cliente</legend>${deSeccion.map((g) => interruptor(`g${g.id}`, c?.grupos.includes(g.id), g.nombre))}</fieldset>`,
    alEnviar: async (d) => {
      if (!d.nombre.trim()) throw errorDeCampo('Escribe el nombre de la sección.');
      await rpc('guardar_categoria', { p: { id: c?.id, nombre: d.nombre, icono: d.icono, color: d.color, jarras: !!d.jarras, interna: !!d.interna, activo: c?.activo ?? true, grupos: deSeccion.filter((g) => d[`g${g.id}`]).map((g) => g.id) } });
      await guardado(`${d.nombre.trim()}: guardado`);
      alCrear?.(datos.categorias.find((x) => x.nombre === d.nombre.trim()));
    },
  });
}

function formOpcion(o, grupo_id) {
  dialogo({
    titulo: o ? `Editar ${o.nombre}` : `Nueva opción de ${datos.grupos.find((g) => g.id === grupo_id).nombre}`,
    cuerpo: h`<label>Nombre <input name="nombre" maxlength="40" autocomplete="off" placeholder="Ej.: Con algarrobina" value="${o?.nombre ?? ''}"></label>${campoPrecio('precio', o?.precio, 'Cuánto más cuesta (vacío si no cuesta más)')}`,
    alEnviar: async (d) => {
      if (!d.nombre.trim()) throw errorDeCampo('Escribe el nombre de la opción.');
      await rpc('guardar_opcion', { p: { id: o?.id, grupo_id: o?.grupo_id ?? grupo_id, nombre: d.nombre, precio: leerPrecio(d.precio, 'el costo'), activo: o?.activo ?? true } });
      await guardado(`${d.nombre.trim()}: guardado`);
    },
  });
}

let parte = 'productos';
let busqueda = '';
const PARTES = { productos: 'Productos', precios: 'Precios', secciones: 'Secciones', opciones: 'Opciones' };

const filaProducto = (p, c) => h`<li class="fila-admin">${dibujarFoto(p, c)}<span><b>${p.nombre}</b><small>${p.precio ? `${c.jarras ? 'Jarra ' : ''}${soles(p.precio)}` : 'Sin precio: todavía no se vende'}</small></span>${acciones('producto', p)}</li>`;
const CUERPOS = {
  productos: () => {
    const lista = (c, ps) => h`<section class="grupo"><h2>${c.nombre} <span class="conteo">${ps.length}</span></h2><ul class="papel">${ps.map((p) => filaProducto(p, c))}</ul></section>`;
    return h`${porSeccion({ categorias: seccionesActivas(), productos: datos.productos.filter((p) => p.activo) }, 0, busqueda, lista)}
      ${!busqueda.trim() && eliminados('producto', datos.productos.filter((p) => !p.activo))}`;
  },
  precios: () => h`<p>Cambia los precios que quieras y toca Guardar en esa sección. Vacío significa que no se vende.</p>
    ${seccionesActivas().map((c) => h`<form class="papel hoja-precios" data-seccion="${c.id}"><div class="renglon-precio cabeza-precio"><h2>${c.nombre}</h2><span>${c.jarras ? 'Jarra' : 'Precio'}</span></div>
      ${datos.productos.filter((p) => p.activo && p.categoria_id === c.id).map((p) => h`<div class="renglon-precio" data-id="${p.id}"><b>${p.nombre}</b><input inputmode="decimal" autocomplete="off" placeholder="—" aria-label="${p.nombre}, precio" value="${p.precio ? aCampo(p.precio) : ''}"></div>`)}
      <button type="button" class="principal" data-a="precios" data-id="${c.id}">Guardar precios de ${c.nombre}</button></form>`)}`,
  secciones: () => h`<ul class="papel">${seccionesActivas().map((c) => h`<li class="fila-admin"><span class="redondo" style="background:${c.color}">${c.icono}</span><span><b>${c.nombre}</b><small>${datos.productos.filter((p) => p.activo && p.categoria_id === c.id).length} productos${c.jarras && ' · por jarra'}${c.interna && ' · solo personal'}</small></span>${acciones('seccion', c)}</li>`)}</ul>
    ${eliminados('seccion', datos.categorias.filter((c) => !c.activo))}`,
  opciones: () => h`${datos.grupos.map((g) => h`<section class="papel"><div class="linea"><h2>${g.nombre}</h2><button class="chico" data-a="nuevaOpcion" data-id="${g.id}">${icono('nuevo')}Nueva</button></div><small>${g.maximo ? `Solo para ${datos.productos.filter((p) => p.grupo_id === g.id).map((p) => p.nombre).join(', ')}: elige de ${g.minimo} a ${g.maximo}.` : g.tipo === 'una' ? 'El cliente elige una. La primera viene marcada.' : 'El cliente puede elegir varias.'}</small>
      <ul>${datos.opciones.filter((o) => o.activo && o.grupo_id === g.id).map((o) => h`<li class="fila-admin"><span><b>${o.nombre}</b>${o.precio > 0 && h`<small>Cuesta ${soles(o.precio)} más</small>`}</span>${acciones('opcion', o)}</li>`)}</ul></section>`)}
    ${eliminados('opcion', datos.opciones.filter((o) => !o.activo))}`,
};

export const productos = {
  cargar: cargarAdmin,
  alEntrar: () => { parte = 'productos'; busqueda = ''; },
  buscar: (t) => { busqueda = t; },
  resultados: () => CUERPOS[parte](),
  html: () => h`<div class="titulo"><h1>Productos y precios</h1>${parte === 'productos' && h`<button class="principal" data-a="nuevo">${icono('nuevo')}Nuevo producto</button>`}${parte === 'secciones' && h`<button class="principal" data-a="nuevaSeccion">${icono('nuevo')}Nueva sección</button>`}</div>
    <nav class="partes-nav" aria-label="Partes de la carta">${Object.entries(PARTES).map(([k, n]) => h`<button data-a="parte" data-id="${k}" aria-pressed="${String(k === parte)}">${n}</button>`)}</nav>
    ${parte === 'productos' && buscador(busqueda, 'Buscar un producto')}
    <div id="resultados">${CUERPOS[parte]()}</div>`,
  acciones: {
    ...COMUNES,
    parte: ({ id }) => { parte = id; busqueda = ''; pintar(); },
    nuevo: () => formProducto(),
    nuevaSeccion: () => formSeccion(),
    nuevaOpcion: ({ id }) => formOpcion(null, Number(id)),
    precios: ({ id }, el) => hacer(el, async () => {
      const cambios = [...document.querySelectorAll(`[data-seccion="${id}"] [data-id].renglon-precio`)].map((fila) => {
        const p = buscarId(datos.productos, fila.dataset.id);
        return { id: p.id, precio: leerPrecio(fila.querySelector('input').value, `el precio de ${p.nombre}`) };
      });
      await rpc('guardar_precios', { p: cambios });
      await guardado('Precios guardados');
    }),
  },
};

// ---------- Personal de trabajo ----------
const TAREAS = { mesero: 'Toma pedidos, los entrega y ayuda a marcar en cocina', cocina: 'Prepara y marca lo que sale', caja: 'Cobra y cuida la caja', admin: 'Puede hacer todo' };
const elegirRol = (rol) => h`<fieldset><legend>¿Qué hace?</legend><div class="destinos">${Object.entries(ROLES).map(([r, n]) => h`<label class="destino"><input type="radio" name="rol" value="${r}" ${r === rol && h`checked`}><span><b>${n}</b><small>${TAREAS[r]}</small></span></label>`)}</div></fieldset>`;

function formPersona(u) {
  dialogo({
    titulo: `Editar ${u.nombre}`,
    cuerpo: h`<label>Nombre <input name="nombre" maxlength="40" autocomplete="off" value="${u.nombre}"></label>${elegirRol(u.rol)}`,
    alEnviar: async (d) => { await rpc('guardar_perfil', { p: { id: u.id, nombre: d.nombre, rol: d.rol, activo: u.activo } }); await guardado(`${d.nombre.trim()}: guardado`); },
  });
}
export const personas = {
  cargar: cargarAdmin,
  html: () => h`<div class="titulo"><h1>Personal de trabajo</h1><button class="principal" data-a="nueva">${icono('nuevo')}Agregar al equipo</button></div>
    <ul class="papel">${datos.usuarios.filter((u) => u.activo).map((u) => h`<li class="fila-admin"><span class="redondo">${u.nombre[0]}</span><span><b>${u.nombre}${u.id === estado.yo.id && ' (tú)'}</b><small>${ROLES[u.rol]} · entra como <b>${u.usuario}</b></small></span>
      ${u.id === estado.yo.id ? h`<span class="botones"><button class="chico" data-a="clave" data-id="${u.id}">${icono('clave')}Contraseña</button></span>` : acciones('persona', u, h`<button class="chico" data-a="clave" data-id="${u.id}">${icono('clave')}Contraseña</button>`)}</li>`)}</ul>
    ${eliminados('persona', datos.usuarios.filter((u) => !u.activo))}`,
  acciones: {
    ...COMUNES,
    nueva: () => dialogo({
      titulo: 'Agregar al equipo', boton: 'Crear',
      cuerpo: h`<label>Nombre <input name="nombre" maxlength="40" autocomplete="off" placeholder="Ej.: Rosa"></label>
        <label>Usuario para entrar, sin espacios <input name="usuario" maxlength="20" autocomplete="off" autocapitalize="none" placeholder="Ej.: rosa"></label>
        <label>Contraseña, mínimo 8 letras o números <input name="clave" type="password" autocomplete="new-password"></label>${elegirRol('mesero')}`,
      alEnviar: async (d) => { await equipo({ accion: 'crear', ...d }); await guardado(`${d.nombre.trim()}: ya puede entrar`); },
    }),
    clave: ({ id }) => dialogo({
      titulo: `Nueva contraseña de ${buscarId(datos.usuarios, id).nombre}`,
      cuerpo: h`<label>Contraseña, mínimo 8 letras o números <input name="clave" type="password" autocomplete="new-password" autofocus></label>`,
      alEnviar: async ({ clave }) => { await equipo({ accion: 'clave', id, clave }); aviso('Contraseña cambiada'); },
    }),
  },
};

// ---------- Ajustes ----------
const NUMEROS = [['min_aviso', 'Minutos para que un pedido se ponga naranja en cocina', 120], ['min_demora', 'Minutos para que se ponga rojo', 180]];
export const ajustes = {
  cargar: cargarAdmin,
  html: () => h`<section class="papel angosto"><h1>Ajustes</h1>
    <label>Nombre del negocio <input id="negocio" maxlength="40" value="${datos.config.negocio}"></label>
    ${NUMEROS.map(([k, texto, max]) => h`<label>${texto} <input id="${k}" type="number" inputmode="numeric" min="1" max="${max}" value="${datos.config[k]}"></label>`)}
    <label>Caja chica: el sencillo con el que se abre cada día (S/) <input id="caja_chica" inputmode="decimal" autocomplete="off" value="${aCampo(datos.config.caja_chica)}"></label>
    <button class="principal ancho" data-a="guardar">Guardar ajustes</button></section>`,
  acciones: {
    guardar: (_, el) => hacer(el, async () => {
      const v = (id) => document.getElementById(id).value;
      await rpc('guardar_config', { p: { negocio: v('negocio'), caja_chica: leerMonto(v('caja_chica') || '0', 'la caja chica'), ...Object.fromEntries(NUMEROS.map(([k]) => [k, Math.trunc(Number(v(k)))])) } });
      await guardado('Ajustes guardados');
    }),
  },
};
