/** Local stand-ins for Postgres FTS ('simple' config) and pg_trgm, so lexical configs run offline. */
const TOKEN = /[ঀ-৿]+|[a-z0-9]+/gu;

export function tokenize(text: string): string[] {
  return text.normalize('NFC').toLowerCase().match(TOKEN) ?? [];
}

export class BM25 {
  private docs: string[][] = [];
  private df = new Map<string, number>();
  private avgLen = 0;
  constructor(private ids: string[], texts: string[], private k1 = 1.2, private b = 0.75) {
    this.docs = texts.map(tokenize);
    for (const d of this.docs) for (const t of new Set(d)) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    this.avgLen = this.docs.reduce((s, d) => s + d.length, 0) / Math.max(1, this.docs.length);
  }
  search(query: string): string[] {
    const q = tokenize(query);
    const N = this.docs.length;
    const scored = this.docs.map((d, i) => {
      let s = 0;
      for (const t of q) {
        const f = d.filter((x) => x === t).length;
        if (!f) continue;
        const df = this.df.get(t) ?? 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        s += idf * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.length) / this.avgLen)));
      }
      return { id: this.ids[i]!, s };
    });
    return scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.id);
  }
}

function trigrams(word: string): Set<string> {
  const w = `  ${word} `;
  const chars = Array.from(w);
  const out = new Set<string>();
  for (let i = 0; i < chars.length - 2; i++) out.add(chars.slice(i, i + 3).join(''));
  return out;
}
function sim(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter || 1);
}

/** pg_trgm word_similarity-style scorer: each query word's best match among document words. */
export class Trigram {
  private docWords: Map<string, Set<string>>[];
  constructor(private ids: string[], texts: string[], private threshold = 0.3) {
    this.docWords = texts.map((t) => new Map(tokenize(t).map((w) => [w, trigrams(w)])));
  }
  search(query: string): string[] {
    const qw = tokenize(query).filter((w) => Array.from(w).length >= 3).map(trigrams);
    const scored = this.docWords.map((words, i) => {
      let s = 0;
      for (const q of qw) {
        let best = 0;
        for (const tg of words.values()) best = Math.max(best, sim(q, tg));
        if (best >= this.threshold) s += best;
      }
      return { id: this.ids[i]!, s };
    });
    return scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.id);
  }
}

/** Reciprocal Rank Fusion (k = 60), the same fusion the production retriever will use. */
export function rrf(rankings: string[][], k = 60): string[] {
  const score = new Map<string, number>();
  for (const r of rankings) r.forEach((id, i) => score.set(id, (score.get(id) ?? 0) + 1 / (k + i + 1)));
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** Weighted RRF: lists with lower weight act as a boost rather than an equal vote. */
export function rrfWeighted(rankings: string[][], weights: number[], k = 60): string[] {
  const score = new Map<string, number>();
  rankings.forEach((r, li) => {
    const w = weights[li] ?? 1;
    r.forEach((id, i) => score.set(id, (score.get(id) ?? 0) + w / (k + i + 1)));
  });
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}
