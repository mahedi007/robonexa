-- Minimal stand-ins for what Supabase provides, so migrations + RLS can be tested on plain Postgres.
-- Mirrors Supabase: roles anon/authenticated/service_role, auth.users, auth.uid(), default grants.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
end $$;
grant anon, authenticated, service_role to current_user;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::json ->> 'sub', '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Supabase's default privileges on public (which our RLS migration must revoke)
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- Test helpers
create schema if not exists tests;
grant usage on schema tests to anon, authenticated, service_role;
create or replace function tests.login(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, false);
$$;
create or replace function tests.logout() returns void language sql as $$
  select set_config('request.jwt.claims', '', false);
$$;
create or replace function tests.expect_error(p_sql text, p_expect text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate = p_expect or sqlerrm ilike '%' || p_expect || '%' then return; end if;
    raise exception 'expected error "%" but got % (%) for: %', p_expect, sqlstate, sqlerrm, p_sql;
  end;
  raise exception 'expected error "%" but statement succeeded: %', p_expect, p_sql;
end $$;
create or replace function tests.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'FAILED: %', p_msg; end if;
  raise notice 'ok - %', p_msg;
end $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
create table tests.tokens (name text primary key, token text);
grant select on tests.tokens to authenticated;
