import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { AccessRequestInput, AppError, emailSchema, resolveBrand, type BrandConfig } from '@robonexa/shared';
import type { AppEnv } from '../app';
import { clientKey } from '../middleware/core';
import { sha256Hex } from '../lib/http';

export const publicRoutes = new Hono<AppEnv>();

/** Public, non-secret configuration for the dashboard shell (brand, registration mode, languages). */
publicRoutes.get('/config', async (c) => {
  const s = await c.var.deps.platform.getSettings(['branding', 'registration', 'languages']);
  const brand: BrandConfig = resolveBrand(c.env as unknown as Record<string, string | undefined>,
    (s.branding as Partial<BrandConfig> | undefined) ?? null, ['APP_']);
  // (loadBrand() is not reused here so config needs only one settings query)
  const reg = (s.registration ?? {}) as { mode?: string };
  const languages = (s.languages ?? {}) as { supported?: string[] };
  c.header('cache-control', 'public, max-age=60');
  return c.json({
    brand,
    registration: { mode: reg.mode ?? 'invite_only' },
    languages: languages.supported ?? ['en', 'bn', 'bn-Latn'],
  });
});

async function limit(c: Context<AppEnv>, bucket: string, n: number, windowS: number) {
  const key = `${bucket}:${await sha256Hex(clientKey(c))}`;
  if (!(await c.var.deps.limiter.hit(key, n, windowS))) throw new AppError('rate_limited', 'Too many requests, try again later');
}

/** Waitlist ("request access"). Stored only; no email is sent (D2/D4). */
publicRoutes.post('/access-requests', async (c) => {
  await limit(c, 'access-request', 5, 3600);
  const input = AccessRequestInput.parse(await c.req.json());
  await c.var.deps.platform.insertAccessRequest(input);
  // Same response for new and duplicate requests (no enumeration).
  return c.json({ ok: true }, 202);
});

/** Forgot password while delivery is manual: creates an admin task, always answers the same way. */
publicRoutes.post('/password-reset', async (c) => {
  await limit(c, 'password-reset', 5, 3600);
  const { email } = z.object({ email: emailSchema }).parse(await c.req.json());
  await c.var.deps.platform.requestPasswordReset(email);
  return c.json({ ok: true, message: 'If an account exists, the team will send you a reset link.' }, 202);
});
