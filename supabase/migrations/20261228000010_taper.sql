-- Comandas Frutoping · 10: taper para llevar.
-- El taper es un producto más (se le cambia el precio o la foto como a cualquiera). config.taper_id dice cuál es
-- y categorias.taper qué secciones lo llevan: la web agrega uno por cada plato para llevar.

alter table public.categorias add column taper boolean not null default false;
alter table public.config add column taper_id bigint references public.productos (id);

update public.categorias set taper = true where nombre = 'Desayunos';

insert into public.categorias (nombre, orden, forma, color, icono)
select 'Envases', (select coalesce(max(orden), 0) + 1 from public.categorias), 'plato', '#e5d5c5', '🥡'
where not exists (select 1 from public.categorias where lower(nombre) = 'envases');

with nuevo as (
  insert into public.productos (categoria_id, nombre, descripcion, precio, colores, foto)
  select id, 'Taper', 'Para llevar', 100, '#d9e2e4', 'p78' from public.categorias where lower(nombre) = 'envases'
  returning id)
update public.config set taper_id = (select id from nuevo);

-- La carta avisa qué secciones llevan taper, y al editar una sección se puede cambiar.
do $m$
declare v text; f record;
begin
  for f in select * from (values
    ('public.carta()', '''jarras'', c.jarras, ''grupos''', '''jarras'', c.jarras, ''taper'', c.taper, ''grupos'''),
    ('public.guardar_categoria(jsonb)', 'icono, color, jarras, activo)', 'icono, color, jarras, taper, activo)'),
    ('public.guardar_categoria(jsonb)', '(p ->> ''jarras'')::boolean, (p ->> ''activo'')::boolean)', '(p ->> ''jarras'')::boolean, coalesce((p ->> ''taper'')::boolean, false), (p ->> ''activo'')::boolean)'),
    ('public.guardar_categoria(jsonb)', 'jarras = (p ->> ''jarras'')::boolean,', 'jarras = (p ->> ''jarras'')::boolean, taper = coalesce((p ->> ''taper'')::boolean, taper),')
  ) as x (firma, busca, pone) loop
    v := pg_get_functiondef(f.firma::regprocedure);
    if position(f.busca in v) = 0 then raise exception 'No se encontró el texto esperado en %', f.firma; end if;
    execute replace(v, f.busca, f.pone);
  end loop;
end $m$;
