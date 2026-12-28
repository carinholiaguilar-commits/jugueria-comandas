-- Comandas Frutoping · 13: secciones solo para el personal (Porciones, Envases) y Maxifrutas con frutas a elegir.

-- interna: la ve y la vende el personal, pero no sale en la carta virtual del cliente.
alter table public.categorias add column interna boolean not null default false;
update public.categorias set interna = true where id = (select p.categoria_id from public.config k join public.productos p on p.id = k.taper_id);

-- Un grupo de opciones puede pedir un mínimo y un máximo, y ser de un solo producto en vez de toda la sección.
alter table public.grupos add column minimo int not null default 0 check (minimo >= 0);
alter table public.grupos add column maximo int check (maximo >= 1);
alter table public.productos add column grupo_id bigint references public.grupos (id);

insert into public.categorias (nombre, orden, forma, color, icono, interna)
select 'Porciones', (select max(orden) + 1 from public.categorias), 'plato', '#f6e6ac', '🍚', true
where not exists (select 1 from public.categorias where lower(nombre) = 'porciones');

insert into public.productos (categoria_id, nombre, descripcion, precio, colores, foto)
select c.id, v.nombre, '', 300, v.colores, v.foto
from public.categorias c cross join (values
  (1, 'Porción de tacacho', '#c98d3f', 'p79'), (2, 'Porción de huevo frito', '#f6cf45', 'p80'),
  (3, 'Porción de arroz', '#f3eee2', 'p81'), (4, 'Porción de maduro', '#d98a2b', 'p82')) as v (n, nombre, colores, foto)
where lower(c.nombre) = 'porciones' order by v.n;

insert into public.grupos (nombre, tipo, minimo, maximo) values ('Frutas', 'varias', 1, 4);
insert into public.opciones (grupo_id, nombre)
select g.id, v.nombre from public.grupos g cross join (values
  (1, 'Fresa'), (2, 'Mango'), (3, 'Plátano'), (4, 'Arándano'), (5, 'Piña'), (6, 'Papaya'), (7, 'Maracuyá'), (8, 'Guanábana')) as v (n, nombre)
where g.nombre = 'Frutas' order by v.n;

-- Maxifrutas es un jugo: estaba en Desayunos.
update public.productos set grupo_id = (select id from public.grupos where nombre = 'Frutas'), precio = 1500,
  categoria_id = (select id from public.categorias where nombre = 'Jugos'),
  descripcion = case when descripcion = '' then 'Elige hasta 4 frutas' else descripcion end,
  foto = case when foto = 'p77' then 'p83' else foto end
where nombre = 'Maxifrutas';

create or replace function public.carta_publica() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'negocio', (select negocio from public.config),
    'categorias', coalesce(jsonb_agg(jsonb_build_object('nombre', c.nombre, 'color', c.color, 'icono', c.icono, 'jarras', c.jarras, 'productos', c.productos) order by c.orden, c.id), '[]'))
  from (select c.*, (select jsonb_agg(jsonb_build_object('nombre', p.nombre, 'descripcion', p.descripcion, 'precio', p.precio,
      'disponible', private.hay(p), 'foto', p.foto) order by p.id)
      from public.productos p where p.categoria_id = c.id and p.activo
        and p.id is distinct from (select taper_id from public.config)) as productos from public.categorias c) c
  where c.activo and not c.interna and c.productos is not null
$$;

do $m$
declare v text; f record;
begin
  for f in select * from (values
    -- Al pedir valen los grupos de la sección y el del producto, con su mínimo y su máximo.
    ('public.enviar_pedido(jsonb)', 'from public.categoria_grupos v join public.grupos g on g.id = v.grupo_id', 'from public.grupos g'),
    ('public.enviar_pedido(jsonb)', 'where v.categoria_id = v_prod.categoria_id and g.tipo = ''una'' group by', 'where g.tipo = ''una'' and (g.id = v_prod.grupo_id or g.id in (select grupo_id from public.categoria_grupos where categoria_id = v_prod.categoria_id)) group by'),
    ('public.enviar_pedido(jsonb)', 'join public.categoria_grupos v on v.grupo_id = g.id and v.categoria_id = v_prod.categoria_id', ''),
    ('public.enviar_pedido(jsonb)', 'where o.activo) o', 'where o.activo and (g.id = v_prod.grupo_id or g.id in (select grupo_id from public.categoria_grupos where categoria_id = v_prod.categoria_id))) o'),
    ('public.enviar_pedido(jsonb)', '    select v_prod.precio + coalesce(sum(o.precio), 0),', '    for v_grupo in
      select g.nombre, g.minimo, g.maximo, (select count(*) from public.opciones o where o.grupo_id = g.id and o.activo and o.id = any (v_ids)) as elegidas
      from public.grupos g where g.id = v_prod.grupo_id
    loop
      perform private.exigir(v_grupo.elegidas >= v_grupo.minimo, v_prod.nombre || '': elige al menos '' || v_grupo.minimo || '' en '' || v_grupo.nombre || ''.'');
      perform private.exigir(v_grupo.elegidas <= coalesce(v_grupo.maximo, v_grupo.elegidas), v_prod.nombre || '': elige hasta '' || v_grupo.maximo || '' en '' || v_grupo.nombre || ''.'');
    end loop;

    select v_prod.precio + coalesce(sum(o.precio), 0),'),
    ('public.guardar_categoria(jsonb)', 'color, jarras, taper, activo)', 'color, jarras, taper, interna, activo)'),
    ('public.guardar_categoria(jsonb)', 'coalesce((p ->> ''taper'')::boolean, false),', 'coalesce((p ->> ''taper'')::boolean, false), coalesce((p ->> ''interna'')::boolean, false),'),
    ('public.guardar_categoria(jsonb)', 'taper = coalesce((p ->> ''taper'')::boolean, taper),', 'taper = coalesce((p ->> ''taper'')::boolean, taper), interna = coalesce((p ->> ''interna'')::boolean, interna),')
  ) as x (firma, busca, pone) loop
    v := pg_get_functiondef(f.firma::regprocedure);
    if position(f.busca in v) = 0 then raise exception 'No se encontró el texto esperado en %: %', f.firma, f.busca; end if;
    execute replace(v, f.busca, f.pone);
  end loop;
end $m$;
