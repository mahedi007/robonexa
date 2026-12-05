import { describe, expect, it } from 'vitest';
import { appFor, chunk, CONV, DASH, fakes, widgetBot } from './helpers';
import { checkOrigin } from '../src/routes/widget';

const SITE = 'https://shop.com';
const send = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'text/plain;charset=UTF-8' }, origin: SITE });
const VISITOR = 'visitor_abc12345';
const chat = (message: string, extra: Record<string, unknown> = {}) => send({ visitorId: VISITOR, message, ...extra });

describe('widget origin rules', () => {
  const bot = widgetBot({ domains: [{ id: 'd1', hostname: 'shop.com', allow_subdomains: false }, { id: 'd2', hostname: 'brand.com', allow_subdomains: true, first_seen_at: 'x' }] });
  it.each([
    ['https://shop.com', true], ['https://www.shop.com', true], ['https://blog.shop.com', false],
    ['https://blog.brand.com', true], ['https://evil.com', false], [DASH, true],
  ])('%s → %s', (origin, ok) => expect(checkOrigin(origin, bot, [DASH]).ok).toBe(ok));
  it('allows localhost only in test mode', () => {
    expect(checkOrigin('http://localhost:3000', bot, []).ok).toBe(false);
    expect(checkOrigin('http://localhost:3000', { ...bot, test_mode: true }, []).ok).toBe(true);
  });
  it('rejects requests without an Origin header', () => expect(checkOrigin(undefined, bot, []).ok).toBe(false));
});

describe('GET /v1/widget/:id/config', () => {
  it('returns public config with CORS for an allowed site and records first sight', async () => {
    const f = fakes();
    const req = await appFor(f);
    const res = await req('/v1/widget/bot_TestBot123456/config', { origin: SITE });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(SITE);
    const body = await res.json() as Record<string, any>;
    expect(body.bot.name).toBe('Test Shop');
    expect(body.appearance.brandColor).toBe('#16a34a');
    expect(body.lead.consentText).toBe('I agree to be contacted.');
    expect(JSON.stringify(body)).not.toContain(f.state.bot!.org_id); // no internal ids
    expect(f.calls.seen).toEqual(['d1']);
  });
  it('refuses other websites, with CORS so the widget can show the reason', async () => {
    const req = await appFor(fakes());
    const res = await req('/v1/widget/bot_TestBot123456/config', { origin: 'https://copycat.com' });
    expect(res.status).toBe(403);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://copycat.com');
  });
  it('404s unknown or malformed ids', async () => {
    const f = fakes(); f.state.bot = null;
    const req = await appFor(f);
    expect((await req('/v1/widget/bot_Unknown123456/config', { origin: SITE })).status).toBe(404);
    expect((await req('/v1/widget/../../admin/config', { origin: SITE })).status).toBe(404);
  });
  it('switched-off bots only load in the dashboard preview', async () => {
    const f = fakes(); f.state.bot = widgetBot({ is_active: false });
    const req = await appFor(f);
    expect((await req('/v1/widget/bot_TestBot123456/config', { origin: SITE })).status).toBe(403);
    const preview = await req('/v1/widget/bot_TestBot123456/config', { origin: DASH });
    expect(preview.status).toBe(200);
    expect((await preview.json() as { preview: boolean }).preview).toBe(true);
  });
});

describe('POST /v1/widget/:id/chat', () => {
  it('answers grounded Banglish questions with GLM, citations and a settled reservation', async () => {
    const f = fakes();
    const req = await appFor(f);
    const res = await req('/v1/widget/bot_TestBot123456/chat', chat('Dhaka-te delivery charge koto?'));
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, any>;
    expect(body.kind).toBe('ai');
    expect(body.lang).toBe('bn-Latn');
    expect(body.reply).toBe('Inside Dhaka delivery costs 60 taka.');
    expect(body.citations).toEqual([{ n: 1, title: 'Shipping policy', url: 'https://shop.com/shipping' }]);
    expect(f.calls.chat[0]!.model).toBe('@cf/zai-org/glm-4.7-flash');
    expect(f.calls.chat[0]!.body).toMatchObject({ chat_template_kwargs: { enable_thinking: false } });
    expect(String((f.calls.chat[0]!.body.messages as { content: string }[])[0]!.content)).toContain('[S1] (Shipping policy');
    expect(f.calls.embed[0]![0]).toMatch(/^task: search result \| query: /);
    const fin = f.calls.finish[0]!;
    expect(fin).toMatchObject({ kind: 'ai', reservedDay: '2026-12-06', model: '@cf/zai-org/glm-4.7-flash', promptTokens: 800, completionTokens: 30 });
    expect(fin.neurons).toBeGreaterThan(0);
    expect(fin.neurons).toBeLessThan(fin.reserved!);
  });

  it('routes English to Granite', async () => {
    const f = fakes();
    const req = await appFor(f);
    await req('/v1/widget/bot_TestBot123456/chat', chat('How much is delivery inside Dhaka?'));
    expect(f.calls.chat[0]!.model).toBe('@cf/ibm-granite/granite-4.0-h-micro');
  });

  it('says it does not know (in Bangla, without calling the model) when knowledge has no match', async () => {
    const f = fakes(); f.state.match = { top_similarity: 0.1, chunks: [chunk({ similarity: 0.1 })] };
    const req = await appFor(f);
    const body = await (await req('/v1/widget/bot_TestBot123456/chat', chat('আপনাদের অফিস কোথায়?'))).json() as Record<string, any>;
    expect(body.kind).toBe('fallback');
    expect(body.reply).toMatch(/দুঃখিত/);
    expect(body.offerLead).toBe(true);
    expect(f.calls.chat).toHaveLength(0);
    expect(f.calls.reserve).toHaveLength(0);
    expect(f.calls.finish[0]).toMatchObject({ kind: 'fallback', reservedDay: null, topScore: 0.1 });
  });

  it('greets back without knowledge (small talk)', async () => {
    const f = fakes(); f.state.match = { top_similarity: 0.05, chunks: [] };
    const req = await appFor(f);
    const body = await (await req('/v1/widget/bot_TestBot123456/chat', chat('Assalamu alaikum'))).json() as Record<string, any>;
    expect(body.kind).toBe('smalltalk');
    expect(String((f.calls.chat[0]!.body.messages as { content: string }[])[0]!.content)).not.toContain('<context trust');
  });

  it('stops AI cleanly when the platform switch is off or the plan allowance is used', async () => {
    const off = fakes(); off.state.ai = { enabled: false, settings: {} };
    const b1 = await (await (await appFor(off))('/v1/widget/bot_TestBot123456/chat', chat('price?'))).json() as Record<string, any>;
    expect(b1).toMatchObject({ kind: 'no_ai', offerLead: true });
    expect(off.calls.embed).toHaveLength(0);

    const quota = fakes(); quota.state.reserveOk = false;
    const b2 = await (await (await appFor(quota))('/v1/widget/bot_TestBot123456/chat', chat('price of shirt?'))).json() as Record<string, any>;
    expect(b2.kind).toBe('no_ai');
    expect(quota.calls.chat).toHaveLength(0);
  });

  it('records an error but releases the reservation when the model fails', async () => {
    const f = fakes(); f.state.chatThrows = true;
    const body = await (await (await appFor(f))('/v1/widget/bot_TestBot123456/chat', chat('delivery charge?'))).json() as Record<string, any>;
    expect(body.kind).toBe('error');
    expect(f.calls.finish[0]).toMatchObject({ kind: 'error', reservedDay: '2026-12-06' });
  });

  it('removes links the model invented and offers the form when there is contact intent', async () => {
    const f = fakes();
    f.state.chatOutput = { response: 'Pay at https://evil.example/pay. Delivery is 60 taka [S1].', usage: {} };
    const body = await (await (await appFor(f))('/v1/widget/bot_TestBot123456/chat', chat('I want a quote for 50 shirts, delivery?'))).json() as Record<string, any>;
    expect(body.reply).not.toContain('evil');
    expect(body.offerLead).toBe(true);
  });

  it('continues a conversation and validates input', async () => {
    const f = fakes();
    const req = await appFor(f);
    await req('/v1/widget/bot_TestBot123456/chat', chat('ar Chittagong?', { conversationId: CONV }));
    expect(f.calls.begin[0]).toMatchObject({ conversationId: CONV });
    expect((await req('/v1/widget/bot_TestBot123456/chat', chat('x'.repeat(1001)))).status).toBe(422);
    expect((await req('/v1/widget/bot_TestBot123456/chat', send({ visitorId: 'bad id!', message: 'hi' }))).status).toBe(422);
    expect((await req('/v1/widget/bot_TestBot123456/chat', { ...send({}), body: 'not json' })).status).toBe(422);
  });

  it('hashes the visitor id per bot (never stores it raw)', async () => {
    const f = fakes();
    await (await appFor(f))('/v1/widget/bot_TestBot123456/chat', chat('delivery?'));
    const hash = (f.calls.begin[0] as { visitorHash: string }).visitorHash;
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(VISITOR);
  });

  it('rate limits each IP to 20 messages a minute', async () => {
    const req = await appFor(fakes());
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) statuses.push((await req('/v1/widget/bot_TestBot123456/chat', { ...chat(`q ${i}`), headers: { 'cf-connecting-ip': '1.2.3.4', 'content-type': 'text/plain' } })).status);
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});

describe('POST /v1/widget/:id/lead', () => {
  const lead = (over: Record<string, unknown> = {}) => send({ visitorId: VISITOR, name: 'Rahim', email: 'rahim@example.com', consent: true, ...over });
  it('requires consent and a way to reply', async () => {
    const req = await appFor(fakes());
    const noConsent = await req('/v1/widget/bot_TestBot123456/lead', lead({ consent: false }));
    expect(noConsent.status).toBe(422);
    expect((await noConsent.json() as { error: { message: string } }).error.message).toMatch(/consent/);
    expect((await req('/v1/widget/bot_TestBot123456/lead', lead({ email: '', phone: null }))).status).toBe(422);
    expect((await req('/v1/widget/bot_TestBot123456/lead', lead({ email: 'nope' }))).status).toBe(422);
  });
  it('stores the lead with the hashed visitor and conversation', async () => {
    const f = fakes();
    const res = await (await appFor(f))('/v1/widget/bot_TestBot123456/lead', lead({ conversationId: CONV, phone: '+880 1700-000000' }));
    expect(res.status).toBe(201);
    expect(f.calls.leads[0]).toMatchObject({ conversationId: CONV, email: 'rahim@example.com', phone: '+880 1700-000000', consent: true });
  });
  it('allows 5 submissions per hour per IP', async () => {
    const req = await appFor(fakes());
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await req('/v1/widget/bot_TestBot123456/lead', { ...lead(), headers: { 'cf-connecting-ip': '9.9.9.9', 'content-type': 'text/plain' } })).status);
    expect(codes).toEqual([201, 201, 201, 201, 201, 429]);
  });
});
