import { useState, type FormEvent } from 'react';
import { Mail, Plus } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { Alert, Button, Card, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, Table, Td } from '@/components/ui';
import { DeliveryPanel } from '@/features/delivery-panel';
import { InviteStatus } from '@/pages/app/settings';
import { fmtDate, useAdminAction, useCreateInvitation, useInvitations, type CreateInvitation } from './hooks';

export function InvitationsPage() {
  const invitations = useInvitations();
  const revoke = useAdminAction('invitations');
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader
        title="Invitations"
        description="Invite beta customers. Each invitation creates a workspace when accepted."
        actions={<Button onClick={() => setOpen(true)}><Plus className="size-4" aria-hidden />New invitation</Button>}
      />
      <Card>
        {invitations.isLoading ? <div className="space-y-2 p-4"><Skeleton className="h-5" /><Skeleton className="h-5 w-2/3" /></div>
          : invitations.isError ? <div className="p-4"><Alert tone="error">{(invitations.error as Error).message}</Alert></div>
          : invitations.data!.length === 0 ? (
            <div className="p-4"><EmptyState icon={<Mail className="size-8" />} title="No invitations yet" action={<Button onClick={() => setOpen(true)}>Invite your first customer</Button>}>
              Invite a business by email. You'll get a link to send them from your own Gmail.
            </EmptyState></div>
          ) : (
            <Table head={['Email', 'Workspace', 'Status', 'Expires', '']}>
              {invitations.data!.map((i) => (
                <tr key={i.id}>
                  <Td className="font-medium text-zinc-900">{i.email}</Td>
                  <Td>{i.org_name ?? <span className="text-zinc-400">—</span>}</Td>
                  <Td><InviteStatus status={i.status} /></Td>
                  <Td className="text-zinc-500">{i.status === 'pending' ? fmtDate(i.expires_at) : '—'}</Td>
                  <Td className="text-right">{i.status === 'pending' && (
                    <Button size="sm" variant="ghost" loading={revoke.isPending && revoke.variables === `/v1/admin/invitations/${i.id}/revoke`}
                      onClick={() => revoke.mutate(`/v1/admin/invitations/${i.id}/revoke`)}>Revoke</Button>
                  )}</Td>
                </tr>
              ))}
            </Table>
          )}
      </Card>
      <NewInvitationDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function NewInvitationDialog({ open, onClose, preset }: { open: boolean; onClose: () => void; preset?: Partial<CreateInvitation> }) {
  const create = useCreateInvitation();
  const [form, setForm] = useState({ email: preset?.email ?? '', orgName: preset?.orgName ?? '', expiresInDays: 7 });
  const close = () => { create.reset(); setForm({ email: '', orgName: '', expiresInDays: 7 }); onClose(); };

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate({ email: form.email, orgName: form.orgName || undefined, expiresInDays: form.expiresInDays, accessRequestId: preset?.accessRequestId });
  }

  return (
    <Dialog open={open} onClose={close} title={create.data ? 'Send the invitation' : 'New invitation'}
      description={create.data ? undefined : 'The invitee sets a password and their workspace is created on the beta plan.'}
      footer={create.data ? <Button onClick={close}>Done</Button> : (
        <><Button variant="secondary" onClick={close}>Cancel</Button><Button type="submit" form="new-invite" loading={create.isPending}>Create invitation</Button></>
      )}
    >
      {create.data ? <DeliveryPanel delivery={create.data.delivery} /> : (
        <form id="new-invite" onSubmit={submit} className="space-y-4">
          {create.isError && <Alert tone="error">{create.error instanceof ApiError ? create.error.message : 'Could not create the invitation.'}</Alert>}
          <Field label="Email">{(id) => <Input id={id} type="email" required autoFocus value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
          <Field label="Workspace name" hint="Usually the business name. The invitee can rename it later.">
            {(id, d) => <Input id={id} aria-describedby={d} maxLength={120} value={form.orgName} onChange={(e) => setForm({ ...form, orgName: e.target.value })} />}
          </Field>
          <Field label="Link valid for">{(id) => (
            <Select id={id} value={form.expiresInDays} onChange={(e) => setForm({ ...form, expiresInDays: Number(e.target.value) })}>
              {[3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} days</option>)}
            </Select>
          )}</Field>
        </form>
      )}
    </Dialog>
  );
}
