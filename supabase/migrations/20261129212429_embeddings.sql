-- Embedding columns: @cf/google/embeddinggemma-2 @ 512 dims (chosen by tools/embedding-eval)
-- Requires pgvector >= 0.7 (halfvec); >= 0.8 recommended for iterative index scans with tenant filters.
create extension if not exists vector with schema extensions;

alter table public.knowledge_chunks add column embedding extensions.halfvec(512);
alter table public.shopify_products add column embedding extensions.halfvec(512);
create index knowledge_chunks_embedding_idx on public.knowledge_chunks
  using hnsw (embedding extensions.halfvec_cosine_ops);
create index shopify_products_embedding_idx on public.shopify_products
  using hnsw (embedding extensions.halfvec_cosine_ops);

update public.platform_settings
   set value = jsonb_set(jsonb_set(value, '{models,embedding}', to_jsonb('@cf/google/embeddinggemma-2'::text)),
                         '{embedding_dims}', to_jsonb(512))
 where key = 'ai';
