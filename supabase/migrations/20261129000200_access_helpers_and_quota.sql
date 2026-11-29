-- Access helpers used by RLS, plus concurrency-safe quota accounting (docs/database.md §5).

create or replace function app.current_user_id() returns uuid
language sql stable set search_path = '' as $$ select auth.uid() $$;

create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins a where a.user_id = (select auth.uid()));
$$;

create or replace function app.is_org_member(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    where m.org_id = p_org and m.user_id = (select auth.uid())
  );
$$;

create or replace function app.has_org_role(p_org uuid, p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    where m.org_id = p_org and m.user_id = (select auth.uid()) and m.role = any (p_roles)
  );
$$;

-- Owner/admin of an ACTIVE (not suspended) organization
create or replace function app.can_manage_org(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    join public.organizations o on o.id = m.org_id
    where m.org_id = p_org and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin') and o.status = 'active'
  );
$$;

create or replace function app.shares_org_with(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members a
    join public.organization_members b on a.org_id = b.org_id
    where a.user_id = (select auth.uid()) and b.user_id = p_user
  );
$$;

create or replace function app.setting(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select value from public.platform_settings where key = p_key;
$$;

-- ---------------------------------------------------------------------------
-- Usage accounting
-- ---------------------------------------------------------------------------
create table public.usage_counters (
  org_id uuid not null references public.organizations(id) on delete cascade,
  metric text not null,
  period text not null check (period in ('day', 'month')),
  period_start date not null,
  used bigint not null default 0 check (used >= 0),
  primary key (org_id, metric, period, period_start)
);

create table public.platform_usage_daily (
  day date primary key,
  neurons_reserved numeric not null default 0 check (neurons_reserved >= 0),
  neurons_used numeric not null default 0 check (neurons_used >= 0),
  ai_requests bigint not null default 0
);

create table public.usage_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  metric text not null,
  amount numeric not null,
  ref_type text,
  ref_id text,
  created_at timestamptz not null default now()
);
create index usage_events_org_idx on public.usage_events(org_id, created_at);

-- Plan limits merged with per-org overrides. Missing key = unlimited (null).
create or replace function app.effective_limits(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(p.limits, '{}'::jsonb) || coalesce(
    (select jsonb_object_agg(o.metric, o.limit_value) from public.org_limit_overrides o where o.org_id = p_org),
    '{}'::jsonb)
  from public.subscriptions s
  join public.plans p on p.id = s.plan_id
  where s.org_id = p_org;
$$;

create or replace function app.limit_of(p_org uuid, p_metric text) returns bigint
language sql stable security definer set search_path = '' as $$
  select (app.effective_limits(p_org) ->> p_metric)::bigint;
$$;

-- Guarded increment: succeeds only if used + amount <= limit (null limit = unlimited).
-- Concurrent callers serialise on the counter row lock, so limits can't be overshot.
create or replace function app.bump(
  p_org uuid, p_metric text, p_period text, p_period_start date, p_amount bigint, p_limit bigint
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.usage_counters (org_id, metric, period, period_start)
  values (p_org, p_metric, p_period, p_period_start)
  on conflict do nothing;
  update public.usage_counters
     set used = used + p_amount
   where org_id = p_org and metric = p_metric and period = p_period and period_start = p_period_start
     and (p_limit is null or used + p_amount <= p_limit);
  return found;
end $$;

-- Reserve one AI reply before calling Workers AI. All-or-nothing across platform + tenant limits.
create or replace function app.reserve_ai_turn(
  p_org uuid, p_conversation uuid, p_is_new_conversation boolean, p_est_neurons numeric
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_month date := date_trunc('month', now() at time zone 'utc')::date;
  v_limits jsonb := app.effective_limits(p_org);
  v_ai jsonb := app.setting('ai');
  v_budget numeric := coalesce((v_ai ->> 'daily_neuron_budget')::numeric, 0);
  v_status text;
begin
  if coalesce((v_ai ->> 'kill_switch')::boolean, false) then
    return jsonb_build_object('ok', false, 'reason', 'ai_disabled');
  end if;
  select status into v_status from public.organizations where id = p_org;
  if v_status is distinct from 'active' then
    return jsonb_build_object('ok', false, 'reason', 'org_inactive');
  end if;
  if v_limits is null then
    return jsonb_build_object('ok', false, 'reason', 'no_subscription');
  end if;

  begin
    insert into public.platform_usage_daily (day) values (v_day) on conflict do nothing;
    update public.platform_usage_daily
       set neurons_reserved = neurons_reserved + p_est_neurons, ai_requests = ai_requests + 1
     where day = v_day and neurons_used + neurons_reserved + p_est_neurons <= v_budget;
    if not found then
      raise exception 'platform_daily_ai_exhausted' using errcode = 'P0001';
    end if;

    if not app.bump(p_org, 'ai_replies_day', 'day', v_day, 1, (v_limits ->> 'ai_replies_day')::bigint) then
      raise exception 'tenant_daily_ai_exhausted' using errcode = 'P0001';
    end if;
    if not app.bump(p_org, 'ai_replies_month', 'month', v_month, 1, (v_limits ->> 'ai_replies_month')::bigint) then
      raise exception 'tenant_monthly_ai_exhausted' using errcode = 'P0001';
    end if;
    if p_is_new_conversation and not app.bump(p_org, 'conversations_month', 'month', v_month, 1,
                                              (v_limits ->> 'conversations_month')::bigint) then
      raise exception 'tenant_monthly_conversations_exhausted' using errcode = 'P0001';
    end if;
    if p_conversation is not null then
      update public.conversations
         set ai_message_count = ai_message_count + 1
       where id = p_conversation and org_id = p_org
         and ((v_limits ->> 'ai_replies_per_conversation') is null
              or ai_message_count + 1 <= (v_limits ->> 'ai_replies_per_conversation')::int);
      if not found then
        raise exception 'conversation_ai_limit' using errcode = 'P0001';
      end if;
    end if;
  exception when sqlstate 'P0001' then
    -- the inner block's savepoint rolls back every increment above
    return jsonb_build_object('ok', false, 'reason', sqlerrm);
  end;
  return jsonb_build_object('ok', true, 'day', v_day, 'reserved', p_est_neurons);
end $$;

-- Replace the estimate with the measured cost once the reply finished (or failed: actual = 0).
create or replace function app.settle_ai_turn(p_day date, p_est_neurons numeric, p_actual_neurons numeric)
returns void
language sql security definer set search_path = '' as $$
  update public.platform_usage_daily
     set neurons_reserved = greatest(0, neurons_reserved - p_est_neurons),
         neurons_used = neurons_used + greatest(0, p_actual_neurons)
   where day = p_day;
$$;

-- Generic count limit for row-based metrics (chatbots, documents, team members, websites).
-- Advisory lock per (org, metric) makes the count-then-insert race-free.
create or replace function app.enforce_count_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_metric text := tg_argv[0];
  v_where text := coalesce(tg_argv[1], 'true');
  v_limit bigint := app.limit_of(new.org_id, v_metric);
  v_count bigint;
begin
  if v_limit is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.org_id::text || ':' || v_metric, 0));
  execute format('select count(*) from %I.%I where org_id = $1 and (%s)', tg_table_schema, tg_table_name, v_where)
    into v_count using new.org_id;
  if v_count >= v_limit then
    raise exception 'plan limit reached: %', v_metric using errcode = 'P0002', hint = v_metric;
  end if;
  return new;
end $$;

create trigger organization_members_limit before insert on public.organization_members
  for each row execute function app.enforce_count_limit('team_members');
