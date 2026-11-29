-- Integrations (credentials are encrypted by the Worker; this DB never sees plaintext tokens)
create table public.integrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('shopify', 'hubspot', 'generic_api')),
  status text not null default 'disconnected' check (status in ('connected', 'needs_reauth', 'disconnected', 'error')),
  mode text not null default 'live' check (mode in ('live', 'mock')),
  external_account_id text,
  display_name text,
  scopes text[] not null default '{}',
  settings jsonb not null default '{}'::jsonb,
  connected_by uuid references auth.users(id) on delete set null,
  connected_at timestamptz,
  last_error text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, provider, external_account_id)
);
create trigger integrations_touch before update on public.integrations for each row execute function app.touch_updated_at();

alter table public.chatbot_tools
  add constraint chatbot_tools_integration_fk foreign key (org_id, integration_id)
  references public.integrations(org_id, id) on delete set null (integration_id);

create table public.integration_credentials (
  integration_id uuid primary key,
  org_id uuid not null,
  ciphertext bytea not null,
  iv bytea not null,
  key_version smallint not null,
  access_expires_at timestamptz,
  refresh_expires_at timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (org_id, integration_id) references public.integrations(org_id, id) on delete cascade
);

create table public.oauth_states (
  state_hash text primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  pkce_verifier_enc bytea,
  return_to text,
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.api_actions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  integration_id uuid not null,
  name text not null check (name ~ '^[a-z][a-z0-9_]{2,63}$'),
  description text not null check (char_length(description) <= 500),
  method text not null check (method in ('GET', 'POST', 'PUT', 'PATCH', 'DELETE')),
  base_url text not null check (base_url ~ '^https://[a-z0-9.-]+(:443)?$'),
  path_template text not null default '/',
  query_template jsonb not null default '{}'::jsonb,
  headers_template jsonb not null default '{}'::jsonb,
  body_template jsonb,
  input_schema jsonb not null,
  response_mapping jsonb not null default '{}'::jsonb,
  max_response_bytes integer not null default 32768 check (max_response_bytes between 256 and 262144),
  timeout_ms integer not null default 8000 check (timeout_ms between 500 and 15000),
  consequential boolean not null default false,
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name),
  foreign key (org_id, integration_id) references public.integrations(org_id, id) on delete cascade
);
create trigger api_actions_touch before update on public.api_actions for each row execute function app.touch_updated_at();

create table public.shopify_products (
  integration_id uuid not null,
  org_id uuid not null,
  product_gid text not null,
  handle text not null,
  title text not null,
  vendor text,
  product_type text,
  tags text[] not null default '{}',
  price_min numeric(12, 2),
  price_max numeric(12, 2),
  currency text,
  available boolean not null default true,
  image_url text,
  online_store_url text,
  options jsonb not null default '[]'::jsonb,
  description text,
  -- embedding halfvec(N) added by the post-eval migration
  fts tsvector generated always as (to_tsvector('simple', title || ' ' || coalesce(product_type, '') || ' ' || coalesce(description, ''))) stored,
  synced_at timestamptz not null default now(),
  primary key (integration_id, product_gid),
  foreign key (org_id, integration_id) references public.integrations(org_id, id) on delete cascade
);
create index shopify_products_filter_idx on public.shopify_products(integration_id, available, price_min);
create index shopify_products_fts_idx on public.shopify_products using gin (fts);

create table public.webhook_events (
  id bigint generated always as identity primary key,
  provider text not null,
  external_event_id text not null,
  topic text not null,
  org_id uuid references public.organizations(id) on delete set null,
  integration_id uuid,
  status text not null default 'received' check (status in ('received', 'processed', 'failed', 'ignored')),
  attempts smallint not null default 0,
  payload_hash text,
  error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, external_event_id)
);
create index webhook_events_status_idx on public.webhook_events(status, received_at);

-- Conversations
create table public.visitors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  bot_id uuid not null,
  anon_key_hash text not null,
  locale text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (bot_id, anon_key_hash),
  unique (org_id, id),
  foreign key (org_id, bot_id) references public.chatbots(org_id, id) on delete cascade
);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  bot_id uuid not null,
  conversation_id uuid,
  name text check (char_length(name) <= 120),
  email text check (email is null or (email = lower(email) and char_length(email) <= 254)),
  phone text check (char_length(phone) <= 40),
  company text check (char_length(company) <= 160),
  requirements text check (char_length(requirements) <= 4000),
  consent_text text not null,
  consent_at timestamptz not null,
  source text not null default 'chat' check (source in ('chat', 'form', 'fallback')),
  status text not null default 'new' check (status in ('new', 'contacted', 'qualified', 'won', 'lost')),
  labels text[] not null default '{}',
  crm_sync_status text not null default 'none' check (crm_sync_status in ('none', 'pending', 'synced', 'failed')),
  crm_external_id text,
  crm_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, bot_id) references public.chatbots(org_id, id) on delete cascade
);
create index leads_org_idx on public.leads(org_id, created_at desc);
create index leads_status_idx on public.leads(org_id, status);
create trigger leads_touch before update on public.leads for each row execute function app.touch_updated_at();

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  bot_id uuid not null,
  visitor_id uuid,
  status text not null default 'open' check (status in ('open', 'escalated', 'closed')),
  channel text not null default 'web',
  page_url text,
  summary text,
  labels text[] not null default '{}',
  dominant_lang text check (dominant_lang in ('en', 'bn', 'bn-Latn', 'mixed', 'unknown')),
  user_message_count integer not null default 0,
  ai_message_count integer not null default 0,
  lead_id uuid,
  started_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (org_id, id),
  foreign key (org_id, bot_id) references public.chatbots(org_id, id) on delete cascade,
  foreign key (org_id, visitor_id) references public.visitors(org_id, id) on delete set null (visitor_id),
  foreign key (org_id, lead_id) references public.leads(org_id, id) on delete set null (lead_id)
);
create index conversations_bot_idx on public.conversations(bot_id, last_message_at desc);
create index conversations_org_status_idx on public.conversations(org_id, status, last_message_at desc);

alter table public.leads
  add constraint leads_conversation_fk foreign key (org_id, conversation_id)
  references public.conversations(org_id, id) on delete set null (conversation_id);

create table public.messages (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  conversation_id uuid not null,
  role text not null check (role in ('user', 'assistant', 'tool', 'event')),
  content text not null default '',
  lang text check (lang in ('en', 'bn', 'bn-Latn', 'mixed', 'unknown')),
  citations jsonb,
  tool_name text,
  tool_payload jsonb,
  model text,
  prompt_tokens integer,
  completion_tokens integer,
  neurons numeric,
  latency_ms integer,
  retrieval_top_score real,
  flagged boolean not null default false,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, conversation_id) references public.conversations(org_id, id) on delete cascade
);
create index messages_conversation_idx on public.messages(conversation_id, id);

create table public.tool_executions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  conversation_id uuid not null,
  message_id bigint,
  tool_name text not null,
  integration_id uuid,
  args_redacted jsonb,
  status text not null check (status in ('ok', 'error', 'rejected', 'awaiting_confirmation')),
  confirmation_id uuid,
  error_code text,
  duration_ms integer,
  created_at timestamptz not null default now(),
  foreign key (org_id, conversation_id) references public.conversations(org_id, id) on delete cascade
);

create table public.pending_confirmations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  conversation_id uuid not null,
  tool_name text not null,
  args jsonb not null,
  nonce_hash text not null unique,
  expires_at timestamptz not null default now() + interval '5 minutes',
  confirmed_at timestamptz,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (org_id, conversation_id) references public.conversations(org_id, id) on delete cascade
);

create table public.support_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  bot_id uuid not null,
  conversation_id uuid,
  lead_id uuid,
  subject text not null check (char_length(subject) <= 200),
  body text not null check (char_length(body) <= 8000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  assigned_to uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (org_id, bot_id) references public.chatbots(org_id, id) on delete cascade,
  foreign key (org_id, conversation_id) references public.conversations(org_id, id) on delete set null (conversation_id),
  foreign key (org_id, lead_id) references public.leads(org_id, id) on delete set null (lead_id)
);
create trigger support_requests_touch before update on public.support_requests for each row execute function app.touch_updated_at();

create table public.analytics_daily (
  bot_id uuid not null,
  org_id uuid not null,
  day date not null,
  conversations integer not null default 0,
  user_messages integer not null default 0,
  ai_messages integer not null default 0,
  leads integer not null default 0,
  unanswered integer not null default 0,
  no_ai_fallbacks integer not null default 0,
  avg_latency_ms integer,
  primary key (bot_id, day),
  foreign key (org_id, bot_id) references public.chatbots(org_id, id) on delete cascade
);

create table public.question_stats (
  bot_id uuid not null,
  org_id uuid not null,
  day date not null,
  normalized_hash text not null,
  sample_text text not null,
  lang text,
  count integer not null default 1,
  unanswered_count integer not null default 0,
  primary key (bot_id, day, normalized_hash),
  foreign key (org_id, bot_id) references public.chatbots(org_id, id) on delete cascade
);
