import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Copy, Trash2 } from 'lucide-react';
import { Alert, Button, Card, CardHeader, Dialog, Field, Input, Textarea } from '@/components/ui';
import { useDuplicateChatbot, useUpdateChatbot } from '@/features/chatbots/api';
import type { Chatbot } from '@/features/chatbots/types';
import { SaveBar } from '../save-bar';

export function GeneralTab({ bot, readOnly }: { bot: Chatbot; readOnly: boolean }) {
  const update = useUpdateChatbot(bot);
  const initial = { name: bot.name, description: bot.description ?? '', purpose: bot.purpose ?? '' };
  const [form, setForm] = useState(initial);
  useEffect(() => setForm({ name: bot.name, description: bot.description ?? '', purpose: bot.purpose ?? '' }), [bot.name, bot.description, bot.purpose]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Basics" description="How the assistant introduces itself and your business." />
        <form onSubmit={(e) => { e.preventDefault(); update.mutate({ name: form.name.trim(), description: form.description.trim() || null, purpose: form.purpose.trim() || null }); }}>
          <fieldset disabled={readOnly} className="grid gap-4 p-4 sm:max-w-xl">
            <Field label="Name">{(id) => <Input id={id} required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
            <Field label="Business description" hint="What you sell or offer, where, and for whom.">
              {(id, d) => <Textarea id={id} aria-describedby={d} maxLength={2000} rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />}
            </Field>
            <Field label="Purpose" hint="E.g. “Answer questions about products, delivery and returns, and collect leads for bulk orders.”">
              {(id, d) => <Textarea id={id} aria-describedby={d} maxLength={500} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} />}
            </Field>
          </fieldset>
          {!readOnly && <SaveBar pending={update.isPending} error={update.error} saved={update.isSuccess} dirty={dirty} />}
        </form>
      </Card>
      <StatusCard bot={bot} readOnly={readOnly} />
      {!readOnly && <DangerCard bot={bot} />}
    </div>
  );
}

function StatusCard({ bot, readOnly }: { bot: Chatbot; readOnly: boolean }) {
  const update = useUpdateChatbot(bot);
  return (
    <Card>
      <CardHeader title="Status" />
      <div className="space-y-4 p-4">
        <Toggle label="Active" disabled={readOnly || update.isPending} checked={bot.is_active} onChange={(v) => update.mutate({ is_active: v })}
          description="When off, the widget shows a short “unavailable” message and no AI is used." />
        <Toggle label="Test mode" disabled={readOnly || update.isPending} checked={bot.test_mode} onChange={(v) => update.mutate({ test_mode: v })}
          description="Allows the widget on localhost for testing. Turn off before going live." />
        {update.isError && <Alert tone="error">{(update.error as Error).message}</Alert>}
      </div>
    </Card>
  );
}

function Toggle({ label, description, checked, onChange, disabled }: { label: string; description: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span><span className="block text-sm font-medium text-zinc-900">{label}</span><span className="block text-sm text-zinc-500">{description}</span></span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className="relative mt-0.5 h-5 w-9 shrink-0 rounded-full bg-zinc-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-zinc-900 peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:opacity-50" />
    </label>
  );
}

function DangerCard({ bot }: { bot: Chatbot }) {
  const duplicate = useDuplicateChatbot(bot.org_id);
  const update = useUpdateChatbot(bot);
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  return (
    <Card>
      <CardHeader title="Manage" />
      <div className="flex flex-wrap gap-2 p-4">
        <Button variant="secondary" loading={duplicate.isPending}
          onClick={() => duplicate.mutate(bot.id, { onSuccess: (newId) => navigate(`/app/chatbots/${newId}`) })}>
          <Copy className="size-4" aria-hidden />Duplicate settings
        </Button>
        <Button variant="danger" onClick={() => setConfirming(true)}><Trash2 className="size-4" aria-hidden />Delete chatbot</Button>
      </div>
      {duplicate.isError && <div className="px-4 pb-4"><Alert tone="error">{(duplicate.error as Error).message}</Alert></div>}
      <Dialog open={confirming} onClose={() => { setConfirming(false); setTyped(''); }} title={`Delete “${bot.name}”?`}
        description="The widget stops working on your websites immediately. This frees a chatbot slot on your plan."
        footer={<>
          <Button variant="secondary" onClick={() => { setConfirming(false); setTyped(''); }}>Cancel</Button>
          <Button variant="danger" disabled={typed !== bot.name} loading={update.isPending}
            onClick={() => update.mutate({ is_active: false, deleted_at: new Date().toISOString() }, { onSuccess: () => navigate('/app/chatbots') })}>
            Delete chatbot
          </Button>
        </>}>
        <Field label={`Type “${bot.name}” to confirm`}>{(id) => <Input id={id} value={typed} onChange={(e) => setTyped(e.target.value)} />}</Field>
        {update.isError && <div className="mt-3"><Alert tone="error">{(update.error as Error).message}</Alert></div>}
      </Dialog>
    </Card>
  );
}
