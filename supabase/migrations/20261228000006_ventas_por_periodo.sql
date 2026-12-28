-- Comandas Frutoping · 6: el reporte de ventas suma el detalle por día, por hora y por sección.

create or replace function public.reporte(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.permitir('admin');
  perform private.exigir(p_desde <= p_hasta, 'La fecha inicial debe ser anterior a la final.');
  return (
    with v as (select * from public.comandas where estado = 'pagada' and dia_cobro between p_desde and p_hasta),
    i as (select i.*, coalesce(v.parte_de, v.id) as venta from public.items i join v on v.id = i.comanda_id where i.estado <> 'anulado')
    select jsonb_build_object(
      'ventas', (select count(distinct coalesce(parte_de, id)) from v),
      'total', (select coalesce(sum(total), 0) from v),
      'minutos', (select round((avg(extract(epoch from listo_en - enviado_en)) / 60)::numeric, 1) from i where listo_en is not null),
      'metodos', (select coalesce(jsonb_agg(x order by x.monto desc), '[]') from
        (select g.metodo, sum(g.monto) as monto from public.pagos g join v on v.id = g.comanda_id group by g.metodo) x),
      'dias', (select coalesce(jsonb_agg(x order by x.dia), '[]') from
        (select dia_cobro as dia, sum(total) as total, count(distinct coalesce(parte_de, id)) as ventas from v group by dia_cobro) x),
      'horas', (select coalesce(jsonb_agg(x order by x.hora), '[]') from
        (select extract(hour from cobrado_en at time zone 'America/Lima')::int as hora, sum(total) as total, count(distinct coalesce(parte_de, id)) as ventas from v group by 1) x),
      'secciones', (select coalesce(jsonb_agg(x order by x.monto desc, x.nombre), '[]') from
        (select c.nombre, sum(i.cantidad) as cantidad, sum(i.cantidad * i.precio) as monto
          from i join public.productos p on p.id = i.producto_id join public.categorias c on c.id = p.categoria_id group by c.id) x),
      'productos', (select coalesce(jsonb_agg(x order by x.cantidad desc, x.monto desc), '[]') from
        (select p.nombre, c.nombre as categoria, c.jarras as jarra, sum(i.cantidad) as cantidad, sum(i.cantidad * i.precio) as monto
          from i join public.productos p on p.id = i.producto_id join public.categorias c on c.id = p.categoria_id
          group by p.id, c.id order by 4 desc, 5 desc limit 15) x),
      'equipo', (select coalesce(jsonb_agg(x order by x.monto desc), '[]') from
        (select u.nombre, count(distinct i.venta) as ventas, sum(i.cantidad * i.precio) as monto from i join public.perfiles u on u.id = i.usuario_id group by u.id) x),
      'anulados', (select coalesce(jsonb_agg(x), '[]') from
        (select a.nombre, a.cantidad, a.cantidad * a.precio as monto, a.motivo, a.dia_anulado as dia, c.numero, u.nombre as usuario
          from public.items a join public.comandas c on c.id = a.comanda_id join public.perfiles u on u.id = a.anulado_por
          where a.dia_anulado between p_desde and p_hasta order by a.id desc limit 100) x),
      'cierres', (select coalesce(jsonb_agg(x), '[]') from
        (select k.cerrada_en, k.esperado, k.contado, u.nombre as usuario from public.cajas k join public.perfiles u on u.id = k.cerrada_por
          where (k.cerrada_en at time zone 'America/Lima')::date between p_desde and p_hasta order by k.id desc) x)));
end $$;
