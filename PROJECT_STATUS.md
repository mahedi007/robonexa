# PROJECT_STATUS

_Last updated: 29 Nov 2026. Phase 2 in progress (2a–2d built and tested; 2b live run and 2e dashboard pending)._

## Current phase: Phase 2 — Foundation
| Step | Status | Notes |
|---|---|---|
| 2a Repo & tooling, BrandConfig | ✅ Done | pnpm monorepo, strict TS, Vitest, CI workflow, brand-name lint, secret/personal-data scan |
| 2b Language detector + embedding eval | 🟡 Harness done, **live run blocked** | Needs `CF_ACCOUNT_ID` + `CF_API_TOKEN`. Offline lexical baseline done (see below) |
| 2c Database | ✅ Done (except vector columns) | 7 migrations, seed, admin bootstrap, 73 SQL checks + concurrency test passing on Postgres 16. Vector columns wait for the 2b decision |
| 2d API Worker | ✅ Done | Hono, Supabase JWKS auth, CORS, errors, rate limiting (SQLite DO), public + me + admin invitation/reset routes, 19 tests |
| 2e Dashboard shell | ⏳ Next session | Auth screens (accept-invite, forgot password, request access), app shell, super-admin invitations |
| 2f Docs & config | 🟡 Partly done | `.env.example`, `docs/setup.md` (v1). `docs/deployment.md` comes with 2e |

## Test results (this session, local)
| Suite | Result |
|---|---|
| `pnpm test` (shared, ai-engine, api) | 46 passed (4 brand, 23 language, 19 API) |
| `pnpm typecheck` | all packages pass |
| `pnpm lint` (brand + secrets) | pass |
| `pnpm db:test` | 7 migrations + seed apply cleanly; 41 assertions + 32 must-fail checks pass; 25 concurrent quota requests at cap 5 → exactly 5 granted |

The DB tests run on plain Postgres 16 with stand-ins for Supabase's auth roles (`supabase/tests/00_supabase_stubs.sql`). **They haven't run on a real Supabase project yet.** That happens when `supabase db push` runs against `robonexa-dev`.

## Embedding evaluation: preliminary (offline, lexical only)
Draft dataset: 30 chunks, 90 queries (30 EN / 30 BN / 30 Banglish), 60 cross-language.
| Configuration | R@5 EN | R@5 BN | R@5 Banglish |
|---|---|---|---|
| Keyword (FTS) | 50% | 50% | 47% |
| + trigram | 50% | 50% | 50% |
| + Banglish→Bangla variant | 50% | 50% | **83%** |

The rule-based transliteration variant clearly helps Banglish. The 50% ceiling is expected: keyword search can't cross languages, so the dense models must close that gap. **No model decision yet.**

## Decisions (owner, 29 Nov 2026), see `docs/phase2-decisions.md`
D1 name RoboNexa (provisional, configurable) · D2 personal Gmail = admin only; manual invite/reset links; `EmailProvider` for later · D3 EN/BN/Banglish with eval-first embeddings · D4 invite-only with admin approval.

## Implementation decisions made this session
- Emails are stored as lowercase `text` (not `citext`): citext comparisons inside locked-down security-definer functions are unreliable.
- pgcrypto/pg_trgm live in the `extensions` schema (Supabase layout); every function call is schema-qualified.
- RLS is **not** forced on table owners, so trusted helper functions keep working. Client roles are still fully restricted (verified by tests).
- PostgREST only exposes `public`: user-callable RPCs are thin `public.*` wrappers; everything else stays in the private `app` schema.
- Invite/recovery tokens are generated in Postgres; only SHA-256 hashes are stored.
- Team invites are created by org owners but forced to `pending_approval` by a trigger while beta approval is on.
- Count-based plan limits (chatbots, websites, documents, team members) are enforced in Postgres with advisory locks.
- An `invite` link for an email that already has an account falls back to a magic link.

## Needed from the owner
1. **Cloudflare account ID + a Workers AI API token** → unblocks the live embedding eval (2b)
2. **3–5 real Bangladeshi business pages (EN + BN) and ~20 real Banglish questions** → makes the eval decision trustworthy
3. GitHub repo `robonexa`; 2 Supabase projects with sign-ups off (steps in `docs/setup.md`)

## Known issues / risks
- pgvector is not installed in the local test Postgres; vector columns get tested on Supabase after the eval.
- `RateLimiter` Durable Object not yet exercised in `wrangler dev` (unit tests use the in-memory limiter).
- The draft eval dataset is synthetic; results must be re-run with real content.

## Next steps
1. 2e: dashboard shell (Vite + React + Tailwind + shadcn): login, accept-invite, forgot/reset password, request access, invite-required, app shell + empty states, super-admin Invitations / Access requests / Password resets / Team approvals / Branding / Registration mode
2. 2b live: run the eval with your account → generate the embeddings migration
3. First deploy to `robonexa-dev` + `wrangler dev` smoke test; write `docs/deployment.md`

## Verification log
| Date | What | Result |
|---|---|---|
| 2026-11-28 | Provider limits & API facts (docs) | Verified from official docs |
| 2026-11-29 | Supabase invites/admin links work with sign-ups disabled | Confirmed (docs + GoTrue behavior) |
| 2026-11-29 | Migrations, RLS, invite-only, quotas, concurrency | Pass on local Postgres 16 (Supabase stubs) |
| 2026-11-29 | API auth (ES256 JWKS), CORS, rate limits, admin gating | Pass (unit tests, fake data stores) |
| — | Migrations on real Supabase | Not yet |
| — | Live embedding eval | Blocked: needs Cloudflare token |
