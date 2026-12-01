import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '@/lib/api';
import { Alert, Button, Field, Input } from '@/components/ui';
import { AuthLayout } from '@/layouts/auth-layout';

/** While emails are delivered manually (D2), a reset request goes to the platform admin. */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setState('busy');
    setError(null);
    try {
      await api('/v1/public/password-reset', { method: 'POST', json: { email }, auth: false });
      setState('done');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
      setState('idle');
    }
  }

  return (
    <AuthLayout title="Reset your password" footer={<Link to="/login" className="hover:underline">Back to sign in</Link>}>
      {state === 'done' ? (
        <Alert tone="success" title="Request received">
          If an account exists for that email, the team will send you a reset link personally. It usually arrives within a working day.
        </Alert>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Email" hint="We'll send a one-time reset link to this address.">
            {(id, d) => <Input id={id} aria-describedby={d} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <Button type="submit" loading={state === 'busy'} className="w-full">Request reset link</Button>
        </form>
      )}
    </AuthLayout>
  );
}
