import { env } from './env';
import { supabase } from './supabase';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

/** Calls the API Worker with the signed-in user's access token. */
export async function api<T>(path: string, init: RequestInit & { json?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.json !== undefined) headers.set('content-type', 'application/json');
  if (init.auth !== false) {
    const { data } = await supabase.auth.getSession();
    if (data.session) headers.set('authorization', `Bearer ${data.session.access_token}`);
  }
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}${path}`, {
      ...init,
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
  } catch {
    throw new ApiError(0, 'network', 'Could not reach the server. Check your connection and try again.');
  }
  const text = await res.text();
  const body = text ? safeJson(text) : null;
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'http_error', friendly(err?.code, err?.message), err?.details);
  }
  return body as T;
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

const MESSAGES: Record<string, string> = {
  invite_invalid: 'This invitation link is no longer valid. Ask the team for a new one.',
  forbidden: "You don't have access to this.",
  unauthenticated: 'Your session has expired. Please sign in again.',
  rate_limited: 'Too many attempts. Please wait a little and try again.',
  registration_closed: 'Registration is by invitation only right now.',
  validation_failed: 'Please check the highlighted fields.',
  quota_exhausted: 'Your plan limit has been reached.',
};
export function friendly(code?: string, fallback?: string): string {
  return (code && MESSAGES[code]) || fallback || 'Something went wrong. Please try again.';
}
