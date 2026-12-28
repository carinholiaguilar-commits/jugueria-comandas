// Un Nubefact de mentira para la demo y las pruebas: responde con la misma forma que el manual, sin salir de esta PC.
export function proveedorFalso() {
  const guardados = new Map();
  return async (_, { body }) => {
    const p = JSON.parse(body);
    const clave = `${p.tipo_de_comprobante}-${p.serie}-${p.numero}`;
    const previo = guardados.get(clave);
    const responder = (datos, status = 200) => ({ ok: status < 400, status, json: async () => datos });
    if (p.operacion === 'consultar_comprobante') {
      if (!previo) return responder({ errors: 'El documento indicado no existe', codigo: 24 }, 400);
      Object.assign(previo, { aceptada_por_sunat: true, sunat_description: 'Aceptado (demostración)', sunat_responsecode: '0' });
      return responder({ ...previo });
    }
    if (previo) return responder({ errors: 'Este documento ya existe en NubeFacT', codigo: 23 }, 400);
    // Como en la vida real: la factura se responde al momento; la boleta, más tarde.
    const ya = p.tipo_de_comprobante === 1;
    const r = { tipo_de_comprobante: p.tipo_de_comprobante, serie: p.serie, numero: p.numero, enlace: '', aceptada_por_sunat: ya, sunat_description: ya ? 'Aceptado (demostración)' : null, sunat_responsecode: ya ? '0' : null, codigo_hash: 'DEMOSTRACION' };
    guardados.set(clave, r);
    return responder({ ...r });
  };
}
export const NEGOCIO_DEMO = { proveedor: 'nubefact', ruc: '20000000001', razon_social: 'Negocio de demostración', nombre_comercial: '', direccion: 'Dirección de ejemplo 123', ubigeo: '150101', departamento: 'Lima', provincia: 'Lima', distrito: 'Lima',
  establecimiento: '0000', regimen: 'mype', serie_boleta: 'B001', serie_factura: 'F001', serie_nc_boleta: 'BC01', serie_nc_factura: 'FC01', ultimos: {} };
/** Solo Nubefact está "conectado": al elegir otro proveedor se ve qué claves faltan. */
export const secretoDemo = (n) => (n.startsWith('NUBEFACT_') ? 'demo' : '');
