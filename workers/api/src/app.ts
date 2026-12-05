import { Hono } from 'hono';
import type { AuthUser, Env } from './env';
import type { Deps } from './lib/ports';
import { errorResponse } from './lib/http';
import { dashboardCors, requestId, securityHeaders } from './middleware/core';
import { publicRoutes } from './routes/public';
import { meRoutes } from './routes/me';
import { adminRoutes } from './routes/admin';
import { knowledgeRoutes } from './routes/knowledge';
import { widgetRoutes } from './routes/widget';

export type AppEnv = {
  Bindings: Env;
  Variables: { requestId: string; deps: Deps; user: AuthUser; jwt: string };
};

export function createApp(makeDeps: (env: Env) => Deps) {
  const app = new Hono<AppEnv>();
  app.use('*', requestId, securityHeaders);
  app.use('*', async (c, next) => {
    c.set('deps', makeDeps(c.env));
    await next();
  });
  app.onError((err, c) => errorResponse(c, err));
  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found', requestId: c.get('requestId') } }, 404));

  app.get('/health', (c) => c.json({ ok: true, environment: c.env.ENVIRONMENT }));

  const v1 = new Hono<AppEnv>();
  v1.use('*', dashboardCors);
  v1.route('/public', publicRoutes);
  v1.route('/', meRoutes);
  v1.route('/admin', adminRoutes);
  v1.route('/bots', knowledgeRoutes);
  v1.route('/widget', widgetRoutes);
  app.route('/v1', v1);
  return app;
}
