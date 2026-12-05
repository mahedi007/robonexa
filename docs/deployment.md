# Deployment guide (free plans, no card, no domain)

You'll do this once. Allow about 45 minutes. Each part ends with a check.

**What goes where**

| Piece | Service | Address you'll get |
|---|---|---|
| Database + logins | Supabase (free) | `https://<ref>.supabase.co` |
| Backend API | Cloudflare Workers (free) | `https://robonexa-api.<your-subdomain>.workers.dev` |
| Dashboard website | Cloudflare Pages (free) | `https://robonexa.pages.dev` (or similar) |

Keep a private note (Notepad) open. You'll collect 7 values along the way. **Never paste them into chat or commit them to GitHub.**

| # | Value | Where it comes from |
|---|---|---|
| 1 | Database password | Part A, step 2 |
| 2 | `SUPABASE_URL` | Part A, step 5 |
| 3 | `SUPABASE_PUBLISHABLE_KEY` | Part A, step 5 |
| 4 | `SUPABASE_SECRET_KEY` | Part A, step 5 |
| 5 | `SUPABASE_DB_URL` | Part A, step 6 |
| 6 | `CLOUDFLARE_API_TOKEN` (deploy token) | Part C, step 1 |
| 7 | `DASHBOARD_URL` | Part D, step 4 |

---

## Part A — Supabase (≈15 min)

1. Go to **supabase.com** → sign in with your Gmail → **New project**.
2. Name: `robonexa`. **Database password**: click *Generate*, copy it to your note (value 1). Region: **Southeast Asia (Singapore)**, the closest to Bangladesh. Plan: Free. → **Create project**, then wait about 2 minutes.
3. **Turn off public sign-ups:** left menu **Authentication** → **Sign In / Providers** → turn **off** "Allow new users to sign up" → Save.
   (Invitations still work: you create them from the admin panel.)
4. **Create your own admin login:** **Authentication** → **Users** → **Add user** → **Create new user** → your Gmail + a strong password → tick **Auto Confirm User** → Create.
5. **API keys:** **Project Settings** (gear icon) → **API Keys**.
   - Copy the **Project URL** (looks like `https://abcd.supabase.co`) → value 2.
   - Copy the **Publishable key** (`sb_publishable_…`) → value 3.
   - Under **Secret keys**, create or reveal a secret key (`sb_secret_…`) → value 4. Treat it like a password.
6. **Database address for GitHub:** click **Connect** (top of the project page) → **Session pooler** → copy the string. It looks like
   `postgresql://postgres.abcd:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`.
   Replace `[YOUR-PASSWORD]` with value 1 → this is value 5.
   *Use the Session pooler, not "Direct connection": GitHub's machines can't reach the direct address.*

## Part B — Set up the database from GitHub (≈5 min)

1. GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**. Add:
   - `SUPABASE_DB_URL` = value 5
   - `PLATFORM_OWNER_EMAIL` = your Gmail (the same one you created in A4)
2. **Actions** tab → **db-migrate** (left) → **Run workflow** → **Run workflow**.
3. **Check:** it turns green ✅ in about 1 minute. Open the run → the **Apply migrations…** step should end with
   `migrations applied: 8`, `seed ok` and `admin platform admin set`.
   You can run it again any time; it only applies new changes.

## Part C — Deploy the backend API (≈10 min)

1. **Cloudflare deploy token** (separate from your Workers AI token):
   dash.cloudflare.com → profile icon → **My Profile → API Tokens → Create Token** → template **Edit Cloudflare Workers** → **Use template** → Account Resources: your account; Zone Resources: *All zones* is fine (you have none) → **Continue to summary → Create Token** → copy it (value 6).
2. **Workers subdomain (first time only):** in Cloudflare, open **Workers & Pages**. If it asks you to choose a `workers.dev` subdomain, pick one (e.g. your name) and save.
3. Add these GitHub repository secrets (same place as B1):
   - `CLOUDFLARE_API_TOKEN` = value 6
   - `SUPABASE_URL` = value 2
   - `SUPABASE_PUBLISHABLE_KEY` = value 3
   - `SUPABASE_SECRET_KEY` = value 4
   - `DASHBOARD_URL` = `https://robonexa.pages.dev` *(a guess for now; you'll correct it in Part D if Cloudflare gives a different name)*
   - `CF_ACCOUNT_ID` already exists from the language test.
4. **Actions → deploy-api → Run workflow**.
5. **Check:** when green, open the log of **Deploy Worker with secrets** and find the line with your Worker address, e.g. `https://robonexa-api.yourname.workers.dev`. Open `<that address>/health` in your browser. You should see `{"ok":true,"environment":"production"}`. Save the address; it's your **API URL**.

## Part D — Deploy the dashboard (≈10 min)

1. Cloudflare → **Workers & Pages → Create → Pages → Import an existing Git repository** → connect GitHub → pick `robonexa`.
2. Build settings:
   - Project name: `robonexa`
   - Production branch: `main`
   - Framework preset: **None**
   - Build command: `pnpm install --frozen-lockfile && pnpm --filter @robonexa/dashboard build`
   - Build output directory: `apps/dashboard/dist`
   - Root directory: *(leave empty)*
3. **Environment variables** (same screen, before deploying):
   - `VITE_SUPABASE_URL` = value 2
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = value 3
   - `VITE_API_URL` = your API URL from C5 (no trailing slash)
   - `NODE_VERSION` = `22`
   - `PNPM_VERSION` = `10.28.0`
   - `SKIP_DEPENDENCY_INSTALL` = `1`
   → **Save and Deploy**. Wait about 2 minutes.
4. Cloudflare shows your site address, e.g. `https://robonexa.pages.dev` → value 7.
   **If it differs from what you put in C3**, update the GitHub secret `DASHBOARD_URL` and re-run **deploy-api**. The API only accepts requests from this exact address.

## Part E — Connect logins to the dashboard (≈3 min)

Supabase → **Authentication → URL Configuration**:
- **Site URL**: value 7 (e.g. `https://robonexa.pages.dev`)
- **Redirect URLs** → add `https://robonexa.pages.dev/**` (use your real address)
→ Save. Without this, invitation and reset links won't open the dashboard.

## Part F — Test it end to end (≈5 min)

1. Open your dashboard address → sign in with the Gmail + password from A4.
   You land in **Platform admin → Invitations** (you have no workspace yet).
2. **New invitation** → use a *second* email address you own, workspace name e.g. "Test Shop" → Create.
3. Click **Open draft in Gmail** → send it to yourself.
4. Open the email on your phone or in a private browser window → click the link → set a password.
   You should land in the "Test Shop" workspace overview.
5. In that workspace, **Settings → Team**: invite a third address → it shows *Awaiting approval*.
   Back in your admin account → **Team approvals** → **Approve & get link**.
6. Try **Forgot password?** on the sign-in page with the test address → it appears under **Password resets** in admin.

If any step fails, send a screenshot of the screen (and, for GitHub steps, the red log lines).

---

### Notes
- **Re-deploying:** dashboard changes deploy automatically when you push to `main` (Pages watches the repo). API changes need **deploy-api** to be run again; database changes need **db-migrate**.
- **Free-plan behaviour:** Supabase pauses a project after a week with no activity. Signing in once a week, or the keep-alive job added in a later phase, prevents it.
- **Second Supabase project for testing (optional, later):** repeat Part A as `robonexa-dev` when you want a safe place to try changes.

## Applying updates (one zip, no re-uploading files)
After the one-time setup (`.github/workflows/apply-update.yml` and `scripts/apply-update.sh` in the repo):
1. Go to the `updates/` folder of the repo, then **Add file → Upload files**. Drop in the update zip, for example `robonexa-3b.zip`, and commit to `main`.
   In vscode.dev you can drag the zip into `updates/` and commit from Source Control.
2. Open **Actions → apply-update**. The run goes **apply → ci → db-migrate → deploy-api**, and each step only starts if the one before it passed.
3. The dashboard rebuilds on Cloudflare Pages automatically.

If a step fails, nothing after it runs. Send a screenshot of the failed step; the fix arrives as another small zip.
Workflow files (`.github/`) can't be changed this way, because the GitHub Actions token isn't allowed to change them. Those few files are uploaded by hand, and I'll say so when it's needed.

## Phase 3 notes (knowledge, AI answers, chat widget)
- **No new Cloudflare or Supabase setup.** The Worker now has a Workers AI binding and a cron that runs every minute; both deploy with **deploy-api**. The widget is built into the dashboard (`/widget.js`).
- **If deploy-api fails with an authentication or permission error that mentions AI:** edit the `CLOUDFLARE_API_TOKEN` token in Cloudflare (My Profile → API Tokens), add **Account → Workers AI → Read**, save, and re-run deploy-api. The docs don't say whether this is needed, so it's listed here just in case.
- **Before adding a website to the knowledge base**, list it under Chatbot → Install → Allowed websites. The crawler only reads sites listed there.
- **The chat only loads** on allowed websites, in the dashboard's Test chat tab, and on `localhost` while the bot is in test mode.
