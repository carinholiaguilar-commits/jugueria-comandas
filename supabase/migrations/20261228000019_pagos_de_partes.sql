-- Comandas Frutoping · 19: lo que alguien pagó aparte dice con qué lo pagó, para filtrar el historial por efectivo, Yape o Plin.

do $m$
declare v text := pg_get_functiondef('private.comanda(bigint)'::regprocedure);
  busca text := '''total'', s.total, ''cobrado_en'', s.cobrado_en,';
begin
  if position(busca in v) = 0 then raise exception 'No se encontró el texto esperado en comanda'; end if;
  execute replace(v, busca, busca || '
        ''pagos'', (select coalesce(jsonb_agg(jsonb_build_object(''metodo'', g.metodo, ''monto'', g.monto) order by g.id), ''[]'') from public.pagos g where g.comanda_id = s.id),');
end $m$;
