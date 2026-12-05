-- Phase 3c retrieval + the embedding pass of ingestion. Needs pgvector >= 0.7 (halfvec).
-- (File name ends in _embeddings.sql so local test runs without pgvector skip it; CI runs it on pgvector/pgvector:pg16.)

-- Chunks waiting for an embedding, with a short lease so parallel runs don't embed the same chunk twice.
create or replace function app.claim_chunks_for_embedding(p_limit int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  with picked as (
    select c.id from public.knowledge_chunks c
     where c.embedding is null and (c.embed_lease_until is null or c.embed_lease_until < now())
     order by c.id
     limit greatest(1, least(p_limit, 32))
     for update skip locked
  ), upd as (
    update public.knowledge_chunks c set embed_lease_until = now() + interval '3 minutes'
      from picked where c.id = picked.id
    returning c.id, c.content, c.heading_path, c.document_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'content', u.content, 'heading_path', u.heading_path,
                                               'title', coalesce(d.title, '')) order by u.id), '[]'::jsonb)
    into v
  from upd u join public.knowledge_documents d on d.id = u.document_id;
  return v;
end $$;

-- p_items: [{ "id": 123, "embedding": "[0.01,-0.2,...]" }] (512 values). Marks finished documents ready.
create or replace function app.set_chunk_embeddings(p_items jsonb, p_model text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer; v_docs uuid[];
begin
  with items as (
    select (e.value ->> 'id')::bigint as id, (e.value ->> 'embedding')::extensions.halfvec(512) as emb
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as e(value)
  ), upd as (
    update public.knowledge_chunks c
       set embedding = i.emb, embedding_model = p_model, embed_lease_until = null
      from items i where c.id = i.id
    returning c.document_id
  )
  select count(*), array_agg(distinct document_id) into v_n, v_docs from upd;
  if v_n = 0 then return 0; end if;
  update public.knowledge_documents d set status = 'ready'
   where d.id = any(v_docs) and d.status = 'embedding'
     and not exists (select 1 from public.knowledge_chunks c where c.document_id = d.id and c.embedding is null);
  perform app.refresh_source_stats(x.source_id)
     from (select distinct source_id from public.knowledge_documents where id = any(v_docs)) x;
  return v_n;
end $$;

-- Dense-led hybrid retrieval (eval 2026-11-29): exact cosine over the bot's chunks (weight 1)
-- + 'simple' full text / trigram keyword matches (weight 0.3), fused with weighted RRF (k = 60).
-- Exact search is used on purpose: per-bot chunk counts are small on the beta plan, and a filtered HNSW
-- scan can miss rows of small tenants. Switch to HNSW + iterative scans when bots grow past ~20k chunks.
create or replace function app.match_chunks(p_bot uuid, p_embedding text, p_query text, p_variant text, p_k int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_q extensions.halfvec(512) := p_embedding::extensions.halfvec(512);
  v_tsq tsquery := websearch_to_tsquery('simple', coalesce(p_query, ''))
                   || coalesce(websearch_to_tsquery('simple', nullif(p_variant, '')), ''::tsquery);
  v jsonb;
begin
  with dense as (
    select x.id, x.sim, row_number() over (order by x.sim desc) as r
    from (
      select c.id, (1 - (c.embedding operator(extensions.<=>) v_q))::real as sim
        from (select k.id, k.embedding from public.knowledge_chunks k
               where k.bot_id = p_bot and k.embedding is not null offset 0) c
       order by c.embedding operator(extensions.<=>) v_q
       limit 20) x
  ), lex as (
    select y.id, row_number() over (order by y.score desc) as r
    from (
      select k.id, greatest(ts_rank_cd(k.fts, v_tsq), extensions.word_similarity(coalesce(p_query, ''), k.content)) as score
        from public.knowledge_chunks k
       where k.bot_id = p_bot
         and (k.fts @@ v_tsq or extensions.word_similarity(coalesce(p_query, ''), k.content) > 0.3)
       order by 2 desc
       limit 20) y
  ), fused as (
    select z.id, sum(z.w / (60.0 + z.r)) as score
      from (select id, r, 1.0 as w from dense union all select id, r, 0.3 from lex) z
     group by z.id
     order by 2 desc
     limit greatest(1, least(coalesce(p_k, 6), 12))
  )
  select jsonb_build_object(
    'top_similarity', coalesce((select max(sim) from dense), 0),
    'chunks', coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'content', c.content, 'heading_path', c.heading_path, 'document_id', c.document_id,
        'title', coalesce(nullif(d.title, ''), s.title, ''),
        'url', case when s.type in ('website', 'url', 'sitemap') then d.source_url end,
        'source_type', s.type, 'similarity', coalesce(dn.sim, 0), 'score', f.score) order by f.score desc), '[]'::jsonb))
    into v
  from fused f
  join public.knowledge_chunks c on c.id = f.id
  join public.knowledge_documents d on d.id = c.document_id
  join public.knowledge_sources s on s.id = d.source_id
  left join dense dn on dn.id = f.id;
  return v;
end $$;

create or replace function public.claim_chunks_for_embedding(p_limit int) returns jsonb
language sql security invoker set search_path = '' as $$ select app.claim_chunks_for_embedding(p_limit) $$;
create or replace function public.set_chunk_embeddings(p_items jsonb, p_model text) returns integer
language sql security invoker set search_path = '' as $$ select app.set_chunk_embeddings(p_items, p_model) $$;
create or replace function public.match_chunks(p_bot uuid, p_embedding text, p_query text, p_variant text, p_k int)
returns jsonb language sql security invoker set search_path = '' as $$
  select app.match_chunks(p_bot, p_embedding, p_query, p_variant, p_k) $$;

do $$
declare f text;
begin
  foreach f in array array[
    'app.claim_chunks_for_embedding(int)', 'app.set_chunk_embeddings(jsonb, text)',
    'app.match_chunks(uuid, text, text, text, int)',
    'public.claim_chunks_for_embedding(int)', 'public.set_chunk_embeddings(jsonb, text)',
    'public.match_chunks(uuid, text, text, text, int)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
