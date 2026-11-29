import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app';
import { requireUser } from '../middleware/core';

export const meRoutes = new Hono<AppEnv>();
meRoutes.use('/me', requireUser);
meRoutes.use('/invitations/*', requireUser);

meRoutes.get('/me', async (c) => {
  const user = c.get('user');
  const [data, isPlatformAdmin] = await Promise.all([
    c.var.deps.user(c.get('jwt')).me(),
    c.var.deps.platform.isPlatformAdmin(user.id),
  ]);
  return c.json({ user: { id: user.id, email: user.email }, ...data, isPlatformAdmin });
});

const AcceptInput = z.object({ token: z.string().min(20).max(200), kind: z.enum(['platform', 'org']) });

/** Called by the accept-invite page after the invitee has signed in via the Supabase link and set a password. */
meRoutes.post('/invitations/accept', async (c) => {
  const { token, kind } = AcceptInput.parse(await c.req.json());
  const repo = c.var.deps.user(c.get('jwt'));
  const orgId = kind === 'platform' ? await repo.acceptPlatformInvitation(token) : await repo.acceptOrgInvitation(token);
  return c.json({ orgId });
});
