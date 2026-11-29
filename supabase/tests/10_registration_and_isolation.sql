\set ON_ERROR_STOP on
\set QUIET on
-- Users (as superuser = how Supabase Auth would create them)
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'alice@test.dev'),
  ('b0000000-0000-4000-8000-000000000002', 'bob@test.dev'),
  ('c0000000-0000-4000-8000-000000000003', 'carol@test.dev'),
  ('d0000000-0000-4000-8000-000000000004', 'admin@test.dev'),
  ('e0000000-0000-4000-8000-000000000005', 'erin@test.dev'),
  ('f0000000-0000-4000-8000-000000000006', 'frank@test.dev'),
  ('90000000-0000-4000-8000-000000000007', 'gina@test.dev');
insert into public.platform_admins (user_id) values ('d0000000-0000-4000-8000-000000000004');

select tests.ok((select count(*) from public.profiles) = 7, 'profile row created for every auth user');

-- ===================== Invite-only registration =====================
insert into tests.tokens
select 'alice', (app.admin_create_platform_invitation('d0000000-0000-4000-8000-000000000004', 'Alice@Test.dev', 'Alice Shop', 'beta', 7)) ->> 'token';
insert into tests.tokens
select 'bob', (app.admin_create_platform_invitation('d0000000-0000-4000-8000-000000000004', 'bob@test.dev', 'Bob Tutors', 'beta', 7)) ->> 'token';
insert into tests.tokens
select 'expired', (app.admin_create_platform_invitation('d0000000-0000-4000-8000-000000000004', 'frank@test.dev', null, 'beta', 7)) ->> 'token';
update public.platform_invitations set expires_at = now() - interval '1 minute' where email = 'frank@test.dev';

select tests.ok(
  (select count(*) from public.platform_invitations i join tests.tokens t on i.token_hash = app.sha256_hex(t.token)) = 3
  and not exists (select 1 from public.platform_invitations i join tests.tokens t on i.token_hash = t.token),
  'only token hashes are stored, never raw invite tokens');
select tests.expect_error($$select app.admin_create_platform_invitation('a0000000-0000-4000-8000-000000000001','x@test.dev',null,'beta',7)$$, 'forbidden');

set role authenticated;
select tests.login('a0000000-0000-4000-8000-000000000001');
select tests.ok(public.accept_platform_invitation((select token from tests.tokens where name = 'alice')) is not null,
  'invitee accepts invitation and gets an organization');
select tests.ok((select count(*) from public.organizations) = 1 and (select name from public.organizations) = 'Alice Shop',
  'alice sees exactly her organization');
select tests.ok((select role from public.organization_members where user_id = auth.uid()) = 'owner', 'alice is owner');
select tests.expect_error($$select public.accept_platform_invitation((select token from tests.tokens where name='alice'))$$, 'invite_invalid');

select tests.login('90000000-0000-4000-8000-000000000007');
select tests.expect_error($$select public.accept_platform_invitation((select token from tests.tokens where name='bob'))$$, 'invite_email_mismatch');
select tests.login('f0000000-0000-4000-8000-000000000006');
select tests.expect_error($$select public.accept_platform_invitation((select token from tests.tokens where name='expired'))$$, 'invite_expired');
select tests.expect_error($$select public.accept_platform_invitation('made-up-token')$$, 'invite_invalid');

select tests.login('b0000000-0000-4000-8000-000000000002');
select public.accept_platform_invitation((select token from tests.tokens where name = 'bob'));

select tests.login('c0000000-0000-4000-8000-000000000003');
select tests.expect_error($$select public.create_organization('Carol Co')$$, 'registration_closed');
select tests.ok((select count(*) from public.organizations) = 0, 'uninvited user sees no organizations');
select tests.expect_error($$select * from public.platform_invitations$$, '42501');
select tests.expect_error($$select * from public.access_requests$$, '42501');
select tests.expect_error($$select * from public.integration_credentials$$, '42501');
select tests.expect_error($$select * from public.platform_settings$$, '42501');
select tests.expect_error($$select public.admin_create_platform_invitation('d0000000-0000-4000-8000-000000000004','z@test.dev',null,'beta',7)$$, '42501');
select tests.expect_error($$select public.reserve_ai_turn(gen_random_uuid(), null, true, 1)$$, '42501');
select tests.expect_error($$select app.provision_org(auth.uid(), 'sneaky', (select id from public.plans limit 1))$$, '42501');
select tests.expect_error($$insert into public.organizations (name, slug) values ('x', 'x-org')$$, '42501');
reset role;

-- ===================== Tenant isolation =====================
set role authenticated;
select tests.login('a0000000-0000-4000-8000-000000000001');
insert into public.chatbots (org_id, name) select id, 'Alice Bot' from public.organizations;
select tests.ok((select public_id like 'bot\_%' from public.chatbots), 'chatbot gets a brand-neutral public id');
select tests.expect_error($$insert into public.chatbots (org_id, name) select id, 'Second' from public.organizations$$, 'plan limit reached');
select tests.expect_error($$insert into public.chatbots (org_id, name, public_id) select id, 'x', 'bot_custom' from public.organizations$$, '42501');
reset role;
-- capture ids as superuser
create temp table ids as
select (select org_id from public.organization_members where user_id = 'a0000000-0000-4000-8000-000000000001') as org_a,
       (select org_id from public.organization_members where user_id = 'b0000000-0000-4000-8000-000000000002') as org_b,
       (select id from public.chatbots limit 1) as bot_a;
grant select on ids to authenticated;

set role authenticated;
select tests.login('a0000000-0000-4000-8000-000000000001');
select tests.expect_error(format($$insert into public.chatbots (org_id, name) values (%L, 'Into Bob')$$, (select org_b from ids)), '42501');
select tests.login('b0000000-0000-4000-8000-000000000002');
select tests.ok((select count(*) from public.chatbots) = 0, 'bob cannot see alice''s chatbot');
update public.chatbots set name = 'hacked' where id = (select bot_a from ids);
select tests.ok((select count(*) from public.organizations) = 1, 'bob sees only his organization');
reset role;
select tests.ok((select name from public.chatbots) = 'Alice Bot', 'bob''s update of alice''s chatbot changed nothing');

-- Composite foreign keys stop cross-tenant references even for server code
select tests.expect_error(format($$insert into public.knowledge_sources (org_id, bot_id, type, url) values (%L, %L, 'url', 'https://x.test')$$,
  (select org_b from ids), (select bot_a from ids)), '23503');

-- anon has nothing
set role anon;
select tests.expect_error($$select * from public.chatbots$$, '42501');
select tests.expect_error($$select * from public.organizations$$, '42501');
reset role;

-- ===================== Team invites (admin approval in beta) =====================
set role authenticated;
select tests.login('a0000000-0000-4000-8000-000000000001');
select tests.expect_error(format($$insert into public.organization_invitations (org_id, email, role, status) values (%L, 'erin@test.dev', 'member', 'approved')$$, (select org_a from ids)), '42501');
insert into public.organization_invitations (org_id, email, role) select org_a, 'Erin@Test.dev', 'member' from ids;
select tests.ok((select status from public.organization_invitations) = 'pending_approval', 'team invite waits for admin approval');
select tests.ok((select email from public.organization_invitations) = 'erin@test.dev', 'invite email normalised to lowercase');
reset role;
select tests.expect_error(format($$select app.issue_org_invitation_token('a0000000-0000-4000-8000-000000000001', %L)$$,
  (select id from public.organization_invitations)), 'forbidden');
insert into tests.tokens select 'erin', app.issue_org_invitation_token('d0000000-0000-4000-8000-000000000004',
  (select id from public.organization_invitations)) ->> 'token';

set role authenticated;
select tests.login('e0000000-0000-4000-8000-000000000005');
select tests.ok(public.accept_org_invitation((select token from tests.tokens where name = 'erin')) = (select org_a from ids),
  'approved teammate joins the organization');
select tests.ok((select count(*) from public.chatbots) = 1, 'teammate sees the org''s chatbot');
select tests.expect_error(format($$insert into public.knowledge_sources (org_id, bot_id, type, url) values (%L, %L, 'url', 'https://x.test')$$,
  (select org_a from ids), (select bot_a from ids)), '42501'); -- members can't write config
select tests.login('a0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from public.profiles) = 2, 'alice sees her own and her teammate''s profile only');
reset role;

-- team member limit (beta: 2)
select tests.expect_error(format($$insert into public.organization_members (org_id, user_id, role) values (%L, 'f0000000-0000-4000-8000-000000000006', 'member')$$,
  (select org_a from ids)), 'plan limit reached');
-- last owner can't be removed or demoted
select tests.expect_error(format($$delete from public.organization_members where org_id = %L and user_id = 'a0000000-0000-4000-8000-000000000001'$$, (select org_a from ids)), 'at least one owner');
select tests.expect_error(format($$update public.organization_members set role = 'admin' where org_id = %L and user_id = 'a0000000-0000-4000-8000-000000000001'$$, (select org_a from ids)), 'at least one owner');

-- ===================== Column-level grants =====================
insert into public.leads (org_id, bot_id, name, email, consent_text, consent_at)
select org_a, bot_a, 'Visitor', 'v@test.dev', 'I agree', now() from ids;
set role authenticated;
select tests.login('a0000000-0000-4000-8000-000000000001');
update public.leads set status = 'contacted';
select tests.ok((select status from public.leads) = 'contacted', 'members can update lead status');
select tests.expect_error($$update public.leads set email = 'changed@test.dev'$$, '42501');
select tests.expect_error($$insert into public.leads (org_id, bot_id, consent_text, consent_at) select org_id, id, 'x', now() from public.chatbots$$, '42501');
select tests.expect_error($$insert into public.messages (org_id, conversation_id, role) values (gen_random_uuid(), gen_random_uuid(), 'user')$$, '42501');
reset role;

-- ===================== Suspension =====================
update public.organizations set status = 'suspended' where id = (select org_a from ids);
set role authenticated;
select tests.login('a0000000-0000-4000-8000-000000000001');
update public.chatbots set name = 'while suspended';
reset role;
select tests.ok((select name from public.chatbots) = 'Alice Bot', 'suspended organizations cannot change config');
update public.organizations set status = 'active' where id = (select org_a from ids);

-- ===================== Open-registration switch =====================
update public.platform_settings set value = jsonb_set(value, '{mode}', '"open"') where key = 'registration';
set role authenticated;
select tests.login('c0000000-0000-4000-8000-000000000003');
select tests.ok(public.create_organization('Carol Co') is not null, 'open mode allows self-service org creation');
select tests.expect_error($$select public.create_organization('Carol Two')$$, 'org_limit_reached');
reset role;
update public.platform_settings set value = jsonb_set(value, '{mode}', '"invite_only"') where key = 'registration';

-- ===================== Audit trail =====================
select tests.ok((select count(*) from public.audit_logs where action like '%invitation%') >= 5, 'invitation actions are audit-logged');
\echo 'registration + isolation tests passed'
