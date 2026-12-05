import { useEffect, useState } from 'react';
import { Alert, Card, CardHeader, Field, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { useLeadSettings, useUpdateLeadSettings } from '@/features/chatbots/api';
import type { Chatbot, LeadSettings } from '@/features/chatbots/types';
import { SaveBar } from '../save-bar';

const FIELDS = [
  { id: 'name', label: 'Name' }, { id: 'email', label: 'Email' }, { id: 'phone', label: 'Phone' },
  { id: 'company', label: 'Company' }, { id: 'requirements', label: 'What they need' },
];

export function LeadsTab({ bot, readOnly }: { bot: Chatbot; readOnly: boolean }) {
  const settings = useLeadSettings(bot.id);
  const update = useUpdateLeadSettings(bot.id);
  const [f, setF] = useState<LeadSettings | null>(null);
  useEffect(() => { if (settings.data) setF(settings.data); }, [settings.data]);
  if (settings.isLoading || !f) return settings.isError ? <Alert tone="error">{(settings.error as Error).message}</Alert> : <Skeleton className="h-64" />;
  const dirty = JSON.stringify(f) !== JSON.stringify(settings.data);
  const valid = f.fields.includes('email') || f.fields.includes('phone');

  return (
    <form onSubmit={(e) => { e.preventDefault(); const { bot_id: _b, ...patch } = f; update.mutate({ ...patch, after_n_messages: f.mode === 'after_n_messages' ? (f.after_n_messages ?? 3) : null }); }}>
      <Card>
        <CardHeader title="Collecting contact details" description="Visitors always see a form and must agree before anything is saved. The assistant never collects details silently." />
        <fieldset disabled={readOnly} className="grid gap-4 p-4 sm:max-w-xl">
          <Field label="When to offer the contact form">{(id) => (
            <Select id={id} value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value as LeadSettings['mode'] })}>
              <option value="on_intent">When the visitor shows interest (asks for a quote, booking, call back…)</option>
              <option value="after_n_messages">After a number of messages</option>
              <option value="before_chat">Before the chat starts</option>
              <option value="off">Never (only if the assistant can't answer)</option>
            </Select>
          )}</Field>
          {f.mode === 'after_n_messages' && (
            <Field label="After how many visitor messages?">{(id) => (
              <Input id={id} type="number" min={1} max={50} value={f.after_n_messages ?? 3} onChange={(e) => setF({ ...f, after_n_messages: Number(e.target.value) })} />
            )}</Field>
          )}
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium text-zinc-700">Fields to ask for</legend>
            <div className="flex flex-wrap gap-4">
              {FIELDS.map((fl) => (
                <label key={fl.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={f.fields.includes(fl.id)}
                    onChange={(e) => setF({ ...f, fields: e.target.checked ? FIELDS.map((x) => x.id).filter((x) => x === fl.id || f.fields.includes(x)) : f.fields.filter((x) => x !== fl.id) })} />
                  {fl.label}
                </label>
              ))}
            </div>
            {!valid && <p className="mt-1 text-xs text-red-600">Ask for at least an email or a phone number, or you can't reply.</p>}
          </fieldset>
          <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
            <label className="flex items-start gap-2 text-sm text-zinc-700">
              <input type="checkbox" checked disabled aria-describedby="consent-locked" className="mt-0.5" />
              <span><span className="font-medium">Consent checkbox: always required</span>
                <span id="consent-locked" className="block text-xs text-zinc-500">Visitors must tick it before any details are saved. This can't be switched off; you can only change the wording below.</span></span>
            </label>
          </div>
          <Field label="Consent text" hint="Shown next to that checkbox. Saved with every lead.">
            {(id, d) => <Textarea id={id} aria-describedby={d} required maxLength={500} value={f.consent_text} onChange={(e) => setF({ ...f, consent_text: e.target.value })} />}
          </Field>
          <Field label="Where leads go" hint="HubSpot and webhooks arrive in Phase 4.">{(id, d) => (
            <Select id={id} aria-describedby={d} value={f.destination} onChange={(e) => setF({ ...f, destination: e.target.value as LeadSettings['destination'] })}>
              <option value="inbox">Leads inbox in this dashboard</option>
              <option value="hubspot" disabled>HubSpot (coming in Phase 4)</option>
              <option value="webhook" disabled>Webhook (coming in Phase 4)</option>
            </Select>
          )}</Field>
        </fieldset>
        {!readOnly && <SaveBar pending={update.isPending} error={update.error} saved={update.isSuccess} dirty={dirty} disabled={!valid || !f.consent_text.trim()} />}
      </Card>
    </form>
  );
}
