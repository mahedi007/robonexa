import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { AppError } from '@robonexa/shared';
import type { Env } from '../env';
import { mapDbError } from './http';
import { MODELS, parseEmbeddings } from '@robonexa/ai-engine';
import type {
  AiPort, AiStatus, AllowedDomainRow, AuthAdmin, BotAccess, Capacity, ChatBeginResult, ChatFinishInput, ClaimedDocument, Deps,
  IngestRepo, KnowledgeRepo, LinkType, MatchedChunk, PlatformRepo, TokenVerifier, UserRepo, WidgetBot, WidgetRepo,
} from './ports';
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

// ---------------------------------------------------------------- Phase 3
async function rpc<T>(db: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  return must(await db.rpc(fn, args)) as T;
}

export class SupabaseIngestRepo implements IngestRepo {
  constructor(private db: SupabaseClient) {}
  aiStatus() { return rpc<AiStatus>(this.db, 'ai_status', {}).then((s) => s ?? { enabled: false, settings: {} }); }
  claimDocuments(limit: number) { return rpc<ClaimedDocument[]>(this.db, 'claim_documents', { p_limit: limit }); }
  saveChunks(docId: string, d: Parameters<IngestRepo['saveChunks']>[1]) {
    return rpc<number>(this.db, 'save_document_chunks', {
      p_doc: docId, p_title: d.title, p_url: d.url, p_lang: d.lang, p_hash: d.hash, p_http: d.http, p_chunks: d.chunks,
    });
  }
  async markDocument(docId: string, status: string, error: string | null, http: number | null) {
    await rpc(this.db, 'mark_document', { p_doc: docId, p_status: status, p_error: error, p_http: http });
  }
  addWebDocuments(sourceId: string, urls: string[], depth: number) {
    return rpc<number>(this.db, 'add_web_documents', { p_source: sourceId, p_urls: urls, p_depth: depth });
  }
  async domainsForBot(botId: string) {
    return must(await this.db.from('chatbot_domains').select('id, hostname, allow_subdomains, first_seen_at').eq('bot_id', botId)) as AllowedDomainRow[];
  }
  claimChunks(limit: number) { return rpc<{ id: number; content: string; heading_path: string; title: string }[]>(this.db, 'claim_chunks_for_embedding', { p_limit: limit }); }
  saveEmbeddings(items: { id: number; embedding: string }[], model: string) { return rpc<number>(this.db, 'set_chunk_embeddings', { p_items: items, p_model: model }); }
  async recordNeurons(n: number) { if (n > 0) await rpc(this.db, 'record_neurons', { p_neurons: n }); }
}

export class SupabaseKnowledgeRepo implements KnowledgeRepo {
  constructor(private db: SupabaseClient) {}
  botAccess(botId: string, userId: string) { return rpc<BotAccess | null>(this.db, 'bot_access', { p_bot: botId, p_user: userId }); }
  capacity(orgId: string) { return rpc<Capacity>(this.db, 'knowledge_capacity', { p_org: orgId }); }
  async listSources(botId: string) {
    return must(await this.db.from('knowledge_sources')
      .select('id, type, title, url, status, error, page_count, chunk_count, bytes, last_synced_at, created_at, settings')
      .eq('bot_id', botId).order('created_at', { ascending: true })) as unknown[];
  }
  async listDocuments(botId: string, sourceId: string) {
    return must(await this.db.from('knowledge_documents')
      .select('id, title, source_url, status, error, http_status, token_count, depth, fetched_at, lang')
      .eq('bot_id', botId).eq('source_id', sourceId).order('depth').order('created_at').limit(500)) as unknown[];
  }
  async listFaqs(botId: string) {
    return must(await this.db.from('faq_entries').select('id, question, answer, position, updated_at')
      .eq('bot_id', botId).order('position')) as unknown[];
  }
  createWebSource(botId: string, type: 'website' | 'url', url: string, title: string, settings: Record<string, unknown>, userId: string) {
    return rpc<string>(this.db, 'create_web_source', { p_bot: botId, p_type: type, p_url: url, p_title: title, p_settings: settings, p_user: userId });
  }
  addDocumentSource(botId: string, type: string, title: string, markdown: string, bytes: number, userId: string) {
    return rpc<string>(this.db, 'add_document_source', { p_bot: botId, p_type: type, p_title: title, p_markdown: markdown, p_bytes: bytes, p_user: userId });
  }
  saveFaq(botId: string, id: string | null, question: string, answer: string) {
    return rpc<string>(this.db, 'save_faq', { p_bot: botId, p_id: id, p_question: question, p_answer: answer });
  }
  deleteFaq(botId: string, id: string) { return rpc<boolean>(this.db, 'delete_faq', { p_bot: botId, p_id: id }); }
  async source(botId: string, sourceId: string) {
    return must(await this.db.from('knowledge_sources').select('id, type, url, settings').eq('id', sourceId).eq('bot_id', botId).maybeSingle()) as
      { id: string; type: string; url: string | null; settings: Record<string, unknown> } | null;
  }
  async requeueSource(botId: string, sourceId: string) {
    if (!(await this.source(botId, sourceId))) return null;
    return rpc<number>(this.db, 'requeue_source', { p_source: sourceId });
  }
  async deleteSource(botId: string, sourceId: string) {
    const rows = must(await this.db.from('knowledge_sources').delete().eq('id', sourceId).eq('bot_id', botId).select('id')) as unknown[];
    return rows.length === 1;
  }
}

export class SupabaseWidgetRepo implements WidgetRepo {
  private static aiCache: { at: number; value: AiStatus } | null = null;
  constructor(private db: SupabaseClient) {}
  bot(publicId: string) { return rpc<WidgetBot | null>(this.db, 'widget_bot', { p_public_id: publicId }); }
  async markDomainSeen(domainId: string) {
    must(await this.db.from('chatbot_domains').update({ first_seen_at: new Date().toISOString() }).eq('id', domainId).is('first_seen_at', null));
  }
  async aiStatus() {
    // Cached per isolate for 15 s: the kill switch takes effect within seconds without a DB call per message.
    const c = SupabaseWidgetRepo.aiCache;
    if (c && Date.now() - c.at < 15_000) return c.value;
    const value = (await rpc<AiStatus | null>(this.db, 'ai_status', {})) ?? { enabled: false, settings: {} };
    SupabaseWidgetRepo.aiCache = { at: Date.now(), value };
    return value;
  }
  chatBegin(i: Parameters<WidgetRepo['chatBegin']>[0]) {
    return rpc<ChatBeginResult>(this.db, 'chat_begin', {
      p_bot: i.botId, p_visitor_hash: i.visitorHash, p_conversation: i.conversationId, p_message: i.message, p_lang: i.lang, p_page_url: i.pageUrl,
    });
  }
  reserve(orgId: string, conversationId: string, isNew: boolean, est: number) {
    return rpc<{ ok: boolean; reason?: string; day?: string }>(this.db, 'reserve_ai_turn', {
      p_org: orgId, p_conversation: conversationId, p_is_new_conversation: isNew, p_est_neurons: est,
    });
  }
  match(botId: string, embedding: string, query: string, variant: string | null, k: number) {
    return rpc<{ top_similarity: number; chunks: MatchedChunk[] }>(this.db, 'match_chunks', {
      p_bot: botId, p_embedding: embedding, p_query: query, p_variant: variant, p_k: k,
    });
  }
  async chatFinish(i: ChatFinishInput) {
    await rpc(this.db, 'chat_finish', {
      p_conversation: i.conversationId, p_kind: i.kind, p_content: i.content, p_lang: i.lang, p_citations: i.citations,
      p_model: i.model, p_prompt_tokens: i.promptTokens, p_completion_tokens: i.completionTokens, p_neurons: i.neurons,
      p_latency_ms: i.latencyMs, p_top_score: i.topScore, p_reserved_day: i.reservedDay, p_reserved: i.reserved,
    });
  }
  createLead(i: Parameters<WidgetRepo['createLead']>[0]) {
    return rpc<string>(this.db, 'create_lead', {
      p_bot: i.botId, p_visitor_hash: i.visitorHash, p_conversation: i.conversationId, p_name: i.name, p_email: i.email,
      p_phone: i.phone, p_company: i.company, p_requirements: i.requirements, p_consent: i.consent,
    });
  }
}

type AiRunner = { run(model: string, inputs: unknown): Promise<unknown> };

/** Workers AI binding adapter. Model IDs and input shapes: see packages/ai-engine/src/rag/models.ts. */
export class WorkersAi implements AiPort {
  constructor(private ai: Ai | undefined) {}
  private get binding(): Ai {
    if (!this.ai) throw new AppError('internal', 'Workers AI binding is not configured');
    return this.ai;
  }
  async embed(texts: string[]) {
    const out = parseEmbeddings(await (this.binding as unknown as AiRunner).run(MODELS.embedding, { input: texts }));
    if (!out || out.length !== texts.length) throw new Error('Unexpected embedding response');
    return out;
  }
  chat(model: string, body: Record<string, unknown>) { return (this.binding as unknown as AiRunner).run(model, body); }
  async toMarkdown(name: string, blob: Blob) {
    const r = await this.binding.toMarkdown({ name, blob });
    if (r.format === 'error') return { ok: false as const, error: (r as { error?: string }).error ?? 'conversion failed' };
    return { ok: true as const, markdown: (r as { data?: string }).data ?? '' };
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
    knowledge: new SupabaseKnowledgeRepo(service),
    widget: new SupabaseWidgetRepo(service),
    ingest: new SupabaseIngestRepo(service),
    ai: new WorkersAi(env.AI),
    fetcher: (input, init) => fetch(input, init),
    blockedHosts: blockedHosts(env),
  };
}

/** The crawler never fetches our own database or API hosts. */
export function blockedHosts(env: Env): string[] {
  const hosts: string[] = [];
  for (const u of [env.SUPABASE_URL, env.DASHBOARD_URL]) {
    try { hosts.push(new URL(u).hostname); } catch { /* not configured */ }
  }
  return hosts;
}
