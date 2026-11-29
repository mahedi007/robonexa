/**
 * Branding is configuration, not code (docs/phase2-decisions.md, D1).
 * The product name is provisional. Every user-facing surface reads it from here.
 * Order of precedence: platform_settings.branding (runtime, admin-editable)
 *   > environment (build-time APP_BRAND_* / VITE_BRAND_*) > DEFAULT_BRAND.
 */
import { z } from 'zod';

export const BrandConfigSchema = z.object({
  name: z.string().min(1).max(60),
  shortName: z.string().min(1).max(24),
  tagline: z.string().max(140),
  logoUrl: z.string().url().nullable(),
  faviconUrl: z.string().url().nullable(),
  supportEmail: z.string().email().nullable(),
  poweredByText: z.string().max(60),
  poweredByUrl: z.string().url().nullable(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  crawlerUserAgent: z.string().min(3).max(120),
  legalEntityName: z.string().max(120).nullable(),
});
export type BrandConfig = z.infer<typeof BrandConfigSchema>;

// The ONLY place in source code where the provisional product name appears.
export const DEFAULT_BRAND: BrandConfig = {
  name: 'RoboNexa',
  shortName: 'RoboNexa',
  tagline: 'AI assistant for your website',
  logoUrl: null,
  faviconUrl: null,
  supportEmail: null,
  poweredByText: 'Powered by RoboNexa',
  poweredByUrl: null,
  accentColor: '#2563eb',
  crawlerUserAgent: 'RoboNexaBot/0.1',
  legalEntityName: null,
};

const ENV_KEYS: Record<keyof BrandConfig, string> = {
  name: 'BRAND_NAME',
  shortName: 'BRAND_SHORT_NAME',
  tagline: 'BRAND_TAGLINE',
  logoUrl: 'BRAND_LOGO_URL',
  faviconUrl: 'BRAND_FAVICON_URL',
  supportEmail: 'BRAND_SUPPORT_EMAIL',
  poweredByText: 'BRAND_POWERED_BY_TEXT',
  poweredByUrl: 'BRAND_POWERED_BY_URL',
  accentColor: 'BRAND_ACCENT_COLOR',
  crawlerUserAgent: 'BRAND_CRAWLER_UA',
  legalEntityName: 'BRAND_LEGAL_ENTITY',
};

/**
 * Build a BrandConfig from env-like records (Worker vars, import.meta.env) and an
 * optional runtime override (platform_settings.branding). Invalid values are ignored
 * field-by-field so a bad admin edit can never blank the brand.
 */
export function resolveBrand(
  env: Record<string, string | undefined> = {},
  override: Partial<Record<keyof BrandConfig, unknown>> | null = null,
  envPrefixes: string[] = ['APP_', 'VITE_'],
): BrandConfig {
  const out: Record<string, unknown> = { ...DEFAULT_BRAND };
  for (const [field, key] of Object.entries(ENV_KEYS)) {
    for (const prefix of envPrefixes) {
      const v = env[prefix + key];
      if (v !== undefined && v !== '') {
        out[field] = v;
        break;
      }
    }
  }
  if (override) {
    for (const [field, value] of Object.entries(override)) {
      if (field in DEFAULT_BRAND && value !== undefined) out[field] = value;
    }
  }
  // Validate each field; fall back to the default for any invalid one.
  const shape = BrandConfigSchema.shape;
  const safe: Record<string, unknown> = {};
  for (const field of Object.keys(shape) as (keyof BrandConfig)[]) {
    const parsed = shape[field].safeParse(out[field]);
    safe[field] = parsed.success ? parsed.data : DEFAULT_BRAND[field];
  }
  return safe as BrandConfig;
}

/**
 * Brand-neutral technical identifiers. These must NOT change when the brand changes,
 * because they live on customers' websites and in stored data.
 */
export const TECH_IDS = {
  widgetElement: 'ai-assistant-widget',
  widgetGlobal: '__aiw',
  storagePrefix: 'aiw:',
  cssVarPrefix: '--aiw-',
  botPublicIdPrefix: 'bot_',
} as const;
