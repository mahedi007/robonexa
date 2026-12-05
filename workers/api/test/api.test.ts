import { beforeAll, describe, expect, it } from 'vitest';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { AppError } from '@robonexa/shared';
import { createApp } from '../src/app';
import type { Env } from '../src/env';
import type { Deps, PlatformRepo, UserRepo } from '../src/lib/ports';
import { MemoryRateLimiter } from '../src/lib/rate-limit';
import { SupabaseJwtVerifier } from '../src/lib/supabase-adapters';

const SUPABASE_URL = 'https://proj.supabase.co';
const ORIGIN = 'https://dash.example.test';
const ADMIN = '00000000-0000-4000-8000-0000000000ad';
const USER = '00000000-0000-4000-8000-0000000000u1'.replace('u1', '11');

const env: Env = {
  ENVIRONMENT: 'test', SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: 'pk', SUPABASE_SECRET_KEY: 'sk',
  DASHBOARD_URL: ORIGIN, DASHBOARD_ORIGINS: ORIGIN, EMAIL_DELIVERY_MODE: 'manual_link',
};

let privateKey: CryptoKey;
let verifier: SupabaseJwtVerifier;
beforeAll(async () => {
  const kp = await generateKeyPair('ES256');
  privateKey = kp.privateKey as CryptoKey;
  const jwk = { ...(await exportJWK(kp.publicKey)), kid: 'k1', alg: 'ES256' };
  verifier = new SupabaseJwtVerifier(SUPABASE_URL, createLocalJWKSet({ keys: [jwk] }));
});

async function token(sub: string, opts: { iss?: string; aud?: string; exp?: string } = {}) {
  return new SignJWT({ email: `${sub.slice(-2)}@test.dev`, role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(sub)
    .setIssuer(opts.iss ?? `${SUPABASE_URL}/auth/v1`)
    .setAudience(opts.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '5m')
    .sign(privateKey);
}

function fakes() {
  const calls: Record<string, unknown[]> = { accessRequests: [], resets: [], invites: [], settings: [] };
  const platform: Partial<PlatformRepo> = {
    getSettings: async () => ({ branding: { name: 'Nexa Beta' }, registration: { mode: 'invite_only', default_plan: 'beta' }, languages: { supported: ['en', 'bn', 'bn-Latn'] } }),
    updateSetting: async (key, value, adminId) => { calls.settings!.push({ key, value, adminId }); },
    isPlatformAdmin: async (id) => id === ADMIN,
    insertAccessRequest: async (i) => { calls.accessRequests!.push(i); return { id: 'r1', duplicate: false }; },
    requestPasswordReset: async (e) => { calls.resets!.push(e); },
    createPlatformInvitation: async (i) => { calls.invites!.push(i); return { id: 'inv1', token: 'tok_' + 'x'.repeat(40), email: i.email }; },
    listPlatformInvitations: async () => [{ id: 'inv1' }],
    markPasswordResetHandled: async () => ({ email: 'v@test.dev' }),
    audit: async () => {},
  };
  const user: UserRepo = {
    me: async () => ({ profile: { id: USER }, memberships: [] }),
    acceptPlatformInvitation: async (t) => { if (t.startsWith('bad')) throw new AppError('invite_invalid', 'invite_invalid'); return 'org-1'; },
    acceptOrgInvitation: async () => 'org-2',
  };
  const deps: Deps = {
    platform: platform as PlatformRepo,
    user: () => user,
    authAdmin: { generateLink: async (type, email, redirectTo) => `${SUPABASE_URL}/auth/v1/verify?type=${type}&redirect_to=${encodeURIComponent(redirectTo)}&e=${email}` },
    tokens: verifier,
    limiter: new MemoryRateLimiter(),
    knowledge: {} as Deps['knowledge'],
    widget: {} as Deps['widget'],
    ingest: {} as Deps['ingest'],
    ai: {} as Deps['ai'],
    fetcher: async () => new Response('not used', { status: 500 }),
    blockedHosts: [],
  };
  return { deps, calls, platform };
}

function setup() {
  const f = fakes();
  const app = createApp(() => f.deps);
  const req = (path: string, init: RequestInit & { auth?: string } = {}) => {
    const headers = new Headers(init.headers);
    if (!headers.has('origin')) headers.set('origin', ORIGIN);
    if (init.auth) headers.set('authorization', `Bearer ${init.auth}`);
    if (init.body) headers.set('content-type', 'application/json');
    return app.request(path, { ...init, headers }, env);
  };
  return { ...f, req };
}

describe('health & errors', () => {
  it('health is public', async () => {
    const { req } = setup();
    const r = await req('/health');
    expect(r.status).toBe(200);
    expect(r.headers.get('x-request-id')).toBeTruthy();
  });
  it('unknown routes return a JSON 404', async () => {
    const { req } = setup();
    expect((await req('/v1/nope')).status).toBe(404);
  });
  it('internal errors never leak details', async () => {
    const { req, platform } = setup();
    platform.getSettings = async () => { throw new Error('connection to db.secret-host failed: password=hunter2'); };
    const r = await req('/v1/public/config');
    expect(r.status).toBe(500);
    const text = await r.text();
    expect(text).not.toContain('hunter2');
    expect(text).toContain('"internal"');
  });
});

describe('CORS', () => {
  it('allows the dashboard origin preflight', async () => {
    const { req } = setup();
    const r = await req('/v1/me', { method: 'OPTIONS' });
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });
  it('rejects other browser origins', async () => {
    const { req } = setup();
    expect((await req('/v1/me', { method: 'OPTIONS', headers: { origin: 'https://evil.test' } })).status).toBe(403);
    expect((await req('/v1/public/config', { headers: { origin: 'https://evil.test' } })).status).toBe(403);
  });
});

describe('public routes', () => {
  it('config exposes brand override and invite-only mode', async () => {
    const { req } = setup();
    const body = (await (await req('/v1/public/config')).json()) as { brand: { name: string }; registration: { mode: string }; languages: string[] };
    expect(body.brand.name).toBe('Nexa Beta');
    expect(body.registration.mode).toBe('invite_only');
    expect(body.languages).toEqual(['en', 'bn', 'bn-Latn']);
  });
  it('validates access requests and rate-limits them', async () => {
    const { req, calls } = setup();
    expect((await req('/v1/public/access-requests', { method: 'POST', body: JSON.stringify({ name: '', email: 'nope' }) })).status).toBe(422);
    for (let i = 0; i < 4; i++) {
      const r = await req('/v1/public/access-requests', { method: 'POST', body: JSON.stringify({ name: 'Rina', email: 'Rina@Shop.test', company: 'Shop' }) });
      expect(r.status).toBe(202);
    }
    expect((calls.accessRequests![0] as { email: string }).email).toBe('rina@shop.test');
    expect((await req('/v1/public/access-requests', { method: 'POST', body: JSON.stringify({ name: 'R', email: 'r@x.test' }) })).status).toBe(429);
  });
  it('password reset answers the same way for any email', async () => {
    const { req } = setup();
    const r = await req('/v1/public/password-reset', { method: 'POST', body: JSON.stringify({ email: 'unknown@test.dev' }) });
    expect(r.status).toBe(202);
  });
});

describe('authentication', () => {
  it('requires a bearer token', async () => {
    const { req } = setup();
    expect((await req('/v1/me')).status).toBe(401);
  });
  it('accepts a valid Supabase JWT', async () => {
    const { req } = setup();
    const r = await req('/v1/me', { auth: await token(USER) });
    expect(r.status).toBe(200);
    expect(((await r.json()) as { isPlatformAdmin: boolean }).isPlatformAdmin).toBe(false);
  });
  it.each([
    ['expired', { exp: '-1m' }],
    ['wrong issuer', { iss: 'https://other.supabase.co/auth/v1' }],
    ['wrong audience', { aud: 'anon' }],
  ])('rejects %s tokens', async (_label, opts) => {
    const { req } = setup();
    expect((await req('/v1/me', { auth: await token(USER, opts) })).status).toBe(401);
  });
  it('rejects a token signed by another key', async () => {
    const { req } = setup();
    const other = await generateKeyPair('ES256');
    const forged = await new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject(USER)
      .setIssuer(`${SUPABASE_URL}/auth/v1`).setAudience('authenticated').setExpirationTime('5m').sign(other.privateKey);
    expect((await req('/v1/me', { auth: forged })).status).toBe(401);
  });
});

describe('invitations', () => {
  it('accepts a platform invitation', async () => {
    const { req } = setup();
    const r = await req('/v1/invitations/accept', { method: 'POST', auth: await token(USER), body: JSON.stringify({ token: 'tok_' + 'a'.repeat(30), kind: 'platform' }) });
    expect(await r.json()).toEqual({ orgId: 'org-1' });
  });
  it('maps an invalid invitation to 410', async () => {
    const { req } = setup();
    const r = await req('/v1/invitations/accept', { method: 'POST', auth: await token(USER), body: JSON.stringify({ token: 'bad_' + 'a'.repeat(30), kind: 'platform' }) });
    expect(r.status).toBe(410);
  });
});

describe('admin', () => {
  it('is closed to non-admins', async () => {
    const { req } = setup();
    expect((await req('/v1/admin/invitations', { auth: await token(USER) })).status).toBe(403);
  });
  it('creates an invitation and returns a manual delivery package', async () => {
    const { req, calls } = setup();
    const r = await req('/v1/admin/invitations', {
      method: 'POST', auth: await token(ADMIN),
      body: JSON.stringify({ email: 'Owner@Shop.test', orgName: 'Shapla Fashion', expiresInDays: 7 }),
    });
    expect(r.status).toBe(201);
    const body = (await r.json()) as { delivery: { mode: string; link: string; gmailComposeUrl: string; subject: string; body: string } };
    expect(body.delivery.mode).toBe('manual_link');
    expect(body.delivery.subject).toBe('Your invitation to the Nexa Beta beta'); // runtime brand override applied
    expect(body.delivery.body.startsWith('Hi,')).toBe(true);
    expect(decodeURIComponent(body.delivery.link)).toContain(`${ORIGIN}/accept-invite?k=platform&t=tok_`);
    expect(body.delivery.gmailComposeUrl).toContain('to=owner%40shop.test');
    expect((calls.invites![0] as { planCode: string }).planCode).toBe('beta');
  });
  it('generates a recovery link for a reset request', async () => {
    const { req } = setup();
    const r = await req('/v1/admin/password-resets/00000000-0000-4000-8000-000000000001/link', { method: 'POST', auth: await token(ADMIN) });
    expect(r.status).toBe(200);
    const body = (await r.json()) as { delivery: { link: string } };
    expect(body.delivery.link).toContain('type=recovery');
  });
});

describe('admin settings', () => {
  it('rejects unknown keys and invalid values', async () => {
    const { req } = setup();
    const auth = await token(ADMIN);
    expect((await req('/v1/admin/settings/ai', { method: 'PATCH', auth, body: JSON.stringify({ kill_switch: true }) })).status).toBe(404);
    expect((await req('/v1/admin/settings/branding', { method: 'PATCH', auth, body: JSON.stringify({ name: 'X', shortName: 'X', accentColor: 'blue' }) })).status).toBe(422);
    expect((await req('/v1/admin/settings/registration', { method: 'PATCH', auth, body: JSON.stringify({ mode: 'open', team_invites_require_admin_approval: true, extra: 1 }) })).status).toBe(422);
  });
  it('merges registration changes and keeps other keys', async () => {
    const { req, calls } = setup();
    const r = await req('/v1/admin/settings/registration', { method: 'PATCH', auth: await token(ADMIN),
      body: JSON.stringify({ mode: 'waitlist', team_invites_require_admin_approval: false }) });
    expect(r.status).toBe(200);
    expect(calls.settings![0]).toEqual({ key: 'registration', adminId: ADMIN,
      value: { mode: 'waitlist', default_plan: 'beta', team_invites_require_admin_approval: false } });
  });
  it('is admin-only', async () => {
    const { req } = setup();
    expect((await req('/v1/admin/settings', { auth: await token(USER) })).status).toBe(403);
  });
});
