/**
 * Embeddable chat widget. Plain TypeScript + Shadow DOM: no framework, no global CSS, nothing leaks into the host page.
 * Every piece of text from the server is inserted with textContent (never innerHTML).
 */
import { WIDGET_CSS } from './styles';

export interface WidgetConfig {
  bot: { id: string; name: string; welcome: string | null; languages: string[] };
  appearance: {
    brandColor: string; headerColor: string; textColor: string; position: 'bottom-right' | 'bottom-left';
    buttonStyle: 'circle' | 'pill' | 'square'; radius: number; theme: 'light' | 'dark' | 'auto';
    intro: string | null; suggestedQuestions: string[];
  };
  lead: { mode: 'off' | 'on_intent' | 'after_n_messages' | 'before_chat'; afterMessages: number | null; fields: string[]; consentText: string } | null;
  offerContact: boolean;
  preview: boolean;
  testMode: boolean;
}

interface Citation { n: number; title: string; url: string | null }
interface Msg { role: 'user' | 'assistant' | 'system'; text: string; citations?: Citation[] }
interface Saved { visitorId: string; conversationId: string | null; messages: Msg[]; leadDone: boolean; open: boolean }

export interface MountOptions {
  botId: string;
  apiUrl: string;
  /** Render inside this element (dashboard preview) instead of a floating launcher. */
  container?: HTMLElement;
  storage?: Storage | null;
  fetchImpl?: typeof fetch;
  pageUrl?: string;
}

const T = {
  en: { open: 'Open chat', close: 'Close chat', placeholder: 'Type your message…', send: 'Send', typing: 'Typing…',
    sources: 'Sources', contactTitle: 'Leave your details', contactIntro: 'The team will get back to you.', submit: 'Send details',
    name: 'Name', email: 'Email', phone: 'Phone', company: 'Company', requirements: 'What do you need?', thanks: 'Thanks! The team will contact you soon.',
    needContact: 'Please enter an email or a phone number.', needConsent: 'Please tick the consent box.', offline: "Couldn't connect. Check your internet and try again.",
    slow: 'Too many messages. Please wait a moment.', notAllowed: 'This chat is not available on this website.', contactLink: 'Leave your contact details',
    later: 'Not now', restart: 'New chat', disclaimer: 'AI assistant · answers may be incomplete' },
  bn: { open: 'চ্যাট খুলুন', close: 'চ্যাট বন্ধ করুন', placeholder: 'আপনার বার্তা লিখুন…', send: 'পাঠান', typing: 'লিখছে…',
    sources: 'সূত্র', contactTitle: 'আপনার তথ্য দিন', contactIntro: 'আমাদের টিম আপনার সাথে যোগাযোগ করবে।', submit: 'পাঠান',
    name: 'নাম', email: 'ইমেইল', phone: 'ফোন', company: 'প্রতিষ্ঠান', requirements: 'আপনার কী প্রয়োজন?', thanks: 'ধন্যবাদ! শীঘ্রই যোগাযোগ করা হবে।',
    needContact: 'ইমেইল অথবা ফোন নম্বর দিন।', needConsent: 'সম্মতির ঘরে টিক দিন।', offline: 'সংযোগ করা যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।',
    slow: 'অনেক বার্তা পাঠানো হয়েছে। একটু অপেক্ষা করুন।', notAllowed: 'এই ওয়েবসাইটে চ্যাটটি চালু নেই।', contactLink: 'যোগাযোগের তথ্য দিন',
    later: 'পরে', restart: 'নতুন চ্যাট', disclaimer: 'এআই সহকারী · উত্তর অসম্পূর্ণ হতে পারে' },
};
type Strings = typeof T.en;

function pickStrings(): Strings {
  const lang = (document.documentElement.lang || navigator.language || 'en').toLowerCase();
  return lang.startsWith('bn') ? T.bn : T.en;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Safe, minimal formatting: paragraphs, "- " bullets and **bold**. */
export function renderText(text: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  const inline = (parent: HTMLElement, line: string) => {
    line.split(/(\*\*[^*]+\*\*)/g).forEach((part) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) parent.append(el('strong', {}, part.slice(2, -2)));
      else if (part) parent.append(document.createTextNode(part));
    });
  };
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim());
    if (!lines.length) continue;
    if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
      const ul = el('ul');
      for (const l of lines) { const li = el('li'); inline(li, l.replace(/^\s*([-*•]|\d+[.)])\s+/, '')); ul.append(li); }
      frag.append(ul);
    } else {
      const p = el('p');
      lines.forEach((l, i) => { if (i) p.append(el('br')); inline(p, l); });
      frag.append(p);
    }
  }
  return frag;
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
/** Text colour that stays readable on the brand colour, whatever the owner picked. */
export function readableOn(bg: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(bg)) return '#ffffff';
  const l = luminance(bg);
  return (1.05 / (l + 0.05)) >= ((l + 0.05) / 0.05) ? '#ffffff' : '#111827';
}

function randomId(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return 'v_' + [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class ChatWidget {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  private cfg: WidgetConfig | null = null;
  private s: Saved;
  private t = pickStrings();
  private busy = false;
  private els: { panel?: HTMLElement; log?: HTMLElement; input?: HTMLTextAreaElement; send?: HTMLButtonElement; launcher?: HTMLButtonElement; chips?: HTMLElement } = {};
  private key: string;
  private fetch: typeof fetch;

  constructor(private o: MountOptions) {
    this.fetch = o.fetchImpl ?? ((i, init) => fetch(i, init));
    this.key = `aiw:${o.botId}`;
    this.s = this.load();
    this.host = el('div', { 'data-ai-assistant-widget': o.botId });
    this.root = this.host.attachShadow({ mode: 'open' });
    (o.container ?? document.body).append(this.host);
  }

  private load(): Saved {
    const fresh: Saved = { visitorId: randomId(), conversationId: null, messages: [], leadDone: false, open: false };
    try {
      const raw = this.o.storage?.getItem(this.key);
      if (!raw) return fresh;
      const v = JSON.parse(raw) as Saved;
      return /^[A-Za-z0-9_-]{8,64}$/.test(v.visitorId) ? { ...fresh, ...v, messages: (v.messages ?? []).slice(-30) } : fresh;
    } catch { return fresh; }
  }
  private save() {
    try { this.o.storage?.setItem(this.key, JSON.stringify({ ...this.s, messages: this.s.messages.slice(-30) })); } catch { /* storage full or blocked */ }
  }

  async start(): Promise<boolean> {
    let res: Response;
    try {
      res = await this.fetch(`${this.o.apiUrl}/v1/widget/${encodeURIComponent(this.o.botId)}/config`, { credentials: 'omit' });
    } catch {
      if (this.o.container) this.renderNotice(this.t.offline);
      return false;
    }
    if (!res.ok) {
      const msg = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message;
      if (this.o.container) this.renderNotice(msg ?? this.t.notAllowed);
      else console.warn('[chat widget]', msg ?? `HTTP ${res.status}`);
      return false;
    }
    this.cfg = (await res.json()) as WidgetConfig;
    this.render();
    return true;
  }

  private renderNotice(text: string) {
    this.root.replaceChildren(el('style', {}, WIDGET_CSS), el('div', { class: 'notice', role: 'status' }, text));
  }

  private render() {
    const c = this.cfg!;
    const a = c.appearance;
    const brandText = readableOn(a.brandColor);
    const headerText = readableOn(a.headerColor);
    const inline = !!this.o.container;
    const style = el('style', {}, WIDGET_CSS + `
:host{--brand:${a.brandColor};--brand-text:${brandText};--header:${a.headerColor};--header-text:${headerText};--radius:${Math.max(0, Math.min(24, a.radius))}px}`);
    const wrap = el('div', { class: `wrap ${inline ? 'inline' : 'floating'} ${a.position === 'bottom-left' ? 'left' : 'right'} theme-${a.theme}` });

    const panel = el('section', { class: 'panel', role: 'dialog', 'aria-label': c.bot.name, ...(inline ? {} : { hidden: '' }) });
    const header = el('header', { class: 'header' });
    header.append(el('span', { class: 'title' }, c.bot.name));
    const restart = el('button', { class: 'icon', type: 'button', 'aria-label': this.t.restart, title: this.t.restart }, '↺');
    restart.addEventListener('click', () => this.restart());
    header.append(restart);
    if (!inline) {
      const close = el('button', { class: 'icon', type: 'button', 'aria-label': this.t.close }, '×');
      close.addEventListener('click', () => this.toggle(false));
      header.append(close);
    }
    const log = el('div', { class: 'log', role: 'log', 'aria-live': 'polite' });
    const chips = el('div', { class: 'chips' });
    const form = el('form', { class: 'composer' });
    const input = el('textarea', { rows: '1', placeholder: this.t.placeholder, 'aria-label': this.t.placeholder, maxlength: '1000' });
    const send = el('button', { class: 'send', type: 'submit', 'aria-label': this.t.send }, '➤');
    form.append(input, send);
    form.addEventListener('submit', (e) => { e.preventDefault(); void this.sendMessage(input.value); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void this.sendMessage(input.value); }
    });
    panel.append(header, log, chips, form, el('div', { class: 'disclaimer' }, c.testMode ? `${this.t.disclaimer} · TEST MODE` : this.t.disclaimer));
    wrap.append(panel);

    if (!inline) {
      const launcher = el('button', { class: `launcher ${a.buttonStyle}`, type: 'button', 'aria-label': this.t.open, 'aria-expanded': 'false' });
      launcher.append(el('span', { 'aria-hidden': 'true' }, '💬'));
      if (a.buttonStyle === 'pill') launcher.append(el('span', { class: 'label' }, c.bot.name));
      launcher.addEventListener('click', () => this.toggle());
      wrap.append(launcher);
      this.els.launcher = launcher;
      panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.toggle(false); });
    }
    this.root.replaceChildren(style, wrap);
    this.els = { ...this.els, panel, log, input, send, chips };
    this.renderMessages();
    if (!inline && this.s.open) this.toggle(true);
  }

  toggle(open = this.els.panel?.hasAttribute('hidden') ?? true) {
    if (!this.els.panel || this.o.container) return;
    this.els.panel.toggleAttribute('hidden', !open);
    this.els.launcher?.setAttribute('aria-expanded', String(open));
    this.els.launcher?.classList.toggle('hidden', open);
    this.s.open = open;
    this.save();
    if (open) this.els.input?.focus();
    else this.els.launcher?.focus();
  }

  private restart() {
    this.s = { ...this.s, conversationId: null, messages: [], leadDone: false };
    this.save();
    this.renderMessages();
  }

  private renderMessages() {
    const c = this.cfg!;
    const log = this.els.log!;
    log.replaceChildren();
    const greeting = c.bot.welcome || c.appearance.intro;
    if (greeting) log.append(this.bubble({ role: 'assistant', text: greeting }));
    for (const m of this.s.messages) log.append(this.bubble(m));
    if (c.lead?.mode === 'before_chat' && !this.s.leadDone && !this.s.messages.length) log.append(this.leadCard(false));
    this.renderChips();
    log.scrollTop = log.scrollHeight;
  }

  private renderChips() {
    const chips = this.els.chips!;
    chips.replaceChildren();
    if (this.s.messages.some((m) => m.role === 'user')) return;
    for (const q of this.cfg!.appearance.suggestedQuestions.slice(0, 6)) {
      const b = el('button', { type: 'button', class: 'chip' }, q);
      b.addEventListener('click', () => void this.sendMessage(q));
      chips.append(b);
    }
  }

  private bubble(m: Msg): HTMLElement {
    const div = el('div', { class: `msg ${m.role}` });
    const body = el('div', { class: 'bubble' });
    body.append(m.role === 'user' ? document.createTextNode(m.text) : renderText(m.text));
    div.append(body);
    if (m.citations?.length) {
      const src = el('div', { class: 'sources', 'aria-label': this.t.sources });
      for (const ci of m.citations) {
        if (ci.url && /^https?:\/\//i.test(ci.url)) {
          src.append(el('a', { class: 'source', href: ci.url, target: '_blank', rel: 'noopener noreferrer nofollow' }, `${ci.n}. ${ci.title}`));
        } else {
          src.append(el('span', { class: 'source' }, `${ci.n}. ${ci.title}`));
        }
      }
      div.append(src);
    }
    return div;
  }

  async sendMessage(raw: string) {
    const text = raw.trim().slice(0, 1000);
    if (!text || this.busy || !this.cfg) return;
    this.busy = true;
    this.els.input!.value = '';
    this.els.send!.disabled = true;
    this.s.messages.push({ role: 'user', text });
    this.save();
    this.renderMessages();
    const typing = el('div', { class: 'msg assistant typing', 'aria-label': this.t.typing });
    typing.append(el('div', { class: 'bubble' }, '•••'));
    this.els.log!.append(typing);
    this.els.log!.scrollTop = this.els.log!.scrollHeight;
    try {
      const res = await this.fetch(`${this.o.apiUrl}/v1/widget/${encodeURIComponent(this.o.botId)}/chat`, {
        method: 'POST', credentials: 'omit', headers: { 'content-type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ visitorId: this.s.visitorId, conversationId: this.s.conversationId, message: text, pageUrl: this.o.pageUrl ?? location.href }),
      });
      const body = (await res.json().catch(() => null)) as { conversationId?: string; reply?: string; citations?: Citation[]; offerLead?: boolean; error?: { message?: string } } | null;
      if (!res.ok || !body?.reply) {
        this.s.messages.push({ role: 'system', text: res.status === 429 ? this.t.slow : body?.error?.message ?? this.t.offline });
      } else {
        this.s.conversationId = body.conversationId ?? this.s.conversationId;
        this.s.messages.push({ role: 'assistant', text: body.reply, citations: body.citations ?? [] });
        this.save();
        this.renderMessages();
        if (body.offerLead && this.cfg.lead && this.cfg.offerContact && !this.s.leadDone) this.els.log!.append(this.leadCard(true));
        this.els.log!.scrollTop = this.els.log!.scrollHeight;
        return;
      }
    } catch {
      this.s.messages.push({ role: 'system', text: this.t.offline });
    } finally {
      this.busy = false;
      this.els.send!.disabled = false;
      this.els.input!.focus();
    }
    this.save();
    this.renderMessages();
  }

  private leadCard(dismissible: boolean): HTMLElement {
    const lead = this.cfg!.lead!;
    const card = el('form', { class: 'lead', novalidate: '' });
    card.append(el('strong', {}, this.t.contactTitle), el('p', {}, this.t.contactIntro));
    const inputs: Record<string, HTMLInputElement | HTMLTextAreaElement> = {};
    const labels: Record<string, string> = { name: this.t.name, email: this.t.email, phone: this.t.phone, company: this.t.company, requirements: this.t.requirements };
    for (const f of lead.fields.filter((x) => x in labels)) {
      const id = `aiw-${f}-${Math.random().toString(36).slice(2, 7)}`;
      const input = f === 'requirements' ? el('textarea', { id, rows: '2', maxlength: '4000' })
        : el('input', { id, type: f === 'email' ? 'email' : f === 'phone' ? 'tel' : 'text', maxlength: f === 'email' ? '254' : '120', autocomplete: f === 'requirements' ? 'off' : f });
      inputs[f] = input;
      card.append(el('label', { for: id }, labels[f]!), input);
    }
    const consentId = `aiw-consent-${Math.random().toString(36).slice(2, 7)}`;
    const consent = el('input', { type: 'checkbox', id: consentId, required: '' });
    const row = el('div', { class: 'consent' });
    row.append(consent, el('label', { for: consentId }, lead.consentText));
    const error = el('div', { class: 'error', role: 'alert' });
    const actions = el('div', { class: 'actions' });
    const submit = el('button', { type: 'submit', class: 'primary' }, this.t.submit);
    actions.append(submit);
    if (dismissible) {
      const later = el('button', { type: 'button', class: 'ghost' }, this.t.later);
      later.addEventListener('click', () => card.remove());
      actions.append(later);
    }
    card.append(row, error, actions);
    card.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = (k: string) => inputs[k]?.value.trim() || null;
      if (!v('email') && !v('phone')) { error.textContent = this.t.needContact; return; }
      if (!consent.checked) { error.textContent = this.t.needConsent; return; }
      submit.disabled = true;
      error.textContent = '';
      try {
        const res = await this.fetch(`${this.o.apiUrl}/v1/widget/${encodeURIComponent(this.o.botId)}/lead`, {
          method: 'POST', credentials: 'omit', headers: { 'content-type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({ visitorId: this.s.visitorId, conversationId: this.s.conversationId, name: v('name'), email: v('email') ?? '',
            phone: v('phone'), company: v('company'), requirements: v('requirements'), consent: true }),
        });
        if (!res.ok) {
          const b = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
          error.textContent = b?.error?.message ?? this.t.offline;
          submit.disabled = false;
          return;
        }
        this.s.leadDone = true;
        this.s.messages.push({ role: 'assistant', text: this.t.thanks });
        this.save();
        this.renderMessages();
      } catch {
        error.textContent = this.t.offline;
        submit.disabled = false;
      }
    });
    return card;
  }

  destroy() { this.host.remove(); }
}

export async function mountWidget(o: MountOptions): Promise<ChatWidget> {
  const w = new ChatWidget(o);
  await w.start();
  return w;
}
