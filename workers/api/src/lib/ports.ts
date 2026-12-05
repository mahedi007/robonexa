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

// ---------------------------------------------------------------- Phase 3: AI, knowledge, widget
export interface AiPort {
  /** Raw embeddings from @cf/google/embeddinggemma-2 (768 values each; truncated to 512 by the caller). */
  embed(texts: string[]): Promise<number[][]>;
  chat(model: string, body: Record<string, unknown>): Promise<unknown>;
  toMarkdown(name: string, blob: Blob): Promise<{ ok: true; markdown: string } | { ok: false; error: string }>;
}

export interface AiStatus {
  enabled: boolean;
  settings: { routing?: Record<string, string>; models?: Record<string, string>; max_output_tokens?: number } & Record<string, unknown>;
}

export interface AllowedDomainRow { id?: string; hostname: string; allow_subdomains: boolean; first_seen_at?: string | null }

export interface ClaimedDocument {
  id: string; org_id: string; bot_id: string; source_id: string;
  url: string | null; title: string | null; depth: number; content_hash: string | null; raw_markdown: string | null;
  attempts: number; source_type: string; source_title: string | null; source_url: string | null;
  source_settings: Record<string, unknown> | null;
}

export interface ChunkInput { content: string; heading_path: string; token_count: number; lang: string }

export interface IngestRepo {
  aiStatus(): Promise<AiStatus>;
  claimDocuments(limit: number): Promise<ClaimedDocument[]>;
  saveChunks(docId: string, d: { title: string; url: string | null; lang: string; hash: string; http: number | null; chunks: ChunkInput[] }): Promise<number>;
  markDocument(docId: string, status: 'ready' | 'skipped' | 'error' | 'pending', error: string | null, http: number | null): Promise<void>;
  addWebDocuments(sourceId: string, urls: string[], depth: number): Promise<number>;
  domainsForBot(botId: string): Promise<AllowedDomainRow[]>;
  claimChunks(limit: number): Promise<{ id: number; content: string; heading_path: string; title: string }[]>;
  saveEmbeddings(items: { id: number; embedding: string }[], model: string): Promise<number>;
  recordNeurons(n: number): Promise<void>;
}

export interface BotAccess { id: string; org_id: string; public_id: string; name: string; role: 'owner' | 'admin' | 'member'; org_active: boolean }
export interface Capacity {
  pages_used: number; pages_limit: number | null; documents_used: number; documents_limit: number | null;
  websites_used: number; websites_limit: number | null; bytes_used: number; bytes_limit: number | null;
}

export interface KnowledgeRepo {
  botAccess(botId: string, userId: string): Promise<BotAccess | null>;
  capacity(orgId: string): Promise<Capacity>;
  listSources(botId: string): Promise<unknown[]>;
  listDocuments(botId: string, sourceId: string): Promise<unknown[]>;
  listFaqs(botId: string): Promise<unknown[]>;
  createWebSource(botId: string, type: 'website' | 'url', url: string, title: string, settings: Record<string, unknown>, userId: string): Promise<string>;
  addDocumentSource(botId: string, type: 'pdf' | 'docx' | 'txt' | 'text', title: string, markdown: string, bytes: number, userId: string): Promise<string>;
  saveFaq(botId: string, id: string | null, question: string, answer: string): Promise<string>;
  deleteFaq(botId: string, id: string): Promise<boolean>;
  requeueSource(botId: string, sourceId: string): Promise<number | null>;
  deleteSource(botId: string, sourceId: string): Promise<boolean>;
  source(botId: string, sourceId: string): Promise<{ id: string; type: string; url: string | null; settings: Record<string, unknown> } | null>;
}

export interface WidgetBot {
  id: string; org_id: string; public_id: string; name: string;
  description: string | null; purpose: string | null; tone: string;
  languages: ('en' | 'bn' | 'bn-Latn')[];
  reply_language_policy: 'mirror' | 'always:en' | 'always:bn' | 'always:bn-Latn' | 'bangla_script_for_banglish';
  welcome_message: string | null;
  fallback_behavior: { message?: string | null; offer_contact?: boolean; offer_support?: boolean } | null;
  custom_instructions: string | null;
  model_profile: string;
  grounding_threshold: number;
  is_active: boolean; test_mode: boolean; org_active: boolean;
  appearance: Record<string, unknown> | null;
  lead: { mode: 'off' | 'on_intent' | 'after_n_messages' | 'before_chat'; after_n_messages: number | null; fields: string[]; consent_text: string } | null;
  domains: AllowedDomainRow[];
}

export interface ChatBeginResult {
  conversation_id: string; org_id: string; new_conversation: boolean;
  ai_message_count: number; user_message_count: number; previous_lang: 'en' | 'bn' | 'bn-Latn' | 'mixed' | 'unknown' | null;
  history: { role: 'user' | 'assistant'; content: string }[];
}
export interface MatchedChunk {
  id: number; content: string; heading_path: string; title: string; url: string | null; source_type: string; similarity: number; score: number;
}
export interface ChatFinishInput {
  conversationId: string; kind: 'ai' | 'smalltalk' | 'fallback' | 'no_ai' | 'error'; content: string; lang: string;
  citations: unknown[] | null; model: string | null; promptTokens: number | null; completionTokens: number | null;
  neurons: number; latencyMs: number; topScore: number | null; reservedDay: string | null; reserved: number | null;
}

export interface WidgetRepo {
  bot(publicId: string): Promise<WidgetBot | null>;
  markDomainSeen(domainId: string): Promise<void>;
  aiStatus(): Promise<AiStatus>;
  chatBegin(i: { botId: string; visitorHash: string; conversationId: string | null; message: string; lang: string; pageUrl: string | null }): Promise<ChatBeginResult>;
  reserve(orgId: string, conversationId: string, isNewConversation: boolean, estNeurons: number): Promise<{ ok: boolean; reason?: string; day?: string }>;
  match(botId: string, embedding: string, query: string, variant: string | null, k: number): Promise<{ top_similarity: number; chunks: MatchedChunk[] }>;
  chatFinish(i: ChatFinishInput): Promise<void>;
  createLead(i: { botId: string; visitorHash: string; conversationId: string | null; name: string | null; email: string | null; phone: string | null; company: string | null; requirements: string | null; consent: boolean }): Promise<string>;
}

export interface Deps {
  platform: PlatformRepo;
  user: (jwt: string) => UserRepo;
  authAdmin: AuthAdmin;
  tokens: TokenVerifier;
  limiter: RateLimiter;
  knowledge: KnowledgeRepo;
  widget: WidgetRepo;
  ingest: IngestRepo;
  ai: AiPort;
  /** fetch used by the crawler (swapped in tests). */
  fetcher: typeof fetch;
  /** Hosts the crawler must never fetch (our own API and database). */
  blockedHosts: string[];
}
