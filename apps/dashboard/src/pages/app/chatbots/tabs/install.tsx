import { useState, type FormEvent } from 'react';
import { Globe, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card, CardHeader, CopyButton, EmptyState, Field, Input, Table, Td } from '@/components/ui';
import { useAddDomain, useDomains, useRemoveDomain } from '@/features/chatbots/api';
import type { Chatbot } from '@/features/chatbots/types';
import { buildSnippet, normalizeHostname, sameSite } from '@/features/chatbots/utils';

const widgetBase = () => (import.meta.env.VITE_WIDGET_URL as string | undefined) || window.location.origin;

const PLATFORMS: { name: string; steps: string }[] = [
  { name: 'WordPress', steps: 'Appearance → Theme File Editor → footer.php, paste before </body>. Or use a “header & footer scripts” plugin and paste into the footer box.' },
  { name: 'Shopify', steps: 'Online Store → Themes → ⋯ → Edit code → layout/theme.liquid, paste just before </body>, Save.' },
  { name: 'Webflow', steps: 'Site settings → Custom code → Footer code, paste, Save, then Publish.' },
  { name: 'Wix', steps: 'Settings → Custom code → Add custom code, paste, place in “Body – end”, apply to all pages.' },
  { name: 'Squarespace', steps: 'Settings → Developer tools → Code injection → Footer, paste, Save.' },
  { name: 'Framer', steps: 'Site settings → General → Custom code → End of <body> tag, paste, Publish.' },
  { name: 'HTML / React', steps: 'Paste before </body> in index.html (React/Vite/Next: the root HTML template or document).' },
];

export function InstallTab({ bot, readOnly }: { bot: Chatbot; readOnly: boolean }) {
  const snippet = buildSnippet(widgetBase(), bot.public_id);
  return (
    <div className="space-y-6">
      <DomainsCard bot={bot} readOnly={readOnly} />
      <Card>
        <CardHeader title="Install snippet" description="Add this one line to every page where the chat should appear." actions={<CopyButton value={snippet} label="Copy snippet" />} />
        <div className="space-y-4 p-4">
          <pre className="overflow-x-auto rounded-md bg-zinc-950 px-4 py-3 font-mono text-[12px] leading-relaxed text-zinc-100"><code>{snippet}</code></pre>
          <Alert>Paste this before the closing &lt;/body&gt; tag on every page where the chat should appear. Try it first in the Test chat tab. The chat only loads on the allowed websites above.</Alert>
          <div className="divide-y divide-zinc-100 rounded-md border border-zinc-200">
            {PLATFORMS.map((p) => (
              <details key={p.name} className="group px-3 py-2.5 text-sm">
                <summary className="cursor-pointer font-medium text-zinc-800">{p.name}</summary>
                <p className="mt-1.5 text-zinc-600">{p.steps}</p>
              </details>
            ))}
          </div>
          <p className="text-xs text-zinc-500">If your site uses a strict Content-Security-Policy, allow this address in <code>script-src</code> and <code>connect-src</code>: {widgetBase()}</p>
        </div>
      </Card>
    </div>
  );
}

function DomainsCard({ bot, readOnly }: { bot: Chatbot; readOnly: boolean }) {
  const domains = useDomains(bot.id);
  const add = useAddDomain(bot);
  const remove = useRemoveDomain(bot.id);
  const [value, setValue] = useState('');
  const [subdomains, setSubdomains] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const r = normalizeHostname(value);
    if ('error' in r) return setError(r.error);
    if (r.hostname === 'localhost' && !bot.test_mode) return setError('localhost is only allowed while the chatbot is in test mode.');
    if (domains.data?.some((d) => sameSite(d.hostname, r.hostname)))
      return setError(`${r.hostname} is already on the list (one entry covers both ${r.hostname} and www.${r.hostname}).`);
    setError(null);
    add.mutate({ hostname: r.hostname, allow_subdomains: subdomains }, { onSuccess: () => { setValue(''); setSubdomains(false); } });
  }

  return (
    <Card>
      <CardHeader title="Allowed websites" description="The chat only loads on these websites, so nobody can put your assistant (and your AI allowance) on their site." />
      {(domains.data?.length ?? 0) === 0 ? (
        <div className="p-4"><EmptyState icon={<Globe className="size-7" />} title="No websites yet">Add the website where you'll install the chat, e.g. <span className="font-mono">yourshop.com</span>.</EmptyState></div>
      ) : (
        <Table head={['Website', 'Subdomains', 'Status', '']}>
          {domains.data!.map((d) => (
            <tr key={d.id}>
              <Td className="font-mono text-[13px]">{d.hostname}</Td>
              <Td>{d.allow_subdomains ? `*.${d.hostname}` : '—'}</Td>
              <Td>{d.verified_at ? <Badge tone="green">Verified</Badge> : d.first_seen_at ? <Badge tone="blue">Widget seen</Badge> : <Badge>Not installed yet</Badge>}</Td>
              <Td className="text-right">{!readOnly && (
                <Button size="sm" variant="ghost" aria-label={`Remove ${d.hostname}`} onClick={() => remove.mutate(d.id)}><Trash2 className="size-3.5" aria-hidden /></Button>
              )}</Td>
            </tr>
          ))}
        </Table>
      )}
      {!readOnly && (
        <form onSubmit={submit} className="space-y-3 border-t border-zinc-100 p-4">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-60 flex-1"><Field label="Add website" hint="One entry covers both yourshop.com and www.yourshop.com." error={error ?? undefined}>
              {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!error} placeholder="yourshop.com" value={value} onChange={(e) => setValue(e.target.value)} />}
            </Field></div>
            <Button type="submit" loading={add.isPending}>Add</Button>
          </div>
          <label className="flex items-center gap-2 text-sm text-zinc-700"><input type="checkbox" checked={subdomains} onChange={(e) => setSubdomains(e.target.checked)} />Also allow subdomains (shop.yoursite.com, blog.yoursite.com…)</label>
          {add.isError && <Alert tone="error">{(add.error as Error).message.includes('exists') ? 'That website is already on the list.' : (add.error as Error).message}</Alert>}
        </form>
      )}
    </Card>
  );
}
