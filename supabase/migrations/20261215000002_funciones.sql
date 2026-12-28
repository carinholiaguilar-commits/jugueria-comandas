-- Comandas Frutoping · 2 de 4: reglas del negocio.
-- La web solo puede llamar a estas funciones. Cada una revisa el rol antes de hacer nada.

create function private.exigir(condicion boolean, mensaje text) returns void
language plpgsql set search_path = ''
as $$ begin if condicion is not true then raise exception '%', mensaje using errcode = 'P0001'; end if; end $$;

create function private.hoy() returns date
language sql stable set search_path = ''
as $$ select (now() at time zone 'America/Lima')::date $$;

-- El día de trabajo empieza a las 3 a. m.: a esa hora vuelve a estar disponible lo que se agotó "por hoy".
create function private.dia_trabajo() returns date
language sql stable set search_path = ''
as $$ select ((now() at time zone 'America/Lima') - interval '3 hours')::date $$;

-- Cuántos quedan hoy; vacío = sin límite. El límite de ayer ya no cuenta.
create function private.quedan(p public.productos) returns int
language sql stable set search_path = ''
as $$ select case when p.quedan_dia = private.dia_trabajo() then p.quedan end $$;

create function private.hay(p public.productos) returns boolean
language sql stable set search_path = ''
as $$ select (p.agotado_hasta is null or p.agotado_hasta <= now()) and coalesce(private.quedan(p), 1) > 0 $$;

-- "ayer": venció en el último reinicio; es lo primero que hay que preguntar al abrir.
create function private.producto(p public.productos) returns jsonb
language sql stable set search_path = ''
as $$ select to_jsonb(p) - 'agotado_hasta' - 'quedan_dia' || jsonb_build_object('disponible', private.hay(p), 'quedan', private.quedan(p),
  'agotado', case when private.hay(p) then null when coalesce(p.agotado_hasta = 'infinity', false) then 'indefinido' else 'hoy' end,
  'ayer', coalesce(p.agotado_hasta = (private.dia_trabajo() + time '03:00') at time zone 'America/Lima', false)
    or coalesce(p.quedan = 0 and p.quedan_dia = private.dia_trabajo() - 1, false)) $$;

-- Revisa el rol. Devuelve quién llama.
create function private.permitir(variadic roles text[]) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare r text := private.rol_actual();
begin
  perform private.exigir(r is not null, 'Tu usuario no tiene acceso. Habla con el administrador.');
  perform private.exigir(r = any (roles), 'Tu usuario no tiene permiso para eso.');
  return auth.uid();
end $$;

-- Igual que permitir(), y además pone en fila las escrituras: dos celulares no se pisan.
create function private.escribir(variadic roles text[]) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare yo uuid := private.permitir(variadic roles);
begin
  perform pg_advisory_xact_lock(726354);
  return yo;
end $$;

create function private.motivo(p text) returns text
language plpgsql set search_path = ''
as $$
begin
  perform private.exigir(coalesce(trim(p), '') <> '', 'Escribe el motivo.');
  perform private.exigir(char_length(trim(p)) <= 100, 'El motivo admite hasta 100 caracteres.');
  return trim(p);
end $$;

create function private.comanda(p_id bigint) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'numero', c.numero, 'mesa', c.mesa, 'cliente', c.cliente, 'estado', c.estado,
    'pide_cuenta', c.pide_cuenta, 'usuario', u.nombre, 'creado', c.creado, 'cajero', k.nombre, 'cobrado_en', c.cobrado_en,
    'recibido', c.recibido, 'motivo', c.motivo, 'parte_de', c.parte_de,
    -- Lo que otras personas de la mesa ya pagaron por separado.
    'partes', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'numero', s.numero, 'total', s.total, 'cobrado_en', s.cobrado_en,
        'items', (select jsonb_agg(jsonb_build_object('nombre', i.nombre, 'jarra', cat.jarras, 'cantidad', i.cantidad) order by i.id)
          from public.items i join public.productos p on p.id = i.producto_id join public.categorias cat on cat.id = p.categoria_id where i.comanda_id = s.id)) order by s.id), '[]')
      from public.comandas s where s.parte_de = c.id and s.estado = 'pagada'),
    'total', coalesce(c.total, (select sum(i.precio * i.cantidad) from public.items i where i.comanda_id = c.id and i.estado <> 'anulado'), 0),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'tanda', i.tanda, 'nombre', i.nombre, 'categoria', cat.nombre, 'color', cat.color, 'jarra', cat.jarras,
        'precio', i.precio, 'cantidad', i.cantidad, 'opciones', i.opciones, 'nota', i.nota, 'llevar', i.llevar, 'estado', i.estado, 'foto', p.foto,
        'enviado_en', i.enviado_en, 'usuario', q.nombre, 'listo_en', i.listo_en, 'listo_por', l.nombre, 'entregado_en', i.entregado_en, 'entregado_por', e.nombre,
        'anulado_por', a.nombre, 'motivo', i.motivo) order by i.id), '[]')
      from public.items i join public.productos p on p.id = i.producto_id join public.categorias cat on cat.id = p.categoria_id
      join public.perfiles q on q.id = i.usuario_id left join public.perfiles l on l.id = i.listo_por
      left join public.perfiles e on e.id = i.entregado_por left join public.perfiles a on a.id = i.anulado_por
      where i.comanda_id = c.id),
    'pagos', (select coalesce(jsonb_agg(jsonb_build_object('metodo', g.metodo, 'monto', g.monto) order by g.id), '[]')
      from public.pagos g where g.comanda_id = c.id))
  from public.comandas c
  join public.perfiles u on u.id = c.usuario_id
  left join public.perfiles k on k.id = c.cobrado_por
  where c.id = p_id
$$;

-- ---------- Consultas ----------

create function public.yo() returns jsonb
language sql stable security definer set search_path = ''
as $$ select jsonb_build_object('id', id, 'nombre', nombre, 'rol', rol) from public.perfiles where id = auth.uid() and activo $$;

create function public.carta() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.permitir('mesero', 'cocina', 'caja', 'admin');
  return jsonb_build_object(
    'categorias', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'forma', c.forma, 'color', c.color, 'icono', c.icono, 'jarras', c.jarras, 'grupos',
        (select coalesce(jsonb_agg(v.grupo_id order by v.grupo_id), '[]') from public.categoria_grupos v where v.categoria_id = c.id))
        order by c.orden, c.id), '[]') from public.categorias c where c.activo),
    'productos', (select coalesce(jsonb_agg(private.producto(p) order by p.id), '[]') from public.productos p join public.categorias c on c.id = p.categoria_id where p.activo and c.activo),
    'grupos', (select coalesce(jsonb_agg(to_jsonb(g) order by g.id), '[]') from public.grupos g),
    'opciones', (select coalesce(jsonb_agg(to_jsonb(o) order by o.id), '[]') from public.opciones o where o.activo));
end $$;

-- La carta virtual del QR: es lo único que se puede ver sin sesión.
create function public.carta_publica() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'negocio', (select negocio from public.config),
    'categorias', coalesce(jsonb_agg(jsonb_build_object('nombre', c.nombre, 'color', c.color, 'icono', c.icono, 'jarras', c.jarras, 'productos', c.productos) order by c.orden, c.id), '[]'))
  from (select c.*, (select jsonb_agg(jsonb_build_object('nombre', p.nombre, 'descripcion', p.descripcion, 'precio', p.precio,
      'disponible', private.hay(p), 'foto', p.foto) order by p.id)
      from public.productos p where p.categoria_id = c.id and p.activo) as productos from public.categorias c) c
  where c.activo and c.productos is not null
$$;

-- Todo lo que sigue vivo: lo no cobrado y lo ya cobrado que aún no se entrega.
create function public.tablero() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.permitir('mesero', 'cocina', 'caja', 'admin');
  return jsonb_build_object(
    'ahora', now(),
    -- Cambia cuando cambia la carta: la web solo la vuelve a descargar si hace falta.
    'carta_v', md5(coalesce((select string_agg(private.producto(p)::text, '|' order by p.id) from public.productos p), '')
      || coalesce((select string_agg(c::text, '|' order by c.id) from public.categorias c), '')
      || coalesce((select string_agg(v::text, '|' order by v.categoria_id, v.grupo_id) from public.categoria_grupos v), '')
      || coalesce((select string_agg(o::text, '|' order by o.id) from public.opciones o), '')),
    'config', (select to_jsonb(c) - 'id' - 'carta_revisada' from public.config c),
    'falta_revisar', (select carta_revisada is distinct from private.dia_trabajo() from public.config),
    'caja_abierta', exists (select 1 from public.cajas where cerrada_en is null),
    'factura', (select proveedor <> 'ninguno' from public.facturacion), -- tabla de la migración 4
    'comandas', (select coalesce(jsonb_agg(private.comanda(c.id) order by c.id), '[]') from public.comandas c
      where c.estado = 'abierta' or (c.estado = 'pagada' and exists
        (select 1 from public.items i where i.comanda_id = c.id and i.estado in ('pendiente', 'preparando', 'listo')))));
end $$;

create function public.ver_comanda(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare r jsonb;
begin
  perform private.permitir('mesero', 'caja', 'admin');
  r := private.comanda(p_id);
  perform private.exigir(r is not null, 'Esa comanda no existe.');
  return r;
end $$;

-- ---------- Salón y cocina ----------

-- p: { clave, comanda_id? | mesa? | cliente?, items: [{ producto_id, cantidad, opciones: [id], nota?, llevar? }] }
-- Con comanda_id agrega una tanda a la mesa que ya existe. Con mesa crea la mesa. Sin ninguna, es para llevar.
create function public.enviar_pedido(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := private.escribir('mesero', 'caja', 'admin');
  v_clave uuid := (p ->> 'clave')::uuid;
  v_mesa text := nullif(regexp_replace(trim(coalesce(p ->> 'mesa', '')), '\s+', ' ', 'g'), '');
  v_comanda bigint;
  v_tanda int;
  v_linea jsonb;
  v_prod public.productos;
  v_ids bigint[];
  v_grupo record;
  v_precio int;
  v_ops jsonb;
  v_cant int;
  v_jarras boolean;
begin
  perform private.exigir(v_clave is not null, 'Falta la clave del envío.');
  select comanda_id into v_comanda from public.envios where clave = v_clave;
  if found then return private.comanda(v_comanda); end if;

  perform private.exigir(jsonb_typeof(p -> 'items') = 'array' and jsonb_array_length(p -> 'items') between 1 and 100, 'El pedido está vacío.');

  if p ->> 'comanda_id' is not null then
    select id into v_comanda from public.comandas where id = (p ->> 'comanda_id')::bigint and estado = 'abierta';
    perform private.exigir(v_comanda is not null, 'Esa comanda ya se cerró. Abre una nueva.');
  elsif v_mesa is not null then
    if v_mesa ~ '^0*[0-9]{1,3}$' then v_mesa := 'Mesa ' || v_mesa::int; end if; -- "3" y "Mesa 3" son la misma
    perform private.exigir(char_length(v_mesa) <= 30, 'El nombre de la mesa admite hasta 30 caracteres.');
    perform private.exigir(not exists (select 1 from public.comandas where lower(mesa) = lower(v_mesa) and estado = 'abierta'),
      v_mesa || ' ya está abierta. Elígela en la lista de mesas.');
  end if;

  if v_comanda is null then
    insert into public.comandas (dia, numero, mesa, cliente, usuario_id)
    values (private.hoy(), (select coalesce(max(numero), 0) + 1 from public.comandas where dia = private.hoy()),
      v_mesa, left(trim(coalesce(p ->> 'cliente', '')), 40), yo)
    returning id into v_comanda;
  end if;
  select coalesce(max(tanda), 0) + 1 into v_tanda from public.items where comanda_id = v_comanda;

  for v_linea in select * from jsonb_array_elements(p -> 'items') loop
    select * into v_prod from public.productos where id = (v_linea ->> 'producto_id')::bigint and activo;
    select jarras into v_jarras from public.categorias where id = v_prod.categoria_id and activo;
    perform private.exigir(v_jarras is not null, 'Un producto ya no está en la carta.');
    perform private.exigir(private.hay(v_prod), v_prod.nombre || ' está agotado.');
    perform private.exigir(v_prod.precio > 0, v_prod.nombre || ' todavía no tiene precio.');
    v_cant := (v_linea ->> 'cantidad')::int;
    perform private.exigir(v_cant between 1 and 50, 'La cantidad debe estar entre 1 y 50.');
    if private.quedan(v_prod) is not null then
      perform private.exigir(v_cant <= v_prod.quedan, 'De ' || v_prod.nombre || ' solo queda para ' || v_prod.quedan || case when v_jarras then ' jarras.' else '.' end);
      update public.productos set quedan = quedan - v_cant where id = v_prod.id;
    end if;
    select coalesce(array_agg(distinct x::bigint), '{}') into v_ids
      from jsonb_array_elements_text(coalesce(v_linea -> 'opciones', '[]')) x;

    -- En los grupos de "elige una" tiene que venir exactamente una.
    for v_grupo in
      select g.nombre, count(*) filter (where o.id = any (v_ids)) as elegidas
      from public.categoria_grupos v join public.grupos g on g.id = v.grupo_id
      join public.opciones o on o.grupo_id = g.id and o.activo
      where v.categoria_id = v_prod.categoria_id and g.tipo = 'una' group by g.id, g.nombre order by g.id
    loop
      perform private.exigir(v_grupo.elegidas = 1, v_prod.nombre || ': elige una opción en ' || v_grupo.nombre || '.');
    end loop;

    select v_prod.precio + coalesce(sum(o.precio), 0),
      coalesce(jsonb_agg(jsonb_build_object('nombre', o.nombre, 'habitual', o.habitual) order by o.grupo_id, o.id), '[]')
    into v_precio, v_ops
    from (select o.id, o.grupo_id, o.nombre, o.precio,
        g.tipo = 'una' and o.id = min(o.id) over (partition by o.grupo_id) as habitual
      from public.opciones o join public.grupos g on g.id = o.grupo_id
      join public.categoria_grupos v on v.grupo_id = g.id and v.categoria_id = v_prod.categoria_id
      where o.activo) o
    where o.id = any (v_ids);
    perform private.exigir(jsonb_array_length(v_ops) = cardinality(v_ids), v_prod.nombre || ': una opción ya no está disponible.');

    insert into public.items (comanda_id, tanda, usuario_id, llevar, producto_id, nombre, precio, cantidad, opciones, nota)
    values (v_comanda, v_tanda, yo, v_mesa is null and (p ->> 'comanda_id') is null or coalesce((v_linea ->> 'llevar')::boolean, false), v_prod.id, v_prod.nombre, v_precio, v_cant, v_ops, left(trim(coalesce(v_linea ->> 'nota', '')), 140));
  end loop;

  update public.comandas set pide_cuenta = false where id = v_comanda and pide_cuenta;
  insert into public.envios values (v_clave, v_comanda);
  return private.comanda(v_comanda);
end $$;

create function public.avanzar_items(p_ids bigint[], p_estado text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_desde text[]; v_mal text; yo uuid;
begin
  if p_estado in ('preparando', 'listo') then yo := private.escribir('cocina', 'admin');
  elsif p_estado = 'entregado' then yo := private.escribir('mesero', 'caja', 'admin');
  else perform private.exigir(false, 'Estado no válido.');
  end if;
  v_desde := case p_estado
    when 'preparando' then array['pendiente', 'listo'] -- desde "listo" es deshacer
    when 'listo' then array['pendiente', 'preparando']
    else array['listo'] end;
  -- Si ya está en ese estado, otra pantalla se adelantó: no es un error.
  select nombre into v_mal from public.items where id = any (p_ids) and estado <> p_estado and not estado = any (v_desde) limit 1;
  perform private.exigir(v_mal is null, coalesce(v_mal, '') || ' cambió de estado. Revisa la pantalla.');
  update public.items set estado = p_estado,
    listo_en = case p_estado when 'listo' then now() when 'entregado' then listo_en end,
    listo_por = case p_estado when 'listo' then yo when 'entregado' then listo_por end,
    entregado_en = case p_estado when 'entregado' then now() end,
    entregado_por = case p_estado when 'entregado' then yo end
  where id = any (p_ids) and estado <> p_estado;
end $$;

-- p_estado: 'hay' (con p_quedan: solo hay para esa cantidad), 'hoy' (vuelve solo a las 3 a. m.) o 'indefinido' (hasta que alguien lo reactive).
create function public.marcar_agotado(p_id bigint, p_estado text, p_quedan int default null) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.escribir('cocina', 'caja', 'admin');
  perform private.exigir(p_estado in ('hay', 'hoy', 'indefinido'), 'Estado no válido.');
  perform private.exigir(p_quedan is null or (p_estado = 'hay' and p_quedan between 1 and 999), 'Escribe cuántos quedan, de 1 a 999.');
  update public.productos set agotado_hasta = case p_estado
    when 'hoy' then (private.dia_trabajo() + 1 + time '03:00') at time zone 'America/Lima'
    when 'indefinido' then 'infinity'::timestamptz end,
    quedan = p_quedan, quedan_dia = case when p_quedan is not null then private.dia_trabajo() end where id = p_id;
end $$;

-- Alguien ya preguntó en cocina qué sale hoy: se quita el aviso en todas las pantallas.
create function public.confirmar_carta() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.escribir('cocina', 'caja', 'admin');
  update public.config set carta_revisada = private.dia_trabajo() where id = 1;
end $$;

create function public.pedir_cuenta(p_id bigint) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.escribir('mesero', 'caja', 'admin');
  update public.comandas set pide_cuenta = true where id = p_id and estado = 'abierta';
  if not found then perform private.exigir(false, 'Esa comanda ya se cerró.'); end if;
end $$;

-- Lo anulado que cocina no llegó a empezar vuelve a "quedan N".
create function private.devolver(p_items bigint[]) returns void
language sql security definer set search_path = ''
as $$
  update public.productos p set quedan = p.quedan + x.n
  from (select producto_id, sum(cantidad)::int as n from public.items where id = any (p_items) and estado = 'pendiente' group by producto_id) x
  where p.id = x.producto_id and p.quedan_dia = private.dia_trabajo()
$$;

create function public.anular_item(p_id bigint, p_motivo text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := private.escribir('mesero', 'caja', 'admin');
  v_motivo text := private.motivo(p_motivo);
  v_item public.items;
begin
  select * into v_item from public.items where id = p_id;
  perform private.exigir(v_item.id is not null, 'Ese producto no existe.');
  perform private.exigir(exists (select 1 from public.comandas where id = v_item.comanda_id and estado = 'abierta'), 'La comanda ya se cerró.');
  perform private.exigir(v_item.estado <> 'anulado', 'Ese producto ya estaba anulado.');
  perform private.exigir(v_item.estado = 'pendiente' or private.rol_actual() = 'admin', 'Cocina ya lo empezó: solo el administrador puede anularlo.');
  perform private.devolver(array[p_id]);
  update public.items set estado = 'anulado', anulado_por = yo, motivo = v_motivo, dia_anulado = private.hoy() where id = p_id;
  -- Si no quedó nada, la comanda se anula sola y la mesa se libera.
  update public.comandas c set estado = 'anulada', anulado_por = yo, motivo = v_motivo
  where c.id = v_item.comanda_id and not exists (select 1 from public.items i where i.comanda_id = c.id and i.estado <> 'anulado');
end $$;

-- Solo administrador. Si ya se cobró, su caja debe seguir abierta para poder devolver el dinero.
create function public.anular_comanda(p_id bigint, p_motivo text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := private.escribir('admin');
  v_motivo text := private.motivo(p_motivo);
  c public.comandas;
begin
  select * into c from public.comandas where id = p_id;
  perform private.exigir(c.id is not null, 'Esa comanda no existe.');
  perform private.exigir(c.estado <> 'anulada', 'Esa comanda ya estaba anulada.');
  perform private.exigir(c.estado = 'abierta' or exists (select 1 from public.cajas where id = c.caja_id and cerrada_en is null),
    'La caja de esa venta ya se cerró: no se puede anular.');
  perform private.devolver(array(select id from public.items where comanda_id = p_id));
  update public.items set estado = 'anulado', anulado_por = yo, motivo = v_motivo, dia_anulado = private.hoy()
  where comanda_id = p_id and estado <> 'anulado';
  update public.comandas set estado = 'anulada', anulado_por = yo, motivo = v_motivo where id = p_id;
end $$;

-- ---------- Caja ----------

-- p_total es el total que veía el cajero: si el mesero agregó algo mientras tanto, no se cobra de menos.
create function public.cobrar(p_id bigint, p_total int, p_pagos jsonb, p_recibido int default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := private.escribir('caja', 'admin');
  v_total int;
  v_caja bigint;
  v_efectivo int;
begin
  perform private.exigir(exists (select 1 from public.comandas where id = p_id and estado = 'abierta'), 'Esta comanda ya fue cobrada o anulada.');
  select id into v_caja from public.cajas where cerrada_en is null;
  perform private.exigir(v_caja is not null, 'Primero abre la caja.');
  select coalesce(sum(precio * cantidad), 0) into v_total from public.items where comanda_id = p_id and estado <> 'anulado';
  perform private.exigir(p_total = v_total, 'La comanda cambió mientras cobrabas. Revisa el nuevo total.');
  perform private.exigir(jsonb_typeof(p_pagos) = 'array', 'Pagos no válidos.');
  insert into public.pagos (comanda_id, metodo, monto)
    select p_id, x ->> 'metodo', (x ->> 'monto')::int from jsonb_array_elements(p_pagos) x;
  perform private.exigir((select coalesce(sum(monto), 0) from public.pagos where comanda_id = p_id) = v_total, 'Los pagos no suman el total.');
  select monto into v_efectivo from public.pagos where comanda_id = p_id and metodo = 'efectivo';
  perform private.exigir(v_efectivo is null or coalesce(p_recibido, v_efectivo) >= v_efectivo, 'El efectivo recibido no alcanza.');
  update public.comandas set estado = 'pagada', total = v_total, caja_id = v_caja, cobrado_por = yo, cobrado_en = now(),
    dia_cobro = private.hoy(), recibido = case when v_efectivo is not null then coalesce(p_recibido, v_efectivo) end, pide_cuenta = false
  where id = p_id;
  return private.comanda(p_id);
end $$;

-- Una persona de la mesa paga solo lo suyo. p_items: [{ id, cantidad }].
-- Lo pagado pasa a una comanda propia, ya cobrada; en la mesa queda el resto, con su total nuevo.
create function public.cobrar_parte(p_clave uuid, p_id bigint, p_items jsonb, p_total int, p_pagos jsonb, p_recibido int default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c public.comandas;
  v_nueva bigint;
  x record;
begin
  perform private.escribir('caja', 'admin');
  perform private.exigir(p_clave is not null, 'Falta la clave del cobro.');
  select comanda_id into v_nueva from public.envios where clave = p_clave;
  if found then return private.comanda(v_nueva); end if; -- el wifi falló y se reintentó: ya estaba cobrado

  select * into c from public.comandas where id = p_id and estado = 'abierta';
  perform private.exigir(c.id is not null, 'Esta comanda ya fue cobrada o anulada.');
  perform private.exigir(jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0, 'Elige qué productos paga.');
  perform private.exigir((select count(distinct y ->> 'id') = count(*) from jsonb_array_elements(p_items) y), 'Un producto está repetido.');
  perform private.exigir(not exists (
    select 1 from jsonb_array_elements(p_items) y
    left join public.items i on i.id = (y ->> 'id')::bigint and i.comanda_id = p_id and i.estado <> 'anulado'
    where i.id is null or coalesce((y ->> 'cantidad')::int, 0) not between 1 and i.cantidad), 'La comanda cambió mientras cobrabas. Elige otra vez.');

  -- Si eligió todo lo que quedaba, es el cobro normal.
  if not exists (select 1 from public.items i left join jsonb_array_elements(p_items) y on (y ->> 'id')::bigint = i.id
      where i.comanda_id = p_id and i.estado <> 'anulado' and i.cantidad > coalesce((y ->> 'cantidad')::int, 0)) then
    insert into public.envios values (p_clave, p_id);
    return public.cobrar(p_id, p_total, p_pagos, p_recibido);
  end if;

  insert into public.comandas (dia, numero, cliente, usuario_id, creado, parte_de)
  values (private.hoy(), (select coalesce(max(numero), 0) + 1 from public.comandas where dia = private.hoy()), c.cliente, c.usuario_id, c.creado, p_id)
  returning id into v_nueva;
  for x in select i.id, i.cantidad, (y ->> 'cantidad')::int as paga from jsonb_array_elements(p_items) y join public.items i on i.id = (y ->> 'id')::bigint order by i.id loop
    if x.paga = x.cantidad then
      update public.items set comanda_id = v_nueva where id = x.id;
    else
      update public.items set cantidad = cantidad - x.paga where id = x.id;
      insert into public.items (comanda_id, tanda, usuario_id, llevar, producto_id, nombre, precio, cantidad, opciones, nota, estado, enviado_en, listo_en, listo_por, entregado_en, entregado_por)
      select v_nueva, tanda, usuario_id, llevar, producto_id, nombre, precio, x.paga, opciones, nota, estado, enviado_en, listo_en, listo_por, entregado_en, entregado_por
      from public.items where id = x.id;
    end if;
  end loop;
  insert into public.envios values (p_clave, v_nueva);
  perform public.cobrar(v_nueva, p_total, p_pagos, p_recibido);
  update public.comandas set mesa = c.mesa where id = v_nueva; -- recién ahora: solo puede haber una abierta por mesa
  return private.comanda(v_nueva);
end $$;

create function private.caja() returns jsonb
language sql stable security definer set search_path = ''
as $$
  with k as (select * from public.cajas where cerrada_en is null),
  pag as (select g.metodo, sum(g.monto)::int as monto from public.pagos g join public.comandas c on c.id = g.comanda_id
    join k on k.id = c.caja_id where c.estado = 'pagada' group by g.metodo),
  mov as (select coalesce(sum(m.monto) filter (where m.tipo = 'ingreso'), 0)::int as ingresos,
    coalesce(sum(m.monto) filter (where m.tipo = 'gasto'), 0)::int as gastos from public.movimientos m join k on k.id = m.caja_id)
  select jsonb_build_object('id', k.id, 'usuario', u.nombre, 'abierta_en', k.abierta_en, 'inicial', k.inicial,
    'ingresos', mov.ingresos, 'gastos', mov.gastos,
    'por_metodo', (select coalesce(jsonb_object_agg(metodo, monto), '{}') from pag),
    'esperado', k.inicial + coalesce((select monto from pag where metodo = 'efectivo'), 0) + mov.ingresos - mov.gastos,
    'movimientos', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'tipo', m.tipo, 'monto', m.monto, 'motivo', m.motivo,
        'creado', m.creado, 'usuario', q.nombre) order by m.id desc), '[]')
      from public.movimientos m join public.perfiles q on q.id = m.usuario_id where m.caja_id = k.id),
    'ventas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'numero', c.numero, 'mesa', c.mesa, 'cliente', c.cliente,
        'estado', c.estado, 'total', c.total, 'cobrado_en', c.cobrado_en, 'parte', c.parte_de is not null,
        'metodos', (select string_agg(g.metodo, ' + ' order by g.id) from public.pagos g where g.comanda_id = c.id)) order by c.cobrado_en desc), '[]')
      from public.comandas c where c.caja_id = k.id))
  from k join public.perfiles u on u.id = k.abierta_por cross join mov
$$;

create function public.ver_caja() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$ begin perform private.permitir('caja', 'admin'); return private.caja(); end $$;

create function public.abrir_caja(p_inicial int) returns void
language plpgsql security definer set search_path = ''
as $$
declare yo uuid := private.escribir('caja', 'admin');
begin
  perform private.exigir(private.caja() is null, 'La caja ya está abierta.');
  perform private.exigir(p_inicial between 0 and 10000000, 'Monto no válido.');
  insert into public.cajas (abierta_por, inicial) values (yo, p_inicial);
end $$;

create function public.mover_caja(p_tipo text, p_monto int, p_motivo text) returns void
language plpgsql security definer set search_path = ''
as $$
declare yo uuid := private.escribir('caja', 'admin'); k jsonb;
begin
  k := private.caja();
  perform private.exigir(k is not null, 'La caja está cerrada.');
  perform private.exigir(p_tipo in ('ingreso', 'gasto'), 'Movimiento no válido.');
  perform private.exigir(p_monto between 1 and 10000000, 'El monto debe ser mayor a cero.');
  perform private.exigir(p_tipo = 'ingreso' or p_monto <= (k ->> 'esperado')::int, 'No hay tanto efectivo en la caja.');
  insert into public.movimientos (caja_id, usuario_id, tipo, monto, motivo)
  values ((k ->> 'id')::bigint, yo, p_tipo, p_monto, private.motivo(p_motivo));
end $$;

create function public.cerrar_caja(p_contado int) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare yo uuid := private.escribir('caja', 'admin'); k jsonb; v_esperado int;
begin
  k := private.caja();
  perform private.exigir(k is not null, 'La caja ya está cerrada.');
  perform private.exigir(p_contado between 0 and 100000000, 'Monto no válido.');
  v_esperado := (k ->> 'esperado')::int;
  update public.cajas set cerrada_por = yo, cerrada_en = now(), esperado = v_esperado, contado = p_contado where id = (k ->> 'id')::bigint;
  return jsonb_build_object('esperado', v_esperado, 'contado', p_contado, 'diferencia', p_contado - v_esperado);
end $$;

-- ---------- Administrador ----------

create function public.ver_admin() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.permitir('admin');
  return jsonb_build_object(
    'config', (select to_jsonb(c) - 'id' - 'carta_revisada' from public.config c),
    'usuarios', (select jsonb_agg(to_jsonb(u) order by u.activo desc, u.nombre) from public.perfiles u),
    'categorias', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('grupos',
        (select coalesce(jsonb_agg(v.grupo_id order by v.grupo_id), '[]') from public.categoria_grupos v where v.categoria_id = c.id)) order by c.orden, c.id), '[]') from public.categorias c),
    'productos', (select coalesce(jsonb_agg(private.producto(p) order by p.activo desc, p.id), '[]') from public.productos p),
    'grupos', (select coalesce(jsonb_agg(to_jsonb(g) order by g.id), '[]') from public.grupos g),
    'opciones', (select coalesce(jsonb_agg(to_jsonb(o) order by o.id), '[]') from public.opciones o));
end $$;

create function public.guardar_producto(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.escribir('admin');
  perform private.exigir(char_length(trim(p ->> 'nombre')) between 1 and 60, 'Escribe un nombre de hasta 60 caracteres.');
  perform private.exigir((p ->> 'precio')::int between 0 and 1000000, 'Precio no válido.');
  if p ->> 'id' is null then
    insert into public.productos (categoria_id, nombre, descripcion, precio, foto, colores, activo)
    values ((p ->> 'categoria_id')::bigint, trim(p ->> 'nombre'), trim(coalesce(p ->> 'descripcion', '')), (p ->> 'precio')::int,
      coalesce(p ->> 'foto', ''), p ->> 'colores', (p ->> 'activo')::boolean);
  else
    update public.productos set categoria_id = (p ->> 'categoria_id')::bigint, nombre = trim(p ->> 'nombre'),
      descripcion = trim(coalesce(p ->> 'descripcion', '')), precio = (p ->> 'precio')::int,
      foto = coalesce(p ->> 'foto', ''),
      colores = p ->> 'colores', activo = (p ->> 'activo')::boolean where id = (p ->> 'id')::bigint;
  end if;
end $$;

-- Varios precios de una vez. p: [{ id, precio }]
create function public.guardar_precios(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.escribir('admin');
  perform private.exigir(not exists (select 1 from jsonb_array_elements(p) x where ((x ->> 'precio')::int between 0 and 1000000) is not true), 'Precio no válido.');
  update public.productos q set precio = (x ->> 'precio')::int
  from jsonb_array_elements(p) x where q.id = (x ->> 'id')::bigint;
end $$;

-- p: { id?, nombre, icono, color, jarras, activo, grupos: [id] }
create function public.guardar_categoria(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_id bigint := (p ->> 'id')::bigint; v_nombre text := trim(coalesce(p ->> 'nombre', ''));
begin
  perform private.escribir('admin');
  perform private.exigir(char_length(v_nombre) between 1 and 30, 'Escribe un nombre de hasta 30 caracteres.');
  perform private.exigir(not exists (select 1 from public.categorias where lower(nombre) = lower(v_nombre) and id is distinct from v_id), 'Ya hay una sección con ese nombre.');
  if v_id is null then
    insert into public.categorias (nombre, orden, icono, color, jarras, activo)
    values (v_nombre, (select coalesce(max(orden), 0) + 1 from public.categorias), coalesce(p ->> 'icono', ''), p ->> 'color', (p ->> 'jarras')::boolean, (p ->> 'activo')::boolean)
    returning id into v_id;
  else
    update public.categorias set nombre = v_nombre, icono = coalesce(p ->> 'icono', ''), color = p ->> 'color',
      jarras = (p ->> 'jarras')::boolean, activo = (p ->> 'activo')::boolean where id = v_id;
  end if;
  delete from public.categoria_grupos where categoria_id = v_id;
  insert into public.categoria_grupos (categoria_id, grupo_id) select distinct v_id, g::bigint from jsonb_array_elements_text(p -> 'grupos') g;
end $$;

create function public.guardar_opcion(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.escribir('admin');
  perform private.exigir(char_length(trim(p ->> 'nombre')) between 1 and 40, 'Escribe un nombre de hasta 40 caracteres.');
  perform private.exigir((p ->> 'precio')::int between 0 and 1000000, 'Precio no válido.');
  if p ->> 'id' is null then
    insert into public.opciones (grupo_id, nombre, precio, activo)
    values ((p ->> 'grupo_id')::bigint, trim(p ->> 'nombre'), (p ->> 'precio')::int, (p ->> 'activo')::boolean);
  else
    update public.opciones set nombre = trim(p ->> 'nombre'), precio = (p ->> 'precio')::int, activo = (p ->> 'activo')::boolean
    where id = (p ->> 'id')::bigint;
  end if;
end $$;

create function public.guardar_perfil(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare yo uuid := private.escribir('admin'); v_id uuid := (p ->> 'id')::uuid;
begin
  perform private.exigir(char_length(trim(p ->> 'nombre')) between 1 and 40, 'Escribe un nombre de hasta 40 caracteres.');
  perform private.exigir(p ->> 'rol' in ('mesero', 'cocina', 'caja', 'admin'), 'Rol no válido.');
  perform private.exigir(v_id <> yo or ((p ->> 'activo')::boolean and p ->> 'rol' = 'admin'), 'No puedes quitarte a ti el acceso de administrador.');
  update public.perfiles set nombre = trim(p ->> 'nombre'), rol = p ->> 'rol', activo = (p ->> 'activo')::boolean where id = v_id;
end $$;

create function public.guardar_config(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.escribir('admin');
  perform private.exigir(char_length(trim(p ->> 'negocio')) between 1 and 40, 'Escribe un nombre de hasta 40 caracteres.');
  perform private.exigir((p ->> 'min_aviso')::int between 1 and 120 and (p ->> 'min_demora')::int between 2 and 180
    and (p ->> 'min_demora')::int > (p ->> 'min_aviso')::int, 'Los minutos del aviso rojo deben ser más que los del naranja.');
  update public.config set negocio = trim(p ->> 'negocio'), min_aviso = (p ->> 'min_aviso')::int, min_demora = (p ->> 'min_demora')::int where id = 1;
end $$;

create function public.reporte(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.permitir('admin');
  perform private.exigir(p_desde <= p_hasta, 'La fecha inicial debe ser anterior a la final.');
  return (
    with v as (select * from public.comandas where estado = 'pagada' and dia_cobro between p_desde and p_hasta),
    i as (select i.*, coalesce(v.parte_de, v.id) as venta from public.items i join v on v.id = i.comanda_id where i.estado <> 'anulado')
    select jsonb_build_object(
      'ventas', (select count(distinct coalesce(parte_de, id)) from v),
      'total', (select coalesce(sum(total), 0) from v),
      'minutos', (select round((avg(extract(epoch from listo_en - enviado_en)) / 60)::numeric, 1) from i where listo_en is not null),
      'metodos', (select coalesce(jsonb_agg(x order by x.monto desc), '[]') from
        (select g.metodo, sum(g.monto) as monto from public.pagos g join v on v.id = g.comanda_id group by g.metodo) x),
      'productos', (select coalesce(jsonb_agg(x order by x.cantidad desc, x.monto desc), '[]') from
        (select p.nombre, c.nombre as categoria, c.jarras as jarra, sum(i.cantidad) as cantidad, sum(i.cantidad * i.precio) as monto
          from i join public.productos p on p.id = i.producto_id join public.categorias c on c.id = p.categoria_id
          group by p.id, c.id order by 4 desc, 5 desc limit 15) x),
      'equipo', (select coalesce(jsonb_agg(x order by x.monto desc), '[]') from
        (select u.nombre, count(distinct i.venta) as ventas, sum(i.cantidad * i.precio) as monto from i join public.perfiles u on u.id = i.usuario_id group by u.id) x),
      'anulados', (select coalesce(jsonb_agg(x), '[]') from
        (select a.nombre, a.cantidad, a.cantidad * a.precio as monto, a.motivo, a.dia_anulado as dia, c.numero, u.nombre as usuario
          from public.items a join public.comandas c on c.id = a.comanda_id join public.perfiles u on u.id = a.anulado_por
          where a.dia_anulado between p_desde and p_hasta order by a.id desc limit 100) x),
      'cierres', (select coalesce(jsonb_agg(x), '[]') from
        (select k.cerrada_en, k.esperado, k.contado, u.nombre as usuario from public.cajas k join public.perfiles u on u.id = k.cerrada_por
          where (k.cerrada_en at time zone 'America/Lima')::date between p_desde and p_hasta order by k.id desc) x)));
end $$;

-- Convierte en administrador a una cuenta creada en Authentication > Users. Solo se usa desde el SQL Editor.
create function private.hacer_admin(p_correo text, p_nombre text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.exigir(exists (select 1 from auth.users where lower(email) = lower(p_correo)),
    'No hay ninguna cuenta con ese correo. Créala primero en Authentication > Users.');
  insert into public.perfiles (id, nombre, usuario, rol)
  select id, p_nombre, lower(email), 'admin' from auth.users where lower(email) = lower(p_correo)
  on conflict (id) do update set rol = 'admin', activo = true, nombre = excluded.nombre;
end $$;

-- ---------- Quién puede llamar qué ----------
-- Por defecto cualquiera puede ejecutar: se cierra todo y se abre solo a usuarios con sesión (cada función revisa el rol).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as firma, n.nspname as esquema
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'private' and p.proname <> 'rol_actual')
      or (n.nspname = 'public' and p.proname in ('yo', 'carta', 'tablero', 'ver_comanda', 'enviar_pedido',
        'avanzar_items', 'marcar_agotado', 'confirmar_carta', 'pedir_cuenta', 'anular_item', 'anular_comanda', 'cobrar', 'cobrar_parte', 'ver_caja', 'abrir_caja',
        'mover_caja', 'cerrar_caja', 'ver_admin', 'guardar_producto', 'guardar_precios', 'guardar_categoria', 'guardar_opcion', 'guardar_perfil', 'guardar_config', 'reporte'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.firma);
    if f.esquema = 'public' then execute format('grant execute on function %s to authenticated', f.firma); end if;
  end loop;
  revoke all on function public.carta_publica() from public;
  grant execute on function public.carta_publica() to anon, authenticated;
end $$;
