import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { Alert, Button, Card, CardHeader, Field, Input, PageHeader, Select, Skeleton } from '@/components/ui';

interface Settings {
  branding: { name?: string; shortName?: string; supportEmail?: string | null; accentColor?: string; poweredByText?: string };
  registration: { mode: 'invite_only' | 'waitlist' | 'open'; team_invites_require_admin_approval: boolean };
}

export function PlatformSettingsPage() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => api<Settings>('/v1/admin/settings') });
  return (
    <>
      <PageHeader title="Platform settings" description="Branding and registration. Changes apply immediately for everyone." />
      {settings.isLoading ? <Skeleton className="h-40" /> : settings.isError ? <Alert tone="error">{(settings.error as Error).message}</Alert> : (
        <div className="space-y-6">
          <BrandingCard initial={settings.data!.branding} onSaved={() => { qc.invalidateQueries({ queryKey: ['admin', 'settings'] }); qc.invalidateQueries({ queryKey: ['public-config'] }); }} />
          <RegistrationCard initial={settings.data!.registration} onSaved={() => { qc.invalidateQueries({ queryKey: ['admin', 'settings'] }); qc.invalidateQueries({ queryKey: ['public-config'] }); }} />
        </div>
      )}
    </>
  );
}

function useSave(key: string, onSaved: () => void) {
  return useMutation({ mutationFn: (value: unknown) => api(`/v1/admin/settings/${key}`, { method: 'PATCH', json: value }), onSuccess: onSaved });
}

function BrandingCard({ initial, onSaved }: { initial: Settings['branding']; onSaved: () => void }) {
  const [form, setForm] = useState({ name: '', shortName: '', supportEmail: '', accentColor: '#2563eb', poweredByText: '' });
  useEffect(() => setForm({
    name: initial.name ?? '', shortName: initial.shortName ?? '', supportEmail: initial.supportEmail ?? '',
    accentColor: initial.accentColor ?? '#2563eb', poweredByText: initial.poweredByText ?? '',
  }), [initial]);
  const save = useSave('branding', onSaved);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Card>
      <CardHeader title="Branding" description="The product name is provisional, so it lives here rather than in code." />
      <form className="grid gap-4 p-4 sm:grid-cols-2" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate({ ...form, supportEmail: form.supportEmail || null }); }}>
        <Field label="Product name">{(id) => <Input id={id} required maxLength={60} value={form.name} onChange={set('name')} />}</Field>
        <Field label="Short name">{(id) => <Input id={id} required maxLength={24} value={form.shortName} onChange={set('shortName')} />}</Field>
        <Field label="Support email" hint="Shown to customers. Optional.">{(id, d) => <Input id={id} aria-describedby={d} type="email" value={form.supportEmail} onChange={set('supportEmail')} />}</Field>
        <Field label="Accent colour">{(id) => (
          <div className="flex gap-2"><input type="color" aria-label="Pick accent colour" value={form.accentColor} onChange={set('accentColor')} className="h-9 w-10 rounded border border-zinc-200 bg-white p-1" />
          <Input id={id} pattern="^#[0-9a-fA-F]{6}$" value={form.accentColor} onChange={set('accentColor')} /></div>
        )}</Field>
        <Field label="“Powered by” text on the widget">{(id) => <Input id={id} maxLength={60} value={form.poweredByText} onChange={set('poweredByText')} />}</Field>
        <div className="sm:col-span-2 space-y-3">
          {save.isError && <Alert tone="error">{save.error instanceof ApiError ? save.error.message : 'Could not save.'}</Alert>}
          {save.isSuccess && <Alert tone="success">Branding saved.</Alert>}
          <Button type="submit" loading={save.isPending}>Save branding</Button>
        </div>
      </form>
    </Card>
  );
}

function RegistrationCard({ initial, onSaved }: { initial: Settings['registration']; onSaved: () => void }) {
  const [mode, setMode] = useState(initial.mode);
  const [approval, setApproval] = useState(initial.team_invites_require_admin_approval);
  useEffect(() => { setMode(initial.mode); setApproval(initial.team_invites_require_admin_approval); }, [initial]);
  const save = useSave('registration', onSaved);
  return (
    <Card>
      <CardHeader title="Registration" description="Who can create a workspace." />
      <form className="space-y-4 p-4 sm:max-w-md" onSubmit={(e) => { e.preventDefault(); save.mutate({ mode, team_invites_require_admin_approval: approval }); }}>
        <Field label="Mode" hint="Open registration also needs “Allow new users to sign up” turned on in Supabase and a real email provider.">
          {(id, d) => (
            <Select id={id} aria-describedby={d} value={mode} onChange={(e) => setMode(e.target.value as Settings['registration']['mode'])}>
              <option value="invite_only">Invite only (beta)</option>
              <option value="waitlist">Waitlist</option>
              <option value="open">Open registration</option>
            </Select>
          )}
        </Field>
        <label className="flex items-start gap-2 text-sm text-zinc-700">
          <input type="checkbox" className="mt-0.5" checked={approval} onChange={(e) => setApproval(e.target.checked)} />
          <span>Team invitations need my approval</span>
        </label>
        {mode === 'open' && <Alert>Before opening registration: connect a transactional email provider so new users receive verification emails.</Alert>}
        {save.isError && <Alert tone="error">{save.error instanceof ApiError ? save.error.message : 'Could not save.'}</Alert>}
        {save.isSuccess && <Alert tone="success">Registration settings saved.</Alert>}
        <Button type="submit" loading={save.isPending}>Save registration</Button>
      </form>
    </Card>
  );
}
