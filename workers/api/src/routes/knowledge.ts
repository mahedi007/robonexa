/**
 * Knowledge base management (dashboard). Writes go through the Worker so plan limits, the SSRF guard and file
 * conversion are enforced server-side; the dashboard reads status from these endpoints.
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { AppError } from '@robonexa/shared';
import type { AppEnv } from '../app';
import { requireUser } from '../middleware/core';
import { discoverSite } from '../lib/ingest/discover';
import { FetchRefused } from '../lib/ingest/fetch';
import { runIngestTick } from '../lib/ingest/processor';
import { checkPublicUrl, hostAllowed, normalizeUrl } from '../lib/ingest/url';
import type { BotAccess } from '../lib/ports';

export const knowledgeRoutes = new Hono<AppEnv>();
knowledgeRoutes.use('*', requireUser);

async function access(c: Context<AppEnv>, manage: boolean): Promise<BotAccess> {
  const botId = c.req.param('botId') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(botId)) throw new AppError('not_found', 'Chatbot not found');
  const a = await c.var.deps.knowledge.botAccess(botId, c.get('user').id);
  if (!a) throw new AppError('not_found', 'Chatbot not found');
  if (manage && (!(a.role === 'owner' || a.role === 'admin') || !a.org_active)) {
    throw new AppError('forbidden', 'Only workspace owners and admins can change the knowledge base.');
  }
  return a;
}

/** Start processing right away instead of waiting for the next minute's cron run. */
function kick(c: Context<AppEnv>) {
  const d = c.var.deps;
  const p = runIngestTick({ repo: d.ingest, ai: d.ai, fetcher: d.fetcher, blockedHosts: d.blockedHosts }, { docs: 2, embedBatches: 2, batchSize: 16 })
    .catch((e) => console.error(JSON.stringify({ level: 'error', where: 'ingest.kick', message: (e as Error).message })));
  try { c.executionCtx.waitUntil(p); } catch { /* tests: no execution context */ }
}

knowledgeRoutes.get('/:botId/knowledge', async (c) => {
  const a = await access(c, false);
  const k = c.var.deps.knowledge;
  const [capacity, sources, faqs] = await Promise.all([k.capacity(a.org_id), k.listSources(a.id), k.listFaqs(a.id)]);
  return c.json({ capacity, sources, faqs, canManage: (a.role === 'owner' || a.role === 'admin') && a.org_active });
});

knowledgeRoutes.get('/:botId/knowledge/:sourceId/documents', async (c) => {
  const a = await access(c, false);
  return c.json({ documents: await c.var.deps.knowledge.listDocuments(a.id, c.req.param('sourceId')) });
});

const WebsiteBody = z.object({ url: z.string().trim().min(4).max(2000), mode: z.enum(['single', 'site']) });

knowledgeRoutes.post('/:botId/knowledge/website', async (c) => {
  const a = await access(c, true);
  const body = WebsiteBody.parse(await c.req.json());
  const raw = /^https?:\/\//i.test(body.url) ? body.url : `https://${body.url}`;
  const check = checkPublicUrl(raw, c.var.deps.blockedHosts);
  if (!check.ok) throw new AppError('validation_failed', check.reason, { field: 'url' });
  const k = c.var.deps.knowledge;
  const domains = await c.var.deps.ingest.domainsForBot(a.id);
  const allowed = (h: string) => hostAllowed(h, domains);
  if (!allowed(check.url.hostname)) {
    throw new AppError('validation_failed', `Add ${check.url.hostname.replace(/^www\./, '')} under Install → Allowed websites first, so we know it's your site.`, { field: 'url' });
  }
  const cap = await k.capacity(a.org_id);
  const room = cap.pages_limit == null ? 200 : cap.pages_limit - cap.pages_used;
  if (room <= 0) throw new AppError('quota_exhausted', `Your plan's page limit (${cap.pages_limit}) is reached. Remove a website or pages first.`);
  let found;
  try {
    found = await discoverSite(c.var.deps.fetcher, check.url.toString(), body.mode, { blockedHosts: c.var.deps.blockedHosts, hostAllowed: allowed, maxUrls: Math.min(room, 200) });
  } catch (e) {
    if (e instanceof FetchRefused) throw new AppError('validation_failed', e.message, { field: 'url' });
    throw e;
  }
  const start = normalizeUrl(check.url.toString())!;
  const sourceId = await k.createWebSource(a.id, body.mode === 'site' ? 'website' : 'url', start, new URL(start).hostname + (body.mode === 'single' ? new URL(start).pathname : ''), {
    mode: body.mode, robots: found.robots ? { allow: found.robots.allow, disallow: found.robots.disallow } : null, used_sitemap: found.usedSitemap,
  }, c.get('user').id);
  const added = await c.var.deps.ingest.addWebDocuments(sourceId, found.urls, 0);
  kick(c);
  return c.json({ id: sourceId, pagesQueued: added, usedSitemap: found.usedSitemap, limitReached: found.urls.length >= room }, 201);
});

const FILE_TYPES: Record<string, { type: 'pdf' | 'docx' | 'txt'; mime: string; convert: boolean }> = {
  pdf: { type: 'pdf', mime: 'application/pdf', convert: true },
  docx: { type: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', convert: true },
  txt: { type: 'txt', mime: 'text/plain', convert: false },
  md: { type: 'txt', mime: 'text/markdown', convert: false },
};
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TEXT_CHARS = 500_000;

knowledgeRoutes.post('/:botId/knowledge/files', async (c) => {
  const a = await access(c, true);
  const form = await c.req.parseBody();
  const file = form.file;
  if (!(file instanceof File)) throw new AppError('validation_failed', 'Choose a file to upload.', { field: 'file' });
  if (file.size === 0) throw new AppError('validation_failed', 'The file is empty.', { field: 'file' });
  if (file.size > MAX_FILE_BYTES) throw new AppError('validation_failed', 'Files can be up to 5 MB.', { field: 'file' });
  const ext = (/\.([a-z0-9]+)$/i.exec(file.name)?.[1] ?? '').toLowerCase();
  const kind = FILE_TYPES[ext];
  if (!kind) throw new AppError('validation_failed', 'Upload a PDF, DOCX, TXT or MD file.', { field: 'file' });
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Magic bytes: PDF starts with %PDF, DOCX is a ZIP container.
  if (kind.type === 'pdf' && !(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) {
    throw new AppError('validation_failed', "This file doesn't look like a PDF.", { field: 'file' });
  }
  if (kind.type === 'docx' && !(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new AppError('validation_failed', "This file doesn't look like a Word document.", { field: 'file' });
  let markdown: string;
  if (kind.convert) {
    const conv = await c.var.deps.ai.toMarkdown(file.name, new Blob([bytes], { type: kind.mime }));
    if (!conv.ok) throw new AppError('validation_failed', `The file could not be read (${conv.error}). Scanned PDFs without text are not supported yet.`, { field: 'file' });
    markdown = conv.markdown;
  } else {
    markdown = new TextDecoder().decode(bytes);
  }
  markdown = markdown.trim().slice(0, MAX_TEXT_CHARS);
  if (markdown.replace(/\s/g, '').length < 20) throw new AppError('validation_failed', 'No readable text was found in this file.', { field: 'file' });
  const title = file.name.slice(0, 200);
  const id = await c.var.deps.knowledge.addDocumentSource(a.id, kind.type, title, markdown, file.size, c.get('user').id);
  kick(c);
  return c.json({ id }, 201);
});

const TextBody = z.object({ title: z.string().trim().min(1).max(200), content: z.string().trim().min(20).max(MAX_TEXT_CHARS) });

knowledgeRoutes.post('/:botId/knowledge/text', async (c) => {
  const a = await access(c, true);
  const body = TextBody.parse(await c.req.json());
  const id = await c.var.deps.knowledge.addDocumentSource(a.id, 'text', body.title, body.content, new TextEncoder().encode(body.content).byteLength, c.get('user').id);
  kick(c);
  return c.json({ id }, 201);
});

const FaqBody = z.object({ question: z.string().trim().min(3).max(500), answer: z.string().trim().min(1).max(4000) });

knowledgeRoutes.post('/:botId/knowledge/faqs', async (c) => {
  const a = await access(c, true);
  const body = FaqBody.parse(await c.req.json());
  const id = await c.var.deps.knowledge.saveFaq(a.id, null, body.question, body.answer);
  kick(c);
  return c.json({ id }, 201);
});

knowledgeRoutes.patch('/:botId/knowledge/faqs/:faqId', async (c) => {
  const a = await access(c, true);
  const body = FaqBody.parse(await c.req.json());
  const id = await c.var.deps.knowledge.saveFaq(a.id, c.req.param('faqId'), body.question, body.answer);
  kick(c);
  return c.json({ id });
});

knowledgeRoutes.delete('/:botId/knowledge/faqs/:faqId', async (c) => {
  const a = await access(c, true);
  if (!(await c.var.deps.knowledge.deleteFaq(a.id, c.req.param('faqId')))) throw new AppError('not_found', 'FAQ not found');
  return c.json({ ok: true });
});

knowledgeRoutes.post('/:botId/knowledge/:sourceId/refresh', async (c) => {
  const a = await access(c, true);
  const n = await c.var.deps.knowledge.requeueSource(a.id, c.req.param('sourceId'));
  if (n === null) throw new AppError('not_found', 'Source not found');
  kick(c);
  return c.json({ queued: n });
});

knowledgeRoutes.delete('/:botId/knowledge/:sourceId', async (c) => {
  const a = await access(c, true);
  if (!(await c.var.deps.knowledge.deleteSource(a.id, c.req.param('sourceId')))) throw new AppError('not_found', 'Source not found');
  await c.var.deps.platform.audit({ orgId: a.org_id, actorId: c.get('user').id, actorType: 'user', action: 'knowledge.source_deleted', targetType: 'knowledge_source', targetId: c.req.param('sourceId') });
  return c.json({ ok: true });
});
