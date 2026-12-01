\set ON_ERROR_STOP on
\set QUIET on
-- Runs only where pgvector is installed (CI, Supabase). Dimension comes from the embedding eval decision.
select tests.ok((select (value ->> 'embedding_dims')::int from public.platform_settings where key = 'ai') = 512,
  'platform settings record the chosen embedding dimension');
select tests.ok((select value -> 'models' ->> 'embedding' from public.platform_settings where key = 'ai') = '@cf/google/embeddinggemma-2',
  'platform settings record the chosen embedding model');
select tests.ok((select atttypmod from pg_attribute where attrelid = 'public.knowledge_chunks'::regclass and attname = 'embedding') = 512,
  'knowledge_chunks.embedding is halfvec(512)');

create temp table v as
select o.id as org, b.id as bot from public.organizations o join public.chatbots b on b.org_id = o.id
where o.name = 'Alice Shop' limit 1;
insert into public.knowledge_sources (org_id, bot_id, type, title) select org, bot, 'text', 'vector test' from v;
insert into public.knowledge_documents (org_id, source_id, bot_id, title)
select v.org, s.id, v.bot, 'vector doc' from v join public.knowledge_sources s on s.title = 'vector test';
insert into public.knowledge_chunks (org_id, bot_id, document_id, chunk_index, content, embedding)
select v.org, v.bot, d.id, g, 'chunk ' || g,
       (select array_agg(case when i = g then 1.0 else 0.0 end)::real[] from generate_series(1, 512) i)::extensions.halfvec
from v join public.knowledge_documents d on d.title = 'vector doc', generate_series(1, 3) g;

set enable_seqscan = off; -- force the HNSW index path
select tests.ok((
  select content from public.knowledge_chunks
  where bot_id = (select bot from v)
  order by embedding operator(extensions.<=>) (select array_agg(case when i = 2 then 1.0 else 0.0 end)::real[] from generate_series(1, 512) i)::extensions.halfvec
  limit 1) = 'chunk 2', 'nearest-neighbour search returns the matching chunk');
reset enable_seqscan;
select tests.expect_error($$insert into public.knowledge_chunks (org_id, bot_id, document_id, chunk_index, content, embedding)
  select org_id, bot_id, document_id, 99, 'bad', '[1,2,3]'::extensions.halfvec from public.knowledge_chunks limit 1$$, 'dimensions');
\echo 'vector tests passed'
