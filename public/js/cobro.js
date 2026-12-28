// Cobro de una comanda y ticket para la impresora de 80 mm.
import { h, rpc, conJarra, soles, aCampo, aCentimos, METODOS, dialogo, destino, fechaHora, hacer, errorDeCampo } from './base.js';
import { estado, refrescar, irA } from './estado.js';
import { camposComprobante, montarComprobante, leerComprobante, facturar, imprimirComprobante, numeroDe } from './comprobantes.js';

export function imprimir(c) {
  const efectivo = c.pagos.find((p) => p.metodo === 'efectivo')?.monto ?? 0;
  const t = document.getElementById('ticket');
  t.className = 'hoja-ticket';
  t.innerHTML = h`<h1>${estado.tablero.config.negocio}</h1>
    <p>${destino(c)}<br>Comanda N.º ${c.numero}<br>${fechaHora(c.cobrado_en ?? c.creado)}<br>Atendió: ${c.usuario}</p>
    <table>${c.items.filter((i) => i.estado !== 'anulado').map((i) => h`<tr><td>${i.cantidad}</td><td>${i.nombre}<small>${[i.categoria, i.jarra && 'Jarra', ...i.opciones.filter((o) => !o.habitual).map((o) => o.nombre)].filter(Boolean).join(', ')}</small></td><td>${aCampo(i.precio * i.cantidad)}</td></tr>`)}</table>
    <p class="total"><span>TOTAL</span><span>${soles(c.total)}</span></p>
    ${c.pagos.map((p) => h`<p class="linea"><span>${METODOS.find(([m]) => m === p.metodo)[1]}</span><span>${soles(p.monto)}</span></p>`)}
    ${c.recibido > efectivo && h`<p class="linea"><span>Recibido</span><span>${soles(c.recibido)}</span></p><p class="linea"><span>Vuelto</span><span>${soles(c.recibido - efectivo)}</span></p>`}
    <p>Documento interno. No es comprobante de pago.<br>Solicita tu boleta o factura.</p><p>¡Gracias!</p>`;
  window.print();
}

const cajaCerrada = () => dialogo({ titulo: 'La caja está cerrada', cuerpo: h`<p>Abre la caja con el efectivo inicial para empezar a cobrar.</p>`, boton: 'Ir a Caja', alEnviar: () => irA('caja') });

/** Cobra toda la comanda o, con `parte` = { items: [{ id, cantidad }], total }, solo lo que eligió una persona. */
export function abrirCobro(id, parte) {
  if (!estado.tablero.caja_abierta) return cajaCerrada();
  const c = estado.tablero.comandas.find((x) => x.id === id);
  if (!c) return;
  const total = parte?.total ?? c.total;
  const conFactura = estado.tablero.factura;
  const clave = crypto.randomUUID(); // si el wifi falla y se reintenta, no se cobra dos veces
  const montos = (f) => METODOS.map(([metodo]) => ({ metodo, monto: f[metodo].value.trim() ? aCentimos(f[metodo].value) : 0 }));

  dialogo({
    titulo: `${parte ? 'Cobrar una parte' : 'Cobrar'}: ${destino(c)}`, boton: 'Confirmar cobro', clase: 'cobro',
    cuerpo: h`<p class="monto">${soles(total)}</p>
      <p>Toca cómo paga. Si paga con dos medios, escribe cada monto.</p>
      <div class="metodos">${METODOS.map(([m, nombre]) => h`<div><button type="button" data-m="${m}">${nombre}</button><input name="${m}" inputmode="decimal" autocomplete="off" aria-label="Monto en ${nombre}" placeholder="0.00"></div>`)}</div>
      <div class="efectivo" hidden><label>Efectivo que entrega <input name="recibido" inputmode="decimal" autocomplete="off" placeholder="Exacto"></label>
        <div class="billetes">${[10, 20, 50, 100, 200].map((b) => h`<button type="button" data-b="${b}">${b}</button>`)}</div></div>
      ${conFactura && camposComprobante()}<p class="resultado" role="status"></p>`,
    alMontar: (f) => {
      if (conFactura) montarComprobante(f);
      const actualizar = () => {
        const ms = montos(f);
        const suma = ms.reduce((s, p) => s + (p.monto ?? 0), 0);
        const efectivo = ms[0].monto ?? 0;
        const recibido = aCentimos(f.recibido.value);
        f.querySelector('.efectivo').hidden = !efectivo;
        f.querySelectorAll('[data-m]').forEach((b, i) => b.setAttribute('aria-pressed', String(!!ms[i].monto)));
        const r = f.querySelector('.resultado');
        const falta = total - suma;
        r.textContent = falta > 0 ? `Falta ${soles(falta)}` : falta < 0 ? `Sobra ${soles(-falta)}`
          : efectivo && recibido > efectivo ? `Vuelto ${soles(recibido - efectivo)}` : 'Completo';
        r.classList.toggle('bien', falta === 0);
        f.querySelector('footer button').disabled = falta !== 0;
      };
      f.oninput = actualizar;
      // Un toque pone todo el monto en ese medio; si ya hay algo escrito en otro, completa lo que falta.
      f.querySelectorAll('[data-m]').forEach((b) => {
        b.onclick = () => {
          const otros = montos(f).filter((p) => p.metodo !== b.dataset.m).reduce((s, p) => s + (p.monto ?? 0), 0);
          if (otros >= total) METODOS.forEach(([m]) => { f[m].value = ''; });
          f[b.dataset.m].value = aCampo(otros >= total ? total : total - otros);
          actualizar();
        };
      });
      f.querySelectorAll('[data-b]').forEach((b) => { b.onclick = () => { f.recibido.value = `${b.dataset.b}.00`; actualizar(); }; });
      actualizar();
    },
    alEnviar: async (d, f) => {
      const ms = montos(f);
      if (ms.some((p) => p.monto === null)) throw errorDeCampo('Revisa los montos. Ejemplo: 12.50');
      const pagos = ms.filter((p) => p.monto > 0);
      const recibido = pagos.some((p) => p.metodo === 'efectivo') && d.recibido.trim() ? aCentimos(d.recibido) : null;
      if (d.recibido.trim() && pagos[0]?.metodo === 'efectivo' && recibido === null) throw errorDeCampo('Revisa el efectivo recibido. Ejemplo: 20.00');
      const cliente = conFactura ? leerComprobante(d, total) : null;
      let pagada;
      try {
        pagada = parte ? await rpc('cobrar_parte', { p_clave: clave, p_id: c.id, p_items: parte.items, p_total: total, p_pagos: pagos, p_recibido: recibido })
          : await rpc('cobrar', { p_id: c.id, p_total: total, p_pagos: pagos, p_recibido: recibido });
      } catch (e) {
        refrescar().catch(() => {});
        throw e;
      }
      if (cliente) f.querySelector('footer button').textContent = 'Cobrado. Emitiendo…';
      const r = cliente && await facturar(pagada.id, cliente);
      await refrescar().catch(() => {});
      const queda = pagada.id === c.id ? null : estado.tablero.comandas.find((x) => x.id === c.id);
      const vuelto = pagada.recibido ? pagada.recibido - pagos[0].monto : 0;
      dialogo({
        titulo: 'Cobro registrado', clase: 'cobro',
        cuerpo: h`<p class="monto">${vuelto ? `Vuelto ${soles(vuelto)}` : soles(pagada.total)}</p>
          ${r && (r.ok ? h`<p>${cliente.tipo === 'factura' ? 'Factura' : 'Boleta'} <b>${numeroDe(r.comprobante)}</b> emitida.</p>` : h`<p class="alerta">${r.mensaje}</p>`)}
          ${queda && h`<p class="alerta">En ${destino(c)} falta cobrar <b>${soles(queda.total)}</b>.</p><button type="button" class="ancho" data-otra>Cobrar a otra persona</button>`}<button type="button" class="ancho" data-imprimir>${r?.ok ? 'Imprimir comprobante' : 'Imprimir ticket'}</button>`,
        boton: 'Listo', alEnviar: () => {},
        alMontar: (g, d) => {
          g.querySelector('[data-imprimir]').onclick = (e) => (r?.ok ? hacer(e.target, () => imprimirComprobante(r.comprobante)) : imprimir(pagada));
          if (queda) g.querySelector('[data-otra]').onclick = () => { d.close(); abrirPartes(c.id); };
        },
      });
    },
  });
}

/** Cada quien paga lo suyo: se elige qué paga esta persona y lo demás queda en la mesa. */
export function abrirPartes(id) {
  if (!estado.tablero.caja_abierta) return cajaCerrada();
  const c = estado.tablero.comandas.find((x) => x.id === id && x.estado === 'abierta');
  if (!c) return;
  const items = c.items.filter((i) => i.estado !== 'anulado');
  const paga = new Map(items.map((i) => [i.id, 0]));
  const total = () => items.reduce((s, i) => s + i.precio * paga.get(i.id), 0);
  dialogo({
    titulo: `${destino(c)}: ¿qué paga esta persona?`, boton: 'Continuar', clase: 'partes',
    cuerpo: h`<ul>${items.map((i) => h`<li data-id="${i.id}"><button type="button" class="elegir" data-todo aria-pressed="false"><span class="marca" aria-hidden="true">✓</span><span><b>${conJarra(i)}</b><small>${i.categoria} · ${soles(i.precio)}${i.cantidad > 1 && ' cada uno'}</small></span></button>
        ${i.cantidad > 1 && h`<div class="cantidad"><button type="button" data-d="-1" aria-label="Uno menos de ${i.nombre}">−</button><b></b><button type="button" data-d="1" aria-label="Uno más de ${i.nombre}">+</button></div>`}</li>`)}</ul>
      <div class="reparto"><p><span>Paga ahora</span><b data-ahora></b></p><p><span>Queda en la mesa</span><b data-queda></b></p></div>`,
    alMontar: (f) => {
      const actualizar = () => {
        for (const li of f.querySelectorAll('li')) {
          const i = items.find((x) => x.id === Number(li.dataset.id));
          const n = paga.get(i.id);
          li.querySelector('.elegir').setAttribute('aria-pressed', String(n > 0));
          if (i.cantidad > 1) li.querySelector('.cantidad b').textContent = `${n} de ${i.cantidad}`;
        }
        f.querySelector('[data-ahora]').textContent = soles(total());
        f.querySelector('[data-queda]').textContent = soles(c.total - total());
        const b = f.querySelector('footer button');
        b.disabled = !total();
        b.textContent = total() ? `Cobrar ${soles(total())}` : 'Toca lo que paga';
      };
      f.querySelector('ul').onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const i = items.find((x) => x.id === Number(b.closest('li').dataset.id));
        const n = paga.get(i.id);
        // Un toque marca uno; con − y + se ajusta cuántos.
        paga.set(i.id, 'd' in b.dataset ? Math.min(i.cantidad, Math.max(0, n + Number(b.dataset.d))) : n ? 0 : 1);
        actualizar();
      };
      actualizar();
    },
    alEnviar: () => { abrirCobro(id, { total: total(), items: [...paga].filter(([, n]) => n).map(([i, cantidad]) => ({ id: i, cantidad })) }); },
  });
}

export const cobrar = {
  html() {
    const abiertas = estado.tablero.comandas.filter((c) => c.estado === 'abierta').sort((a, b) => b.pide_cuenta - a.pide_cuenta || a.id - b.id);
    return h`<div class="titulo"><h1>Por cobrar</h1>${!estado.tablero.caja_abierta && h`<button class="principal" data-a="irCaja">La caja está cerrada. Abrirla</button>`}</div>
      ${abiertas.length ? h`<div class="tickets">${abiertas.map((c) => h`<article class="papel">
        <div class="linea"><h2>${destino(c)}</h2>${c.pide_cuenta && h`<span class="sello">Pide la cuenta</span>`}</div>
        <small>N.º ${c.numero} · ${c.usuario}</small>
        <ul>${c.items.filter((i) => i.estado !== 'anulado').map((i) => h`<li><div class="linea"><span>${i.cantidad} × ${conJarra(i)} <small>${i.categoria}</small></span><span>${soles(i.precio * i.cantidad)}</span></div></li>`)}</ul>
        ${c.partes.length > 0 && h`<div class="pagado"><b>Ya pagaron aparte</b>${c.partes.map((x) => h`<p class="linea"><span>${x.items.map((i) => `${i.cantidad} ${conJarra(i)}`).join(', ')}</span><span>${soles(x.total)}</span></p>`)}</div>`}
        <p class="linea total"><b>${c.partes.length ? 'Falta cobrar' : 'Total'}</b><b>${soles(c.total)}</b></p>
        <button class="principal ancho grande" data-a="cobrar" data-id="${c.id}">Cobrar todo</button>
        <button class="ancho" data-a="partes" data-id="${c.id}">Cobrar por separado</button>
        <button class="suave chico" data-a="precuenta" data-id="${c.id}">Imprimir cuenta</button>
      </article>`)}</div>` : h`<p class="vacio grande">No hay comandas por cobrar.</p>`}`;
  },
  acciones: {
    irCaja: () => irA('caja'),
    cobrar: ({ id }) => abrirCobro(Number(id)),
    partes: ({ id }) => abrirPartes(Number(id)),
    precuenta: ({ id }, el) => hacer(el, async () => imprimir(estado.tablero.comandas.find((c) => c.id === Number(id)))),
  },
};
