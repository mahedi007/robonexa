import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { Alert, Button, Card, CardHeader, Field, Input, Select, Skeleton, Textarea } from '@/components/ui';
import { useAppearance, useUpdateAppearance } from '@/features/chatbots/api';
import type { Appearance, Chatbot } from '@/features/chatbots/types';
import { contrastRatio, readableTextOn } from '@/features/chatbots/utils';
import { WidgetPreview } from '@/features/chatbots/widget-preview';
import { SaveBar } from '../save-bar';

export function AppearanceTab({ bot, readOnly }: { bot: Chatbot; readOnly: boolean }) {
  const appearance = useAppearance(bot.id);
  const update = useUpdateAppearance(bot.id);
  const [f, setF] = useState<Appearance | null>(null);
  const [question, setQuestion] = useState('');
  useEffect(() => { if (appearance.data) setF(appearance.data); }, [appearance.data]);
  if (appearance.isLoading || !f) return appearance.isError ? <Alert tone="error">{(appearance.error as Error).message}</Alert> : <Skeleton className="h-96" />;

  const dirty = JSON.stringify(f) !== JSON.stringify(appearance.data);
  const headerContrast = contrastRatio(f.header_color, f.text_color);
  const set = <K extends keyof Appearance>(k: K, v: Appearance[K]) => setF({ ...f, [k]: v });
  const color = (k: 'brand_color' | 'header_color' | 'text_color', label: string) => (
    <Field label={label}>{(id) => (
      <div className="flex gap-2">
        <input type="color" aria-label={`${label} picker`} value={f[k]} onChange={(e) => set(k, e.target.value)} className="h-9 w-10 rounded border border-zinc-200 bg-white p-1" />
        <Input id={id} pattern="^#[0-9a-fA-F]{6}$" value={f[k]} onChange={(e) => set(k, e.target.value)} />
      </div>
    )}</Field>
  );

  function addQuestion() {
    const q = question.trim();
    if (!q || f!.suggested_questions.length >= 6 || f!.suggested_questions.includes(q)) return;
    set('suggested_questions', [...f!.suggested_questions, q.slice(0, 80)]);
    setQuestion('');
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <form onSubmit={(e) => { e.preventDefault(); const { bot_id: _b, ...patch } = f; update.mutate(patch); }}>
        <Card>
          <fieldset disabled={readOnly}>
            <CardHeader title="Colours" />
            <div className="grid gap-4 p-4 sm:grid-cols-3">
              {color('brand_color', 'Brand')}
              {color('header_color', 'Header background')}
              {color('text_color', 'Header text')}
            </div>
            {headerContrast < 4.5 && (
              <div className="flex flex-wrap items-center gap-3 px-4 pb-4 text-sm text-amber-800">
                <AlertTriangle className="size-4" aria-hidden />Header text is hard to read (contrast {headerContrast.toFixed(1)}:1, aim for 4.5:1).
                <Button size="sm" variant="secondary" onClick={() => set('text_color', readableTextOn(f.header_color))}>Fix automatically</Button>
              </div>
            )}
            <CardHeader title="Layout" />
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Field label="Position">{(id) => (
                <Select id={id} value={f.position} onChange={(e) => set('position', e.target.value as Appearance['position'])}>
                  <option value="bottom-right">Bottom right</option><option value="bottom-left">Bottom left</option>
                </Select>)}</Field>
              <Field label="Button style">{(id) => (
                <Select id={id} value={f.button_style} onChange={(e) => set('button_style', e.target.value as Appearance['button_style'])}>
                  <option value="circle">Circle</option><option value="pill">Pill with text</option><option value="square">Rounded square</option>
                </Select>)}</Field>
              <Field label="Theme">{(id) => (
                <Select id={id} value={f.theme} onChange={(e) => set('theme', e.target.value as Appearance['theme'])}>
                  <option value="auto">Match visitor's device</option><option value="light">Light</option><option value="dark">Dark</option>
                </Select>)}</Field>
              <Field label={`Corner radius: ${f.radius}px`}>{(id) => (
                <input id={id} type="range" min={0} max={24} value={f.radius} onChange={(e) => set('radius', Number(e.target.value))} className="w-full accent-zinc-900" />
              )}</Field>
            </div>
            <CardHeader title="Messages" />
            <div className="grid gap-4 p-4">
              <Field label="Introductory message" hint="Shown above the welcome message, e.g. opening hours. Optional.">
                {(id, d) => <Textarea id={id} aria-describedby={d} maxLength={300} value={f.intro_message ?? ''} onChange={(e) => set('intro_message', e.target.value || null)} />}
              </Field>
              <div>
                <p className="mb-1.5 text-[13px] font-medium text-zinc-700">Suggested questions ({f.suggested_questions.length}/6)</p>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {f.suggested_questions.map((q) => (
                    <span key={q} className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 py-0.5 pl-2.5 pr-1 text-xs">
                      {q}<button type="button" aria-label={`Remove “${q}”`} onClick={() => set('suggested_questions', f.suggested_questions.filter((x) => x !== q))}
                        className="rounded-full p-0.5 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"><X className="size-3" /></button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Input aria-label="New suggested question" maxLength={80} value={question} placeholder="e.g. Delivery charge koto?" onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addQuestion(); } }} />
                  <Button variant="secondary" onClick={addQuestion} disabled={!question.trim() || f.suggested_questions.length >= 6}>Add</Button>
                </div>
              </div>
            </div>
          </fieldset>
          {!readOnly && <SaveBar pending={update.isPending} error={update.error} saved={update.isSuccess} dirty={dirty} />}
        </Card>
      </form>
      <div className="lg:sticky lg:top-16 lg:self-start">
        <p className="mb-2 text-xs font-medium text-zinc-500">Preview</p>
        <WidgetPreview appearance={f} botName={bot.name} welcome={bot.welcome_message} />
      </div>
    </div>
  );
}
