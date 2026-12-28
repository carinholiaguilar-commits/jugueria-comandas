-- Comandas Frutoping · 12: el taper es del personal; el cliente no lo ve en la carta virtual.
-- "Envases" desaparece sola de la carta pública porque una sección sin productos no se muestra.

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
  where c.activo and c.productos is not null
$$;
