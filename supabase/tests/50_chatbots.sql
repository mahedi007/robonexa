\set ON_ERROR_STOP on
\set QUIET on
-- Phase 3a chatbot management. Uses users/orgs from 10_*: alice owns "Alice Shop" (1 bot, beta limit 1), erin is a member.
create temp table cb as
select o.id as org, b.id as bot from public.organizations o join public.chatbots b on b.org_id = o.id
where o.name = 'Alice Shop' and b.deleted_at is null limit 1;
grant select on cb to authenticated;

select tests.ok((select count(*) from public.chatbot_appearance a join cb on a.bot_id = cb.bot) = 1,
  'existing chatbot got appearance defaults (backfill)');
select tests.ok((select count(*) from public.chatbot_lead_settings l join cb on l.bot_id = cb.bot) = 1,
  'existing chatbot got lead-capture defaults (backfill)');

set role authenticated;
select tests.login('a0000000-0000-4000-8000-000000000001');
-- beta plan allows 1 chatbot, so duplicating is blocked by the plan limit
select tests.expect_error($$select public.duplicate_chatbot((select bot from cb))$$, 'plan limit reached');
reset role;
update public.org_limit_overrides set limit_value = 2 where metric = 'chatbots';
insert into public.org_limit_overrides (org_id, metric, limit_value) select org, 'chatbots', 2 from cb
  on conflict (org_id, metric) do update set limit_value = 2;
update public.chatbot_appearance set brand_color = '#16a34a', suggested_questions = array['Delivery koto?'] where bot_id = (select bot from cb);

set role authenticated;
select tests.login('a0000000-0000-4000-8000-000000000001');
create temp table dup as select public.duplicate_chatbot((select bot from cb)) as id;
select tests.ok((select name from public.chatbots where id = (select id from dup)) like '% (copy)', 'duplicate is named "(copy)"');
select tests.ok((select not is_active and test_mode from public.chatbots where id = (select id from dup)), 'duplicate starts inactive, in test mode');
select tests.ok((select brand_color from public.chatbot_appearance where bot_id = (select id from dup)) = '#16a34a', 'duplicate copies appearance');
select tests.ok((select public_id from public.chatbots where id = (select id from dup)) <> (select public_id from public.chatbots where id = (select bot from cb)),
  'duplicate gets its own public id');
select tests.expect_error($$insert into public.chatbot_appearance (bot_id, org_id) select bot, org from cb$$, '42501');
-- owner can edit appearance
update public.chatbot_appearance set position = 'bottom-left' where bot_id = (select bot from cb);
select tests.ok((select position from public.chatbot_appearance where bot_id = (select bot from cb)) = 'bottom-left', 'owner can update appearance');
-- soft delete frees the plan slot
update public.chatbots set deleted_at = now() where id = (select id from dup);
select tests.ok(public.duplicate_chatbot((select bot from cb)) is not null, 'soft-deleted chatbots do not count toward the limit');

-- members can't change bots or duplicate them
select tests.login('e0000000-0000-4000-8000-000000000005');
update public.chatbot_appearance set position = 'bottom-right' where bot_id = (select bot from cb);
select tests.expect_error($$select public.duplicate_chatbot((select bot from cb))$$, 'not_found');
-- other tenants can't duplicate either
select tests.login('b0000000-0000-4000-8000-000000000002');
select tests.expect_error($$select public.duplicate_chatbot((select bot from cb))$$, 'not_found');
reset role;
select tests.ok((select position from public.chatbot_appearance where bot_id = (select bot from cb)) = 'bottom-left', 'member update changed nothing');
\echo 'chatbot management tests passed'
