import { Bot, BookOpen, Code2, Palette } from 'lucide-react';
import { useOrg } from '@/lib/org';
import { useAuth } from '@/lib/auth';
import { Card, CardHeader, PageHeader } from '@/components/ui';

const STEPS = [
  { icon: Bot, title: 'Create your chatbot', text: 'Name it, describe your business and choose its tone and languages.', phase: 'Phase 3' },
  { icon: BookOpen, title: 'Add knowledge', text: 'Connect your website, upload PDFs and add FAQs in English or Bangla.', phase: 'Phase 3' },
  { icon: Palette, title: 'Customise the widget', text: 'Brand colours, position, welcome message and suggested questions.', phase: 'Phase 3' },
  { icon: Code2, title: 'Install on your website', text: 'Copy one script tag. Works on WordPress, Shopify, Webflow, Wix and custom sites.', phase: 'Phase 3' },
];

export function OverviewPage() {
  const { current } = useOrg();
  const { me } = useAuth();
  const firstName = me?.profile?.full_name?.split(' ')[0];
  return (
    <>
      <PageHeader title={firstName ? `Welcome, ${firstName}` : 'Welcome'} description={current?.organizations?.name} />
      <Card>
        <CardHeader title="Get started" description="Four steps to a working assistant on your website. Each step unlocks as it ships during the beta." />
        <ol className="divide-y divide-zinc-100">
          {STEPS.map(({ icon: Icon, title, text, phase }, i) => (
            <li key={title} className="flex items-start gap-3 px-4 py-3.5">
              <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border border-zinc-300 text-xs font-medium text-zinc-500">{i + 1}</span>
              <Icon className="mt-0.5 size-4 shrink-0 text-zinc-400" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-900">{title}</p>
                <p className="text-sm text-zinc-500">{text}</p>
              </div>
              <span className="shrink-0 text-xs text-zinc-400">Coming in {phase}</span>
            </li>
          ))}
        </ol>
      </Card>
    </>
  );
}
