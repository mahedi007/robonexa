/**
 * Embedding & retrieval evaluation for English / Bangla / Banglish (docs/phase2-decisions.md D3).
 *
 *   pnpm eval:embeddings                 # full run (needs CF_ACCOUNT_ID + CF_API_TOKEN)
 *   pnpm --filter @robonexa/embedding-eval eval:offline   # lexical configs only, no network
 *   flags: --offline  --models=@cf/baai/bge-m3,...  --out=docs/eval/embeddings-YYYY-MM.md
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toBanglaVariant } from '@robonexa/ai-engine/language';
import { BM25, Trigram, rrf } from './lexical';
import { mean, mrrAt, recallAt } from './metrics';
import { CloudflareEmbedder, DEFAULT_MODELS, approxTokens, rankByCosine, truncate, type ModelSpec } from './embed';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
type Doc = { id: string; lang: string; business: string; title: string; text: string };
type Query = { id: string; lang: 'en' | 'bn' | 'bn-Latn'; text: string; relevant: string[] };
const corpus: Doc[] = JSON.parse(readFileSync(resolve(here, '../data/corpus.json'), 'utf8'));
const queries: Query[] = JSON.parse(readFileSync(resolve(here, '../data/queries.json'), 'utf8'));
const docById = new Map(corpus.map((d) => [d.id, d]));

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k!, v ?? 'true']; }),
);
const offline = args.offline === 'true' || !process.env.CF_ACCOUNT_ID || !process.env.CF_API_TOKEN;
const today = new Date().toISOString().slice(0, 10);
const outPath = resolve(root, args.out ?? `docs/eval/embeddings-${today}.md`);

// Retrieval is per business (a tenant only searches its own bot's knowledge), exactly like production.
const businesses = [...new Set(corpus.map((d) => d.business))];
const docsOf = (b: string) => corpus.filter((d) => d.business === b);
const businessOfQuery = (q: Query) => docById.get(q.relevant[0]!)!.business;
const docText = (d: Doc) => `${d.title}\n${d.text}`;

const lex = new Map(businesses.map((b) => {
  const ds = docsOf(b);
  return [b, { bm25: new BM25(ds.map((d) => d.id), ds.map(docText)), tri: new Trigram(ds.map((d) => d.id), ds.map(docText)) }];
}));

interface ConfigResult {
  name: string; family: 'lexical' | 'dense' | 'hybrid'; model?: string; dims?: number;
  bytesPerVector: number; neuronsPerMTokens: number;
  rankings: Map<string, string[]>;
}
const results: ConfigResult[] = [];

function variantsOf(q: Query, translit: boolean): string[] {
  if (!translit || q.lang !== 'bn-Latn') return [q.text];
  const v = toBanglaVariant(q.text);
  return v ? [q.text, v] : [q.text];
}
function lexicalRanking(q: Query, useTrigram: boolean, translit: boolean): string[] {
  const l = lex.get(businessOfQuery(q))!;
  const lists: string[][] = [];
  for (const text of variantsOf(q, translit)) {
    lists.push(l.bm25.search(text));
    if (useTrigram) lists.push(l.tri.search(text));
  }
  return rrf(lists);
}
const addLexical = (name: string, tri: boolean, tr: boolean) =>
  results.push({ name, family: 'lexical', bytesPerVector: 0, neuronsPerMTokens: 0,
    rankings: new Map(queries.map((q) => [q.id, lexicalRanking(q, tri, tr)])) });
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
      const dense = (q: Query, tr: boolean) => {
        const pool = dv.filter((d) => d.business === businessOfQuery(q));
        return rrf(variantsOf(q, tr).map((t) => rankByCosine(truncate(qVecs.get(t)!, dims), pool)));
      };
      const base = { model: m.label, dims, bytesPerVector: dims * 2 + 8, neuronsPerMTokens: m.neuronsPerMTokens };
      results.push({ ...base, name: `${m.label} @${dims} dense`, family: 'dense',
        rankings: new Map(queries.map((q) => [q.id, dense(q, false)])) });
      results.push({ ...base, name: `${m.label} @${dims} hybrid (dense+FTS+trigram)`, family: 'hybrid',
        rankings: new Map(queries.map((q) => [q.id, rrf([dense(q, false), lexicalRanking(q, true, false)])])) });
      results.push({ ...base, name: `${m.label} @${dims} hybrid + Banglish variant`, family: 'hybrid',
        rankings: new Map(queries.map((q) => [q.id, rrf([dense(q, true), lexicalRanking(q, true, true)])])) });
    }
  }
  const s = embedder.stats;
  const neurons = specs.reduce((sum, m) => sum + (s.tokensApprox / specs.length) * m.neuronsPerMTokens / 1e6, 0);
  embedStats = `Embedding API calls: ${s.calls}, cached inputs reused: ${s.cached}, approx. tokens embedded: ${s.tokensApprox} (≈${neurons.toFixed(1)} neurons).`;
}

// ---- metrics ----
const isCross = (q: Query) => q.relevant.some((r) => docById.get(r)!.lang !== q.lang);
const slices: Record<string, (q: Query) => boolean> = {
  en: (q) => q.lang === 'en', bn: (q) => q.lang === 'bn', 'bn-Latn': (q) => q.lang === 'bn-Latn', 'cross-language': isCross,
};
type Row = { r: ConfigResult; recall: Record<string, number>; worst: number; mrr: number };
const rows: Row[] = results.map((r) => {
  const recall: Record<string, number> = {};
  for (const [s, f] of Object.entries(slices)) recall[s] = mean(queries.filter(f).map((q) => recallAt(r.rankings.get(q.id)!, q.relevant, 5)));
  const worst = Math.min(recall.en!, recall.bn!, recall['bn-Latn']!);
  return { r, recall, worst, mrr: mean(queries.map((q) => mrrAt(r.rankings.get(q.id)!, q.relevant, 10))) };
});

// ---- decision rule (phase2-decisions.md D3) ----
const vectorRows = rows.filter((x) => x.r.family !== 'lexical');
const bestWorst = Math.max(0, ...vectorRows.map((x) => x.worst));
const passing = vectorRows
  .filter((x) => x.worst >= 0.8 && x.worst >= bestWorst - 0.05)
  .sort((a, b) => a.r.bytesPerVector - b.r.bytesPerVector || a.r.neuronsPerMTokens - b.r.neuronsPerMTokens || b.mrr - a.mrr);
const pick = passing[0] ?? [...vectorRows].sort((a, b) => b.worst - a.worst || b.mrr - a.mrr)[0];

const pct = (n: number) => (n * 100).toFixed(0);
const lines: string[] = [];
lines.push(`# Embedding & retrieval evaluation — ${today}`, '');
lines.push(`Dataset: ${corpus.length} chunks (${corpus.filter((d) => d.lang === 'en').length} English, ${corpus.filter((d) => d.lang === 'bn').length} Bangla) across ${businesses.length} fictional Bangladeshi businesses; ${queries.length} queries (${queries.filter((q) => q.lang === 'en').length} English, ${queries.filter((q) => q.lang === 'bn').length} Bangla, ${queries.filter((q) => q.lang === 'bn-Latn').length} Banglish), ${queries.filter(isCross).length} of them cross-language. Search is scoped per business, as in production.`, '');
lines.push('**Draft dataset.** Written by the build assistant for the harness; it must be extended with the owner\'s real business pages and real Banglish questions before the decision is final.', '');
if (offline) lines.push('> **Offline run:** only lexical configurations were evaluated. Dense/hybrid rows need `CF_ACCOUNT_ID` + `CF_API_TOKEN` (see tools/embedding-eval/README.md). **No embedding decision is made from this run.**', '');
if (embedStats) lines.push(embedStats, '');
lines.push('| Configuration | R@5 en | R@5 bn | R@5 Banglish | R@5 cross-lang | Worst slice | MRR@10 | Bytes/vector | Neurons/M tok |');
lines.push('|---|---|---|---|---|---|---|---|---|');
for (const x of rows) lines.push(`| ${x.r.name} | ${pct(x.recall.en!)} | ${pct(x.recall.bn!)} | ${pct(x.recall['bn-Latn']!)} | ${pct(x.recall['cross-language']!)} | **${pct(x.worst)}** | ${x.mrr.toFixed(2)} | ${x.r.bytesPerVector || '—'} | ${x.r.neuronsPerMTokens || '—'} |`);
lines.push('');
if (!offline && pick) {
  lines.push('## Decision', '');
  lines.push(passing.length
    ? `**Selected: ${pick.r.name}**: the cheapest configuration (storage first, then neurons) whose worst language slice reaches Recall@5 ≥ 80% and is within 5 points of the best (${pct(bestWorst)}%).`
    : `**No configuration reached 80% on every language slice.** Best available: **${pick.r.name}** (worst slice ${pct(pick.worst)}%). Ship it and flag the weakest language as "beta quality" in the dashboard.`);
  lines.push('', `Schema consequence: \`embedding halfvec(${pick.r.dims})\`, embedding model \`${pick.r.model}\`.`);
}
lines.push('', '## Misses (top configuration)', '');
const top = pick ?? rows[rows.length - 1]!;
for (const q of queries) {
  const rank = top.r.rankings.get(q.id)!;
  if (recallAt(rank, q.relevant, 5) < 1) lines.push(`- \`${q.id}\` "${q.text}" → expected ${q.relevant.join(', ')}, got ${rank.slice(0, 3).join(', ') || 'nothing'}`);
}
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, lines.join('\n') + '\n');
console.log(lines.slice(0, 12 + rows.length).join('\n'));
console.log(`\nReport written to ${outPath}`);
