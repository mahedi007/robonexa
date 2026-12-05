/**
 * HTML clean-up before Markdown conversion (docs/ai-rag.md §3.2), done with linear regex passes so it is cheap
 * on CPU and testable outside the Workers runtime. Keeps <main>/<article> when present; drops scripts, styles,
 * navigation, headers, footers, forms, cookie banners and hidden elements.
 */
export interface CleanedPage {
  html: string;
  title: string | null;
  canonical: string | null;
  links: string[];
  noindex: boolean;
}

const DROP_BLOCKS = ['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'canvas', 'nav', 'header', 'footer', 'aside', 'form', 'button', 'select', 'dialog'];

const decode = (s: string) => s
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)));

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? decode(m[2] ?? m[3] ?? m[4] ?? '') : null;
}

export function cleanHtml(input: string, pageUrl: string, maxLinks = 200): CleanedPage {
  let html = input.length > 1_500_000 ? input.slice(0, 1_500_000) : input;
  const head = /<head[\s\S]*?<\/head>/i.exec(html)?.[0] ?? html.slice(0, 20000);
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  const title = titleTag ? decode(titleTag.replace(/\s+/g, ' ').trim()).slice(0, 300) || null : null;
  let canonical: string | null = null;
  const canonTag = /<link\b[^>]*rel\s*=\s*["']?canonical["']?[^>]*>/i.exec(head)?.[0];
  if (canonTag) {
    const href = attr(canonTag, 'href');
    try { if (href) canonical = new URL(href, pageUrl).toString(); } catch { /* ignore */ }
  }
  const robotsMeta = /<meta\b[^>]*name\s*=\s*["']?robots["']?[^>]*>/i.exec(head)?.[0];
  const noindex = !!robotsMeta && /noindex/i.test(attr(robotsMeta, 'content') ?? '');

  // Links are collected from the whole page (nav links help discovery) before we strip navigation.
  const links: string[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*>/gi)) {
    if (links.length >= maxLinks) break;
    const href = attr(m[0], 'href');
    if (!href || href.startsWith('#') || /^(mailto|tel|javascript|data):/i.test(href)) continue;
    if (/\brel\s*=\s*["']?[^"'>]*nofollow/i.test(m[0])) continue;
    try {
      const abs = new URL(href, pageUrl);
      abs.hash = '';
      const s = abs.toString();
      if (!seen.has(s)) { seen.add(s); links.push(s); }
    } catch { /* ignore */ }
  }

  html = html.replace(/<!--[\s\S]*?-->/g, '');
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1] ?? /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html)?.[1];
  let body = main ?? /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  for (const tag of DROP_BLOCKS) body = body.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi'), ' ');
  // Elements marked hidden, and common cookie/consent banners (single level; nested same-tag content may remain).
  body = body.replace(/<(div|section|span|p|ul)\b[^>]*(aria-hidden\s*=\s*["']true["']|\shidden(\s|>|=)|style\s*=\s*["'][^"']*display\s*:\s*none)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  body = body.replace(/<(div|section)\b[^>]*(id|class)\s*=\s*["'][^"']*(cookie|consent|gdpr|newsletter-popup|modal)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi, ' ');
  body = body.replace(/<(script|style)\b[^>]*\/>/gi, '');
  const out = `<!doctype html><html><head><meta charset="utf-8">${title ? `<title>${title.replace(/</g, '&lt;')}</title>` : ''}</head><body>${body}</body></html>`;
  return { html: out, title, canonical, links, noindex };
}

/** Plain-text fallback when Markdown conversion is unavailable. */
export function htmlToText(html: string): string {
  return decode(html
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, '\n')
    .replace(/<h([1-6])\b[^>]*>/gi, (_m, n: string) => `\n${'#'.repeat(Number(n))} `)
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim();
}

/** Sitemap / sitemap index: <loc> values. */
export function parseSitemap(xml: string): { urls: string[]; sitemaps: string[] } {
  const isIndex = /<sitemapindex\b/i.test(xml);
  const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decode(m[1]!.trim()));
  return isIndex ? { urls: [], sitemaps: locs } : { urls: locs, sitemaps: [] };
}
