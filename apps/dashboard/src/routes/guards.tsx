import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { Alert, Spinner } from '@/components/ui';

function FullPage({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center p-6">{children}</div>;
}

/** Signed-in users only. */
export function RequireSession({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPage><Spinner /></FullPage>;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

/** Workspace members only; everyone else is sent to "invite required" (invite-only beta, D4). */
export function RequireWorkspace({ children }: { children: ReactNode }) {
  const { me, meLoading } = useAuth();
  if (meLoading || !me) return <MeState />;
  if (!me.memberships.some((m) => m.organizations)) {
    return <Navigate to={me.isPlatformAdmin ? '/admin/invitations' : '/invite-required'} replace />;
  }
  return <>{children}</>;
}

/** UI gate only. Every admin API call is also checked server-side against platform_admins. */
export function RequirePlatformAdmin({ children }: { children: ReactNode }) {
  const { me, meLoading } = useAuth();
  if (meLoading || !me) return <MeState />;
  if (!me.isPlatformAdmin) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

function MeState() {
  const { meLoading } = useAuth();
  return <FullPage>{meLoading ? <Spinner /> : <div className="max-w-sm"><Alert tone="error" title="Couldn't load your account">Check your connection and refresh the page.</Alert></div>}</FullPage>;
}

/** Root: send people where they belong. */
export function HomeRedirect() {
  const { session, loading, me, meLoading } = useAuth();
  if (loading || (session && (meLoading || !me))) return <FullPage><Spinner /></FullPage>;
  if (!session) return <Navigate to="/login" replace />;
  if (me!.memberships.some((m) => m.organizations)) return <Navigate to="/app" replace />;
  return <Navigate to={me!.isPlatformAdmin ? '/admin/invitations' : '/invite-required'} replace />;
}
