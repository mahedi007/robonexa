-- Invite-only registration (docs/phase2-decisions.md D4). Ready for open registration by setting change.

create or replace function app.audit(
  p_org uuid, p_actor uuid, p_actor_type text, p_action text,
  p_target_type text default null, p_target_id text default null, p_metadata jsonb default '{}'::jsonb
) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs (org_id, actor_user_id, actor_type, action, target_type, target_id, metadata)
  values (p_org, p_actor, p_actor_type, p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb));
$$;

create or replace function app.slugify(p_name text) returns text
language sql immutable set search_path = '' as $$
  select left(trim(both '-' from regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '-', 'g')), 36);
$$;

create or replace function app.new_token() returns text
language sql volatile set search_path = '' as $$
  select translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
$$;

-- Internal: create org + owner membership + subscription. Not callable by clients.
create or replace function app.provision_org(p_user uuid, p_name text, p_plan_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_base text := app.slugify(p_name);
begin
  if char_length(v_base) < 3 then v_base := 'workspace'; end if;
  insert into public.organizations (name, slug, created_by)
  values (left(p_name, 120), v_base || '-' || lower(substr(app.gen_public_id('', 6), 1, 6)), p_user)
  returning id into v_org;
  insert into public.subscriptions (org_id, plan_id) values (v_org, p_plan_id);
  insert into public.organization_members (org_id, user_id, role) values (v_org, p_user, 'owner');
  update public.profiles set default_org_id = coalesce(default_org_id, v_org) where id = p_user;
  return v_org;
end $$;

-- Self-service org creation: only when registration.mode = 'open' (or for platform admins).
create or replace function app.create_organization(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_reg jsonb := coalesce(app.setting('registration'), '{}'::jsonb);
  v_plan uuid;
  v_owned int;
  v_org uuid;
begin
  if v_user is null then raise exception 'unauthenticated' using errcode = 'P0001'; end if;
  if char_length(trim(coalesce(p_name, ''))) = 0 then raise exception 'validation_failed' using errcode = 'P0001'; end if;
  if not app.is_platform_admin() then
    if coalesce(v_reg ->> 'mode', 'invite_only') <> 'open' then
      raise exception 'registration_closed' using errcode = 'P0001';
    end if;
    select count(*) into v_owned from public.organization_members where user_id = v_user and role = 'owner';
    if v_owned >= coalesce((v_reg ->> 'max_orgs_per_user')::int, 1) then
      raise exception 'org_limit_reached' using errcode = 'P0001';
    end if;
  end if;
  select id into v_plan from public.plans where code = coalesce(v_reg ->> 'default_plan', 'beta');
  if v_plan is null then raise exception 'default plan missing' using errcode = 'P0001'; end if;
  v_org := app.provision_org(v_user, trim(p_name), v_plan);
  perform app.audit(v_org, v_user, 'user', 'organization.created', 'organization', v_org::text);
  return v_org;
end $$;

-- Platform admin issues an invitation (called by the Worker with the secret key).
-- Returns the raw token ONCE; only its hash is stored.
create or replace function app.admin_create_platform_invitation(
  p_admin uuid, p_email text, p_org_name text, p_plan_code text, p_expires_days int,
  p_note text default null, p_access_request_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := app.new_token();
  v_plan uuid;
  v_id uuid;
  v_email text := lower(trim(p_email));
begin
  if not exists (select 1 from public.platform_admins where user_id = p_admin) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  select id into v_plan from public.plans where code = p_plan_code;
  if v_plan is null then raise exception 'unknown plan %', p_plan_code using errcode = 'P0001'; end if;
  -- an open invite for the same email is superseded
  update public.platform_invitations set status = 'revoked' where email = v_email and status = 'pending';
  insert into public.platform_invitations
    (email, token_hash, org_name, plan_id, note, access_request_id, expires_at, invited_by)
  values (v_email, app.sha256_hex(v_token), nullif(trim(p_org_name), ''), v_plan, p_note, p_access_request_id,
          now() + make_interval(days => greatest(1, least(coalesce(p_expires_days, 7), 30))), p_admin)
  returning id into v_id;
  if p_access_request_id is not null then
    update public.access_requests set status = 'invited', reviewed_by = p_admin, reviewed_at = now()
     where id = p_access_request_id;
  end if;
  perform app.audit(null, p_admin, 'admin', 'platform_invitation.created', 'platform_invitation', v_id::text,
                    jsonb_build_object('email', v_email, 'plan', p_plan_code));
  return jsonb_build_object('id', v_id, 'token', v_token, 'email', v_email);
end $$;

-- Invitee (signed in through the Supabase invite link) claims the invitation.
create or replace function app.accept_platform_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_inv public.platform_invitations%rowtype;
  v_org uuid;
begin
  if v_user is null then raise exception 'unauthenticated' using errcode = 'P0001'; end if;
  select lower(email) into v_email from auth.users where id = v_user;
  select * into v_inv from public.platform_invitations
   where token_hash = app.sha256_hex(coalesce(p_token, '')) for update;
  if not found or v_inv.status <> 'pending' then raise exception 'invite_invalid' using errcode = 'P0001'; end if;
  if v_inv.expires_at <= now() then
    update public.platform_invitations set status = 'expired' where id = v_inv.id;
    raise exception 'invite_expired' using errcode = 'P0001';
  end if;
  if v_inv.email <> v_email then raise exception 'invite_email_mismatch' using errcode = 'P0001'; end if;

  if v_inv.org_id is not null then
    v_org := v_inv.org_id;
    insert into public.organization_members (org_id, user_id, role) values (v_org, v_user, 'owner')
    on conflict (org_id, user_id) do update set role = 'owner';
  else
    v_org := app.provision_org(v_user, coalesce(v_inv.org_name, 'My workspace'), v_inv.plan_id);
  end if;
  update public.platform_invitations
     set status = 'accepted', accepted_by = v_user, accepted_at = now(), org_id = v_org
   where id = v_inv.id;
  perform app.audit(v_org, v_user, 'user', 'platform_invitation.accepted', 'platform_invitation', v_inv.id::text);
  return v_org;
end $$;

-- Team invites: clients may only create them; status/token are controlled server-side.
create or replace function app.org_invitation_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_requires boolean := coalesce((app.setting('registration') ->> 'team_invites_require_admin_approval')::boolean, true);
begin
  new.email := lower(trim(new.email));
  new.token_hash := null;
  new.invited_by := coalesce(auth.uid(), new.invited_by);
  new.accepted_at := null; new.accepted_by := null;
  if v_requires then
    new.status := 'pending_approval'; new.approved_by := null; new.approved_at := null;
  else
    new.status := 'approved'; new.approved_at := now();
  end if;
  return new;
end $$;
create trigger organization_invitations_defaults before insert on public.organization_invitations
  for each row execute function app.org_invitation_defaults();

-- Admin approves a team invite (or the Worker issues a link for an auto-approved one). Returns token once.
create or replace function app.issue_org_invitation_token(p_admin uuid, p_invitation uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := app.new_token();
  v_inv public.organization_invitations%rowtype;
begin
  select * into v_inv from public.organization_invitations where id = p_invitation for update;
  if not found or v_inv.status not in ('pending_approval', 'approved') then
    raise exception 'invite_invalid' using errcode = 'P0001';
  end if;
  if v_inv.status = 'pending_approval' and not exists (select 1 from public.platform_admins where user_id = p_admin) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  update public.organization_invitations
     set status = 'approved', token_hash = app.sha256_hex(v_token),
         approved_by = coalesce(approved_by, p_admin), approved_at = coalesce(approved_at, now())
   where id = p_invitation;
  perform app.audit(v_inv.org_id, p_admin, 'admin', 'org_invitation.approved', 'org_invitation', p_invitation::text);
  return jsonb_build_object('id', p_invitation, 'token', v_token, 'email', v_inv.email, 'org_id', v_inv.org_id);
end $$;

create or replace function app.accept_org_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_inv public.organization_invitations%rowtype;
begin
  if v_user is null then raise exception 'unauthenticated' using errcode = 'P0001'; end if;
  select lower(email) into v_email from auth.users where id = v_user;
  select * into v_inv from public.organization_invitations
   where token_hash = app.sha256_hex(coalesce(p_token, '')) for update;
  if not found or v_inv.status <> 'approved' then raise exception 'invite_invalid' using errcode = 'P0001'; end if;
  if v_inv.expires_at <= now() then
    update public.organization_invitations set status = 'expired' where id = v_inv.id;
    raise exception 'invite_expired' using errcode = 'P0001';
  end if;
  if v_inv.email <> v_email then raise exception 'invite_email_mismatch' using errcode = 'P0001'; end if;
  insert into public.organization_members (org_id, user_id, role) values (v_inv.org_id, v_user, v_inv.role)
  on conflict (org_id, user_id) do nothing;
  update public.organization_invitations set status = 'accepted', accepted_by = v_user, accepted_at = now()
   where id = v_inv.id;
  update public.profiles set default_org_id = coalesce(default_org_id, v_inv.org_id) where id = v_user;
  perform app.audit(v_inv.org_id, v_user, 'user', 'org_invitation.accepted', 'org_invitation', v_inv.id::text);
  return v_inv.org_id;
end $$;

-- Public "forgot password" while emails are delivered manually (D2). Called by the Worker.
create or replace function app.request_password_reset(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  -- Always succeed silently (no account enumeration); only record known users, at most one open request.
  if v_user is not null and not exists (
    select 1 from public.password_reset_requests where user_id = v_user and status = 'open'
  ) then
    insert into public.password_reset_requests (user_id, email) values (v_user, lower(trim(p_email)));
  end if;
end $$;

revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.is_org_member(uuid), app.has_org_role(uuid, text[]), app.can_manage_org(uuid),
  app.shares_org_with(uuid), app.is_platform_admin(), app.current_user_id(), app.gen_public_id(text, int),
  app.create_organization(text), app.accept_platform_invitation(text), app.accept_org_invitation(text)
  to authenticated;
grant execute on all functions in schema app to service_role;
