# RoboNexa (provisional name)

Multi-tenant AI website assistant SaaS: businesses train a chatbot on their website, documents and FAQs, connect Shopify/HubSpot/custom APIs, and install it anywhere with one `<script>` tag.

Built for a $0 start on Cloudflare (Pages, Workers, Workers AI, Queues, Durable Objects, KV) + Supabase Free (Postgres, Auth, Storage, pgvector).

## Docs
| Doc | What's in it |
|---|---|
| [docs/deployment.md](docs/deployment.md) | **Step-by-step deployment** (Supabase, API Worker, dashboard) |
| [docs/phase2-decisions.md](docs/phase2-decisions.md) | Name/branding, email, languages (EN/BN/Banglish), invite-only beta |
| [docs/architecture.md](docs/architecture.md) | Product & system architecture, ADRs, diagrams, folder structure, UI direction |
| [docs/database.md](docs/database.md) | ER diagram, tables, RLS & tenant isolation, indexes, quota functions |
| [docs/ai-rag.md](docs/ai-rag.md) | Provider abstraction, model choices, ingestion, retrieval, tools |
| [docs/integrations.md](docs/integrations.md) | Shopify, HubSpot, generic API & webhooks |
| [docs/infrastructure-and-quotas.md](docs/infrastructure-and-quotas.md) | Verified free-tier limits, AI capacity math, beta plan |
| [docs/security.md](docs/security.md) | Threat controls + pre-launch checklist |
| [docs/roadmap.md](docs/roadmap.md) | Phases 2–6, risks, configuration you'll provide |
| [PROJECT_STATUS.md](PROJECT_STATUS.md) | Where the build stands |

Status: Phase 1 (architecture) complete. See `PROJECT_STATUS.md`.
