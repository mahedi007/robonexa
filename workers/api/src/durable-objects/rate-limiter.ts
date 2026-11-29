import { DurableObject } from 'cloudflare:workers';

/** One instance per limiter key. Storage is the SQLite-backed DO storage (Workers Free compatible). */
export class RateLimiter extends DurableObject {
  async fetch(request: Request): Promise<Response> {
    const { limit, windowSeconds } = (await request.json()) as { limit: number; windowSeconds: number };
    const now = Date.now();
    const state = (await this.ctx.storage.get<{ windowStart: number; count: number }>('w')) ?? { windowStart: now, count: 0 };
    if (now - state.windowStart >= windowSeconds * 1000) {
      state.windowStart = now;
      state.count = 0;
    }
    const allowed = state.count < limit;
    if (allowed) state.count++;
    await this.ctx.storage.put('w', state);
    // Let idle limiter objects clean themselves up.
    await this.ctx.storage.setAlarm(state.windowStart + windowSeconds * 1000 + 60_000);
    return Response.json({ allowed });
  }
  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
