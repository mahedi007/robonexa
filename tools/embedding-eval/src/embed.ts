import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export interface ModelSpec {
  id: string;
  label: string;
  nativeDims: number;
  dims: number[]; // Matryoshka truncations to test (must be <= nativeDims)
  neuronsPerMTokens: number; // from the Workers AI pricing page (checked 28 Nov 2026)
  queryPrefix?: string;
  docPrefix?: (title: string) => string;
}

export const DEFAULT_MODELS: ModelSpec[] = [
  {
    id: '@cf/google/embeddinggemma-2',
    label: 'embeddinggemma-2',
    nativeDims: 768,
    dims: [256, 512, 768],
    neuronsPerMTokens: 154,
    // Prompt format from Google's EmbeddingGemma model card; compared against no-prefix in the report.
    queryPrefix: 'task: search result | query: ',
    docPrefix: (title) => `title: ${title || 'none'} | text: `,
  },
  { id: '@cf/baai/bge-m3', label: 'bge-m3', nativeDims: 1024, dims: [1024], neuronsPerMTokens: 1075 },
];

export interface EmbedStats { calls: number; tokensApprox: number; cached: number }

/** Workers AI REST client with an on-disk cache so re-runs cost no neurons. */
export class CloudflareEmbedder {
  private cache: Record<string, number[]> = {};
  stats: EmbedStats = { calls: 0, tokensApprox: 0, cached: 0 };
  constructor(private accountId: string, private token: string, private cachePath: string) {
    if (existsSync(cachePath)) this.cache = JSON.parse(readFileSync(cachePath, 'utf8'));
  }
  private key(model: string, text: string) {
    return createHash('sha256').update(model + '\u0000' + text).digest('hex');
  }
  async embed(model: string, texts: string[]): Promise<number[][]> {
    const missing = texts.filter((t) => !this.cache[this.key(model, t)]);
    this.stats.cached += texts.length - missing.length;
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${this.accountId}/ai/run/${model}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: batch }),
      });
      const body = (await res.json()) as { success?: boolean; result?: { data?: number[][] }; errors?: unknown };
      if (!res.ok || !body.result?.data) {
        throw new Error(`Workers AI ${model} failed (${res.status}): ${JSON.stringify(body.errors ?? body).slice(0, 400)}`);
      }
      if (body.result.data.length !== batch.length) throw new Error(`Unexpected embedding count from ${model}`);
      this.stats.calls++;
      this.stats.tokensApprox += batch.reduce((s, t) => s + approxTokens(t), 0);
      batch.forEach((t, j) => (this.cache[this.key(model, t)] = body.result!.data![j]!));
      writeFileSync(this.cachePath, JSON.stringify(this.cache));
    }
    return texts.map((t) => this.cache[this.key(model, t)]!);
  }
}

/** Rough token estimate (Bangla script tokenizes denser than English). */
export function approxTokens(text: string): number {
  const bn = (text.match(/[ঀ-৿]/gu) ?? []).length;
  return Math.ceil(bn / 2 + (text.length - bn) / 4);
}

/** Matryoshka truncation + L2 re-normalisation. */
export function truncate(v: number[], dims: number): Float32Array {
  const out = new Float32Array(v.slice(0, dims));
  let n = 0;
  for (const x of out) n += x * x;
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < out.length; i++) out[i]! /= n;
  return out;
}

export function rankByCosine(q: Float32Array, docs: { id: string; v: Float32Array }[]): string[] {
  return docs
    .map((d) => {
      let s = 0;
      for (let i = 0; i < q.length; i++) s += q[i]! * d.v[i]!;
      return { id: d.id, s };
    })
    .sort((a, b) => b.s - a.s)
    .map((x) => x.id);
}
