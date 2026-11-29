import { describe, expect, it } from 'vitest';
import { detectLanguage, dominantLanguage, toBanglaVariant, transliterateWord } from '../src/language';

const cases: [string, string][] = [
  // English
  ['What is the delivery charge to Chittagong?', 'en'],
  ['Do you have this shirt in size M?', 'en'],
  ['How can I return an item I bought last week?', 'en'],
  ['What are your opening hours on Friday?', 'en'],
  // Bangla script
  ['ঢাকার বাইরে ডেলিভারি চার্জ কত?', 'bn'],
  ['এই শার্টটা কি M সাইজে আছে?', 'bn'],
  ['আমার অর্ডার কোথায় আছে?', 'bn'],
  ['ভর্তি ফি কত টাকা?', 'bn'],
  // Banglish
  ['dhakar baire delivery charge koto?', 'bn-Latn'],
  ['ei shirt ta ki M size e ache?', 'bn-Latn'],
  ['amar order kothay ache bhai', 'bn-Latn'],
  ['bkash e payment kora jabe?', 'bn-Latn'],
  ['admission fee koto taka?', 'bn-Latn'],
  ['apnader dokan kobe khola thake?', 'bn-Latn'],
  ['return korte chai, kivabe korbo?', 'bn-Latn'],
];

describe('detectLanguage', () => {
  for (const [text, expected] of cases) {
    it(`${expected}: ${text}`, () => expect(detectLanguage(text).lang).toBe(expected));
  }

  it('flags Bangla script with English words as mixed', () => {
    const d = detectLanguage('আমার order টা কবে deliver হবে?');
    expect(d.lang).toBe('bn');
    expect(d.mixed).toBe(true);
  });

  it('does not read English "dam" as Banglish', () => {
    expect(detectLanguage('Is the dam near your office open to visitors?').lang).toBe('en');
  });

  it('inherits the conversation language for short ambiguous messages', () => {
    expect(detectLanguage('ok', { previous: 'bn-Latn' }).lang).toBe('bn-Latn');
    expect(detectLanguage('M size?', { previous: 'bn' }).lang).toBe('bn');
    expect(detectLanguage('ok').lang).toBe('en');
  });

  it('returns unknown for emoji/punctuation only', () => {
    expect(detectLanguage('👍 ??').lang).toBe('unknown');
  });
});

describe('dominantLanguage', () => {
  it('weights recent messages', () => {
    expect(dominantLanguage(['en', 'en', 'bn-Latn', 'bn-Latn', 'bn-Latn'])).toBe('bn-Latn');
    expect(dominantLanguage(['unknown'])).toBe('unknown');
  });
});

describe('transliteration', () => {
  it('uses the dictionary for common words', () => {
    expect(transliterateWord('koto')).toBe('কত');
    expect(transliterateWord('taka')).toBe('টাকা');
  });
  it('applies phonetic rules for unknown Banglish words', () => {
    expect(transliterateWord('khola')).toBe('খলা'); // inherent-vowel rule; dictionary would give খোলা
    expect(transliterateWord('bari')).toBe('বারি');
  });
  it('builds a Bangla-script variant and keeps English words', () => {
    expect(toBanglaVariant('delivery charge koto?')).toBe('ডেলিভারি চার্জ কত?');
    expect(toBanglaVariant('What is the price?')).toBeNull();
  });
});
