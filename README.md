# Frutoping & café · Comandas y carta virtual

Web estática (sin framework) en **Cloudflare Pages** + base, login y tiempo real en **Supabase**.

| Quién | Qué hace |
|---|---|
| **Mozo** | Entra siempre a la carta, busca o elige, arma el pedido y lo envía a una mesa nueva, a una abierta o para llevar; entrega y pide la cuenta. También ve Cocina y puede marcar lo que sale |
| **Cocina** | Recibe los pedidos al instante, ordenados por espera; marca lo que sale y lo agotado |
| **Caja** | Abre y cierra caja, cobra todo o por separado (efectivo, Yape, Plin o mixto), calcula el vuelto, registra gastos, descarga el ticket en PDF |
| **Administrador** | Todo lo anterior + ventas por día, semana, mes, año o de fecha a fecha, también marca en cocina, productos con foto, precios, personal de trabajo, anulaciones y QR |
| **Cliente** | Escanea el QR y ve la carta en `/carta`, siempre con los precios del momento |

## Puesta en marcha

### 1. Supabase
1. Crea el proyecto (región São Paulo, la más cercana a Perú).
2. **SQL Editor:** ejecuta en orden los archivos de `supabase/migrations/`.
3. **Authentication → Sign In / Providers:** desactiva *Allow new users to sign up*. Las cuentas las crea solo el administrador.
4. **Authentication → Users → Add user:** crea la cuenta del dueño con su correo (marca *Auto Confirm User*).
5. **SQL Editor:** dale el rol de administrador:
   ```sql
   select private.hacer_admin('correo-del-dueno@ejemplo.com', 'Nombre');
   ```
6. **Edge Functions:** crea una función llamada `equipo` con el contenido de `supabase/functions/equipo/index.ts` y **apaga** *Verify JWT* (la función revisa ella misma que quien llama sea administrador). No necesita secretos. Sirve para crear cuentas del equipo y cambiar contraseñas.
7. **Project Settings → API Keys:** copia la URL y la clave **publishable** en `public/js/config.js`. Esa clave es pública. La `secret` y la `service_role` no van nunca en el repositorio.

### 2. GitHub
El repositorio es **público**: nunca subas claves secretas, y ten en cuenta que cualquiera puede ver el código. Desde esta carpeta, la primera vez:
```
git init -b main
git add .
git commit -m "Comandas y carta virtual de Frutoping"
git remote add origin https://github.com/carinholiaguilar-commits/jugueria-comandas.git
git push -u origin main
```

### 3. Cloudflare Pages
Workers & Pages → Create → Pages → Connect to Git.
- Framework preset: **None**
- Build command: *(vacío)*
- Build output directory: **`public`**

**Mantener activa la base:** el plan gratuito de Supabase pausa los proyectos sin uso. El Worker de `cloudflare/mantener-activo.js` lee la carta cada 4 horas para evitarlo; los pasos están al inicio de ese archivo.

### 4. Boletas y facturas (cuando quieras)
El sistema funciona sin esto. Los pasos y qué falta de cada proveedor están en [docs/facturacion.md](docs/facturacion.md).

### 5. QR
Entra como administrador → **Carta QR**. Pon la dirección **definitiva** antes de imprimir: si después cambia el dominio, los QR impresos dejan de funcionar.

## Cómo está hecho

```
public/               lo único que se publica
  carta.html/.css     carta virtual (js/carta.js)
  index.html          sistema (js/app.js y una pantalla por archivo)
  marca.css, js/marca.js, img/, fuentes/   identidad de Frutoping
  _headers            cabeceras de seguridad de Cloudflare
supabase/migrations/  1 tablas y seguridad · 2 reglas del negocio · 3 carta del afiche · 4 facturación · 5 fotos y platillos · 6 ventas por periodo · 7 cocina entrega lo pagado · 8 mozos marcan en cocina · 9 historial · 10 taper · 11 entregado directo · 12 taper interno · 13 porciones y Maxifrutas · 14 anular mesas · 15 cambiar a para llevar · 16 taper para todo · 17 caja chica · 18 taper a mano · 19 con qué se pagó cada parte · 20 cierre con todo lo cobrado
supabase/functions/   equipo: cuentas y contraseñas · comprobante: envía a SUNAT por tu proveedor · consulta-documento: busca DNI y RUC
```

- **Seguridad:** RLS en todas las tablas y ninguna se puede leer directo. La web solo llama a funciones SQL que revisan el rol. Sin sesión solo responde `carta_publica`.
- **Dinero:** en céntimos enteros (S/ 7.50 = 750). Los precios se congelan al pedir.
- **Tiempo real:** cada operación mueve la tabla `pulso`; las pantallas la escuchan y vuelven a consultar. Si Realtime falla, consultan cada 20 segundos.
- **Wifi inestable:** si un envío queda en duda se puede reintentar sin duplicar el pedido. Sin internet no se pueden tomar pedidos.

- **Mesas:** no hay mesas fijas. Existen mientras tienen una comanda abierta y desaparecen de Mesas al cobrar y pasan a Historial (administrador y caja); si algo pagado aún no sale, sigue en Cocina. Cada envío guarda quién lo tomó, y quién lo marcó entregado en Cocina; nadie confirma después.
- **Agotados:** "hoy" vence solo a las 3 a. m. de Lima, sin tareas programadas; "indefinido" dura hasta que alguien lo reactive. Cada día se pide revisar la carta hasta que cocina, caja o el administrador lo confirme.
- **Quedan pocos:** se marca cuántos quedan; cada pedido descuenta solo y al llegar a cero queda agotado. Vale por el día.
- **Jarras:** los jugos se venden solo por jarra, de un tamaño, al precio del afiche. Los refrescos tienen precio único. Se cambia por sección en Productos → Secciones.
- **Taper:** se agrega a mano con el botón "Agregar taper" cuando algo es para llevar, a su precio de la carta. Solo lo ve el personal, no sale en la carta virtual. Lo que no es de una mesa es de la barra.
- **Anular una mesa:** solo el administrador, desde Mesas, Historial o Caja, aunque ya esté cobrada. Pide motivo, se resta de las ventas y de la caja, y queda registrada como anulada.
- **Carta física:** en Carta QR, un PDF A4 con la carta del momento, listo para imprimir. La letra se ajusta sola para que entre en una hoja por los dos lados.
- **Caja chica:** al abrir la caja ya viene puesto el sencillo del día (S/ 150). Se cambia en Ajustes. Al cerrar se cuenta todo: efectivo con la caja chica, Yape y Plin.
- **Secciones internas:** Porciones y Envases las usa el personal y no salen en la carta virtual. Se marca en Productos → Secciones.
- **Maxifrutas:** precio único, de 1 a 4 frutas. Las frutas se agregan o quitan en Productos → Opciones → Frutas.
- **Cobro por separado:** lo que paga una persona pasa a una comanda propia, ya cobrada y enlazada a la mesa; el resto queda con su total nuevo. Reintentar no cobra dos veces.
- **Eliminar:** nunca borra historia; saca del sistema y se puede restaurar.
- **Inactividad:** a los 5 minutos sin uso, la pantalla del mozo vuelve a la carta sin perder lo que estaba marcando.
- **Pedido a medio marcar:** se guarda en el aparato (`localStorage`, por usuario, 12 horas). Recargar o cerrar la página no lo borra; si se cerró a mitad del envío, se reenvía sin duplicar.
- **Fotos:** `public/img/carta/pNN.webp`, generadas con IA (Google Flow). Las que toma o sube el administrador van al bucket `fotos` de Supabase Storage con nombre `f-…`. Sin foto se muestra un dibujo.

## Límites de esta versión
- La facturación está hecha pero oculta: dice "Próximamente". Se enciende con `FACTURACION_LISTA` en `public/js/base.js`. **Todavía no se probó con un proveedor real ni con SUNAT**. El ticket es un documento interno.
- No controla inventario de insumos ni acepta pedidos del cliente desde el QR: el QR es solo para ver la carta.
- El plan gratuito de Supabase no incluye copias de seguridad automáticas.

Tipografías Lobster y Montserrat: licencia SIL OFL.
