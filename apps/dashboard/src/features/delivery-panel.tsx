import { ExternalLink, Mail } from 'lucide-react';
import { Alert, CopyButton } from '@/components/ui';
import type { ManualDelivery } from '@/lib/types';

/**
 * Manual email delivery (docs/phase2-decisions.md D2): nothing is sent automatically.
 * The admin opens a pre-filled draft in their own Gmail (or copies the link) and sends it personally.
 */
export function DeliveryPanel({ delivery }: { delivery: ManualDelivery }) {
  return (
    <div className="space-y-3">
      <Alert tone="success" title="Link ready — not sent yet">
        Send it to <span className="font-medium">{delivery.to}</span> yourself. The link works once.
      </Alert>
      <div className="flex flex-wrap gap-2">
        <a
          href={delivery.gmailComposeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center gap-2 rounded-md bg-zinc-900 px-3.5 text-sm font-medium text-white hover:bg-zinc-800"
        >
          <Mail className="size-4" aria-hidden /> Open draft in Gmail <ExternalLink className="size-3.5 opacity-70" aria-hidden />
        </a>
        <CopyButton value={delivery.link} label="Copy link" size="md" />
        <CopyButton value={`${delivery.subject}\n\n${delivery.body}`} label="Copy email text" size="md" />
        <a href={delivery.mailtoUrl} className="inline-flex h-9 items-center px-2 text-sm text-zinc-600 underline-offset-2 hover:underline">Other mail app</a>
      </div>
      <details className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
        <summary className="cursor-pointer font-medium text-zinc-700">Preview email</summary>
        <p className="mt-2 font-medium text-zinc-800">{delivery.subject}</p>
        <pre className="mt-1 whitespace-pre-wrap break-all font-sans">{delivery.body}</pre>
      </details>
    </div>
  );
}
