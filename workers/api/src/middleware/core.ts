import type { MiddlewareHandler } from 'hono';
import { AppError } from '@robonexa/shared';
import type { AppEnv } from '../app';

export const requestId: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('requestId', c.req.header('cf-ray') ?? crypto.randomUUID());
  await next();
  c.header('x-request-id', c.get('requestId'));
};

export const securityHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  c.header('x-content-type-options', 'nosniff');
  c.header('referrer-policy', 'no-referrer');
  c.header('cache-control', c.res.headers.get('cache-control') ?? 'no-store');
};

/** CORS for dashboard/admin/public routes: only the configured dashboard origins. */
export const dashboardCors: MiddlewareHandler<AppEnv> = async (c, next) => {
  // The public widget API runs on customers' websites and does its own per-bot origin check.
  if (c.req.path.startsWith('/v1/widget/')) return next();
  const origin = c.req.header('origin');
  const allowed = c.env.DASHBOARD_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  const ok = origin !== undefined && allowed.includes(origin);
  if (c.req.method === 'OPTIONS') {
    if (!ok) return c.body(null, 403);
    return c.body(null, 204, {
      'access-control-allow-origin': origin!,
      'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'access-control-allow-headers': 'authorization,content-type',
      'access-control-max-age': '600',
      vary: 'origin',
    });
  }
  // Browsers from other origins are refused outright; server-to-server calls (no Origin) are allowed.
  if (origin !== undefined && !ok) throw new AppError('forbidden', 'Origin not allowed');
  await next();
  if (ok) {
    c.header('access-control-allow-origin', origin!);
    c.header('vary', 'origin');
  }
};

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) throw new AppError('unauthenticated', 'Missing bearer token');
  const user = await c.var.deps.tokens.verify(match[1]!);
  c.set('user', user);
  c.set('jwt', match[1]!);
  await next();
};

export const requirePlatformAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user');
  // Checked server-side against platform_admins on every request; never a client-supplied claim.
  if (!user || !(await c.var.deps.platform.isPlatformAdmin(user.id))) throw new AppError('forbidden', 'Platform admin only');
  await next();
};

/** IP is only used transiently for rate-limit keys, hashed, never stored (security.md). */
export function clientKey(c: { req: { header: (n: string) => string | undefined } }): string {
  return c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
}
