// Postgres real dentro de Node (PGlite) con lo mínimo de Supabase simulado: sirve para las pruebas y para la copia local.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const MIGRACIONES = join(import.meta.dirname, '..', 'supabase', 'migrations');

export const EQUIPO = [
  ['a0000000-0000-4000-8000-000000000001', 'Administrador', 'admin'],
  ['a0000000-0000-4000-8000-000000000002', 'Carla', 'caja'],
  ['a0000000-0000-4000-8000-000000000003', 'Rosa', 'cocina'],
  ['a0000000-0000-4000-8000-000000000004', 'Luis', 'mesero'],
  ['a0000000-0000-4000-8000-000000000005', 'Ana', 'mesero', 'ana'],
].map(([id, nombre, rol, usuario = rol]) => ({ id, nombre, rol, usuario }));

export async function crearBase() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant all on storage.objects to anon, authenticated;
    grant usage on schema auth, public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated;
    -- Supabase abre las tablas nuevas a estos roles: las migraciones tienen que cerrarlas.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    create publication supabase_realtime;`);
  for (const f of readdirSync(MIGRACIONES).sort()) await db.exec(readFileSync(join(MIGRACIONES, f), 'utf8'));
  for (const u of EQUIPO) await crearUsuario(db, u.id, u.nombre, u.usuario, u.rol);
  return db;
}

export async function crearUsuario(db, id, nombre, usuario, rol) {
  await db.query('insert into auth.users values ($1, $2)', [id, `${usuario}@demo.invalid`]);
  await db.query('insert into public.perfiles (id, nombre, usuario, rol) values ($1, $2, $3, $4)', [id, nombre, usuario, rol]);
}

/** Llama una función como lo haría la web: con el rol de Postgres y la identidad del usuario. */
export async function llamar(db, usuarioId, nombre, args = {}) {
  const claves = Object.keys(args);
  if (![nombre, ...claves].every((k) => /^[a-z_]+$/.test(k))) throw new Error('Nombre no válido');
  return db.transaction(async (t) => {
    await t.query("select set_config('request.jwt.sub', $1, true)", [usuarioId ?? '']);
    await t.exec(`set local role ${usuarioId ? 'authenticated' : 'anon'}`);
    const { rows } = await t.query(`select public.${nombre}(${claves.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, claves.map((k) => args[k]));
    return rows[0].r === '' ? null : rows[0].r;
  });
}

/** Sube una foto como lo haría la web: decide la política de Storage. */
export const guardarFoto = (db, usuarioId, nombre) => db.transaction(async (t) => {
  await t.query("select set_config('request.jwt.sub', $1, true)", [usuarioId ?? '']);
  await t.exec(`set local role ${usuarioId ? 'authenticated' : 'anon'}`);
  await t.query("insert into storage.objects (bucket_id, name) values ('fotos', $1)", [nombre]);
});

/** Llama como lo haría una Edge Function con la clave de servicio. */
export async function servicio(db, nombre, args = {}) {
  const claves = Object.keys(args);
  return db.transaction(async (t) => {
    await t.exec('set local role service_role');
    const { rows } = await t.query(`select public.${nombre}(${claves.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, claves.map((k) => args[k]));
    return rows[0].r === '' ? null : rows[0].r;
  });
}
