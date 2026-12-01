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

// Real customer-style questions supplied by the owner (Dec 2026), incl. stray Bangla characters typed mid-word.
const ownerBanglish = [
  'Bhai, 30 hajar takar moddhe valo ekta smartphone suggest koren.', '50k er moddhe best camera phone konta?',
  'Amar jonno ekta budget gaming laptop suggest koren.', '5 bochorer bacchar jonno educational toys ache?',
  'Eid er jonno 3000 takar moddhe valo ekta panjabi dekhান.', 'Ei product tar current price koto?',
  'Samsung A series ar Redmi Note series er moddhe konta better?', 'Same product onno kono brand e kom dame pawa jabe?',
  '20k er moddhe best smartwatch konta?', 'Ei product er upor kono discount ba offer cholche?',
  'Ei product ta ki ekhon stock e ache?', 'Dhakar moddhe delivery pete koto din lagbe?',
  'Chittagong e ki home delivery available?', 'Ajke order korle kalke delivery pabo?',
  'Amar location Mirpur 10, ekhane delivery charge koto?', 'Bkash diye payment kora jabe?',
  'Cash on delivery available ache?', 'Credit card diye ki 0% EMI te kinte parbo?',
  'Product pochondo na hole return korte parbo?', 'Product damaged ashলে replacement pabo naki refund?',
  '25 hajar er moddhe ekta phone suggest koren.', 'Camera valo hote hobe.', 'Ei laptop ta ki available?',
  'Dam ki ektu komano jabe?',
];
describe('owner-supplied Banglish questions', () => {
  for (const q of ownerBanglish) it(q, () => expect(detectLanguage(q).lang).toBe('bn-Latn'));
  it('a bare model name inherits the conversation language', () => {
    expect(detectLanguage('HP 15s.', { previous: 'bn-Latn' }).lang).toBe('bn-Latn');
  });
  it('transliterates the common words in these questions', () => {
    expect(toBanglaVariant('Dhakar moddhe delivery pete koto din lagbe?')).toBe('ঢাকার মধ্যে ডেলিভারি পেতে কত দিন লাগবে?');
    expect(toBanglaVariant('Bhai, 30 hajar takar moddhe valo ekta smartphone suggest koren.'))
      .toBe('ভাই, 30 হাজার টাকার মধ্যে ভালো একটা smartphone suggest করেন.');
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
    expect(transliterateWord('ghor')).toBe('ঘর'); // gh → ঘ, inherent vowel, r → র
    expect(transliterateWord('bari')).toBe('বারি');
  });
  it('builds a Bangla-script variant and keeps English words', () => {
    expect(toBanglaVariant('delivery charge koto?')).toBe('ডেলিভারি চার্জ কত?');
    expect(toBanglaVariant('What is the price?')).toBeNull();
  });
});
