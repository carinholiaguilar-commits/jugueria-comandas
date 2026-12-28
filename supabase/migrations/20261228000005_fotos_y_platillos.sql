-- Comandas Frutoping · 5: fotos que sube el administrador y platillos nuevos.

-- Las fotos se ven sin sesión (la carta es pública), pero solo el administrador puede subirlas.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 1048576, array['image/jpeg'])
on conflict (id) do nothing;

create policy "el administrador sube fotos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and name ~ '^f-[0-9a-f-]{36}\.jpg$' and (select private.rol_actual()) = 'admin');

-- Platillos que pidió la dueña. Si ya hay uno con ese nombre en la sección, no se repite.
insert into public.productos (categoria_id, nombre, descripcion, precio, colores, foto)
select c.id, v.nombre, v.descripcion, v.precio, v.colores, v.foto
from (values
  (1, 'Desayunos', 'Juane de yuca con paiche', '', 1000, '#e3c766,#6f9a3a', 'p74'),
  (2, 'Desayunos', 'Tortilla de verdura', '', 1000, '#e8b84a,#6f9a3a', 'p75'),
  (3, 'Desayunos', 'Omelette de huevo', '', 1000, '#f3cf5a', 'p76'),
  (4, 'Desayunos', 'Maxifrutas', '', 1500, '#e2344b,#f6cf45,#f47b3a', 'p77'),
  (5, 'Sándwich', 'Keke', '', 300, '#c98d4b', 'p60')
) as v (n, categoria, nombre, descripcion, precio, colores, foto)
join public.categorias c on c.nombre = v.categoria
where not exists (select 1 from public.productos p where p.categoria_id = c.id and lower(p.nombre) = lower(v.nombre))
order by v.n;
