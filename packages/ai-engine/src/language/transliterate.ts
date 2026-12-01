/**
 * Rule-based Banglish → Bangla-script transliteration, used ONLY to build an extra
 * retrieval query variant (docs/phase2-decisions.md D3). It does not need to be perfect:
 * the embedding eval measures whether the variant improves recall at all.
 *
 * Strategy: dictionary first (common words + commerce loanwords), phonetic rules second,
 * and only for tokens that look Banglish. English words are left in Latin script.
 */
import { BANGLISH_WEIGHTS, ENGLISH_STOPWORDS } from './lexicon';

const BANGLISH_DICT: Record<string, string> = {
  ami: 'আমি', amra: 'আমরা', amar: 'আমার', amader: 'আমাদের', apni: 'আপনি', apnara: 'আপনারা',
  apnar: 'আপনার', apnader: 'আপনাদের', tumi: 'তুমি', tomar: 'তোমার',
  ki: 'কি', kivabe: 'কিভাবে', kibhabe: 'কিভাবে', keno: 'কেন', kothay: 'কোথায়', kothai: 'কোথায়',
  kobe: 'কবে', koto: 'কত', kto: 'কত', koyta: 'কয়টা', koita: 'কয়টা', kon: 'কোন', konta: 'কোনটা',
  kono: 'কোনো', kichu: 'কিছু', ache: 'আছে', ase: 'আছে', achhe: 'আছে', achen: 'আছেন', asen: 'আছেন',
  nai: 'নাই', nei: 'নেই', hobe: 'হবে', hbe: 'হবে', hoy: 'হয়', hoi: 'হয়', hoyeche: 'হয়েছে', hoise: 'হইছে',
  korte: 'করতে', korbo: 'করবো', korben: 'করবেন', korun: 'করুন', kori: 'করি', kore: 'করে',
  chai: 'চাই', lagbe: 'লাগবে', lage: 'লাগে', pabo: 'পাবো', paben: 'পাবেন', pawa: 'পাওয়া',
  dite: 'দিতে', diben: 'দিবেন', dibo: 'দিবো', deya: 'দেয়া', diye: 'দিয়ে', jabe: 'যাবে', jay: 'যায়',
  pathan: 'পাঠান', pathaben: 'পাঠাবেন', valo: 'ভালো', bhalo: 'ভালো', kharap: 'খারাপ',
  beshi: 'বেশি', besi: 'বেশি', kom: 'কম', onek: 'অনেক', ektu: 'একটু', ekta: 'একটা', ekti: 'একটি',
  gula: 'গুলা', gulo: 'গুলো', shob: 'সব', sob: 'সব', ekhon: 'এখন', akhon: 'এখন', ajke: 'আজকে',
  aj: 'আজ', kalke: 'কালকে', jodi: 'যদি', tahole: 'তাহলে', kintu: 'কিন্তু', naki: 'নাকি',
  dhonnobad: 'ধন্যবাদ', dhonyobad: 'ধন্যবাদ', bhai: 'ভাই', vai: 'ভাই', apu: 'আপু',
  taka: 'টাকা', tk: 'টাকা', dam: 'দাম', daam: 'দাম', dokan: 'দোকান', kinbo: 'কিনবো', kinte: 'কিনতে',
  parben: 'পারবেন', parbo: 'পারবো', pari: 'পারি', janaben: 'জানাবেন', janan: 'জানান',
  bolen: 'বলেন', bolben: 'বলবেন', dekhan: 'দেখান', dekhte: 'দেখতে', theke: 'থেকে',
  jonno: 'জন্য', jnno: 'জন্য', sathe: 'সাথে', shathe: 'সাথে', moddhe: 'মধ্যে', age: 'আগে', pore: 'পরে',
  hajar: 'হাজার', hazar: 'হাজার', takar: 'টাকার', tar: 'টার', din: 'দিন', hole: 'হলে', kora: 'করা', korle: 'করলে',
  hote: 'হতে', komano: 'কমানো', pochondo: 'পছন্দ', upor: 'উপর', cholche: 'চলছে', dame: 'দামে', onno: 'অন্য',
  bochor: 'বছর', bochorer: 'বছরের', baccha: 'বাচ্চা', bacchar: 'বাচ্চার', dhakar: 'ঢাকার', pete: 'পেতে',
  ekhane: 'এখানে', ashle: 'আসলে', khola: 'খোলা', thake: 'থাকে', vitore: 'ভিতরে', baire: 'বাইরে',
  na: 'না', ta: 'টা', ti: 'টি', ei: 'এই', oi: 'ওই', er: 'এর', ar: 'আর', ba: 'বা', e: 'এ', te: 'তে',
};

/** Commerce / service loanwords as usually written in Bangla script. Only applied inside Banglish text. */
const LOANWORDS: Record<string, string> = {
  delivery: 'ডেলিভারি', charge: 'চার্জ', size: 'সাইজ', order: 'অর্ডার', product: 'প্রোডাক্ট',
  price: 'প্রাইস', shirt: 'শার্ট', tshirt: 'টি-শার্ট', panjabi: 'পাঞ্জাবি', saree: 'শাড়ি', sharee: 'শাড়ি',
  color: 'কালার', colour: 'কালার', stock: 'স্টক', offer: 'অফার', discount: 'ডিসকাউন্ট',
  bkash: 'বিকাশ', nagad: 'নগদ', cash: 'ক্যাশ', return: 'রিটার্ন', exchange: 'এক্সচেঞ্জ',
  course: 'কোর্স', class: 'ক্লাস', admission: 'ভর্তি', fee: 'ফি', fees: 'ফি', branch: 'ব্রাঞ্চ',
  dhaka: 'ঢাকা', chittagong: 'চট্টগ্রাম', ctg: 'চট্টগ্রাম', sylhet: 'সিলেট', online: 'অনলাইন',
};

export const DICTIONARY: Record<string, string> = { ...LOANWORDS, ...BANGLISH_DICT };

type Pair = [string, string];
const CONSONANTS: Pair[] = [
  ['chh', 'ছ'], ['kh', 'খ'], ['gh', 'ঘ'], ['ch', 'চ'], ['jh', 'ঝ'], ['th', 'থ'], ['dh', 'ধ'],
  ['ph', 'ফ'], ['bh', 'ভ'], ['sh', 'শ'], ['rh', 'ঢ়'], ['ng', 'ং'],
  ['k', 'ক'], ['g', 'গ'], ['c', 'চ'], ['j', 'জ'], ['t', 'ত'], ['d', 'দ'], ['n', 'ন'], ['p', 'প'],
  ['b', 'ব'], ['m', 'ম'], ['r', 'র'], ['l', 'ল'], ['s', 'স'], ['h', 'হ'], ['z', 'য'], ['f', 'ফ'],
  ['v', 'ভ'], ['q', 'ক'], ['x', 'ক্স'],
];
const VOWELS_INDEPENDENT: Pair[] = [
  ['oi', 'ঐ'], ['ou', 'ঔ'], ['aa', 'আ'], ['ee', 'ঈ'], ['oo', 'উ'],
  ['a', 'আ'], ['i', 'ই'], ['u', 'উ'], ['e', 'এ'], ['o', 'অ'],
];
const VOWEL_SIGNS: Pair[] = [
  ['oi', 'ৈ'], ['ou', 'ৌ'], ['aa', 'া'], ['ee', 'ী'], ['oo', 'ু'],
  ['a', 'া'], ['i', 'ি'], ['u', 'ু'], ['e', 'ে'], ['o', ''],
];
/** Consonant pairs commonly written as conjuncts. */
const CONJUNCTS = new Set(['nd', 'nt', 'st', 'kt', 'mp', 'sp', 'sk', 'pr', 'tr', 'kr', 'br', 'gr', 'dr', 'pl', 'kl', 'bl']);

function match(table: Pair[], s: string, i: number): Pair | null {
  for (const p of table) if (s.startsWith(p[0], i)) return p;
  return null;
}

/** Phonetic transliteration of a single lowercase Latin word. */
export function transliterateWord(word: string): string {
  const w = word.toLowerCase();
  const hit = DICTIONARY[w];
  if (hit) return hit;
  let out = '';
  let i = 0;
  let prevConsonant: string | null = null; // latin key of previous consonant, if last emitted unit was a consonant
  while (i < w.length) {
    if (w[i] === 'y') {
      // y after a vowel/start → য়; after a consonant → য-ফলা
      out += prevConsonant ? '্য' : 'য়';
      prevConsonant = null;
      i++;
      continue;
    }
    if (w[i] === 'w') { out += prevConsonant ? '' : 'ও'; prevConsonant = null; i++; continue; }
    const c = match(CONSONANTS, w, i);
    if (c) {
      if (prevConsonant && CONJUNCTS.has(prevConsonant.slice(-1) + c[0][0])) out += '্';
      out += c[1];
      prevConsonant = c[0];
      i += c[0].length;
      continue;
    }
    const v = prevConsonant ? match(VOWEL_SIGNS, w, i) : match(VOWELS_INDEPENDENT, w, i);
    if (v) {
      out += v[1];
      prevConsonant = null;
      i += v[0].length;
      continue;
    }
    out += w[i]; // digits/other pass through
    prevConsonant = null;
    i++;
  }
  return out;
}

function looksBanglish(token: string): boolean {
  const t = token.toLowerCase();
  if (BANGLISH_DICT[t] !== undefined) return true;
  if (BANGLISH_WEIGHTS[t]) return true;
  if (ENGLISH_STOPWORDS.has(t)) return false;
  return /(kh|gh|bh|dh|jh|chh)/.test(t);
}

/**
 * Build the Bangla-script retrieval variant of a Banglish query.
 * Returns null when nothing would change (no point embedding twice).
 */
export function toBanglaVariant(text: string): string | null {
  const tokens = text.match(/[A-Za-z]+/g) ?? [];
  // Only produce a variant when the text contains genuine Banglish, not just loanwords.
  if (!tokens.some(looksBanglish)) return null;
  return text.replace(/[A-Za-z]+/g, (tok) => {
    const t = tok.toLowerCase();
    if (LOANWORDS[t]) return LOANWORDS[t];
    return looksBanglish(tok) ? transliterateWord(tok) : tok;
  });
}
