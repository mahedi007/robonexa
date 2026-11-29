\set ON_ERROR_STOP on
\set QUIET on
-- Every public table must have RLS enabled (pre-launch checklist item #1).
select tests.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
), 'RLS enabled on every public table');
-- anon holds no table privileges at all
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'
), 'anon has zero table grants');
-- Class C tables: no privileges for authenticated
select tests.ok(not exists (
  select 1 from information_schema.role_table_grants
  where grantee = 'authenticated' and table_schema = 'public'
    and table_name in ('platform_admins', 'platform_settings', 'access_requests', 'platform_invitations',
                       'password_reset_requests', 'integration_credentials', 'oauth_states',
                       'pending_confirmations', 'webhook_events', 'platform_usage_daily', 'usage_events', 'error_logs')
), 'class C tables are closed to signed-in users');
-- No public function is executable by anon
select tests.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app') and has_function_privilege('anon', p.oid, 'execute')
), 'anon can execute no app/public functions');
-- Security-definer functions pin search_path
select tests.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app') and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')
), 'every security-definer function sets search_path');
\echo 'RLS coverage tests passed'
