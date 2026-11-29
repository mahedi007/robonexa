# RoboNexa — Product & System Architecture (Phase 1)

> Product name: **RoboNexa** (provisional; repo `robonexa`). Branding is configuration, see `phase2-decisions.md` D1. No domain purchased; trademark availability not assumed.
> Status: Phase 1 design, written 28 Nov 2026. Every provider limit cited here was checked against official docs on that date (see `infrastructure-and-quotas.md`).

---

## 1. Product architecture

RoboNexa is a multi-tenant SaaS with four surfaces:

| Surface | Who uses it | Hosted on | Auth |
|---|---|---|---|
| **Dashboard** (React SPA) | Tenant owners, admins, members | Cloudflare Pages (`*.pages.dev`) | Supabase Auth (JWT) |
| **Widget** (`widget.js` + lazy chat bundle) | Website visitors on tenants' sites | Cloudflare Pages static assets | None for visitors; public bot ID + origin allow-list + signed visitor session |
| **API Worker** | Dashboard, widget, OAuth callbacks, webhooks, admin | Cloudflare Workers (`*.workers.dev`) | JWT (dashboard), signed session (widget), HMAC (webhooks) |
| **Ingest Worker** | Background: crawl, extract, chunk, embed, sync, token refresh, rollups | Cloudflare Workers (Queue consumer + Cron) | Internal only |
| **Super-admin area** | Platform owner only | Same SPA, `/admin` routes; enforced server-side | JWT + `platform_admins` table check |

### Domain model (plain terms)

- **Organization** (= tenant / workspace). Owns everything. Users join via **membership** with a role (`owner`, `admin`, `member`).
- **Chatbot**. Belongs to one organization and has its own settings, appearance, allowed domains, knowledge, enabled tools and a **public ID** (e.g. `bot_7Kq2...`) used in the embed snippet. The public ID is an identifier, not a secret.
- **Knowledge source** (website, sitemap, URL, PDF, TXT, DOCX, FAQ set, manual text) → **documents** (one per page or file) → **chunks** (embedded passages).
- **Integration** (Shopify, HubSpot, generic API). Belongs to an organization. Credentials are encrypted and only the backend can read them. Bots opt in to an integration's **tools**.
- **Conversation** → **messages**, plus any **leads**, **support requests** and **tool executions** created during it.
- **Plan → limits → usage counters** form the quota system. The billing provider plugs in later.

---

## 2. Technology decisions (ADR summary)

Each decision lists the rejected alternative and why. Where I changed the brief's recommendation, it says **CHANGED**.

| # | Decision | Why | Rejected / deferred |
|---|---|---|---|
| ADR-01 | **pnpm workspaces monorepo**, TypeScript everywhere, no Turborepo at first | Turborepo adds little at this size; can be added later without restructuring | Nx, Turborepo (deferred) |
| ADR-02 | **React + Vite + TS + Tailwind + shadcn/ui** for the dashboard | As briefed; shadcn components are copied into the repo, so there is no vendor lock-in | Next.js (needs SSR hosting; nothing here needs SSR) |
| ADR-03 | **Widget built with Preact inside a Shadow DOM**, two-stage load: ~3 KB loader + chat bundle loaded lazily | Small, fast, isolated CSS, React-like DX. The loader never blocks the host page | React (too heavy for 3rd-party embed), iframe (harder theming and responsive sizing; kept as a fallback mode for hostile CSPs) |
| ADR-04 | **Hono on Cloudflare Workers** for the API | Small, Workers-native, middleware for auth/CORS/validation, zod integration | itty-router (less structure), Pages Functions (cannot host Durable Object classes or Queue consumers) |
| ADR-05 | **Separate API Worker and Ingest Worker** | Workers Free allows **10 ms CPU per invocation** and 50 subrequests. Crawling/embedding must be one small unit of work per Queue message, isolated from latency-sensitive chat | One monolith Worker |
| ADR-06 | **Cloudflare Queues** for background jobs, **Cron Triggers** for schedules | Both on Free (Queues: 10,000 ops/day; 5 cron triggers/account) | Workflows (on Free, but only **3,000 steps/day**, which is too few for page-level crawl steps) |
| ADR-07 | **Supabase Postgres + RLS** is the system of record; **pgvector (`halfvec`)** for embeddings — **CHANGED from "pgvector if compatible"**: confirmed as the primary vector store | Keeps tenant isolation, joins and deletes transactional in one place. Vectorize Free holds only 5M stored dimensions (≈9.7k vectors at 512-d) for the whole platform | Cloudflare Vectorize (kept behind a `VectorStore` interface for later) |
| ADR-08 | **Supabase Storage for uploaded files** — **CHANGED from R2-first** | R2's free tier is generous, but Cloudflare's own status notes show R2 activation needs a payment method on the account, which the $0 rule excludes. Supabase Free has 1 GB of storage with a 50 MB per-file cap | R2 (kept behind a `BlobStore` interface; switch on when a card is acceptable) |
| ADR-09 | **Cloudflare Workers AI** as the only live AI provider, behind an `AIProvider` interface | As briefed. On the Workers **Free** plan, usage *stops* at the 10,000-neuron daily allocation instead of billing, so overage charges cannot happen | OpenAI and BYO-key providers (interface ready, not wired) |
| ADR-10 | **Model IDs live in `platform_settings`**, not in code | Models get deprecated: `@cf/qwen/qwen3-30b-a3b-fp8` was marked deprecated on 20 Nov 2026. A model swap must be a config change | Hard-coded model IDs |
| ADR-11 | **Document extraction via Workers AI `toMarkdown()`** for PDF/DOCX; plain TXT read directly | Runs off the Worker's CPU budget (PDF parsing in-isolate would blow the 10 ms limit); Cloudflare states conversion is free for most formats (images excluded) | pdf.js in Worker (CPU), client-side extraction (kept as fallback) |
| ADR-12 | **Worker-side envelope encryption (AES-256-GCM)** for integration credentials; ciphertext stored in Postgres in a table no client role can read | A database dump alone does not reveal tokens. The key never enters the DB | Supabase Vault (key would live with the data), plaintext + RLS |
| ADR-13 | **Supabase new API keys** (`sb_publishable_…` / `sb_secret_…`) from day one | Supabase is deprecating legacy `anon`/`service_role` keys in early 2027 | Legacy JWT keys |
| ADR-14 | **Defense in depth on DB access**: dashboard CRUD runs with the *user's* JWT so RLS applies; the secret key is only used on server paths that have no user (widget, webhooks, jobs), and those always scope by an `org_id` resolved server-side | A bug in one layer does not leak tenants | Service role everywhere ("RLS as decoration") |
| ADR-15 | **Durable Objects (SQLite backend)** for exact rate limiting and single-flight OAuth token refresh | Available on Free (SQLite only). The Workers Rate Limiting binding is approximate and per-location, so it is only a coarse first gate | KV counters (KV Free allows only 1,000 writes/day) |
| ADR-16 | **KV only as a read cache** for public bot config | 100k reads/day, but 1,000 writes/day, so writes happen only when a config changes | KV as primary store |
| ADR-17 | **Shopify: GraphQL Admin API + Storefront API, expiring offline tokens** | New public apps must be GraphQL-only, and public apps must use expiring offline tokens (1 h access / 90-day rotating refresh) | REST Admin (legacy), non-expiring tokens |
| ADR-18 | **HubSpot: OAuth app on the current developer platform, date-based API versions** (version string in config) | HubSpot moved to date-based versions (`2026-03`, then `2026-09`) | `/crm/v3` paths hard-coded |
| ADR-19 | **Consequential actions are confirmed by the visitor's UI, never by model text** | A server-issued, single-use confirmation nonce stops prompt-injected "yes, do it" | Model-judged confirmation |
| ADR-20 | **Branding from `BrandConfig` + `platform_settings.branding`; brand-neutral technical identifiers** | Name is provisional; a rename must not break installed widgets or data | Brand in code, DB names or DOM IDs |
| ADR-21 | **Invite-only beta**: Supabase sign-ups off + `registration.mode` setting + admin invitations | Enforced by Supabase Auth itself, not just hidden UI; flips to open later by config | Open sign-up with manual approval |
| ADR-22 | **Email via admin-generated links (`manual_link`) + `EmailProvider` interface** | Supabase built-in email reaches only team members; no paid provider, no Gmail SMTP | Gmail SMTP, paid provider now |
| ADR-23 | **English/Bangla/Banglish: deterministic language detection + multilingual hybrid retrieval; embedding model chosen by eval before the schema is fixed** | Cheap, testable, and avoids locking a vector dimension that might be wrong for Bangla | Picking an embedding model by reputation |

---

## 3. System architecture diagram

```mermaid
flowchart LR
  subgraph Visitor["Visitor browser (tenant website)"]
    W["widget.js loader (3 KB)<br/>→ Preact chat in Shadow DOM"]
  end
  subgraph Tenant["Tenant user browser"]
    D["Dashboard SPA<br/>React + shadcn"]
  end

  subgraph CF["Cloudflare (Free plan)"]
    P["Pages: dashboard + widget assets"]
    API["API Worker (Hono)<br/>/v1/dashboard /v1/widget<br/>/oauth/* /webhooks/* /v1/admin"]
    ING["Ingest Worker<br/>Queue consumer + Cron"]
    Q[("Queues<br/>ingest, sync, crm")]
    KV[("KV: bot config cache")]
    DO[("Durable Objects (SQLite)<br/>RateLimiter, TokenRefreshLock")]
    AI["Workers AI<br/>chat + embeddings + toMarkdown"]
  end

  subgraph SB["Supabase (Free)"]
    AUTH["Auth"]
    PG[("Postgres + RLS + pgvector")]
    ST[("Storage: uploads")]
  end

  subgraph EXT["Third parties"]
    SH["Shopify Admin GraphQL<br/>+ Storefront API"]
    HS["HubSpot CRM API"]
    GA["Tenant-configured REST APIs"]
    WEB["Public websites (crawl)"]
  end

  W -- "GET config, POST messages (SSE)" --> API
  W -. "loads assets" .-> P
  D -. "loads SPA" .-> P
  D -- "login/session" --> AUTH
  D -- "Bearer JWT" --> API
  API --> KV
  API --> DO
  API --> AI
  API -- "user JWT (RLS) / secret key (server paths)" --> PG
  API -- "signed upload URLs" --> ST
  API -- "enqueue" --> Q
  Q --> ING
  ING --> WEB
  ING --> AI
  ING --> PG
  ING --> ST
  API -- "tool calls (server-side only)" --> SH
  API --> HS
  API --> GA
  ING --> SH
  ING --> HS
  SH -- "webhooks (HMAC)" --> API
```

### Request paths

**Visitor chat turn**

```mermaid
sequenceDiagram
  autonumber
  participant V as Widget
  participant A as API Worker
  participant R as RateLimiter DO
  participant DB as Postgres
  participant M as Workers AI
  V->>A: POST /v1/widget/messages (public_id, session token, text)
  A->>A: Verify Origin ∈ allowed domains, verify session HMAC, validate body
  A->>R: check(ip+bot, visitor, bot)
  A->>DB: rpc reserve_ai_turn(org, bot, conversation, est_neurons)
  alt quota exhausted
    A-->>V: 200 {mode:"no_ai", reason, fallback:[contact_form, human]}
  else reserved
    A->>M: embed(question)
    A->>DB: rpc match_chunks(bot, embedding, fts query, k=6)
    A->>M: chat(system + untrusted context + history, tools?)
    opt model requests tool
      A->>A: validate args (zod), check bot permission, confirmation policy
      A->>A: execute tool server-side (Shopify/HubSpot/API action)
      A->>M: chat(… + sanitized tool result) [stream]
    end
    A-->>V: SSE tokens + citations + action cards
    A->>DB: waitUntil: insert messages, settle_ai_turn(actual neurons)
  end
```

**Ingestion** (one small unit of work per queue message, to fit the 10 ms CPU limit)

```
Dashboard "Add website" → API validates URL (SSRF rules) → crawl_jobs row → Queue: {discover}
Ingest: fetch robots.txt + sitemap → enqueue {fetch_page} × N (bounded by plan page limit)
Ingest: fetch_page → HTMLRewriter extract → hash/dedupe → store document → enqueue {embed_doc}
Ingest: embed_doc → chunk → Workers AI embeddings (batched) → insert chunks → update counters
Upload PDF/DOCX → signed upload to Storage → Queue: {extract_file} → toMarkdown → {embed_doc}
```

---

## 4. Complete folder structure

The brief listed both `apps/api` and `workers/api`. They are merged into `workers/`, because Workers are deployables with their own `wrangler.toml`.

```
robonexa/
├─ apps/
│  ├─ dashboard/                 # React + Vite SPA (Cloudflare Pages)
│  │  ├─ src/
│  │  │  ├─ app/                 # routes, layouts, providers
│  │  │  ├─ features/            # one folder per domain: chatbots, knowledge, integrations,
│  │  │  │                       #   conversations, leads, analytics, usage, settings, admin
│  │  │  │  └─ <feature>/{api.ts, hooks.ts, components/, pages/}
│  │  │  ├─ lib/                 # supabase client, api client, auth guard
│  │  │  └─ styles/
│  │  └─ vite.config.ts
│  └─ widget/                    # Embeddable widget (built to static files)
│     ├─ src/
│     │  ├─ loader.ts            # tiny bootstrap: reads data-bot-id, creates host + shadow root
│     │  ├─ app/                 # Preact chat UI (lazy chunk)
│     │  ├─ transport/           # fetch + SSE stream parser, retry, session token
│     │  ├─ cards/               # product card, action buttons, lead form, confirm card
│     │  └─ theme/               # CSS vars from bot appearance
│     └─ vite.config.ts          # outputs widget.js (loader) + chat.[hash].js
├─ workers/
│  ├─ api/                       # Hono app
│  │  ├─ src/
│  │  │  ├─ index.ts             # router composition, DO/Queue exports
│  │  │  ├─ routes/              # dashboard/, widget/, oauth/, webhooks/, admin/
│  │  │  ├─ middleware/          # auth (JWKS), cors, origin-check, rate-limit, errors, request-id
│  │  │  ├─ services/            # chat-service, quota-service, conversation-service, lead-service
│  │  │  └─ durable-objects/     # RateLimiter, TokenRefreshLock
│  │  └─ wrangler.toml
│  └─ ingest/
│     ├─ src/{consumer.ts, cron.ts, jobs/{discover,fetch-page,extract-file,embed-doc,
│     │        shopify-sync,crm-sync,token-refresh,rollups,retention}.ts}
│     └─ wrangler.toml
├─ packages/
│  ├─ shared/                    # zod schemas, DTO types, error codes, constants, plan metric keys,
│  │                             #   brand/ (BrandConfig), email-templates/
│  ├─ ai-engine/                 # provider abstraction, model router, prompt builder,
│  │                             #   RAG (chunker, retriever, citation builder), tool registry/executor
│  ├─ integrations/
│  │  ├─ core/                   # Integration interface, OAuth helpers, credential vault, http client w/ SSRF guard
│  │  ├─ shopify/                # oauth, graphql client, storefront client, tools, webhooks, sync, mock
│  │  ├─ hubspot/                # oauth, crm client, tools, mock
│  │  └─ generic-api/            # action schema, template renderer, executor, inbound/outbound webhooks
│  ├─ database/                  # generated Supabase types, typed query helpers, RPC wrappers
│  ├─ crawler/                   # url normalizer, robots parser, sitemap parser, HTML extractor, SSRF guard
│  └─ ui/                        # shadcn-based component library + design tokens
├─ supabase/
│  ├─ migrations/                # timestamped SQL: schema, RLS, functions, indexes
│  ├─ tests/                     # SQL tests for RLS and quota functions
│  └─ seed.sql                   # plans, platform_settings defaults (no fake tenant data)
├─ tests/
│  ├─ e2e/                       # Playwright: dashboard flows, widget on a test HTML host
│  └─ fixtures/                  # sample sites/PDFs for ingestion tests
├─ docs/                         # phase2-decisions.md, eval/, architecture.md, database.md, ai-rag.md, integrations.md,
│                                #   security.md, infrastructure-and-quotas.md, roadmap.md,
│                                #   deployment.md + setup.md (Phase 2/6)
├─ .github/workflows/            # ci.yml (typecheck, lint, unit, SQL tests), deploy-*.yml
├─ .env.example
├─ PROJECT_STATUS.md
└─ package.json / pnpm-workspace.yaml / tsconfig.base.json
```

Rules: business logic lives in `packages/*` and `workers/*/services`; React components only render and call hooks. No component file over ~250 lines.

---

## 5. Hosting map (all free, no custom domain)

| Thing | URL shape |
|---|---|
| Dashboard | `https://robonexa.pages.dev` |
| Widget assets | `https://robonexa.pages.dev/widget.js` (same Pages project, `/widget/*` path) |
| API | `https://robonexa-api.<your-subdomain>.workers.dev` |
| Shopify / HubSpot redirect URIs | `https://robonexa-api.<sub>.workers.dev/oauth/{shopify,hubspot}/callback` |
| Webhooks | `https://robonexa-api.<sub>.workers.dev/webhooks/{shopify,hubspot,generic/:id}` |

Embed snippet (generated per bot):

```html
<script async src="https://robonexa.pages.dev/widget.js" data-bot-id="bot_7Kq2..."></script>
```

**Known limitations of a free domain:** auth emails can't be sent from your own domain, and Shopify's Customer Accounts features require the *merchant's* store to have a custom domain (see `integrations.md`). Nothing else in the brief needs a paid domain.

---

## 6. UI/UX direction (binding for Phase 2+)

- **Type:** Geist Sans / Geist Mono (OFL, free). Base size 14 px in the dashboard, 15 px in the widget.
- **Color:** a neutral zinc scale plus one accent, with semantic success/warn/danger. No gradients, no glass, and card radius ≤ 8 px.
- **Layout:** left sidebar (as briefed), top bar with an org switcher and usage meter, dense tables (TanStack Table) with column filters, and a right-side drawer for detail views instead of modal stacks.
- **States:** every list has a designed empty state with one primary action, skeleton loaders (no spinners on whole pages), and inline error states with a retry button.
- **Onboarding:** a 4-step checklist on Overview (create bot → add knowledge → customize → install), with a live widget preview beside the settings forms.
- **Widget:** WCAG 2.1 AA contrast is enforced on brand colors (the tool warns and auto-adjusts text color), it is fully keyboard-operable (focus trap in the open panel, Esc closes), uses `prefers-reduced-motion`, and becomes a full-height sheet on mobile under 480 px.
- **Charts:** Recharts, line/bar only, using the same neutral palette.
