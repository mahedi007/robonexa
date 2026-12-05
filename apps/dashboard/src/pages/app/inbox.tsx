import { useState } from 'react';
import { Download, Inbox, Users } from 'lucide-react';
import { useOrg } from '@/lib/org';
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Select, Skeleton, Table, Td } from '@/components/ui';
import { leadsToCsv, useConversations, useLeads, useMessages, useUpdateLeadStatus, type LeadRow } from '@/features/inbox/api';

const LANG: Record<string, string> = { en: 'English', bn: 'বাংলা', 'bn-Latn': 'Banglish', mixed: 'Mixed', unknown: '—' };
const KIND: Record<string, { label: string; tone: 'green' | 'amber' | 'red' | 'blue' | 'neutral' }> = {
  ai: { label: 'Answered', tone: 'green' }, smalltalk: { label: 'Small talk', tone: 'blue' },
  fallback: { label: "Didn't know", tone: 'amber' }, no_ai: { label: 'AI off / limit', tone: 'red' }, error: { label: 'Error', tone: 'red' },
};
const when = (s: string) => new Date(s).toLocaleString();

export function ConversationsPage() {
  const { current } = useOrg();
  const convs = useConversations(current?.organizations?.id);
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Conversations" description="Every chat with your website visitors. Updates every 15 seconds." />
      {convs.isLoading ? <Skeleton className="h-64" /> : convs.isError ? <Alert tone="error">{(convs.error as Error).message}</Alert>
        : !convs.data?.length ? (
          <EmptyState icon={<Inbox className="size-8" />} title="No conversations yet">Try your chatbot in its Test chat tab, or install it on your website.</EmptyState>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <Card>
              <ul className="max-h-[70vh] divide-y divide-zinc-100 overflow-y-auto">
                {convs.data.map((c) => (
                  <li key={c.id}>
                    <button onClick={() => setSelected(c.id)} aria-current={selected === c.id}
                      className={`w-full px-4 py-3 text-left hover:bg-zinc-50 ${selected === c.id ? 'bg-zinc-50' : ''}`}>
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="font-medium text-zinc-900">{c.chatbots?.name ?? 'Chatbot'}</span>
                        <span className="text-xs text-zinc-400">{when(c.last_message_at)}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                        <span>{c.user_message_count} message{c.user_message_count === 1 ? '' : 's'}</span>
                        <span>· {LANG[c.dominant_lang ?? 'unknown'] ?? c.dominant_lang}</span>
                        {c.lead_id && <Badge tone="green">Lead</Badge>}
                        {c.page_url && <span className="max-w-[14rem] truncate">· {c.page_url.replace(/^https?:\/\//, '')}</span>}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
            <Card>{selected ? <Transcript id={selected} /> : <p className="p-6 text-sm text-zinc-500">Select a conversation to read it.</p>}</Card>
          </div>
        )}
    </>
  );
}

function Transcript({ id }: { id: string }) {
  const msgs = useMessages(id);
  if (msgs.isLoading) return <Skeleton className="m-4 h-40" />;
  if (msgs.isError) return <div className="p-4"><Alert tone="error">{(msgs.error as Error).message}</Alert></div>;
  return (
    <ol className="max-h-[70vh] space-y-3 overflow-y-auto p-4">
      {msgs.data!.map((m) => (
        <li key={m.id} className={m.role === 'user' ? 'ml-8' : 'mr-8'}>
          <div className={`rounded-lg px-3 py-2 text-sm ${m.role === 'user' ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-800'}`}>
            <p className="whitespace-pre-line">{m.content}</p>
          </div>
          {m.role === 'assistant' && (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
              {m.answer_kind && KIND[m.answer_kind] && <Badge tone={KIND[m.answer_kind]!.tone}>{KIND[m.answer_kind]!.label}</Badge>}
              {m.retrieval_top_score != null && <span title="Similarity of the best knowledge match (0–1)">match {m.retrieval_top_score.toFixed(2)}</span>}
              {m.model && <span>{m.model.split('/').pop()}</span>}
              {m.neurons != null && <span>{Number(m.neurons).toFixed(1)} neurons</span>}
              {m.latency_ms != null && <span>{(m.latency_ms / 1000).toFixed(1)} s</span>}
              {m.citations?.map((c) => c.url
                ? <a key={c.n} href={c.url} target="_blank" rel="noopener noreferrer" className="underline">{c.n}. {c.title}</a>
                : <span key={c.n}>{c.n}. {c.title}</span>)}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

const STATUSES: LeadRow['status'][] = ['new', 'contacted', 'qualified', 'won', 'lost'];

export function LeadsPage() {
  const { current } = useOrg();
  const orgId = current?.organizations?.id;
  const leads = useLeads(orgId);
  const update = useUpdateLeadStatus(orgId);
  const download = () => {
    const blob = new Blob(['﻿' + leadsToCsv(leads.data ?? [])], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <PageHeader title="Leads" description="Contact details visitors chose to share, with the consent they gave."
        actions={!!leads.data?.length && <Button variant="secondary" onClick={download}><Download className="size-4" aria-hidden />Export CSV</Button>} />
      {leads.isLoading ? <Skeleton className="h-64" /> : leads.isError ? <Alert tone="error">{(leads.error as Error).message}</Alert>
        : !leads.data?.length ? (
          <EmptyState icon={<Users className="size-8" />} title="No leads yet">When a visitor asks to be contacted, or the assistant can't answer, it offers a short contact form with a consent checkbox.</EmptyState>
        ) : (
          <Card>
            <Table head={['Received', 'Name', 'Contact', 'Needs', 'Chatbot', 'Status']}>
              {leads.data.map((l) => (
                <tr key={l.id}>
                  <Td className="whitespace-nowrap text-xs text-zinc-500">{when(l.created_at)}</Td>
                  <Td>{l.name ?? '—'}{l.company && <span className="block text-xs text-zinc-500">{l.company}</span>}</Td>
                  <Td>{l.email && <a className="block underline" href={`mailto:${l.email}`}>{l.email}</a>}{l.phone && <a className="block" href={`tel:${l.phone}`}>{l.phone}</a>}</Td>
                  <Td className="max-w-xs"><span className="line-clamp-2" title={l.requirements ?? ''}>{l.requirements ?? '—'}</span></Td>
                  <Td className="text-xs">{l.chatbots?.name}</Td>
                  <Td>
                    <Select aria-label="Lead status" value={l.status} onChange={(e) => update.mutate({ id: l.id, status: e.target.value as LeadRow['status'] })}>
                      {STATUSES.map((s) => <option key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)}</option>)}
                    </Select>
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
    </>
  );
}
