-- Comandas Frutoping · 7: lo ya pagado no aparece en Mesas, así que cocina también puede marcarlo entregado.

create or replace function public.avanzar_items(p_ids bigint[], p_estado text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_desde text[]; v_mal text; yo uuid;
begin
  if p_estado in ('preparando', 'listo') then yo := private.escribir('cocina', 'admin');
  elsif p_estado = 'entregado' then yo := private.escribir('mesero', 'caja', 'cocina', 'admin');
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
