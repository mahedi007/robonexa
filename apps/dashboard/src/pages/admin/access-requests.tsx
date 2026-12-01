import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Button, Card, EmptyState, PageHeader, Skeleton, Table, Td } from '@/components/ui';
import { fmtDate, useAccessRequests, useAdminAction, type AccessRequest } from './hooks';
import { NewInvitationDialog } from './invitations';

export function AccessRequestsPage() {
  const requests = useAccessRequests();
  const decline = useAdminAction('access-requests');
  const [inviting, setInviting] = useState<AccessRequest | null>(null);
  return (
    <>
      <PageHeader title="Access requests" description="Businesses that asked to join the beta from the public request form." />
      <Card>
        {requests.isLoading ? <div className="p-4"><Skeleton className="h-5" /></div>
          : (requests.data ?? []).length === 0 ? (
            <div className="p-4"><EmptyState icon={<UserPlus className="size-8" />} title="No new requests">New requests from the "Request access" page appear here.</EmptyState></div>
          ) : (
            <Table head={['Name', 'Business', 'Use case', 'Received', '']}>
              {requests.data!.map((r) => (
                <tr key={r.id}>
                  <Td><div className="font-medium text-zinc-900">{r.name}</div><div className="text-xs text-zinc-500">{r.email}</div></Td>
                  <Td>{r.company || '—'}{r.website && <div className="text-xs"><a className="text-zinc-500 hover:underline" href={r.website} target="_blank" rel="noopener noreferrer">{r.website.replace(/^https?:\/\//, '')}</a></div>}</Td>
                  <Td className="max-w-xs"><p className="line-clamp-2 text-zinc-600" title={r.use_case ?? ''}>{r.use_case || '—'}</p></Td>
                  <Td className="whitespace-nowrap text-zinc-500">{fmtDate(r.created_at)}</Td>
                  <Td className="whitespace-nowrap text-right">
                    <Button size="sm" onClick={() => setInviting(r)}>Invite</Button>{' '}
                    <Button size="sm" variant="ghost" onClick={() => decline.mutate(`/v1/admin/access-requests/${r.id}/decline`)}>Decline</Button>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
      </Card>
      {inviting && (
        <NewInvitationDialog open onClose={() => setInviting(null)}
          preset={{ email: inviting.email, orgName: inviting.company ?? '', accessRequestId: inviting.id }} />
      )}
    </>
  );
}
