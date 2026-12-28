# Facturación electrónica

Al cobrar, caja elige **ticket**, **boleta** o **factura**. El comprobante se guarda en la base y una función del servidor lo manda al proveedor, que lo firma y lo envía a SUNAT. La web nunca habla con el proveedor ni ve sus claves.

## Qué funciona con cada proveedor

| Proveedor | Estado | Secretos en Supabase |
|---|---|---|
| **Nubefact** | Conector completo, hecho con su manual JSON 3.1 | `NUBEFACT_RUTA`, `NUBEFACT_TOKEN` |
| **Factus** | Conector hecho con la guía "Factus + Supabase" | `FACTUS_URL`, `FACTUS_TOKEN` (y `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` si el túnel usa Cloudflare Access) |
| **Inkafact u otro** | Falta su manual de API: no está publicado. Mientras tanto hay un formato propio (abajo) | `FACTURADOR_URL`, `FACTURADOR_TOKEN` |

Ninguno se ha probado todavía contra el proveedor real. Empieza siempre con su cuenta de pruebas.

## Activarla

0. En `public/js/base.js`, cambia `FACTURACION_LISTA` a `true` y sube el cambio: mientras tanto las pantallas dicen "Próximamente".
1. **SQL Editor:** ejecuta `supabase/migrations/20261227000004_facturacion.sql` después de las otras tres.
2. **Edge Functions:** crea `comprobante` con sus tres archivos (`index.ts`, `emitir.js`, `conectores.js`) y *Verify JWT* **apagado**: la función revisa el rol.
3. **Edge Functions → Secrets:** pon los secretos de tu proveedor. Nunca en el código ni en un chat.
4. En el sistema, como administrador: **Inicio → Facturación**. Elige el proveedor y llena RUC, series y régimen. Si ya emitías con otro sistema, pon el último número usado en cada serie.
5. Con la cuenta de pruebas, emite una boleta, una factura y una nota de crédito, y míralas en el portal del proveedor.
6. Opcional: crea la función `consulta-documento` y el secreto `DECOLECTA_TOKEN` para llenar el nombre con el DNI o RUC. Sin ella se escribe a mano.

Mientras falten los secretos, los comprobantes quedan guardados en **Comprobantes → Por resolver**, sin gastar número, para enviarlos después.

## Lo que tiene que confirmar tu contador

- **Régimen de IGV.** General 18 %. Restaurante MYPE con la tasa especial: 10.5 % en 2026 y 15 % desde el 1 de enero de 2027 (el sistema cambia solo por fecha; desde 2028 vuelve a 18 %). Exonerado, si aplica la Ley de la Amazonía. En el Nuevo RUS no se pueden emitir facturas.
- **Series** autorizadas y último número usado.

El precio de la carta ya incluye el IGV: se separa por dentro y el total nunca cambia.

## Reglas

- El número se asigna una sola vez, justo antes de enviar. Reintentar usa el mismo.
- Si la red se corta, queda "No sabemos si llegó". Con Nubefact, al reintentar primero se pregunta si ya lo tiene. Con los demás se pide revisar en su portal.
- Lo emitido no se edita ni se borra: se anula con una nota de crédito por el total (solo el administrador). Recién después se puede anular la venta en Caja.
- Una boleta de más de S/ 700 pide documento y nombre.
- Fuera de esta versión: guías de remisión, detracción, crédito o cuotas, exportación, dólares, notas de crédito parciales y notas de débito.

## Agregar un proveedor

Todo lo propio de un proveedor está en `supabase/functions/comprobante/conectores.js`. Para sumar uno con su manual: escribe ahí su conector (`secretos`, `emitir` y, si puede, `consultar`), agrega su nombre al `check` de `facturacion.proveedor` en la migración 4, a `NOMBRES` en `emitir.js` y a `PROVEEDORES` en `public/js/comprobantes.js`. La base, las pantallas y el flujo no cambian.

### Formato propio ("Inkafact u otro")

Sirve para poner un intermediario que traduzca a cualquier API. Se envía `POST FACTURADOR_URL` con `Authorization: Bearer FACTURADOR_TOKEN` y `{ emisor, comprobante }` (ver `formatoOtro`; importes en soles, tipos y documentos con los códigos de SUNAT). Debe responder:

```json
{ "aceptado": true, "sunat": "enviado", "mensaje": "", "hash": "", "qr": "", "pdf_url": "", "xml_url": "" }
```

`aceptado: false` con `mensaje` significa que no se emitió y hay que corregirlo. Cualquier otra respuesta queda "en duda".
