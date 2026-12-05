/**
 * URL safety for the crawler (SSRF guard) and URL normalization.
 * Workers can't reach private networks, but we still refuse anything that isn't a plain public web address,
 * and we only crawl sites the bot owner listed under "Allowed websites".
 */
export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

const BLOCKED_SUFFIXES = ['.local', '.localhost', '.internal', '.intranet', '.lan', '.home', '.corp', '.test', '.invalid', '.example', '.onion', '.arpa'];

export function checkPublicUrl(input: string, blockedHosts: string[] = []): UrlCheck {
  let url: URL;
  try { url = new URL(input.trim()); } catch { return { ok: false, reason: "That doesn't look like a web address." }; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, reason: 'Only http and https addresses can be added.' };
  if (url.username || url.password) return { ok: false, reason: 'Addresses with a username or password are not allowed.' };
  if (url.port && url.port !== '80' && url.port !== '443') return { ok: false, reason: 'Only standard web ports (80/443) are allowed.' };
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || host === 'localhost') return { ok: false, reason: 'Use a public website address.' };
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[') || host.includes(':')) {
    return { ok: false, reason: 'Use a domain name, not an IP address.' };
  }
  if (BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return { ok: false, reason: 'Use a public website address.' };
  if (blockedHosts.some((b) => host === b || host.endsWith(`.${b}`))) return { ok: false, reason: 'That address cannot be crawled.' };
  return { ok: true, url };
}

const TRACKING = /^(utm_[a-z]+|gclid|fbclid|msclkid|mc_cid|mc_eid|_ga|ref|igshid|yclid)$/i;

/** Canonical form: lowercase host, no fragment, no tracking params, sorted query, no default port. */
export function normalizeUrl(input: string, base?: string): string | null {
  let url: URL;
  try { url = new URL(input, base); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  url.hash = '';
  url.hostname = url.hostname.toLowerCase();
  if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) url.port = '';
  const params = [...url.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
  url.search = params.length ? `?${new URLSearchParams(params).toString()}` : '';
  return url.toString();
}

export interface AllowedDomain { hostname: string; allow_subdomains: boolean }

const stripWww = (h: string) => (h.startsWith('www.') && h.split('.').length > 2 ? h.slice(4) : h);

/** Same rule as the widget origin check: an entry allows host and www.host; subdomains only when enabled. */
export function hostAllowed(host: string, domains: AllowedDomain[]): boolean {
  const h = stripWww(host.toLowerCase().replace(/\.$/, ''));
  return domains.some((d) => {
    const base = stripWww(d.hostname.toLowerCase());
    return h === base || (d.allow_subdomains && h.endsWith(`.${base}`));
  });
}

/** Skip obvious non-content links when discovering pages. */
const SKIP_EXT = /\.(jpe?g|png|gif|webp|svg|ico|css|js|mjs|json|xml|zip|rar|7z|gz|mp4|mp3|wav|avi|mov|woff2?|ttf|eot|exe|dmg|apk)$/i;
const SKIP_PATH = /\/(cart|checkout|login|logout|signin|sign-in|register|account|my-account|wp-admin|wp-login|admin|search)(\/|$)|[?&](add-to-cart|replytocom|sort|filter|orderby)=/i;
export function isCrawlable(url: string): boolean {
  try {
    const u = new URL(url);
    return !SKIP_EXT.test(u.pathname) && !SKIP_PATH.test(u.pathname + u.search);
  } catch { return false; }
}
