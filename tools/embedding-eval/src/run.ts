/**
 * Embedding & retrieval evaluation for English / Bangla / Banglish (docs/phase2-decisions.md D3).
 *
 *   pnpm eval:embeddings                 # full run (needs CF_ACCOUNT_ID + CF_API_TOKEN)
 *   pnpm --filter @robonexa/embedding-eval eval:offline   # lexical configs only, no network
 *   flags: --offline  --models=@cf/baai/bge-m3,...  --out=docs/eval/embeddings-YYYY-MM.md
 *
 * Two scopes are reported:
 *   per-business: each query searches only its own business's chunks (what production does)
 *   pooled:       each query searches ALL chunks (harder: more distractors). Used for the decision,
 *                 because the per-business scope saturates on small corpora (run of 2026-11-29).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toBanglaVariant } from '@robonexa/ai-engine/language';
import { BM25, Trigram, rrf, rrfWeighted } from './lexical';
import { hitAt, mean, mrrAt } from './metrics';
import { CloudflareEmbedder, DEFAULT_MODELS, rankByCosine, truncate, type ModelSpec } from './embed';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
type Doc = { id: string; lang: string; business: string; title: string; text: string };
type Query = { id: string; lang: 'en' | 'bn' | 'bn-Latn'; text: string; relevant: string[]; business?: string | null; source?: string };
type Scope = 'per-business' | 'pooled';
const corpus: Doc[] = JSON.parse(readFileSync(resolve(here, '../data/corpus.json'), 'utf8'));
const queries: Query[] = JSON.parse(readFileSync(resolve(here, '../data/queries.json'), 'utf8'));
const docById = new Map(corpus.map((d) => [d.id, d]));

const args = Object.fromEntries(
  process.argv.slice(2).filter((a) => a !== '--').map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k!, v ?? 'true']; }),
);
const offline = args.offline === 'true' || !process.env.CF_ACCOUNT_ID || !process.env.CF_API_TOKEN;
const today = new Date().toISOString().slice(0, 10);
const outPath = resolve(root, args.out ?? `docs/eval/embeddings-${today}.md`);
const LEXICAL_BOOST = 0.3; // weight of lexical lists when fused with dense (production plan after 2026-11-29)

const businesses = [...new Set(corpus.map((d) => d.business))];
const businessOfQuery = (q: Query) => q.business ?? docById.get(q.relevant[0]!)!.business;
/** Relevant chunks for a scope: per-business only counts chunks of that business (production behaviour). */
const relevantFor = (q: Query, scope: Scope) => {
  if (scope === 'pooled') return q.relevant;
  const own = q.relevant.filter((r) => docById.get(r)!.business === businessOfQuery(q));
  return own.length ? own : q.relevant;
};
const docText = (d: Doc) => `${d.title}\n${d.text}`;
const poolKey = (q: Query, scope: Scope) => (scope === 'pooled' ? '*' : businessOfQuery(q));

const lexIndex = new Map<string, { bm25: BM25; tri: Trigram }>();
for (const key of [...businesses, '*']) {
  const ds = key === '*' ? corpus : corpus.filter((d) => d.business === key);
  lexIndex.set(key, { bm25: new BM25(ds.map((d) => d.id), ds.map(docText)), tri: new Trigram(ds.map((d) => d.id), ds.map(docText)) });
}

interface ConfigResult {
  name: string; family: 'lexical' | 'dense' | 'hybrid'; model?: string; dims?: number;
  bytesPerVector: number; neuronsPerMTokens: number;
  rankings: Record<Scope, Map<string, string[]>>;
}
const results: ConfigResult[] = [];
const SCOPES: Scope[] = ['per-business', 'pooled'];

function variantsOf(q: Query, translit: boolean): string[] {
  if (!translit || q.lang !== 'bn-Latn') return [q.text];
  const v = toBanglaVariant(q.text);
  return v ? [q.text, v] : [q.text];
}
function lexicalLists(q: Query, scope: Scope, useTrigram: boolean, translit: boolean): string[][] {
  const l = lexIndex.get(poolKey(q, scope))!;
  const lists: string[][] = [];
  for (const text of variantsOf(q, translit)) {
    lists.push(l.bm25.search(text));
    if (useTrigram) lists.push(l.tri.search(text));
  }
  return lists;
}
const perScope = (fn: (q: Query, s: Scope) => string[]) =>
  Object.fromEntries(SCOPES.map((s) => [s, new Map(queries.map((q) => [q.id, fn(q, s)]))])) as Record<Scope, Map<string, string[]>>;

const addLexical = (name: string, tri: boolean, tr: boolean) =>
  results.push({ name, family: 'lexical', bytesPerVector: 0, neuronsPerMTokens: 0,
    rankings: perScope((q, s) => rrf(lexicalLists(q, s, tri, tr))) });
addLexical('FTS (BM25 proxy)', false, false);
addLexical('FTS + trigram', true, false);
addLexical('FTS + trigram + Banglish→Bangla variant', true, true);

let embedStats = '';
if (!offline) {
  const selected = args.models ? DEFAULT_MODELS.filter((m) => args.models!.split(',').includes(m.id)) : DEFAULT_MODELS;
  const specs: ModelSpec[] = [];
  for (const m of selected) {
    specs.push(m);
    if (m.queryPrefix) specs.push({ ...m, label: `${m.label} (no prompt)`, queryPrefix: undefined, docPrefix: undefined });
  }
  mkdirSync(resolve(here, '../results'), { recursive: true });
  const embedder = new CloudflareEmbedder(process.env.CF_ACCOUNT_ID!, process.env.CF_API_TOKEN!, resolve(here, '../results/cache.json'));
  for (const m of specs) {
    const docInputs = corpus.map((d) => (m.docPrefix ? m.docPrefix(d.title) : '') + docText(d));
    const qTexts = [...new Set(queries.flatMap((q) => variantsOf(q, true)))];
    const qInputs = qTexts.map((t) => (m.queryPrefix ?? '') + t);
    const docVecs = await embedder.embed(m.id, docInputs);
    const qVecs = new Map((await embedder.embed(m.id, qInputs)).map((v, i) => [qTexts[i]!, v]));
    for (const dims of m.dims) {
      const dv = corpus.map((d, i) => ({ id: d.id, business: d.business, v: truncate(docVecs[i]!, dims) }));
      const dense = (q: Query, s: Scope, tr: boolean) => {
        const pool = s === 'pooled' ? dv : dv.filter((d) => d.business === businessOfQuery(q));
        return rrf(variantsOf(q, tr).map((t) => rankByCosine(truncate(qVecs.get(t)!, dims), pool)));
      };
      const base = { model: m.label, dims, bytesPerVector: dims * 2 + 8, neuronsPerMTokens: m.neuronsPerMTokens };
      results.push({ ...base, name: `${m.label} @${dims} dense`, family: 'dense',
        rankings: perScope((q, s) => dense(q, s, false)) });
      results.push({ ...base, name: `${m.label} @${dims} dense + Banglish variant`, family: 'dense',
        rankings: perScope((q, s) => dense(q, s, true)) });
      results.push({ ...base, name: `${m.label} @${dims} hybrid, equal RRF`, family: 'hybrid',
        rankings: perScope((q, s) => rrf([dense(q, s, false), ...lexicalLists(q, s, true, false)])) });
      results.push({ ...base, name: `${m.label} @${dims} dense-led + lexical boost ${LEXICAL_BOOST}`, family: 'hybrid',
        rankings: perScope((q, s) => {
          const lex = lexicalLists(q, s, true, true);
          return rrfWeighted([dense(q, s, true), ...lex], [1, ...lex.map(() => LEXICAL_BOOST)]);
        }) });
    }
  }
  const s = embedder.stats;
  const neurons = specs.reduce((sum, m) => sum + (s.tokensApprox / specs.length) * m.neuronsPerMTokens / 1e6, 0);
  embedStats = `Embedding API calls: ${s.calls}, cached inputs reused: ${s.cached}, approx. tokens embedded: ${s.tokensApprox} (≈${neurons.toFixed(1)} neurons).`;
}

// ---- metrics ----
const isCross = (q: Query) => q.relevant.every((r) => docById.get(r)!.lang !== q.lang);
const slices: Record<string, (q: Query) => boolean> = {
  en: (q) => q.lang === 'en', bn: (q) => q.lang === 'bn', 'bn-Latn': (q) => q.lang === 'bn-Latn', 'cross-language': isCross,
  'owner Banglish': (q) => q.source === 'owner',
};
type Row = { r: ConfigResult; recall: Record<string, number>; worst: number; mrr: number };
const rowsFor = (scope: Scope): Row[] => results.map((r) => {
  const recall: Record<string, number> = {};
  for (const [s, f] of Object.entries(slices)) recall[s] = mean(queries.filter(f).map((q) => hitAt(r.rankings[scope].get(q.id)!, relevantFor(q, scope), 5)));
  const worst = Math.min(recall.en!, recall.bn!, recall['bn-Latn']!);
  return { r, recall, worst, mrr: mean(queries.map((q) => mrrAt(r.rankings[scope].get(q.id)!, relevantFor(q, scope), 10))) };
});

// ---- decision rule (phase2-decisions.md D3, tightened 2026-11-30) ----
// Decide on the pooled scope. Pass = worst slice R@5 >= 80% and within 5 points of the best.
// Among passing configs, keep those whose MRR@10 is within 0.02 of the best passing MRR, then pick the cheapest.
const pooledRows = rowsFor('pooled');
const vectorRows = pooledRows.filter((x) => x.r.family !== 'lexical');
const bestWorst = Math.max(0, ...vectorRows.map((x) => x.worst));
const passing = vectorRows.filter((x) => x.worst >= 0.8 && x.worst >= bestWorst - 0.05);
const bestMrr = Math.max(0, ...passing.map((x) => x.mrr));
const finalists = passing
  .filter((x) => x.mrr >= bestMrr - 0.02)
  .sort((a, b) => a.r.bytesPerVector - b.r.bytesPerVector || a.r.neuronsPerMTokens - b.r.neuronsPerMTokens || b.mrr - a.mrr);
const pick = finalists[0] ?? [...vectorRows].sort((a, b) => b.worst - a.worst || b.mrr - a.mrr)[0];

const pct = (n: number) => (n * 100).toFixed(0);
const lines: string[] = [];
lines.push(`# Embedding & retrieval evaluation — ${today}`, '');
lines.push(`Dataset: ${corpus.length} chunks (${corpus.filter((d) => d.lang === 'en').length} English, ${corpus.filter((d) => d.lang === 'bn').length} Bangla) across ${businesses.length} businesses; ${queries.length} queries (${queries.filter((q) => q.lang === 'en').length} English, ${queries.filter((q) => q.lang === 'bn').length} Bangla, ${queries.filter((q) => q.lang === 'bn-Latn').length} Banglish), ${queries.filter(isCross).length} of them cross-language.`, '');
if (offline) lines.push('> **Offline run:** only lexical configurations were evaluated. **No embedding decision is made from this run.**', '');
if (embedStats) lines.push(embedStats, '');
for (const scope of SCOPES) {
  const rows = scope === 'pooled' ? pooledRows : rowsFor(scope);
  lines.push(`## Scope: ${scope}${scope === 'pooled' ? ' (decision scope)' : ''}`, '');
  lines.push('| Configuration | Hit@5 en | Hit@5 bn | Hit@5 Banglish | Hit@5 owner Banglish | Hit@5 cross-lang | Worst slice | MRR@10 | Bytes/vector | Neurons/M tok |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const x of rows) lines.push(`| ${x.r.name} | ${pct(x.recall.en!)} | ${pct(x.recall.bn!)} | ${pct(x.recall['bn-Latn']!)} | ${pct(x.recall['owner Banglish']!)} | ${pct(x.recall['cross-language']!)} | **${pct(x.worst)}** | ${x.mrr.toFixed(2)} | ${x.r.bytesPerVector || '—'} | ${x.r.neuronsPerMTokens || '—'} |`);
  lines.push('');
}
if (!offline && pick) {
  lines.push('## Decision', '');
  lines.push(finalists.length
    ? `**Selected: ${pick.r.name}**: cheapest configuration (storage, then neurons) that passes Hit@5 ≥ 80% on every language slice in the pooled scope and is within 0.02 MRR@10 of the best passing configuration.`
    : `**No configuration reached 80% on every language slice.** Best available: **${pick.r.name}** (worst slice ${pct(pick.worst)}%). Flag the weakest language as "beta quality".`);
  lines.push('', `Schema consequence: \`embedding halfvec(${pick.r.dims})\`, embedding model \`${pick.r.model}\`.`);
}
if (pick) {
  lines.push('', '## Misses (selected configuration, pooled scope)', '');
  for (const q of queries) {
    const rank = pick.r.rankings.pooled.get(q.id)!;
    if (hitAt(rank, q.relevant, 5) < 1) lines.push(`- \`${q.id}\` "${q.text}" → expected ${q.relevant.join(', ')}, got ${rank.slice(0, 3).join(', ') || 'nothing'}`);
  }
}
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, lines.join('\n') + '\n');
console.log(lines.join('\n'));
console.log(`\nReport written to ${outPath}`);
