-- Phase 3b/3c: knowledge ingestion pipeline, chat turns, leads, analytics counters.
-- Everything here is called by the API Worker with the secret key (service_role) through public.* wrappers.
-- Functions that touch the vector column live in 20261206000200_retrieval_embeddings.sql.

-- ---------------------------------------------------------------- knowledge documents
alter table public.knowledge_documents
  add column raw_markdown text,                       -- uploads, manual text and FAQs (web pages are re-fetched instead)
  add column depth smallint not null default 0,       -- crawl depth from the start URL
  add column attempts smallint not null default 0,
  add column lease_until timestamptz,                 -- processing lease, so two workers never fetch the same page
  add column updated_at timestamptz not null default now();
alter table public.knowledge_documents drop constraint if exists knowledge_documents_status_check;
alter table public.knowledge_documents add constraint knowledge_documents_status_check
  check (status in ('pending', 'processing', 'embedding', 'ready', 'skipped', 'error'));
create index knowledge_documents_work_idx on public.knowledge_documents(created_at)
  where status in ('pending', 'processing');
create trigger knowledge_documents_touch before update on public.knowledge_documents
  for each row execute function app.touch_updated_at();

alter table public.knowledge_chunks add column embed_lease_until timestamptz;

-- What kind of answer each assistant message was (analytics + debugging).
alter table public.messages add column answer_kind text
  check (answer_kind in ('ai', 'smalltalk', 'fallback', 'no_ai', 'error'));

-- Grounding gate is the cosine similarity of the best chunk (provisional; tuned with the chat eval).
alter table public.chatbots alter column grounding_threshold set default 0.25;
update public.chatbots set grounding_threshold = 0.25 where grounding_threshold = 0.015;

-- Per-language model routing (model page check 6 Dec 2026: Granite's supported languages aren't listed,
-- so Bangla and Banglish go to GLM-4.7-Flash, which lists 100+ languages).
update public.platform_settings
   set value = value || jsonb_build_object(
     'routing', jsonb_build_object(
       'en', '@cf/ibm-granite/granite-4.0-h-micro',
       'bn', '@cf/zai-org/glm-4.7-flash',
       'bn-Latn', '@cf/zai-org/glm-4.7-flash',
       'mixed', '@cf/zai-org/glm-4.7-flash'),
     'max_output_tokens', 450)
 where key = 'ai';

-- ---------------------------------------------------------------- helpers
create or replace function app.bump_analytics(p_org uuid, p_bot uuid, p_field text, p_n int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_field not in ('conversations', 'user_messages', 'ai_messages', 'leads', 'unanswered', 'no_ai_fallbacks') then
    raise exception 'bad analytics field %', p_field;
  end if;
  execute format(
    'insert into public.analytics_daily (bot_id, org_id, day, %1$I) values ($1, $2, (now() at time zone ''utc'')::date, $3)
     on conflict (bot_id, day) do update set %1$I = public.analytics_daily.%1$I + excluded.%1$I', p_field)
    using p_bot, p_org, p_n;
end $$;

-- Neurons spent outside a reserved chat turn (embeddings for ingestion, retrieval for fallbacks).
create or replace function app.record_neurons(p_neurons numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'utc')::date;
begin
  if coalesce(p_neurons, 0) <= 0 then return; end if;
  insert into public.platform_usage_daily (day) values (v_day) on conflict do nothing;
  update public.platform_usage_daily set neurons_used = neurons_used + p_neurons where day = v_day;
end $$;

-- Is AI allowed right now? (kill switch + platform daily neuron budget)
create or replace function app.ai_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', not coalesce((s.value ->> 'kill_switch')::boolean, false)
               and coalesce(u.neurons_used + u.neurons_reserved, 0) < coalesce((s.value ->> 'daily_neuron_budget')::numeric, 0),
    'settings', s.value,
    'neurons_used_today', coalesce(u.neurons_used, 0))
  from public.platform_settings s
  left join public.platform_usage_daily u on u.day = (now() at time zone 'utc')::date
  where s.key = 'ai';
$$;

create or replace function app.knowledge_capacity(p_org uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pages_used', (select count(*) from public.knowledge_documents d join public.knowledge_sources s on s.id = d.source_id
                    where d.org_id = p_org and s.type in ('website', 'sitemap', 'url')),
    'pages_limit', app.limit_of(p_org, 'indexed_pages'),
    'documents_used', (select count(*) from public.knowledge_sources where org_id = p_org and type in ('pdf', 'txt', 'docx')),
    'documents_limit', app.limit_of(p_org, 'documents'),
    'websites_used', (select count(*) from public.knowledge_sources where org_id = p_org and type in ('website', 'sitemap')),
    'websites_limit', app.limit_of(p_org, 'websites'),
    'bytes_used', (select coalesce(sum(bytes), 0) from public.knowledge_sources where org_id = p_org),
    'bytes_limit', app.limit_of(p_org, 'storage_bytes'));
$$;

create or replace function app.refresh_source_stats(p_source uuid)
returns void language sql security definer set search_path = '' as $$
  update public.knowledge_sources s set
    page_count = (select count(*) from public.knowledge_documents d where d.source_id = s.id and d.status = 'ready'),
    chunk_count = (select count(*) from public.knowledge_chunks c join public.knowledge_documents d on d.id = c.document_id
                    where d.source_id = s.id),
    status = case
      when exists (select 1 from public.knowledge_documents d where d.source_id = s.id and d.status in ('pending', 'processing', 'embedding')) then 'processing'
      when exists (select 1 from public.knowledge_documents d where d.source_id = s.id and d.status = 'ready') then 'ready'
      when exists (select 1 from public.knowledge_documents d where d.source_id = s.id and d.status = 'error') then 'error'
      when exists (select 1 from public.knowledge_documents d where d.source_id = s.id) then 'ready'
      else s.status end,
    error = case
      when exists (select 1 from public.knowledge_documents d where d.source_id = s.id and d.status = 'ready') then null
      else (select d.error from public.knowledge_documents d where d.source_id = s.id and d.status = 'error'
             order by d.updated_at desc limit 1) end,
    last_synced_at = case
      when exists (select 1 from public.knowledge_documents d where d.source_id = s.id and d.status in ('pending', 'processing', 'embedding'))
      then s.last_synced_at else now() end
  where s.id = p_source;
$$;

-- ---------------------------------------------------------------- creating sources
create or replace function app.create_web_source(
  p_bot uuid, p_type text, p_url text, p_title text, p_settings jsonb, p_user uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_bot public.chatbots; v_id uuid;
begin
  if p_type not in ('website', 'url') then raise exception 'bad source type'; end if;
  select * into v_bot from public.chatbots where id = p_bot and deleted_at is null;
  if not found then raise exception 'not_found'; end if;
  insert into public.knowledge_sources (org_id, bot_id, type, title, url, settings, status, created_by)
  values (v_bot.org_id, p_bot, p_type, left(p_title, 200), p_url, coalesce(p_settings, '{}'::jsonb), 'processing', p_user)
  returning id into v_id;   -- the websites limit trigger fires here
  perform app.audit(v_bot.org_id, p_user, 'user', 'knowledge.source_added', 'knowledge_source', v_id::text,
                    jsonb_build_object('type', p_type, 'url', p_url));
  return v_id;
end $$;

-- Adds pages to a website source, never beyond the plan's indexed_pages allowance. Returns how many were added.
create or replace function app.add_web_documents(p_source uuid, p_urls text[], p_depth smallint default 0)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_src public.knowledge_sources; v_limit bigint; v_used bigint; v_room bigint; v_n integer;
begin
  select * into v_src from public.knowledge_sources where id = p_source and type in ('website', 'url');
  if not found then raise exception 'not_found'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_src.org_id::text || ':indexed_pages', 0));
  v_limit := app.limit_of(v_src.org_id, 'indexed_pages');
  select count(*) into v_used from public.knowledge_documents d join public.knowledge_sources s on s.id = d.source_id
   where d.org_id = v_src.org_id and s.type in ('website', 'sitemap', 'url');
  v_room := case when v_limit is null then 10000 else greatest(0, v_limit - v_used) end;
  with u as (
    select t.url, min(t.ord) as ord from unnest(p_urls) with ordinality as t(url, ord)
    where t.url ~ '^https?://' and char_length(t.url) <= 2000
    group by t.url
  ), ins as (
    insert into public.knowledge_documents (org_id, source_id, bot_id, canonical_url, source_url, depth)
    select v_src.org_id, v_src.id, v_src.bot_id, u.url, u.url, coalesce(p_depth, 0) from u
    where not exists (select 1 from public.knowledge_documents d where d.source_id = v_src.id and d.canonical_url = u.url)
    order by u.ord
    limit v_room
    on conflict (source_id, canonical_url) do nothing
    returning 1
  ) select count(*) into v_n from ins;
  perform app.refresh_source_stats(p_source);
  return v_n;
end $$;

-- Uploaded file or pasted text: one source + one document holding the converted Markdown.
create or replace function app.add_document_source(
  p_bot uuid, p_type text, p_title text, p_markdown text, p_bytes bigint, p_user uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_bot public.chatbots; v_src uuid; v_limit bigint; v_used bigint;
begin
  if p_type not in ('pdf', 'docx', 'txt', 'text') then raise exception 'bad source type'; end if;
  if coalesce(length(p_markdown), 0) = 0 then raise exception 'empty_document'; end if;
  select * into v_bot from public.chatbots where id = p_bot and deleted_at is null;
  if not found then raise exception 'not_found'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_bot.org_id::text || ':storage_bytes', 0));
  v_limit := app.limit_of(v_bot.org_id, 'storage_bytes');
  select coalesce(sum(bytes), 0) into v_used from public.knowledge_sources where org_id = v_bot.org_id;
  if v_limit is not null and v_used + greatest(p_bytes, 0) > v_limit then
    raise exception 'plan limit reached: storage_bytes' using errcode = 'P0002', hint = 'storage_bytes';
  end if;
  insert into public.knowledge_sources (org_id, bot_id, type, title, bytes, status, created_by)
  values (v_bot.org_id, p_bot, p_type, left(p_title, 200), greatest(p_bytes, 0), 'processing', p_user)
  returning id into v_src;   -- the documents limit trigger fires here for pdf/docx/txt
  insert into public.knowledge_documents (org_id, source_id, bot_id, canonical_url, title, raw_markdown)
  values (v_bot.org_id, v_src, p_bot, 'doc:' || v_src, left(p_title, 300), p_markdown);
  perform app.audit(v_bot.org_id, p_user, 'user', 'knowledge.source_added', 'knowledge_source', v_src::text,
                    jsonb_build_object('type', p_type, 'bytes', p_bytes));
  return v_src;
end $$;

-- FAQ entries: one 'faq' source per bot, one document per entry (so each Q&A is retrieved on its own).
create or replace function app.save_faq(p_bot uuid, p_id uuid, p_question text, p_answer text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_bot public.chatbots; v_src uuid; v_id uuid := p_id; v_md text;
begin
  select * into v_bot from public.chatbots where id = p_bot and deleted_at is null;
  if not found then raise exception 'not_found'; end if;
  p_question := btrim(p_question); p_answer := btrim(p_answer);
  select id into v_src from public.knowledge_sources where bot_id = p_bot and type = 'faq' order by created_at limit 1;
  if v_src is null then
    insert into public.knowledge_sources (org_id, bot_id, type, title, status)
    values (v_bot.org_id, p_bot, 'faq', 'FAQs', 'ready') returning id into v_src;
  end if;
  v_md := '## ' || p_question || E'\n\n' || p_answer;
  if v_id is null then
    if (select count(*) from public.faq_entries where bot_id = p_bot) >= 200 then
      raise exception 'plan limit reached: faq_entries' using errcode = 'P0002', hint = 'faq_entries';
    end if;
    insert into public.faq_entries (org_id, bot_id, source_id, question, answer, position)
    values (v_bot.org_id, p_bot, v_src, p_question, p_answer,
            coalesce((select max(position) + 1 from public.faq_entries where source_id = v_src), 0))
    returning id into v_id;
    insert into public.knowledge_documents (org_id, source_id, bot_id, canonical_url, title, raw_markdown)
    values (v_bot.org_id, v_src, p_bot, 'faq:' || v_id, left(p_question, 300), v_md);
  else
    update public.faq_entries set question = p_question, answer = p_answer where id = v_id and bot_id = p_bot;
    if not found then raise exception 'not_found'; end if;
    update public.knowledge_documents
       set title = left(p_question, 300), raw_markdown = v_md, status = 'pending', attempts = 0, lease_until = null
     where source_id = v_src and canonical_url = 'faq:' || v_id;
  end if;
  perform app.refresh_source_stats(v_src);
  return v_id;
end $$;

create or replace function app.delete_faq(p_bot uuid, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_src uuid;
begin
  delete from public.faq_entries where id = p_id and bot_id = p_bot returning source_id into v_src;
  if v_src is null then return false; end if;
  delete from public.knowledge_documents where source_id = v_src and canonical_url = 'faq:' || p_id;
  perform app.refresh_source_stats(v_src);
  return true;
end $$;

-- Re-process every document of a source. Unchanged content (same hash) is not re-embedded.
create or replace function app.requeue_source(p_source uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  update public.knowledge_documents set status = 'pending', attempts = 0, lease_until = null, error = null
   where source_id = p_source and status <> 'processing';
  get diagnostics v_n = row_count;
  perform app.refresh_source_stats(p_source);
  return v_n;
end $$;

-- ---------------------------------------------------------------- ingestion worker
-- Claims up to p_limit documents for fetching/converting/chunking, with a 5-minute lease.
create or replace function app.claim_documents(p_limit int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_src uuid;
begin
  -- Give up on documents that failed three times.
  for v_src in
    update public.knowledge_documents set status = 'error', lease_until = null,
           error = coalesce(error, 'Could not be processed after 3 attempts')
     where status = 'processing' and lease_until < now() and attempts >= 3
    returning source_id
  loop perform app.refresh_source_stats(v_src); end loop;

  with picked as (
    select d.id from public.knowledge_documents d
     where (d.status = 'pending' or (d.status = 'processing' and d.lease_until < now())) and d.attempts < 3
     order by d.depth, d.created_at
     limit greatest(1, least(p_limit, 10))
     for update skip locked
  ), upd as (
    update public.knowledge_documents d
       set status = 'processing', lease_until = now() + interval '5 minutes', attempts = d.attempts + 1
      from picked where d.id = picked.id
    returning d.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'org_id', u.org_id, 'bot_id', u.bot_id, 'source_id', u.source_id,
      'url', u.source_url, 'title', u.title, 'depth', u.depth, 'content_hash', u.content_hash,
      'raw_markdown', u.raw_markdown, 'attempts', u.attempts,
      'source_type', s.type, 'source_title', s.title, 'source_url', s.url, 'source_settings', s.settings)), '[]'::jsonb)
    into v
  from upd u join public.knowledge_sources s on s.id = u.source_id;
  return v;
end $$;

-- Replaces a document's chunks (embeddings are filled in afterwards by the embedding pass).
create or replace function app.save_document_chunks(
  p_doc uuid, p_title text, p_url text, p_lang text, p_hash text, p_http smallint, p_chunks jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
declare v_doc public.knowledge_documents; v_n integer;
begin
  select * into v_doc from public.knowledge_documents where id = p_doc for update;
  if not found then return 0; end if;   -- deleted while we were working
  delete from public.knowledge_chunks where document_id = p_doc;
  insert into public.knowledge_chunks (org_id, bot_id, document_id, chunk_index, content, heading_path, lang, token_count)
  select v_doc.org_id, v_doc.bot_id, p_doc, (c.ord - 1)::int, c.value ->> 'content',
         left(coalesce(c.value ->> 'heading_path', ''), 500),
         case when c.value ->> 'lang' in ('en', 'bn', 'bn-Latn', 'mixed', 'unknown') then c.value ->> 'lang' end,
         coalesce((c.value ->> 'token_count')::int, 0)
    from jsonb_array_elements(coalesce(p_chunks, '[]'::jsonb)) with ordinality as c(value, ord)
   where coalesce(c.value ->> 'content', '') <> '';
  get diagnostics v_n = row_count;
  update public.knowledge_documents set
    title = coalesce(left(nullif(p_title, ''), 300), title),
    source_url = coalesce(p_url, source_url),
    lang = case when p_lang in ('en', 'bn', 'bn-Latn', 'mixed', 'unknown') then p_lang else lang end,
    content_hash = p_hash, http_status = p_http, fetched_at = now(), lease_until = null, error = null,
    token_count = (select coalesce(sum(token_count), 0) from public.knowledge_chunks where document_id = p_doc),
    status = case when v_n = 0 then 'skipped' else 'embedding' end
  where id = p_doc;
  perform app.refresh_source_stats(v_doc.source_id);
  return v_n;
end $$;

create or replace function app.mark_document(p_doc uuid, p_status text, p_error text, p_http smallint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_src uuid;
begin
  if p_status not in ('ready', 'skipped', 'error', 'pending') then raise exception 'bad status'; end if;
  update public.knowledge_documents
     set status = p_status, error = left(p_error, 500), http_status = coalesce(p_http, http_status),
         lease_until = null, fetched_at = now()
   where id = p_doc returning source_id into v_src;
  if v_src is not null then perform app.refresh_source_stats(v_src); end if;
end $$;

-- ---------------------------------------------------------------- chat turns
-- Start of a visitor turn: visitor + conversation + user message, and the recent history for the prompt.
create or replace function app.chat_begin(
  p_bot uuid, p_visitor_hash text, p_conversation uuid, p_message text, p_lang text, p_page_url text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_bot public.chatbots;
  v_visitor uuid;
  v_conv public.conversations;
  v_new boolean := false;
  v_prev_lang text;
  v_history jsonb;
  v_lang text := case when p_lang in ('en', 'bn', 'bn-Latn', 'mixed', 'unknown') then p_lang else 'unknown' end;
begin
  select * into v_bot from public.chatbots where id = p_bot and deleted_at is null;
  if not found then raise exception 'not_found'; end if;
  insert into public.visitors (org_id, bot_id, anon_key_hash) values (v_bot.org_id, p_bot, p_visitor_hash)
    on conflict (bot_id, anon_key_hash) do update set last_seen_at = now()
    returning id into v_visitor;
  if p_conversation is not null then
    select * into v_conv from public.conversations
     where id = p_conversation and bot_id = p_bot and visitor_id = v_visitor and status <> 'closed'
     for update;
  end if;
  if v_conv.id is null then
    insert into public.conversations (org_id, bot_id, visitor_id, page_url, dominant_lang)
    values (v_bot.org_id, p_bot, v_visitor, left(p_page_url, 2000), v_lang)
    returning * into v_conv;
    v_new := true;
    perform app.bump_analytics(v_bot.org_id, p_bot, 'conversations', 1);
  end if;
  v_prev_lang := v_conv.dominant_lang;
  select coalesce(jsonb_agg(jsonb_build_object('role', h.role, 'content', h.content) order by h.id), '[]'::jsonb)
    into v_history
    from (select id, role, content from public.messages
           where conversation_id = v_conv.id and role in ('user', 'assistant')
           order by id desc limit 6) h;
  insert into public.messages (org_id, conversation_id, role, content, lang)
  values (v_bot.org_id, v_conv.id, 'user', left(p_message, 4000), v_lang);
  update public.conversations
     set user_message_count = user_message_count + 1, last_message_at = now(),
         dominant_lang = case when v_lang = 'unknown' then dominant_lang else v_lang end
   where id = v_conv.id;
  perform app.bump_analytics(v_bot.org_id, p_bot, 'user_messages', 1);
  return jsonb_build_object(
    'conversation_id', v_conv.id, 'org_id', v_bot.org_id, 'visitor_id', v_visitor, 'new_conversation', v_new,
    'ai_message_count', v_conv.ai_message_count, 'user_message_count', v_conv.user_message_count + 1,
    'previous_lang', case when v_new then null else v_prev_lang end, 'history', v_history);
end $$;

-- End of a turn: assistant message, cost settlement and analytics.
create or replace function app.chat_finish(
  p_conversation uuid, p_kind text, p_content text, p_lang text, p_citations jsonb, p_model text,
  p_prompt_tokens int, p_completion_tokens int, p_neurons numeric, p_latency_ms int, p_top_score real,
  p_reserved_day date, p_reserved numeric
) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_conv public.conversations; v_id bigint;
begin
  if p_kind not in ('ai', 'smalltalk', 'fallback', 'no_ai', 'error') then raise exception 'bad answer kind'; end if;
  select * into v_conv from public.conversations where id = p_conversation;
  if not found then raise exception 'not_found'; end if;
  insert into public.messages (org_id, conversation_id, role, content, lang, citations, model,
                               prompt_tokens, completion_tokens, neurons, latency_ms, retrieval_top_score, answer_kind)
  values (v_conv.org_id, p_conversation, 'assistant', left(coalesce(p_content, ''), 8000),
          case when p_lang in ('en', 'bn', 'bn-Latn', 'mixed', 'unknown') then p_lang end,
          p_citations, p_model, p_prompt_tokens, p_completion_tokens, p_neurons, p_latency_ms, p_top_score, p_kind)
  returning id into v_id;
  update public.conversations set last_message_at = now() where id = p_conversation;
  if p_reserved_day is not null then
    perform app.settle_ai_turn(p_reserved_day, coalesce(p_reserved, 0), coalesce(p_neurons, 0));
  else
    perform app.record_neurons(p_neurons);
  end if;
  if p_kind <> 'error' then
    perform app.bump_analytics(v_conv.org_id, v_conv.bot_id,
      case p_kind when 'fallback' then 'unanswered' when 'no_ai' then 'no_ai_fallbacks' else 'ai_messages' end, 1);
  end if;
  return v_id;
end $$;

-- A visitor submits the contact form. Consent is mandatory and the consent wording is taken from the bot's settings.
create or replace function app.create_lead(
  p_bot uuid, p_visitor_hash text, p_conversation uuid, p_name text, p_email text, p_phone text,
  p_company text, p_requirements text, p_consent boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_bot public.chatbots; v_consent text; v_email text; v_conv uuid; v_id uuid;
begin
  if p_consent is not true then raise exception 'consent_required'; end if;
  select * into v_bot from public.chatbots where id = p_bot and deleted_at is null;
  if not found then raise exception 'not_found'; end if;
  v_email := nullif(lower(btrim(coalesce(p_email, ''))), '');
  if v_email is null and nullif(btrim(coalesce(p_phone, '')), '') is null then raise exception 'contact_required'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid_email'; end if;
  select consent_text into v_consent from public.chatbot_lead_settings where bot_id = p_bot;
  if p_conversation is not null then
    select c.id into v_conv from public.conversations c join public.visitors v on v.id = c.visitor_id
     where c.id = p_conversation and c.bot_id = p_bot and v.anon_key_hash = p_visitor_hash;
  end if;
  insert into public.leads (org_id, bot_id, conversation_id, name, email, phone, company, requirements,
                            consent_text, consent_at, source)
  values (v_bot.org_id, p_bot, v_conv, left(nullif(btrim(p_name), ''), 120), left(v_email, 254),
          left(nullif(btrim(p_phone), ''), 40), left(nullif(btrim(p_company), ''), 160),
          left(nullif(btrim(p_requirements), ''), 4000),
          coalesce(v_consent, 'I agree to be contacted about my enquiry.'), now(),
          case when v_conv is null then 'form' else 'chat' end)
  returning id into v_id;
  if v_conv is not null then update public.conversations set lead_id = v_id where id = v_conv; end if;
  perform app.bump_analytics(v_bot.org_id, p_bot, 'leads', 1);
  return v_id;
end $$;

-- ---------------------------------------------------------------- lookups for the Worker
-- Everything the widget needs about a bot, in one call (null when missing or deleted).
create or replace function app.widget_bot(p_public_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', b.id, 'org_id', b.org_id, 'public_id', b.public_id, 'name', b.name, 'description', b.description,
    'purpose', b.purpose, 'tone', b.tone, 'languages', to_jsonb(b.languages), 'reply_language_policy', b.reply_language_policy,
    'welcome_message', b.welcome_message, 'fallback_behavior', b.fallback_behavior, 'custom_instructions', b.custom_instructions,
    'model_profile', b.model_profile, 'grounding_threshold', b.grounding_threshold, 'is_active', b.is_active,
    'test_mode', b.test_mode, 'org_active', o.status = 'active',
    'appearance', (select to_jsonb(a) - 'org_id' - 'bot_id' - 'updated_at' - 'avatar_path'
                     from public.chatbot_appearance a where a.bot_id = b.id),
    'lead', (select jsonb_build_object('mode', l.mode, 'after_n_messages', l.after_n_messages, 'fields', l.fields,
                                       'consent_text', l.consent_text)
               from public.chatbot_lead_settings l where l.bot_id = b.id),
    'domains', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'hostname', d.hostname,
                                                             'allow_subdomains', d.allow_subdomains, 'first_seen_at', d.first_seen_at))
                           from public.chatbot_domains d where d.bot_id = b.id), '[]'::jsonb))
  from public.chatbots b join public.organizations o on o.id = b.org_id
  where b.public_id = p_public_id and b.deleted_at is null;
$$;

-- The signed-in user's role for a bot's workspace (null when not a member).
create or replace function app.bot_access(p_bot uuid, p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', b.id, 'org_id', b.org_id, 'public_id', b.public_id, 'name', b.name,
                            'role', m.role, 'org_active', o.status = 'active')
  from public.chatbots b
  join public.organizations o on o.id = b.org_id
  join public.organization_members m on m.org_id = b.org_id and m.user_id = p_user
  where b.id = p_bot and b.deleted_at is null;
$$;

-- ---------------------------------------------------------------- RPC wrappers (Worker only)
create or replace function public.widget_bot(p_public_id text) returns jsonb
language sql security invoker set search_path = '' as $$ select app.widget_bot(p_public_id) $$;
create or replace function public.bot_access(p_bot uuid, p_user uuid) returns jsonb
language sql security invoker set search_path = '' as $$ select app.bot_access(p_bot, p_user) $$;
create or replace function public.ai_status() returns jsonb
language sql security invoker set search_path = '' as $$ select app.ai_status() $$;
create or replace function public.record_neurons(p_neurons numeric) returns void
language sql security invoker set search_path = '' as $$ select app.record_neurons(p_neurons) $$;
create or replace function public.knowledge_capacity(p_org uuid) returns jsonb
language sql security invoker set search_path = '' as $$ select app.knowledge_capacity(p_org) $$;
create or replace function public.create_web_source(p_bot uuid, p_type text, p_url text, p_title text, p_settings jsonb, p_user uuid)
returns uuid language sql security invoker set search_path = '' as $$
  select app.create_web_source(p_bot, p_type, p_url, p_title, p_settings, p_user) $$;
create or replace function public.add_web_documents(p_source uuid, p_urls text[], p_depth smallint)
returns integer language sql security invoker set search_path = '' as $$ select app.add_web_documents(p_source, p_urls, p_depth) $$;
create or replace function public.add_document_source(p_bot uuid, p_type text, p_title text, p_markdown text, p_bytes bigint, p_user uuid)
returns uuid language sql security invoker set search_path = '' as $$
  select app.add_document_source(p_bot, p_type, p_title, p_markdown, p_bytes, p_user) $$;
create or replace function public.save_faq(p_bot uuid, p_id uuid, p_question text, p_answer text)
returns uuid language sql security invoker set search_path = '' as $$ select app.save_faq(p_bot, p_id, p_question, p_answer) $$;
create or replace function public.delete_faq(p_bot uuid, p_id uuid)
returns boolean language sql security invoker set search_path = '' as $$ select app.delete_faq(p_bot, p_id) $$;
create or replace function public.requeue_source(p_source uuid)
returns integer language sql security invoker set search_path = '' as $$ select app.requeue_source(p_source) $$;
create or replace function public.claim_documents(p_limit int)
returns jsonb language sql security invoker set search_path = '' as $$ select app.claim_documents(p_limit) $$;
create or replace function public.save_document_chunks(p_doc uuid, p_title text, p_url text, p_lang text, p_hash text, p_http smallint, p_chunks jsonb)
returns integer language sql security invoker set search_path = '' as $$
  select app.save_document_chunks(p_doc, p_title, p_url, p_lang, p_hash, p_http, p_chunks) $$;
create or replace function public.mark_document(p_doc uuid, p_status text, p_error text, p_http smallint)
returns void language sql security invoker set search_path = '' as $$ select app.mark_document(p_doc, p_status, p_error, p_http) $$;
create or replace function public.chat_begin(p_bot uuid, p_visitor_hash text, p_conversation uuid, p_message text, p_lang text, p_page_url text)
returns jsonb language sql security invoker set search_path = '' as $$
  select app.chat_begin(p_bot, p_visitor_hash, p_conversation, p_message, p_lang, p_page_url) $$;
create or replace function public.chat_finish(
  p_conversation uuid, p_kind text, p_content text, p_lang text, p_citations jsonb, p_model text,
  p_prompt_tokens int, p_completion_tokens int, p_neurons numeric, p_latency_ms int, p_top_score real,
  p_reserved_day date, p_reserved numeric
) returns bigint language sql security invoker set search_path = '' as $$
  select app.chat_finish(p_conversation, p_kind, p_content, p_lang, p_citations, p_model, p_prompt_tokens,
                         p_completion_tokens, p_neurons, p_latency_ms, p_top_score, p_reserved_day, p_reserved) $$;
create or replace function public.create_lead(
  p_bot uuid, p_visitor_hash text, p_conversation uuid, p_name text, p_email text, p_phone text,
  p_company text, p_requirements text, p_consent boolean
) returns uuid language sql security invoker set search_path = '' as $$
  select app.create_lead(p_bot, p_visitor_hash, p_conversation, p_name, p_email, p_phone, p_company, p_requirements, p_consent) $$;

do $$
declare f text;
begin
  foreach f in array array[
    'app.bump_analytics(uuid, uuid, text, int)', 'app.record_neurons(numeric)', 'app.ai_status()',
    'app.knowledge_capacity(uuid)', 'app.refresh_source_stats(uuid)',
    'app.create_web_source(uuid, text, text, text, jsonb, uuid)', 'app.add_web_documents(uuid, text[], smallint)',
    'app.add_document_source(uuid, text, text, text, bigint, uuid)', 'app.save_faq(uuid, uuid, text, text)',
    'app.delete_faq(uuid, uuid)', 'app.requeue_source(uuid)', 'app.claim_documents(int)',
    'app.save_document_chunks(uuid, text, text, text, text, smallint, jsonb)', 'app.mark_document(uuid, text, text, smallint)',
    'app.chat_begin(uuid, text, uuid, text, text, text)',
    'app.chat_finish(uuid, text, text, text, jsonb, text, int, int, numeric, int, real, date, numeric)',
    'app.create_lead(uuid, text, uuid, text, text, text, text, text, boolean)',
    'app.widget_bot(text)', 'app.bot_access(uuid, uuid)', 'public.widget_bot(text)', 'public.bot_access(uuid, uuid)',
    'public.ai_status()', 'public.record_neurons(numeric)', 'public.knowledge_capacity(uuid)',
    'public.create_web_source(uuid, text, text, text, jsonb, uuid)', 'public.add_web_documents(uuid, text[], smallint)',
    'public.add_document_source(uuid, text, text, text, bigint, uuid)', 'public.save_faq(uuid, uuid, text, text)',
    'public.delete_faq(uuid, uuid)', 'public.requeue_source(uuid)', 'public.claim_documents(int)',
    'public.save_document_chunks(uuid, text, text, text, text, smallint, jsonb)', 'public.mark_document(uuid, text, text, smallint)',
    'public.chat_begin(uuid, text, uuid, text, text, text)',
    'public.chat_finish(uuid, text, text, text, jsonb, text, int, int, numeric, int, real, date, numeric)',
    'public.create_lead(uuid, text, uuid, text, text, text, text, text, boolean)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
