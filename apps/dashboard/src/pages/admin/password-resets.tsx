import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Alert, Button, Card, Dialog, EmptyState, PageHeader, Skeleton, Table, Td } from '@/components/ui';
import { DeliveryPanel } from '@/features/delivery-panel';
import type { ManualDelivery } from '@/lib/types';
import { fmtDate, useAdminAction, useResetRequests } from './hooks';

export function PasswordResetsPage() {
  const requests = useResetRequests();
  const generate = useAdminAction<{ delivery: ManualDelivery }>('password-resets');
  const [delivery, setDelivery] = useState<ManualDelivery | null>(null);
  return (
    <>
      <PageHeader title="Password resets" description="Requests from the “Forgot password” page. Only send links to the account's own email address." />
      {generate.isError && <div className="mb-4"><Alert tone="error">{(generate.error as Error).message}</Alert></div>}
      <Card>
        {requests.isLoading ? <div className="p-4"><Skeleton className="h-5" /></div>
          : (requests.data ?? []).length === 0 ? (
            <div className="p-4"><EmptyState icon={<KeyRound className="size-8" />} title="No open requests">Reset requests for existing accounts appear here.</EmptyState></div>
          ) : (
            <Table head={['Email', 'Requested', '']}>
              {requests.data!.map((r) => (
                <tr key={r.id}>
                  <Td className="font-medium text-zinc-900">{r.email}</Td>
                  <Td className="text-zinc-500">{fmtDate(r.created_at)}</Td>
                  <Td className="text-right">
                    <Button size="sm" loading={generate.isPending && generate.variables?.includes(r.id)}
                      onClick={() => generate.mutate(`/v1/admin/password-resets/${r.id}/link`, { onSuccess: (res) => setDelivery(res.delivery) })}>
                      Generate reset link
                    </Button>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
      </Card>
      <Dialog open={!!delivery} onClose={() => setDelivery(null)} title="Send the reset link" footer={<Button onClick={() => setDelivery(null)}>Done</Button>}>
        {delivery && <DeliveryPanel delivery={delivery} />}
      </Dialog>
    </>
  );
}
