// Las mismas reglas de supabase/migrations/*_funciones.sql, en memoria, para la demo de un solo archivo HTML.
// test/simulado.test.js le pasa las mismas pruebas que al SQL: si cambias una regla, cámbiala en los dos lados.

const falla = (mensaje) => { throw Object.assign(new Error(mensaje), { code: 'P0001' }); };
const exigir = (ok, mensaje) => { if (!ok) falla(mensaje); };
const MS_DIA = 86_400_000;
const reinicio = (ms) => Math.floor((ms - 8 * 3600_000) / MS_DIA) * MS_DIA + 8 * 3600_000; // últimas 3 a. m. de Lima (8:00 UTC)
const dia = (iso) => new Date(new Date(iso) - 5 * 3600_000).toISOString().slice(0, 10);
const suma = (l, f) => l.reduce((s, x) => s + f(x), 0);
const entre = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;

export function crearSimulado(semilla) {
  let e = { comandas: [], items: [], pagos: [], cajas: [], movimientos: [], envios: {}, comprobantes: [], correlativos: {}, avisosSunat: [], ids: 0, cartaV: 1, ...structuredClone(semilla) };
  let reloj = () => Date.now();
  const oyentes = new Set();
  const ahora = () => new Date(reloj()).toISOString();
  const quedan = (p) => (p.quedan_dia === reinicio(reloj()) ? p.quedan : null);
  const hay = (p) => (p.hasta == null || (p.hasta !== 'siempre' && p.hasta <= reloj())) && (quedan(p) ?? 1) > 0;
  const devolver = (items) => { for (const i of items) { const p = e.productos.find((x) => x.id === i.producto_id); if (i.estado === 'pendiente' && quedan(p) !== null) { p.quedan += i.cantidad; e.cartaV += 1; } } };
  const producto = (q) => { const { hasta, quedan_dia, ...p } = q; return { ...p, disponible: hay(q), quedan: quedan(q), agotado: hay(q) ? null : hasta === 'siempre' ? 'indefinido' : 'hoy', ayer: hasta === reinicio(reloj()) || (q.quedan === 0 && quedan_dia === reinicio(reloj()) - MS_DIA) }; };
  const secciones = () => e.categorias.filter((c) => c.activo);
  const enCarta = () => e.productos.filter((p) => p.activo && secciones().some((c) => c.id === p.categoria_id));
  const nuevoId = () => { e.ids += 1; return e.ids; };
  const usuario = (id) => e.usuarios.find((u) => u.id === id);
  const motivo = (m) => { const t = String(m ?? '').trim(); exigir(t, 'Escribe el motivo.'); exigir(t.length <= 100, 'El motivo admite hasta 100 caracteres.'); return t; };
  const itemsDe = (id) => e.items.filter((i) => i.comanda_id === id);
  const vigentes = (id) => itemsDe(id).filter((i) => i.estado !== 'anulado');
  const totalDe = (c) => c.total ?? suma(vigentes(c.id), (i) => i.precio * i.cantidad);
  const cajaAbierta = () => e.cajas.find((k) => !k.cerrada_en);

  const porJarra = (id) => e.categorias.find((c) => c.id === e.productos.find((p) => p.id === id).categoria_id).jarras;

  function comanda(c) {
    return { id: c.id, numero: c.numero, mesa: c.mesa, cliente: c.cliente, estado: c.estado,
      pide_cuenta: c.pide_cuenta, usuario: usuario(c.usuario_id).nombre, creado: c.creado, cajero: usuario(c.cobrado_por)?.nombre ?? null, cobrado_en: c.cobrado_en ?? null,
      recibido: c.recibido ?? null, motivo: c.motivo ?? null, parte_de: c.parte_de ?? null, total: totalDe(c),
      partes: e.comandas.filter((s) => s.parte_de === c.id && s.estado === 'pagada').map((s) => ({ id: s.id, numero: s.numero, total: s.total, cobrado_en: s.cobrado_en, items: itemsDe(s.id).map(({ nombre, producto_id, cantidad }) => ({ nombre, jarra: porJarra(producto_id), cantidad })) })),
      items: itemsDe(c.id).map(({ comanda_id, producto_id, usuario_id, anulado_en, ...i }) => { const p = e.productos.find((x) => x.id === producto_id); const cat = e.categorias.find((x) => x.id === p.categoria_id); const quien = (id) => usuario(id)?.nombre ?? null;
        return { ...i, foto: p.foto, usuario: quien(usuario_id), listo_por: quien(i.listo_por), entregado_por: quien(i.entregado_por), anulado_por: quien(i.anulado_por), categoria: cat.nombre, color: cat.color, jarra: cat.jarras }; }),
      pagos: e.pagos.filter((p) => p.comanda_id === c.id).map(({ metodo, monto }) => ({ metodo, monto })) };
  }
  function caja() {
    const k = cajaAbierta();
    if (!k) return null;
    const ventas = e.comandas.filter((c) => c.caja_id === k.id);
    const por_metodo = {};
    for (const p of e.pagos) if (ventas.some((c) => c.id === p.comanda_id && c.estado === 'pagada')) por_metodo[p.metodo] = (por_metodo[p.metodo] ?? 0) + p.monto;
    const movimientos = e.movimientos.filter((m) => m.caja_id === k.id).map(({ caja_id, usuario_id, ...m }) => ({ ...m, usuario: usuario(usuario_id).nombre })).reverse();
    const de = (t) => suma(movimientos.filter((m) => m.tipo === t), (m) => m.monto);
    return { id: k.id, usuario: usuario(k.abierta_por).nombre, abierta_en: k.abierta_en, inicial: k.inicial, ingresos: de('ingreso'), gastos: de('gasto'), por_metodo,
      esperado: k.inicial + (por_metodo.efectivo ?? 0) + de('ingreso') - de('gasto'), movimientos,
      ventas: ventas.map((c) => ({ id: c.id, numero: c.numero, mesa: comanda(c).mesa, cliente: c.cliente, estado: c.estado, total: c.total, cobrado_en: c.cobrado_en, parte: c.parte_de != null,
        metodos: e.pagos.filter((p) => p.comanda_id === c.id).map((p) => p.metodo).join(' + ') })).sort((a, b) => b.cobrado_en.localeCompare(a.cobrado_en)) };
  }
  function guardar(lista, p, campos) {
    const datos = Object.fromEntries(campos.map((k) => [k, typeof p[k] === 'string' ? p[k].trim() : p[k]]));
    if (p.id == null) lista.push({ id: nuevoId(), ...datos });
    else Object.assign(lista.find((x) => x.id === p.id), datos);
  }
  const nombreOk = (p, n) => exigir(entre(String(p.nombre ?? '').trim().length, 1, n), `Escribe un nombre de hasta ${n} caracteres.`);

  // ---------- Facturación ----------
  const vigente = (x) => x.estado !== 'anulado' && x.sunat !== 'rechazado';
  const tasaIgv = (regimen, d) => (regimen === 'exonerado' ? 0 : regimen === 'mype' ? { 2026: 1050, 2027: 1500 }[d.slice(0, 4)] ?? 1800 : 1800);
  const rucValido = (v) => /^(10|15|16|17|20)\d{9}$/.test(v) && (11 - (suma([5, 4, 3, 2, 7, 6, 5, 4, 3, 2].map((p, i) => p * v[i]), (x) => x) % 11)) % 10 === Number(v[10]);
  const ultimo = (tipo, serie) => e.correlativos[`${tipo} ${serie}`] ?? 0;
  const deVenta = (id) => e.comprobantes.find((x) => x.comanda_id === id && x.tipo !== 'nota_credito' && vigente(x));
  function comprobante(c) {
    if (!c) return null;
    const { respuesta, usuario_id, ...x } = c;
    const v = e.comandas.find((y) => y.id === c.comanda_id);
    const r = e.comprobantes.find((y) => y.id === c.ref_id);
    const n = e.comprobantes.find((y) => y.ref_id === c.id && y.sunat !== 'rechazado');
    return { ...x, usuario: usuario(usuario_id).nombre, comanda: v.numero, mesa: v.mesa, ref: r ? { tipo: r.tipo, serie: r.serie, numero: r.numero, emitido_en: r.emitido_en } : null, nota: n ? `${n.serie}-${n.numero ?? 'sin enviar'}` : null };
  }
  function nuevoComprobante(yo, datos) {
    const c = { id: nuevoId(), numero: null, ref_id: null, motivo: null, sustento: null, estado: 'pendiente', sunat: null, mensaje: '', proveedor: null, letras: null, hash: null, qr: null, pdf_url: null, xml_url: null, respuesta: null,
      usuario_id: yo.id, creado: ahora(), dia: dia(ahora()), enviado_en: null, emitido_en: null, ...datos };
    e.comprobantes.push(c);
    return c;
  }
  const RANGO = ['enviado', 'observado', 'rechazado', 'aceptado', 'anulado'];
  const atascado = (c) => c?.estado === 'enviando' && new Date(c.enviado_en) < reloj() - 120_000;
  const porId = (id) => e.comprobantes.find((x) => x.id === id);

  const TODOS = ['mesero', 'cocina', 'caja', 'admin'];
  const SALON = ['mesero', 'caja', 'admin'];
  const CAJA = ['caja', 'admin'];
  const ADMIN = ['admin'];

  const F = {
    carta: [TODOS, () => ({ categorias: secciones().map(({ activo, ...c }) => c), productos: enCarta().map(producto), grupos: e.grupos, opciones: e.opciones.filter((o) => o.activo) })],
    tablero: [TODOS, () => ({ ahora: ahora(), carta_v: JSON.stringify([e.cartaV, e.productos.map(hay)]), config: e.config, falta_revisar: e.revisada !== reinicio(reloj()), caja_abierta: !!cajaAbierta(), factura: e.facturacion.proveedor !== 'ninguno',
      comandas: e.comandas.filter((c) => c.estado === 'abierta' || (c.estado === 'pagada' && itemsDe(c.id).some((i) => ['pendiente', 'preparando', 'listo'].includes(i.estado)))).map(comanda) })],
    ver_comanda: [SALON, (_, { p_id }) => { const c = e.comandas.find((x) => x.id === p_id); exigir(c, 'Esa comanda no existe.'); return comanda(c); }],
    enviar_pedido: [SALON, (yo, { p }) => {
      exigir(p.clave, 'Falta la clave del envío.');
      if (e.envios[p.clave]) return comanda(e.comandas.find((c) => c.id === e.envios[p.clave]));
      exigir(Array.isArray(p.items) && entre(p.items.length, 1, 100), 'El pedido está vacío.');
      let c;
      if (p.comanda_id != null) {
        c = e.comandas.find((x) => x.id === p.comanda_id && x.estado === 'abierta');
        exigir(c, 'Esa comanda ya se cerró. Abre una nueva.');
      }
      let mesa = String(p.mesa ?? '').trim().replace(/\s+/g, ' ') || null;
      if (c) mesa = null;
      if (mesa) {
        if (/^0*\d{1,3}$/.test(mesa)) mesa = `Mesa ${Number(mesa)}`;
        exigir(mesa.length <= 30, 'El nombre de la mesa admite hasta 30 caracteres.');
        exigir(!e.comandas.some((x) => x.mesa?.toLowerCase() === mesa.toLowerCase() && x.estado === 'abierta'), `${mesa} ya está abierta. Elígela en la lista de mesas.`);
      }
      const paraLlevar = !c && !mesa;
      const creado = ahora();
      if (!c) {
        const numero = Math.max(0, ...e.comandas.filter((x) => dia(x.creado) === dia(creado)).map((x) => x.numero)) + 1;
        c = { id: nuevoId(), numero, mesa, cliente: String(p.cliente ?? '').trim().slice(0, 40), estado: 'abierta', pide_cuenta: false, usuario_id: yo.id, creado, total: null };
        e.comandas.push(c);
      }
      const tanda = Math.max(0, ...itemsDe(c.id).map((i) => i.tanda)) + 1;
      for (const l of p.items) {
        const prod = enCarta().find((x) => x.id === l.producto_id);
        exigir(prod, 'Un producto ya no está en la carta.');
        exigir(hay(prod), `${prod.nombre} está agotado.`);
        const { jarras } = e.categorias.find((x) => x.id === prod.categoria_id);
        exigir(prod.precio > 0, `${prod.nombre} todavía no tiene precio.`);
        exigir(entre(l.cantidad, 1, 50), 'La cantidad debe estar entre 1 y 50.');
        if (quedan(prod) !== null) {
          exigir(l.cantidad <= prod.quedan, `De ${prod.nombre} solo queda para ${prod.quedan}${jarras ? ' jarras' : ''}.`);
          prod.quedan -= l.cantidad;
          e.cartaV += 1;
        }
        const ids = [...new Set(l.opciones ?? [])];
        const elegidas = e.categorias.find((x) => x.id === prod.categoria_id).grupos.flatMap((gid) => {
          const g = e.grupos.find((x) => x.id === gid);
          const ops = e.opciones.filter((o) => o.grupo_id === gid && o.activo);
          const si = ops.filter((o) => ids.includes(o.id));
          if (g.tipo === 'una' && ops.length) exigir(si.length === 1, `${prod.nombre}: elige una opción en ${g.nombre}.`);
          return si.map((o) => ({ ...o, habitual: g.tipo === 'una' && o.id === ops[0].id }));
        });
        exigir(elegidas.length === ids.length, `${prod.nombre}: una opción ya no está disponible.`);
        e.items.push({ id: nuevoId(), comanda_id: c.id, tanda, usuario_id: yo.id, llevar: paraLlevar || !!l.llevar, producto_id: prod.id, nombre: prod.nombre, precio: prod.precio + suma(elegidas, (o) => o.precio), cantidad: l.cantidad,
          opciones: elegidas.map(({ nombre, habitual }) => ({ nombre, habitual })), nota: String(l.nota ?? '').trim().slice(0, 140), estado: 'pendiente', enviado_en: creado, listo_en: null, listo_por: null, entregado_en: null, entregado_por: null, anulado_por: null, motivo: null });
      }
      c.pide_cuenta = false;
      e.envios[p.clave] = c.id;
      return comanda(c);
    }],
    avanzar_items: [TODOS, (yo, { p_ids, p_estado }) => {
      const paso = { preparando: [['pendiente', 'listo'], ['cocina', 'admin']], listo: [['pendiente', 'preparando'], ['cocina', 'admin']], entregado: [['listo'], SALON] }[p_estado];
      exigir(paso, 'Estado no válido.');
      exigir(paso[1].includes(yo.rol), 'Tu usuario no tiene permiso para eso.');
      const items = e.items.filter((i) => p_ids.includes(i.id) && i.estado !== p_estado);
      const mal = items.find((i) => !paso[0].includes(i.estado));
      exigir(!mal, `${mal?.nombre} cambió de estado. Revisa la pantalla.`);
      for (const i of items) {
        i.estado = p_estado;
        if (p_estado !== 'entregado') Object.assign(i, p_estado === 'listo' ? { listo_en: ahora(), listo_por: yo.id } : { listo_en: null, listo_por: null });
        Object.assign(i, p_estado === 'entregado' ? { entregado_en: ahora(), entregado_por: yo.id } : { entregado_en: null, entregado_por: null });
      }
    }],
    marcar_agotado: [['cocina', 'caja', 'admin'], (_, { p_id, p_estado, p_quedan = null }) => {
      exigir(['hay', 'hoy', 'indefinido'].includes(p_estado), 'Estado no válido.');
      exigir(p_quedan === null || (p_estado === 'hay' && entre(p_quedan, 1, 999)), 'Escribe cuántos quedan, de 1 a 999.');
      const p = e.productos.find((x) => x.id === p_id);
      if (p) Object.assign(p, { hasta: { hay: null, hoy: reinicio(reloj()) + MS_DIA, indefinido: 'siempre' }[p_estado], quedan: p_quedan, quedan_dia: p_quedan === null ? null : reinicio(reloj()) });
      e.cartaV += 1;
    }],
    confirmar_carta: [['cocina', 'caja', 'admin'], () => { e.revisada = reinicio(reloj()); }],
    pedir_cuenta: [SALON, (_, { p_id }) => { const c = e.comandas.find((x) => x.id === p_id && x.estado === 'abierta'); exigir(c, 'Esa comanda ya se cerró.'); c.pide_cuenta = true; }],
    anular_item: [SALON, (yo, { p_id, p_motivo }) => {
      const m = motivo(p_motivo);
      const i = e.items.find((x) => x.id === p_id);
      exigir(i, 'Ese producto no existe.');
      const c = e.comandas.find((x) => x.id === i.comanda_id);
      exigir(c.estado === 'abierta', 'La comanda ya se cerró.');
      exigir(i.estado !== 'anulado', 'Ese producto ya estaba anulado.');
      exigir(i.estado === 'pendiente' || yo.rol === 'admin', 'Cocina ya lo empezó: solo el administrador puede anularlo.');
      devolver([i]);
      Object.assign(i, { estado: 'anulado', motivo: m, anulado_por: yo.id, anulado_en: ahora() });
      if (!vigentes(c.id).length) Object.assign(c, { estado: 'anulada', motivo: m });
    }],
    anular_comanda: [ADMIN, (yo, { p_id, p_motivo }) => {
      const m = motivo(p_motivo);
      const c = e.comandas.find((x) => x.id === p_id);
      exigir(c, 'Esa comanda no existe.');
      exigir(c.estado !== 'anulada', 'Esa comanda ya estaba anulada.');
      exigir(c.estado === 'abierta' || cajaAbierta()?.id === c.caja_id, 'La caja de esa venta ya se cerró: no se puede anular.');
      if (c.estado === 'pagada') {
        exigir(!e.comprobantes.some((x) => x.comanda_id === c.id && x.tipo !== 'nota_credito' && x.numero && vigente(x)), 'Esta venta ya tiene comprobante. Primero anúlalo con una nota de crédito en Comprobantes.');
        e.comprobantes = e.comprobantes.filter((x) => x.comanda_id !== c.id || x.numero);
      }
      devolver(vigentes(c.id));
      for (const i of vigentes(c.id)) Object.assign(i, { estado: 'anulado', motivo: m, anulado_por: yo.id, anulado_en: ahora() });
      Object.assign(c, { estado: 'anulada', motivo: m });
    }],
    cobrar: [CAJA, (yo, { p_id, p_total, p_pagos, p_recibido = null }) => {
      const c = e.comandas.find((x) => x.id === p_id);
      exigir(c?.estado === 'abierta', 'Esta comanda ya fue cobrada o anulada.');
      const k = cajaAbierta();
      exigir(k, 'Primero abre la caja.');
      const total = totalDe(c);
      exigir(p_total === total, 'La comanda cambió mientras cobrabas. Revisa el nuevo total.');
      for (const { metodo, monto } of p_pagos) {
        exigir(['efectivo', 'yape', 'plin', 'tarjeta'].includes(metodo), 'pagos_metodo_check');
        exigir(Number.isInteger(monto) && monto > 0, 'pagos_monto_check');
        e.pagos.push({ comanda_id: c.id, metodo, monto });
      }
      exigir(suma(p_pagos, (p) => p.monto) === total, 'Los pagos no suman el total.');
      const efectivo = p_pagos.find((p) => p.metodo === 'efectivo')?.monto;
      const recibido = efectivo === undefined ? null : p_recibido ?? efectivo;
      exigir(recibido === null || recibido >= efectivo, 'El efectivo recibido no alcanza.');
      Object.assign(c, { estado: 'pagada', total, caja_id: k.id, cobrado_por: yo.id, cobrado_en: ahora(), recibido, pide_cuenta: false });
      return comanda(c);
    }],
    cobrar_parte: [CAJA, (yo, { p_clave, p_id, p_items, ...pago }) => {
      exigir(p_clave, 'Falta la clave del cobro.');
      if (e.envios[p_clave]) return comanda(e.comandas.find((c) => c.id === e.envios[p_clave]));
      const c = e.comandas.find((x) => x.id === p_id && x.estado === 'abierta');
      exigir(c, 'Esta comanda ya fue cobrada o anulada.');
      exigir(Array.isArray(p_items) && p_items.length, 'Elige qué productos paga.');
      exigir(new Set(p_items.map((y) => y.id)).size === p_items.length, 'Un producto está repetido.');
      const paga = new Map(p_items.map((y) => [y.id, y.cantidad]));
      const suyos = vigentes(p_id);
      exigir(p_items.every((y) => entre(y.cantidad, 1, suyos.find((i) => i.id === y.id)?.cantidad ?? 0)), 'La comanda cambió mientras cobrabas. Elige otra vez.');
      const cobrar = F.cobrar[1];
      if (suyos.every((i) => paga.get(i.id) === i.cantidad)) { e.envios[p_clave] = p_id; return cobrar(yo, { p_id, ...pago }); }
      const numero = Math.max(0, ...e.comandas.filter((x) => dia(x.creado) === dia(ahora())).map((x) => x.numero)) + 1;
      const nueva = { id: nuevoId(), numero, mesa: c.mesa, cliente: c.cliente, estado: 'abierta', pide_cuenta: false, usuario_id: c.usuario_id, creado: c.creado, total: null, parte_de: p_id };
      e.comandas.push(nueva);
      for (const i of suyos.filter((x) => paga.has(x.id))) {
        if (paga.get(i.id) === i.cantidad) i.comanda_id = nueva.id;
        else { i.cantidad -= paga.get(i.id); e.items.push({ ...i, id: nuevoId(), comanda_id: nueva.id, cantidad: paga.get(i.id) }); }
      }
      e.envios[p_clave] = nueva.id;
      return cobrar(yo, { p_id: nueva.id, ...pago });
    }],
    ver_caja: [CAJA, caja],
    abrir_caja: [CAJA, (yo, { p_inicial }) => {
      exigir(!cajaAbierta(), 'La caja ya está abierta.');
      exigir(entre(p_inicial, 0, 10_000_000), 'Monto no válido.');
      e.cajas.push({ id: nuevoId(), abierta_por: yo.id, abierta_en: ahora(), inicial: p_inicial });
    }],
    mover_caja: [CAJA, (yo, { p_tipo, p_monto, p_motivo }) => {
      const k = caja();
      exigir(k, 'La caja está cerrada.');
      exigir(['ingreso', 'gasto'].includes(p_tipo), 'Movimiento no válido.');
      exigir(entre(p_monto, 1, 10_000_000), 'El monto debe ser mayor a cero.');
      exigir(p_tipo === 'ingreso' || p_monto <= k.esperado, 'No hay tanto efectivo en la caja.');
      e.movimientos.push({ id: nuevoId(), caja_id: k.id, usuario_id: yo.id, tipo: p_tipo, monto: p_monto, motivo: motivo(p_motivo), creado: ahora() });
    }],
    cerrar_caja: [CAJA, (yo, { p_contado }) => {
      const k = caja();
      exigir(k, 'La caja ya está cerrada.');
      exigir(entre(p_contado, 0, 100_000_000), 'Monto no válido.');
      Object.assign(cajaAbierta(), { cerrada_por: yo.id, cerrada_en: ahora(), esperado: k.esperado, contado: p_contado });
      return { esperado: k.esperado, contado: p_contado, diferencia: p_contado - k.esperado };
    }],
    ver_admin: [ADMIN, () => ({ config: e.config, usuarios: [...e.usuarios].sort((a, b) => b.activo - a.activo || a.nombre.localeCompare(b.nombre)), categorias: e.categorias.map((c, i) => ({ ...c, orden: i + 1 })),
      productos: [...e.productos].sort((a, b) => b.activo - a.activo || a.id - b.id).map(producto), grupos: e.grupos, opciones: e.opciones })],
    guardar_producto: [ADMIN, (_, { p }) => {
      nombreOk(p, 60);
      p = { foto: '', descripcion: '', ...p };
      exigir(entre(p.precio, 0, 1_000_000), 'Precio no válido.');
      exigir(/^#[0-9a-f]{6}(,#[0-9a-f]{6}){0,2}$/i.test(p.colores), 'productos_colores_check');
      guardar(e.productos, { hasta: null, quedan: null, quedan_dia: null, ...p }, ['categoria_id', 'nombre', 'descripcion', 'precio', 'foto', 'colores', 'activo', ...(p.id == null ? ['hasta', 'quedan', 'quedan_dia'] : [])]);
      e.cartaV += 1;
    }],
    guardar_precios: [ADMIN, (_, { p }) => {
      exigir(p.every((x) => entre(x.precio, 0, 1_000_000)), 'Precio no válido.');
      for (const { id, precio } of p) Object.assign(e.productos.find((x) => x.id === id) ?? {}, { precio });
      e.cartaV += 1;
    }],
    guardar_categoria: [ADMIN, (_, { p }) => {
      nombreOk(p, 30);
      exigir(!e.categorias.some((c) => c.nombre.toLowerCase() === p.nombre.trim().toLowerCase() && c.id !== p.id), 'Ya hay una sección con ese nombre.');
      guardar(e.categorias, { forma: 'vaso', icono: '', ...p }, ['nombre', 'icono', 'color', 'jarras', 'activo', 'grupos', ...(p.id == null ? ['forma'] : [])]);
      e.cartaV += 1;
    }],
    guardar_opcion: [ADMIN, (_, { p }) => {
      nombreOk(p, 40);
      exigir(entre(p.precio, 0, 1_000_000), 'Precio no válido.');
      guardar(e.opciones, p, ['nombre', 'precio', 'activo', ...(p.id == null ? ['grupo_id'] : [])]);
      e.cartaV += 1;
    }],
    guardar_perfil: [ADMIN, (yo, { p }) => {
      nombreOk(p, 40);
      exigir(TODOS.includes(p.rol), 'Rol no válido.');
      exigir(p.id !== yo.id || (p.activo && p.rol === 'admin'), 'No puedes quitarte a ti el acceso de administrador.');
      guardar(e.usuarios, p, ['nombre', 'rol', 'activo']);
    }],
    guardar_config: [ADMIN, (_, { p }) => {
      exigir(entre(String(p.negocio ?? '').trim().length, 1, 40), 'Escribe un nombre de hasta 40 caracteres.');
      exigir(entre(p.min_aviso, 1, 120) && entre(p.min_demora, 2, 180) && p.min_demora > p.min_aviso, 'Los minutos del aviso rojo deben ser más que los del naranja.');
      e.config = { negocio: p.negocio.trim(), min_aviso: p.min_aviso, min_demora: p.min_demora };
    }],
    reporte: [ADMIN, (_, { p_desde, p_hasta }) => {
      exigir(p_desde <= p_hasta, 'La fecha inicial debe ser anterior a la final.');
      const en = (iso) => iso && dia(iso) >= p_desde && dia(iso) <= p_hasta;
      const v = e.comandas.filter((c) => c.estado === 'pagada' && en(c.cobrado_en));
      const items = v.flatMap((c) => vigentes(c.id));
      const agrupar = (lista, clave, nuevo, sumar) => { const m = new Map(); for (const x of lista) { const k = clave(x); if (!m.has(k)) m.set(k, nuevo(x)); sumar(m.get(k), x); } return [...m.values()]; };
      const listos = items.filter((i) => i.listo_en);
      return {
        ventas: new Set(v.map((c) => c.parte_de ?? c.id)).size, total: suma(v, (c) => c.total),
        minutos: listos.length ? Math.round(suma(listos, (i) => new Date(i.listo_en) - new Date(i.enviado_en)) / listos.length / 6000) / 10 : null,
        metodos: agrupar(e.pagos.filter((p) => v.some((c) => c.id === p.comanda_id)), (p) => p.metodo, (p) => ({ metodo: p.metodo, monto: 0 }), (a, p) => { a.monto += p.monto; }).sort((a, b) => b.monto - a.monto),
        productos: agrupar(items, (i) => i.producto_id, (i) => { const p = e.productos.find((x) => x.id === i.producto_id); return { nombre: p.nombre, categoria: e.categorias.find((c) => c.id === p.categoria_id).nombre, jarra: porJarra(i.producto_id), cantidad: 0, monto: 0 }; },
          (a, i) => { a.cantidad += i.cantidad; a.monto += i.cantidad * i.precio; }).sort((a, b) => b.cantidad - a.cantidad || b.monto - a.monto).slice(0, 15),
        equipo: agrupar(items, (i) => i.usuario_id, (i) => ({ nombre: usuario(i.usuario_id).nombre, de: new Set(), monto: 0 }), (a, i) => { a.de.add(e.comandas.find((c) => c.id === i.comanda_id).parte_de ?? i.comanda_id); a.monto += i.cantidad * i.precio; }).map(({ nombre, de, monto }) => ({ nombre, ventas: de.size, monto })).sort((a, b) => b.monto - a.monto),
        anulados: e.items.filter((i) => en(i.anulado_en)).reverse().map((i) => ({ nombre: i.nombre, cantidad: i.cantidad, monto: i.cantidad * i.precio, motivo: i.motivo, dia: dia(i.anulado_en), numero: e.comandas.find((c) => c.id === i.comanda_id).numero, usuario: usuario(i.anulado_por).nombre })),
        cierres: e.cajas.filter((k) => en(k.cerrada_en)).reverse().map((k) => ({ cerrada_en: k.cerrada_en, esperado: k.esperado, contado: k.contado, usuario: usuario(k.cerrada_por).nombre })),
      };
    }],
  };
  Object.assign(F, {
    ver_facturacion: [CAJA, () => { const f = e.facturacion; return { ...f, tasa: tasaIgv(f.regimen, dia(ahora())), ultimos: { boleta: ultimo('boleta', f.serie_boleta), factura: ultimo('factura', f.serie_factura), nc_boleta: ultimo('nota_credito', f.serie_nc_boleta), nc_factura: ultimo('nota_credito', f.serie_nc_factura) } }; }],
    guardar_facturacion: [ADMIN, (_, { p }) => {
      const t = (k) => String(p[k] ?? '').trim();
      if (p.proveedor !== 'ninguno') {
        exigir(rucValido(p.ruc), 'El RUC del negocio no es válido.');
        exigir(t('razon_social') && t('direccion'), 'Completa la razón social y la dirección.');
        exigir(/^\d{6}$/.test(p.ubigeo), 'El ubigeo tiene 6 números.');
      }
      const serie = (k) => String(p[k]).toUpperCase();
      exigir(['serie_boleta', 'serie_nc_boleta'].every((k) => /^B[A-Z0-9]{3}$/.test(serie(k))), 'Las series de boleta tienen 4 caracteres y empiezan con B.');
      exigir(['serie_factura', 'serie_nc_factura'].every((k) => /^F[A-Z0-9]{3}$/.test(serie(k))), 'Las series de factura tienen 4 caracteres y empiezan con F.');
      const f = e.facturacion = { proveedor: p.proveedor, regimen: p.regimen, establecimiento: p.establecimiento, ...Object.fromEntries(['ruc', 'razon_social', 'nombre_comercial', 'direccion', 'ubigeo', 'departamento', 'provincia', 'distrito'].map((k) => [k, t(k)])),
        ...Object.fromEntries(['serie_boleta', 'serie_factura', 'serie_nc_boleta', 'serie_nc_factura'].map((k) => [k, serie(k)])) };
      for (const [tipo, s, clave] of [['boleta', f.serie_boleta, 'boleta'], ['factura', f.serie_factura, 'factura'], ['nota_credito', f.serie_nc_boleta, 'nc_boleta'], ['nota_credito', f.serie_nc_factura, 'nc_factura']]) {
        const n = p.ultimos?.[clave] ?? 0;
        exigir(entre(n, 0, 99999999), 'El último número no es válido.');
        exigir(n >= ultimo(tipo, s), `El último número de ${s} no puede bajar: se repetirían comprobantes.`);
        e.correlativos[`${tipo} ${s}`] = n;
      }
    }],
    crear_comprobante: [CAJA, (yo, { p }) => {
      const f = e.facturacion;
      exigir(f.proveedor !== 'ninguno', 'La facturación todavía no está activada.');
      const { tipo } = p;
      exigir(['boleta', 'factura'].includes(tipo), 'Elige boleta o factura.');
      const v = e.comandas.find((x) => x.id === p.comanda_id);
      exigir(v?.estado === 'pagada', 'Primero cobra la venta.');
      const cliente_tipo = p.cliente_tipo ?? 'ninguno';
      const d = { cliente_doc: String(p.cliente_doc ?? '').trim().toUpperCase(), cliente_nombre: String(p.cliente_nombre ?? '').trim().slice(0, 100), cliente_direccion: String(p.cliente_direccion ?? '').trim().slice(0, 100) };
      exigir(['ninguno', 'dni', 'ruc', 'ce'].includes(cliente_tipo), 'Documento no válido.');
      exigir(tipo !== 'factura' || cliente_tipo === 'ruc', 'La factura necesita el RUC del cliente.');
      exigir(cliente_tipo !== 'ruc' || rucValido(d.cliente_doc), 'El RUC no es válido. Revisa los 11 números.');
      exigir(cliente_tipo !== 'dni' || /^\d{8}$/.test(d.cliente_doc), 'El DNI tiene 8 números.');
      exigir(cliente_tipo !== 'ce' || /^[A-Z0-9]{6,12}$/.test(d.cliente_doc), 'El carné de extranjería no es válido.');
      exigir(cliente_tipo === 'ninguno' || d.cliente_nombre, 'Escribe el nombre o la razón social del cliente.');
      exigir(tipo !== 'factura' || d.cliente_direccion, 'La factura necesita la dirección del cliente.');
      exigir(cliente_tipo !== 'ninguno' || v.total <= 70000, 'Una boleta de más de S/ 700 necesita el documento y el nombre del cliente.');
      if (cliente_tipo === 'ninguno') Object.assign(d, { cliente_doc: '', cliente_nombre: '', cliente_direccion: '' });
      const c = deVenta(v.id);
      if (c && !['pendiente', 'rechazado'].includes(c.estado)) return comprobante(c);
      if (c?.numero) exigir(c.tipo === tipo, `Este comprobante ya tiene el número ${c.serie}-${c.numero}: corrige sus datos, pero no cambies el tipo.`);
      const tasa = tasaIgv(f.regimen, dia(ahora()));
      const items = vigentes(v.id).map((i) => {
        const cat = e.categorias.find((x) => x.id === e.productos.find((q) => q.id === i.producto_id).categoria_id);
        const total = i.precio * i.cantidad;
        const base = Math.round((total * 10000) / (10000 + tasa));
        return { codigo: `P${i.producto_id}`, nombre: `${i.nombre} (${cat.nombre}${cat.jarras ? ', jarra' : ''})`, cantidad: i.cantidad, precio: i.precio, base, igv: total - base, total };
      });
      const base = suma(items, (i) => i.base);
      const datos = { tipo, serie: c?.numero ? c.serie : tipo === 'factura' ? f.serie_factura : f.serie_boleta, cliente_tipo, ...d, items, tasa, base, igv: v.total - base, total: v.total };
      return comprobante(c ? Object.assign(c, datos) : nuevoComprobante(yo, { comanda_id: v.id, ...datos }));
    }],
    crear_nota: [ADMIN, (yo, { p_id, p_motivo, p_sustento }) => {
      const o = porId(p_id);
      exigir(o && o.tipo !== 'nota_credito', 'Ese comprobante no existe.');
      const previa = e.comprobantes.find((x) => x.ref_id === p_id && x.sunat !== 'rechazado');
      if (previa) return comprobante(previa);
      exigir(o.estado === 'aceptado' && o.sunat !== 'rechazado', 'Solo se corrige un comprobante ya emitido.');
      exigir(['01', '06'].includes(p_motivo) || (p_motivo === '02' && o.tipo === 'factura'), 'Elige el motivo.');
      const sustento = String(p_sustento ?? '').trim();
      exigir(entre(sustento.length, 5, 100), 'Explica el motivo con 5 letras o más.');
      const { comanda_id, cliente_tipo, cliente_doc, cliente_nombre, cliente_direccion, items, tasa, base, igv, total } = o;
      return comprobante(nuevoComprobante(yo, { comanda_id, tipo: 'nota_credito', serie: o.tipo === 'factura' ? e.facturacion.serie_nc_factura : e.facturacion.serie_nc_boleta, ref_id: o.id, motivo: p_motivo, sustento,
        cliente_tipo, cliente_doc, cliente_nombre, cliente_direccion, items: structuredClone(items), tasa, base, igv, total }));
    }],
    comprobante_de: [CAJA, (_, { p_comanda }) => comprobante(deVenta(p_comanda))],
    ver_comprobantes: [CAJA, (_, { p_desde, p_hasta }) => {
      exigir(p_desde <= p_hasta, 'La fecha inicial debe ser anterior a la final.');
      return e.comprobantes.filter((c) => (c.dia >= p_desde && c.dia <= p_hasta) || ['pendiente', 'enviando', 'rechazado', 'error'].includes(c.estado)).sort((a, b) => b.id - a.id).map(comprobante);
    }],
  });

  // Lo que en Supabase solo puede llamar la Edge Function.
  const SERVICIO = {
    emision_ver: ({ p_id }) => ({ emisor: e.facturacion, comprobante: comprobante(porId(p_id)), atascado: porId(p_id) ? atascado(porId(p_id)) : null }),
    emision_tomar: ({ p_id, p_proveedor }) => {
      const c = porId(p_id);
      exigir(c, 'Ese comprobante no existe.');
      exigir(['pendiente', 'rechazado', 'error'].includes(c.estado) || atascado(c), c.estado === 'enviando' ? 'Ya se está enviando. Espera un momento.' : 'Este comprobante ya se emitió.');
      if (!c.numero) { c.numero = ultimo(c.tipo, c.serie) + 1; e.correlativos[`${c.tipo} ${c.serie}`] = c.numero; }
      Object.assign(c, { estado: 'enviando', proveedor: p_proveedor, enviado_en: ahora(), emitido_en: ahora(), dia: dia(ahora()), mensaje: '' });
      return comprobante(c);
    },
    emision_guardar: ({ p_id, p }) => {
      const c = porId(p_id);
      const { estado, sunat, ...resto } = p;
      if (estado && !['aceptado', 'anulado'].includes(c.estado)) c.estado = estado;
      if (RANGO.indexOf(sunat) > RANGO.indexOf(c.sunat)) c.sunat = sunat;
      Object.assign(c, Object.fromEntries(Object.entries(resto).filter(([, v]) => v != null)));
      if (c.tipo === 'nota_credito' && c.estado === 'aceptado') {
        const o = porId(c.ref_id);
        if (c.sunat !== 'rechazado') { if (o.estado === 'aceptado') o.estado = 'anulado'; } else if (o.estado === 'anulado' && !deVenta(c.comanda_id)) o.estado = 'aceptado';
      }
      return comprobante(c);
    },
    emision_por_confirmar: ({ p_proveedor }) => e.comprobantes.filter((c) => c.proveedor === p_proveedor && c.numero && ['aceptado', 'anulado'].includes(c.estado) && ['enviado', 'observado'].includes(c.sunat ?? 'enviado')).sort((a, b) => a.enviado_en.localeCompare(b.enviado_en)).slice(0, 15).map(comprobante),
    emision_consultado: ({ p_id }) => { porId(p_id).enviado_en = ahora(); },
    emision_avisos: ({ p_lote, p }) => {
      let n = 0;
      for (const x of p) {
        const c = e.comprobantes.find((y) => y.tipo === x.tipo && y.serie === x.serie && y.numero === x.numero && y.proveedor === 'factus');
        if (!e.avisosSunat.some((a) => a.lote === p_lote && a.nid === x.nid)) e.avisosSunat.push({ lote: p_lote, nid: x.nid });
        if (c && x.sunat) { SERVICIO.emision_guardar({ p_id: c.id, p: { sunat: x.sunat, ...(x.mensaje && { mensaje: x.mensaje }) } }); n += 1; }
      }
      return n;
    },
  };
  const CONSULTAS = ['carta', 'tablero', 'ver_comanda', 'ver_caja', 'ver_admin', 'reporte', 'ver_facturacion', 'comprobante_de', 'ver_comprobantes'];

  function llamar(uid, nombre, args = {}) {
    if (nombre === 'carta_publica') {
      return structuredClone({ negocio: e.config.negocio, categorias: secciones().map((c) => ({ nombre: c.nombre, color: c.color, icono: c.icono, jarras: c.jarras,
        productos: e.productos.filter((p) => p.categoria_id === c.id && p.activo).map((p) => ({ nombre: p.nombre, descripcion: p.descripcion, precio: p.precio, disponible: hay(p), foto: p.foto })) })).filter((c) => c.productos.length) });
    }
    exigir(uid, 'permission denied');
    const yo = e.usuarios.find((u) => u.id === uid && u.activo);
    if (nombre === 'yo') return yo ? { id: yo.id, nombre: yo.nombre, rol: yo.rol } : null;
    exigir(yo, 'Tu usuario no tiene acceso. Habla con el administrador.');
    const [roles, fn] = F[nombre];
    exigir(roles.includes(yo.rol), 'Tu usuario no tiene permiso para eso.');
    if (CONSULTAS.includes(nombre)) return structuredClone(fn(yo, args));
    const copia = structuredClone(e); // si algo falla a la mitad, no queda nada a medias
    let r;
    try { r = structuredClone(fn(yo, structuredClone(args)) ?? null); } catch (err) { e = copia; throw err; }
    oyentes.forEach((f) => f());
    return r;
  }

  function servicio(nombre, args = {}) {
    const r = structuredClone(SERVICIO[nombre](structuredClone(args)) ?? null);
    if (!['emision_ver', 'emision_por_confirmar'].includes(nombre)) oyentes.forEach((f) => f());
    return r;
  }

  return {
    llamar,
    servicio,
    escuchar: (f) => { oyentes.add(f); return () => oyentes.delete(f); },
    /** Para probar el reinicio de las 3 a. m. */
    fijarReloj: (f) => { reloj = f; },
    /** Solo para sembrar ejemplos: hace que lo siguiente ocurra hace N minutos. */
    haceMinutos: (m) => { reloj = () => Date.now() - m * 60_000; },
    crearUsuario({ nombre, usuario, rol }) {
      const u = String(usuario).trim().toLowerCase();
      exigir(/^[a-z0-9._-]{3,20}$/.test(u), 'El usuario lleva de 3 a 20 letras o números, sin espacios ni tildes.');
      exigir(!e.usuarios.some((x) => x.usuario === u), 'Ese usuario ya existe.');
      nombreOk({ nombre }, 40);
      const id = `u${nuevoId()}`;
      e.usuarios.push({ id, nombre: nombre.trim(), usuario: u, rol, activo: true });
      return { id, usuario: u };
    },
  };
}
