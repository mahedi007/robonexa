-- PostgREST exposes the public schema only. These wrappers are the RPC surface; app.* stays private.

-- Callable by signed-in users
create or replace function public.create_organization(p_name text) returns uuid
language sql security invoker set search_path = '' as $$ select app.create_organization(p_name) $$;
create or replace function public.accept_platform_invitation(p_token text) returns uuid
language sql security invoker set search_path = '' as $$ select app.accept_platform_invitation(p_token) $$;
create or replace function public.accept_org_invitation(p_token text) returns uuid
language sql security invoker set search_path = '' as $$ select app.accept_org_invitation(p_token) $$;

-- Worker-only (secret key → service_role)
create or replace function public.admin_create_platform_invitation(
  p_admin uuid, p_email text, p_org_name text, p_plan_code text, p_expires_days int,
  p_note text default null, p_access_request_id uuid default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select app.admin_create_platform_invitation(p_admin, p_email, p_org_name, p_plan_code, p_expires_days, p_note, p_access_request_id)
$$;
create or replace function public.issue_org_invitation_token(p_admin uuid, p_invitation uuid) returns jsonb
language sql security invoker set search_path = '' as $$ select app.issue_org_invitation_token(p_admin, p_invitation) $$;
create or replace function public.request_password_reset(p_email text) returns void
language sql security invoker set search_path = '' as $$ select app.request_password_reset(p_email) $$;
create or replace function public.reserve_ai_turn(
  p_org uuid, p_conversation uuid, p_is_new_conversation boolean, p_est_neurons numeric
) returns jsonb language sql security invoker set search_path = '' as $$
  select app.reserve_ai_turn(p_org, p_conversation, p_is_new_conversation, p_est_neurons)
$$;
create or replace function public.settle_ai_turn(p_day date, p_est_neurons numeric, p_actual_neurons numeric)
returns void language sql security invoker set search_path = '' as $$
  select app.settle_ai_turn(p_day, p_est_neurons, p_actual_neurons)
$$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.create_organization(text), public.accept_platform_invitation(text),
  public.accept_org_invitation(text) to authenticated;
grant execute on all functions in schema public to service_role;
-- Future functions are private unless granted explicitly
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema app revoke execute on functions from public, anon, authenticated;
