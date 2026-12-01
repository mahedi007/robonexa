import { useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { Alert, Button, Field, Input } from '@/components/ui';

export const MIN_PASSWORD = 10;

/** Shared by accept-invite and reset-password. The user is already signed in by the one-time link. */
export function SetPasswordForm({ submitLabel, onDone }: { submitLabel: string; onDone: () => Promise<void> | void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tooShort = password.length > 0 && password.length < MIN_PASSWORD;
  const mismatch = confirm.length > 0 && confirm !== password;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password.length < MIN_PASSWORD || password !== confirm) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setError(error.message);
      setBusy(false);
      return;
    }
    try { await onDone(); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="New password" hint={`At least ${MIN_PASSWORD} characters.`} error={tooShort ? `Use at least ${MIN_PASSWORD} characters.` : undefined}>
        {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={tooShort} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <Field label="Confirm password" error={mismatch ? 'Passwords do not match.' : undefined}>
        {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={mismatch} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
      </Field>
      <Button type="submit" loading={busy} disabled={password.length < MIN_PASSWORD || password !== confirm} className="w-full">{submitLabel}</Button>
    </form>
  );
}
