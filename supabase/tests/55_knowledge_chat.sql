\set ON_ERROR_STOP on
\set QUIET on
-- Phase 3b/3c database functions (no pgvector needed). Uses Bob Tutors (beta plan) from 10_*.
create temp table kb as select id as org from public.organizations where name = 'Bob Tutors';
insert into public.chatbots (org_id, name)
select org, 'Bob Bot' from kb where not exists (select 1 from public.chatbots c where c.org_id = (select org from kb) and c.deleted_at is null);
alter table kb add column bot uuid;
update kb set bot = (select id from public.chatbots where org_id = kb.org and deleted_at is null order by created_at limit 1);
grant select on kb to authenticated;

-- Earlier test files (e.g. 40_vectors in CI) leave pending documents behind; park them so the queue holds only ours.
update public.knowledge_documents set status = 'skipped' where status in ('pending', 'processing');

-- ---------------------------------------------------------------- capacity & limits
select tests.ok((select (public.knowledge_capacity(org) ->> 'pages_limit')::int = 20 and
                        (public.knowledge_capacity(org) ->> 'documents_limit')::int = 5 from kb), 'capacity reports beta limits');

create temp table ws as select public.create_web_source((select bot from kb), 'website', 'https://shop.example.com/',
  'shop.example.com', '{"mode":"site"}', null) as id;
select tests.ok((select public.add_web_documents((select id from ws),
  (select array_agg('https://shop.example.com/p/' || g) || array['https://shop.example.com/p/1', 'ftp://bad'] from generate_series(1, 25) g),
  0::smallint)) = 20, 'add_web_documents stops at the 20-page allowance and skips duplicates/bad URLs');
select tests.ok((select public.add_web_documents((select id from ws), array['https://shop.example.com/p/99'], 1::smallint)) = 0,
  'no more pages once the allowance is used');
select tests.ok((select status from public.knowledge_sources where id = (select id from ws)) = 'processing', 'website source is processing');
select tests.expect_error($$select public.create_web_source((select bot from kb), 'website', 'https://other.example.com/', 'x', '{}', null)$$,
  'plan limit reached');

create temp table docs as
select public.add_document_source((select bot from kb), 'pdf', 'Price list.pdf', E'# Prices\n\nShirt 500 taka', 120000, null) as id
union all select public.add_document_source((select bot from kb), 'text', 'Delivery note', E'Delivery inside Dhaka takes 2 days.', 40, null);
select tests.expect_error($$select public.add_document_source((select bot from kb), 'txt', 'huge.txt', 'x', 30000000, null)$$,
  'plan limit reached: storage_bytes');
select tests.expect_error($$select public.add_document_source((select bot from kb), 'txt', 'empty.txt', '', 10, null)$$, 'empty_document');
do $$ begin
  for i in 1..4 loop perform public.add_document_source((select bot from kb), 'txt', 'f' || i, 'x', 1, null); end loop;
end $$;
select tests.expect_error($$select public.add_document_source((select bot from kb), 'txt', 'sixth', 'x', 1, null)$$, 'plan limit reached');

-- ---------------------------------------------------------------- ingestion
create temp table c1 as select jsonb_array_elements(public.claim_documents(3)) as d;
create temp table c2 as select jsonb_array_elements(public.claim_documents(3)) as d;
select tests.ok((select count(*) from c1) = 3 and (select count(*) from c2) = 3, 'claim_documents hands out batches');
select tests.ok(not exists (select 1 from c1 join c2 on c1.d ->> 'id' = c2.d ->> 'id'), 'a claimed document is not handed out twice');
select tests.ok((select bool_and(status = 'processing' and lease_until > now()) from public.knowledge_documents
                  where id in (select (d ->> 'id')::uuid from c1)), 'claimed documents carry a lease');

create temp table pdfdoc as select id from public.knowledge_documents where source_id = (select id from docs limit 1);
select tests.ok(public.save_document_chunks((select id from pdfdoc), 'Price list', null, 'en', 'h1', null,
  '[{"content":"Shirt 500 taka","heading_path":"Prices","token_count":4,"lang":"en"},{"content":"Pant 900 taka","heading_path":"Prices","token_count":4},{"content":""}]'::jsonb) = 2,
  'save_document_chunks stores non-empty chunks');
select tests.ok((select status from public.knowledge_documents where id = (select id from pdfdoc)) = 'embedding',
  'document waits for embeddings after chunking');
select tests.ok((select chunk_count from public.knowledge_sources where id = (select id from docs limit 1)) = 2, 'source chunk count updated');
select tests.ok(public.save_document_chunks((select id from pdfdoc), null, null, 'en', 'h2', null, '[]'::jsonb) = 0, 'empty content stores no chunks');
select tests.ok((select status from public.knowledge_documents where id = (select id from pdfdoc)) = 'skipped', 'empty content marks the document skipped');

select public.mark_document((select (d ->> 'id')::uuid from (select d from c1 union all select d from c2) x where d ->> 'source_type' = 'website' limit 1), 'error', 'HTTP 404', 404::smallint);
select tests.ok((select count(*) from public.knowledge_documents where source_id = (select id from ws) and status = 'error') = 1,
  'mark_document records failures');
create temp table expect_requeue as select count(*) as n from public.knowledge_documents where source_id = (select id from ws) and status <> 'processing';
select tests.ok(public.requeue_source((select id from ws)) = (select n from expect_requeue), 'requeue_source re-queues every page that is not mid-processing');
select tests.ok(not exists (select 1 from public.knowledge_documents where source_id = (select id from ws) and status = 'error'),
  'failed pages get another chance after a refresh');
select tests.ok((select count(*) from public.knowledge_documents where source_id = (select id from ws) and status = 'pending')
  = (select count(*) from public.knowledge_documents where source_id = (select id from ws) and status <> 'processing'),
  'requeued pages are pending again');

update public.knowledge_documents set status = 'processing', lease_until = now() - interval '1 minute', attempts = 3
 where id = (select id from public.knowledge_documents where source_id = (select id from ws) order by created_at limit 1);
select public.claim_documents(1);
select tests.ok((select count(*) from public.knowledge_documents where source_id = (select id from ws) and status = 'error'
                  and error like '%3 attempts%') = 1, 'documents are given up after three attempts');

-- ---------------------------------------------------------------- FAQs
create temp table faq as select public.save_faq((select bot from kb), null, 'Delivery charge koto?', 'Dhaka-r bhitore 60 taka.') as id;
select tests.ok((select count(*) from public.knowledge_documents where canonical_url = 'faq:' || (select id from faq)) = 1, 'FAQ gets its own document');
update public.knowledge_documents set status = 'ready' where canonical_url = 'faq:' || (select id from faq);
select public.save_faq((select bot from kb), (select id from faq), 'Delivery charge koto?', 'Dhaka-r bhitore 70 taka.');
select tests.ok((select status = 'pending' and raw_markdown like '%70 taka%' from public.knowledge_documents
                  where canonical_url = 'faq:' || (select id from faq)), 'editing an FAQ re-queues it');
select tests.ok(public.delete_faq((select bot from kb), (select id from faq)), 'FAQ deleted');
select tests.ok(not exists (select 1 from public.knowledge_documents where canonical_url = 'faq:' || (select id from faq)), 'deleting an FAQ removes its document');

-- ---------------------------------------------------------------- chat turns
create temp table t1 as select public.chat_begin((select bot from kb), 'visitorhash1', null, 'Delivery charge koto?', 'bn-Latn', 'https://shop.example.com/') as r;
select tests.ok((select (r ->> 'new_conversation')::boolean and jsonb_array_length(r -> 'history') = 0 from t1), 'first message opens a conversation');
create temp table conv as select (r ->> 'conversation_id')::uuid as id from t1;
create temp table before as select coalesce(max(neurons_used), 0) as used, coalesce(max(neurons_reserved), 0) as reserved
  from public.platform_usage_daily where day = (now() at time zone 'utc')::date;
create temp table res as select public.reserve_ai_turn((select org from kb), (select id from conv), true, 30) as r;
select tests.ok((select (r ->> 'ok')::boolean from res), 'AI turn reserved');
select public.chat_finish((select id from conv), 'ai', 'Dhaka-r bhitore 60 taka [S1].', 'bn-Latn', '[{"n":1,"title":"FAQs"}]',
  '@cf/zai-org/glm-4.7-flash', 900, 40, 6.4, 1200, 0.71, (select (r ->> 'day')::date from res), 30);
select tests.ok((select u.neurons_used = b.used + 6.4 and u.neurons_reserved = b.reserved from public.platform_usage_daily u, before b
                  where u.day = (now() at time zone 'utc')::date), 'settlement replaces the estimate with the real cost');

create temp table t2 as select public.chat_begin((select bot from kb), 'visitorhash1', (select id from conv), 'ar Chittagong?', 'bn-Latn', null) as r;
select tests.ok((select (r ->> 'conversation_id')::uuid = (select id from conv) and jsonb_array_length(r -> 'history') = 2
                        and r ->> 'previous_lang' = 'bn-Latn' from t2), 'follow-up continues the conversation with history');
select public.chat_finish((select id from conv), 'fallback', 'Sorry, I don''t know.', 'bn-Latn', null, null, null, null, 0.01, 30, 0.12, null, null);
create temp table t3 as select public.chat_begin((select bot from kb), 'someone-else', (select id from conv), 'hi', 'en', null) as r;
select tests.ok((select (r ->> 'conversation_id')::uuid <> (select id from conv) from t3), 'another visitor cannot join a conversation by id');
select tests.ok((select conversations = 2 and user_messages = 3 and ai_messages = 1 and unanswered = 1
                   from public.analytics_daily where bot_id = (select bot from kb)), 'analytics counters are updated');
select tests.ok((select answer_kind from public.messages where conversation_id = (select id from conv) and role = 'assistant'
                  order by id desc limit 1) = 'fallback', 'assistant messages record the answer kind');

-- ---------------------------------------------------------------- leads
select tests.expect_error($$select public.create_lead((select bot from kb), 'visitorhash1', null, 'Rahim', 'r@x.com', null, null, null, false)$$, 'consent_required');
select tests.expect_error($$select public.create_lead((select bot from kb), 'visitorhash1', null, 'Rahim', null, ' ', null, null, true)$$, 'contact_required');
select tests.expect_error($$select public.create_lead((select bot from kb), 'visitorhash1', null, 'Rahim', 'not-an-email', null, null, null, true)$$, 'invalid_email');
create temp table lead as select public.create_lead((select bot from kb), 'visitorhash1', (select id from conv), ' Rahim ',
  'Rahim@Example.COM', '01700000000', null, 'Bulk order', true) as id;
select tests.ok((select email = 'rahim@example.com' and name = 'Rahim' and source = 'chat' and consent_text <> '' and consent_at is not null
                   from public.leads where id = (select id from lead)), 'lead stored with consent wording from settings');
select tests.ok((select lead_id from public.conversations where id = (select id from conv)) = (select id from lead), 'conversation links to its lead');
create temp table lead2 as select public.create_lead((select bot from kb), 'wrong-visitor', (select id from conv), null, null, '01800000000', null, null, true) as id;
select tests.ok((select conversation_id is null and source = 'form' from public.leads where id = (select id from lead2)),
  'a lead cannot be attached to someone else''s conversation');

-- ---------------------------------------------------------------- lookups
insert into public.chatbot_domains (org_id, bot_id, hostname) select org, bot, 'shop.example.com' from kb;
create temp table wb as select public.widget_bot((select public_id from public.chatbots where id = (select bot from kb))) as r;
select tests.ok((select r ->> 'name' = 'Bob Bot' and r -> 'appearance' ->> 'brand_color' is not null and r -> 'appearance' ->> 'org_id' is null
                        and r -> 'lead' ->> 'consent_text' is not null and jsonb_array_length(r -> 'domains') = 1 and (r ->> 'org_active')::boolean
                   from wb), 'widget_bot returns bot, appearance, lead settings and domains without internal columns');
select tests.ok(public.widget_bot('bot_doesnotexist') is null, 'unknown public id returns null');
select tests.ok((public.bot_access((select bot from kb), 'b0000000-0000-4000-8000-000000000002') ->> 'role') = 'owner', 'bot_access returns the member role');
select tests.ok(public.bot_access((select bot from kb), 'a0000000-0000-4000-8000-000000000001') is null, 'non-members get no access');

-- ---------------------------------------------------------------- AI switch
select tests.ok((public.ai_status() ->> 'enabled')::boolean, 'AI enabled by default');
update public.platform_settings set value = value || '{"kill_switch": true}' where key = 'ai';
select tests.ok(not (public.ai_status() ->> 'enabled')::boolean, 'kill switch disables AI');
update public.platform_settings set value = value || '{"kill_switch": false}' where key = 'ai';

-- ---------------------------------------------------------------- isolation
grant select on conv, ws to authenticated;
set role authenticated;
select tests.login('b0000000-0000-4000-8000-000000000002');
select tests.ok((select count(*) from public.leads) = 2, 'Bob sees his own leads');
select tests.ok((select count(*) from public.messages where conversation_id = (select id from conv)) = 4, 'Bob can read his conversations');
select tests.expect_error($$select public.chat_begin((select bot from kb), 'x', null, 'hi', 'en', null)$$, 'permission denied');
select tests.expect_error($$select public.add_web_documents((select id from ws), array['https://a.b/'], 0::smallint)$$, 'permission denied');
select tests.login('a0000000-0000-4000-8000-000000000001');
select tests.ok((select count(*) from public.leads where bot_id = (select bot from kb)) = 0, 'Alice cannot see Bob''s leads');
select tests.ok((select count(*) from public.knowledge_documents where bot_id = (select bot from kb)) = 0, 'Alice cannot see Bob''s knowledge');
reset role;
\echo 'knowledge + chat tests passed'
