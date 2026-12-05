/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_API_URL?: string;
  readonly VITE_BRAND_NAME?: string;
  /** Where widget.js is served. Defaults to the dashboard's own address. */
  readonly VITE_WIDGET_URL?: string;
}
