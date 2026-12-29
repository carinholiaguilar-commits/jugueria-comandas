-- Comandas Frutoping · 20: al cerrar la caja se cuenta todo: efectivo (con la caja chica), Yape y Plin.
-- esperado y contado pasan a ser el total de los tres; conteo guarda el detalle. Los cierres anteriores (solo efectivo) quedan con conteo vacío.

alter table public.cajas add column conteo jsonb;

drop function public.cerrar_caja(int);
create function public.cerrar_caja(p_contado int, p_yape int default null, p_plin int default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare yo uuid := private.escribir('caja', 'admin'); k jsonb; v_conteo jsonb; v_esperado int; v_contado int;
begin
  k := private.caja();
  perform private.exigir(k is not null, 'La caja ya está cerrada.');
  perform private.exigir(p_contado between 0 and 30000000 and coalesce(p_yape, 0) between 0 and 30000000 and coalesce(p_plin, 0) between 0 and 30000000, 'Monto no válido.');
  if p_yape is null and p_plin is null then -- una pantalla sin actualizar solo manda el efectivo
    v_esperado := (k ->> 'esperado')::int;
    v_contado := p_contado;
  else
    v_conteo := jsonb_build_array(
      jsonb_build_object('metodo', 'efectivo', 'esperado', (k ->> 'esperado')::int, 'contado', p_contado),
      jsonb_build_object('metodo', 'yape', 'esperado', coalesce((k -> 'por_metodo' ->> 'yape')::int, 0), 'contado', coalesce(p_yape, 0)),
      jsonb_build_object('metodo', 'plin', 'esperado', coalesce((k -> 'por_metodo' ->> 'plin')::int, 0), 'contado', coalesce(p_plin, 0)));
    select sum((x ->> 'esperado')::int), sum((x ->> 'contado')::int) into v_esperado, v_contado from jsonb_array_elements(v_conteo) x;
  end if;
  update public.cajas set cerrada_por = yo, cerrada_en = now(), esperado = v_esperado, contado = v_contado, conteo = v_conteo where id = (k ->> 'id')::bigint;
  return jsonb_build_object('esperado', v_esperado, 'contado', v_contado, 'diferencia', v_contado - v_esperado, 'conteo', v_conteo);
end $$;
revoke all on function public.cerrar_caja(int, int, int) from public, anon, authenticated;
grant execute on function public.cerrar_caja(int, int, int) to authenticated;

do $m$
declare v text := pg_get_functiondef('public.reporte(date,date)'::regprocedure); busca text := 'k.esperado, k.contado, u.nombre';
begin
  if position(busca in v) = 0 then raise exception 'No se encontró el texto esperado en reporte'; end if;
  execute replace(v, busca, 'k.esperado, k.contado, k.conteo, u.nombre');
end $m$;
