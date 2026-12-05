import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

/** Conversations and leads are read straight from Postgres with the user's session (RLS: workspace members only). */
export interface ConversationRow {
  id: string; bot_id: string; status: 'open' | 'escalated' | 'closed'; dominant_lang: string | null;
  user_message_count: number; ai_message_count: number; lead_id: string | null; page_url: string | null;
  started_at: string; last_message_at: string; chatbots: { name: string } | null;
}
export interface MessageRow {
  id: number; role: 'user' | 'assistant' | 'tool' | 'event'; content: string; lang: string | null;
  citations: { n: number; title: string; url: string | null }[] | null; model: string | null; neurons: number | null;
  latency_ms: number | null; retrieval_top_score: number | null; answer_kind: string | null; created_at: string;
}
export interface LeadRow {
  id: string; bot_id: string; conversation_id: string | null; name: string | null; email: string | null; phone: string | null;
  company: string | null; requirements: string | null; consent_text: string; consent_at: string; source: string;
  status: 'new' | 'contacted' | 'qualified' | 'won' | 'lost'; created_at: string; chatbots: { name: string } | null;
}

async function run<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

export function useConversations(orgId: string | undefined) {
  return useQuery({
    queryKey: ['conversations', orgId],
    enabled: !!orgId,
    refetchInterval: 15000,
    queryFn: () => run(supabase.from('conversations')
      .select('id, bot_id, status, dominant_lang, user_message_count, ai_message_count, lead_id, page_url, started_at, last_message_at, chatbots(name)')
      .eq('org_id', orgId!).order('last_message_at', { ascending: false }).limit(200)) as unknown as Promise<ConversationRow[]>,
  });
}

export function useMessages(conversationId: string | null) {
  return useQuery({
    queryKey: ['messages', conversationId],
    enabled: !!conversationId,
    queryFn: () => run(supabase.from('messages')
      .select('id, role, content, lang, citations, model, neurons, latency_ms, retrieval_top_score, answer_kind, created_at')
      .eq('conversation_id', conversationId!).order('id', { ascending: true }).limit(500)) as Promise<MessageRow[]>,
  });
}

export function useLeads(orgId: string | undefined) {
  return useQuery({
    queryKey: ['leads', orgId],
    enabled: !!orgId,
    refetchInterval: 30000,
    queryFn: () => run(supabase.from('leads')
      .select('id, bot_id, conversation_id, name, email, phone, company, requirements, consent_text, consent_at, source, status, created_at, chatbots(name)')
      .eq('org_id', orgId!).order('created_at', { ascending: false }).limit(500)) as unknown as Promise<LeadRow[]>,
  });
}

export function useUpdateLeadStatus(orgId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: LeadRow['status'] }) => run(supabase.from('leads').update({ status }).eq('id', id).select('id')),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['leads', orgId] }),
  });
}

/** CSV with formula-injection protection (cells starting with = + - @ are prefixed with '). */
export function leadsToCsv(rows: LeadRow[]): string {
  const cols: [string, (r: LeadRow) => string | null][] = [
    ['Created', (r) => r.created_at], ['Chatbot', (r) => r.chatbots?.name ?? ''], ['Name', (r) => r.name], ['Email', (r) => r.email],
    ['Phone', (r) => r.phone], ['Company', (r) => r.company], ['Needs', (r) => r.requirements], ['Status', (r) => r.status],
    ['Consent', (r) => r.consent_text], ['Consent at', (r) => r.consent_at],
  ];
  const cell = (v: string | null) => {
    let s = v ?? '';
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.map(([h]) => h).join(','), ...rows.map((r) => cols.map(([, f]) => cell(f(r))).join(','))].join('\r\n');
}
