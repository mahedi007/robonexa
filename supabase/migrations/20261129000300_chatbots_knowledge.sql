-- Chatbots and knowledge base. Vector columns are added after the embedding eval.

create table public.chatbots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  public_id text not null unique default app.gen_public_id('bot_'),
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 2000),
  purpose text check (char_length(purpose) <= 500),
  tone text not null default 'friendly' check (char_length(tone) <= 60),
  languages text[] not null default array['en', 'bn', 'bn-Latn'],
  reply_language_policy text not null default 'mirror'
    check (reply_language_policy in ('mirror', 'always:en', 'always:bn', 'always:bn-Latn', 'bangla_script_for_banglish')),
  welcome_message text check (char_length(welcome_message) <= 500),
  fallback_behavior jsonb not null default '{"message": null, "offer_contact": true, "offer_support": true}'::jsonb,
  custom_instructions text check (char_length(custom_instructions) <= 4000),
  model_profile text not null default 'economy' check (model_profile in ('economy', 'balanced', 'tools')),
  grounding_threshold real not null default 0.015,
  is_active boolean not null default true,
  test_mode boolean not null default true,
  deleted_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  check (languages <@ array['en', 'bn', 'bn-Latn'] and cardinality(languages) >= 1)
);
create index chatbots_org_idx on public.chatbots(org_id) where deleted_at is null;
create trigger chatbots_touch before update on public.chatbots for each row execute function app.touch_updated_at();
create trigger chatbots_limit before insert on public.chatbots
  for each row execute function app.enforce_count_limit('chatbots', 'deleted_at is null');

create table public.chatbot_appearance (
  bot_id uuid primary key,
  org_id uuid not null,
  brand_color text not null default '#2563eb' check (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  header_color text not null default '#111827' check (header_color ~ '^#[0-9a-fA-F]{6}$'),
  text_color text not null default '#ffffff' check (text_color ~ '^#[0-9a-fA-F]{6}$'),
  avatar_path text,
  position text not null default 'bottom-right' check (position in ('bottom-right', 'bottom-left')),
  button_style text not null default 'circle' check (button_style in ('circle', 'pill', 'square')),
  radius smallint not null default 12 check (radius between 0 and 24),
  theme text not null default 'auto' check (theme in ('light', 'dark', 'auto')),
  intro_message text check (char_length(intro_message) <= 300),
  suggested_questions text[] not null default '{}' check (cardinality(suggested_questions) <= 6),
  updated_at timestamptz not null default now(),
  foreign key (org_id, bot_id) references public.chatbots(org_id, id) on delete cascade
);
create trigger chatbot_appearance_touch before update on public.chatbot_appearance
  for each row execute function app.touch_updated_at();

create table public.chatbot_domains (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  bot_id uuid not null,
  hostname text not null check (hostname ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' or hostname = 'localhost'),
  allow_subdomains boolean not null default false,
  verification_token text not null default app.gen_public_id('dv_', 24),
  verified_at timestamptz,
  first_seen_at timestamptz,
  created_at timestamptz not null default now(),
  unique (bot_id, hostname),
  foreign key (org_id, bot_id) references public.chatbots(org_id, id) on delete cascade
);

create table public.chatbot_tools (
  bot_id uuid not null,
  org_id uuid not null,
  tool_name text not null check (tool_name ~ '^[a-z][a-z0-9_:.-]{1,80}$'),
  integration_id uuid,
  enabled boolean not null default false,
  requires_confirmation boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  primary key (bot_id, tool_name),
  foreign key (org_id, bot_id) references public.chatbots(org_id, id) on delete cascade
);

create table public.chatbot_lead_settings (
  bot_id uuid primary key,
  org_id uuid not null,
  mode text not null default 'on_intent' check (mode in ('off', 'on_intent', 'after_n_messages', 'before_chat')),
  after_n_messages smallint check (after_n_messages between 1 and 50),
  fields jsonb not null default '["name","email","phone","company","requirements"]'::jsonb,
  consent_text text not null default 'I agree to be contacted about my enquiry.',
  destination text not null default 'inbox' check (destination in ('inbox', 'hubspot', 'webhook')),
  foreign key (org_id, bot_id) references public.chatbots(org_id, id) on delete cascade
);

create table public.knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  bot_id uuid not null,
  type text not null check (type in ('website', 'sitemap', 'url', 'pdf', 'txt', 'docx', 'faq', 'text')),
  title text check (char_length(title) <= 200),
  url text check (url is null or url ~ '^https?://'),
  storage_path text,
  status text not null default 'pending' check (status in ('pending', 'processing', 'ready', 'error')),
  error text,
  settings jsonb not null default '{}'::jsonb,
  page_count integer not null default 0,
  chunk_count integer not null default 0,
  bytes bigint not null default 0,
  last_synced_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, bot_id) references public.chatbots(org_id, id) on delete cascade
);
create index knowledge_sources_bot_idx on public.knowledge_sources(bot_id, status);
create trigger knowledge_sources_touch before update on public.knowledge_sources
  for each row execute function app.touch_updated_at();
create trigger knowledge_sources_website_limit before insert on public.knowledge_sources
  for each row when (new.type in ('website', 'sitemap'))
  execute function app.enforce_count_limit('websites', $$type in ('website','sitemap')$$);
create trigger knowledge_sources_document_limit before insert on public.knowledge_sources
  for each row when (new.type in ('pdf', 'txt', 'docx'))
  execute function app.enforce_count_limit('documents', $$type in ('pdf','txt','docx')$$);

create table public.crawl_jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  source_id uuid not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'error', 'canceled')),
  pages_discovered integer not null default 0,
  pages_indexed integer not null default 0,
  pages_skipped integer not null default 0,
  pages_failed integer not null default 0,
  error text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (org_id, source_id) references public.knowledge_sources(org_id, id) on delete cascade
);
create index crawl_jobs_source_idx on public.crawl_jobs(source_id, created_at desc);

create table public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  source_id uuid not null,
  bot_id uuid not null,
  canonical_url text,
  source_url text,
  title text,
  lang text check (lang in ('en', 'bn', 'bn-Latn', 'mixed', 'unknown')),
  content_hash text,
  token_count integer not null default 0,
  http_status smallint,
  status text not null default 'pending' check (status in ('pending', 'ready', 'skipped', 'error')),
  error text,
  fetched_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  unique (source_id, canonical_url),
  foreign key (org_id, source_id) references public.knowledge_sources(org_id, id) on delete cascade
);
create index knowledge_documents_source_idx on public.knowledge_documents(source_id, status);

create table public.faq_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  bot_id uuid not null,
  source_id uuid not null,
  question text not null check (char_length(question) between 1 and 500),
  answer text not null check (char_length(answer) between 1 and 4000),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (org_id, source_id) references public.knowledge_sources(org_id, id) on delete cascade
);
create trigger faq_entries_touch before update on public.faq_entries for each row execute function app.touch_updated_at();

create table public.knowledge_chunks (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  bot_id uuid not null,
  document_id uuid not null,
  chunk_index integer not null,
  content text not null,
  heading_path text not null default '',
  lang text check (lang in ('en', 'bn', 'bn-Latn', 'mixed', 'unknown')),
  token_count integer not null default 0,
  embedding_model text,
  -- embedding halfvec(N) is added by the post-eval migration
  fts tsvector generated always as (to_tsvector('simple', heading_path || ' ' || content)) stored,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index),
  foreign key (org_id, document_id) references public.knowledge_documents(org_id, id) on delete cascade
);
create index knowledge_chunks_bot_idx on public.knowledge_chunks(bot_id);
create index knowledge_chunks_fts_idx on public.knowledge_chunks using gin (fts);
create index knowledge_chunks_trgm_idx on public.knowledge_chunks using gin (content extensions.gin_trgm_ops);
