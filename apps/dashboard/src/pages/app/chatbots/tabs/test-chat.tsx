import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Card, CardHeader } from '@/components/ui';
import { env } from '@/lib/env';
import type { Chatbot } from '@/features/chatbots/types';

/** Live preview: the real widget talking to the real API, inside the dashboard (always allowed, even when the bot is off). */
export function TestChatTab({ bot }: { bot: Chatbot }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState(0);
  useEffect(() => {
    let widget: { destroy(): void } | null = null;
    let cancelled = false;
    import('@/widget/widget').then(async ({ mountWidget }) => {
      if (cancelled || !box.current) return;
      box.current.replaceChildren();
      widget = await mountWidget({ botId: bot.public_id, apiUrl: env.apiUrl.replace(/\/$/, ''), container: box.current, storage: null, pageUrl: window.location.href });
    }).catch(() => setError('The chat preview could not be loaded.'));
    return () => { cancelled = true; widget?.destroy(); };
  }, [bot.public_id, key]);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,26rem)_1fr]">
      <Card className="h-[600px] overflow-hidden"><div ref={box} className="h-full" /></Card>
      <Card>
        <CardHeader title="Try your assistant" description="This is the same chat your visitors get. Messages here count toward your daily AI allowance." />
        <div className="space-y-3 p-4 text-sm text-zinc-600">
          <p>Ask something your website or documents answer, then something they don't. The assistant should answer the first with sources, and say it doesn't know for the second.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>English: “How much is delivery inside Dhaka?”</li>
            <li>বাংলা: “ঢাকার বাইরে ডেলিভারি কত দিনে হয়?”</li>
            <li>Banglish: “return policy ki? koto din er moddhe ferot deya jabe?”</li>
          </ul>
          <p>No answers? Add sources in the <Link className="underline" to={`/app/knowledge?bot=${bot.id}`}>Knowledge Base</Link> and wait until they show <em>Ready</em>.</p>
          <button className="text-xs underline" onClick={() => setKey((k) => k + 1)}>Reload preview</button>
          {error && <Alert tone="error">{error}</Alert>}
          <p className="text-xs text-zinc-500">Conversations from this preview appear under Conversations like any other.</p>
        </div>
      </Card>
    </div>
  );
}
