-- Comandas Frutoping · 16: todo lo que es para llevar lleva taper, no solo los desayunos.
-- Las secciones nuevas también. Solo queda fuera la del propio taper (Envases).

alter table public.categorias alter column taper set default true;
update public.categorias set taper = id is distinct from (select p.categoria_id from public.config k join public.productos p on p.id = k.taper_id);

do $m$
declare v text := pg_get_functiondef('public.guardar_categoria(jsonb)'::regprocedure);
begin
  if position('coalesce((p ->> ''taper'')::boolean, false)' in v) = 0 then raise exception 'No se encontró el texto esperado en guardar_categoria'; end if;
  execute replace(v, 'coalesce((p ->> ''taper'')::boolean, false)', 'coalesce((p ->> ''taper'')::boolean, true)');
end $m$;
