export type Lang = 'en' | 'bn' | 'bn-Latn';
export type ReplyPolicy = 'mirror' | 'always:en' | 'always:bn' | 'always:bn-Latn' | 'bangla_script_for_banglish';

export interface Chatbot {
  id: string;
  org_id: string;
  public_id: string;
  name: string;
  description: string | null;
  purpose: string | null;
  tone: string;
  languages: Lang[];
  reply_language_policy: ReplyPolicy;
  welcome_message: string | null;
  fallback_behavior: { message: string | null; offer_contact: boolean; offer_support: boolean };
  custom_instructions: string | null;
  is_active: boolean;
  test_mode: boolean;
  created_at: string;
  updated_at: string;
}
export type ChatbotPatch = Partial<Pick<Chatbot, 'name' | 'description' | 'purpose' | 'tone' | 'languages' | 'reply_language_policy'
  | 'welcome_message' | 'fallback_behavior' | 'custom_instructions' | 'is_active' | 'test_mode'>> & { deleted_at?: string };

export interface Appearance {
  bot_id: string;
  brand_color: string;
  header_color: string;
  text_color: string;
  avatar_path: string | null;
  position: 'bottom-right' | 'bottom-left';
  button_style: 'circle' | 'pill' | 'square';
  radius: number;
  theme: 'light' | 'dark' | 'auto';
  intro_message: string | null;
  suggested_questions: string[];
}
export interface LeadSettings {
  bot_id: string;
  mode: 'off' | 'on_intent' | 'after_n_messages' | 'before_chat';
  after_n_messages: number | null;
  fields: string[];
  consent_text: string;
  destination: 'inbox' | 'hubspot' | 'webhook';
}
export interface Domain {
  id: string;
  bot_id: string;
  hostname: string;
  allow_subdomains: boolean;
  verified_at: string | null;
  first_seen_at: string | null;
  created_at: string;
}

export const LANG_LABEL: Record<Lang, string> = { en: 'English', bn: 'Bangla (বাংলা)', 'bn-Latn': 'Banglish' };
export const REPLY_POLICY_LABEL: Record<ReplyPolicy, string> = {
  mirror: "Match the visitor's language",
  'always:en': 'Always English',
  'always:bn': 'Always Bangla (বাংলা)',
  'always:bn-Latn': 'Always Banglish',
  bangla_script_for_banglish: 'Reply in Bangla script when visitors write Banglish',
};
export const TONES = ['friendly', 'professional', 'concise', 'warm and helpful', 'formal'] as const;
