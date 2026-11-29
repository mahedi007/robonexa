import { createApp } from './app';
import { productionDeps } from './lib/supabase-adapters';
export { RateLimiter } from './durable-objects/rate-limiter';

const app = createApp(productionDeps);
export default app;
