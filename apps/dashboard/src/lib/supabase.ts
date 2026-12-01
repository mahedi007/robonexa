import { createClient } from '@supabase/supabase-js';
import { env } from './env';

// Publishable key only. RLS in Postgres decides what this client can read or write.
export const supabase = createClient(env.supabaseUrl || 'http://localhost:54321', env.supabaseKey || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
});
