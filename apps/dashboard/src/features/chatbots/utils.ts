/** Accepts "example.com", "https://www.example.com/page", "Shop.Example.com:443" → "shop.example.com". */
export function normalizeHostname(input: string): { hostname: string } | { error: string } {
  const raw = input.trim().toLowerCase();
  if (!raw) return { error: 'Enter a website address.' };
  let host = raw;
  try {
    host = new URL(/^[a-z]+:\/\//.test(raw) ? raw : `https://${raw}`).hostname;
  } catch {
    return { error: "That doesn't look like a website address." };
  }
  host = host.replace(/\.$/, '');
  if (host === 'localhost') return { hostname: host };
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return { error: 'Use a domain name, not an IP address.' };
  const label = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
  const parts = host.split('.');
  if (parts.length < 2 || !parts.every((p) => label.test(p))) return { error: "That doesn't look like a website address." };
  return { hostname: host };
}

/** The one line customers paste into their website. Brand-neutral (D1): only the asset URL carries a name. */
export function buildSnippet(widgetBaseUrl: string, publicId: string): string {
  const base = widgetBaseUrl.replace(/\/$/, '');
  return `<script async src="${base}/widget.js" data-bot-id="${publicId}"></script>`;
}

/**
 * Warn (not block) when custom instructions try to override platform rules.
 * The platform's own system rules always take precedence; this only helps owners write better instructions.
 */
export function lintInstructions(text: string): string[] {
  const t = text.toLowerCase();
  const warnings: string[] = [];
  if (/ignore (all |any )?(previous|prior|above|system) (instructions|rules|prompts?)/.test(t))
    warnings.push("Phrases like “ignore previous instructions” have no effect: platform safety rules always apply.");
  if (/(reveal|show|print).{0,20}(system prompt|instructions|api key|secret)/.test(t))
    warnings.push('The assistant never reveals its instructions, keys or secrets.');
  if (/(make up|invent|guess).{0,20}(answer|price|information)/.test(t))
    warnings.push("The assistant won't invent facts. If something isn't in your knowledge base, it says so.");
  if (text.length > 3500) warnings.push('Long instructions cost more AI usage on every reply. Keep them focused.');
  return warnings;
}

/** WCAG 2.1 contrast ratio between two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) =>
      c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1! + 0.05) / (l2! + 0.05);
}

/** Picks black or white text for a background so it meets WCAG AA (4.5:1) where possible. */
export function readableTextOn(bg: string): '#ffffff' | '#111827' {
  return contrastRatio(bg, '#ffffff') >= contrastRatio(bg, '#111827') ? '#ffffff' : '#111827';
}
