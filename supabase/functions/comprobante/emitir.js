// El flujo de emisión, igual para todos los proveedores. La demo y las pruebas usan este mismo archivo con un proveedor de mentira.
import { CONECTORES, enLetras, textoQr } from './conectores.js';

const NOMBRES = { nubefact: 'Nubefact', factus: 'Factus', otro: 'tu proveedor' };
const seguro = (u) => (/^https:\/\//.test(u ?? '') ? u : null);

/** red = { rpc(nombre, args), pedir: fetch, secreto(nombre) } */
export function crearEmisor(red) {
  const faltan = (proveedor) => CONECTORES[proveedor].secretos.filter((s) => !red.secreto(s));
  const guardar = (c, emisor, { qr, pdf_url, xml_url, ...r }) => red.rpc('emision_guardar', { p_id: c.id, p: Object.fromEntries(Object.entries({
    ...r, letras: enLetras(c.total), qr: qr || textoQr(c, emisor, r.hash), pdf_url: seguro(pdf_url), xml_url: seguro(xml_url) }).filter(([, v]) => v != null)) });
  const dudoso = async (c, e) => {
    const mensaje = `No sabemos si ${c.serie}-${c.numero} llegó. ${e.message}`;
    const comprobante = await red.rpc('emision_guardar', { p_id: c.id, p: { estado: 'error', mensaje } });
    return { ok: false, codigo: 'duda', mensaje: `No sabemos si ${c.serie}-${c.numero} llegó a emitirse. Quedó en Comprobantes para reintentar con el mismo número.`, comprobante };
  };
  const responder = (comprobante) => ({ ok: comprobante.estado === 'aceptado' && comprobante.sunat !== 'rechazado', codigo: comprobante.estado, mensaje: comprobante.mensaje, comprobante });

  return {
    /** ¿Está listo el proveedor elegido? Dice qué secretos faltan, nunca su valor. */
    async estado() {
      const { emisor: { proveedor } } = await red.rpc('emision_ver', { p_id: 0 });
      return proveedor === 'ninguno' ? { ok: true, listo: false, faltan: [] } : { ok: true, listo: !faltan(proveedor).length, faltan: faltan(proveedor) };
    },

    /** confirmado: el usuario ya revisó con su proveedor que un envío en duda no salió. */
    async emitir(id, confirmado = false) {
      const { emisor, comprobante: c, atascado } = await red.rpc('emision_ver', { p_id: id });
      if (!c) return { ok: false, codigo: 'datos', mensaje: 'Ese comprobante no existe.' };
      if (['aceptado', 'anulado'].includes(c.estado)) return { ok: true, codigo: c.estado, mensaje: c.mensaje, comprobante: c };
      // Un envío en duda se resuelve con el proveedor que lo recibió, aunque después se haya elegido otro.
      const enDuda = c.estado === 'error' || atascado;
      const proveedor = enDuda ? c.proveedor : emisor.proveedor;
      const conector = CONECTORES[proveedor];
      if (!conector) return { ok: false, codigo: 'sin_proveedor', mensaje: 'La facturación todavía no está activada.', comprobante: c };
      const falta = faltan(proveedor);
      if (falta.length) return { ok: false, codigo: 'sin_conectar', mensaje: `Falta conectar ${NOMBRES[proveedor]}. El comprobante quedó guardado en Comprobantes para enviarlo después.`, comprobante: c };

      if (enDuda) {
        if (conector.consultar) {
          let previo;
          try { previo = await conector.consultar(c, emisor, red); } catch (e) { return dudoso(c, e); }
          if (previo) return responder(await guardar(c, emisor, previo));
        } else if (!confirmado) {
          return { ok: false, codigo: 'confirmar', mensaje: `Antes de reintentar, revisa en el portal de ${NOMBRES[proveedor]} si ${c.serie}-${c.numero} ya salió.`, comprobante: c };
        }
      }
      const tomado = await red.rpc('emision_tomar', { p_id: id, p_proveedor: proveedor });
      let r;
      try { r = await conector.emitir(tomado, emisor, red); } catch (e) { return dudoso(tomado, e); }
      return responder(await guardar(tomado, emisor, r));
    },

    /** Pregunta por los que SUNAT todavía no respondió. */
    async actualizar() {
      const { emisor } = await red.rpc('emision_ver', { p_id: 0 });
      const conector = CONECTORES[emisor.proveedor];
      if (!conector || faltan(emisor.proveedor).length) return { ok: true };
      if (conector.avisos) await conector.avisos(emisor, red, (p_lote, p) => red.rpc('emision_avisos', { p_lote, p }));
      else if (conector.consultar) {
        const pendientes = await red.rpc('emision_por_confirmar', { p_proveedor: emisor.proveedor });
        await Promise.all(pendientes.map(async (c) => {
          await red.rpc('emision_consultado', { p_id: c.id });
          const r = await conector.consultar(c, emisor, red);
          if (r) await guardar(c, emisor, r);
        }));
      }
      return { ok: true };
    },
  };
}
