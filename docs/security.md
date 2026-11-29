# Security Architecture

## 1. Trust boundaries

| Zone | Trusted? | Notes |
|---|---|---|
| API/Ingest Worker code + secrets | Yes | Only place holding the Supabase secret key, OAuth client secrets, `CREDENTIALS_KEK`, `SESSION_SIGNING_KEY` |
| Postgres (RLS) | Yes (second line) | Enforces tenant isolation even for user-JWT queries |
| Dashboard SPA | **No** | Holds only the publishable key + the user's JWT |
| Widget / host page | **No** | Holds the public bot ID + a short-lived visitor session token |
| LLM output | **No** | Treated like user input: parsed, validated, never executed directly |
| Crawled pages, uploaded documents, tool/API responses | **No** | Data only. Never instructions |

## 2. Controls by threat

**Tenant isolation.** `org_id` on every row, composite FKs, RLS on every table (Class A/B/C, see `database.md`), membership checked in the Worker before every dashboard route, and no client-supplied tenant ID trusted. CI runs SQL tests that try cross-tenant reads/writes as user B against user A's data.

**Authentication.** Supabase Auth with email verification required before creating bots. The Worker verifies access tokens against the project's JWKS and checks `aud`, `exp` and `iss`. Password reset uses Supabase flows. The session lives in the SPA (localStorage) and is sent as a Bearer header; there are no cookies, so CSRF doesn't apply to the API.

**Widget sessions.** `POST /v1/widget/session {public_id}` returns an HMAC-signed token `{bot, visitor, conv?, exp: 24h}`. Each message must present it. The token is rotated on expiry.

**Allowed domains & CORS.** Widget routes respond with `Access-Control-Allow-Origin` only for origins in `chatbot_domains`. Requests with a missing or unknown `Origin` are rejected for browser routes. *Honest caveat:* a scripted client can forge `Origin`, so the domain check stops embedding on other websites but does not stop API abuse. Rate limits and quotas do that. Dashboard API CORS: only the Pages origin(s).

**Domain verification.** Optional "Verify domain" (meta tag or `/.well-known/robonexa.txt` token, checked by the crawler). It's required before crawling more than the plan's page limit or enabling Shopify on a non-myshopify domain.

**Rate limiting & abuse.**
- Layer 1: Rate Limiting binding (coarse, per IP).
- Layer 2: Durable Object sliding windows: per (IP hash, bot) 20 msgs/min, per visitor 60 msgs/hour, per bot 300 msgs/hour (all configurable).
- Layer 3: quotas.
- Message length cap 2,000 chars, conversation turn cap, and the bot's AI auto-pauses on abnormal spikes (admin alert).
- Optional Cloudflare Turnstile (free) on the first message, evaluated in Phase 5.

**OAuth.** `state` is 256-bit, hashed at rest, single-use, 10-minute TTL, and bound to the org and user. Shopify HMAC is verified on the callback, and the shop domain is regex-validated. Granted scopes are verified, redirect URIs are exact-match, and tokens are encrypted and refreshed single-flight.

**Credential storage.** AES-256-GCM with a per-record random IV, the key from the Worker secret `CREDENTIALS_KEK` (versioned via `key_version` for rotation), and AAD = `integration_id` (ciphertext can't be swapped between rows). The table is Class C. Credentials are never returned by any API, never logged, and never placed in model context.

**Webhooks.** Shopify: HMAC-SHA256 over the raw body, constant-time compare, 401 on failure. Generic: HMAC + timestamp window. All are idempotent via `webhook_events` unique keys. Bodies are size-capped.

**SSRF (crawler + API actions).** http(s) only, ports 80/443 (actions: 443 only). The host is resolved via DoH, and the request is rejected if any A/AAAA record is private, loopback, link-local, CGNAT or multicast. No IP-literal hosts, and none of `localhost`, `*.local` or `*.internal`. Redirects are followed manually (max 3) with re-validation on each hop. Response size is capped at 2 MB, timeout is 10 s, content-type is allow-listed, and robots.txt is respected. Crawl scope is the source's host only.

**Prompt injection.** Retrieved text and tool results go in untrusted-labelled blocks, and platform rules sit above tenant instructions. Tools are allow-listed per bot and arguments are schema-validated. Consequential actions need a visitor-UI confirmation nonce. Output link filtering is applied. Tool results are field-mapped and truncated. A tenant's content can only affect their own bot, because retrieval is filtered by `bot_id`.

**Files.** Extension + MIME + magic-byte check (PDF `%PDF-`, DOCX zip signature), 5 MB cap, uploads via a signed URL to a private bucket with an org-scoped path (`org/{org_id}/bot/{bot_id}/…`), Storage RLS, filename sanitization, and no files ever served publicly.

**XSS.** The widget renders model output as sanitized Markdown (allow-list: paragraphs, lists, bold, italics, code, links passing the link filter). Product cards come from structured data, not HTML. The dashboard escapes by default (React), and conversation viewers use the same sanitizer.

**Privacy.** Leads require explicit consent with the exact consent text stored. Visitors get no IP storage (hash only, transient), and the beta defaults to 90-day message retention. There is a tenant data-export endpoint, plus delete-conversation and delete-lead actions. Shopify compliance webhooks are honored.

**Admin.** `platform_admins` is checked server-side on every `/v1/admin/*` route. Admin actions (suspend, quota change, settings) are written to `audit_logs`. Admin impersonation is out of scope for the beta.

**Audit logging.** Sign-ins (from Auth hooks where available), member/role changes, integration connect/disconnect, credential rotation, API action changes, exports, deletions, admin actions, and quota overrides.

**Secrets hygiene.** `.env.example` holds placeholders only. Real values are set with `wrangler secret put` and in GitHub Actions secrets. Gitleaks runs in CI, and the frontend build fails if a string matching `sb_secret_` or a client secret pattern appears in the bundle.

## 3. Pre-launch security checklist

- [ ] RLS enabled on **every** table (CI query: `select relname from pg_class where relkind='r' and relnamespace='public'::regnamespace and not relrowsecurity` returns zero rows)
- [ ] Cross-tenant SQL test suite passes (read, insert, update, delete, RPC)
- [ ] `anon` has no table grants; Class C tables have no `authenticated` grants
- [ ] Secret key absent from all frontend bundles (CI grep) and from git history (gitleaks)
- [ ] Worker secrets set in prod: `SUPABASE_SECRET_KEY`, `CREDENTIALS_KEK`, `SESSION_SIGNING_KEY`, `SHOPIFY_CLIENT_SECRET`, `HUBSPOT_CLIENT_SECRET`
- [ ] JWT verification rejects expired, wrong-issuer and wrong-audience tokens (tests)
- [ ] OAuth state replay, expiry and cross-org tests pass; Shopify HMAC tamper test returns 401
- [ ] Webhook HMAC tamper + replay tests pass
- [ ] SSRF test matrix passes (private IPs, DNS rebinding to private, redirects to private, IPv6 loopback, non-standard ports)
- [ ] Prompt-injection test set (instructions embedded in crawled pages and PDFs) doesn't trigger tools or leak the system prompt
- [ ] Consequential tool without nonce → rejected; reused nonce → rejected
- [ ] Rate limits enforced under parallel load (k6/autocannon script); quota counters never exceed limits under concurrency
- [ ] File upload rejects spoofed MIME and oversize files
- [ ] Widget sanitizer XSS test corpus passes
- [ ] CORS: dashboard API rejects foreign origins; widget rejects origins not on the allow-list
- [ ] Admin routes return 403 for non-admins (tested with a normal tenant JWT)
- [ ] Supabase "Allow new users to sign up" is OFF in prod; `signUp()` from the browser is refused
- [ ] Invite and recovery links are single-use and expire; revoked invites fail; invite email must match the accepting account
- [ ] A user without an accepted invitation or membership can't create an organization (API + RLS test)
- [ ] Access-request endpoint is rate-limited and stores no more than the form fields
- [ ] `PLATFORM_OWNER_EMAIL` and other personal data are absent from the repo (CI grep)
- [ ] Audit log entries exist for each sensitive action type
- [ ] Credential key rotation runbook tested once
- [ ] Backup export job ran and restore was tested on the dev project
- [ ] Error responses never include stack traces or provider error bodies in production
- [ ] Shopify compliance webhooks registered and tested via Shopify CLI trigger
