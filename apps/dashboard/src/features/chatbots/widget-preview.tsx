import { MessageCircle, Send, X } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useBrand } from '@/lib/config';
import type { Appearance } from './types';
import { readableTextOn } from './utils';

/**
 * Static preview of the website widget. The real widget (Phase 3d) renders the same layout inside a Shadow DOM;
 * this preview exists so owners can see colour, position and wording changes immediately.
 */
export function WidgetPreview({ appearance, botName, welcome }: { appearance: Appearance; botName: string; welcome: string | null }) {
  const brand = useBrand();
  const dark = appearance.theme === 'dark';
  const r = appearance.radius;
  const vars = {
    '--w-brand': appearance.brand_color,
    '--w-header': appearance.header_color,
    '--w-header-text': appearance.text_color,
    '--w-on-brand': readableTextOn(appearance.brand_color),
  } as CSSProperties;
  const left = appearance.position === 'bottom-left';
  const launcher = appearance.button_style === 'pill'
    ? 'h-11 rounded-full px-4 gap-2'
    : appearance.button_style === 'square' ? 'size-12' : 'size-12 rounded-full';
  return (
    <div style={vars} aria-label="Widget preview" className={`relative h-[540px] overflow-hidden rounded-lg border border-zinc-200 ${dark ? 'bg-zinc-800' : 'bg-zinc-100'}`}>
      <div className={`absolute inset-x-4 top-4 space-y-2 ${dark ? 'opacity-20' : 'opacity-60'}`} aria-hidden>
        <div className="h-3 w-1/3 rounded bg-zinc-300" /><div className="h-3 w-2/3 rounded bg-zinc-300" /><div className="h-3 w-1/2 rounded bg-zinc-300" />
      </div>
      <div
        className={`absolute bottom-20 flex w-[300px] flex-col overflow-hidden border shadow-xl ${left ? 'left-4' : 'right-4'} ${dark ? 'border-zinc-700 bg-zinc-900 text-zinc-100' : 'border-zinc-200 bg-white text-zinc-900'}`}
        style={{ borderRadius: r, height: 400 }}
      >
        <div className="flex items-center gap-2 px-3 py-2.5" style={{ background: 'var(--w-header)', color: 'var(--w-header-text)' }}>
          <span className="flex size-7 items-center justify-center rounded-full text-xs font-semibold" style={{ background: 'var(--w-brand)', color: 'var(--w-on-brand)' }}>
            {botName.slice(0, 1).toUpperCase() || 'A'}
          </span>
          <div className="min-w-0 flex-1"><p className="truncate text-[13px] font-semibold">{botName || 'Assistant'}</p><p className="text-[11px] opacity-75">Usually replies instantly</p></div>
          <X className="size-4 opacity-70" aria-hidden />
        </div>
        <div className="flex-1 space-y-2 overflow-hidden p-3 text-[13px]">
          {(appearance.intro_message || welcome) && (
            <p className={`max-w-[85%] px-3 py-2 ${dark ? 'bg-zinc-800' : 'bg-zinc-100'}`} style={{ borderRadius: Math.min(r, 14) }}>
              {appearance.intro_message || welcome}
            </p>
          )}
          {appearance.suggested_questions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {appearance.suggested_questions.map((q) => (
                <span key={q} className="border px-2.5 py-1 text-[12px]" style={{ borderColor: 'var(--w-brand)', color: dark ? '#e4e4e7' : 'var(--w-brand)', borderRadius: 999 }}>{q}</span>
              ))}
            </div>
          )}
          <p className="ml-auto max-w-[80%] px-3 py-2 text-right" style={{ background: 'var(--w-brand)', color: 'var(--w-on-brand)', borderRadius: Math.min(r, 14) }}>
            Delivery charge koto?
          </p>
        </div>
        <div className={`flex items-center gap-2 border-t px-3 py-2 ${dark ? 'border-zinc-700' : 'border-zinc-200'}`}>
          <span className="flex-1 text-[12px] text-zinc-400">Type your message…</span>
          <span className="flex size-7 items-center justify-center rounded-full" style={{ background: 'var(--w-brand)', color: 'var(--w-on-brand)' }}><Send className="size-3.5" aria-hidden /></span>
        </div>
        <p className="pb-1.5 text-center text-[10px] text-zinc-400">{brand.poweredByText}</p>
      </div>
      <span
        className={`absolute bottom-4 flex items-center justify-center shadow-lg ${launcher} ${left ? 'left-4' : 'right-4'}`}
        style={{ background: 'var(--w-brand)', color: 'var(--w-on-brand)', borderRadius: appearance.button_style === 'square' ? Math.min(r, 12) : undefined }}
      >
        <MessageCircle className="size-5" aria-hidden />{appearance.button_style === 'pill' && <span className="text-sm font-medium">Chat with us</span>}
      </span>
    </div>
  );
}
