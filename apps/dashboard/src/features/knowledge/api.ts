import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface Capacity {
  pages_used: number; pages_limit: number | null; documents_used: number; documents_limit: number | null;
  websites_used: number; websites_limit: number | null; bytes_used: number; bytes_limit: number | null;
}
export interface Source {
  id: string; type: 'website' | 'url' | 'sitemap' | 'pdf' | 'docx' | 'txt' | 'text' | 'faq';
  title: string | null; url: string | null; status: 'pending' | 'processing' | 'ready' | 'error'; error: string | null;
  page_count: number; chunk_count: number; bytes: number; last_synced_at: string | null; created_at: string;
}
export interface Faq { id: string; question: string; answer: string; position: number }
export interface KnowledgeData { capacity: Capacity; sources: Source[]; faqs: Faq[]; canManage: boolean }
export interface DocumentRow {
  id: string; title: string | null; source_url: string | null; status: string; error: string | null;
  http_status: number | null; token_count: number; depth: number; fetched_at: string | null; lang: string | null;
}

const base = (botId: string) => `/v1/bots/${botId}/knowledge`;

export function useKnowledge(botId: string | undefined) {
  return useQuery({
    queryKey: ['knowledge', botId],
    enabled: !!botId,
    queryFn: () => api<KnowledgeData>(base(botId!)),
    // Poll while anything is still being processed.
    refetchInterval: (q) => (q.state.data?.sources.some((s) => s.status === 'processing' || s.status === 'pending') ? 3000 : false),
  });
}

export function useDocuments(botId: string, sourceId: string | null) {
  return useQuery({
    queryKey: ['knowledge-docs', botId, sourceId],
    enabled: !!sourceId,
    queryFn: () => api<{ documents: DocumentRow[] }>(`${base(botId)}/${sourceId}/documents`).then((r) => r.documents),
    refetchInterval: (q) => (q.state.data?.some((d) => ['pending', 'processing', 'embedding'].includes(d.status)) ? 3000 : false),
  });
}

function useKnowledgeMutation<V, R>(botId: string, fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ['knowledge', botId] }) });
}

export const useAddWebsite = (botId: string) =>
  useKnowledgeMutation(botId, (v: { url: string; mode: 'single' | 'site' }) =>
    api<{ id: string; pagesQueued: number; usedSitemap: boolean; limitReached: boolean }>(`${base(botId)}/website`, { method: 'POST', json: v }));
export const useUploadFile = (botId: string) =>
  useKnowledgeMutation(botId, (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api<{ id: string }>(`${base(botId)}/files`, { method: 'POST', body: form });
  });
export const useAddText = (botId: string) =>
  useKnowledgeMutation(botId, (v: { title: string; content: string }) => api(`${base(botId)}/text`, { method: 'POST', json: v }));
export const useSaveFaq = (botId: string) =>
  useKnowledgeMutation(botId, (v: { id?: string; question: string; answer: string }) =>
    v.id ? api(`${base(botId)}/faqs/${v.id}`, { method: 'PATCH', json: { question: v.question, answer: v.answer } })
      : api(`${base(botId)}/faqs`, { method: 'POST', json: { question: v.question, answer: v.answer } }));
export const useDeleteFaq = (botId: string) =>
  useKnowledgeMutation(botId, (id: string) => api(`${base(botId)}/faqs/${id}`, { method: 'DELETE' }));
export const useRefreshSource = (botId: string) =>
  useKnowledgeMutation(botId, (id: string) => api(`${base(botId)}/${id}/refresh`, { method: 'POST' }));
export const useDeleteSource = (botId: string) =>
  useKnowledgeMutation(botId, (id: string) => api(`${base(botId)}/${id}`, { method: 'DELETE' }));

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const SOURCE_LABEL: Record<Source['type'], string> = {
  website: 'Website', url: 'Web page', sitemap: 'Sitemap', pdf: 'PDF', docx: 'Word', txt: 'Text file', text: 'Text', faq: 'FAQs',
};
