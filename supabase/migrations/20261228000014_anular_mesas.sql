-- Comandas Frutoping · 14: el administrador anula una mesa completa, esté abierta o cobrada.
-- Se va con lo que alguien pagó aparte, y también si la caja de esa venta ya cerró: sale de las ventas,
-- pero el cierre guardado no cambia (es lo que se contó ese día).

create or replace function public.anular_comanda(p_id bigint, p_motivo text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := private.escribir('admin');
  v_motivo text := private.motivo(p_motivo);
  v_ids bigint[];
begin
  perform private.exigir(exists (select 1 from public.comandas where id = p_id), 'Esa comanda no existe.');
  v_ids := array(select id from public.comandas where (id = p_id or parte_de = p_id) and estado <> 'anulada');
  perform private.exigir(cardinality(v_ids) > 0, 'Esa comanda ya estaba anulada.');
  perform private.devolver(array(select id from public.items where comanda_id = any (v_ids)));
  update public.items set estado = 'anulado', anulado_por = yo, motivo = v_motivo, dia_anulado = private.hoy()
  where comanda_id = any (v_ids) and estado <> 'anulado';
  update public.comandas set estado = 'anulada', anulado_por = yo, motivo = v_motivo, pide_cuenta = false where id = any (v_ids);
end $$;

-- La advertencia de la pantalla necesita saber si esa plata ya se contó en un cierre.
create or replace function public.ver_comanda(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare r jsonb;
begin
  perform private.permitir('mesero', 'caja', 'admin');
  r := private.comanda(p_id);
  perform private.exigir(r is not null, 'Esa comanda no existe.');
  return r || jsonb_build_object('caja_cerrada', exists (select 1 from public.comandas c join public.cajas k on k.id = c.caja_id
    where (c.id = p_id or c.parte_de = p_id) and c.estado = 'pagada' and k.cerrada_en is not null));
end $$;
