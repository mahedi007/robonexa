/**
 * Cheap, rule-based signals (no AI cost): small talk, contact intent, and canned replies per language.
 */
import type { DetectedLanguage } from '@robonexa/shared';

const SMALL_TALK = [
  /^(hi+|hello+|hey+|hlw|helo|yo|good (morning|afternoon|evening|night))\b/i,
  /^(as+alam+u?\s*(o|a)?l[ae]i?kum|salam|slm|assalamu alaikum|as-salamu alaykum)\b/i,
  /^(thanks?|thank you|thx|ty|dhonno?bad|dhonyobad|ok+|okay|okk?|fine|bye|good ?bye|accha|thik ache|achha)\b/i,
  /^(kemon (acho|achen|aso)|ki khobor|how are you)\b/i,
  /^(হাই|হ্যালো|হেলো|আসসালামু আলাইকুম|সালাম|ধন্যবাদ|ঠিক আছে|আচ্ছা|কেমন আছেন|কেমন আছো)/u,
];

/** Greetings, thanks and pleasantries: answered politely without knowledge. */
export function isSmallTalk(text: string): boolean {
  const t = text.trim().replace(/[!.?,।]+$/u, '');
  if (!t || t.split(/\s+/).length > 6) return false;
  return SMALL_TALK.some((r) => r.test(t));
}

const LEAD_INTENT = [
  /\b(contact|call (me|back)|callback|phone|whats ?app|quote|quotation|book(ing)?|appointment|demo|meeting)\b/i,
  /\b(wholesale|bulk|dealer|distributor|corporate order|custom order|place an order|want to (buy|order))\b/i,
  /\b(kinte chai|order (korte|dite) chai|order korbo|yogajog|jogajog|call dien|call den|phone number dibo|number din)\b/i,
  /(যোগাযোগ|কল দিন|ফোন|অর্ডার করতে চাই|কিনতে চাই|পাইকারি|বুকিং|কোটেশন)/u,
];

/** The visitor wants a human follow-up: offer the contact form (with consent). */
export function hasLeadIntent(text: string): boolean {
  return LEAD_INTENT.some((r) => r.test(text));
}

type ReplyLang = 'en' | 'bn' | 'bn-Latn';
const asReplyLang = (l: DetectedLanguage): ReplyLang => (l === 'bn' || l === 'bn-Latn' ? l : 'en');

const NOT_IN_KNOWLEDGE: Record<ReplyLang, string> = {
  en: "Sorry, I don't have that information. Would you like to leave your contact details so the team can help?",
  bn: 'দুঃখিত, এই বিষয়ে আমার কাছে তথ্য নেই। আপনি চাইলে যোগাযোগের তথ্য দিন, আমাদের টিম আপনাকে সাহায্য করবে।',
  'bn-Latn': 'Sorry, ei bishoye amar kache tottho nei. Apni chaile contact details din, amader team apnake help korbe.',
};
const AI_UNAVAILABLE: Record<ReplyLang, string> = {
  en: "Our assistant can't answer right now. Please leave your contact details and the team will get back to you.",
  bn: 'এই মুহূর্তে আমাদের সহকারী উত্তর দিতে পারছে না। যোগাযোগের তথ্য দিন, আমাদের টিম আপনার সাথে যোগাযোগ করবে।',
  'bn-Latn': 'Ei muhurte amader assistant uttor dite parche na. Contact details din, amader team apnar sathe jogajog korbe.',
};
const ERROR_REPLY: Record<ReplyLang, string> = {
  en: 'Sorry, something went wrong. Please try again in a moment.',
  bn: 'দুঃখিত, একটি সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করুন।',
  'bn-Latn': 'Sorry, ekta somossa hoyeche. Ektu pore abar try korun.',
};

export function cannedReply(kind: 'not_in_knowledge' | 'ai_unavailable' | 'error', lang: DetectedLanguage, custom?: string | null): string {
  if (kind === 'not_in_knowledge' && custom?.trim()) return custom.trim();
  const l = asReplyLang(lang);
  return (kind === 'not_in_knowledge' ? NOT_IN_KNOWLEDGE : kind === 'ai_unavailable' ? AI_UNAVAILABLE : ERROR_REPLY)[l];
}
