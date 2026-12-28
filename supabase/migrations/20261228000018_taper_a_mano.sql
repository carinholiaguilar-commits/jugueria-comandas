-- Comandas Frutoping · 18: el taper se agrega a mano, con un botón, porque no todo lo que es para llevar lo usa.
-- categorias.taper queda apagado en todas las secciones: encendido, la web y cambiar_llevar lo sumarían solos.

alter table public.categorias alter column taper set default false;
update public.categorias set taper = false where taper;

do $m$
declare v text := pg_get_functiondef('public.guardar_categoria(jsonb)'::regprocedure);
begin
  if position('coalesce((p ->> ''taper'')::boolean, true)' in v) = 0 then raise exception 'No se encontró el texto esperado en guardar_categoria'; end if;
  execute replace(v, 'coalesce((p ->> ''taper'')::boolean, true)', 'coalesce((p ->> ''taper'')::boolean, false)');
end $m$;
