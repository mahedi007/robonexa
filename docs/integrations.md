# Integrations Architecture

All integrations implement one interface in `packages/integrations/core`:

```ts
interface IntegrationProvider {
  id: 'shopify' | 'hubspot' | 'generic_api';
  beginConnect(ctx, input): Promise<{ redirectUrl: string }>;      // creates oauth_states row
  completeConnect(ctx, callbackParams): Promise<IntegrationRecord>;
  disconnect(ctx, integration): Promise<void>;                     // revoke remotely where supported, wipe credentials
  getAccessToken(ctx, integration): Promise<string>;               // single-flight refresh via TokenRefreshLock DO
  healthCheck(ctx, integration): Promise<HealthStatus>;
  tools(): ToolDefinition<any>[];
  handleWebhook?(req: Request): Promise<Response>;
  mock?: MockAdapter;                                              // used ONLY in automated tests; UI badge "MOCK"
}
```

Shared building blocks: an OAuth `state` generator (256-bit random, stored hashed, 10-minute TTL, single use, bound to org + user), the credential vault (AES-256-GCM, versioned key from Worker secret `CREDENTIALS_KEK`), an HTTP client with timeout, retry-with-jitter on 429/5xx and SSRF guard, and a per-installation token bucket.

Integration status shown to tenants: `connected`, `needs_reauth`, `error`, `disconnected`, plus `mode: live | mock`.

---

## 1. Shopify

### Facts checked against shopify.dev (28 Nov 2026)

- Latest stable Admin API version: **2026-10**. Each version is supported for at least 12 months. A new version ships every quarter, so the version is kept in config.
- The REST Admin API has been legacy since Oct 2024, and **new public apps must use the GraphQL Admin API only** (since 1 Apr 2025).
- **Public apps must use expiring offline access tokens**: the access token lasts 1 hour and the refresh token 90 days. Shopify replaces the refresh token on each use. This has been required for new public apps since 1 Apr 2026.
- Apps distributed through the App Store must subscribe to the mandatory compliance webhooks `customers/data_request`, `customers/redact` and `shop/redact`, and must return 401 on an invalid HMAC.
- Storefront API carts: `cartCreate`, then query `cart { checkoutUrl }` when the buyer is ready. The cart ID includes a `?key=` secret that must never be exposed.
- Customer data such as email/phone requires **level 2 protected customer data** approval. Shopify's Customer Accounts MCP route also requires the merchant's store to have a custom domain.

### Developer setup (all free)
Shopify Partner account → Dev Dashboard app → development store(s). The app is **non-embedded** (merchants use our dashboard, not Shopify admin), with redirect URL `https://robonexa-api.<sub>.workers.dev/oauth/shopify/callback`.

**Distribution decision.** Start with the app installed on development stores. The code follows **public-app rules** from day one (GraphQL only, expiring tokens, compliance webhooks, minimal scopes), so moving to App Store distribution later is a submission, not a rewrite. The exact distribution model (listed vs. unlisted) gets confirmed at the start of Phase 4.

### Scopes (minimum for the beta)
`read_products`, `read_inventory`, `unauthenticated_read_product_listings`, `unauthenticated_read_product_inventory`, `unauthenticated_write_checkouts`, `unauthenticated_read_checkouts`. **No `read_orders` and no customer scopes in the beta.** The exact scope strings get checked against the current access-scopes reference in Phase 4.

### OAuth flow

```mermaid
sequenceDiagram
  participant U as Tenant (dashboard)
  participant A as API Worker
  participant S as Shopify
  U->>A: POST /v1/integrations/shopify/connect {shop: "acme.myshopify.com"}
  A->>A: validate shop ^[a-z0-9][a-z0-9-]*\.myshopify\.com$, create oauth_state
  A-->>U: redirectUrl = https://{shop}/admin/oauth/authorize?client_id&scope&redirect_uri&state
  U->>S: merchant approves
  S->>A: GET /oauth/shopify/callback?code&hmac&shop&state&timestamp
  A->>A: verify HMAC (constant-time), state (unused, unexpired, same org), shop regex, timestamp skew
  A->>S: POST /admin/oauth/access_token {client_id, client_secret, code, expiring: 1}
  S-->>A: access_token (1h), refresh_token (90d), scope
  A->>A: verify granted scopes ⊇ required; encrypt + store credentials
  A->>S: GraphQL: shop info, storefrontAccessTokenCreate, webhookSubscriptionCreate (products/*, inventory, app/uninstalled)
  A->>A: enqueue shopify-sync (initial catalog)
  A-->>U: 302 → dashboard /integrations?connected=shopify
```

**Token refresh.** This is proactive: a cron job refreshes any token expiring within 10 minutes, and any call also refreshes on demand. Refresh is **single-flight per integration**, using a Durable Object keyed by `integration_id`, because a rotating refresh token used twice in parallel risks invalidating the installation. The new pair is stored atomically. If Shopify returns `invalid_grant`, the integration is marked `needs_reauth` and the tenant sees a banner.

### Capabilities → implementation

| Capability | API | Notes |
|---|---|---|
| Store info | Admin GraphQL `shop` | name, currency, primary domain |
| Product search ("black shirts under $30") | **Local `shopify_products` cache**: hybrid semantic (halfvec) + FTS with SQL filters on `price_min`, `available`, `product_type`, tags | The model's tool args are structured: `{query, max_price?, min_price?, color?, size?, in_stock_only?}` |
| Details, variants, prices | Storefront API `product(handle)` **live**, cached in KV for 5 minutes | Prices and availability are never quoted from a stale cache |
| Inventory ("in size M?") | Storefront `variant.availableForSale` / `quantityAvailable` (if the scope allows) | Answers "available / not available", not exact stock, unless the merchant opts in |
| Recommendations ("something similar") | Nearest neighbours in the `shopify_products` embedding space, same product_type, in stock | Admin GraphQL `productRecommendations` evaluated in Phase 4 as an alternative |
| Cart ("add two of these") | Storefront `cartCreate` / `cartLinesAdd` | **Consequential → confirmation card.** Cart ID (with key) is stored server-side on the conversation and never sent to the model or widget |
| Checkout link | Storefront `cart { checkoutUrl }` at the moment of click | Visitor pays on Shopify checkout. We never touch payment data |
| Order status ("where is my order?") | **Beta: no order lookup.** The bot explains how to check and links the store's account/order-status page | Lookup by order number + email alone is unsafe and explicitly excluded. Phase 4+ option: Customer Account API OAuth for the visitor (needs level-2 protected-data approval and a custom domain on the merchant store) |
| Sync | Initial: paginated Admin GraphQL `products` (or bulk operation for big catalogs), capped by plan (beta 500). Incremental: webhooks `products/create`, `products/update`, `products/delete`, `inventory_levels/update` | Each webhook is a queue message with an embed refresh if the title/description changed |
| Webhooks | `app/uninstalled` → mark disconnected, wipe credentials. Compliance webhooks → `customers/data_request` (we store no customer PII → respond/record), `customers/redact` (delete any leads/conversations linked to that customer email for the shop), `shop/redact` (delete all shop data) | HMAC `X-Shopify-Hmac-Sha256` over the raw body, constant-time compare. Idempotent via `X-Shopify-Webhook-Id` → `webhook_events` |
| Rate limits | GraphQL cost-based throttling | Client reads `extensions.cost.throttleStatus` and backs off |

**Data minimization.** We store catalog data only. Visitor PII reaches us only through our own consented lead form, never by pulling it from Shopify.

---

## 2. HubSpot

### Facts checked against developers.hubspot.com (28 Nov 2026)

- OAuth access tokens expire after **30 minutes** (`expires_in`), and refresh tokens are long-lived. A 401 response alone isn't a valid signal to refresh.
- Public OAuth apps: **110 requests per 10 seconds per installed account**. The CRM Search API has its own, stricter limits.
- The APIs moved to **date-based versioning**: `2026-03` was the first, `2026-09` is the latest. New integrations should use the latest date version.

### Developer setup (all free)
A HubSpot developer account, an app on the current developer platform (via HubSpot CLI projects) with OAuth auth, plus a free developer test account to install into. Redirect URL: `https://robonexa-api.<sub>.workers.dev/oauth/hubspot/callback`.

### Scopes (minimum)
`crm.objects.contacts.read`, `crm.objects.contacts.write`, `crm.objects.companies.read`, `crm.objects.companies.write`, plus `oauth`. Notes are associated to contacts. The exact note/association scope strings get checked in Phase 4.

### Flow
1. Connect: authorize URL with `client_id`, `scope`, `redirect_uri`, `state` → callback → verify state → exchange the code at the token endpoint for the configured API version → fetch token metadata (`hub_id`) → store `external_account_id = hub_id`, encrypted tokens and `expires_at`.
2. Refresh: proactively before `expires_at` (single-flight DO lock). An `invalid_grant` response marks the integration `needs_reauth`.
3. Disconnect: delete the refresh token via the OAuth API, wipe credentials, mark disconnected.

### Lead → CRM workflow

```
Visitor asks about services → bot offers consultation (capture_lead proposal)
→ widget shows lead form pre-filled from conversation (name, email, company, phone optional, requirements)
  + consent checkbox with tenant's consent text  ── visitor submits ──▶ POST /v1/widget/leads
→ lead row saved (consent_text + consent_at)  →  Queue: crm-sync {lead_id}
→ Ingest worker:
   1. upsert contact by email   (batch upsert with idProperty=email → no duplicates, no Search API call)
   2. if company given: search company by domain (from email/website) → create if missing → associate contact↔company
   3. create Note: conversation summary + page URL + bot name → associate to contact
   4. lead.crm_sync_status = 'synced', crm_external_id = contactId
   errors: 429 → retry with backoff (queue retry); 4xx validation → 'failed' + reason shown in Leads UI
```

**No duplicate contacts** is guaranteed by the email-keyed upsert. Property mapping (e.g. `requirements` → a custom property or the note) is configurable per integration, with sensible defaults. A per-installation token bucket (at most 100 per 10 s, leaving headroom under 110) is enforced in the sync job.

---

## 3. Generic REST API & webhooks

### Admin-configured API actions (no free-form AI requests)

A tenant admin defines an **action**:

```jsonc
{
  "name": "check_property_availability",
  "description": "Check whether a property is available for given dates",
  "method": "GET",
  "base_url": "https://api.acme-properties.com",       // fixed host, https only
  "path_template": "/v2/properties/{property_id}/availability",
  "query_template": { "from": "{{args.from}}", "to": "{{args.to}}" },
  "headers_template": { "Authorization": "Bearer {{secret.api_key}}" },   // secret refs resolved server-side
  "input_schema": { "type": "object", "required": ["property_id","from","to"],
                    "properties": { "property_id": {"type":"string","pattern":"^[A-Za-z0-9-]{1,40}$"},
                                    "from": {"type":"string","format":"date"}, "to": {"type":"string","format":"date"} } },
  "response_mapping": { "available": "$.data.available", "price": "$.data.nightly_rate" },
  "max_response_bytes": 32768, "timeout_ms": 8000, "consequential": false
}
```

Guarantees:
- The **model chooses only arguments**, which are validated against `input_schema` (JSON Schema → zod at load). Path values are URL-encoded, and templates can't change host, scheme or port.
- **SSRF guard**: https only, port 443, the host must be a public DNS name (no IP literals, `localhost`, `.local`, `.internal`, or RFC1918/link-local/CGNAT results via DNS-over-HTTPS lookup), redirects are not followed, and the response is size-capped.
- Secrets are stored encrypted like OAuth tokens and are never displayed after saving (write-only fields).
- Response mapping returns only mapped fields to the model.
- `consequential: true` → same visitor confirmation flow as Shopify carts.
- A "Test action" button in the dashboard runs the action with sample args and shows the raw and mapped result.

### Webhooks
- **Inbound** (`POST /webhooks/generic/:integration_id`): HMAC-SHA256 signature header + timestamp (±5 min), idempotency key, body ≤ 64 KB, and allow-listed event types (e.g. `knowledge.upsert` to push FAQ/content updates).
- **Outbound** (Phase 5): events `lead.created`, `conversation.escalated` and `support_request.created`, signed with a per-endpoint secret, retried through the Queue with exponential backoff. This is also how tenants get free notifications (e.g. a Slack incoming-webhook URL) without the platform paying for email.

---

## 4. Testing integrations honestly

- Unit/integration tests use the provider `mock` adapters (recorded GraphQL/REST fixtures). These runs are labelled **MOCK** in test output and in the UI.
- Phase 4 acceptance requires a **live run** against a real Shopify development store and a real HubSpot developer test account, recorded in `PROJECT_STATUS.md` with the date. Anything not run live stays marked **unverified**.
