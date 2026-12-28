-- Comandas Frutoping · 15: un producto ya enviado de una mesa puede pasar a "para llevar" (o volver a "comer aquí").
-- Los tapers se ajustan solos: uno por plato para llevar, contando los que ya se pusieron a mano.
-- p_de es la cantidad que se veía en pantalla: si otro la cambió, o se reintenta por el wifi, no se aplica dos veces.
-- Devuelve cuántos tapers se agregaron (o se quitaron, en negativo).

create function public.cambiar_llevar(p_id bigint, p_llevar boolean, p_cantidad int, p_de int) returns int
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := private.escribir('mesero', 'caja', 'admin');
  v_item public.items;
  v_taper public.productos;
  v_platos int;
  v_tapers int;
  v_n int;
  v_quita int;
  v_id bigint;
  x record;
begin
  select * into v_item from public.items where id = p_id;
  perform private.exigir(v_item.id is not null, 'Ese producto no existe.');
  perform private.exigir(exists (select 1 from public.comandas where id = v_item.comanda_id and estado = 'abierta'), 'La comanda ya se cerró.');
  perform private.exigir(exists (select 1 from public.comandas where id = v_item.comanda_id and mesa is not null), 'En la barra todo es para llevar.');
  perform private.exigir(p_llevar is not null and v_item.estado <> 'anulado' and v_item.llevar <> p_llevar and v_item.cantidad = p_de, 'El pedido cambió. Revísalo otra vez.');
  perform private.exigir(coalesce(p_cantidad, 0) between 1 and v_item.cantidad, 'Cantidad no válida.');
  select p.* into v_taper from public.productos p join public.config k on k.taper_id = p.id;
  perform private.exigir(v_item.producto_id is distinct from v_taper.id, 'El taper siempre es para llevar.');

  if p_cantidad = v_item.cantidad then
    update public.items set llevar = p_llevar where id = p_id;
  else
    update public.items set cantidad = cantidad - p_cantidad where id = p_id;
    insert into public.items (comanda_id, tanda, usuario_id, llevar, producto_id, nombre, precio, cantidad, opciones, nota, estado, enviado_en, listo_en, listo_por, entregado_en, entregado_por)
    select comanda_id, tanda, usuario_id, p_llevar, producto_id, nombre, precio, p_cantidad, opciones, nota, estado, enviado_en, listo_en, listo_por, entregado_en, entregado_por
    from public.items where id = p_id;
  end if;

  if v_taper.id is null or not exists (select 1 from public.productos p join public.categorias c on c.id = p.categoria_id where p.id = v_item.producto_id and c.taper) then
    return 0;
  end if;
  select coalesce(sum(i.cantidad) filter (where i.producto_id <> v_taper.id and i.llevar and c.taper), 0),
    coalesce(sum(i.cantidad) filter (where i.producto_id = v_taper.id), 0)
  into v_platos, v_tapers
  from public.items i join public.productos p on p.id = i.producto_id join public.categorias c on c.id = p.categoria_id
  where i.comanda_id = v_item.comanda_id and i.estado <> 'anulado';

  if p_llevar then
    v_n := least(p_cantidad, v_platos - v_tapers);
    if v_n <= 0 or not v_taper.activo or v_taper.precio <= 0 or not private.hay(v_taper) then return 0; end if;
    if private.quedan(v_taper) is not null then
      perform private.exigir(v_n <= v_taper.quedan, 'Solo quedan ' || v_taper.quedan || ' tapers.');
      update public.productos set quedan = quedan - v_n where id = v_taper.id;
    end if;
    -- Si el plato ya se sirvió, el taper lo da el mozo: no vuelve a Cocina.
    insert into public.items (comanda_id, tanda, usuario_id, llevar, producto_id, nombre, precio, cantidad, estado, entregado_en, entregado_por)
    select v_item.comanda_id, v_item.tanda, yo, true, v_taper.id, v_taper.nombre, v_taper.precio, v_n,
      case when s then 'entregado' else 'pendiente' end, case when s then now() end, case when s then yo end
    from (select v_item.estado in ('listo', 'entregado') as s) y;
    return v_n;
  end if;

  v_n := greatest(0, least(p_cantidad, v_tapers - v_platos));
  v_quita := v_n;
  for x in select id, cantidad from public.items where comanda_id = v_item.comanda_id and producto_id = v_taper.id and estado <> 'anulado'
    order by (tanda = v_item.tanda) desc, id desc loop
    exit when v_quita = 0;
    v_id := x.id;
    if x.cantidad > v_quita then
      update public.items set cantidad = cantidad - v_quita where id = x.id;
      insert into public.items (comanda_id, tanda, usuario_id, llevar, producto_id, nombre, precio, cantidad, opciones, nota, estado, enviado_en, listo_en, listo_por, entregado_en, entregado_por)
      select comanda_id, tanda, usuario_id, llevar, producto_id, nombre, precio, v_quita, opciones, nota, estado, enviado_en, listo_en, listo_por, entregado_en, entregado_por
      from public.items where id = x.id returning id into v_id;
    end if;
    perform private.devolver(array[v_id]);
    update public.items set estado = 'anulado', anulado_por = yo, motivo = 'Ya no es para llevar', dia_anulado = private.hoy() where id = v_id;
    v_quita := v_quita - least(v_quita, x.cantidad);
  end loop;
  return -v_n;
end $$;

revoke all on function public.cambiar_llevar(bigint, boolean, int, int) from public, anon, authenticated;
grant execute on function public.cambiar_llevar(bigint, boolean, int, int) to authenticated;
