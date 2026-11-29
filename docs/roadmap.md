# Phased Implementation Roadmap

Each phase ends with working, tested functionality, not screens. Session estimates assume focused build sessions. Each phase keeps `PROJECT_STATUS.md` current.

## Phase 2 — Foundation (≈4–5 sessions)

The decisions governing this phase are in `docs/phase2-decisions.md` (name, email, languages, invite-only).

**Build, in this order**

*2a. Repo & tooling*
- `robonexa` monorepo (pnpm), TS configs, ESLint/Prettier, Vitest, CI (typecheck, lint, unit, SQL tests, gitleaks, "no hard-coded brand" lint)
- `packages/shared/src/brand/` — `BrandConfig` with env defaults plus a `platform_settings.branding` override; brand-neutral widget/DOM/storage identifiers (D1)

*2b. Embedding evaluation spike (before the search schema is fixed, D3)*
- A small eval Worker + script: builds the English/Bangla/Banglish test set (~150 queries, with cross-language pairs), runs each candidate model and configuration, and writes `docs/eval/embeddings-2026-12.md`
- Language detector v1 (script check + Banglish lexicon) with unit tests on the same set
- **Gate:** embedding model + dimension chosen by the decision rule → recorded in `PROJECT_STATUS.md`

*2c. Database*
- `supabase/migrations`: full schema from `database.md`, including `access_requests`, `platform_invitations`, `password_reset_requests`, `organization_invitations.status = pending_approval`, `lang` columns, and the `knowledge_chunks` / `shopify_products` embedding columns at the **dimension chosen in 2b**
- RLS, helper functions, quota RPCs, `app.accept_platform_invitation()`, `app.create_organization()` (gated by `registration.mode`)
- Seed: plans + `platform_settings` (`branding`, `registration = invite_only`, `email.delivery_mode = manual_link`, `languages = [en, bn, bn-Latn]`), and the owner's `platform_admins` row from `PLATFORM_OWNER_EMAIL` (not committed)
- SQL tests: cross-tenant isolation, invite-only enforcement (a user without an invitation can't create an org), quota concurrency

*2d. API Worker*
- Hono skeleton, JWKS auth middleware, CORS, error envelope, request IDs, `/health`
- Admin endpoints: list/create/revoke invitations, generate invite and recovery links (`auth.admin.generateLink`), access-request review, team-invite approval
- Public endpoint: `POST /v1/public/access-requests` (rate-limited)
- `EmailProvider` interface + `NoopProvider`; `EMAIL_DELIVERY_MODE` switch

*2e. Dashboard*
- Vite + Tailwind + shadcn, design tokens driven by `BrandConfig`
- Auth: login, logout, **accept-invite (set password)**, forgot-password request screen, "invite required" screen. No public sign-up form while `mode = invite_only`
- Public "Request access" page
- Org switcher, profile, account settings, team page (invite → pending admin approval)
- App shell with all nav items (empty states that say what's coming, no fake data)
- Super-admin: Invitations (copy link / open draft in Gmail), Access requests, Password-reset requests, Team-invite approvals, Branding settings, Registration mode

*2f. Docs & config*
- `.env.example`, `docs/setup.md`, `docs/deployment.md` (first versions)

**Needs from you**
- GitHub repo `robonexa` (private is fine)
- Cloudflare account (free); Pages project `robonexa`, Worker `robonexa-api`
- 2 free Supabase projects (`robonexa-dev`, `robonexa-prod`) owned by your personal Gmail; **turn off "Allow new users to sign up"** in both
- Your personal Gmail address set as `PLATFORM_OWNER_EMAIL` (a Worker var, never committed)
- For the eval: 3–5 real URLs or pages of Bangladeshi business content (English + Bangla), plus a list of ~20 realistic Banglish questions your customers would ask (I'll draft the rest)

**Done when**
1. The embedding eval report exists and the model/dimension decision is recorded
2. You (platform admin) can create an invite, copy the link, and open it in a private window; the invitee sets a password, gets their organization, and lands in the dashboard shell
3. A logged-in user without an invitation can't create an organization (UI and API), and `signUp()` from the browser is refused by Supabase
4. An org owner's teammate invite waits for your approval, then works
5. A forgot-password request appears in admin; the generated recovery link resets the password
6. Changing `platform_settings.branding.name` changes the product name across the dashboard without a code change
7. Cross-tenant and invite-only SQL tests pass in CI

## Phase 3 — Core chatbot (≈5–6 sessions)

**Build**
- Chatbot CRUD, duplicate, activate/deactivate, appearance editor with live preview, allowed domains
- Knowledge: website/sitemap/URL crawl (Queues), PDF/DOCX/TXT upload + `toMarkdown`, FAQ editor, manual text, status/progress, refresh, delete source, indexed counts
- `ai-engine`: provider abstraction, model router, chunker, hybrid retrieval RPC, prompt builder, citations
- **Chat-model evaluation harness** with English/Bangla/Banglish slices → lock default models and per-language routing (results in `docs/eval/`)
- Language detection wired into chat: reply-language policy per bot, mixed-language conversations, Banglish transliteration query variant
- Conversation API (session, message streaming, history), quota reserve/settle, no-AI mode
- Widget: loader, Shadow DOM UI, streaming, typing indicator, suggested questions, persistence, lead form card, mobile layout, keyboard a11y; embed snippet page with install instructions per platform (WordPress, Shopify theme, Webflow, Wix, Framer, Squarespace, plain HTML/React)

**Needs from you:** a test website you control (a free `pages.dev` site is fine) and 1–2 real sample PDFs

**Done when:** a bot trained on a real site answers grounded questions with citations on a plain HTML test page and in a React test app, says "I don't know" for out-of-scope questions, and stops AI cleanly when quota is hit.

## Phase 4 — Business integrations (≈4–5 sessions)

**Build**
- Integration core (vault, OAuth state, single-flight refresh DO, health checks, status UI)
- Shopify: OAuth (expiring tokens), Storefront token, catalog sync + webhooks, product search/details/inventory/recommend tools, cart + checkout with confirmation cards, compliance webhooks, uninstall
- HubSpot: OAuth, contact upsert, company + association, note with summary, refresh/reauth, disconnect
- Generic API actions builder + tester; inbound webhooks
- Tool registry permissions UI per bot

**Needs from you:** Shopify Partner account + dev store; HubSpot developer account + test account; app credentials entered as Worker secrets (step-by-step in `setup.md`)

**Done when:** **live** runs against a real Shopify dev store and a real HubSpot test account are recorded in `PROJECT_STATUS.md`.

## Phase 5 — SaaS features (≈3–4 sessions)

**Build**
- Usage & Limits page (meters, daily/monthly), plan limit enforcement for all metrics
- Conversation inbox (filters, labels, status, transcript, summary, escalate/close), human-reply notes
- Leads table (status, labels, CSV export, CRM sync status), support requests
- Analytics (rollups, common & unanswered questions, integration status, recent conversations) + Overview dashboard
- Super admin: totals, AI usage vs breaker, customers list, suspend/unsuspend, plan & limit editor, overrides, platform settings (models, budget, kill switch), integration monitor, error log viewer, audit log
- Outbound webhooks; optional Turnstile

**Done when:** every Overview stat is computed from real data, and admin changes to limits take effect immediately and are audit-logged.

## Phase 6 — Hardening & launch (≈2–3 sessions)

**Build**
- Playwright e2e (dashboard + widget on test host pages, mobile viewports), load/concurrency tests for quotas and rate limits
- Security checklist run (`security.md` §3), dependency audit
- Brand name check (trademark search, name availability) before any public launch; decide on the custom domain + transactional email provider before opening registration
- Performance: widget size budget (loader ≤ 4 KB gz, chat ≤ 45 KB gz), Lighthouse impact check on the host page
- Backups export job + restore drill, retention jobs, monitoring alerts (admin email via the SMTP account or webhook)
- Final `deployment.md`, `setup.md`, `integrations.md` setup steps, launch runbook; re-verify all free-tier limits

**Done when:** the checklist is all green and a fresh deploy from a clean clone works by following `setup.md` alone.

---

## Risk register

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | 10k neurons/day caps the whole platform at roughly 340–675 AI replies/day | Certain | High | Cheap default model, per-tenant daily caps, breaker, no-AI mode, BYO-key/paid path ready |
| R2 | Cheapest models answer poorly or call tools unreliably | Medium | High | Eval harness before locking; per-bot model profile; tool-free answer path |
| R3 | 10 ms CPU limit exceeded on some requests (large JSON, crypto, HTML) | Medium | Medium | Small units of work, streaming parsers, `toMarkdown` off-CPU, CPU profiling in `wrangler dev` |
| R4 | Supabase built-in email delivers only to project team members | Certain | Medium (invite-only beta) | Admin-generated invite/recovery links sent personally by the owner (`manual_link` mode); `EmailProvider` + custom SMTP when a domain exists (`phase2-decisions.md` D2) |
| R15 | Bangla/Banglish retrieval or answer quality below target | Medium | High | Embedding eval gate in Phase 2; per-language model routing in Phase 3; Banglish flagged "beta quality" if it misses target |
| R16 | Brand name unavailable (trademark or `pages.dev` name taken) | Medium | Medium | Branding is config; brand-neutral technical IDs; trademark check before launch |
| R17 | Manual invite/reset links don't scale past a small beta | Certain later | Low now | Fine for 25–50 tenants; switch `EMAIL_DELIVERY_MODE` to a provider before opening registration |
| R5 | Supabase project pauses / no backups on Free | Medium | High | Keep-alive cron, nightly export job, restore drill |
| R6 | 500 MB DB fills | Medium (later) | High | halfvec(512), catalog caps, retention, size monitor in admin with an alert at 70% |
| R7 | Free-tier terms or limits change | Medium | Medium | Limits as config, provider interfaces, re-verify at each phase |
| R8 | Workers AI model deprecations | High | Medium | Model IDs in settings, eval harness, re-embed job |
| R9 | Shopify public-app review/protected data approvals delay order features | High | Low (beta) | Beta excludes order lookup; catalog/cart only |
| R10 | Shopify rotating refresh token race | Medium | High | Single-flight DO lock, atomic store, `needs_reauth` recovery |
| R11 | Origin spoofing / scripted widget abuse drains quota | Medium | Medium | DO rate limits, per-bot caps, auto-pause, optional Turnstile |
| R12 | Host-site CSP blocks the widget | Medium | Low | Document CSP allowances; iframe fallback mode |
| R13 | HNSW + tenant filter recall issues | Medium | Medium | Iterative scan (pgvector ≥ 0.8) or exact search for small bots; retrieval eval |
| R14 | Multilingual (e.g., Bangla) retrieval quality | Medium | Medium | Eval embeddinggemma-2 vs bge-m3; FTS `simple` config as a lexical backstop |

## Configuration you will provide (by phase)

| Variable / item | Where | Phase |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Pages env + Worker vars | 2 |
| `SUPABASE_SECRET_KEY` | Worker secret | 2 |
| `SESSION_SIGNING_KEY`, `CREDENTIALS_KEK` (32-byte random, base64) | Worker secrets | 2 / 4 |
| `PLATFORM_OWNER_EMAIL` (your personal Gmail) | Worker var + admin seed (not committed) | 2 |
| `EMAIL_DELIVERY_MODE=manual_link` | Worker var | 2 |
| Supabase Auth: sign-ups OFF; built-in email left as-is (no custom SMTP) | Supabase dashboard | 2 |
| `VITE_BRAND_NAME=RoboNexa` (+ other `VITE_BRAND_*`) | Pages env | 2 |
| Cloudflare account ID + API token (for GitHub Actions deploy) | GitHub secrets | 2 |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, `SHOPIFY_API_VERSION=2026-10` | Worker vars/secrets | 4 |
| `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET`, `HUBSPOT_API_VERSION=2026-09` | Worker vars/secrets | 4 |
| Your user ID in `platform_admins` | SQL | 2 |
