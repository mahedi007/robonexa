/** Build-time configuration (Cloudflare Pages environment variables). Only public values belong here. */
function required(name: string, value: string | undefined): string {
  if (!value) {
    // Shown in the UI by <ConfigError/> rather than crashing silently.
    console.error(`Missing ${name}. Set it in Cloudflare Pages → Settings → Environment variables.`);
    return '';
  }
  return value;
}
export const env = {
  supabaseUrl: required('VITE_SUPABASE_URL', import.meta.env.VITE_SUPABASE_URL),
  supabaseKey: required('VITE_SUPABASE_PUBLISHABLE_KEY', import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY),
  apiUrl: required('VITE_API_URL', import.meta.env.VITE_API_URL)?.replace(/\/$/, ''),
};
export const configMissing = !env.supabaseUrl || !env.supabaseKey || !env.apiUrl;
