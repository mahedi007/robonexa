import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { createApp } from '../src/app';
import type { Env } from '../src/env';
import type {
  AiPort, AiStatus, BotAccess, ChatFinishInput, Deps, IngestRepo, KnowledgeRepo, MatchedChunk, PlatformRepo, WidgetBot, WidgetRepo,
} from '../src/lib/ports';
import { MemoryRateLimiter } from '../src/lib/rate-limit';
import { SupabaseJwtVerifier } from '../src/lib/supabase-adapters';

export const SUPABASE_URL = 'https://proj.supabase.co';
export const DASH = 'https://dash.example.test';
export const OWNER = '00000000-0000-4000-8000-000000000001';
export const MEMBER = '00000000-0000-4000-8000-000000000002';
export const BOT_ID = '11111111-1111-4111-8111-111111111111';
export const ORG_ID = '22222222-2222-4222-8222-222222222222';
export const CONV = '33333333-3333-4333-8333-333333333333';

export const env: Env = {
  ENVIRONMENT: 'test', SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: 'pk', SUPABASE_SECRET_KEY: 'sk',
  DASHBOARD_URL: DASH, DASHBOARD_ORIGINS: DASH, EMAIL_DELIVERY_MODE: 'manual_link',
};

let keys: Promise<{ privateKey: CryptoKey; verifier: SupabaseJwtVerifier }> | null = null;
function getKeys() {
  keys ??= (async () => {
    const kp = await generateKeyPair('ES256');
    const jwk = { ...(await exportJWK(kp.publicKey)), kid: 'k1', alg: 'ES256' };
    return { privateKey: kp.privateKey as CryptoKey, verifier: new SupabaseJwtVerifier(SUPABASE_URL, createLocalJWKSet({ keys: [jwk] })) };
  })();
  return keys;
}

export async function token(sub: string) {
  const { privateKey } = await getKeys();
  return new SignJWT({ email: 'u@test.dev', role: 'authenticated' }).setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(sub).setIssuer(`${SUPABASE_URL}/auth/v1`).setAudience('authenticated').setIssuedAt().setExpirationTime('5m').sign(privateKey);
}

export function widgetBot(over: Partial<WidgetBot> = {}): WidgetBot {
  return {
    id: BOT_ID, org_id: ORG_ID, public_id: 'bot_TestBot123456', name: 'Test Shop', description: 'Clothing shop in Dhaka', purpose: null,
    tone: 'friendly', languages: ['en', 'bn', 'bn-Latn'], reply_language_policy: 'mirror', welcome_message: 'Hi!',
    fallback_behavior: { message: null, offer_contact: true }, custom_instructions: null, model_profile: 'economy',
    grounding_threshold: 0.25, is_active: true, test_mode: false, org_active: true,
    appearance: { brand_color: '#16a34a', suggested_questions: ['Delivery koto?'] },
    lead: { mode: 'on_intent', after_n_messages: null, fields: ['name', 'email', 'phone'], consent_text: 'I agree to be contacted.' },
    domains: [{ id: 'd1', hostname: 'shop.com', allow_subdomains: false, first_seen_at: null }],
    ...over,
  };
}

export function chunk(over: Partial<MatchedChunk> = {}): MatchedChunk {
  return { id: 1, content: 'Inside Dhaka delivery costs 60 taka.', heading_path: 'Delivery', title: 'Shipping policy',
    url: 'https://shop.com/shipping', source_type: 'website', similarity: 0.8, score: 0.02, ...over };
}

export function fakes() {
  const calls = {
    finish: [] as ChatFinishInput[], reserve: [] as unknown[], chat: [] as { model: string; body: Record<string, unknown> }[],
    embed: [] as string[][], leads: [] as unknown[], seen: [] as string[], begin: [] as unknown[],
    webSources: [] as unknown[], addDocs: [] as { sourceId: string; urls: string[]; depth: number }[], docSources: [] as unknown[],
    faqs: [] as unknown[], toMarkdown: [] as string[], audit: [] as unknown[],
  };
  const state = {
    bot: widgetBot() as WidgetBot | null,
    ai: { enabled: true, settings: {} } as AiStatus,
    match: { top_similarity: 0.8, chunks: [chunk()] } as { top_similarity: number; chunks: MatchedChunk[] },
    reserveOk: true,
    chatOutput: { response: 'Inside Dhaka delivery costs 60 taka [S1].', usage: { prompt_tokens: 800, completion_tokens: 30 } } as unknown,
    chatThrows: false,
    access: { id: BOT_ID, org_id: ORG_ID, public_id: 'bot_TestBot123456', name: 'Test Shop', role: 'owner', org_active: true } as BotAccess | null,
    capacity: { pages_used: 0, pages_limit: 20, documents_used: 0, documents_limit: 5, websites_used: 0, websites_limit: 1, bytes_used: 0, bytes_limit: 26214400 },
    domains: [{ hostname: 'shop.com', allow_subdomains: false }],
    previousLang: null as ChatFinishInputLang,
    userMessageCount: 1,
  };
  const widget: WidgetRepo = {
    bot: async () => state.bot,
    markDomainSeen: async (id) => { calls.seen.push(id); },
    aiStatus: async () => state.ai,
    chatBegin: async (i) => { calls.begin.push(i); return {
      conversation_id: i.conversationId ?? CONV, org_id: ORG_ID, new_conversation: !i.conversationId, ai_message_count: 0,
      user_message_count: state.userMessageCount, previous_lang: state.previousLang, history: [],
    }; },
    reserve: async (...a) => { calls.reserve.push(a); return state.reserveOk ? { ok: true, day: '2026-12-06' } : { ok: false, reason: 'tenant_daily_ai_exhausted' }; },
    match: async () => state.match,
    chatFinish: async (i) => { calls.finish.push(i); },
    createLead: async (i) => { calls.leads.push(i); return 'lead-1'; },
  };
  const ai: AiPort = {
    embed: async (texts) => { calls.embed.push(texts); return texts.map(() => Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0))); },
    chat: async (model, body) => { calls.chat.push({ model, body }); if (state.chatThrows) throw new Error('model down'); return state.chatOutput; },
    toMarkdown: async (name) => { calls.toMarkdown.push(name); return { ok: true, markdown: '# Converted\n\nShirt price is 500 taka. Delivery in 2 days.' }; },
  };
  const knowledge: KnowledgeRepo = {
    botAccess: async () => state.access,
    capacity: async () => state.capacity as never,
    listSources: async () => [{ id: 's1', type: 'website', status: 'ready' }],
    listDocuments: async () => [],
    listFaqs: async () => [],
    createWebSource: async (...a) => { calls.webSources.push(a); return 'src-1'; },
    addDocumentSource: async (...a) => { calls.docSources.push(a); return 'src-2'; },
    saveFaq: async (...a) => { calls.faqs.push(a); return 'faq-1'; },
    deleteFaq: async () => true,
    requeueSource: async (_b, id) => (id === 'missing' ? null : 3),
    deleteSource: async (_b, id) => id !== 'missing',
    source: async () => null,
  };
  const ingest: IngestRepo = {
    aiStatus: async () => state.ai,
    claimDocuments: async () => [],
    saveChunks: async () => 0,
    markDocument: async () => {},
    addWebDocuments: async (sourceId, urls, depth) => { calls.addDocs.push({ sourceId, urls, depth }); return urls.length; },
    domainsForBot: async () => state.domains,
    claimChunks: async () => [],
    saveEmbeddings: async () => 0,
    recordNeurons: async () => {},
  };
  const platform = { audit: async (e: unknown) => { calls.audit.push(e); } } as unknown as PlatformRepo;
  let fetcher: typeof fetch = async () => new Response('not found', { status: 404 });
  const makeDeps = async (): Promise<Deps> => ({
    platform, user: () => { throw new Error('unused'); }, authAdmin: { generateLink: async () => '' },
    tokens: (await getKeys()).verifier, limiter: new MemoryRateLimiter(), knowledge, widget, ingest, ai,
    fetcher: (input, init) => fetcher(input, init), blockedHosts: ['proj.supabase.co'],
  });
  return { calls, state, widget, ai, knowledge, ingest, setFetcher: (f: typeof fetch) => { fetcher = f; }, makeDeps };
}
type ChatFinishInputLang = 'en' | 'bn' | 'bn-Latn' | 'mixed' | 'unknown' | null;

export async function appFor(f: ReturnType<typeof fakes>) {
  const deps = await f.makeDeps();
  const app = createApp(() => deps);
  return (path: string, init: RequestInit & { origin?: string | null; auth?: string } = {}) => {
    const headers = new Headers(init.headers);
    if (init.origin !== null) headers.set('origin', init.origin ?? DASH);
    if (init.auth) headers.set('authorization', `Bearer ${init.auth}`);
    return app.request(path, { ...init, headers }, env);
  };
}

/** Builds a fetch() that serves a small fake website. */
export function site(pages: Record<string, { status?: number; type?: string; body: string; location?: string }>): typeof fetch {
  return async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const p = pages[url];
    if (!p) return new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } });
    const headers: Record<string, string> = { 'content-type': p.type ?? 'text/html; charset=utf-8' };
    if (p.location) headers.location = p.location;
    return new Response(p.body, { status: p.status ?? 200, headers });
  };
}
