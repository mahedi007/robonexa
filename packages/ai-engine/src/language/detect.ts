import type { DetectedLanguage, Language } from '@robonexa/shared';
import { BANGLISH_WEIGHTS, ENGLISH_STOPWORDS } from './lexicon';

export interface LanguageDetection {
  /** Dominant language used for the reply-language policy. */
  lang: Language | 'unknown';
  /** True when the message clearly mixes languages/scripts (e.g. Bangla script + English words). */
  mixed: boolean;
  /** Secondary language when mixed. */
  secondary: Language | null;
  confidence: number; // 0..1
  scores: { bengaliScriptShare: number; banglish: number; english: number; tokens: number };
}

const BENGALI = /[ঀ-৿]/u;
const LATIN = /[A-Za-z]/;
const TOKEN = /[ঀ-৿]+|[A-Za-z]+(?:'[A-Za-z]+)?/gu;
const BANGLISH_CLUSTER = /(kh|gh|bh|dh|jh|chh|sh[aoiue])/; // phonotactic cue, weak

export interface DetectOptions {
  /** Dominant language of the conversation so far; used for short/ambiguous messages. */
  previous?: DetectedLanguage | null;
}

export function detectLanguage(text: string, opts: DetectOptions = {}): LanguageDetection {
  const tokens = (text.normalize('NFC').match(TOKEN) ?? []).map((t) => t.toLowerCase());
  let bnLetters = 0;
  let latinLetters = 0;
  for (const ch of text) {
    if (BENGALI.test(ch)) bnLetters++;
    else if (LATIN.test(ch)) latinLetters++;
  }
  const letters = bnLetters + latinLetters;
  const bengaliScriptShare = letters ? bnLetters / letters : 0;

  let banglish = 0;
  let english = 0;
  let latinTokens = 0;
  let bnTokens = 0;
  for (const t of tokens) {
    if (BENGALI.test(t)) { bnTokens++; continue; }
    latinTokens++;
    const w = BANGLISH_WEIGHTS[t];
    if (w) banglish += w;
    else if (t.length > 3 && BANGLISH_CLUSTER.test(t) && !ENGLISH_STOPWORDS.has(t)) banglish += 0.5;
    if (ENGLISH_STOPWORDS.has(t)) english += 1;
  }
  const scores = { bengaliScriptShare: round(bengaliScriptShare), banglish, english, tokens: tokens.length };
  const inherit = (fallback: Language | 'unknown'): Language | 'unknown' => {
    const p = opts.previous;
    return p === 'en' || p === 'bn' || p === 'bn-Latn' ? p : fallback;
  };

  if (letters === 0) return { lang: inherit('unknown'), mixed: false, secondary: null, confidence: 0, scores };

  // 1. Bangla script present in a meaningful share of tokens → Bangla is dominant.
  if (bnTokens > 0 && bnTokens >= latinTokens * 0.5) {
    const mixed = latinTokens > 0;
    const secondary: Language | null = mixed ? (banglish > english ? 'bn-Latn' : 'en') : null;
    return { lang: 'bn', mixed, secondary, confidence: round(0.6 + 0.4 * bengaliScriptShare), scores };
  }

  // 2. Latin script: Banglish vs English.
  const ambiguous = banglish < 1.5 && english < 1;
  if (ambiguous && latinTokens <= 3) {
    // "ok", "price?", "M size" — inherit conversation language when we have one.
    const lang = inherit(banglish > 0 ? 'bn-Latn' : 'en');
    return { lang, mixed: false, secondary: null, confidence: 0.3, scores };
  }
  const total = banglish + english || 1;
  let lang: Language;
  if (banglish >= 1.5 && banglish >= english * 0.8) lang = 'bn-Latn';
  else if (english > 0 || banglish < 1.5) lang = 'en';
  else lang = 'bn-Latn';
  const mixed = banglish >= 1.5 && english >= 1.5 || bnTokens > 0;
  const secondary: Language | null = mixed ? (lang === 'en' ? 'bn-Latn' : 'en') : null;
  const confidence = round(Math.min(1, 0.5 + Math.abs(banglish - english) / (2 * total)));
  return { lang, mixed, secondary, confidence, scores };
}

/** Rolling dominant language for a conversation, weighting recent messages more. */
export function dominantLanguage(history: (Language | 'unknown')[]): Language | 'unknown' {
  const weights: Record<string, number> = {};
  history.slice(-8).forEach((l, i, arr) => {
    if (l === 'unknown') return;
    weights[l] = (weights[l] ?? 0) + 1 + i / arr.length;
  });
  let best: Language | 'unknown' = 'unknown';
  let bestW = 0;
  for (const [l, w] of Object.entries(weights)) if (w > bestW) { best = l as Language; bestW = w; }
  return best;
}

const round = (n: number) => Math.round(n * 100) / 100;
