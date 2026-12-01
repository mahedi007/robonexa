import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Alert, Badge, Button, Card, Dialog, EmptyState, PageHeader, Skeleton, Table, Td } from '@/components/ui';
import { DeliveryPanel } from '@/features/delivery-panel';
import type { ManualDelivery } from '@/lib/types';
import { fmtDate, useAdminAction, useOrgInvitations } from './hooks';

export function TeamApprovalsPage() {
  const pending = useOrgInvitations();
  const approve = useAdminAction<{ id: string; delivery: ManualDelivery }>('org-invitations');
  const [delivery, setDelivery] = useState<ManualDelivery | null>(null);
  return (
    <>
      <PageHeader title="Team approvals" description="Teammates invited by workspace owners. Approving creates a link for you to send." />
      {approve.isError && <div className="mb-4"><Alert tone="error">{(approve.error as Error).message}</Alert></div>}
      <Card>
        {pending.isLoading ? <div className="p-4"><Skeleton className="h-5" /></div>
          : (pending.data ?? []).length === 0 ? (
            <div className="p-4"><EmptyState icon={<ShieldCheck className="size-8" />} title="Nothing to approve">Team invitations waiting for approval appear here.</EmptyState></div>
          ) : (
            <Table head={['Email', 'Workspace', 'Role', 'Requested', '']}>
              {pending.data!.map((i) => (
                <tr key={i.id}>
                  <Td className="font-medium text-zinc-900">{i.email}</Td>
                  <Td>{i.organizations?.name ?? '—'}</Td>
                  <Td><Badge>{i.role}</Badge></Td>
                  <Td className="text-zinc-500">{fmtDate(i.created_at)}</Td>
                  <Td className="text-right">
                    <Button size="sm" loading={approve.isPending && approve.variables?.includes(i.id)}
                      onClick={() => approve.mutate(`/v1/admin/org-invitations/${i.id}/approve`, { onSuccess: (r) => setDelivery(r.delivery) })}>
                      Approve &amp; get link
                    </Button>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
      </Card>
      <Dialog open={!!delivery} onClose={() => setDelivery(null)} title="Send the team invitation" footer={<Button onClick={() => setDelivery(null)}>Done</Button>}>
        {delivery && <DeliveryPanel delivery={delivery} />}
      </Dialog>
    </>
  );
}
