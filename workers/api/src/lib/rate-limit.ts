import type { RateLimiter } from './ports';

/** Fixed-window limiter backed by one SQLite Durable Object per key (exact, unlike the Rate Limiting binding). */
export class DurableObjectRateLimiter implements RateLimiter {
  constructor(private ns: DurableObjectNamespace) {}
  async hit(key: string, limit: number, windowSeconds: number) {
    const stub = this.ns.get(this.ns.idFromName(key));
    const res = await stub.fetch('https://rate-limiter/hit', {
      method: 'POST',
      body: JSON.stringify({ limit, windowSeconds }),
    });
    return ((await res.json()) as { allowed: boolean }).allowed;
  }
}

/** For tests and local dev without bindings. Not shared across isolates. */
export class MemoryRateLimiter implements RateLimiter {
  private buckets = new Map<string, { windowStart: number; count: number }>();
  constructor(private now: () => number = Date.now) {}
  async hit(key: string, limit: number, windowSeconds: number) {
    const t = this.now();
    const b = this.buckets.get(key);
    if (!b || t - b.windowStart >= windowSeconds * 1000) {
      this.buckets.set(key, { windowStart: t, count: 1 });
      return true;
    }
    if (b.count >= limit) return false;
    b.count++;
    return true;
  }
}
