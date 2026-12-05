import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bot, Plus } from 'lucide-react';
import { useOrg } from '@/lib/org';
import { Alert, Badge, Button, Card, Dialog, EmptyState, Field, Input, PageHeader, Skeleton, Textarea } from '@/components/ui';
import { useChatbots, useCreateChatbot } from '@/features/chatbots/api';
import { LANG_LABEL } from '@/features/chatbots/types';

export function ChatbotsListPage() {
  const { current } = useOrg();
  const orgId = current?.organizations?.id;
  const canManage = current?.role === 'owner' || current?.role === 'admin';
  const bots = useChatbots(orgId);
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader title="My Chatbots" description="Assistants you can install on your websites."
        actions={canManage && (bots.data?.length ?? 0) > 0 && <Button onClick={() => setOpen(true)}><Plus className="size-4" aria-hidden />New chatbot</Button>} />
      {bots.isLoading ? <div className="grid gap-3 sm:grid-cols-2"><Skeleton className="h-28" /><Skeleton className="h-28" /></div>
        : bots.isError ? <Alert tone="error">{(bots.error as Error).message}</Alert>
        : bots.data!.length === 0 ? (
          <EmptyState icon={<Bot className="size-8" />} title="Create your first chatbot"
            action={canManage ? <Button onClick={() => setOpen(true)}><Plus className="size-4" aria-hidden />New chatbot</Button> : undefined}>
            {canManage ? 'Give it a name and a short description of your business. You can change everything later.' : 'Ask a workspace owner or admin to create one.'}
          </EmptyState>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {bots.data!.map((b) => (
              <Link key={b.id} to={`/app/chatbots/${b.id}`} className="group rounded-lg border border-zinc-200 bg-white p-4 transition-colors hover:border-zinc-300">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-zinc-100 text-zinc-600"><Bot className="size-4" aria-hidden /></span>
                    <div className="min-w-0"><p className="truncate text-sm font-semibold text-zinc-900 group-hover:underline">{b.name}</p>
                    <p className="truncate font-mono text-[11px] text-zinc-400">{b.public_id}</p></div>
                  </div>
                  {b.is_active ? (b.test_mode ? <Badge tone="amber">Test mode</Badge> : <Badge tone="green">Live</Badge>) : <Badge>Off</Badge>}
                </div>
                {b.description && <p className="mt-3 line-clamp-2 text-sm text-zinc-500">{b.description}</p>}
                <p className="mt-3 text-xs text-zinc-400">{b.languages.map((l) => LANG_LABEL[l]).join(' · ')}</p>
              </Link>
            ))}
          </div>
        )}
      <NewChatbotDialog open={open} onClose={() => setOpen(false)} orgId={orgId} />
    </>
  );
}

function NewChatbotDialog({ open, onClose, orgId }: { open: boolean; onClose: () => void; orgId?: string }) {
  const create = useCreateChatbot(orgId);
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const close = () => { create.reset(); setName(''); setDescription(''); onClose(); };
  async function submit(e: FormEvent) {
    e.preventDefault();
    const { id } = await create.mutateAsync({ name, description });
    close();
    navigate(`/app/chatbots/${id}`);
  }
  return (
    <Dialog open={open} onClose={close} title="New chatbot" description="You can change all of this later."
      footer={<><Button variant="secondary" onClick={close}>Cancel</Button><Button type="submit" form="new-bot" loading={create.isPending}>Create chatbot</Button></>}>
      <form id="new-bot" onSubmit={(e) => { submit(e).catch(() => {}); }} className="space-y-4">
        {create.isError && <Alert tone="error">{(create.error as Error).message}</Alert>}
        <Field label="Name" hint="Visitors see this in the chat window, e.g. “Shapla Assistant”.">
          {(id, d) => <Input id={id} aria-describedby={d} required maxLength={80} autoFocus value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="What does your business do?" hint="One or two sentences. Helps the assistant introduce itself.">
          {(id, d) => <Textarea id={id} aria-describedby={d} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
      </form>
    </Dialog>
  );
}
