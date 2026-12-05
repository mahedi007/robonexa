/**
 * Finds the pages of a website when a source is added: robots.txt → sitemap(s) → same-site URLs.
 * Without a sitemap the crawler starts from the given page and follows links (depth ≤ 2) during processing.
 */
import { parseSitemap } from './html';
import { decodeText, FetchRefused, safeFetch } from './fetch';
import { isAllowedByRobots, parseRobots, type RobotsRules } from './robots';
import { isCrawlable, normalizeUrl } from './url';

export interface Discovery { robots: RobotsRules | null; urls: string[]; usedSitemap: boolean }

export async function discoverSite(
  fetcher: typeof fetch, startUrl: string, mode: 'single' | 'site',
  o: { blockedHosts: string[]; hostAllowed: (host: string) => boolean; maxUrls: number },
): Promise<Discovery> {
  const start = normalizeUrl(startUrl)!;
  const origin = new URL(start).origin;
  let robots: RobotsRules | null = null;
  try {
    const r = await safeFetch(fetcher, `${origin}/robots.txt`, { maxBytes: 200_000, accept: 'text/plain', blockedHosts: o.blockedHosts, hostAllowed: o.hostAllowed, timeoutMs: 6000 });
    if (r.status === 200 && !r.contentType.includes('html')) robots = parseRobots(decodeText(r.body, r.contentType));
  } catch (e) {
    if (e instanceof FetchRefused) throw e;
    robots = null; // no robots.txt or unreachable: crawl politely without one
  }
  if (!isAllowedByRobots(start, robots)) throw new FetchRefused("The website's robots.txt does not allow this page to be read.");
  if (mode === 'single') return { robots, urls: [start], usedSitemap: false };

  const queue = (robots?.sitemaps ?? []).filter((s) => { try { return o.hostAllowed(new URL(s).hostname); } catch { return false; } });
  if (!queue.length) queue.push(`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`);
  const found = new Set<string>();
  let fetched = 0;
  while (queue.length && fetched < 4 && found.size < o.maxUrls * 3) {
    const sm = queue.shift()!;
    fetched++;
    try {
      const r = await safeFetch(fetcher, sm, { maxBytes: 3_000_000, accept: 'application/xml,text/xml', blockedHosts: o.blockedHosts, hostAllowed: o.hostAllowed, timeoutMs: 8000 });
      if (r.status !== 200) continue;
      const parsed = parseSitemap(decodeText(r.body, r.contentType));
      queue.push(...parsed.sitemaps.filter((s) => { try { return o.hostAllowed(new URL(s).hostname); } catch { return false; } }).slice(0, 5));
      for (const u of parsed.urls) {
        const n = normalizeUrl(u);
        if (n && o.hostAllowed(new URL(n).hostname) && isCrawlable(n) && isAllowedByRobots(n, robots)) found.add(n);
      }
    } catch { /* try the next sitemap */ }
  }
  if (!found.size) return { robots, urls: [start], usedSitemap: false };
  // Start page first, then the shallowest paths (home, category and policy pages usually carry the most answers).
  const depth = (u: string) => new URL(u).pathname.split('/').filter(Boolean).length;
  const urls = [start, ...[...found].filter((u) => u !== start).sort((a, b) => depth(a) - depth(b) || a.length - b.length)].slice(0, o.maxUrls);
  return { robots, urls, usedSitemap: true };
}
