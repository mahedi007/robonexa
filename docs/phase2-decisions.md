# Phase 2 Decisions (owner-approved, 29 Nov 2026)

These four decisions replace the related open questions from Phase 1. Where an earlier doc disagrees, this file wins until those docs are updated.

---

## D1 — Product & repository name

| Item | Value |
|---|---|
| Product name | **RoboNexa** (provisional) |
| Repository | `robonexa` |
| Domain | None purchased. Free subdomains only (`*.pages.dev`, `*.workers.dev`) |
| Trademark | **Not assumed.** A trademark/name search is a Phase 6 launch-checklist item before any public marketing |

### Branding is configuration, not code
- **Single source:** `packages/shared/src/brand/config.ts` exports a typed `BrandConfig` (`name`, `shortName`, `tagline`, `logoUrl`, `faviconUrl`, `supportEmail`, `poweredByText`, `poweredByUrl`, `accentColor`, `crawlerUserAgent`, `legalEntityName`). Defaults come from build-time env (`VITE_BRAND_*` / Worker vars). The runtime override lives in `platform_settings.branding`, editable in the super-admin panel.
- **The UI never hard-codes the name.** The dashboard, emails, widget "Powered by" line, page titles and crawler user agent all read `BrandConfig`. A CI lint rule fails on literal `RoboNexa` outside `brand/` and docs.
- **Brand-neutral technical identifiers**, so a rename doesn't break installed customer sites or stored data:
  - Widget DOM host element `<ai-assistant-widget>`, global `window.__aiw`, storage keys `aiw:*`, CSS custom properties `--aiw-*`
  - Database objects, table names and env var prefixes stay generic (`APP_*`, not `ROBONEXA_*`)
  - Bot public IDs (`bot_…`) and session tokens carry no brand
- **The one sticky item is the embed script URL** (`https://robonexa.pages.dev/widget.js`). Once customers install it, a rename means either keeping the old Pages project as a permanent redirecting loader, or moving to a custom domain later. The loader is built so `widget.js` at any URL can forward to the current asset host (`APP_WIDGET_ASSET_BASE`).
- If `robonexa.pages.dev` or `robonexa-api` is already taken when Phase 2 creates the projects, fall back to `robonexa-app` / `robonexa-api-1` and record the actual names in `PROJECT_STATUS.md`.

---

## D2 — Email

### Accounts
- **The platform owner/admin uses the owner's existing personal Gmail** as their RoboNexa login and as the owner of the Cloudflare, Supabase and GitHub accounts. That address is configured as `PLATFORM_OWNER_EMAIL` (a Worker var plus a `platform_admins` seed), **never committed to the repo**.
- **No dedicated Gmail account and no Gmail SMTP.** The personal Gmail is never configured as an SMTP sender for the platform.

### Customer auth email: what Supabase's built-in sender can and can't do
Supabase's built-in email service is used initially, as requested. Its documented limits matter:
- It **delivers only to addresses that are members of the Supabase project's team** (the owner's Gmail qualifies).
- It's capped at **2 messages per hour**.

So for invited beta customers, Supabase's own sender **won't deliver** their invite, verification or reset emails. The design handles this without paying and without abusing Gmail:

| Auth event | Beta delivery (default `EMAIL_DELIVERY_MODE=manual_link`) |
|---|---|
| **Customer invite** | The Worker (secret key) calls `auth.admin.generateLink({ type: 'invite', email })`, which returns the link without sending anything. The super-admin "Invitations" page shows **Copy link** and **Open draft in Gmail** (a pre-filled compose URL in the owner's own browser). The owner sends it personally, as an ordinary one-to-one email, which is also the most natural way to invite beta customers |
| **Email verification** | Accepting an invite link proves control of the mailbox, so invited users are created already confirmed. No separate verification email |
| **Password reset** | "Forgot password" creates a `password_reset_requests` row. The owner gets a dashboard notification, generates a `recovery` link the same way, and sends it. The flow is rate-limited and audit-logged. The owner's own account uses Supabase's built-in reset email, which works because the owner is a team member |
| **Team-member invite inside an org** | Same invite-link mechanism, gated by D4 |
| **Email change** | Disabled for the beta (admin-assisted if needed) |
| **Product notifications** (new lead, escalation) | In-app inbox plus optional tenant outbound webhooks (e.g. a Slack incoming webhook). No platform email in the beta |

### Configurable for later
- `EMAIL_DELIVERY_MODE`: `manual_link` (beta) → `supabase_builtin` (dev/testing; team addresses only) → `custom_smtp` (set in Supabase Auth settings once a transactional provider and domain exist) → `api_provider`.
- `packages/integrations/core/email/` defines an `EmailProvider` interface (`sendTransactional(template, to, vars)`) with a `NoopProvider` (beta) and adapters added later (Resend, Brevo, Postmark, SES…). Templates live in `packages/shared/email-templates` and use `BrandConfig`.
- Supabase's Send Email Auth Hook is the later path for routing auth emails through the same provider. It gets checked when the provider is chosen.
- **Switching providers changes configuration, not product code.**

---

## D3 — Languages: English, Bangla, Banglish

### Requirements
- Detect the visitor's language automatically, per message.
- Support mixed-language conversations (switching mid-conversation, and code-mixed sentences).
- Retrieve knowledge across languages: a Bangla or Banglish question must find English content and vice versa.
- **The embedding model is chosen by evaluation, before the search schema is finalized.**

### Language detection (zero AI cost)
Deterministic, in `packages/ai-engine/src/language/`:
1. **Script check:** the share of characters in the Bengali block (U+0980–U+09FF). Above 30% → `bn` (Bangla script).
2. **Latin-script text** → a Banglish classifier: a weighted lexicon of high-frequency romanized Bangla tokens and spellings (`ami, apni, tumi, ki, keno, kivabe, koto, dam, ache, nai, hobe, korte, chai, valo, bhalo, taka, kothay…`) plus character-bigram patterns. Score above threshold → `bn-Latn` (Banglish), otherwise `en`.
3. **Mixed messages** are labelled with both, and the dominant one drives the reply language.
4. The label is stored per message (`messages.lang`) and per conversation (rolling dominant language) for analytics.

The classifier is tuned on the evaluation set. Ambiguous short messages ("ok", "price?") inherit the conversation's language.

### Reply language policy (per bot, configurable)
- Default: **mirror the visitor.** Bangla script → reply in Bangla script; Banglish → reply in Banglish; English → English.
- Bot options: `mirror` | `always:<lang>` | `bangla_script_for_banglish` (some businesses prefer replying in proper Bangla).
- The detected label and the policy are passed to the model as an explicit instruction ("Reply in Banglish (Bengali written in Latin letters)"). Reliability gets measured in the evaluation below.

### Multilingual retrieval design (subject to the evaluation)
```
question → detect lang
  ├─ en       → embed(question)
  ├─ bn       → embed(question)
  └─ bn-Latn  → embed(question) + embed(transliterate_to_bangla(question))   [cheap rule-based transliterator first;
                                                                              LLM rewrite only if eval shows a gain]
→ dense search per query variant (pgvector)  +  lexical search (FTS 'simple' + pg_trgm for Banglish spelling variants)
→ Reciprocal Rank Fusion → top 6
```
- Chunks store their own `lang` (detected at ingestion) and the original text. Bilingual sites (English + Bangla pages) are indexed as-is; no translation at ingestion.
- `pg_trgm` trigram similarity catches Banglish spelling variation (`dam/daam`, `koto/kto`) that dense models handle poorly.

### Embedding evaluation (Phase 2, before the `knowledge_chunks` migration)
**Candidates** (all on Workers AI, IDs re-checked on the catalog when the eval runs):
- `@cf/google/embeddinggemma-2` at 256 / 512 / 768 dims
- `@cf/baai/bge-m3` (1024 dims; described as multilingual)
- Any other multilingual embedding model in the Workers AI catalog at evaluation time

**Test set** (built from real or realistic Bangladeshi business content: a bilingual shop site, a service business FAQ, and an education provider page):
- ~150 queries: 50 English, 50 Bangla, 50 Banglish, including **cross-language pairs** (Banglish → English page, Bangla → English page, English → Bangla page) and code-mixed queries
- Each query labelled with its relevant chunk(s)

**Metrics:** Recall@5, MRR@10 per language slice, plus neurons per 1M tokens, vector bytes per chunk, and the effect on DB capacity.

**Configurations compared:** each model × {dense only, dense + FTS, dense + FTS + trigram, + Banglish transliteration variant}.

**Decision rule:** choose the cheapest configuration whose **worst language slice** reaches Recall@5 ≥ 0.80 and is within 5 points of the best configuration. If no configuration reaches 0.80 for Banglish, ship the best one and flag Banglish as "beta quality" in the dashboard.

The output goes to `docs/eval/embeddings-2026-12.md`. The schema migration then fixes the embedding dimension, so the HNSW index can be built.

**Capacity impact.** At 1024 dims (bge-m3), each chunk takes ~2 KB of vector plus a larger index, roughly 40% more DB per tenant than 512-d. The quota docs get updated with the measured numbers.

### Chat-model language check (Phase 3, but planned now)
The cheapest candidate chat model may be weak in Bangla. The Phase 3 model eval gets Bangla and Banglish slices: answer correctness, grounding, staying in the right language/script, and tool-call validity. If the economy model fails Bangla, the router picks the cheapest passing model **per detected language**, e.g. granite for English and glm-4.7-flash for Bangla. That lowers platform AI capacity toward the conservative scenario (~25 fully used tenants).

---

### D3 outcome (29–30 Nov 2026), see `docs/eval/embeddings-2026-11-29.md`
- **Embedding model locked: `@cf/google/embeddinggemma-2`.** It scored 100% Recall@5 on English, Bangla, Banglish and cross-language queries at every dimension tested. `bge-m3` was weaker on Banglish (93%) at 7× the neurons and 4× the storage.
- **Dimension: 512.** The draft test saturated at 100%, so it couldn't separate 256/512/768. 512 is the safe middle: truncating to 256 later is free (Matryoshka); growing means re-embedding, which costs about 20 neurons per tenant. The next eval (real pages, pooled scope) confirms or revises this.
- **Retrieval design changed:** equal-weight hybrid fusion *lowered* recall (100% → 83%), because lexical lists can't cross languages and outvote the dense ranking. Production retrieval is **dense-led**: dense ranking at weight 1, FTS + trigram as a 0.3-weight boost (for names, SKUs, prices). The Banglish→Bangla variant stays for the lexical boost (it lifted lexical Banglish recall from 47% to 83%).
- Task prompts (`task: search result | query:`) made no measurable difference; they're kept as the model card recommends.
- **Harness tightened** for the next run: decisions use a *pooled* scope (every query searches all chunks) and an MRR@10 tie-break.

## D4 — Beta registration: invite-only

### Mechanism
- **Supabase Auth: "Allow new users to sign up" = OFF.** With sign-ups disabled, Supabase still lets existing users sign in and still accepts invites, so `signUp()` from any client is refused at the Auth server, not just hidden in the UI.
- **Platform setting** `platform_settings.registration = { mode: 'invite_only' | 'waitlist' | 'open', team_invites_require_admin_approval: true }`. The Worker enforces it, and the dashboard reads it to show or hide the sign-up UI.

### Flows
1. **Waitlist (public page)** — `robonexa.pages.dev/request-access`: name, email, company, website, use case. Stored in `access_requests` through a rate-limited Worker endpoint (no Supabase access from the page). No email is sent.
2. **Admin invites** (super-admin → Invitations): from a waitlist row, or manually. Fields: email, organization name (optional, pre-created), plan (default `beta`), expiry (default 7 days), note. Creates a `platform_invitations` row (token hash, status) and returns the invite link per D2.
3. **Acceptance:** the invitee opens the link → sets a password → the Worker matches the auth user's email to an open `platform_invitations` row → creates the organization (or attaches the pre-created one) with the invitee as owner → marks the invite `accepted`. A user without an accepted platform invitation (or org membership) is shown an "invite required" screen and **can't create organizations**. RLS and the Worker both check membership.
4. **Team members:** org owners can invite teammates within their plan's `team_members` limit. In the beta, those invitations stay `pending_approval` until the platform admin approves them (`team_invites_require_admin_approval`). After approval, the same link mechanism applies.
5. **Revocation / expiry:** admins can revoke unused invites; expired ones can't be used; every action goes to `audit_logs`.

### Ready for public registration later
Switching to open registration = turn on Supabase sign-ups + set `registration.mode = 'open'` + set the email mode to a real provider (verification emails need it). The org-creation RPC already handles the no-invitation path (applies the default plan) and is simply gated by the mode today. **No schema or code rewrite needed.**

### New/changed tables (added to `database.md`)
| Table | Columns | Access |
|---|---|---|
| `access_requests` | id, name, email, company, website, use_case, status (`new`/`invited`/`declined`), created_at, reviewed_by | Class C (admin via Worker) |
| `platform_invitations` | id, email (citext), token_hash, org_name, org_id null, plan_id, status (`pending`/`accepted`/`revoked`/`expired`), expires_at, invited_by, accepted_by, accepted_at | Class C |
| `password_reset_requests` | id, user_id, status, created_at, handled_by, handled_at | Class C |
| `organization_invitations` | + `status` adds `pending_approval`, `approved_by` | Class A (owner/admin) for create/read; approval is admin-only |
