import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useOrg } from '@/lib/org';
import { cn } from '@/lib/cn';
import { Alert, Badge, EmptyState, PageHeader, Skeleton } from '@/components/ui';
import { useChatbot } from '@/features/chatbots/api';
import { GeneralTab } from './tabs/general';
import { BehaviourTab } from './tabs/behaviour';
import { AppearanceTab } from './tabs/appearance';
import { LeadsTab } from './tabs/leads';
import { InstallTab } from './tabs/install';
import { TestChatTab } from './tabs/test-chat';

const TABS = [
  { id: 'general', label: 'General' },
  { id: 'behaviour', label: 'Behaviour' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'leads', label: 'Lead capture' },
  { id: 'install', label: 'Install' },
  { id: 'test', label: 'Test chat' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function ChatbotDetailPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'general') as TabId;
  const bot = useChatbot(id);
  const { current } = useOrg();
  const readOnly = !(current?.role === 'owner' || current?.role === 'admin') || current?.organizations?.status !== 'active';

  if (bot.isLoading) return <Skeleton className="h-64" />;
  if (bot.isError) return <Alert tone="error">{(bot.error as Error).message}</Alert>;
  if (!bot.data) return <EmptyState title="Chatbot not found" action={<Link className="text-sm underline" to="/app/chatbots">Back to chatbots</Link>}>It may have been deleted, or it belongs to another workspace.</EmptyState>;
  const b = bot.data;

  return (
    <>
      <Link to="/app/chatbots" className="mb-3 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"><ArrowLeft className="size-3.5" aria-hidden />Chatbots</Link>
      <PageHeader title={b.name} description={<span className="font-mono text-xs">{b.public_id}</span>}
        actions={b.is_active ? (b.test_mode ? <Badge tone="amber">Test mode</Badge> : <Badge tone="green">Live</Badge>) : <Badge>Off</Badge>} />
      {readOnly && <div className="mb-4"><Alert>You can view this chatbot. Only workspace owners and admins can change it.</Alert></div>}
      <div role="tablist" aria-label="Chatbot settings" className="mb-5 flex gap-1 overflow-x-auto border-b border-zinc-200">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} id={`tab-${t.id}`} aria-controls={`panel-${t.id}`}
            onClick={() => setParams({ tab: t.id }, { replace: true })}
            className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              tab === t.id ? 'border-zinc-900 text-zinc-900' : 'border-transparent text-zinc-500 hover:text-zinc-800')}>
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'general' && <GeneralTab bot={b} readOnly={readOnly} />}
        {tab === 'behaviour' && <BehaviourTab bot={b} readOnly={readOnly} />}
        {tab === 'appearance' && <AppearanceTab bot={b} readOnly={readOnly} />}
        {tab === 'leads' && <LeadsTab bot={b} readOnly={readOnly} />}
        {tab === 'install' && <InstallTab bot={b} readOnly={readOnly} />}
        {tab === 'test' && <TestChatTab bot={b} />}
      </div>
    </>
  );
}
