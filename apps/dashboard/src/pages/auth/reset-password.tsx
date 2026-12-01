import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { Alert, Spinner } from '@/components/ui';
import { AuthLayout } from '@/layouts/auth-layout';
import { SetPasswordForm } from './set-password-form';

export function ResetPasswordPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [done, setDone] = useState(false);
  if (loading) return <AuthLayout title="Reset password"><Spinner /></AuthLayout>;
  if (!session) {
    return (
      <AuthLayout title="Reset link not valid" footer={<Link to="/forgot-password" className="hover:underline">Request a new link</Link>}>
        <Alert tone="error">This reset link has expired or was already used.</Alert>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Choose a new password">
      {done ? <Alert tone="success">Password updated.</Alert> : (
        <SetPasswordForm submitLabel="Update password" onDone={() => { setDone(true); setTimeout(() => navigate('/', { replace: true }), 800); }} />
      )}
    </AuthLayout>
  );
}
