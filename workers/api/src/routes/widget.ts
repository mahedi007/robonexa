/**
 * Public widget API (called from customers' websites). No login: access is limited by the bot's allowed websites,
 * rate limits, and the plan/platform AI budget. POST bodies are sent as text/plain JSON so browsers don't need a
 * CORS preflight (one less request per message).
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { AppError } from '@robonexa/shared';
import type { AppEnv } from '../app';
import { chatTurn } from '../lib/chat';
import { sha256Hex } from '../lib/http';
import { hostAllowed } from '../lib/ingest/url';
import type { WidgetBot } from '../lib/ports';
import { clientKey } from '../middleware/core';

export const widgetRoutes = new Hono<AppEnv>();

function dashboardOrigins(c: Context<AppEnv>): string[] {
  return c.env.DASHBOARD_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
}

/** Decides whether this page may use the bot. Dashboard origins are always allowed (owner preview). */
export function checkOrigin(origin: string | undefined, bot: WidgetBot, dashboard: string[]): { ok: boolean; preview: boolean; domainId?: string; reason?: string } {
  if (!origin) return { ok: false, preview: false, reason: 'missing_origin' };
  if (dashboard.includes(origin)) return { ok: true, preview: true };
  let host: string;
  try { host = new URL(origin).hostname.toLowerCase(); } catch { return { ok: false, preview: false, reason: 'bad_origin' }; }
  if ((host === 'localhost' || host === '127.0.0.1') && bot.test_mode) return { ok: true, preview: true };
  const domain = bot.domains.find((d) => hostAllowed(host, [d]));
  if (!domain) return { ok: false, preview: false, reason: 'domain_not_allowed' };
  return { ok: true, preview: false, domainId: domain.first_seen_at ? undefined : domain.id };
}

async function loadBot(c: Context<AppEnv>): Promise<{ bot: WidgetBot; preview: boolean }> {
  const publicId = c.req.param('publicId') ?? '';
  if (!/^bot_[A-Za-z0-9]{6,40}$/.test(publicId)) throw new AppError('not_found', 'Chatbot not found');
  const bot = await c.var.deps.widget.bot(publicId);
  if (!bot) throw new AppError('not_found', 'Chatbot not found');
  const origin = c.req.header('origin');
  const check = checkOrigin(origin, bot, dashboardOrigins(c));
  if (!check.ok) throw new AppError('forbidden', 'This website is not allowed to use this chatbot. Add it under Install → Allowed websites.', { reason: check.reason });
  if (!check.preview && (!bot.is_active || !bot.org_active)) throw new AppError('forbidden', 'This chatbot is switched off.', { reason: 'inactive' });
  c.header('access-control-allow-origin', origin!);
  c.header('vary', 'origin');
  if (check.domainId) {
    const id = check.domainId;
    const p = c.var.deps.widget.markDomainSeen(id).catch(() => {});
    try { c.executionCtx.waitUntil(p); } catch { await p; }
  }
  return { bot, preview: check.preview };
}

// Errors from these routes must also carry CORS headers, so the widget can show a friendly message.
widgetRoutes.use('*', async (c, next) => {
  if (c.req.method === 'OPTIONS') {
    return c.body(null, 204, {
      'access-control-allow-origin': c.req.header('origin') ?? '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400',
      vary: 'origin',
    });
  }
  await next();
  const origin = c.req.header('origin');
  if (origin && !c.res.headers.get('access-control-allow-origin') && c.res.status >= 400) {
    c.res.headers.set('access-control-allow-origin', origin);
    c.res.headers.set('vary', 'origin');
  }
});

async function jsonBody(c: Context<AppEnv>): Promise<unknown> {
  const text = await c.req.text();
  if (text.length > 20_000) throw new AppError('validation_failed', 'Message too long');
  try { return JSON.parse(text); } catch { throw new AppError('validation_failed', 'Invalid JSON'); }
}

widgetRoutes.get('/:publicId/config', async (c) => {
  const { bot, preview } = await loadBot(c);
  const a = (bot.appearance ?? {}) as Record<string, unknown>;
  c.header('cache-control', 'private, max-age=60');
  return c.json({
    bot: { id: bot.public_id, name: bot.name, welcome: bot.welcome_message, languages: bot.languages },
    appearance: {
      brandColor: a.brand_color ?? '#2563eb', headerColor: a.header_color ?? '#111827', textColor: a.text_color ?? '#ffffff',
      position: a.position ?? 'bottom-right', buttonStyle: a.button_style ?? 'circle', radius: a.radius ?? 12,
      theme: a.theme ?? 'auto', intro: a.intro_message ?? null, suggestedQuestions: a.suggested_questions ?? [],
    },
    lead: bot.lead ? { mode: bot.lead.mode, afterMessages: bot.lead.after_n_messages, fields: bot.lead.fields, consentText: bot.lead.consent_text } : null,
    offerContact: bot.fallback_behavior?.offer_contact !== false,
    preview, testMode: bot.test_mode,
  });
});

const ChatBody = z.object({
  visitorId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  conversationId: z.string().uuid().nullish(),
  message: z.string().trim().min(1).max(1000),
  pageUrl: z.string().url().max(2000).nullish(),
});

widgetRoutes.post('/:publicId/chat', async (c) => {
  const { bot } = await loadBot(c);
  const body = ChatBody.parse(await jsonBody(c));
  const limiter = c.var.deps.limiter;
  if (!(await limiter.hit(`w:ip:${await sha256Hex(clientKey(c))}`, 20, 60)) || !(await limiter.hit(`w:bot:${bot.id}`, 120, 60))) {
    throw new AppError('rate_limited', 'Too many messages. Please wait a moment.');
  }
  const visitorHash = await sha256Hex(`${bot.id}:${body.visitorId}`);
  const reply = await chatTurn(c.var.deps.widget, c.var.deps.ai, bot, {
    message: body.message, conversationId: body.conversationId ?? null, pageUrl: body.pageUrl ?? null,
  }, visitorHash);
  return c.json(reply);
});

const LeadBody = z.object({
  visitorId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  conversationId: z.string().uuid().nullish(),
  name: z.string().trim().max(120).nullish(),
  email: z.string().trim().max(254).email().nullish().or(z.literal('')),
  phone: z.string().trim().max(40).regex(/^[0-9+()\-\s]*$/).nullish(),
  company: z.string().trim().max(160).nullish(),
  requirements: z.string().trim().max(4000).nullish(),
  consent: z.literal(true),
});

widgetRoutes.post('/:publicId/lead', async (c) => {
  const { bot } = await loadBot(c);
  const raw = await jsonBody(c);
  if ((raw as { consent?: unknown })?.consent !== true) throw new AppError('validation_failed', 'Please tick the consent box to send your details.', { field: 'consent' });
  const body = LeadBody.parse(raw);
  if (!body.email && !body.phone) throw new AppError('validation_failed', 'Please enter an email address or a phone number.', { field: 'email' });
  if (!(await c.var.deps.limiter.hit(`w:lead:${await sha256Hex(clientKey(c))}`, 5, 3600))) {
    throw new AppError('rate_limited', 'Too many submissions. Please try again later.');
  }
  const id = await c.var.deps.widget.createLead({
    botId: bot.id, visitorHash: await sha256Hex(`${bot.id}:${body.visitorId}`), conversationId: body.conversationId ?? null,
    name: body.name ?? null, email: body.email || null, phone: body.phone ?? null, company: body.company ?? null,
    requirements: body.requirements ?? null, consent: true,
  });
  return c.json({ ok: true, id }, 201);
});
