/**
 * Turns the model's [S1]-style tags into a citations list and removes any link the model made up
 * (docs/ai-rag.md §4: links are allowed only if they match a cited source URL or the business's own domains).
 */
export interface SourceRef { title: string; url: string | null }
export interface Citation { n: number; title: string; url: string | null }

const MARKER = /\[\s*(S\d+(?:\s*,\s*S?\d+)*)\s*\]/gi;

function hostOf(url: string): string | null {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
}

function linkAllowed(url: string, sources: SourceRef[], allowedHosts: string[]): boolean {
  const clean = url.replace(/[).,;!?]+$/, '');
  if (sources.some((s) => s.url && s.url.replace(/\/$/, '') === clean.replace(/\/$/, ''))) return true;
  const host = hostOf(clean);
  if (!host) return false;
  return allowedHosts.some((h) => {
    const base = h.toLowerCase().replace(/^www\./, '');
    return host === base || host.endsWith(`.${base}`);
  });
}

export function finalizeAnswer(raw: string, sources: SourceRef[], allowedHosts: string[]): { text: string; citations: Citation[] } {
  const order: number[] = [];
  let text = raw.replace(MARKER, (_m, inner: string) => {
    for (const part of inner.split(',')) {
      const n = Number(part.trim().replace(/^S/i, ''));
      if (Number.isInteger(n) && n >= 1 && n <= sources.length && !order.includes(n)) order.push(n);
    }
    return '';
  });
  // Markdown links: keep the text, drop the link unless allowed.
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) =>
    linkAllowed(url, sources, allowedHosts) ? `${label} (${url})` : label);
  // Bare URLs.
  text = text.replace(/\(?\bhttps?:\/\/[^\s<>"')]+\)?/g, (m) => {
    const url = m.replace(/^\(/, '').replace(/\)$/, '');
    return linkAllowed(url, sources, allowedHosts) ? m : '';
  });
  text = text.replace(/[ \t]+([.,!?।:;])/gu, '$1').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

  const citations: Citation[] = [];
  const seen = new Set<string>();
  for (const n of order) {
    const s = sources[n - 1]!;
    const key = s.url ?? `title:${s.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    citations.push({ n: citations.length + 1, title: s.title || 'Source', url: s.url });
  }
  return { text, citations };
}
