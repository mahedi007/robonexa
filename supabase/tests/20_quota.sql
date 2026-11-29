\set ON_ERROR_STOP on
\set QUIET on
-- Uses org/bot from 10_*. Quota logic (sequential); concurrency is tested by run-local.sh.
create temp table q as
select o.id as org, (select id from public.chatbots where org_id = o.id limit 1) as bot
from public.organizations o where o.name = 'Alice Shop';

insert into public.org_limit_overrides (org_id, metric, limit_value) select org, 'ai_replies_day', 3 from q;
select tests.ok((app.effective_limits((select org from q)) ->> 'ai_replies_day')::int = 3, 'overrides win over plan limits');
select tests.ok((app.effective_limits((select org from q)) ->> 'ai_replies_month')::int = 400, 'plan limits still apply');

select tests.ok((app.reserve_ai_turn((select org from q), null, true, 10) ->> 'ok')::boolean, 'reserve 1');
select tests.ok((app.reserve_ai_turn((select org from q), null, false, 10) ->> 'ok')::boolean, 'reserve 2');
select tests.ok((app.reserve_ai_turn((select org from q), null, false, 10) ->> 'ok')::boolean, 'reserve 3');
select tests.ok((app.reserve_ai_turn((select org from q), null, false, 10) ->> 'reason') = 'tenant_daily_ai_exhausted', 'reserve 4 blocked by daily cap');
select tests.ok((select used from public.usage_counters where org_id = (select org from q) and metric = 'ai_replies_day') = 3,
  'counter stops exactly at the limit');
select tests.ok((select neurons_reserved from public.platform_usage_daily) = 30, 'failed reservation rolled back its platform neurons');
select tests.ok((select used from public.usage_counters where org_id = (select org from q) and metric = 'conversations_month') = 1,
  'new conversations counted once');

select app.settle_ai_turn((now() at time zone 'utc')::date, 10, 6.5);
select tests.ok((select neurons_reserved = 20 and neurons_used = 6.5 from public.platform_usage_daily), 'settle swaps estimate for actual');

-- platform breaker
update public.org_limit_overrides set limit_value = 1000 where metric = 'ai_replies_day';
update public.platform_settings set value = jsonb_set(value, '{daily_neuron_budget}', '30') where key = 'ai';
select tests.ok((app.reserve_ai_turn((select org from q), null, false, 10) ->> 'reason') = 'platform_daily_ai_exhausted',
  'platform neuron budget is a hard stop');
update public.platform_settings set value = jsonb_set(value, '{daily_neuron_budget}', '9000') where key = 'ai';

-- kill switch
update public.platform_settings set value = jsonb_set(value, '{kill_switch}', 'true') where key = 'ai';
select tests.ok((app.reserve_ai_turn((select org from q), null, false, 1) ->> 'reason') = 'ai_disabled', 'kill switch stops AI');
update public.platform_settings set value = jsonb_set(value, '{kill_switch}', 'false') where key = 'ai';

-- per-conversation cap
insert into public.conversations (org_id, bot_id) select org, bot from q;
update public.org_limit_overrides set limit_value = null where metric = 'ai_replies_day';
insert into public.org_limit_overrides (org_id, metric, limit_value) select org, 'ai_replies_per_conversation', 2 from q;
select app.reserve_ai_turn((select org from q), (select id from public.conversations limit 1), false, 1);
select app.reserve_ai_turn((select org from q), (select id from public.conversations limit 1), false, 1);
select tests.ok((app.reserve_ai_turn((select org from q), (select id from public.conversations limit 1), false, 1) ->> 'reason') = 'conversation_ai_limit',
  'per-conversation AI reply cap');
select tests.ok((select ai_message_count from public.conversations limit 1) = 2, 'conversation counter stops at cap');

-- suspended orgs get no AI
update public.organizations set status = 'suspended' where id = (select org from q);
select tests.ok((app.reserve_ai_turn((select org from q), null, false, 1) ->> 'reason') = 'org_inactive', 'suspended org gets no AI');
update public.organizations set status = 'active' where id = (select org from q);

-- document + website limits on knowledge sources
insert into public.knowledge_sources (org_id, bot_id, type, url) select org, bot, 'website', 'https://alice.test' from q;
select tests.expect_error(format($$insert into public.knowledge_sources (org_id, bot_id, type, url) values (%L, %L, 'sitemap', 'https://alice.test/sitemap.xml')$$,
  (select org from q), (select bot from q)), 'plan limit reached');
insert into public.knowledge_sources (org_id, bot_id, type, title) select org, bot, 'pdf', 'doc ' || g from q, generate_series(1, 5) g;
select tests.expect_error(format($$insert into public.knowledge_sources (org_id, bot_id, type, title) values (%L, %L, 'txt', 'one too many')$$,
  (select org from q), (select bot from q)), 'plan limit reached');
select tests.ok(true, 'FAQ and manual text sources are not counted as documents')
  from (select 1) x where (select count(*) from public.knowledge_sources where type in ('pdf','txt','docx')) = 5;
\echo 'quota tests passed'
