import { describe, expect, it } from 'vitest';
import { checkPublicUrl, hostAllowed, isCrawlable, normalizeUrl } from '../src/lib/ingest/url';
import { isAllowedByRobots, parseRobots } from '../src/lib/ingest/robots';
import { cleanHtml, htmlToText, parseSitemap } from '../src/lib/ingest/html';
import { FetchRefused, safeFetch } from '../src/lib/ingest/fetch';
import { discoverSite } from '../src/lib/ingest/discover';
import { runIngestTick } from '../src/lib/ingest/processor';
import type { AiPort, ClaimedDocument, IngestRepo } from '../src/lib/ports';
import { site } from './helpers';

describe('URL safety', () => {
  it.each([
    'ftp://shop.com/x', 'http://127.0.0.1/', 'http://10.0.0.5/admin', 'http://[::1]/', 'http://localhost/', 'https://user:pw@shop.com/',
    'https://shop.com:8443/', 'https://printer.internal/', 'https://intranet/', 'not a url', 'https://proj.supabase.co/rest/v1/',
  ])('refuses %s', (u) => expect(checkPublicUrl(u, ['proj.supabase.co']).ok).toBe(false));
  it('accepts normal public pages', () => expect(checkPublicUrl('https://www.shop.com/about?x=1').ok).toBe(true));
  it('normalizes URLs for de-duplication', () => {
    expect(normalizeUrl('HTTPS://Shop.com:443/p?utm_source=fb&b=2&a=1#reviews')).toBe('https://shop.com/p?a=1&b=2');
    expect(normalizeUrl('/about', 'https://shop.com/x/y')).toBe('https://shop.com/about');
    expect(normalizeUrl('mailto:a@b.c')).toBeNull();
  });
  it('matches allowed websites like the widget does', () => {
    const d = [{ hostname: 'shop.com', allow_subdomains: false }, { hostname: 'brand.com', allow_subdomains: true }];
    expect(hostAllowed('www.shop.com', d)).toBe(true);
    expect(hostAllowed('blog.shop.com', d)).toBe(false);
    expect(hostAllowed('help.brand.com', d)).toBe(true);
    expect(hostAllowed('shop.com.evil.net', d)).toBe(false);
  });
  it('skips carts, logins and binary files', () => {
    expect(isCrawlable('https://shop.com/cart')).toBe(false);
    expect(isCrawlable('https://shop.com/my-account/orders')).toBe(false);
    expect(isCrawlable('https://shop.com/logo.png')).toBe(false);
    expect(isCrawlable('https://shop.com/shipping-policy')).toBe(true);
  });
});

describe('robots.txt', () => {
  const txt = `
User-agent: Googlebot
Disallow: /

User-agent: *
Disallow: /private/
Disallow: /*.pdf$
Allow: /private/press
Sitemap: https://shop.com/sitemap.xml
`;
  it('applies the * group with longest-match precedence', () => {
    const r = parseRobots(txt);
    expect(r.sitemaps).toEqual(['https://shop.com/sitemap.xml']);
    expect(isAllowedByRobots('https://shop.com/about', r)).toBe(true);
    expect(isAllowedByRobots('https://shop.com/private/x', r)).toBe(false);
    expect(isAllowedByRobots('https://shop.com/private/press', r)).toBe(true);
    expect(isAllowedByRobots('https://shop.com/files/a.pdf', r)).toBe(false);
  });
  it('uses a group addressed to our crawler when present', () => {
    const r = parseRobots('User-agent: AIWebsiteAssistantBot\nDisallow: /\n\nUser-agent: *\nDisallow:');
    expect(isAllowedByRobots('https://shop.com/', r)).toBe(false);
  });
});

describe('HTML clean-up', () => {
  const html = `<!doctype html><html><head><title>Shipping &amp; Delivery | Shop</title>
    <link rel="canonical" href="/shipping"></head><body>
    <header><nav><a href="/">Home</a><a href="/cart">Cart</a><a href="mailto:x@y.z">Mail</a></nav></header>
    <main><h1>Delivery</h1><p>Inside Dhaka: 60 taka.</p><script>alert(1)</script>
      <div class="cookie-banner">We use cookies</div><a href="/returns" rel="nofollow">Returns</a><a href="/faq#q1">FAQ</a></main>
    <footer>© Shop</footer></body></html>`;
  it('keeps the main content and drops chrome, scripts and banners', () => {
    const p = cleanHtml(html, 'https://shop.com/delivery');
    expect(p.title).toBe('Shipping & Delivery | Shop');
    expect(p.canonical).toBe('https://shop.com/shipping');
    expect(p.html).toContain('Inside Dhaka: 60 taka.');
    for (const gone of ['alert(1)', 'We use cookies', '© Shop', 'Cart']) expect(p.html).not.toContain(gone);
    expect(p.links).toEqual(['https://shop.com/', 'https://shop.com/cart', 'https://shop.com/faq']);
    expect(p.noindex).toBe(false);
  });
  it('detects noindex and converts to text as a fallback', () => {
    expect(cleanHtml('<head><meta name="robots" content="noindex,follow"></head><body>x</body>', 'https://a.com/').noindex).toBe(true);
    expect(htmlToText('<h2>Price</h2><ul><li>Shirt 500</li></ul>')).toBe('## Price\n- Shirt 500');
  });
  it('reads sitemaps and sitemap indexes', () => {
    expect(parseSitemap('<urlset><url><loc>https://shop.com/a</loc></url><url><loc><![CDATA[https://shop.com/b?x=1&amp;y=2]]></loc></url></urlset>'))
      .toEqual({ urls: ['https://shop.com/a', 'https://shop.com/b?x=1&y=2'], sitemaps: [] });
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://shop.com/s1.xml</loc></sitemap></sitemapindex>').sitemaps).toEqual(['https://shop.com/s1.xml']);
  });
});

describe('safeFetch', () => {
  it('re-checks every redirect hop', async () => {
    const f = site({ 'https://shop.com/go': { status: 302, location: 'http://169.254.169.254/latest', body: '' } });
    await expect(safeFetch(f, 'https://shop.com/go', { maxBytes: 1000 })).rejects.toBeInstanceOf(FetchRefused);
    const offsite = site({ 'https://shop.com/go': { status: 301, location: 'https://other.com/', body: '' } });
    await expect(safeFetch(offsite, 'https://shop.com/go', { maxBytes: 1000, hostAllowed: (h) => h === 'shop.com' })).rejects.toThrow(/allowed list/);
  });
  it('follows allowed redirects and caps the size', async () => {
    const f = site({
      'https://shop.com/old': { status: 301, location: '/new', body: '' },
      'https://shop.com/new': { body: 'x'.repeat(5000) },
    });
    const r = await safeFetch(f, 'https://shop.com/old', { maxBytes: 1000 });
    expect(r.url).toBe('https://shop.com/new');
    expect(r.body.byteLength).toBe(1000);
    expect(r.truncated).toBe(true);
  });
});

describe('discoverSite', () => {
  const allowed = (h: string) => h === 'shop.com' || h === 'www.shop.com';
  it('uses robots.txt sitemaps, keeps same-site crawlable pages, start page first', async () => {
    const f = site({
      'https://shop.com/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /private\nSitemap: https://shop.com/sm-index.xml' },
      'https://shop.com/sm-index.xml': { type: 'application/xml', body: '<sitemapindex><sitemap><loc>https://shop.com/sm1.xml</loc></sitemap><sitemap><loc>https://evil.com/x.xml</loc></sitemap></sitemapindex>' },
      'https://shop.com/sm1.xml': { type: 'application/xml', body: '<urlset>' + ['/', '/products/shirts/blue-shirt', '/shipping', '/private/x', '/cart', 'https://other.com/p']
        .map((p) => `<url><loc>${p.startsWith('http') ? p : `https://shop.com${p}`}</loc></url>`).join('') + '</urlset>' },
    });
    const d = await discoverSite(f, 'https://shop.com/', 'site', { blockedHosts: [], hostAllowed: allowed, maxUrls: 20 });
    expect(d.usedSitemap).toBe(true);
    expect(d.urls).toEqual(['https://shop.com/', 'https://shop.com/shipping', 'https://shop.com/products/shirts/blue-shirt']);
    expect(d.robots?.disallow).toEqual(['/private']);
  });
  it('falls back to the start page and refuses pages robots.txt blocks', async () => {
    const none = await discoverSite(site({}), 'https://shop.com/about', 'site', { blockedHosts: [], hostAllowed: allowed, maxUrls: 5 });
    expect(none).toMatchObject({ urls: ['https://shop.com/about'], usedSitemap: false, robots: null });
    const blocked = site({ 'https://shop.com/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /' } });
    await expect(discoverSite(blocked, 'https://shop.com/about', 'single', { blockedHosts: [], hostAllowed: allowed, maxUrls: 5 })).rejects.toThrow(/robots/);
  });
});

function ingestFakes(docs: ClaimedDocument[], opts: { aiEnabled?: boolean; chunks?: { id: number; content: string; heading_path: string; title: string }[] } = {}) {
  const calls = { saved: [] as unknown[], marked: [] as unknown[], added: [] as unknown[], embeddings: [] as { id: number; embedding: string }[][], neurons: [] as number[], embedTexts: [] as string[][], md: [] as string[] };
  let chunkQueue = opts.chunks ?? [];
  const repo: IngestRepo = {
    aiStatus: async () => ({ enabled: opts.aiEnabled ?? true, settings: {} }),
    claimDocuments: async () => docs,
    saveChunks: async (id, d) => { calls.saved.push({ id, ...d }); return d.chunks.length; },
    markDocument: async (...a) => { calls.marked.push(a); },
    addWebDocuments: async (...a) => { calls.added.push(a); return 1; },
    domainsForBot: async () => [{ hostname: 'shop.com', allow_subdomains: false }],
    claimChunks: async () => { const c = chunkQueue; chunkQueue = []; return c; },
    saveEmbeddings: async (items) => { calls.embeddings.push(items); return items.length; },
    recordNeurons: async (n) => { calls.neurons.push(n); },
  };
  const ai: AiPort = {
    embed: async (t) => { calls.embedTexts.push(t); return t.map(() => Array.from({ length: 768 }, () => 0.5)); },
    chat: async () => ({}),
    toMarkdown: async (name) => { calls.md.push(name); return { ok: true, markdown: '# Delivery\n\nInside Dhaka: 60 taka. Outside Dhaka: 120 taka.' }; },
  };
  return { repo, ai, calls };
}

const doc = (over: Partial<ClaimedDocument> = {}): ClaimedDocument => ({
  id: 'doc-1', org_id: 'o', bot_id: 'b', source_id: 'src', url: 'https://shop.com/delivery', title: null, depth: 0,
  content_hash: null, raw_markdown: null, attempts: 1, source_type: 'website', source_title: 'shop.com', source_url: 'https://shop.com/',
  source_settings: { robots: { allow: [], disallow: ['/private'] } }, ...over,
});

describe('runIngestTick', () => {
  const page = site({ 'https://shop.com/delivery': { body: '<title>Delivery</title><main><p>Inside Dhaka 60 taka</p><a href="/returns">Returns</a><a href="/private/x">x</a><a href="https://other.com/">o</a><a href="/cart">c</a></main>' } });

  it('embeds waiting chunks first (512-d, document prompt) and records the cost', async () => {
    const f = ingestFakes([], { chunks: [{ id: 7, content: 'Delivery 60 taka', heading_path: 'Delivery', title: 'Policies' }] });
    const r = await runIngestTick({ repo: f.repo, ai: f.ai, fetcher: page, blockedHosts: [] });
    expect(r.embedded).toBe(1);
    expect(f.calls.embedTexts[0]![0]).toBe('title: Policies | text: Delivery\nDelivery 60 taka');
    expect(f.calls.embeddings[0]![0]!.embedding.split(',')).toHaveLength(512);
    expect(f.calls.neurons[0]).toBeGreaterThan(0);
  });

  it('fetches a page, converts it, chunks it and discovers same-site links', async () => {
    const f = ingestFakes([doc()]);
    const r = await runIngestTick({ repo: f.repo, ai: f.ai, fetcher: page, blockedHosts: [] });
    expect(r.documents).toBe(1);
    expect(f.calls.md).toEqual(['page.html']);
    const saved = f.calls.saved[0] as { title: string; lang: string; chunks: { content: string }[]; http: number };
    expect(saved).toMatchObject({ title: 'Delivery', http: 200 });
    expect(['en', 'bn-Latn', 'mixed']).toContain(saved.lang);
    expect(saved.chunks[0]!.content).toContain('60 taka');
    expect(f.calls.added).toEqual([['src', ['https://shop.com/returns'], 1]]);
  });

  it('skips unchanged content, robots-blocked pages and reports HTTP errors', async () => {
    const md = '# Delivery\n\nInside Dhaka: 60 taka. Outside Dhaka: 120 taka.';
    const { contentHash } = await import('@robonexa/ai-engine');
    const same = ingestFakes([doc({ content_hash: await contentHash(`Delivery\n${md}`) })]);
    await runIngestTick({ repo: same.repo, ai: same.ai, fetcher: page, blockedHosts: [] });
    expect(same.calls.saved).toHaveLength(0);
    expect(same.calls.marked[0]).toEqual(['doc-1', 'ready', null, 200]);

    const blocked = ingestFakes([doc({ url: 'https://shop.com/private/p' })]);
    await runIngestTick({ repo: blocked.repo, ai: blocked.ai, fetcher: page, blockedHosts: [] });
    expect((blocked.calls.marked[0] as unknown[]).slice(0, 2)).toEqual(['doc-1', 'skipped']);

    const missing = ingestFakes([doc({ url: 'https://shop.com/gone' })]);
    await runIngestTick({ repo: missing.repo, ai: missing.ai, fetcher: page, blockedHosts: [] });
    expect(missing.calls.marked[0]).toEqual(['doc-1', 'error', 'The page returned HTTP 404', 404]);
  });

  it('uses stored text for uploads and FAQs without fetching', async () => {
    const f = ingestFakes([doc({ url: null, raw_markdown: '## Delivery charge koto?\n\nDhaka-r bhitore 60 taka.', source_type: 'faq', title: 'Delivery charge koto?' })]);
    await runIngestTick({ repo: f.repo, ai: f.ai, fetcher: async () => { throw new Error('should not fetch'); }, blockedHosts: [] });
    const saved = f.calls.saved[0] as { chunks: { heading_path: string; lang: string }[] };
    expect(saved.chunks[0]!.heading_path).toBe('Delivery charge koto?');
  });

  it('still chunks documents when AI is off (embedding waits)', async () => {
    const f = ingestFakes([doc()], { aiEnabled: false, chunks: [{ id: 1, content: 'x', heading_path: '', title: '' }] });
    const r = await runIngestTick({ repo: f.repo, ai: f.ai, fetcher: page, blockedHosts: [] });
    expect(r).toMatchObject({ aiEnabled: false, embedded: 0, documents: 1 });
    expect(f.calls.embedTexts).toHaveLength(0);
  });

  it('retries temporary failures and gives up on refusals', async () => {
    const flaky = ingestFakes([doc()]);
    await runIngestTick({ repo: flaky.repo, ai: flaky.ai, fetcher: async () => { throw new TypeError('network'); }, blockedHosts: [] });
    expect((flaky.calls.marked[0] as unknown[]).slice(0, 2)).toEqual(['doc-1', 'pending']);
    const refused = ingestFakes([doc({ url: 'https://shop.com/r' })]);
    await runIngestTick({ repo: refused.repo, ai: refused.ai, fetcher: site({ 'https://shop.com/r': { status: 302, location: 'http://10.0.0.1/', body: '' } }), blockedHosts: [] });
    expect((refused.calls.marked[0] as unknown[]).slice(0, 2)).toEqual(['doc-1', 'error']);
  });
});
