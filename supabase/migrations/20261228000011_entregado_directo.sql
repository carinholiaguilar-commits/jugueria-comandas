-- Comandas Frutoping · 11: cocina marca "Entregado" y ahí termina; nadie confirma después.
-- p_estado 'listo' = salió ahora: queda entregado y cuenta para la demora de cocina.
-- p_estado 'entregado' = ponerse al día con lo ya servido: no cuenta para la demora.

create or replace function public.avanzar_items(p_ids bigint[], p_estado text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_desde text[]; v_mal text; yo uuid; v_estado text := case p_estado when 'listo' then 'entregado' else p_estado end;
begin
  if p_estado in ('preparando', 'listo') then yo := private.escribir('mesero', 'cocina', 'admin');
  elsif p_estado = 'entregado' then yo := private.escribir('mesero', 'caja', 'cocina', 'admin');
  else perform private.exigir(false, 'Estado no válido.');
  end if;
  v_desde := case v_estado
    when 'preparando' then array['pendiente', 'listo', 'entregado'] -- desde "entregado" es deshacer
    else array['pendiente', 'preparando', 'listo'] end;
  -- Si ya está en ese estado, otra pantalla se adelantó: no es un error.
  select nombre into v_mal from public.items where id = any (p_ids) and estado <> v_estado and not estado = any (v_desde) limit 1;
  perform private.exigir(v_mal is null, coalesce(v_mal, '') || ' cambió de estado. Revisa la pantalla.');
  update public.items set estado = v_estado,
    listo_en = case p_estado when 'listo' then now() when 'entregado' then listo_en end,
    listo_por = case p_estado when 'listo' then yo when 'entregado' then listo_por end,
    entregado_en = case v_estado when 'entregado' then now() end,
    entregado_por = case v_estado when 'entregado' then yo end
  where id = any (p_ids) and estado <> v_estado;
end $$;

-- Lo que había salido y esperaba confirmación queda entregado, con la hora y la persona que lo marcó.
update public.items set estado = 'entregado', entregado_en = listo_en, entregado_por = listo_por where estado = 'listo';
