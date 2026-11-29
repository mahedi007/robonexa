import type { Context } from 'hono';
import { AppError, ERROR_CODES, type ErrorCode } from '@robonexa/shared';
import { ZodError } from 'zod';

export type ApiError = { error: { code: ErrorCode; message: string; requestId?: string; details?: unknown } };

export function errorResponse(c: Context, err: unknown): Response {
  const requestId = c.get('requestId') as string | undefined;
  if (err instanceof AppError) {
    return c.json<ApiError>({ error: { code: err.code, message: err.message, requestId, details: err.details } }, err.status as 400);
  }
  if (err instanceof ZodError) {
    return c.json<ApiError>({ error: { code: 'validation_failed', message: 'Invalid request', requestId,
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } }, 422);
  }
  // Never leak provider internals or stack traces (security checklist).
  console.error(JSON.stringify({ level: 'error', requestId, message: err instanceof Error ? err.message : String(err) }));
  return c.json<ApiError>({ error: { code: 'internal', message: 'Something went wrong', requestId } }, ERROR_CODES.internal);
}

/** Map Postgres function errors (raise exception 'invite_invalid' …) to API errors. */
export function mapDbError(message: string): AppError {
  const known: Record<string, ErrorCode> = {
    invite_invalid: 'invite_invalid', invite_expired: 'invite_invalid', invite_email_mismatch: 'forbidden',
    registration_closed: 'registration_closed', forbidden: 'forbidden', unauthenticated: 'unauthenticated',
  };
  for (const [needle, code] of Object.entries(known)) if (message.includes(needle)) return new AppError(code, needle);
  if (message.includes('plan limit reached')) return new AppError('quota_exhausted', 'Plan limit reached');
  return new AppError('internal', 'Database error');
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
