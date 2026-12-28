-- Comandas Frutoping · 1 de 4: tablas y seguridad.
-- Todo el dinero se guarda en CÉNTIMOS enteros (S/ 7.50 = 750): sin decimales no hay errores de redondeo.
-- Ninguna tabla se lee ni se escribe directo desde la web: todo pasa por las funciones del archivo 2.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.perfiles (
  id uuid primary key references auth.users (id) on delete restrict,
  nombre text not null check (char_length(nombre) between 1 and 40),
  usuario text not null unique,
  rol text not null check (rol in ('mesero', 'cocina', 'caja', 'admin')),
  activo boolean not null default true
);

create table public.config (
  id int primary key default 1 check (id = 1),
  negocio text not null default 'Frutoping & café' check (char_length(negocio) between 1 and 40),
  min_aviso int not null default 5 check (min_aviso between 1 and 120),
  min_demora int not null default 10 check (min_demora between 2 and 180),
  carta_revisada date, -- último día en que alguien confirmó qué hay y qué no
  check (min_demora > min_aviso)
);

create table public.categorias (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  orden int not null default 0,
  forma text not null default 'vaso' check (forma in ('vaso', 'plato')), -- dibujo en la pantalla
  color text not null default '#cfe3c8' check (color ~* '^#[0-9a-f]{6}$'),
  icono text not null default '' check (char_length(icono) <= 8),
  jarras boolean not null default false, -- sus productos se venden por jarra, un solo tamaño (no hay vasos)
  activo boolean not null default true
);

create table public.productos (
  id bigint generated always as identity primary key,
  categoria_id bigint not null references public.categorias (id),
  nombre text not null check (char_length(nombre) between 1 and 60),
  descripcion text not null default '' check (char_length(descripcion) <= 120),
  precio int not null check (precio between 0 and 1000000), -- 0 = todavía sin precio, no se puede vender
  colores text not null default '#f2a33a' check (colores ~* '^#[0-9a-f]{6}(,#[0-9a-f]{6}){0,2}$'),
  foto text not null default '' check (foto ~ '^[a-z0-9-]{0,40}$'), -- public/img/carta/<foto>.webp
  agotado_hasta timestamptz, -- vacío = hay. "Agotado hoy" vence solo a las 3 a. m.; 'infinity' = sin fecha de vuelta
  quedan int check (quedan >= 0), -- "solo quedan 5": vale el día de trabajo de quedan_dia y baja con cada pedido
  quedan_dia date,
  activo boolean not null default true      -- fuera de la carta
);
create index productos_categoria on public.productos (categoria_id);

-- tipo 'una': se elige exactamente una (la primera es la habitual). 'varias': extras libres.
create table public.grupos (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  tipo text not null check (tipo in ('una', 'varias'))
);

create table public.opciones (
  id bigint generated always as identity primary key,
  grupo_id bigint not null references public.grupos (id),
  nombre text not null check (char_length(nombre) between 1 and 40),
  precio int not null default 0 check (precio between 0 and 1000000),
  activo boolean not null default true
);
create index opciones_grupo on public.opciones (grupo_id);

create table public.categoria_grupos (
  categoria_id bigint not null references public.categorias (id),
  grupo_id bigint not null references public.grupos (id),
  primary key (categoria_id, grupo_id)
);
create index categoria_grupos_grupo on public.categoria_grupos (grupo_id);

create table public.cajas (
  id bigint generated always as identity primary key,
  abierta_por uuid not null references public.perfiles (id),
  abierta_en timestamptz not null default now(),
  inicial int not null check (inicial between 0 and 10000000),
  cerrada_por uuid references public.perfiles (id),
  cerrada_en timestamptz,
  esperado int,
  contado int check (contado between 0 and 100000000)
);
create unique index una_caja_abierta on public.cajas ((true)) where cerrada_en is null;

create table public.movimientos (
  id bigint generated always as identity primary key,
  caja_id bigint not null references public.cajas (id),
  usuario_id uuid not null references public.perfiles (id),
  tipo text not null check (tipo in ('ingreso', 'gasto')),
  monto int not null check (monto between 1 and 10000000),
  motivo text not null check (char_length(motivo) between 1 and 100),
  creado timestamptz not null default now()
);
create index movimientos_caja on public.movimientos (caja_id);

create table public.comandas (
  id bigint generated always as identity primary key,
  dia date not null,
  numero int not null,
  mesa text check (char_length(mesa) between 1 and 30), -- la crea el mozo al pedir; vacío = para llevar
  cliente text not null default '' check (char_length(cliente) <= 40),
  estado text not null default 'abierta' check (estado in ('abierta', 'pagada', 'anulada')),
  pide_cuenta boolean not null default false,
  usuario_id uuid not null references public.perfiles (id),
  creado timestamptz not null default now(),
  total int, -- se fija al cobrar
  caja_id bigint references public.cajas (id),
  cobrado_por uuid references public.perfiles (id),
  cobrado_en timestamptz,
  dia_cobro date,
  recibido int,
  anulado_por uuid references public.perfiles (id),
  motivo text,
  parte_de bigint references public.comandas (id), -- lo que una persona pagó por separado de esa comanda
  unique (dia, numero)
);
create unique index una_abierta_por_mesa on public.comandas (lower(mesa)) where estado = 'abierta' and mesa is not null;
create index comandas_abiertas on public.comandas (id) where estado = 'abierta';
create index comandas_cobro on public.comandas (dia_cobro);
create index comandas_partes on public.comandas (parte_de) where parte_de is not null;
create index comandas_caja on public.comandas (caja_id);

create table public.items (
  id bigint generated always as identity primary key,
  comanda_id bigint not null references public.comandas (id),
  tanda int not null, -- cada envío a cocina es una tanda
  usuario_id uuid not null references public.perfiles (id), -- quién tomó el pedido
  llevar boolean not null default false,
  producto_id bigint not null references public.productos (id),
  nombre text not null,
  precio int not null, -- unitario, con opciones, congelado al pedir
  cantidad int not null check (cantidad between 1 and 50),
  opciones jsonb not null default '[]',
  nota text not null default '' check (char_length(nota) <= 140),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'preparando', 'listo', 'entregado', 'anulado')),
  enviado_en timestamptz not null default now(),
  listo_en timestamptz,
  listo_por uuid references public.perfiles (id),
  entregado_en timestamptz,
  entregado_por uuid references public.perfiles (id),
  anulado_por uuid references public.perfiles (id),
  motivo text,
  dia_anulado date
);
create index items_comanda on public.items (comanda_id);
create index items_vivos on public.items (comanda_id) where estado in ('pendiente', 'preparando', 'listo');
create index items_anulados on public.items (dia_anulado) where dia_anulado is not null;

-- Evita pedidos y cobros duplicados si el wifi falla y el celular reintenta.
create table public.envios (
  clave uuid primary key,
  comanda_id bigint not null references public.comandas (id)
);

create table public.pagos (
  id bigint generated always as identity primary key,
  comanda_id bigint not null references public.comandas (id),
  metodo text not null check (metodo in ('efectivo', 'yape', 'plin', 'tarjeta')),
  monto int not null check (monto > 0),
  unique (comanda_id, metodo)
);

-- Una sola fila que cambia con cada movimiento: las pantallas la escuchan con Realtime y vuelven a consultar.
create table public.pulso (
  id int primary key default 1 check (id = 1),
  n bigint not null default 0,
  tx text not null default ''
);

insert into public.config (id) values (1);
insert into public.pulso (id) values (1);

-- ---------- Seguridad ----------
do $$
declare t text;
begin
  foreach t in array array['perfiles','config','categorias','productos','grupos','opciones','categoria_grupos',
    'cajas','movimientos','comandas','items','envios','pagos','pulso'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Rol del usuario que llama; null si no tiene perfil o está desactivado.
create function private.rol_actual() returns text
language sql stable security definer set search_path = ''
as $$ select rol from public.perfiles where id = auth.uid() and activo $$;
revoke all on function private.rol_actual() from public;
grant usage on schema private to authenticated;
grant execute on function private.rol_actual() to authenticated;

grant select on public.pulso to authenticated;
create policy "el equipo escucha los cambios" on public.pulso
  for select to authenticated using ((select private.rol_actual()) is not null);

-- La Edge Function "equipo" crea cuentas con service_role: necesita permiso explícito.
grant select, insert on public.perfiles to service_role;

create function private.latir() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Un solo aviso por operación, aunque toque varias tablas (cuida el límite de Realtime).
  update public.pulso set n = n + 1, tx = pg_current_xact_id()::text where id = 1 and tx <> pg_current_xact_id()::text;
  return null;
end $$;
revoke all on function private.latir() from public;

do $$
declare t text;
begin
  foreach t in array array['perfiles','config','categorias','productos','opciones','cajas','movimientos','comandas','items'] loop
    execute format('create trigger latir after insert or update on public.%I for each statement execute function private.latir()', t);
  end loop;
end $$;

alter publication supabase_realtime add table public.pulso;
