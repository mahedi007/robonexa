import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfigProvider } from '@/lib/config';
import { AuthProvider } from '@/lib/auth';
import { OrgProvider } from '@/lib/org';
import { configMissing } from '@/lib/env';
import { Alert, Spinner } from '@/components/ui';
import { AppShell } from '@/layouts/app-shell';
import { HomeRedirect, RequirePlatformAdmin, RequireSession, RequireWorkspace } from '@/routes/guards';
import { LoginPage } from '@/pages/auth/login';
import { ForgotPasswordPage } from '@/pages/auth/forgot-password';
import { ResetPasswordPage } from '@/pages/auth/reset-password';
import { AcceptInvitePage } from '@/pages/auth/accept-invite';
import { RequestAccessPage } from '@/pages/auth/request-access';
import { InviteRequiredPage } from '@/pages/auth/invite-required';
import { OverviewPage } from '@/pages/app/overview';
import { SettingsPage } from '@/pages/app/settings';
import { AnalyticsPage, BillingPage, IntegrationsPage, UsagePage } from '@/pages/app/sections';
import { KnowledgePage } from '@/pages/app/knowledge';
import { ConversationsPage, LeadsPage } from '@/pages/app/inbox';
import { ChatbotsListPage } from '@/pages/app/chatbots/list';
import { ChatbotDetailPage } from '@/pages/app/chatbots/detail';
const InvitationsPage = lazy(() => import('@/pages/admin/invitations').then((m) => ({ default: m.InvitationsPage })));
const AccessRequestsPage = lazy(() => import('@/pages/admin/access-requests').then((m) => ({ default: m.AccessRequestsPage })));
const TeamApprovalsPage = lazy(() => import('@/pages/admin/team-approvals').then((m) => ({ default: m.TeamApprovalsPage })));
const PasswordResetsPage = lazy(() => import('@/pages/admin/password-resets').then((m) => ({ default: m.PasswordResetsPage })));
const PlatformSettingsPage = lazy(() => import('@/pages/admin/platform-settings').then((m) => ({ default: m.PlatformSettingsPage })));

/** Admin screens are only downloaded by platform admins. */
const lazyPage = (node: ReactNode) => <Suspense fallback={<Spinner />}>{node}</Suspense>;

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (n, err) => n < 2 && !(err as { status?: number }).status, refetchOnWindowFocus: false } },
});

export const routes = [
  { path: '/', element: <HomeRedirect /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/forgot-password', element: <ForgotPasswordPage /> },
  { path: '/reset-password', element: <ResetPasswordPage /> },
  { path: '/accept-invite', element: <AcceptInvitePage /> },
  { path: '/request-access', element: <RequestAccessPage /> },
  { path: '/invite-required', element: <RequireSession><InviteRequiredPage /></RequireSession> },
  {
    path: '/app',
    element: <RequireSession><RequireWorkspace><AppShell area="app" /></RequireWorkspace></RequireSession>,
    children: [
      { index: true, element: <OverviewPage /> },
      { path: 'chatbots', element: <ChatbotsListPage /> },
      { path: 'chatbots/:id', element: <ChatbotDetailPage /> },
      { path: 'knowledge', element: <KnowledgePage /> },
      { path: 'integrations', element: <IntegrationsPage /> },
      { path: 'conversations', element: <ConversationsPage /> },
      { path: 'leads', element: <LeadsPage /> },
      { path: 'analytics', element: <AnalyticsPage /> },
      { path: 'usage', element: <UsagePage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'billing', element: <BillingPage /> },
    ],
  },
  {
    path: '/admin',
    element: <RequireSession><RequirePlatformAdmin><AppShell area="admin" /></RequirePlatformAdmin></RequireSession>,
    children: [
      { index: true, element: <Navigate to="invitations" replace /> },
      { path: 'invitations', element: lazyPage(<InvitationsPage />) },
      { path: 'access-requests', element: lazyPage(<AccessRequestsPage />) },
      { path: 'team-approvals', element: lazyPage(<TeamApprovalsPage />) },
      { path: 'password-resets', element: lazyPage(<PasswordResetsPage />) },
      { path: 'settings', element: lazyPage(<PlatformSettingsPage />) },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
];

export function App() {
  if (configMissing) {
    return (
      <div className="mx-auto max-w-lg p-8">
        <Alert tone="error" title="Dashboard is not configured">
          Set VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and VITE_API_URL in Cloudflare Pages → Settings → Environment variables, then redeploy. See docs/deployment.md.
        </Alert>
      </div>
    );
  }
  return (
    <QueryClientProvider client={queryClient}>
      <ConfigProvider>
        <AuthProvider>
          <OrgProvider>
            <RouterProvider router={createBrowserRouter(routes)} />
          </OrgProvider>
        </AuthProvider>
      </ConfigProvider>
    </QueryClientProvider>
  );
}
