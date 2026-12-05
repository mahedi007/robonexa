export interface Env {
  ENVIRONMENT: 'development' | 'production' | 'test';
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  SUPABASE_SECRET_KEY: string;
  DASHBOARD_URL: string;
  /** Comma-separated list of origins allowed to call dashboard routes. */
  DASHBOARD_ORIGINS: string;
  EMAIL_DELIVERY_MODE: string;
  PLATFORM_OWNER_EMAIL?: string;
  RATE_LIMITER?: DurableObjectNamespace;
  /** Workers AI binding ([ai] in wrangler.toml). */
  AI?: Ai;
  [key: `APP_BRAND_${string}`]: string | undefined;
}

export interface AuthUser {
  id: string;
  email: string | null;
}
