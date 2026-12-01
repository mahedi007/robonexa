import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { useOrg } from '@/lib/org';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Field, Input, PageHeader, Select, Skeleton, Table, Td } from '@/components/ui';

export function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your profile and your workspace team." />
      <div className="space-y-6">
        <ProfileCard />
        <TeamCard />
      </div>
    </>
  );
}

function ProfileCard() {
  const { me, refreshMe } = useAuth();
  const [name, setName] = useState(me?.profile?.full_name ?? '');
  useEffect(() => setName(me?.profile?.full_name ?? ''), [me?.profile?.full_name]);
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('profiles').update({ full_name: name.trim() || null }).eq('id', me!.user.id);
      if (error) throw new Error(error.message);
      await refreshMe();
    },
  });
  return (
    <Card>
      <CardHeader title="Profile" />
      <form className="grid gap-4 p-4 sm:max-w-md" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Email" hint="Contact the platform team to change your sign-in email.">{(id, d) => <Input id={id} aria-describedby={d} value={me?.user.email ?? ''} disabled />}</Field>
        <Field label="Full name">{(id) => <Input id={id} maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        {save.isError && <Alert tone="error">{(save.error as Error).message}</Alert>}
        {save.isSuccess && <Alert tone="success">Saved.</Alert>}
        <div><Button type="submit" loading={save.isPending}>Save profile</Button></div>
      </form>
    </Card>
  );
}

interface MemberRow { user_id: string; role: string; created_at: string }
interface InviteRow { id: string; email: string; role: string; status: string; created_at: string }

function TeamCard() {
  const { current } = useOrg();
  const { me } = useAuth();
  const orgId = current?.organizations?.id;
  const canManage = current?.role === 'owner' || current?.role === 'admin';
  const qc = useQueryClient();

  const members = useQuery({
    queryKey: ['members', orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase.from('organization_members').select('user_id, role, created_at').eq('org_id', orgId!);
      if (error) throw new Error(error.message);
      const ids = (data as MemberRow[]).map((m) => m.user_id);
      const { data: profiles } = await supabase.from('profiles').select('id, full_name').in('id', ids);
      const names = new Map((profiles ?? []).map((p: { id: string; full_name: string | null }) => [p.id, p.full_name]));
      return (data as MemberRow[]).map((m) => ({ ...m, name: names.get(m.user_id) ?? null }));
    },
  });
  const invites = useQuery({
    queryKey: ['org-invites', orgId],
    enabled: !!orgId && canManage,
    queryFn: async () => {
      const { data, error } = await supabase.from('organization_invitations')
        .select('id, email, role, status, created_at').eq('org_id', orgId!).order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return data as InviteRow[];
    },
  });

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const invite = useMutation({
    mutationFn: async (e: FormEvent) => {
      e.preventDefault();
      const { error } = await supabase.from('organization_invitations').insert({ org_id: orgId, email: email.trim().toLowerCase(), role });
      if (error) throw new Error(error.code === '23505' ? 'There is already an open invitation for this email.' : error.message);
    },
    onSuccess: () => { setEmail(''); qc.invalidateQueries({ queryKey: ['org-invites', orgId] }); },
  });
  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('organization_invitations').update({ status: 'revoked' }).eq('id', id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['org-invites', orgId] }),
  });

  return (
    <Card>
      <CardHeader title="Team" description="People who can manage this workspace. During the beta, new teammates are approved by the platform team." />
      {members.isLoading ? <div className="space-y-2 p-4"><Skeleton className="h-5 w-1/2" /><Skeleton className="h-5 w-1/3" /></div> : (
        <Table head={['Member', 'Role', 'Joined']}>
          {(members.data ?? []).map((m) => (
            <tr key={m.user_id}>
              <Td>{m.user_id === me?.user.id ? <>{m.name ?? me.user.email} <span className="text-zinc-400">(you)</span></> : (m.name ?? 'Team member')}</Td>
              <Td><Badge>{m.role}</Badge></Td>
              <Td className="text-zinc-500">{new Date(m.created_at).toLocaleDateString()}</Td>
            </tr>
          ))}
        </Table>
      )}
      {canManage && (
        <div className="space-y-4 border-t border-zinc-100 p-4">
          <form onSubmit={(e) => invite.mutate(e)} className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1"><Field label="Invite by email">{(id) => <Input id={id} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field></div>
            <div className="w-32"><Field label="Role">{(id) => (
              <Select id={id} value={role} onChange={(e) => setRole(e.target.value as 'member' | 'admin')}><option value="member">Member</option><option value="admin">Admin</option></Select>
            )}</Field></div>
            <Button type="submit" loading={invite.isPending}><UserPlus className="size-4" aria-hidden />Invite</Button>
          </form>
          {invite.isError && <Alert tone="error">{(invite.error as Error).message}</Alert>}
          {invite.isSuccess && <Alert tone="success">Invitation created. It's waiting for approval by the platform team, who will send the link.</Alert>}
          {(invites.data?.length ?? 0) > 0 ? (
            <Table head={['Email', 'Role', 'Status', '']}>
              {invites.data!.map((i) => (
                <tr key={i.id}>
                  <Td>{i.email}</Td>
                  <Td><Badge>{i.role}</Badge></Td>
                  <Td><InviteStatus status={i.status} /></Td>
                  <Td className="text-right">
                    {(i.status === 'pending_approval' || i.status === 'approved') && (
                      <Button size="sm" variant="ghost" onClick={() => revoke.mutate(i.id)}>Revoke</Button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          ) : invites.isSuccess && <EmptyState title="No invitations yet">Invite a teammate to help manage your chatbot.</EmptyState>}
        </div>
      )}
    </Card>
  );
}

export function InviteStatus({ status }: { status: string }) {
  const map: Record<string, ['neutral' | 'green' | 'amber' | 'red' | 'blue', string]> = {
    pending_approval: ['amber', 'Awaiting approval'], approved: ['blue', 'Approved — link sent'], pending: ['amber', 'Pending'],
    accepted: ['green', 'Accepted'], revoked: ['neutral', 'Revoked'], expired: ['neutral', 'Expired'],
    new: ['amber', 'New'], invited: ['green', 'Invited'], declined: ['neutral', 'Declined'],
    open: ['amber', 'Open'], link_generated: ['green', 'Link generated'], dismissed: ['neutral', 'Dismissed'],
  };
  const [tone, label] = map[status] ?? ['neutral', status];
  return <Badge tone={tone}>{label}</Badge>;
}
