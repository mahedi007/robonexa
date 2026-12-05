/**
 * Ingestion worker, run every minute by the Cron Trigger and right after a source is added.
 * Each run does a small, bounded amount of work so it stays inside the Workers Free limits
 * (10 ms CPU, 50 subrequests per invocation): first embeds waiting chunks, then processes a couple of documents.
 */
import { chunkMarkdown, contentHash, detectLanguage, embedDocPrefix, MODELS, neuronsFor, approxTokens, toVectorText } from '@robonexa/ai-engine';
import type { AiPort, IngestRepo, ClaimedDocument } from '../ports';
import { cleanHtml, htmlToText } from './html';
import { decodeText, FetchRefused, safeFetch } from './fetch';
import { isAllowedByRobots, type RobotsRules } from './robots';
import { hostAllowed, isCrawlable, normalizeUrl, type AllowedDomain } from './url';

export interface IngestDeps {
  repo: IngestRepo;
  ai: AiPort;
  fetcher: typeof fetch;
  blockedHosts: string[];
}

export interface IngestBudget { docs: number; embedBatches: number; batchSize: number }
export interface IngestReport { embedded: number; documents: number; errors: string[]; aiEnabled: boolean }

const MAX_PAGE_BYTES = 2_000_000;
const MAX_CHUNKS_PER_DOC = 300;
const MAX_DEPTH = 2;

export async function runIngestTick(d: IngestDeps, budget: IngestBudget = { docs: 2, embedBatches: 2, batchSize: 16 }): Promise<IngestReport> {
  const report: IngestReport = { embedded: 0, documents: 0, errors: [], aiEnabled: false };
  const status = await d.repo.aiStatus();
  report.aiEnabled = status.enabled;

  if (status.enabled) {
    for (let i = 0; i < budget.embedBatches; i++) {
      const chunks = await d.repo.claimChunks(budget.batchSize);
      if (!chunks.length) break;
      const texts = chunks.map((c) => embedDocPrefix(c.title) + (c.heading_path ? `${c.heading_path}\n` : '') + c.content);
      try {
        const vectors = await d.ai.embed(texts);
        await d.repo.saveEmbeddings(chunks.map((c, j) => ({ id: c.id, embedding: toVectorText(vectors[j]!) })), MODELS.embedding);
        await d.repo.recordNeurons(neuronsFor(MODELS.embedding, texts.reduce((n, t) => n + approxTokens(t), 0), 0));
        report.embedded += chunks.length;
      } catch (e) {
        report.errors.push(`embed: ${(e as Error).message}`);
        break; // leases expire after 3 minutes and the chunks are retried
      }
    }
  }

  const docs = await d.repo.claimDocuments(budget.docs);
  const domainCache = new Map<string, AllowedDomain[]>();
  for (const doc of docs) {
    try {
      await processDocument(d, doc, domainCache);
      report.documents++;
    } catch (e) {
      const msg = e instanceof FetchRefused ? e.message : `Could not process: ${(e as Error).message}`.slice(0, 300);
      report.errors.push(`${doc.id}: ${msg}`);
      // Refusals are permanent; other failures are retried (claim gives up after 3 attempts).
      await d.repo.markDocument(doc.id, e instanceof FetchRefused || doc.attempts >= 3 ? 'error' : 'pending', msg, null);
    }
  }
  return report;
}

async function processDocument(d: IngestDeps, doc: ClaimedDocument, domainCache: Map<string, AllowedDomain[]>): Promise<void> {
  let markdown: string;
  let title = doc.title ?? doc.source_title ?? '';
  let url: string | null = doc.url;
  let http: number | null = null;

  if (doc.raw_markdown != null) {
    markdown = doc.raw_markdown;
  } else {
    if (!doc.url) throw new FetchRefused('Missing address.');
    let domains = domainCache.get(doc.bot_id);
    if (!domains) { domains = await d.repo.domainsForBot(doc.bot_id); domainCache.set(doc.bot_id, domains); }
    const allowed = (host: string) => hostAllowed(host, domains!);
    const robots = (doc.source_settings?.robots ?? null) as RobotsRules | null;
    if (!isAllowedByRobots(doc.url, robots)) {
      await d.repo.markDocument(doc.id, 'skipped', 'Blocked by the website’s robots.txt', null);
      return;
    }
    const res = await safeFetch(d.fetcher, doc.url, { maxBytes: MAX_PAGE_BYTES, blockedHosts: d.blockedHosts, hostAllowed: allowed });
    http = res.status;
    url = res.url;
    if (res.status >= 400) {
      await d.repo.markDocument(doc.id, 'error', `The page returned HTTP ${res.status}`, res.status);
      return;
    }
    if (res.contentType.includes('html')) {
      const page = cleanHtml(decodeText(res.body, res.contentType), res.url);
      if (page.noindex) { await d.repo.markDocument(doc.id, 'skipped', 'The page asks not to be indexed (noindex)', res.status); return; }
      title = page.title ?? title;
      if (doc.source_type === 'website' && doc.depth < MAX_DEPTH) {
        const next = [...new Set(page.links
          .map((l) => normalizeUrl(l))
          .filter((l): l is string => !!l && isCrawlable(l) && allowed(new URL(l).hostname) && isAllowedByRobots(l, robots)))]
          .slice(0, 60);
        if (next.length) await d.repo.addWebDocuments(doc.source_id, next, doc.depth + 1);
      }
      const conv = await d.ai.toMarkdown('page.html', new Blob([page.html], { type: 'text/html' }));
      markdown = conv.ok ? conv.markdown : htmlToText(page.html);
    } else if (res.contentType.includes('pdf')) {
      const conv = await d.ai.toMarkdown('document.pdf', new Blob([res.body], { type: 'application/pdf' }));
      if (!conv.ok) throw new FetchRefused(`The PDF could not be read: ${conv.error}`.slice(0, 200));
      markdown = conv.markdown;
    } else if (res.contentType.startsWith('text/plain')) {
      markdown = decodeText(res.body, res.contentType);
    } else {
      await d.repo.markDocument(doc.id, 'skipped', `Unsupported content type (${res.contentType.split(';')[0] || 'unknown'})`, res.status);
      return;
    }
  }

  const hash = await contentHash(`${title}\n${markdown}`);
  if (hash === doc.content_hash) {
    await d.repo.markDocument(doc.id, 'ready', null, http); // unchanged: keep existing chunks and embeddings
    return;
  }
  const chunks = chunkMarkdown(markdown).slice(0, MAX_CHUNKS_PER_DOC);
  const lang = detectLanguage(markdown.slice(0, 4000)).lang;
  await d.repo.saveChunks(doc.id, {
    title: title.slice(0, 300), url, lang, hash, http,
    chunks: chunks.map((c) => ({ content: c.content, heading_path: c.headingPath, token_count: c.tokens, lang: detectLanguage(c.content.slice(0, 600)).lang })),
  });
}
