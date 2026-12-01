import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { AppError } from '@robonexa/shared';
import type { Env } from '../env';
import { mapDbError } from './http';
import type { AuthAdmin, Deps, LinkType, PlatformRepo, TokenVerifier, UserRepo } from './ports';
import { DurableObjectRateLimiter, MemoryRateLimiter } from './rate-limit';

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw mapDbError(res.error.message);
  return res.data;
}

export class SupabasePlatformRepo implements PlatformRepo {
  constructor(private db: SupabaseClient) {}
  async getSettings(keys: string[]) {
    const rows = must(await this.db.from('platform_settings').select('key, value').in('key', keys)) as { key: string; value: unknown }[];
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }
  async updateSetting(key: string, value: unknown, adminId: string) {
    must(await this.db.from('platform_settings').upsert({ key, value, updated_by: adminId }));
    await this.audit({ actorId: adminId, actorType: 'admin', action: 'platform_settings.updated', targetType: 'platform_setting', targetId: key });
  }
  async isPlatformAdmin(userId: string) {
    const rows = must(await this.db.from('platform_admins').select('user_id').eq('user_id', userId).limit(1));
    return (rows as unknown[]).length === 1;
  }
  async insertAccessRequest(i: { name: string; email: string; company: string; website: string; useCase: string }) {
    const existing = must(await this.db.from('access_requests').select('id').eq('email', i.email).eq('status', 'new').limit(1)) as { id: string }[];
    if (existing[0]) return { id: existing[0].id, duplicate: true };
    const row = must(await this.db.from('access_requests')
      .insert({ name: i.name, email: i.email, company: i.company, website: i.website, use_case: i.useCase })
      .select('id').single()) as { id: string };
    return { id: row.id, duplicate: false };
  }
  async listAccessRequests(status?: string) {
    let q = this.db.from('access_requests').select('*').order('created_at', { ascending: false }).limit(200);
    if (status) q = q.eq('status', status);
    return must(await q) as unknown[];
  }
  async declineAccessRequest(id: string, adminId: string) {
    const rows = must(await this.db.from('access_requests')
      .update({ status: 'declined', reviewed_by: adminId, reviewed_at: new Date().toISOString() })
      .eq('id', id).eq('status', 'new').select('id')) as unknown[];
    return rows.length === 1;
  }
  async createPlatformInvitation(i: Parameters<PlatformRepo['createPlatformInvitation']>[0]) {
    return must(await this.db.rpc('admin_create_platform_invitation', {
      p_admin: i.adminId, p_email: i.email, p_org_name: i.orgName ?? null, p_plan_code: i.planCode,
      p_expires_days: i.expiresInDays, p_note: i.note ?? null, p_access_request_id: i.accessRequestId ?? null,
    })) as { id: string; token: string; email: string };
  }
  async listPlatformInvitations() {
    return must(await this.db.from('platform_invitations')
      .select('id, email, org_name, org_id, status, expires_at, created_at, accepted_at, plans(code)')
      .order('created_at', { ascending: false }).limit(200)) as unknown[];
  }
  async revokePlatformInvitation(id: string, adminId: string) {
    const rows = must(await this.db.from('platform_invitations').update({ status: 'revoked' })
      .eq('id', id).eq('status', 'pending').select('id')) as unknown[];
    if (rows.length) await this.audit({ actorId: adminId, actorType: 'admin', action: 'platform_invitation.revoked', targetType: 'platform_invitation', targetId: id });
    return rows.length === 1;
  }
  async listOrgInvitations(status?: string) {
    let q = this.db.from('organization_invitations').select('id, org_id, email, role, status, created_at, expires_at, organizations(name)')
      .order('created_at', { ascending: false }).limit(200);
    if (status) q = q.eq('status', status);
    return must(await q) as unknown[];
  }
  async issueOrgInvitationToken(adminId: string, invitationId: string) {
    return must(await this.db.rpc('issue_org_invitation_token', { p_admin: adminId, p_invitation: invitationId })) as {
      id: string; token: string; email: string; org_id: string;
    };
  }
  async requestPasswordReset(email: string) {
    must(await this.db.rpc('request_password_reset', { p_email: email }));
  }
  async listPasswordResets(status = 'open') {
    return must(await this.db.from('password_reset_requests').select('id, email, status, created_at')
      .eq('status', status).order('created_at', { ascending: false }).limit(200)) as { id: string; email: string; status: string }[];
  }
  async markPasswordResetHandled(id: string, adminId: string) {
    const rows = must(await this.db.from('password_reset_requests')
      .update({ status: 'link_generated', handled_by: adminId, handled_at: new Date().toISOString() })
      .eq('id', id).eq('status', 'open').select('email')) as { email: string }[];
    return rows[0] ?? null;
  }
  async audit(e: Parameters<PlatformRepo['audit']>[0]) {
    must(await this.db.from('audit_logs').insert({
      org_id: e.orgId ?? null, actor_user_id: e.actorId ?? null, actor_type: e.actorType, action: e.action,
      target_type: e.targetType ?? null, target_id: e.targetId ?? null, metadata: e.metadata ?? {},
    }));
  }
}

export class SupabaseUserRepo implements UserRepo {
  constructor(private db: SupabaseClient) {}
  async me() {
    const profile = must(await this.db.from('profiles').select('id, full_name, avatar_path, default_org_id').maybeSingle());
    const memberships = must(await this.db.from('organization_members').select('role, organizations(id, name, slug, status)')) as unknown[];
    return { profile, memberships };
  }
  async acceptPlatformInvitation(token: string) {
    return must(await this.db.rpc('accept_platform_invitation', { p_token: token })) as string;
  }
  async acceptOrgInvitation(token: string) {
    return must(await this.db.rpc('accept_org_invitation', { p_token: token })) as string;
  }
}

export class SupabaseAuthAdmin implements AuthAdmin {
  constructor(private db: SupabaseClient) {}
  async generateLink(type: LinkType, email: string, redirectTo: string): Promise<string> {
    const { data, error } = await this.db.auth.admin.generateLink({ type, email, options: { redirectTo } } as never);
    // An 'invite' link can't be made for an existing account; a magic link signs them in instead.
    if (error && type === 'invite' && /already|registered|exists/i.test(error.message)) {
      return this.generateLink('magiclink', email, redirectTo);
    }
    if (error || !data?.properties?.action_link) throw new AppError('internal', 'Could not generate link');
    return data.properties.action_link;
  }
}

export class SupabaseJwtVerifier implements TokenVerifier {
  private jwks: JWTVerifyGetKey;
  constructor(private supabaseUrl: string, jwks?: JWTVerifyGetKey) {
    // Supabase asymmetric JWT signing keys publish a JWKS endpoint (cached by jose).
    this.jwks = jwks ?? createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`));
  }
  async verify(jwt: string) {
    try {
      const { payload } = await jwtVerify(jwt, this.jwks, { issuer: `${this.supabaseUrl}/auth/v1`, audience: 'authenticated' });
      if (!payload.sub) throw new Error('no sub');
      return { id: payload.sub, email: typeof payload.email === 'string' ? payload.email.toLowerCase() : null };
    } catch {
      throw new AppError('unauthenticated', 'Invalid or expired session');
    }
  }
}

const verifierCache = new Map<string, SupabaseJwtVerifier>();

export function productionDeps(env: Env): Deps {
  const service = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, noSession);
  let verifier = verifierCache.get(env.SUPABASE_URL);
  if (!verifier) { verifier = new SupabaseJwtVerifier(env.SUPABASE_URL); verifierCache.set(env.SUPABASE_URL, verifier); }
  return {
    platform: new SupabasePlatformRepo(service),
    user: (jwt) => new SupabaseUserRepo(createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
      ...noSession, global: { headers: { Authorization: `Bearer ${jwt}` } },
    })),
    authAdmin: new SupabaseAuthAdmin(service),
    tokens: verifier,
    limiter: env.RATE_LIMITER ? new DurableObjectRateLimiter(env.RATE_LIMITER) : new MemoryRateLimiter(),
  };
}
