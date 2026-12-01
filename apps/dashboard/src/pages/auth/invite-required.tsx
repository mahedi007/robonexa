import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { Alert, Button } from '@/components/ui';
import { AuthLayout } from '@/layouts/auth-layout';

export function InviteRequiredPage() {
  const { me, signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <AuthLayout title="You're signed in, but not in a workspace yet" footer={<Link to="/request-access" className="hover:underline">Request access</Link>}>
      <div className="space-y-4">
        <Alert>
          <span className="font-medium">{me?.user.email}</span> isn't part of any workspace. During the beta, workspaces are created by invitation.
          If you received an invitation email, open its link again.
        </Alert>
        <Button variant="secondary" className="w-full" onClick={async () => { await signOut(); navigate('/login'); }}>Sign out</Button>
      </div>
    </AuthLayout>
  );
}
