import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Card, CardHeader, Field, Input, Select, Textarea } from '@/components/ui';
import { useUpdateChatbot } from '@/features/chatbots/api';
import { LANG_LABEL, REPLY_POLICY_LABEL, TONES, type Chatbot, type Lang, type ReplyPolicy } from '@/features/chatbots/types';
import { lintInstructions } from '@/features/chatbots/utils';
import { SaveBar } from '../save-bar';

const ALL_LANGS: Lang[] = ['en', 'bn', 'bn-Latn'];

export function BehaviourTab({ bot, readOnly }: { bot: Chatbot; readOnly: boolean }) {
  const update = useUpdateChatbot(bot);
  const initial = useMemo(() => ({
    tone: bot.tone,
    languages: bot.languages,
    reply_language_policy: bot.reply_language_policy,
    welcome_message: bot.welcome_message ?? '',
    fallback_message: bot.fallback_behavior?.message ?? '',
    offer_contact: bot.fallback_behavior?.offer_contact ?? true,
    offer_support: bot.fallback_behavior?.offer_support ?? true,
    custom_instructions: bot.custom_instructions ?? '',
  }), [bot]);
  const [f, setF] = useState(initial);
  useEffect(() => setF(initial), [initial]);
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);
  const warnings = lintInstructions(f.custom_instructions);
  const customTone = !TONES.includes(f.tone as (typeof TONES)[number]);

  function save() {
    update.mutate({
      tone: f.tone.trim() || 'friendly',
      languages: f.languages,
      reply_language_policy: f.reply_language_policy,
      welcome_message: f.welcome_message.trim() || null,
      fallback_behavior: { message: f.fallback_message.trim() || null, offer_contact: f.offer_contact, offer_support: f.offer_support },
      custom_instructions: f.custom_instructions.trim() || null,
    });
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-6">
      <fieldset disabled={readOnly} className="space-y-6">
        <Card>
          <CardHeader title="Languages" description="Detected automatically for every message, including mixed English–Bangla–Banglish chats." />
          <div className="grid gap-4 p-4 sm:max-w-xl">
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium text-zinc-700">Languages the assistant understands</legend>
              <div className="flex flex-wrap gap-4">
                {ALL_LANGS.map((l) => (
                  <label key={l} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={f.languages.includes(l)}
                      onChange={(e) => setF({ ...f, languages: e.target.checked ? ALL_LANGS.filter((x) => x === l || f.languages.includes(x)) : f.languages.filter((x) => x !== l) })} />
                    {LANG_LABEL[l]}
                  </label>
                ))}
              </div>
              {f.languages.length === 0 && <p className="mt-1 text-xs text-red-600">Choose at least one language.</p>}
            </fieldset>
            <Field label="Reply language">{(id) => (
              <Select id={id} value={f.reply_language_policy} onChange={(e) => setF({ ...f, reply_language_policy: e.target.value as ReplyPolicy })}>
                {(Object.keys(REPLY_POLICY_LABEL) as ReplyPolicy[]).map((p) => <option key={p} value={p}>{REPLY_POLICY_LABEL[p]}</option>)}
              </Select>
            )}</Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Personality" />
          <div className="grid gap-4 p-4 sm:max-w-xl">
            <Field label="Tone">{(id) => (
              <Select id={id} value={customTone ? '__custom' : f.tone} onChange={(e) => setF({ ...f, tone: e.target.value === '__custom' ? '' : e.target.value })}>
                {TONES.map((t) => <option key={t} value={t}>{t[0]!.toUpperCase() + t.slice(1)}</option>)}
                <option value="__custom">Custom…</option>
              </Select>
            )}</Field>
            {customTone && <Field label="Describe the tone">{(id) => <Input id={id} maxLength={60} value={f.tone} onChange={(e) => setF({ ...f, tone: e.target.value })} placeholder="e.g. playful but respectful" />}</Field>}
            <Field label="Welcome message" hint="First message visitors see. Write it in the language most of your customers use.">
              {(id, d) => <Textarea id={id} aria-describedby={d} maxLength={500} value={f.welcome_message} onChange={(e) => setF({ ...f, welcome_message: e.target.value })}
                placeholder="Assalamu alaikum! How can I help you today?" />}
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="When the assistant doesn't know" description="It never invents answers. If your knowledge base doesn't cover a question, it says so and offers these options." />
          <div className="grid gap-4 p-4 sm:max-w-xl">
            <Field label="Message" hint="Optional. Leave empty for a sensible default in the visitor's language.">
              {(id, d) => <Textarea id={id} aria-describedby={d} maxLength={500} value={f.fallback_message} onChange={(e) => setF({ ...f, fallback_message: e.target.value })} />}
            </Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.offer_contact} onChange={(e) => setF({ ...f, offer_contact: e.target.checked })} />Offer to leave contact details</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.offer_support} onChange={(e) => setF({ ...f, offer_support: e.target.checked })} />Offer to open a support request</label>
          </div>
        </Card>

        <Card>
          <CardHeader title="Custom instructions" description="Extra guidance, e.g. “Mention free delivery over 3,000 taka” or “Never discuss competitors.”" />
          <div className="grid gap-3 p-4">
            <Field label="Instructions">{(id) => <Textarea id={id} rows={6} maxLength={4000} value={f.custom_instructions} onChange={(e) => setF({ ...f, custom_instructions: e.target.value })} />}</Field>
            <p className="text-xs text-zinc-400">{f.custom_instructions.length} / 4000</p>
            {warnings.map((w) => (
              <p key={w} className="flex gap-2 text-sm text-amber-800"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />{w}</p>
            ))}
          </div>
        </Card>
      </fieldset>
      {!readOnly && <Card><SaveBar pending={update.isPending} error={update.error} saved={update.isSuccess} dirty={dirty} disabled={f.languages.length === 0} /></Card>}
    </form>
  );
}
