import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { ManualDelivery } from '@/lib/types';

export interface PlatformInvitation { id: string; email: string; org_name: string | null; status: string; expires_at: string; created_at: string; accepted_at: string | null }
export interface AccessRequest { id: string; name: string; email: string; company: string | null; website: string | null; use_case: string | null; status: string; created_at: string }
export interface OrgInvitation { id: string; email: string; role: string; status: string; created_at: string; organizations: { name: string } | null }
export interface ResetRequest { id: string; email: string; status: string; created_at: string }
export interface CreateInvitation { email: string; orgName?: string; expiresInDays: number; note?: string; accessRequestId?: string }

const list = <T,>(key: string, path: string) => () =>
  useQuery({ queryKey: ['admin', key], queryFn: async () => (await api<{ items: T[] }>(path)).items });

export const useInvitations = list<PlatformInvitation>('invitations', '/v1/admin/invitations');
export const useAccessRequests = list<AccessRequest>('access-requests', '/v1/admin/access-requests?status=new');
export const useOrgInvitations = list<OrgInvitation>('org-invitations', '/v1/admin/org-invitations?status=pending_approval');
export const useResetRequests = list<ResetRequest>('password-resets', '/v1/admin/password-resets?status=open');

export function useCreateInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateInvitation) => api<{ id: string; delivery: ManualDelivery }>('/v1/admin/invitations', { method: 'POST', json: input }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin'] }); },
  });
}
export function useAdminAction<T = { ok: true }>(key: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (path: string) => api<T>(path, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', key] }),
  });
}
export const fmtDate = (s: string) => new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
