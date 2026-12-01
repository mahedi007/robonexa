import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { useConfig } from '@/lib/config';
import { Alert, Button, Field, Input } from '@/components/ui';
import { AuthLayout } from '@/layouts/auth-layout';

export function LoginPage() {
  const { session } = useAuth();
  const { registration } = useConfig();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (session) return <Navigate to={from} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setBusy(false);
    if (error) setError(error.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : error.message);
    else navigate(from, { replace: true });
  }

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Welcome back."
      footer={registration.mode === 'open'
        ? <>New here? <Link className="font-medium text-zinc-900 hover:underline" to="/request-access">Create an account</Link></>
        : <>No account yet? <Link className="font-medium text-zinc-900 hover:underline" to="/request-access">Request access</Link></>}
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Email">{(id) => <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Password">{(id) => <Input id={id} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Button type="submit" loading={busy} className="w-full">Sign in</Button>
        <p className="text-center text-sm"><Link to="/forgot-password" className="text-zinc-500 hover:text-zinc-900 hover:underline">Forgot password?</Link></p>
      </form>
    </AuthLayout>
  );
}
