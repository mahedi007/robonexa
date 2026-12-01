# Embedding evaluation (English / Bangla / Banglish)

Decides the embedding model and vector dimension **before** the `knowledge_chunks` vector column is created
(see `docs/phase2-decisions.md` D3).

## Run
```bash
# Offline: lexical baselines only (no account needed)
pnpm --filter @robonexa/embedding-eval eval:offline

# Full: needs a Cloudflare API token with Workers AI permission (dashboard → My Profile → API Tokens → "Workers AI" template)
export CF_ACCOUNT_ID=...   # Cloudflare dashboard → Workers & Pages → Account ID
export CF_API_TOKEN=...
pnpm eval:embeddings
```
The full run embeds ~30 chunks and ~110 query texts per model (well under 100 neurons in total). Results are
cached in `results/cache.json` (git-ignored), so re-runs are free. The report goes to `docs/eval/embeddings-<date>.md`.

## Data
- `data/corpus.json`: knowledge chunks `{id, lang, business, title, text}`
- `data/queries.json`: `{id, lang: en|bn|bn-Latn, text, relevant: [chunk ids]}`

Data (Dec 2026): 30 draft chunks about three fictional businesses + 28 chunks from real Bangladeshi sites (Daraz, Pickaboo, Chaldal, Rokomari policies, paraphrased with a `source` field; catalogue text marked `illustrative`), and 141 queries including the owner's 17 retrieval-type Banglish questions with English/Bangla equivalents. Metric: Hit@5 (any relevant chunk in the top 5).
