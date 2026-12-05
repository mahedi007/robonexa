/**
 * Markdown-aware chunker (docs/ai-rag.md §3.4): ~400-token chunks with ~60-token overlap, never splitting
 * inside a table row or list item, each chunk tagged with its heading path ("Pricing › Annual plans").
 */
export interface Chunk {
  index: number;
  content: string;
  headingPath: string;
  tokens: number;
}

export interface ChunkOptions {
  targetTokens?: number;
  maxTokens?: number;
  overlapTokens?: number;
}

/** Rough token estimate. Bangla script tokenizes denser than Latin text. */
export function approxTokens(text: string): number {
  const bn = (text.match(/[ঀ-৿]/gu) ?? []).length;
  return Math.ceil(bn / 2 + (text.length - bn) / 4);
}

interface Block { text: string; headingPath: string; kind: 'text' | 'table' | 'list' }

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const TABLE_ROW = /^\s*\|/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const SENTENCE_END = /(?<=[.!?।])\s+/u;

/** Normalizes whitespace and Unicode so the same page always yields the same chunks (and hash). */
export function normalizeText(md: string): string {
  return md
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toBlocks(md: string): Block[] {
  const lines = normalizeText(md).split('\n');
  const stack: string[] = [];
  const blocks: Block[] = [];
  let buf: string[] = [];
  let kind: Block['kind'] = 'text';
  const path = () => stack.filter(Boolean).join(' › ');
  const flush = () => {
    const text = buf.join('\n').trim();
    if (text) blocks.push({ text, headingPath: path(), kind });
    buf = [];
    kind = 'text';
  };
  for (const line of lines) {
    const h = HEADING.exec(line);
    if (h) {
      flush();
      const level = h[1]!.length;
      stack.length = level - 1;
      stack[level - 1] = h[2]!.replace(/[*_`]/g, '').trim();
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    const lineKind: Block['kind'] = TABLE_ROW.test(line) ? 'table' : LIST_ITEM.test(line) ? 'list' : 'text';
    if (buf.length && lineKind !== kind && !(kind === 'list' && lineKind === 'text')) flush();
    if (!buf.length) kind = lineKind;
    buf.push(line);
  }
  flush();
  return blocks;
}

/** Splits an oversized block into pieces under maxTokens, by rows/items for tables and lists, sentences otherwise. */
function splitBlock(b: Block, maxTokens: number): Block[] {
  if (approxTokens(b.text) <= maxTokens) return [b];
  const pieces: Block[] = [];
  if (b.kind === 'table') {
    const rows = b.text.split('\n');
    const header = rows.length > 2 && /^\s*\|?\s*:?-{2,}/.test(rows[1]!) ? rows.slice(0, 2) : [];
    let cur: string[] = [...header];
    for (const row of rows.slice(header.length)) {
      if (cur.length > header.length && approxTokens([...cur, row].join('\n')) > maxTokens) {
        pieces.push({ ...b, text: cur.join('\n') });
        cur = [...header];
      }
      cur.push(row);
    }
    if (cur.length > header.length) pieces.push({ ...b, text: cur.join('\n') });
    return pieces;
  }
  const units = b.kind === 'list' ? b.text.split(/\n(?=\s*(?:[-*+]|\d+[.)])\s+)/) : b.text.split(SENTENCE_END);
  let cur = '';
  for (const u of units) {
    if (approxTokens(u) > maxTokens) {
      // A single sentence longer than the limit: hard-split by characters.
      if (cur) { pieces.push({ ...b, text: cur }); cur = ''; }
      const step = maxTokens * 3;
      for (let i = 0; i < u.length; i += step) pieces.push({ ...b, text: u.slice(i, i + step) });
      continue;
    }
    const next = cur ? `${cur}${b.kind === 'list' ? '\n' : ' '}${u}` : u;
    if (cur && approxTokens(next) > maxTokens) { pieces.push({ ...b, text: cur }); cur = u; } else cur = next;
  }
  if (cur) pieces.push({ ...b, text: cur });
  return pieces;
}

/** Trailing text of roughly `tokens` tokens, starting at a sentence or line boundary. */
function tail(text: string, tokens: number): string {
  if (tokens <= 0) return '';
  const approxChars = tokens * 4;
  if (text.length <= approxChars) return text;
  const slice = text.slice(-approxChars);
  const m = /[.!?।]\s|\n/u.exec(slice);
  if (!m || m.index > slice.length - 20) return '';
  return slice.slice(m.index + m[0].length).trim();
}

export function chunkMarkdown(md: string, opts: ChunkOptions = {}): Chunk[] {
  const target = opts.targetTokens ?? 400;
  const max = opts.maxTokens ?? 600;
  const overlap = opts.overlapTokens ?? 60;
  const blocks = toBlocks(md).flatMap((b) => splitBlock(b, max));
  const chunks: Chunk[] = [];
  let cur: string[] = [];
  let curPath = '';
  let curTokens = 0;
  let lastKind: Block['kind'] = 'text';
  const push = () => {
    const content = cur.join('\n\n').trim();
    if (content) chunks.push({ index: chunks.length, content, headingPath: curPath, tokens: approxTokens(content) });
  };
  for (const b of blocks) {
    let text = b.text;
    let t = approxTokens(text);
    const newSection = cur.length > 0 && b.headingPath !== curPath;
    // Tiny sections are merged with their neighbour; the heading is kept inline so the text stays self-describing.
    const mergeSmallSection = newSection && curTokens < target / 4 && t < target / 4;
    if (mergeSmallSection && b.headingPath) {
      text = `## ${b.headingPath.split(' › ').at(-1)}\n${text}`;
      t = approxTokens(text);
    }
    if (cur.length && (curTokens + t > target || (newSection && !mergeSmallSection))) {
      push();
      // Overlap only inside the same section, and never into or out of a table (pieces repeat the header instead).
      const carry = b.headingPath === curPath && b.kind !== 'table' && lastKind !== 'table' ? tail(cur.join('\n\n'), overlap) : '';
      cur = carry ? [carry] : [];
      curTokens = carry ? approxTokens(carry) : 0;
    }
    if (!cur.length) curPath = b.headingPath;
    cur.push(text);
    curTokens += t;
    lastKind = b.kind;
  }
  push();
  // Drop fragments that carry no information (e.g. a lone "Menu").
  const useful = chunks.filter((c) => c.tokens >= 4 || chunks.length === 1);
  return useful.map((c, i) => ({ ...c, index: i }));
}

/** SHA-256 hex of normalized text: unchanged pages are not re-embedded. */
export async function contentHash(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizeText(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
