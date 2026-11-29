-- Row Level Security. Access classes (docs/database.md §1):
--   A  member read, owner/admin write   B  member read, server write   C  no client access
-- Supabase grants table privileges to anon/authenticated by default; we revoke and re-grant explicitly.

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on public.%I from anon, authenticated', t.tablename);
  end loop;
end $$;

-- service_role (Worker with the secret key) keeps full access; it bypasses RLS by design.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------------- profiles ----------------
grant select, update (full_name, avatar_path, default_org_id) on public.profiles to authenticated;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or app.shares_org_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()) and (default_org_id is null or app.is_org_member(default_org_id)));

-- ---------------- organizations ----------------
grant select, update (name) on public.organizations to authenticated;
create policy organizations_select on public.organizations for select to authenticated
  using (app.is_org_member(id));
create policy organizations_update on public.organizations for update to authenticated
  using (app.has_org_role(id, array['owner']) and status = 'active')
  with check (app.has_org_role(id, array['owner']));
-- creation only through app.create_organization / app.accept_platform_invitation

-- ---------------- organization_members ----------------
grant select, update (role), delete on public.organization_members to authenticated;
create policy members_select on public.organization_members for select to authenticated
  using (app.is_org_member(org_id));
create policy members_update on public.organization_members for update to authenticated
  using (app.has_org_role(org_id, array['owner']))
  with check (app.has_org_role(org_id, array['owner']));
create policy members_delete on public.organization_members for delete to authenticated
  using (app.has_org_role(org_id, array['owner']) or user_id = (select auth.uid()));

-- ---------------- organization_invitations (team invites; approval is admin-only, via Worker) ----------------
grant select, insert (org_id, email, role, expires_at) on public.organization_invitations to authenticated;
grant update (status) on public.organization_invitations to authenticated;
create policy org_invites_select on public.organization_invitations for select to authenticated
  using (app.can_manage_org(org_id));
create policy org_invites_insert on public.organization_invitations for insert to authenticated
  with check (app.can_manage_org(org_id) and expires_at <= now() + interval '30 days');
create policy org_invites_revoke on public.organization_invitations for update to authenticated
  using (app.can_manage_org(org_id) and status in ('pending_approval', 'approved'))
  with check (status = 'revoked');

-- ---------------- plans / subscriptions / limits / usage (read-only for members) ----------------
grant select on public.plans, public.subscriptions, public.org_limit_overrides, public.usage_counters to authenticated;
create policy plans_select on public.plans for select to authenticated
  using (is_public or exists (select 1 from public.subscriptions s where s.plan_id = plans.id and app.is_org_member(s.org_id)));
create policy subscriptions_select on public.subscriptions for select to authenticated using (app.is_org_member(org_id));
create policy overrides_select on public.org_limit_overrides for select to authenticated using (app.is_org_member(org_id));
create policy usage_select on public.usage_counters for select to authenticated using (app.is_org_member(org_id));

-- ---------------- Class A: chatbot configuration & knowledge inputs ----------------
do $$
declare t text;
begin
  foreach t in array array['chatbots', 'chatbot_appearance', 'chatbot_domains', 'chatbot_tools',
                           'chatbot_lead_settings', 'knowledge_sources', 'faq_entries', 'api_actions'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (app.is_org_member(org_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (app.can_manage_org(org_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (app.can_manage_org(org_id)) with check (app.can_manage_org(org_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (app.can_manage_org(org_id))', t || '_delete', t);
  end loop;
end $$;
-- Columns the client must never set directly
revoke insert, update on public.chatbots from authenticated;
grant insert (org_id, name, description, purpose, tone, languages, reply_language_policy, welcome_message,
              fallback_behavior, custom_instructions, model_profile, is_active, test_mode)
  on public.chatbots to authenticated;
grant update (name, description, purpose, tone, languages, reply_language_policy, welcome_message,
              fallback_behavior, custom_instructions, model_profile, is_active, test_mode, deleted_at)
  on public.chatbots to authenticated;
revoke insert, update on public.knowledge_sources from authenticated;
grant insert (org_id, bot_id, type, title, url, settings) on public.knowledge_sources to authenticated;
grant update (title, settings) on public.knowledge_sources to authenticated;
revoke insert, update on public.chatbot_domains from authenticated;
grant insert (org_id, bot_id, hostname, allow_subdomains) on public.chatbot_domains to authenticated;
grant update (allow_subdomains) on public.chatbot_domains to authenticated;

-- ---------------- Class B: member read-only (server writes) ----------------
do $$
declare t text;
begin
  foreach t in array array['knowledge_documents', 'knowledge_chunks', 'crawl_jobs', 'integrations', 'shopify_products',
                           'visitors', 'messages', 'tool_executions', 'analytics_daily', 'question_stats'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (app.is_org_member(org_id))', t || '_select', t);
  end loop;
end $$;

-- Class B with narrow member updates (inbox workflow)
grant select, update (status, labels) on public.conversations to authenticated;
create policy conversations_select on public.conversations for select to authenticated using (app.is_org_member(org_id));
create policy conversations_update on public.conversations for update to authenticated
  using (app.is_org_member(org_id)) with check (app.is_org_member(org_id));
grant select, update (status, labels) on public.leads to authenticated;
create policy leads_select on public.leads for select to authenticated using (app.is_org_member(org_id));
create policy leads_update on public.leads for update to authenticated
  using (app.is_org_member(org_id)) with check (app.is_org_member(org_id));
grant select, update (status, assigned_to) on public.support_requests to authenticated;
create policy support_select on public.support_requests for select to authenticated using (app.is_org_member(org_id));
create policy support_update on public.support_requests for update to authenticated
  using (app.is_org_member(org_id)) with check (app.is_org_member(org_id));

-- ---------------- audit log: org owners/admins may read their org's entries ----------------
grant select on public.audit_logs to authenticated;
create policy audit_select on public.audit_logs for select to authenticated
  using (org_id is not null and app.has_org_role(org_id, array['owner', 'admin']));

-- ---------------- Class C (no policies, no grants): ----------------
-- platform_admins, platform_settings, access_requests, platform_invitations, password_reset_requests,
-- integration_credentials, oauth_states, pending_confirmations, webhook_events, platform_usage_daily,
-- usage_events, error_logs

-- ---------------- functions: deny by default ----------------
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.is_org_member(uuid), app.has_org_role(uuid, text[]), app.can_manage_org(uuid),
  app.shares_org_with(uuid), app.is_platform_admin(), app.current_user_id(),
  app.gen_public_id(text, int) to authenticated;
grant execute on all functions in schema app to service_role;
