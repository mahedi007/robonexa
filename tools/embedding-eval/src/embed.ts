import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export interface ModelSpec {
  id: string;
  label: string;
  nativeDims: number;
  dims: number[]; // Matryoshka truncations to test (must be <= nativeDims)
  neuronsPerMTokens: number; // from the Workers AI pricing page (checked 28 Nov 2026)
  /** Request body field for the text batch: 'input' (embeddinggemma-2, OpenAI-style) or 'text' (bge models). */
  inputField: 'input' | 'text';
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
    inputField: 'input',
    // Prompt format from Google's EmbeddingGemma model card; compared against no-prefix in the report.
    queryPrefix: 'task: search result | query: ',
    docPrefix: (title) => `title: ${title || 'none'} | text: `,
  },
  { id: '@cf/baai/bge-m3', label: 'bge-m3', nativeDims: 1024, dims: [1024], neuronsPerMTokens: 1075, inputField: 'text' },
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
    const inputField = DEFAULT_MODELS.find((m) => m.id === model)?.inputField ?? 'text';
    const missing = texts.filter((t) => !this.cache[this.key(model, t)]);
    this.stats.cached += texts.length - missing.length;
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${this.accountId}/ai/run/${model}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ [inputField]: batch }),
      });
      const body = (await res.json()) as { success?: boolean; result?: unknown; errors?: unknown };
      const vectors = res.ok ? parseEmbeddings(body.result) : null;
      if (!vectors) {
        throw new Error(`Workers AI ${model} failed (${res.status}): ${JSON.stringify(body.errors ?? body).slice(0, 400)}`);
      }
      if (vectors.length !== batch.length) throw new Error(`Unexpected embedding count from ${model}`);
      this.stats.calls++;
      this.stats.tokensApprox += batch.reduce((s, t) => s + approxTokens(t), 0);
      batch.forEach((t, j) => (this.cache[this.key(model, t)] = vectors[j]!));
      writeFileSync(this.cachePath, JSON.stringify(this.cache));
    }
    return texts.map((t) => this.cache[this.key(model, t)]!);
  }
}

/**
 * Workers AI embedding responses come in two shapes:
 *  - bge models:        { shape: [n, d], data: number[][] }
 *  - embeddinggemma-2:  { object: 'list', data: [{ index, embedding: number[] }] }  (OpenAI-style)
 */
export function parseEmbeddings(result: unknown): number[][] | null {
  const data = (result as { data?: unknown } | undefined)?.data;
  if (!Array.isArray(data) || data.length === 0) return null;
  if (Array.isArray(data[0])) return data as number[][];
  const items = data as { index?: number; embedding?: unknown }[];
  if (items.every((d) => Array.isArray(d.embedding))) {
    return [...items].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((d) => d.embedding as number[]);
  }
  return null; // e.g. base64 encoding_format, not used here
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