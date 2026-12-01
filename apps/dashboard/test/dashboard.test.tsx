import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Me } from '@/lib/types';

// --- auth mock -------------------------------------------------------------
let authState: { session: unknown; loading: boolean; me?: Me; meLoading: boolean };
vi.mock('@/lib/auth', () => ({ useAuth: () => authState }));

import { DeliveryPanel } from '@/features/delivery-panel';
import { RequirePlatformAdmin, RequireSession, RequireWorkspace } from '@/routes/guards';
import { SetPasswordForm } from '@/pages/auth/set-password-form';
import { friendly } from '@/lib/api';

const me = (over: Partial<Me> = {}): Me => ({
  user: { id: 'u1', email: 'owner@shop.test' }, profile: null, memberships: [], isPlatformAdmin: false, ...over,
});
const member = { role: 'owner' as const, organizations: { id: 'o1', name: 'Shop', slug: 'shop', status: 'active' as const } };

function renderAt(path: string, element: React.ReactNode) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/protected" element={element} />
        <Route path="/login" element={<p>login page</p>} />
        <Route path="/invite-required" element={<p>invite required</p>} />
        <Route path="/admin/invitations" element={<p>admin home</p>} />
        <Route path="/app" element={<p>app home</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => { authState = { session: { user: { id: 'u1' } }, loading: false, me: me(), meLoading: false }; });

describe('route guards', () => {
  it('sends signed-out visitors to login', () => {
    authState.session = null;
    renderAt('/protected', <RequireSession><p>secret</p></RequireSession>);
    expect(screen.getByText('login page')).toBeInTheDocument();
  });
  it('sends signed-in users without a workspace to "invite required" (invite-only beta)', () => {
    renderAt('/protected', <RequireWorkspace><p>workspace</p></RequireWorkspace>);
    expect(screen.getByText('invite required')).toBeInTheDocument();
  });
  it('sends a platform admin without a workspace to the admin area', () => {
    authState.me = me({ isPlatformAdmin: true });
    renderAt('/protected', <RequireWorkspace><p>workspace</p></RequireWorkspace>);
    expect(screen.getByText('admin home')).toBeInTheDocument();
  });
  it('lets workspace members in', () => {
    authState.me = me({ memberships: [member] });
    renderAt('/protected', <RequireWorkspace><p>workspace</p></RequireWorkspace>);
    expect(screen.getByText('workspace')).toBeInTheDocument();
  });
  it('keeps non-admins out of admin screens', () => {
    authState.me = me({ memberships: [member] });
    renderAt('/protected', <RequirePlatformAdmin><p>admin</p></RequirePlatformAdmin>);
    expect(screen.getByText('app home')).toBeInTheDocument();
  });
});

describe('DeliveryPanel (manual email delivery)', () => {
  it('offers a Gmail draft and copy actions, and says nothing was sent', () => {
    render(<DeliveryPanel delivery={{
      mode: 'manual_link', to: 'rina@shop.test', subject: 'Your invitation', body: 'Hi,\n\nlink',
      link: 'https://x.supabase.co/auth/v1/verify?token=abc', gmailComposeUrl: 'https://mail.google.com/mail/?view=cm&to=rina%40shop.test',
      mailtoUrl: 'mailto:rina%40shop.test',
    }} />);
    expect(screen.getByText(/not sent yet/i)).toBeInTheDocument();
    const gmail = screen.getByRole('link', { name: /open draft in gmail/i });
    expect(gmail).toHaveAttribute('href', expect.stringContaining('mail.google.com'));
    expect(gmail).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(screen.getByRole('button', { name: /copy link/i })).toBeInTheDocument();
  });
});

describe('SetPasswordForm', () => {
  it('blocks short or mismatched passwords', async () => {
    const user = userEvent.setup();
    render(<SetPasswordForm submitLabel="Save" onDone={() => {}} />);
    const submit = screen.getByRole('button', { name: 'Save' });
    await user.type(screen.getByLabelText('New password'), 'short');
    expect(screen.getByText(/at least 10 characters/i, { selector: 'p.text-red-600' })).toBeInTheDocument();
    expect(submit).toBeDisabled();
    await user.clear(screen.getByLabelText('New password'));
    await user.type(screen.getByLabelText('New password'), 'long-enough-pass');
    await user.type(screen.getByLabelText('Confirm password'), 'different-pass!!');
    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
    expect(submit).toBeDisabled();
  });
});

describe('error messages', () => {
  it('maps API error codes to plain language', () => {
    expect(friendly('invite_invalid')).toMatch(/no longer valid/);
    expect(friendly('unknown_code', 'Server said no')).toBe('Server said no');
    expect(friendly()).toMatch(/something went wrong/i);
  });
});
