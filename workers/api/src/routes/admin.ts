import { Hono } from 'hono';
import { z } from 'zod';
import { AppError, CreateInvitationInput, REGISTRATION_MODES } from '@robonexa/shared';
import type { AppEnv } from '../app';
import { requirePlatformAdmin, requireUser } from '../middleware/core';
import { manualDelivery } from '../lib/email';
import { loadBrand } from '../lib/brand';

export const adminRoutes = new Hono<AppEnv>();
adminRoutes.use('*', requireUser, requirePlatformAdmin);

const Id = z.string().uuid();
const acceptUrl = (base: string, token: string, kind: 'platform' | 'org') =>
  `${base.replace(/\/$/, '')}/accept-invite?k=${kind}&t=${encodeURIComponent(token)}`;

adminRoutes.get('/invitations', async (c) => c.json({ items: await c.var.deps.platform.listPlatformInvitations() }));

/** Create a platform invitation and return the link for the owner to send personally (manual_link). */
adminRoutes.post('/invitations', async (c) => {
  const input = CreateInvitationInput.parse(await c.req.json());
  const admin = c.get('user');
  const { deps } = c.var;
  const inv = await deps.platform.createPlatformInvitation({ adminId: admin.id, ...input });
  const link = await deps.authAdmin.generateLink('invite', inv.email, acceptUrl(c.env.DASHBOARD_URL, inv.token, 'platform'));
  return c.json({
    id: inv.id,
    email: inv.email,
    delivery: manualDelivery(await loadBrand(c), 'platform_invite', inv.email, {
      link, orgName: input.orgName ?? '', days: String(input.expiresInDays),
    }),
  }, 201);
});

adminRoutes.post('/invitations/:id/revoke', async (c) => {
  const ok = await c.var.deps.platform.revokePlatformInvitation(Id.parse(c.req.param('id')), c.get('user').id);
  if (!ok) throw new AppError('not_found', 'No pending invitation with that id');
  return c.json({ ok: true });
});

adminRoutes.get('/access-requests', async (c) =>
  c.json({ items: await c.var.deps.platform.listAccessRequests(c.req.query('status') ?? 'new') }));

adminRoutes.post('/access-requests/:id/decline', async (c) => {
  const ok = await c.var.deps.platform.declineAccessRequest(Id.parse(c.req.param('id')), c.get('user').id);
  if (!ok) throw new AppError('not_found', 'No open request with that id');
  return c.json({ ok: true });
});

adminRoutes.get('/org-invitations', async (c) =>
  c.json({ items: await c.var.deps.platform.listOrgInvitations(c.req.query('status') ?? 'pending_approval') }));

/** Approve a team invite (beta: admin approval required) and return its link. */
adminRoutes.post('/org-invitations/:id/approve', async (c) => {
  const { deps } = c.var;
  const inv = await deps.platform.issueOrgInvitationToken(c.get('user').id, Id.parse(c.req.param('id')));
  const link = await deps.authAdmin.generateLink('invite', inv.email, acceptUrl(c.env.DASHBOARD_URL, inv.token, 'org'));
  return c.json({ id: inv.id, delivery: manualDelivery(await loadBrand(c), 'team_invite', inv.email, { link }) });
});

adminRoutes.get('/password-resets', async (c) =>
  c.json({ items: await c.var.deps.platform.listPasswordResets(c.req.query('status') ?? 'open') }));

/** Generate a one-time recovery link for a reset request. */
adminRoutes.post('/password-resets/:id/link', async (c) => {
  const { deps } = c.var;
  const admin = c.get('user');
  const req = await deps.platform.markPasswordResetHandled(Id.parse(c.req.param('id')), admin.id);
  if (!req) throw new AppError('not_found', 'No open reset request with that id');
  const link = await deps.authAdmin.generateLink('recovery', req.email, `${c.env.DASHBOARD_URL.replace(/\/$/, '')}/reset-password`);
  await deps.platform.audit({ actorId: admin.id, actorType: 'admin', action: 'password_reset.link_generated', targetType: 'password_reset_request', targetId: c.req.param('id') });
  return c.json({ delivery: manualDelivery(await loadBrand(c), 'password_recovery', req.email, { link }) });
});

// ---------------- Platform settings (branding + registration) ----------------
const BrandingPatch = z.object({
  name: z.string().trim().min(1).max(60),
  shortName: z.string().trim().min(1).max(24),
  supportEmail: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  poweredByText: z.string().trim().max(60).optional(),
}).strict();
const RegistrationPatch = z.object({
  mode: z.enum(REGISTRATION_MODES),
  team_invites_require_admin_approval: z.boolean(),
}).strict();
const EDITABLE = { branding: BrandingPatch, registration: RegistrationPatch } as const;

adminRoutes.get('/settings', async (c) => {
  const s = await c.var.deps.platform.getSettings(['branding', 'registration']);
  return c.json({ branding: s.branding ?? {}, registration: s.registration ?? { mode: 'invite_only', team_invites_require_admin_approval: true } });
});

adminRoutes.patch('/settings/:key', async (c) => {
  const key = c.req.param('key');
  if (!(key in EDITABLE)) throw new AppError('not_found', 'Unknown setting');
  const patch = EDITABLE[key as keyof typeof EDITABLE].parse(await c.req.json());
  const current = ((await c.var.deps.platform.getSettings([key]))[key] ?? {}) as Record<string, unknown>;
  // Merge so keys the UI doesn't edit (e.g. registration.default_plan) are preserved.
  await c.var.deps.platform.updateSetting(key, { ...current, ...patch }, c.get('user').id);
  return c.json({ ok: true });
});
