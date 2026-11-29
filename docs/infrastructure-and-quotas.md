# Zero-Cost Infrastructure & Quota Analysis

Checked against official provider docs on **28 Nov 2026**. Free tiers change, so the admin panel shows these limits as configurable values, and Phase 6 re-checks them before launch.

## 1. Free-tier limits that shape the design

### Cloudflare Workers (Free)
| Limit | Value | Design consequence |
|---|---|---|
| Requests | 100,000/day (resets 00:00 UTC). Over it → Error 1027 | Widget config cached at the edge, one request per chat turn, no polling from the widget |
| **CPU per invocation** | **10 ms** (HTTP and Cron) | No PDF parsing in-isolate (use `toMarkdown`), one page per queue message, streaming HTML parsing via `HTMLRewriter`, no heavy crypto loops. Network wait doesn't count as CPU |
| Subrequests | 50 per invocation (1,000 to Cloudflare services) | Chat turn budget ≈ 8–15 subrequests. Crawl = 1 page per message |
| Memory | 128 MB | Stream large responses; cap fetched page size at 2 MB |
| Cron triggers | 5 per account | Used: (1) token refresh + reservation cleanup, every 10 min; (2) nightly rollups + retention; (3) Supabase keep-alive/health. Two left spare |
| Workers per account | 100 | We use 2 |

### Cloudflare other services (Free)
| Service | Free limit | Our use |
|---|---|---|
| **Workers AI** | **10,000 neurons/day**, resets 00:00 UTC. On the Free plan, usage **stops** at the allocation (no overage billing); operations fail with an error | The only AI provider. Internal breaker at **9,000** (10% headroom) |
| Queues | 10,000 operations/day; 24 h retention | ≈3 ops per message (write, read, ack) → ~3,300 jobs/day |
| Durable Objects | SQLite backend only; 100k requests/day; 5 GB storage | Rate limiter + token-refresh locks |
| KV | 100k reads/day; **1,000 writes/day**; 1 GB | Read-mostly config cache only |
| Workflows | Included, but **3,000 steps/day** | Not used (too few steps for crawling) |
| Vectorize | 5M stored dimensions, 30M queried dims/month | Not used at launch (≈9.7k vectors at 512-d for the whole platform) |
| R2 | 10 GB-month, 1M Class A, 10M Class B, free egress | **Deferred**: activation appears to need a payment method on the account |
| Rate Limiting binding | Approximate, per-location, 10 s or 60 s windows | Coarse first gate only. Exact limits live in the Durable Object |
| Pages | Static hosting on `*.pages.dev` | Dashboard + widget assets |

### Supabase (Free)
| Limit | Value | Design consequence |
|---|---|---|
| Database | **500 MB** per project | halfvec(512) embeddings, catalog caps, 90-day message retention on beta |
| Egress | 5 GB (+5 GB cached) | Retrieval returns ≤ 6 chunks; dashboard lists paginated |
| Storage | 1 GB, 50 MB max file | App limit 5 MB/file, plan `storage_bytes` quota (beta 25 MB/tenant) |
| MAU | 50,000 | Not a constraint |
| Active projects | 2 | `dev` + `prod` |
| **Pausing** | Paused after 1 week of inactivity | Daily cron health ping keeps prod active. Dev may pause (fine) |
| Backups | **No automatic backups or PITR** | Nightly logical export of critical tables via GitHub Actions (`pg_dump` → encrypted artifact in a private repo), documented in Phase 6 |
| Logs | 1-day retention | Our own `error_logs` table (14 days) for admin error monitoring |
| **Auth email** | Built-in sender only delivers to the **project's team members**, at **2 messages/hour** | Invited customers can't receive Supabase emails. Handled below |

### Auth email (decided 29 Nov 2026, see `phase2-decisions.md` D2)
- Supabase's built-in email stays on, as the owner chose. It covers the owner's own account (a team member).
- Customer invites and password resets use **admin-generated links** (`auth.admin.generateLink`, which returns the link without sending). The owner shares them personally. `EMAIL_DELIVERY_MODE=manual_link`.
- No Gmail SMTP and no dedicated mailbox. The owner's personal Gmail is the admin login only.
- Later: a transactional provider through custom SMTP (Supabase Free supports custom SMTP) or the `EmailProvider` interface, ideally with a domain. This is a config switch.

## 2. AI capacity math

Assumptions per reply: ~2,500 input tokens (system + 6 chunks + history), ~250 output tokens. A tool turn = planner call (2,500 in / 80 out) + final call (2,800 in / 250 out). The embedding cost per question is negligible (~0.005 neurons).

| Model | Neurons per reply | Replies/day at 9,000-neuron budget |
|---|---|---|
| granite-4.0-h-micro | 6.4 | ~1,400 |
| glm-4.7-flash | 22.8 | ~390 |
| llama-3.1-8b-instruct-fp8-fast | 19.0 | ~470 |
| gpt-oss-20b | 52.3 | ~170 |
| llama-4-scout-17b-16e | 80.7 | ~110 |
| llama-3.3-70b-fp8-fast | 117.9 | ~76 |

**Platform scenarios** (20% of replies involve a tool turn on glm-4.7-flash):

| Scenario | Avg neurons/reply | AI replies/day | AI replies/month | Fully used beta tenants* |
|---|---|---|---|---|
| A: granite default + glm for tools | 13.3 | ~675 | ~20,000 | **~50** |
| B: glm for everything (if granite quality is too low) | 26.5 | ~340 | ~10,000 | **~25** |

\*"Fully used" = 100 conversations × 4 AI replies = 400 replies/month. Real tenants use far less on average, so the realistic beta size is larger. Plan for **25–50 active tenants** and treat anything beyond that as a reason to start paid plans.

**Ingestion is cheap.** Embedding a full beta tenant (20 pages + 5 documents) costs about 20 neurons with embeddinggemma-2, or ~140 with bge-m3.

**The daily cap is the real ceiling, not the monthly one.** Neurons reset at 00:00 UTC (06:00 in Dhaka), and unused capacity doesn't roll over. One busy day can exhaust the platform. Controls:
- Per-tenant daily cap (`ai_replies_day`, beta: 30) so no single tenant can take more than about 5% of the platform day in scenario A.
- A platform breaker at 9,000 neurons (admin-configurable), plus a kill switch.
- Reserve-then-settle accounting (see `database.md` §5), so concurrent requests can't overshoot.

## 3. Beta plan (seed values, admin-editable)

| Metric | Beta limit |
|---|---|
| chatbots | 1 |
| websites | 1 |
| conversations_month | 100 |
| ai_replies_month | 400 (≈ 4 replies per conversation on average) |
| ai_replies_day | 30 |
| max AI replies per conversation | 15 |
| indexed_pages | 20 |
| documents | 5 (≤ 5 MB each) |
| storage_bytes | 25 MB |
| shopify_products (cache) | 500 |
| integration_actions_month | 300 |
| integrations | Shopify, HubSpot (generic API actions: 3) |
| team_members | 2 |
| message retention | 90 days |

These are **application limits**, not provider guarantees. Provider exhaustion (e.g. the platform neuron breaker) is shown to visitors as no-AI mode and to tenants as a banner.

## 4. Upgrade path (when money exists)

| Pressure | First paid step | Code change |
|---|---|---|
| AI capacity | Workers Paid ($5/mo plan; neurons over 10k billed at $0.011/1k) **or** BYO-key / OpenAI provider for paying tenants | Config only. The internal budget breaker **must stay on**, because Workers Paid bills overage instead of stopping |
| CPU 10 ms | Workers Paid raises CPU limits | None (same code, fewer splits needed) |
| DB 500 MB | Supabase Pro | None |
| File storage | Enable R2 (`BlobStore` adapter) | Adapter switch |
| Email | Buy domain → domain SMTP | Config |
