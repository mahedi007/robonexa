import { createApp } from './app';
import type { Env } from './env';
import { runIngestTick } from './lib/ingest/processor';
import { productionDeps } from './lib/supabase-adapters';
export { RateLimiter } from './durable-objects/rate-limiter';

const app = createApp(productionDeps);

export default {
  fetch: app.fetch,
  /** Every minute: process the knowledge-base queue (and keep the free Supabase project from pausing). */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const d = productionDeps(env);
    ctx.waitUntil(
      runIngestTick({ repo: d.ingest, ai: d.ai, fetcher: d.fetcher, blockedHosts: d.blockedHosts })
        .then((r) => { if (r.documents || r.embedded || r.errors.length) console.log(JSON.stringify({ level: 'info', where: 'ingest.cron', ...r })); })
        .catch((e) => console.error(JSON.stringify({ level: 'error', where: 'ingest.cron', message: (e as Error).message }))),
    );
  },
} satisfies ExportedHandler<Env>;
