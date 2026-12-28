-- Comandas Frutoping · 17: caja chica. El sencillo con el que se abre cada día viene ya puesto (S/ 150) y se cambia en Ajustes.

alter table public.config add column caja_chica int not null default 15000 check (caja_chica between 0 and 10000000);

create or replace function public.guardar_config(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.escribir('admin');
  perform private.exigir(char_length(trim(p ->> 'negocio')) between 1 and 40, 'Escribe un nombre de hasta 40 caracteres.');
  perform private.exigir((p ->> 'min_aviso')::int between 1 and 120 and (p ->> 'min_demora')::int between 2 and 180
    and (p ->> 'min_demora')::int > (p ->> 'min_aviso')::int, 'Los minutos del aviso rojo deben ser más que los del naranja.');
  perform private.exigir(coalesce((p ->> 'caja_chica')::int, 0) between 0 and 10000000, 'Monto de caja chica no válido.');
  update public.config set negocio = trim(p ->> 'negocio'), min_aviso = (p ->> 'min_aviso')::int, min_demora = (p ->> 'min_demora')::int,
    caja_chica = coalesce((p ->> 'caja_chica')::int, caja_chica) where id = 1;
end $$;
