\set ON_ERROR_STOP on
\set QUIET on
-- Phase 3c: embedding pass + hybrid retrieval. Runs only where pgvector is installed (CI, Supabase).
create temp table rv as select id as org from public.organizations where name = 'Bob Tutors';
insert into public.chatbots (org_id, name)
select org, 'Bob Bot' from rv where not exists (select 1 from public.chatbots c where c.org_id = (select org from rv) and c.deleted_at is null);
alter table rv add column bot uuid;
update rv set bot = (select id from public.chatbots where org_id = rv.org and deleted_at is null order by created_at limit 1);

-- 512-d one-hot vector as pgvector text, e.g. '[0,1,0,...]'
create function pg_temp.onehot(p int) returns text language sql as $$
  select '[' || string_agg(case when i = p then '1' else '0' end, ',' order by i) || ']' from generate_series(1, 512) i
$$;

create temp table src as select public.add_document_source((select bot from rv), 'text', 'Shop policies',
  'policies', 8, null) as id;
create temp table doc as select id from public.knowledge_documents where source_id = (select id from src);
select public.save_document_chunks((select id from doc), 'Shop policies', null, 'en', 'h', null, '[
  {"content": "Delivery inside Dhaka costs 60 taka.", "heading_path": "Delivery"},
  {"content": "Products can be returned within 7 days.", "heading_path": "Returns"},
  {"content": "We sell cotton shirts and panjabis.", "heading_path": "Products"}]'::jsonb);

create temp table claimed as select jsonb_array_elements(public.claim_chunks_for_embedding(10)) as c;
select tests.ok((select count(*) from claimed) = 3, 'new chunks are claimed for embedding');
select tests.ok(jsonb_array_length(public.claim_chunks_for_embedding(10)) = 0, 'claimed chunks are leased');

create temp table emb as
select jsonb_agg(jsonb_build_object('id', k.id, 'embedding', pg_temp.onehot(10 + k.chunk_index))) as items
  from public.knowledge_chunks k where k.document_id = (select id from doc);
select tests.ok(public.set_chunk_embeddings((select items from emb), '@cf/google/embeddinggemma-2') = 3, 'embeddings stored');
select tests.ok((select status from public.knowledge_documents where id = (select id from doc)) = 'ready', 'document is ready once every chunk has an embedding');
select tests.ok((select status from public.knowledge_sources where id = (select id from src)) = 'ready', 'source is ready');

create temp table m1 as select public.match_chunks((select bot from rv), pg_temp.onehot(11), 'can I return it', null, 6) as r;
select tests.ok((select r -> 'chunks' -> 0 ->> 'content' from m1) like 'Products can be returned%', 'nearest chunk ranks first');
select tests.ok((select (r ->> 'top_similarity')::real from m1) > 0.99, 'top similarity is reported');
select tests.ok((select r -> 'chunks' -> 0 ->> 'title' from m1) = 'Shop policies', 'chunks carry their document title');

-- Orthogonal query vector: dense scores tie, so the 0.3 keyword boost decides.
create temp table m2 as select public.match_chunks((select bot from rv), pg_temp.onehot(300), 'Dhaka delivery', null, 6) as r;
select tests.ok((select r -> 'chunks' -> 0 ->> 'content' from m2) like 'Delivery inside Dhaka%', 'keyword matches boost ranking');
select tests.ok((select (r ->> 'top_similarity')::real from m2) < 0.01, 'unrelated question has low similarity (grounding gate input)');

create temp table m3 as select public.match_chunks(b.id, pg_temp.onehot(11), 'return', null, 6) as r
  from public.chatbots b join public.organizations o on o.id = b.org_id where o.name = 'Alice Shop' and b.deleted_at is null limit 1;
select tests.ok(not exists (select 1 from m3, jsonb_array_elements(m3.r -> 'chunks') as c(value) where c.value ->> 'content' like 'Products can be returned%'),
  'retrieval never returns another tenant''s chunks');

set role authenticated;
select tests.login('b0000000-0000-4000-8000-000000000002');
select tests.expect_error($$select public.match_chunks(gen_random_uuid(), '[1]', 'x', null, 6)$$, 'permission denied');
reset role;
-- leave Bob's quota-test state as other files expect: drop this test's source
delete from public.knowledge_sources where id = (select id from src);
\echo 'retrieval vector tests passed'
