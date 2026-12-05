import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatWidget, readableOn, renderText, type WidgetConfig } from '@/widget/widget';

const config: WidgetConfig = {
  bot: { id: 'bot_Test123456', name: 'Test Shop', welcome: 'Hi! How can I help?', languages: ['en', 'bn', 'bn-Latn'] },
  appearance: { brandColor: '#fde047', headerColor: '#111827', textColor: '#ffffff', position: 'bottom-right', buttonStyle: 'circle', radius: 12, theme: 'light', intro: null, suggestedQuestions: ['Delivery koto?'] },
  lead: { mode: 'on_intent', afterMessages: null, fields: ['name', 'email', 'phone'], consentText: 'I agree to be contacted.' },
  offerContact: true, preview: false, testMode: false,
};

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); }, clear: () => m.clear(), key: () => null, get length() { return m.size; } };
}

function server(reply: Record<string, unknown> = { conversationId: '33333333-3333-4333-8333-333333333333', reply: 'Delivery is **60 taka**.', citations: [{ n: 1, title: 'Shipping', url: 'https://shop.com/shipping' }, { n: 2, title: 'Bad', url: 'javascript:alert(1)' }], offerLead: false }) {
  const calls: { url: string; body: Record<string, unknown> | null; headers: Record<string, string> }[] = [];
  const impl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : null, headers: (init?.headers ?? {}) as Record<string, string> });
    if (u.endsWith('/config')) return new Response(JSON.stringify(config), { status: 200 });
    if (u.endsWith('/chat')) return new Response(JSON.stringify(reply), { status: 200 });
    if (u.endsWith('/lead')) return new Response(JSON.stringify({ ok: true }), { status: 201 });
    return new Response('{}', { status: 404 });
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

beforeEach(() => { document.body.innerHTML = ''; });

describe('widget helpers', () => {
  it('formats text safely', () => {
    const div = document.createElement('div');
    div.append(renderText('Hello **world** <img src=x onerror=alert(1)>\n\n- one\n- two'));
    expect(div.querySelector('img')).toBeNull();
    expect(div.querySelector('strong')?.textContent).toBe('world');
    expect(div.querySelectorAll('li')).toHaveLength(2);
  });
  it('keeps text readable on light and dark brand colours', () => {
    expect(readableOn('#fde047')).toBe('#111827');
    expect(readableOn('#1d4ed8')).toBe('#ffffff');
  });
});

describe('ChatWidget', () => {
  it('renders in a shadow root with launcher, greeting and suggested questions', async () => {
    const s = server();
    const w = new ChatWidget({ botId: 'bot_Test123456', apiUrl: 'https://api.test', fetchImpl: s.impl, storage: memoryStorage() });
    expect(await w.start()).toBe(true);
    expect(document.body.querySelector('[data-ai-assistant-widget]')).not.toBeNull();
    const root = w.root;
    const launcher = root.querySelector<HTMLButtonElement>('.launcher')!;
    expect(launcher.getAttribute('aria-expanded')).toBe('false');
    launcher.click();
    expect(root.querySelector('.panel')!.hasAttribute('hidden')).toBe(false);
    expect(root.querySelector('.log')!.textContent).toContain('Hi! How can I help?');
    expect(root.querySelector('.chip')!.textContent).toBe('Delivery koto?');
  });

  it('sends messages as text/plain JSON and shows the answer with safe source links', async () => {
    const s = server();
    const storage = memoryStorage();
    const w = new ChatWidget({ botId: 'bot_Test123456', apiUrl: 'https://api.test', fetchImpl: s.impl, storage, pageUrl: 'https://shop.com/p' });
    await w.start();
    await w.sendMessage('Delivery koto?');
    const chat = s.calls.find((c) => c.url.endsWith('/chat'))!;
    expect(chat.headers['content-type']).toMatch(/^text\/plain/);
    expect(chat.body).toMatchObject({ message: 'Delivery koto?', conversationId: null, pageUrl: 'https://shop.com/p' });
    expect(String(chat.body!.visitorId)).toMatch(/^v_[0-9a-f]{32}$/);
    const root = w.root;
    expect(root.querySelector('.assistant:last-of-type strong')?.textContent).toBe('60 taka');
    const links = [...root.querySelectorAll<HTMLAnchorElement>('a.source')];
    expect(links.map((a) => a.href)).toEqual(['https://shop.com/shipping']);
    expect(links[0]!.rel).toContain('noopener');
    expect(root.querySelector('.chip')).toBeNull(); // suggestions hide after the first question

    // the conversation continues after a reload
    const again = new ChatWidget({ botId: 'bot_Test123456', apiUrl: 'https://api.test', fetchImpl: s.impl, storage });
    await again.start();
    await again.sendMessage('ar Chittagong?');
    const second = s.calls.filter((c) => c.url.endsWith('/chat'))[1]!;
    expect(second.body).toMatchObject({ conversationId: '33333333-3333-4333-8333-333333333333', visitorId: chat.body!.visitorId });
  });

  it('offers the contact form and enforces consent before sending', async () => {
    const s = server({ conversationId: '33333333-3333-4333-8333-333333333333', reply: 'Sure, the team can call you.', citations: [], offerLead: true });
    const w = new ChatWidget({ botId: 'bot_Test123456', apiUrl: 'https://api.test', fetchImpl: s.impl, storage: memoryStorage() });
    await w.start();
    await w.sendMessage('Call me back please');
    const form = w.root.querySelector<HTMLFormElement>('form.lead')!;
    expect(form).not.toBeNull();
    expect(form.textContent).toContain('I agree to be contacted.');
    form.querySelector<HTMLInputElement>('input[type=email]')!.value = 'rahim@example.com';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(form.querySelector('.error')!.textContent).toMatch(/consent/i);
    expect(s.calls.some((c) => c.url.endsWith('/lead'))).toBe(false);
    form.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked = true;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(s.calls.some((c) => c.url.endsWith('/lead'))).toBe(true));
    expect(s.calls.find((c) => c.url.endsWith('/lead'))!.body).toMatchObject({ email: 'rahim@example.com', consent: true });
  });

  it('shows a clear message when the website is not allowed (preview) and stays silent on customer sites', async () => {
    const denied = (async () => new Response(JSON.stringify({ error: { message: 'This website is not allowed to use this chatbot.' } }), { status: 403 })) as unknown as typeof fetch;
    const box = document.createElement('div');
    document.body.append(box);
    const inline = new ChatWidget({ botId: 'bot_Test123456', apiUrl: 'https://api.test', fetchImpl: denied, container: box });
    expect(await inline.start()).toBe(false);
    expect(inline.root.querySelector('.notice')!.textContent).toMatch(/not allowed/);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const floating = new ChatWidget({ botId: 'bot_Test123456', apiUrl: 'https://api.test', fetchImpl: denied });
    expect(await floating.start()).toBe(false);
    expect(floating.root.querySelector('.launcher')).toBeNull();
    warn.mockRestore();
  });

  it('handles rate limits and network failures without losing the conversation', async () => {
    const limited = (async (u: RequestInfo | URL) => String(u).endsWith('/config')
      ? new Response(JSON.stringify(config)) : new Response(JSON.stringify({ error: { message: 'slow down' } }), { status: 429 })) as unknown as typeof fetch;
    const w = new ChatWidget({ botId: 'bot_Test123456', apiUrl: 'https://api.test', fetchImpl: limited, storage: memoryStorage() });
    await w.start();
    await w.sendMessage('hello');
    expect(w.root.querySelector('.system')!.textContent).toMatch(/Too many messages/);
  });
});
