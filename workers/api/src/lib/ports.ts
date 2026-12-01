/**
 * Ports keep route handlers testable without a live Supabase project.
 * Production adapters live in supabase-adapters.ts; tests use in-memory fakes.
 */
import type { AuthUser } from '../env';

export interface PlatformRepo {
  getSettings(keys: string[]): Promise<Record<string, unknown>>;
  updateSetting(key: string, value: unknown, adminId: string): Promise<void>;
  isPlatformAdmin(userId: string): Promise<boolean>;
  insertAccessRequest(input: { name: string; email: string; company: string; website: string; useCase: string }): Promise<{ id: string; duplicate: boolean }>;
  listAccessRequests(status?: string): Promise<unknown[]>;
  declineAccessRequest(id: string, adminId: string): Promise<boolean>;
  createPlatformInvitation(input: {
    adminId: string; email: string; orgName?: string; planCode: string; expiresInDays: number;
    note?: string; accessRequestId?: string;
  }): Promise<{ id: string; token: string; email: string }>;
  listPlatformInvitations(): Promise<unknown[]>;
  revokePlatformInvitation(id: string, adminId: string): Promise<boolean>;
  listOrgInvitations(status?: string): Promise<unknown[]>;
  issueOrgInvitationToken(adminId: string, invitationId: string): Promise<{ id: string; token: string; email: string; org_id: string }>;
  requestPasswordReset(email: string): Promise<void>;
  listPasswordResets(status?: string): Promise<{ id: string; email: string; status: string }[]>;
  markPasswordResetHandled(id: string, adminId: string): Promise<{ email: string } | null>;
  audit(entry: { orgId?: string | null; actorId?: string | null; actorType: 'user' | 'admin' | 'system'; action: string; targetType?: string; targetId?: string; metadata?: Record<string, unknown> }): Promise<void>;
}

/** Calls made with the signed-in user's JWT, so Postgres RLS applies. */
export interface UserRepo {
  me(): Promise<{ profile: unknown; memberships: unknown[] }>;
  acceptPlatformInvitation(token: string): Promise<string>;
  acceptOrgInvitation(token: string): Promise<string>;
}

export type LinkType = 'invite' | 'magiclink' | 'recovery';
export interface AuthAdmin {
  /** Generates a Supabase Auth action link WITHOUT sending an email (D2). */
  generateLink(type: LinkType, email: string, redirectTo: string): Promise<string>;
}

export interface TokenVerifier {
  verify(jwt: string): Promise<AuthUser>;
}

export interface RateLimiter {
  /** Returns true when the action is allowed. */
  hit(key: string, limit: number, windowSeconds: number): Promise<boolean>;
}

export interface Deps {
  platform: PlatformRepo;
  user: (jwt: string) => UserRepo;
  authAdmin: AuthAdmin;
  tokens: TokenVerifier;
  limiter: RateLimiter;
}
