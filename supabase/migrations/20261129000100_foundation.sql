-- Foundation: extensions, helper schema, tenancy, platform tables.
-- Spec: docs/database.md, docs/phase2-decisions.md (D1–D4).
-- NOTE: pgvector + embedding columns are added by a later migration, after the
-- embedding evaluation fixes the vector dimension (tools/embedding-eval).

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------
create or replace function app.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- URL-safe random identifier, e.g. bot_4Fq9... (no brand in identifiers, D1)
create or replace function app.gen_public_id(p_prefix text, p_len int default 20) returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  bytes bytea := extensions.gen_random_bytes(p_len);
  out text := '';
begin
  for i in 0 .. p_len - 1 loop
    out := out || substr(alphabet, (get_byte(bytes, i) % 62) + 1, 1);
  end loop;
  return p_prefix || out;
end $$;

create or replace function app.sha256_hex(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(convert_to(p, 'UTF8'), 'sha256'), 'hex');
$$;

-- ---------------------------------------------------------------------------
-- Identity & tenancy
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text check (char_length(full_name) <= 120),
  avatar_path text,
  default_org_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_touch before update on public.profiles
  for each row execute function app.touch_updated_at();

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  status text not null default 'active' check (status in ('active', 'suspended')),
  suspended_reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger organizations_touch before update on public.organizations
  for each row execute function app.touch_updated_at();

alter table public.profiles
  add constraint profiles_default_org_fk foreign key (default_org_id) references public.organizations(id) on delete set null;

create table public.organization_members (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index organization_members_user_idx on public.organization_members(user_id);

create table public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) <= 254),
  role text not null default 'member' check (role in ('admin', 'member')),
  token_hash text unique,
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'approved', 'accepted', 'revoked', 'expired')),
  invited_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index organization_invitations_org_idx on public.organization_invitations(org_id, status);
create unique index organization_invitations_open_unique
  on public.organization_invitations(org_id, email) where status in ('pending_approval', 'approved');

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger platform_settings_touch before update on public.platform_settings
  for each row execute function app.touch_updated_at();

-- Invite-only beta (D4)
create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  email text not null check (email = lower(email) and char_length(email) <= 254),
  company text check (char_length(company) <= 160),
  website text check (char_length(website) <= 300),
  use_case text check (char_length(use_case) <= 2000),
  status text not null default 'new' check (status in ('new', 'invited', 'declined')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index access_requests_status_idx on public.access_requests(status, created_at desc);
create index access_requests_email_idx on public.access_requests(email);

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  name text not null,
  limits jsonb not null default '{}'::jsonb,
  features jsonb not null default '{}'::jsonb,
  price_cents integer,
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger plans_touch before update on public.plans
  for each row execute function app.touch_updated_at();

create table public.platform_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email) and char_length(email) <= 254),
  token_hash text not null unique,
  org_name text check (char_length(org_name) <= 120),
  org_id uuid references public.organizations(id) on delete set null,
  plan_id uuid not null references public.plans(id),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  note text check (char_length(note) <= 500),
  access_request_id uuid references public.access_requests(id) on delete set null,
  expires_at timestamptz not null,
  invited_by uuid references auth.users(id) on delete set null,
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index platform_invitations_open_unique on public.platform_invitations(email) where status = 'pending';

create table public.password_reset_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) <= 254),
  status text not null default 'open' check (status in ('open', 'link_generated', 'dismissed')),
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index password_reset_requests_status_idx on public.password_reset_requests(status, created_at desc);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null unique references public.organizations(id) on delete cascade,
  plan_id uuid not null references public.plans(id),
  status text not null default 'active' check (status in ('active', 'trialing', 'past_due', 'canceled')),
  provider text,                      -- null until billing exists
  provider_customer_id text,
  provider_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function app.touch_updated_at();

create table public.org_limit_overrides (
  org_id uuid not null references public.organizations(id) on delete cascade,
  metric text not null,
  limit_value bigint,                 -- null = unlimited
  reason text,
  set_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (org_id, metric)
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  org_id uuid references public.organizations(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_type text not null check (actor_type in ('user', 'admin', 'system')),
  action text not null,
  target_type text,
  target_id text,
  ip_hash text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_org_idx on public.audit_logs(org_id, created_at desc);

create table public.error_logs (
  id bigint generated always as identity primary key,
  level text not null check (level in ('warn', 'error', 'fatal')),
  source text not null,
  code text,
  message text not null,
  context jsonb not null default '{}'::jsonb,
  org_id uuid references public.organizations(id) on delete set null,
  request_id text,
  created_at timestamptz not null default now()
);
create index error_logs_created_idx on public.error_logs(created_at desc);

-- Profile row for every auth user
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(left(coalesce(new.raw_user_meta_data->>'full_name', ''), 120), ''))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- Every organization keeps at least one owner
create or replace function app.enforce_owner_remains() returns trigger
language plpgsql set search_path = '' as $$
declare v_org uuid := coalesce(old.org_id, new.org_id);
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    if exists (select 1 from public.organizations o where o.id = v_org) and not exists (
      select 1 from public.organization_members m
      where m.org_id = v_org and m.role = 'owner' and m.user_id <> old.user_id
    ) then
      raise exception 'organization must keep at least one owner' using errcode = 'P0001';
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger organization_members_owner_guard before update or delete on public.organization_members
  for each row execute function app.enforce_owner_remains();
