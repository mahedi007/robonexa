import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useOrg } from '@/lib/org';
import { api, ApiError } from '@/lib/api';
import { Alert, Spinner } from '@/components/ui';
import { AuthLayout } from '@/layouts/auth-layout';
import { SetPasswordForm } from './set-password-form';

/**
 * Landing page of an invitation link. Supabase signs the invitee in from the link (URL hash);
 * the `t` query parameter is our own single-use invitation token.
 */
export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const kind = params.get('k') === 'org' ? 'org' : 'platform';
  const { session, loading, refreshMe } = useAuth();
  const { select } = useOrg();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  if (loading) return <AuthLayout title="Accept invitation"><Spinner label="Checking your link" /></AuthLayout>;

  if (!token || !session) {
    return (
      <AuthLayout title="Invitation link not valid" footer={<Link to="/login" className="hover:underline">Go to sign in</Link>}>
        <Alert tone="error">
          This link has expired or was already used. Invitation links work once. Ask the person who invited you for a new one.
        </Alert>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={kind === 'org' ? 'Join your team' : 'Welcome — set up your account'} subtitle={<>Signed in as <span className="font-medium text-zinc-700">{session.user.email}</span>. Choose a password to finish.</>}>
      {error && <div className="mb-4"><Alert tone="error">{error}</Alert></div>}
      <SetPasswordForm
        submitLabel="Set password and continue"
        onDone={async () => {
          try {
            const { orgId } = await api<{ orgId: string }>('/v1/invitations/accept', { method: 'POST', json: { token, kind } });
            await refreshMe();
            select(orgId);
            navigate('/app', { replace: true });
          } catch (err) {
            setError(err instanceof ApiError ? err.message : 'Could not accept the invitation.');
          }
        }}
      />
    </AuthLayout>
  );
}
