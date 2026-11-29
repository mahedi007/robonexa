/** Supported beta languages (docs/phase2-decisions.md, D3). bn-Latn = Banglish. */
export const LANGUAGES = ['en', 'bn', 'bn-Latn'] as const;
export type Language = (typeof LANGUAGES)[number];
export type DetectedLanguage = Language | 'mixed' | 'unknown';

/** Quota metric keys used in plans.limits and usage_counters.metric. */
export const METRICS = [
  'ai_replies_day',
  'ai_replies_month',
  'conversations_month',
  'chatbots',
  'websites',
  'indexed_pages',
  'documents',
  'storage_bytes',
  'integration_actions_month',
  'shopify_products',
  'team_members',
] as const;
export type Metric = (typeof METRICS)[number];

export const REGISTRATION_MODES = ['invite_only', 'waitlist', 'open'] as const;
export type RegistrationMode = (typeof REGISTRATION_MODES)[number];

export const EMAIL_DELIVERY_MODES = ['manual_link', 'supabase_builtin', 'custom_smtp', 'api_provider'] as const;
export type EmailDeliveryMode = (typeof EMAIL_DELIVERY_MODES)[number];

export const ORG_ROLES = ['owner', 'admin', 'member'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];
