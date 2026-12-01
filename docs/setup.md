# Setup (Phase 2: first version)

> **Deploying for real?** Follow `docs/deployment.md`. It does everything from GitHub Actions and the Cloudflare/Supabase dashboards, with no local tools needed. This file is for running things on your own computer.

Everything here is on free plans and needs no credit card. Steps are marked **[you]** when only you can do them (account owner actions).

## 0. Local requirements
- Node 20+ and pnpm 10 (`corepack enable`)
- Optional for database tests: PostgreSQL 16 (`bash supabase/tests/run-local.sh`). CI runs these automatically.

```bash
pnpm install
pnpm lint && pnpm typecheck && pnpm test     # unit tests
pnpm db:test                                  # migrations + RLS/quota SQL tests on local Postgres 16
```

## 1. GitHub **[you]**
1. Create a repository named `robonexa` (private is fine).
2. From the project folder:
   ```bash
   git init && git add . && git commit -m "Phase 2 foundation"
   git branch -M main
   git remote add origin https://github.com/<you>/robonexa.git
   git push -u origin main
   ```
3. CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests, gitleaks and the database tests on every push.
   Gitleaks' GitHub Action is free for personal accounts; on an organization account it needs a (free) licence key, otherwise remove that step.

## 2. Supabase **[you]**
1. Sign in at supabase.com with your personal Gmail and create two projects: `robonexa-dev` and `robonexa-prod` (Free plan: 2 active projects).
2. In **each** project: Authentication → Sign In / Providers → Email: **turn off "Allow new users to sign up"**. Leave the built-in email service as it is (no custom SMTP; see `phase2-decisions.md` D2).
3. Authentication → URL Configuration:
   - Site URL: `https://robonexa.pages.dev` (prod) or `http://localhost:5173` (dev)
   - Redirect URLs: add `https://robonexa.pages.dev/**` and `http://localhost:5173/**`
4. Project Settings → API Keys: copy the **publishable** key and create a **secret** key. Use the new keys, not the legacy anon/service_role keys.
5. Apply the database:
   ```bash
   npx supabase login
   npx supabase link --project-ref <dev-project-ref>
   npx supabase db push                     # applies supabase/migrations
   psql "$SUPABASE_DB_URL" -f supabase/seed.sql
   ```
6. Create your admin account: Authentication → Users → **Add user** → your Gmail + a strong password (this works while sign-ups are off). Then:
   ```bash
   psql "$SUPABASE_DB_URL" -v owner_email="<your gmail>" -f supabase/scripts/bootstrap-admin.sql
   ```
   It should print `platform admin set`. Your email is passed on the command line and is never committed.

## 3. Cloudflare **[you]**
1. Create a free Cloudflare account (your Gmail). No card is needed for Workers, Workers AI, Pages, Queues, KV or Durable Objects. **Do not enable R2 yet** (it asks for a payment method).
2. Note your **Account ID** (Workers & Pages → Overview, right side).
3. Create an API token: My Profile → API Tokens → Create Token. Use the **Workers AI** template for the evaluation, and a separate **Edit Cloudflare Workers** token for deploys.

## 4. Run the embedding evaluation (Phase 2 gate)
```bash
export CF_ACCOUNT_ID=... CF_API_TOKEN=...      # Workers AI token
pnpm eval:embeddings
```
The report is written to `docs/eval/embeddings-<date>.md`. It costs well under 100 of the 10,000 free daily neurons.
Before the final decision, add your real business pages and Banglish questions to `tools/embedding-eval/data/` (format in its README).

When a configuration is chosen:
```bash
node scripts/new-embeddings-migration.mjs <dims> <@cf/model-id>
npx supabase db push
```

## 5. API Worker (local)
```bash
cd workers/api
cp ../../.env.example .dev.vars    # keep only the Worker section; fill in dev values
npx wrangler dev
curl http://localhost:8787/health
```
Production secrets:
```bash
npx wrangler secret put SUPABASE_SECRET_KEY --env production
npx wrangler secret put PLATFORM_OWNER_EMAIL --env production
npx wrangler deploy --env production
```
Fill `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `wrangler.toml` `[env.production.vars]` (both are safe to commit).
If the Worker name `robonexa-api` is taken on your account subdomain, change `name` and record it in `PROJECT_STATUS.md`.

## 6. Dashboard (local)
```bash
cd apps/dashboard
cp ../../.env.example .env.local   # keep the VITE_* lines; fill in dev values
pnpm dev                            # http://localhost:5173
```
Production deploys run on Cloudflare Pages (see `docs/deployment.md`, Part D).

## 7. Inviting a beta customer (once the dashboard exists)
Admin → Invitations → New invitation → **Open draft in Gmail** (or Copy link) → send it yourself. The link signs the invitee in once; they set a password and their workspace is created. Password resets work the same way from Admin → Password resets.
