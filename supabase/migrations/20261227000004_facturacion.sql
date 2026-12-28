-- Comandas Frutoping · 4 de 4: facturación electrónica (boletas, facturas y notas de crédito).
-- Aquí no hay secretos ni nada propio de un proveedor: eso vive en supabase/functions/comprobante.
--   estado = qué respondió el proveedor al emitir · sunat = qué dijo SUNAT después. Son dos cosas distintas.

-- ---------- Tablas ----------
create table public.facturacion (
  id int primary key default 1 check (id = 1),
  proveedor text not null default 'ninguno' check (proveedor in ('ninguno', 'nubefact', 'factus', 'otro')),
  ruc text not null default '',
  razon_social text not null default '' check (char_length(razon_social) <= 100),
  nombre_comercial text not null default '' check (char_length(nombre_comercial) <= 100),
  direccion text not null default '' check (char_length(direccion) <= 100),
  ubigeo text not null default '' check (ubigeo ~ '^([0-9]{6})?$'),
  departamento text not null default '' check (char_length(departamento) <= 40),
  provincia text not null default '' check (char_length(provincia) <= 40),
  distrito text not null default '' check (char_length(distrito) <= 40),
  establecimiento text not null default '0000' check (establecimiento ~ '^[0-9]{4}$'),
  regimen text not null default 'general' check (regimen in ('general', 'mype', 'exonerado')), -- lo define el contador
  serie_boleta text not null default 'B001' check (serie_boleta ~ '^B[A-Z0-9]{3}$'),
  serie_factura text not null default 'F001' check (serie_factura ~ '^F[A-Z0-9]{3}$'),
  serie_nc_boleta text not null default 'BC01' check (serie_nc_boleta ~ '^B[A-Z0-9]{3}$'),
  serie_nc_factura text not null default 'FC01' check (serie_nc_factura ~ '^F[A-Z0-9]{3}$')
);
insert into public.facturacion (id) values (1);

-- Último número usado. La nota de crédito lleva su propia cuenta aunque comparta serie con la factura.
create table private.correlativos (
  tipo text not null check (tipo in ('boleta', 'factura', 'nota_credito')),
  serie text not null,
  ultimo int not null default 0 check (ultimo between 0 and 99999999),
  primary key (tipo, serie)
);

create table public.comprobantes (
  id bigint generated always as identity primary key,
  comanda_id bigint not null references public.comandas (id),
  tipo text not null check (tipo in ('boleta', 'factura', 'nota_credito')),
  serie text not null check (serie ~ '^[BF][A-Z0-9]{3}$'),
  numero int check (numero > 0), -- se asigna una sola vez, justo antes de enviar
  ref_id bigint references public.comprobantes (id), -- el que corrige la nota de crédito
  motivo text check (motivo in ('01', '02', '06')), -- catálogo 09 de SUNAT
  sustento text check (char_length(sustento) between 5 and 100),
  cliente_tipo text not null check (cliente_tipo in ('ninguno', 'dni', 'ruc', 'ce')),
  cliente_doc text not null default '' check (char_length(cliente_doc) <= 15),
  cliente_nombre text not null default '' check (char_length(cliente_nombre) <= 100),
  cliente_direccion text not null default '' check (char_length(cliente_direccion) <= 100),
  items jsonb not null, -- [{ codigo, nombre, cantidad, precio (con IGV), base, igv, total }] en céntimos
  tasa int not null check (tasa between 0 and 3000), -- 1800 = 18 %; 0 = exonerado
  base int not null, igv int not null, total int not null check (total > 0 and total = base + igv),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'enviando', 'aceptado', 'rechazado', 'error', 'anulado')),
  sunat text check (sunat in ('enviado', 'observado', 'rechazado', 'aceptado', 'anulado')),
  mensaje text not null default '',
  proveedor text, letras text, hash text, qr text, pdf_url text, xml_url text, respuesta jsonb,
  usuario_id uuid not null references public.perfiles (id),
  creado timestamptz not null default now(),
  dia date not null default private.hoy(),
  enviado_en timestamptz,  -- último intento
  emitido_en timestamptz,  -- fecha que lleva impresa
  unique (tipo, serie, numero),
  check ((tipo = 'nota_credito') = (ref_id is not null and motivo is not null and sustento is not null))
);
-- Un solo comprobante vigente por venta y una sola nota por comprobante. Lo rechazado por SUNAT o anulado no cuenta.
create unique index un_comprobante_por_venta on public.comprobantes (comanda_id)
  where tipo <> 'nota_credito' and estado <> 'anulado' and sunat is distinct from 'rechazado';
create unique index una_nota_por_comprobante on public.comprobantes (ref_id) where ref_id is not null and sunat is distinct from 'rechazado';
create index comprobantes_comanda on public.comprobantes (comanda_id);
create index comprobantes_dia on public.comprobantes (dia);

-- Avisos de SUNAT que entrega el agente de Factus: se guardan antes de darle acuse, para no perder ninguno.
create table public.avisos_sunat (
  id bigint generated always as identity primary key,
  recibido timestamptz not null default now(),
  lote text not null, nid text not null,
  comprobante_id bigint references public.comprobantes (id),
  datos jsonb not null,
  unique (lote, nid)
);
create index avisos_sunat_comprobante on public.avisos_sunat (comprobante_id);

do $$
declare t text;
begin
  foreach t in array array['facturacion', 'comprobantes', 'avisos_sunat'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['facturacion', 'comprobantes'] loop
    execute format('create trigger latir after insert or update on public.%I for each statement execute function private.latir()', t);
  end loop;
end $$;

-- ---------- Candados ----------
create function private.cuidar_comprobante() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.exigir(old.numero is null, 'Un comprobante con número no se puede borrar.');
    return old;
  end if;
  perform private.exigir(old.numero is null or (new.numero, new.serie, new.tipo) is not distinct from (old.numero, old.serie, old.tipo),
    'El número de un comprobante no se puede cambiar.');
  if old.estado in ('aceptado', 'anulado') then
    perform private.exigir(new.estado in ('aceptado', 'anulado'), 'Un comprobante emitido solo puede pasar a anulado.');
    perform private.exigir((new.items, new.total, new.igv, new.cliente_tipo, new.cliente_doc, new.cliente_nombre) is not distinct from
      (old.items, old.total, old.igv, old.cliente_tipo, old.cliente_doc, old.cliente_nombre), 'Un comprobante emitido no se modifica. Usa una nota de crédito.');
  end if;
  return new;
end $$;
create trigger cuidar before update or delete on public.comprobantes for each row execute function private.cuidar_comprobante();

-- No se anula una venta dejando vivo su comprobante: SUNAT seguiría contándola.
create function private.cuidar_venta() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.exigir(not exists (select 1 from public.comprobantes where comanda_id = new.id and tipo <> 'nota_credito' and numero is not null
    and estado <> 'anulado' and sunat is distinct from 'rechazado'), 'Esta venta ya tiene comprobante. Primero anúlalo con una nota de crédito en Comprobantes.');
  delete from public.comprobantes where comanda_id = new.id and numero is null; -- solo estaba preparado
  return new;
end $$;
create trigger cuidar_venta before update on public.comandas for each row
  when (new.estado = 'anulada' and old.estado = 'pagada') execute function private.cuidar_venta();
revoke all on function private.cuidar_comprobante(), private.cuidar_venta() from public;

-- ---------- Reglas ----------
-- Restaurantes MYPE (Ley 31556, modificada por la 32219; tabla de SUNAT con IPM): 10.5 % en 2026 y 15 % en 2027. Después, 18 %.
create function private.tasa_igv(p_regimen text, p_dia date) returns int
language sql immutable set search_path = ''
as $$ select case when p_regimen = 'exonerado' then 0
  when p_regimen = 'mype' and extract(year from p_dia) = 2026 then 1050
  when p_regimen = 'mype' and extract(year from p_dia) = 2027 then 1500 else 1800 end $$;

create function private.ruc_valido(p text) returns boolean
language sql immutable set search_path = ''
as $$ select case when p ~ '^(10|15|16|17|20)[0-9]{9}$' then
  (11 - (select sum(substr(p, i, 1)::int * (array[5,4,3,2,7,6,5,4,3,2])[i]) from generate_series(1, 10) i) % 11) % 10 = right(p, 1)::int else false end $$;

create function private.comprobante(p_id bigint) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select to_jsonb(c) - 'respuesta' - 'usuario_id' || jsonb_build_object('usuario', u.nombre, 'comanda', v.numero, 'mesa', v.mesa,
    'ref', (select jsonb_build_object('tipo', r.tipo, 'serie', r.serie, 'numero', r.numero, 'emitido_en', r.emitido_en) from public.comprobantes r where r.id = c.ref_id),
    'nota', (select n.serie || '-' || coalesce(n.numero::text, 'sin enviar') from public.comprobantes n where n.ref_id = c.id and n.sunat is distinct from 'rechazado'))
  from public.comprobantes c join public.perfiles u on u.id = c.usuario_id join public.comandas v on v.id = c.comanda_id where c.id = p_id
$$;

-- ---------- Lo que usa la web ----------
create function public.ver_facturacion() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.permitir('caja', 'admin');
  return (select to_jsonb(f) - 'id' || jsonb_build_object('tasa', private.tasa_igv(f.regimen, private.hoy()), 'ultimos', jsonb_build_object(
    'boleta', (select coalesce(max(ultimo), 0) from private.correlativos where tipo = 'boleta' and serie = f.serie_boleta),
    'factura', (select coalesce(max(ultimo), 0) from private.correlativos where tipo = 'factura' and serie = f.serie_factura),
    'nc_boleta', (select coalesce(max(ultimo), 0) from private.correlativos where tipo = 'nota_credito' and serie = f.serie_nc_boleta),
    'nc_factura', (select coalesce(max(ultimo), 0) from private.correlativos where tipo = 'nota_credito' and serie = f.serie_nc_factura)))
    from public.facturacion f);
end $$;

-- p.ultimos: último número que ya usó otro sistema en cada serie. Solo puede subir.
create function public.guardar_facturacion(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare x record;
begin
  perform private.escribir('admin');
  if p ->> 'proveedor' <> 'ninguno' then
    perform private.exigir(private.ruc_valido(p ->> 'ruc'), 'El RUC del negocio no es válido.');
    perform private.exigir(trim(coalesce(p ->> 'razon_social', '')) <> '' and trim(coalesce(p ->> 'direccion', '')) <> '', 'Completa la razón social y la dirección.');
    perform private.exigir(p ->> 'ubigeo' ~ '^[0-9]{6}$', 'El ubigeo tiene 6 números.');
  end if;
  perform private.exigir(upper(p ->> 'serie_boleta') ~ '^B[A-Z0-9]{3}$' and upper(p ->> 'serie_nc_boleta') ~ '^B[A-Z0-9]{3}$', 'Las series de boleta tienen 4 caracteres y empiezan con B.');
  perform private.exigir(upper(p ->> 'serie_factura') ~ '^F[A-Z0-9]{3}$' and upper(p ->> 'serie_nc_factura') ~ '^F[A-Z0-9]{3}$', 'Las series de factura tienen 4 caracteres y empiezan con F.');
  update public.facturacion set proveedor = p ->> 'proveedor', ruc = trim(p ->> 'ruc'), razon_social = trim(p ->> 'razon_social'), nombre_comercial = trim(p ->> 'nombre_comercial'),
    direccion = trim(p ->> 'direccion'), ubigeo = trim(p ->> 'ubigeo'), departamento = trim(p ->> 'departamento'), provincia = trim(p ->> 'provincia'), distrito = trim(p ->> 'distrito'),
    establecimiento = p ->> 'establecimiento', regimen = p ->> 'regimen', serie_boleta = upper(p ->> 'serie_boleta'), serie_factura = upper(p ->> 'serie_factura'),
    serie_nc_boleta = upper(p ->> 'serie_nc_boleta'), serie_nc_factura = upper(p ->> 'serie_nc_factura') where id = 1;
  for x in select v.tipo, v.serie, coalesce((p -> 'ultimos' ->> v.clave)::int, 0) as n from public.facturacion f, lateral (values
      ('boleta', f.serie_boleta, 'boleta'), ('factura', f.serie_factura, 'factura'), ('nota_credito', f.serie_nc_boleta, 'nc_boleta'), ('nota_credito', f.serie_nc_factura, 'nc_factura')) v (tipo, serie, clave) loop
    perform private.exigir(x.n between 0 and 99999999, 'El último número no es válido.');
    perform private.exigir(x.n >= coalesce((select ultimo from private.correlativos where tipo = x.tipo and serie = x.serie), 0), 'El último número de ' || x.serie || ' no puede bajar: se repetirían comprobantes.');
    insert into private.correlativos (tipo, serie, ultimo) values (x.tipo, x.serie, x.n) on conflict (tipo, serie) do update set ultimo = excluded.ultimo;
  end loop;
end $$;

-- p: { comanda_id, tipo, cliente_tipo, cliente_doc, cliente_nombre, cliente_direccion }
-- Lo deja preparado, sin número. Si ya existe y no se emitió, corrige sus datos.
create function public.crear_comprobante(p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := private.escribir('caja', 'admin');
  f public.facturacion;
  v public.comandas;
  c public.comprobantes;
  v_tipo text := p ->> 'tipo';
  v_doc_tipo text := coalesce(p ->> 'cliente_tipo', 'ninguno');
  v_doc text := upper(trim(coalesce(p ->> 'cliente_doc', '')));
  v_nombre text := left(trim(coalesce(p ->> 'cliente_nombre', '')), 100);
  v_direccion text := left(trim(coalesce(p ->> 'cliente_direccion', '')), 100);
  v_tasa int;
  v_items jsonb;
  v_base int;
begin
  select * into f from public.facturacion;
  perform private.exigir(f.proveedor <> 'ninguno', 'La facturación todavía no está activada.');
  perform private.exigir(v_tipo in ('boleta', 'factura'), 'Elige boleta o factura.');
  select * into v from public.comandas where id = (p ->> 'comanda_id')::bigint;
  perform private.exigir(v.estado = 'pagada', 'Primero cobra la venta.');

  perform private.exigir(v_doc_tipo in ('ninguno', 'dni', 'ruc', 'ce'), 'Documento no válido.');
  perform private.exigir(v_tipo <> 'factura' or v_doc_tipo = 'ruc', 'La factura necesita el RUC del cliente.');
  perform private.exigir(v_doc_tipo <> 'ruc' or private.ruc_valido(v_doc), 'El RUC no es válido. Revisa los 11 números.');
  perform private.exigir(v_doc_tipo <> 'dni' or v_doc ~ '^[0-9]{8}$', 'El DNI tiene 8 números.');
  perform private.exigir(v_doc_tipo <> 'ce' or v_doc ~ '^[A-Z0-9]{6,12}$', 'El carné de extranjería no es válido.');
  perform private.exigir(v_doc_tipo = 'ninguno' or v_nombre <> '', 'Escribe el nombre o la razón social del cliente.');
  perform private.exigir(v_tipo <> 'factura' or v_direccion <> '', 'La factura necesita la dirección del cliente.');
  perform private.exigir(v_doc_tipo <> 'ninguno' or v.total <= 70000, 'Una boleta de más de S/ 700 necesita el documento y el nombre del cliente.');
  if v_doc_tipo = 'ninguno' then v_doc := ''; v_nombre := ''; v_direccion := ''; end if;

  select * into c from public.comprobantes where comanda_id = v.id and tipo <> 'nota_credito' and estado <> 'anulado' and sunat is distinct from 'rechazado';
  -- Ya emitido, en camino o en duda: se devuelve tal cual, sin tocar nada.
  if c.id is not null and c.estado not in ('pendiente', 'rechazado') then return private.comprobante(c.id); end if;
  if c.numero is not null then
    perform private.exigir(c.tipo = v_tipo, 'Este comprobante ya tiene el número ' || c.serie || '-' || c.numero || ': corrige sus datos, pero no cambies el tipo.');
  end if;

  -- El precio de la carta ya incluye el IGV. Se separa por línea: así el total es siempre lo que pagó el cliente.
  v_tasa := private.tasa_igv(f.regimen, private.hoy());
  select jsonb_agg(jsonb_build_object('codigo', 'P' || x.producto_id, 'nombre', x.nombre || ' (' || x.seccion || ')', 'cantidad', x.cantidad, 'precio', x.precio,
      'base', x.b, 'igv', x.t - x.b, 'total', x.t) order by x.id), sum(x.b)
    into v_items, v_base
  from (select i.id, i.producto_id, i.nombre, cat.nombre || case when cat.jarras then ', jarra' else '' end as seccion, i.cantidad, i.precio, i.precio * i.cantidad as t,
      round(i.precio * i.cantidad * 10000.0 / (10000 + v_tasa))::int as b
    from public.items i join public.productos q on q.id = i.producto_id join public.categorias cat on cat.id = q.categoria_id
    where i.comanda_id = v.id and i.estado <> 'anulado') x;

  if c.id is null then
    insert into public.comprobantes (comanda_id, tipo, serie, cliente_tipo, cliente_doc, cliente_nombre, cliente_direccion, items, tasa, base, igv, total, usuario_id)
    values (v.id, v_tipo, case v_tipo when 'factura' then f.serie_factura else f.serie_boleta end, v_doc_tipo, v_doc, v_nombre, v_direccion, v_items, v_tasa, v_base, v.total - v_base, v.total, yo)
    returning * into c;
  else
    update public.comprobantes set tipo = v_tipo, serie = case when c.numero is not null then c.serie when v_tipo = 'factura' then f.serie_factura else f.serie_boleta end,
      cliente_tipo = v_doc_tipo, cliente_doc = v_doc, cliente_nombre = v_nombre, cliente_direccion = v_direccion, items = v_items, tasa = v_tasa, base = v_base, igv = v.total - v_base where id = c.id;
  end if;
  return private.comprobante(c.id);
end $$;

-- Nota de crédito por el total: 01 anulación, 02 error en el RUC, 06 devolución.
create function public.crear_nota(p_id bigint, p_motivo text, p_sustento text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare yo uuid := private.escribir('admin'); o public.comprobantes; f public.facturacion; v_id bigint; v_sustento text := trim(coalesce(p_sustento, ''));
begin
  select * into f from public.facturacion;
  select * into o from public.comprobantes where id = p_id;
  perform private.exigir(o.id is not null and o.tipo <> 'nota_credito', 'Ese comprobante no existe.');
  select id into v_id from public.comprobantes where ref_id = p_id and sunat is distinct from 'rechazado';
  if found then return private.comprobante(v_id); end if;
  perform private.exigir(o.estado = 'aceptado' and o.sunat is distinct from 'rechazado', 'Solo se corrige un comprobante ya emitido.');
  perform private.exigir(p_motivo in ('01', '06') or (p_motivo = '02' and o.tipo = 'factura'), 'Elige el motivo.');
  perform private.exigir(char_length(v_sustento) between 5 and 100, 'Explica el motivo con 5 letras o más.');
  insert into public.comprobantes (comanda_id, tipo, serie, ref_id, motivo, sustento, cliente_tipo, cliente_doc, cliente_nombre, cliente_direccion, items, tasa, base, igv, total, usuario_id)
  values (o.comanda_id, 'nota_credito', case o.tipo when 'factura' then f.serie_nc_factura else f.serie_nc_boleta end, o.id, p_motivo, v_sustento,
    o.cliente_tipo, o.cliente_doc, o.cliente_nombre, o.cliente_direccion, o.items, o.tasa, o.base, o.igv, o.total, yo) returning id into v_id;
  return private.comprobante(v_id);
end $$;

-- El comprobante vigente de una venta; null si todavía no tiene.
create function public.comprobante_de(p_comanda bigint) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.permitir('caja', 'admin');
  return (select private.comprobante(id) from public.comprobantes where comanda_id = p_comanda and tipo <> 'nota_credito' and estado <> 'anulado' and sunat is distinct from 'rechazado');
end $$;

-- Los de esas fechas y, siempre, los que quedaron sin emitir.
create function public.ver_comprobantes(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.permitir('caja', 'admin');
  perform private.exigir(p_desde <= p_hasta, 'La fecha inicial debe ser anterior a la final.');
  return (select coalesce(jsonb_agg(private.comprobante(id) order by id desc), '[]') from public.comprobantes
    where dia between p_desde and p_hasta or estado in ('pendiente', 'enviando', 'rechazado', 'error'));
end $$;

-- ---------- Lo que usa solo la función "comprobante" (service_role) ----------
create function public.emision_ver(p_id bigint) returns jsonb
language sql stable security definer set search_path = ''
as $$ select jsonb_build_object('emisor', (select to_jsonb(f) - 'id' from public.facturacion f), 'comprobante', private.comprobante(p_id),
  'atascado', (select estado = 'enviando' and enviado_en < now() - interval '2 minutes' from public.comprobantes where id = p_id)) $$;

-- Asigna el número (una sola vez) y lo marca en camino ANTES de enviarlo. Dos clics no lo emiten dos veces.
create function public.emision_tomar(p_id bigint, p_proveedor text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.comprobantes; n int;
begin
  perform pg_advisory_xact_lock(726354);
  select * into c from public.comprobantes where id = p_id;
  perform private.exigir(c.id is not null, 'Ese comprobante no existe.');
  perform private.exigir(c.estado in ('pendiente', 'rechazado', 'error') or (c.estado = 'enviando' and c.enviado_en < now() - interval '2 minutes'),
    case when c.estado = 'enviando' then 'Ya se está enviando. Espera un momento.' else 'Este comprobante ya se emitió.' end);
  if c.numero is null then
    insert into private.correlativos as k (tipo, serie, ultimo) values (c.tipo, c.serie, 1)
    on conflict (tipo, serie) do update set ultimo = k.ultimo + 1 returning ultimo into n;
  end if;
  update public.comprobantes set numero = coalesce(numero, n), estado = 'enviando', proveedor = p_proveedor, enviado_en = now(), emitido_en = now(), dia = private.hoy(), mensaje = '' where id = p_id;
  return private.comprobante(p_id);
end $$;

create function private.rango_sunat(p text) returns int
language sql immutable set search_path = ''
as $$ select coalesce(array_position(array['enviado', 'observado', 'rechazado', 'aceptado', 'anulado'], p), 0) $$;

-- p: { estado?, sunat?, mensaje?, letras?, hash?, qr?, pdf_url?, xml_url?, respuesta? }. El estado en SUNAT nunca retrocede.
create function public.emision_guardar(p_id bigint, p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare c public.comprobantes;
begin
  perform pg_advisory_xact_lock(726354);
  update public.comprobantes set
    estado = case when estado in ('aceptado', 'anulado') then estado else coalesce(p ->> 'estado', estado) end,
    sunat = case when private.rango_sunat(p ->> 'sunat') > private.rango_sunat(sunat) then p ->> 'sunat' else sunat end,
    mensaje = left(coalesce(p ->> 'mensaje', mensaje), 1000), letras = coalesce(p ->> 'letras', letras), hash = coalesce(p ->> 'hash', hash), qr = coalesce(p ->> 'qr', qr),
    pdf_url = coalesce(p ->> 'pdf_url', pdf_url), xml_url = coalesce(p ->> 'xml_url', xml_url), respuesta = coalesce(p -> 'respuesta', respuesta)
  where id = p_id returning * into c;
  if c.tipo = 'nota_credito' and c.estado = 'aceptado' then
    if c.sunat is distinct from 'rechazado' then update public.comprobantes set estado = 'anulado' where id = c.ref_id and estado = 'aceptado';
    -- SUNAT no aceptó la nota: el comprobante original sigue valiendo, salvo que ya se haya hecho otro.
    elsif not exists (select 1 from public.comprobantes where comanda_id = c.comanda_id and id <> c.ref_id and tipo <> 'nota_credito' and estado <> 'anulado' and sunat is distinct from 'rechazado')
    then update public.comprobantes set estado = 'aceptado' where id = c.ref_id and estado = 'anulado'; end if;
  end if;
  return private.comprobante(p_id);
end $$;

-- Emitidos de los que SUNAT todavía no dio respuesta final, primero los que hace más tiempo no se consultan.
create function public.emision_por_confirmar(p_proveedor text) returns jsonb
language sql stable security definer set search_path = ''
as $$ select coalesce(jsonb_agg(private.comprobante(id)), '[]') from (select id from public.comprobantes
  where proveedor = p_proveedor and numero is not null and estado in ('aceptado', 'anulado') and coalesce(sunat, 'enviado') in ('enviado', 'observado') order by enviado_en, id limit 15) x $$;

create function public.emision_consultado(p_id bigint) returns void
language sql security definer set search_path = ''
as $$ update public.comprobantes set enviado_en = now() where id = p_id $$;

-- p: [{ nid, tipo, serie, numero, sunat, mensaje, datos }]. Guarda los avisos y los aplica en la misma operación.
create function public.emision_avisos(p_lote text, p jsonb) returns int
language plpgsql security definer set search_path = ''
as $$
declare x jsonb; v_id bigint; n int := 0;
begin
  for x in select * from jsonb_array_elements(p) loop
    select id into v_id from public.comprobantes where tipo = x ->> 'tipo' and serie = x ->> 'serie' and numero = (x ->> 'numero')::int and proveedor = 'factus';
    insert into public.avisos_sunat (lote, nid, comprobante_id, datos) values (p_lote, x ->> 'nid', v_id, x -> 'datos') on conflict (lote, nid) do nothing;
    if v_id is not null and x ->> 'sunat' is not null then perform public.emision_guardar(v_id, jsonb_strip_nulls(jsonb_build_object('sunat', x ->> 'sunat', 'mensaje', x ->> 'mensaje'))); n := n + 1; end if;
  end loop;
  return n;
end $$;

-- ---------- Quién puede llamar qué ----------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as firma, n.nspname as esquema, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'private' and p.proname in ('tasa_igv', 'ruc_valido', 'comprobante', 'rango_sunat'))
      or (n.nspname = 'public' and (p.proname like 'emision\_%' or p.proname in ('ver_facturacion', 'guardar_facturacion', 'crear_comprobante', 'crear_nota', 'comprobante_de', 'ver_comprobantes')))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.firma);
    if f.esquema = 'public' then execute format('grant execute on function %s to %s', f.firma, case when f.proname like 'emision\_%' then 'service_role' else 'authenticated' end); end if;
  end loop;
end $$;
