import { checkPublicUrl } from './url';
import { CRAWLER_TOKEN } from './robots';

export const USER_AGENT = `Mozilla/5.0 (compatible; ${CRAWLER_TOKEN}/1.0)`;

export interface FetchResult {
  url: string;
  status: number;
  contentType: string;
  body: Uint8Array<ArrayBuffer>;
  truncated: boolean;
}

export interface SafeFetchOptions {
  maxBytes: number;
  timeoutMs?: number;
  accept?: string;
  blockedHosts?: string[];
  /** Every redirect hop must stay on an allowed host. */
  hostAllowed?: (host: string) => boolean;
  maxRedirects?: number;
}

export class FetchRefused extends Error {}

/** fetch() with the SSRF guard re-applied on every redirect, a timeout and a size cap. */
export async function safeFetch(fetcher: typeof fetch, input: string, o: SafeFetchOptions): Promise<FetchResult> {
  let current = input;
  for (let hop = 0; hop <= (o.maxRedirects ?? 4); hop++) {
    const check = checkPublicUrl(current, o.blockedHosts);
    if (!check.ok) throw new FetchRefused(check.reason);
    if (o.hostAllowed && !o.hostAllowed(check.url.hostname)) throw new FetchRefused('The page redirects to a website that is not on the allowed list.');
    const res = await fetcher(check.url.toString(), {
      redirect: 'manual',
      headers: { 'user-agent': USER_AGENT, accept: o.accept ?? 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5' },
      signal: AbortSignal.timeout(o.timeoutMs ?? 10_000),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location')!, check.url).toString();
      await res.body?.cancel();
      continue;
    }
    const { body, truncated } = await readCapped(res, o.maxBytes);
    return { url: check.url.toString(), status: res.status, contentType: (res.headers.get('content-type') ?? '').toLowerCase(), body, truncated };
  }
  throw new FetchRefused('Too many redirects.');
}

async function readCapped(res: Response, max: number): Promise<{ body: Uint8Array<ArrayBuffer>; truncated: boolean }> {
  if (!res.body) return { body: new Uint8Array(), truncated: false };
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > max) {
      parts.push(value.subarray(0, max - size));
      size = max;
      truncated = true;
      await reader.cancel();
      break;
    }
    parts.push(value);
    size += value.byteLength;
  }
  const out = new Uint8Array(size);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.byteLength; }
  return { body: out, truncated };
}

export function decodeText(bytes: Uint8Array, contentType: string): string {
  const charset = /charset=([\w-]+)/i.exec(contentType)?.[1] ?? 'utf-8';
  try { return new TextDecoder(charset).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
