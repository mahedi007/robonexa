import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpen, FileText, Globe, ListChecks, Pencil, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useOrg } from '@/lib/org';
import { Alert, Badge, Button, Card, CardHeader, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, Table, Td, Textarea } from '@/components/ui';
import { useChatbots } from '@/features/chatbots/api';
import {
  formatBytes, SOURCE_LABEL, useAddText, useAddWebsite, useDeleteFaq, useDeleteSource, useDocuments, useKnowledge, useRefreshSource,
  useSaveFaq, useUploadFile, type Faq, type KnowledgeData, type Source,
} from '@/features/knowledge/api';

export function KnowledgePage() {
  const { current } = useOrg();
  const bots = useChatbots(current?.organizations?.id);
  const [params, setParams] = useSearchParams();
  const botId = params.get('bot') ?? bots.data?.[0]?.id;
  const k = useKnowledge(botId);

  if (bots.isLoading) return <Skeleton className="h-64" />;
  if (!bots.data?.length) {
    return (
      <>
        <PageHeader title="Knowledge Base" description="What your assistant knows about your business." />
        <EmptyState icon={<BookOpen className="size-8" />} title="Create a chatbot first" action={<Link className="text-sm underline" to="/app/chatbots">Go to My Chatbots</Link>}>
          Each chatbot has its own knowledge: your website pages, documents and FAQs.
        </EmptyState>
      </>
    );
  }
  return (
    <>
      <PageHeader title="Knowledge Base" description="The assistant answers only from what you add here, and says so when it doesn't know."
        actions={bots.data.length > 1 && (
          <Select aria-label="Chatbot" value={botId} onChange={(e) => setParams({ bot: e.target.value })}>
            {bots.data.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        )} />
      {k.isLoading ? <Skeleton className="h-64" /> : k.isError ? <Alert tone="error">{(k.error as Error).message}</Alert> : (
        <KnowledgeBody botId={botId!} data={k.data!} />
      )}
    </>
  );
}

function KnowledgeBody({ botId, data }: { botId: string; data: KnowledgeData }) {
  const c = data.capacity;
  const sources = data.sources.filter((s) => s.type !== 'faq');
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Meter label="Web pages" used={c.pages_used} limit={c.pages_limit} />
        <Meter label="Documents" used={c.documents_used} limit={c.documents_limit} />
        <Meter label="Storage" used={c.bytes_used} limit={c.bytes_limit} format={formatBytes} />
      </div>
      {!data.canManage && <Alert>You can view the knowledge base. Only workspace owners and admins can change it.</Alert>}
      {data.canManage && (
        <div className="grid gap-5 lg:grid-cols-3">
          <AddWebsite botId={botId} />
          <UploadFile botId={botId} />
          <AddText botId={botId} />
        </div>
      )}
      <Card>
        <CardHeader title="Sources" description="Pages and files are processed in the background, usually within a minute or two." />
        {sources.length === 0 ? (
          <div className="p-4"><EmptyState icon={<Globe className="size-7" />} title="Nothing added yet">Add your website, or upload a price list or policy document.</EmptyState></div>
        ) : (
          <Table head={['Source', 'Status', 'Pages', 'Chunks', 'Updated', '']}>
            {sources.map((s) => <SourceRow key={s.id} botId={botId} s={s} canManage={data.canManage} />)}
          </Table>
        )}
      </Card>
      <Faqs botId={botId} faqs={data.faqs} canManage={data.canManage} status={data.sources.find((s) => s.type === 'faq')?.status} />
    </div>
  );
}

function Meter({ label, used, limit, format = String }: { label: string; used: number; limit: number | null; format?: (n: number) => string }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-3">
      <div className="flex items-baseline justify-between text-sm"><span className="text-zinc-500">{label}</span>
        <span className="font-medium text-zinc-900">{format(used)}{limit != null && <span className="text-zinc-400"> / {format(limit)}</span>}</span></div>
      {limit != null && (
        <div className="mt-2 h-1.5 rounded-full bg-zinc-100" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-1.5 rounded-full ${pct >= 90 ? 'bg-red-500' : 'bg-zinc-800'}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

function AddWebsite({ botId }: { botId: string }) {
  const add = useAddWebsite(botId);
  const [url, setUrl] = useState('');
  const [mode, setMode] = useState<'site' | 'single'>('site');
  const submit = (e: FormEvent) => { e.preventDefault(); add.mutate({ url, mode }, { onSuccess: () => setUrl('') }); };
  return (
    <Card>
      <CardHeader title="Website" description={<>The site must be listed under <span className="font-medium">Chatbot → Install → Allowed websites</span>.</>} />
      <form onSubmit={submit} className="space-y-3 p-4">
        <Field label="Address">{(id) => <Input id={id} placeholder="yourshop.com" value={url} onChange={(e) => setUrl(e.target.value)} required />}</Field>
        <fieldset className="space-y-1 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="mode" checked={mode === 'site'} onChange={() => setMode('site')} />Whole website (uses its sitemap)</label>
          <label className="flex items-center gap-2"><input type="radio" name="mode" checked={mode === 'single'} onChange={() => setMode('single')} />Just this page</label>
        </fieldset>
        {add.isError && <Alert tone="error">{(add.error as Error).message}</Alert>}
        {add.isSuccess && <Alert tone="success">{add.data.pagesQueued} page{add.data.pagesQueued === 1 ? '' : 's'} queued{add.data.usedSitemap ? ' from the sitemap' : ''}.{add.data.limitReached ? ' Your page limit is reached; the rest were skipped.' : ''}</Alert>}
        <Button type="submit" loading={add.isPending}><Globe className="size-4" aria-hidden />Add website</Button>
      </form>
    </Card>
  );
}

function UploadFile({ botId }: { botId: string }) {
  const up = useUploadFile(botId);
  const ref = useRef<HTMLInputElement>(null);
  return (
    <Card>
      <CardHeader title="Document" description="PDF, Word (DOCX), TXT or Markdown, up to 5 MB. Scanned PDFs without text can't be read yet." />
      <div className="space-y-3 p-4">
        <input ref={ref} type="file" accept=".pdf,.docx,.txt,.md" className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-zinc-200 file:bg-white file:px-3 file:py-1.5 file:text-sm"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) up.mutate(f, { onSettled: () => { if (ref.current) ref.current.value = ''; } }); }} aria-label="Upload a document" />
        {up.isPending && <p className="flex items-center gap-2 text-sm text-zinc-500"><Upload className="size-4 animate-pulse" aria-hidden />Uploading and reading…</p>}
        {up.isError && <Alert tone="error">{(up.error as Error).message}</Alert>}
        {up.isSuccess && <Alert tone="success">Uploaded. It will be ready in a minute.</Alert>}
      </div>
    </Card>
  );
}

function AddText({ botId }: { botId: string }) {
  const add = useAddText(botId);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  return (
    <Card>
      <CardHeader title="Text" description="Paste anything: delivery rules, opening hours, a price list." />
      <form className="space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); add.mutate({ title, content }, { onSuccess: () => { setTitle(''); setContent(''); } }); }}>
        <Field label="Title">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />}</Field>
        <Field label="Content">{(id) => <Textarea id={id} rows={3} value={content} onChange={(e) => setContent(e.target.value)} required minLength={20} />}</Field>
        {add.isError && <Alert tone="error">{(add.error as Error).message}</Alert>}
        <Button type="submit" loading={add.isPending}><FileText className="size-4" aria-hidden />Add text</Button>
      </form>
    </Card>
  );
}

function StatusBadge({ status, error }: { status: string; error?: string | null }) {
  if (status === 'ready') return <Badge tone="green">Ready</Badge>;
  if (status === 'error') return <span title={error ?? undefined}><Badge tone="red">Error</Badge></span>;
  if (status === 'skipped') return <span title={error ?? undefined}><Badge>Skipped</Badge></span>;
  return <Badge tone="blue">Processing…</Badge>;
}

function SourceRow({ botId, s, canManage }: { botId: string; s: Source; canManage: boolean }) {
  const refresh = useRefreshSource(botId);
  const del = useDeleteSource(botId);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const isWeb = s.type === 'website' || s.type === 'url';
  return (
    <>
      <tr>
        <Td>
          <div className="flex items-center gap-2"><Badge>{SOURCE_LABEL[s.type]}</Badge>
            <span className="max-w-[22rem] truncate">{s.title ?? s.url}</span></div>
          {s.error && s.status === 'error' && <p className="mt-1 text-xs text-red-600">{s.error}</p>}
        </Td>
        <Td><StatusBadge status={s.status} error={s.error} /></Td>
        <Td>{isWeb ? <button className="underline" onClick={() => setOpen(true)}>{s.page_count}</button> : '—'}</Td>
        <Td>{s.chunk_count}</Td>
        <Td className="whitespace-nowrap text-xs text-zinc-500">{s.last_synced_at ? new Date(s.last_synced_at).toLocaleString() : '—'}</Td>
        <Td className="whitespace-nowrap text-right">{canManage && (
          <>
            <Button size="sm" variant="ghost" aria-label="Refresh" title="Refresh" loading={refresh.isPending} onClick={() => refresh.mutate(s.id)}><RefreshCw className="size-3.5" aria-hidden /></Button>
            <Button size="sm" variant="ghost" aria-label="Delete" title="Delete" onClick={() => setConfirm(true)}><Trash2 className="size-3.5" aria-hidden /></Button>
          </>
        )}</Td>
      </tr>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Remove this source?" description="The assistant will stop using it straight away."
        footer={<><Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button><Button variant="danger" loading={del.isPending} onClick={() => del.mutate(s.id, { onSuccess: () => setConfirm(false) })}>Remove</Button></>}>
        <p className="text-sm text-zinc-600">{s.title ?? s.url}</p>
      </Dialog>
      {open && <PagesDialog botId={botId} source={s} onClose={() => setOpen(false)} />}
    </>
  );
}

function PagesDialog({ botId, source, onClose }: { botId: string; source: Source; onClose: () => void }) {
  const docs = useDocuments(botId, source.id);
  return (
    <Dialog open onClose={onClose} title="Pages" description={source.url ?? undefined}>
      {docs.isLoading ? <Skeleton className="h-24" /> : (
        <ul className="max-h-96 space-y-1 overflow-y-auto text-sm">
          {docs.data?.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2 border-b border-zinc-50 py-1">
              <span className="truncate" title={d.source_url ?? ''}>{d.title || d.source_url}</span>
              <span className="shrink-0" title={d.error ?? undefined}><StatusBadge status={d.status} error={d.error} /></span>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function Faqs({ botId, faqs, canManage, status }: { botId: string; faqs: Faq[]; canManage: boolean; status?: string }) {
  const save = useSaveFaq(botId);
  const del = useDeleteFaq(botId);
  const [editing, setEditing] = useState<Faq | null>(null);
  const [q, setQ] = useState('');
  const [a, setA] = useState('');
  useEffect(() => { setQ(editing?.question ?? ''); setA(editing?.answer ?? ''); }, [editing]);
  return (
    <Card>
      <CardHeader title="FAQs" description="Short questions and answers. Write them the way customers ask, in any language (English, বাংলা or Banglish)."
        actions={status && status !== 'ready' ? <StatusBadge status={status} /> : undefined} />
      {faqs.length > 0 && (
        <ul className="divide-y divide-zinc-100">
          {faqs.map((f) => (
            <li key={f.id} className="flex items-start gap-3 px-4 py-3">
              <ListChecks className="mt-0.5 size-4 shrink-0 text-zinc-400" aria-hidden />
              <div className="min-w-0 flex-1"><p className="text-sm font-medium text-zinc-900">{f.question}</p><p className="mt-0.5 whitespace-pre-line text-sm text-zinc-600">{f.answer}</p></div>
              {canManage && (
                <div className="flex shrink-0">
                  <Button size="sm" variant="ghost" aria-label={`Edit ${f.question}`} onClick={() => setEditing(f)}><Pencil className="size-3.5" aria-hidden /></Button>
                  <Button size="sm" variant="ghost" aria-label={`Delete ${f.question}`} onClick={() => del.mutate(f.id)}><Trash2 className="size-3.5" aria-hidden /></Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <form className="grid gap-3 border-t border-zinc-100 p-4 sm:grid-cols-2" onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ id: editing?.id, question: q, answer: a }, { onSuccess: () => { setEditing(null); setQ(''); setA(''); } });
        }}>
          <Field label={editing ? 'Edit question' : 'Question'}>{(id) => <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} required minLength={3} maxLength={500} placeholder="Delivery charge koto?" />}</Field>
          <Field label="Answer">{(id) => <Textarea id={id} rows={2} value={a} onChange={(e) => setA(e.target.value)} required maxLength={4000} placeholder="Dhaka-r bhitore 60 taka, baire 120 taka." />}</Field>
          {save.isError && <div className="sm:col-span-2"><Alert tone="error">{(save.error as Error).message}</Alert></div>}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" loading={save.isPending}>{editing ? 'Save FAQ' : 'Add FAQ'}</Button>
            {editing && <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>}
          </div>
        </form>
      )}
    </Card>
  );
}
