-- Comandas Frutoping · 3 de 4: carta, copiadas del afiche. Se edita en la pestaña Carta del administrador.

insert into public.categorias (nombre, orden, forma, color, icono) values
  ('Jugos', 1, 'vaso', '#cfe3c8', '🍍'), ('Refrescos', 2, 'vaso', '#cbdfee', '🥤'), ('Calientes', 3, 'vaso', '#e6d6c8', '☕'),
  ('Desayunos', 4, 'plato', '#f9dbc3', '🍳'), ('Sándwich', 5, 'plato', '#dde7bd', '🥪'), ('Hamburguesas', 6, 'plato', '#f4cdca', '🍔'),
  ('Frappes', 7, 'vaso', '#ddd2ed', '🧋'), ('Domingos y feriados', 8, 'plato', '#f6e6ac', '🍲');

insert into public.productos (categoria_id, nombre, descripcion, precio, colores, foto)
select c.id, v.nombre, v.descripcion, v.precio, v.colores, 'p' || lpad(v.n::text, 2, '0')
from (values
  (1, 'Jugos', 'Piña', '', 500, '#f6cf45'),
  (2, 'Jugos', 'Extracto de piña', '', 800, '#f2bd1d'),
  (3, 'Jugos', 'Papaya', '', 500, '#f47b3a'),
  (4, 'Jugos', 'Surtido', '', 600, '#f47b3a,#f6cf45,#e2344b'),
  (5, 'Jugos', 'Papaya con tuna', '', 600, '#f47b3a,#b9c95b'),
  (6, 'Jugos', 'Papaya con leche', '', 800, '#f47b3a,#fff3e2'),
  (7, 'Jugos', 'Papaya con piña', '', 800, '#f47b3a,#f6cf45'),
  (8, 'Jugos', 'Papaya, plátano y leche', '', 800, '#f47b3a,#f3e2a0,#fff3e2'),
  (9, 'Jugos', 'Plátano con leche', '', 800, '#f3e2a0,#fff3e2'),
  (10, 'Jugos', 'Fresa', '', 800, '#e2344b'),
  (11, 'Jugos', 'Fresa con leche', '', 1000, '#e2344b,#f8b4bd'),
  (12, 'Jugos', 'Guanábana', '', 1000, '#f4f1e0'),
  (13, 'Jugos', 'Mango con leche', '', 1000, '#f9a21b,#fff3e2'),
  (14, 'Jugos', 'Mango con maracuyá', '', 1000, '#f9a21b,#f2c230'),
  (15, 'Jugos', 'Arándano', '', 1000, '#4c3a8c'),
  (16, 'Jugos', 'Especial de frutas', '', 1000, '#e2344b,#f9a21b,#f3e2a0'),
  (17, 'Jugos', 'Especial de malta', '', 1000, '#8a4b22,#d99a55,#f3e2a0'),
  (18, 'Jugos', 'Ensalada de frutas', '', 800, '#e2344b,#f6cf45,#7fb548'),
  (19, 'Jugos', 'Naranja', '', 500, '#fb8b1e'),
  (20, 'Jugos', 'Sandía', '', 500, '#ee4256'),
  (21, 'Refrescos', 'Piña', '', 200, '#f6cf45'),
  (22, 'Refrescos', 'Maracuyá', '', 200, '#f2c230'),
  (23, 'Refrescos', 'Cocona', '', 200, '#f0a03a'),
  (24, 'Refrescos', 'Mazato', '', 200, '#f3ead2'),
  (25, 'Calientes', 'Café', '', 300, '#4b2a18'),
  (26, 'Calientes', 'Café con leche', '', 400, '#4b2a18,#c99a6c'),
  (27, 'Calientes', 'Milo con leche', '', 400, '#7a4526,#f3e2cf'),
  (28, 'Calientes', 'Infusión de canela y clavo', '', 200, '#b4622a'),
  (29, 'Calientes', 'Infusión de manzanilla', '', 200, '#ecc94b'),
  (30, 'Calientes', 'Infusión de anís', '', 200, '#c9a24a'),
  (31, 'Calientes', 'Infusión de coca', '', 200, '#8fa84a'),
  (32, 'Calientes', 'Leche pura', '', 500, '#fdf8ee'),
  (33, 'Desayunos', 'Chicharrón', '', 1000, '#b5652b'),
  (34, 'Desayunos', 'Tripitas con tacacho', '', 1000, '#c98b4b'),
  (35, 'Desayunos', 'Pango maparate', '', 1000, '#d8c07a'),
  (36, 'Desayunos', 'Pango palometa', '', 1200, '#d8c07a'),
  (37, 'Desayunos', 'Pango paiche', '', 1500, '#d8c07a'),
  (38, 'Desayunos', 'Tacacho con cecina', '', 1000, '#d9a441,#9b3b22'),
  (39, 'Desayunos', 'Tacacho con chorizo', '', 1000, '#d9a441,#b8321f'),
  (40, 'Desayunos', 'Tacacho con cecina y chorizo', '', 1000, '#d9a441,#9b3b22,#b8321f'),
  (41, 'Desayunos', 'Chicharrón + tamal + refresco', '', 1300, '#b5652b,#efcf6a'),
  (42, 'Desayunos', 'Chicharrón + jumal + refresco', '', 1300, '#b5652b,#e6b84f'),
  (43, 'Desayunos', 'Pechuga', 'Tacacho, plátano frito', 700, '#e0a95c'),
  (44, 'Desayunos', 'Tilapia frita con tacacho', '', 1000, '#c98b4b,#d9a441'),
  (45, 'Desayunos', 'Caucau', '', 600, '#eac33f'),
  (46, 'Desayunos', 'Mollejitas', 'Tacacho, plátano', 600, '#8f4a2a'),
  (47, 'Desayunos', 'Arroz chaufa', '', 700, '#cf9a4a'),
  (48, 'Desayunos', 'Tacacho con 1 huevo', '', 500, '#d9a441,#fff3c9'),
  (49, 'Desayunos', 'Tacacho con juane', '', 500, '#d9a441,#6f9a3a'),
  (50, 'Desayunos', 'Juane con 1 huevo', '', 500, '#6f9a3a,#fff3c9'),
  (51, 'Desayunos', 'Tamal con 1 huevo', '', 500, '#efcf6a,#fff3c9'),
  (52, 'Desayunos', 'Tamal', '', 300, '#efcf6a'),
  (53, 'Desayunos', 'Juane', '', 300, '#6f9a3a'),
  (54, 'Desayunos', 'Humita con queso', '', 400, '#f3dc8a'),
  (55, 'Sándwich', 'Pollo', '', 300, '#e9cf9c'),
  (56, 'Sándwich', 'Huevo', '', 300, '#f8d04f'),
  (57, 'Sándwich', 'Queso', '', 300, '#f7c531'),
  (58, 'Sándwich', 'Choripán', '', 500, '#b8321f'),
  (59, 'Sándwich', 'Salchipán', '', 500, '#d9694a'),
  (60, 'Sándwich', 'Keke', '', 300, '#c98d4b'),
  (61, 'Sándwich', 'Quesadillas Rapiditas', 'Jamón, queso, huevo y pollo', 500, '#f0c070'),
  (62, 'Hamburguesas', 'Pollo', '', 600, '#e0a95c,#8fbf4f,#e9b86a'),
  (63, 'Hamburguesas', 'Carne', '', 700, '#6d3a20,#8fbf4f,#e9b86a'),
  (64, 'Frappes', 'Fresa', 'Fresa, leche, hielo, azúcar', 700, '#f07c8c'),
  (65, 'Frappes', 'Arándanos', 'Arándanos, leche, hielo, azúcar', 700, '#8a63b8'),
  (66, 'Frappes', 'Oreo', 'Galletas, leche, hielo, azúcar', 700, '#7b6458'),
  (67, 'Frappes', 'Fresa con crema y trozos de keke', '', 800, '#f07c8c,#fff6ea'),
  (68, 'Frappes', 'Arándanos con crema y trozos de keke', '', 800, '#8a63b8,#fff6ea'),
  (69, 'Frappes', 'Oreo con crema y trozos de keke', '', 800, '#7b6458,#fff6ea'),
  (70, 'Frappes', 'Mango con crema y trozos de keke', '', 800, '#f9a21b,#fff6ea'),
  (71, 'Frappes', 'Piña con crema y trozos de keke', '', 800, '#f6cf45,#fff6ea'),
  -- El afiche no trae el precio: quedan en 0 y no se pueden vender hasta que el administrador lo ponga.
  (72, 'Domingos y feriados', 'Caldo de gallina', '', 0, '#e8c768'),
  (73, 'Domingos y feriados', 'Inchicapi de gallina', '', 0, '#c9a35a')
) as v (n, categoria, nombre, descripcion, precio, colores)
join public.categorias c on c.nombre = v.categoria
order by v.n;

-- Preferencias para cocina. Ninguna cuesta extra; "Extras" queda vacío para que el dueño agregue los suyos con precio.
insert into public.grupos (nombre, tipo) values ('Azúcar', 'una'), ('Temperatura', 'una'), ('Quitar', 'varias'), ('Extras', 'varias');

insert into public.opciones (grupo_id, nombre)
select g.id, v.nombre
from (values
  (1, 'Azúcar', 'Azúcar normal'), (2, 'Azúcar', 'Poca azúcar'), (3, 'Azúcar', 'Sin azúcar'),
  (4, 'Temperatura', 'Al tiempo'), (5, 'Temperatura', 'Helado'),
  (6, 'Quitar', 'Sin mayonesa'), (7, 'Quitar', 'Sin kétchup'), (8, 'Quitar', 'Sin ají')
) as v (n, grupo, nombre)
join public.grupos g on g.nombre = v.grupo
order by v.n;

insert into public.categoria_grupos (categoria_id, grupo_id)
select c.id, g.id
from (values
  ('Jugos', 'Azúcar'), ('Jugos', 'Temperatura'), ('Jugos', 'Extras'), ('Calientes', 'Azúcar'), ('Frappes', 'Azúcar'), ('Frappes', 'Extras'),
  ('Sándwich', 'Quitar'), ('Sándwich', 'Extras'), ('Hamburguesas', 'Quitar'), ('Hamburguesas', 'Extras'), ('Desayunos', 'Extras')
) as v (categoria, grupo)
join public.categorias c on c.nombre = v.categoria
join public.grupos g on g.nombre = v.grupo;

-- Los jugos se venden solo por jarra, de un tamaño, al precio del afiche. No hay vasos.
update public.categorias set jarras = true where nombre = 'Jugos';
