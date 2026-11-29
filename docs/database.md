# Database Architecture

Postgres on Supabase Free (500 MB database). Schema `public` holds tables. Schema `app` holds security-definer helper functions that the API is not exposed to directly. Extensions: `pgvector` (`vector`, `halfvec`), `pgcrypto`, `pg_trgm`.

Migrations are written in Phase 2. This document is the specification they must follow.

---

## 1. Tenant isolation strategy

1. **Every tenant-owned row carries `org_id`**, including child tables such as `messages` and `knowledge_chunks`. That keeps RLS checks to one indexed equality, with no recursive joins.
2. **Composite foreign keys stop cross-tenant references.** Parent tables expose `unique (org_id, id)`, and children reference `(org_id, bot_id) → chatbots(org_id, id)`. A row can't point at another tenant's bot even through a service-role bug.
3. **Three access classes**:
   - **Class A — member read/write** (chatbots, appearance, domains, knowledge sources, FAQs, API actions, lead status). RLS: `select` for members, writes for `owner`/`admin`.
   - **Class B — member read-only, server-written** (conversations, messages, usage counters, analytics, documents, chunks metadata, tool executions). RLS allows `select` for members; there is no insert/update policy for `authenticated`.
   - **Class C — no client access** (integration_credentials, oauth_states, pending_confirmations, webhook_events, platform_*, audit_logs, error_logs). RLS is enabled with **no policies**, and `revoke all … from anon, authenticated`. Only the Worker, using the secret key, touches these.
4. **`anon` role has zero grants** on tenant tables. The widget never talks to Supabase directly.
5. **The browser never supplies a trusted tenant ID.** Dashboard routes take `org_id` from the URL, but the Worker checks membership (and RLS checks it again). Widget routes derive `org_id` from `chatbots.public_id` server-side.
6. **Platform admin** status is a row in `platform_admins`, checked server-side by the Worker. It is never a JWT claim the client could influence.

### RLS helper functions

```sql
create schema if not exists app;

create or replace function app.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    where m.org_id = p_org and m.user_id = (select auth.uid())
  );
$$;

create or replace function app.has_org_role(p_org uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
    where m.org_id = p_org and m.user_id = (select auth.uid()) and m.role = any (p_roles)
  );
$$;

-- Class A example
alter table public.chatbots enable row level security;
create policy chatbots_select on public.chatbots for select to authenticated
  using (app.is_org_member(org_id));
create policy chatbots_insert on public.chatbots for insert to authenticated
  with check (app.has_org_role(org_id, array['owner','admin']));
create policy chatbots_update on public.chatbots for update to authenticated
  using (app.has_org_role(org_id, array['owner','admin']))
  with check (app.has_org_role(org_id, array['owner','admin']));
-- delete is soft (deleted_at) via update; hard delete only through the API.

-- Class C example
alter table public.integration_credentials enable row level security;
revoke all on public.integration_credentials from anon, authenticated;
```

`(select auth.uid())` is wrapped so Postgres evaluates it once per statement rather than once per row (Supabase's documented RLS performance pattern).

Organization creation runs through an RPC, `app.create_organization(name)`. It inserts the org and the owner membership in one transaction, applies the beta plan, and enforces "max organizations per user".

---

## 2. Entity-relationship diagram

```mermaid
erDiagram
  profiles ||--o{ organization_members : "joins"
  organizations ||--o{ organization_members : "has"
  organizations ||--o{ organization_invitations : "invites"
  organizations ||--|| subscriptions : "on plan"
  plans ||--o{ subscriptions : "defines"
  organizations ||--o{ org_limit_overrides : "overrides"
  organizations ||--o{ chatbots : "owns"
  chatbots ||--|| chatbot_appearance : "styled by"
  chatbots ||--o{ chatbot_domains : "allowed on"
  chatbots ||--o{ chatbot_tools : "enables"
  chatbots ||--o{ knowledge_sources : "learns from"
  knowledge_sources ||--o{ crawl_jobs : "crawled by"
  knowledge_sources ||--o{ knowledge_documents : "yields"
  knowledge_sources ||--o{ faq_entries : "contains"
  knowledge_documents ||--o{ knowledge_chunks : "split into"
  organizations ||--o{ integrations : "connects"
  integrations ||--|| integration_credentials : "secured by"
  integrations ||--o{ api_actions : "exposes"
  integrations ||--o{ shopify_products : "caches"
  chatbot_tools }o--o| integrations : "uses"
  chatbots ||--o{ visitors : "seen"
  visitors ||--o{ conversations : "starts"
  chatbots ||--o{ conversations : "hosts"
  conversations ||--o{ messages : "contains"
  conversations ||--o{ tool_executions : "runs"
  conversations ||--o{ pending_confirmations : "awaits"
  conversations ||--o| leads : "produces"
  conversations ||--o{ support_requests : "escalates"
  organizations ||--o{ usage_counters : "meters"
  organizations ||--o{ usage_events : "ledger"
  chatbots ||--o{ analytics_daily : "rolls up"
  organizations ||--o{ audit_logs : "audited"

  organizations {
    uuid id PK
    text name
    text slug UK
    text status "active|suspended"
    uuid created_by FK
    timestamptz created_at
  }
  organization_members {
    uuid org_id PK,FK
    uuid user_id PK,FK
    text role "owner|admin|member"
  }
  chatbots {
    uuid id PK
    uuid org_id FK
    text public_id UK
    text name
    text purpose
    text tone
    text_arr languages
    text welcome_message
    jsonb fallback_behavior
    text custom_instructions
    text model_profile
    bool is_active
    timestamptz deleted_at
  }
  knowledge_sources {
    uuid id PK
    uuid org_id FK
    uuid bot_id FK
    text type "website|sitemap|url|pdf|txt|docx|faq|text"
    text url
    text storage_path
    text status
    int page_count
    int chunk_count
    bigint bytes
    timestamptz last_synced_at
  }
  knowledge_documents {
    uuid id PK
    uuid org_id FK
    uuid source_id FK
    text canonical_url
    text title
    text content_hash
    int token_count
    text status
  }
  knowledge_chunks {
    bigint id PK
    uuid org_id FK
    uuid bot_id FK
    uuid document_id FK
    int chunk_index
    text content
    text heading_path
    halfvec embedding "N-d, set by eval"
    text lang
    tsvector fts
    text embedding_model
  }
  integrations {
    uuid id PK
    uuid org_id FK
    text provider "shopify|hubspot|generic_api"
    text status "connected|needs_reauth|disconnected|error"
    text external_account_id
    text_arr scopes
    text mode "live|mock"
  }
  integration_credentials {
    uuid integration_id PK,FK
    uuid org_id FK
    bytea ciphertext
    bytea iv
    int key_version
    timestamptz access_expires_at
    timestamptz refresh_expires_at
  }
  conversations {
    uuid id PK
    uuid org_id FK
    uuid bot_id FK
    uuid visitor_id FK
    text status "open|escalated|closed"
    text summary
    text_arr labels
    int ai_message_count
    timestamptz last_message_at
  }
  messages {
    bigint id PK
    uuid org_id FK
    uuid conversation_id FK
    text role "user|assistant|tool|event"
    text content
    jsonb citations
    text model
    int prompt_tokens
    int completion_tokens
    numeric neurons
    real retrieval_top_score
  }
  leads {
    uuid id PK
    uuid org_id FK
    uuid conversation_id FK
    text name
    text email
    text phone
    text company
    text requirements
    text consent_text
    timestamptz consent_at
    text status
    text crm_sync_status
  }
  usage_counters {
    uuid org_id PK,FK
    text metric PK
    text period PK "day|month"
    date period_start PK
    bigint used
  }
```

(The diagram shows key columns. The full column list follows.)

---

## 3. Table specification

`created_at timestamptz default now()` and, where mutable, `updated_at` with a trigger are implied on every table.

### Identity & tenancy
| Table | Key columns | Notes |
|---|---|---|
| `profiles` | `id uuid PK = auth.users.id`, full_name, avatar_path, default_org_id | Created by trigger on `auth.users` insert. Self read/update only |
| `organizations` | id, name, slug unique, status (`active`/`suspended`), suspended_reason, created_by | Suspension blocks widget + dashboard writes (checked in Worker and RLS) |
| `organization_members` | PK (org_id, user_id), role | At least one owner enforced by trigger |
| `organization_invitations` | id, org_id, email, role, token_hash, status (`pending_approval`/`approved`/`accepted`/`revoked`/`expired`), approved_by, expires_at, accepted_at | Token sent once; only the hash is stored. Beta: platform-admin approval required (`phase2-decisions.md` D4) |
| `platform_invitations` | id, email citext, token_hash, org_name, org_id null, plan_id, status (`pending`/`accepted`/`revoked`/`expired`), expires_at, invited_by, accepted_by, accepted_at | Class C. Invite-only beta registration (D4) |
| `access_requests` | id, name, email, company, website, use_case, status (`new`/`invited`/`declined`), reviewed_by | Class C. Public "request access" waitlist, written via the Worker only |
| `password_reset_requests` | id, user_id, status, handled_by, handled_at | Class C. Admin-assisted resets while `EMAIL_DELIVERY_MODE=manual_link` (D2) |
| `platform_admins` | user_id PK | Class C. Seeded from `PLATFORM_OWNER_EMAIL` (never committed) |

### Plans, billing, usage
| Table | Key columns | Notes |
|---|---|---|
| `plans` | id, code (`beta`, `free`, `starter`…), name, `limits jsonb`, `features jsonb`, price_cents null, is_public | Limits keyed by metric (see §5). Admin-editable |
| `subscriptions` | id, org_id unique, plan_id, status, provider null, provider_customer_id, provider_subscription_id, current_period_start/end | `provider` stays null until billing exists |
| `org_limit_overrides` | PK (org_id, metric), limit_value, reason, set_by | Per-customer exceptions from the admin panel |
| `usage_counters` | PK (org_id, metric, period, period_start), used | Atomically incremented (see §5). Class B |
| `platform_usage_daily` | PK day, neurons_reserved, neurons_used, ai_requests | Global Workers AI breaker. Class C |
| `usage_events` | id, org_id, metric, amount, ref_type, ref_id | Append-only ledger for audits. Pruned after 90 days |

### Chatbots
| Table | Key columns | Notes |
|---|---|---|
| `chatbots` | as in ERD + description, `unique(org_id,id)`, `public_id` = `bot_` + 20 chars of base62 random | Soft-deleted. Duplicate = deep copy via RPC |
| `chatbot_appearance` | bot_id PK, org_id, brand_color, header_color, text_color, avatar_path, position, button_style, radius, theme (`light`/`dark`/`auto`), intro_message, suggested_questions text[] | 1:1 |
| `chatbot_domains` | id, org_id, bot_id, hostname, allow_subdomains, verification_token, verified_at, first_seen_at | Origin allow-list. `localhost` only allowed when the bot is in test mode |
| `chatbot_tools` | PK (bot_id, tool_name), org_id, integration_id null, enabled, requires_confirmation, config jsonb | Tool permission per bot |
| `chatbot_lead_settings` | bot_id PK, org_id, mode (`off`/`on_intent`/`after_n_messages`/`before_chat`), fields jsonb, consent_text, destination (`inbox`/`hubspot`/`webhook`) | Business-configurable lead capture |

### Knowledge
| Table | Key columns | Notes |
|---|---|---|
| `knowledge_sources` | as ERD + title, settings jsonb (include/exclude patterns, max_pages, refresh_interval), error | Brief's `website_sources` and `knowledge_documents` are merged into a source → document hierarchy |
| `crawl_jobs` | id, org_id, source_id, status, pages_discovered, pages_indexed, pages_skipped, pages_failed, started_at, finished_at, error | One per crawl or refresh |
| `knowledge_documents` | as ERD + source_url, http_status, fetched_at, `unique(source_id, canonical_url)` | Dedupe by canonical URL + content_hash |
| `faq_entries` | id, org_id, bot_id, source_id, question, answer, position | Each FAQ becomes one document, re-embedded on edit |
| `knowledge_chunks` | as ERD + `lang` (`en`/`bn`/`bn-Latn`/`mixed`) | `embedding halfvec(N)`, where **N is fixed by the Phase 2 embedding eval** (512 is a placeholder); `content` also gets a `gin_trgm_ops` index for Banglish spelling variants; + HNSW index (`halfvec_cosine_ops`). `fts tsvector generated always as (to_tsvector('simple', heading_path || ' ' || content)) stored` + GIN |

### Integrations
| Table | Key columns | Notes |
|---|---|---|
| `integrations` | as ERD + display_name, settings jsonb, connected_by, connected_at, last_error, last_synced_at, `unique(org_id, provider, external_account_id)` | `mode='mock'` is visible in the UI as a badge |
| `integration_credentials` | as ERD | Class C. Ciphertext of a JSON blob {access_token, refresh_token, storefront_token, …} |
| `oauth_states` | state_hash PK, org_id, user_id, provider, pkce_verifier_enc null, return_to, expires_at (10 min), used_at | Single-use |
| `api_actions` | id, org_id, integration_id, name, description, method, base_url (fixed host), path_template, query_template jsonb, headers_template jsonb (secret refs only), body_template jsonb, input_schema jsonb, response_mapping jsonb, max_response_bytes, timeout_ms, consequential, enabled | Generic API action definitions |
| `shopify_products` | PK (integration_id, product_gid), org_id, handle, title, vendor, product_type, tags text[], price_min, price_max, currency, available, image_url, online_store_url, options jsonb, embedding halfvec(512), fts, synced_at | Catalog cache for semantic and filtered search. Capped by plan |
| `webhook_events` | id, provider, external_event_id, topic, org_id null, integration_id null, status, attempts, received_at, processed_at, error, `unique(provider, external_event_id)` | Idempotency. Payload not stored beyond a hash, except for compliance requests |

### Conversations & CRM
| Table | Key columns | Notes |
|---|---|---|
| `visitors` | id, org_id, bot_id, anon_key_hash, first_seen_at, last_seen_at, locale | No IP stored. IP is only used transiently for rate limits |
| `conversations` | as ERD + page_url, user_message_count, started_at, closed_at, lead_id, `dominant_lang` | |
| `messages` | as ERD + `lang`, tool_name, tool_payload jsonb (redacted), latency_ms, flagged, `index (conversation_id, id)` | BIGINT identity for size |
| `tool_executions` | id, org_id, conversation_id, message_id, tool_name, integration_id, args_redacted jsonb, status, confirmation_id, error_code, duration_ms | |
| `pending_confirmations` | id, org_id, conversation_id, tool_name, args jsonb, nonce_hash, expires_at (5 min), confirmed_at, consumed_at | Class C |
| `leads` | as ERD + bot_id, source (`chat`/`form`/`fallback`), crm_external_id, labels text[] | Members can update status/labels |
| `support_requests` | id, org_id, bot_id, conversation_id, lead_id, subject, body, status, assigned_to | |
| `analytics_daily` | PK (bot_id, day), org_id, conversations, user_messages, ai_messages, leads, unanswered, no_ai_fallbacks, avg_latency_ms | Rolled up nightly by cron |
| `question_stats` | PK (bot_id, day, normalized_hash), org_id, sample_text, count, unanswered_count | "Most common / unanswered questions" without heavy analytics |

### Platform
| Table | Key columns | Notes |
|---|---|---|
| `platform_settings` | key PK, value jsonb, updated_by | `ai.models`, `ai.daily_neuron_budget`, `ai.kill_switch`, `crawler.user_agent`, `signup.enabled`… |
| `audit_logs` | id, org_id null, actor_user_id, actor_type (`user`/`admin`/`system`), action, target_type, target_id, ip_hash, metadata | Insert-only (no update/delete grants even for service code paths except retention job) |
| `error_logs` | id, level, source, code, message, context jsonb, org_id null, request_id | 14-day retention |

---

## 4. Indexes (beyond PKs and uniques)

```
organization_members (user_id)
chatbots (org_id) where deleted_at is null
chatbot_domains (bot_id, hostname)
knowledge_sources (bot_id, status)
knowledge_documents (source_id, status)
knowledge_chunks (bot_id)                          -- tenant filter before/with ANN
knowledge_chunks using hnsw (embedding halfvec_cosine_ops)
knowledge_chunks using gin (fts)
knowledge_chunks using gin (content gin_trgm_ops)     -- Banglish fuzzy matching
shopify_products (integration_id, available, price_min)
shopify_products using hnsw (embedding halfvec_cosine_ops)
conversations (bot_id, last_message_at desc)
conversations (org_id, status, last_message_at desc)
messages (conversation_id, id)
leads (org_id, created_at desc), leads (org_id, status)
usage_events (org_id, created_at)
webhook_events (status, received_at)
audit_logs (org_id, created_at desc)
```

**ANN with tenant filter:** with one shared HNSW index, `where bot_id = $1 order by embedding <=> $2 limit k` can return too few rows when one tenant is a small slice of the index. Mitigation: set `hnsw.iterative_scan = relaxed_order` (pgvector ≥ 0.8). Phase 2 verifies the pgvector version on the Supabase project. If it's older, use a two-step fallback: over-fetch with `ef_search = 100` then filter, and use exact search for bots with < 2,000 chunks (cheap at that size).

---

## 5. Quota accounting (concurrency-safe)

Metrics (`plans.limits` keys): `ai_replies_day`, `ai_replies_month`, `conversations_month`, `chatbots`, `websites`, `indexed_pages`, `documents`, `storage_bytes`, `integration_actions_month`, `shopify_products`, `team_members`.

All AI gating happens in one transaction:

```sql
-- Reserve before inference. All-or-nothing across tenant + platform limits.
create or replace function app.reserve_ai_turn(
  p_org uuid, p_bot uuid, p_conversation uuid, p_is_new_conversation boolean, p_est_neurons numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_month date := date_trunc('month', now() at time zone 'utc')::date;
  v_limits jsonb := app.effective_limits(p_org);
  v_budget numeric := (select (value->>'daily_neuron_budget')::numeric from public.platform_settings where key = 'ai');
begin
  -- 1. platform breaker (row lock serialises concurrent requests)
  insert into public.platform_usage_daily(day) values (v_day) on conflict do nothing;
  update public.platform_usage_daily
     set neurons_reserved = neurons_reserved + p_est_neurons
   where day = v_day and neurons_used + neurons_reserved + p_est_neurons <= v_budget;
  if not found then return jsonb_build_object('ok', false, 'reason', 'platform_daily_ai_exhausted'); end if;

  -- 2. tenant counters (each helper does INSERT .. ON CONFLICT, then UPDATE .. WHERE used + n <= limit)
  if not app.bump(p_org, 'ai_replies_day', 'day', v_day, 1, (v_limits->>'ai_replies_day')::bigint)
     or not app.bump(p_org, 'ai_replies_month', 'month', v_month, 1, (v_limits->>'ai_replies_month')::bigint)
     or (p_is_new_conversation and not app.bump(p_org, 'conversations_month', 'month', v_month, 1,
                                                 (v_limits->>'conversations_month')::bigint))
  then
    raise exception using errcode = 'P0001', message = 'tenant_quota_exhausted'; -- rolls back step 1 too
  end if;
  return jsonb_build_object('ok', true, 'day', v_day);
exception when sqlstate 'P0001' then
  return jsonb_build_object('ok', false, 'reason', sqlerrm);
end $$;
```

- `settle_ai_turn(day, est, actual)` moves `est` out of `neurons_reserved` and adds `actual` to `neurons_used`. A cron job releases reservations older than 10 minutes (crashed requests).
- Because every increment is a guarded `UPDATE … WHERE used + n <= limit`, parallel tabs, sessions or scripted requests can't push a counter past its limit. Postgres row locks serialize them.
- Non-AI limits (`chatbots`, `documents`, `indexed_pages`, `storage_bytes`) are enforced at insert time by the same `bump` helper, or by a `before insert` trigger that counts rows under an advisory lock on the org.

---

## 6. Storage budget & retention (500 MB database)

Estimates (to be re-measured in Phase 3 with `pg_total_relation_size`):

| Item | Estimate |
|---|---|
| Per chunk (≈1.8 KB text + 1 KB halfvec + tsvector + HNSW + btree) | ~4.9 KB |
| Beta tenant knowledge (20 pages × 6 + 5 docs × 40 + 30 FAQs ≈ 350 chunks) | ~1.7 MB |
| Shopify catalog cache (500 products) | ~1.5 MB |
| Messages per tenant-month at 400 AI replies | ~0.8 MB |

With ~150 MB held back for Postgres/Auth internals, indexes and headroom, about **350 MB is usable**. With a **90-day message retention** on the beta plan (conversation summaries are kept), a fully used beta tenant needs about 5–6 MB, so the database fits **~60 active tenants**. AI capacity runs out first (see `infrastructure-and-quotas.md`).

Retention jobs (cron, nightly): purge messages older than plan retention, `usage_events` > 90 d, `error_logs` > 14 d, `webhook_events` > 30 d, expired `oauth_states`/`pending_confirmations`, and orphaned storage objects.

---

## 7. Setup instructions (summary; full steps arrive in `setup.md` in Phase 2)

1. Create two free Supabase projects: `robonexa-dev` and `robonexa-prod` (Free allows 2 active projects).
2. Install the Supabase CLI. Run `supabase link --project-ref <ref>`, then `supabase db push` to apply `supabase/migrations`.
3. Enable extensions `vector`, `pgcrypto`, `pg_trgm` (the migrations do this; the dashboard toggle is a fallback).
4. Generate the new API keys (publishable + secret). The secret key goes into Worker secrets only.
5. Run `supabase/seed.sql` (plans + platform_settings defaults only), then insert your user ID into `platform_admins`.
6. Run SQL RLS tests in `supabase/tests` against the dev project.
