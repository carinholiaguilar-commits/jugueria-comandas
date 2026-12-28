-- Comandas Frutoping · 9: historial de mesas y pedidos para llevar ya cerrados en un día.
-- Lo que alguien pagó aparte sale dentro de su mesa ("partes"), no como otra visita.

create function public.historial(p_dia date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.permitir('caja', 'admin');
  return (select coalesce(jsonb_agg(private.comanda(c.id) order by coalesce(c.cobrado_en, c.creado) desc, c.id desc), '[]')
    from public.comandas c
    where c.parte_de is null and c.estado <> 'abierta'
      and (c.dia_cobro = p_dia or (c.dia_cobro is null and c.dia = p_dia)));
end $$;

revoke all on function public.historial(date) from public, anon, authenticated;
grant execute on function public.historial(date) to authenticated;
