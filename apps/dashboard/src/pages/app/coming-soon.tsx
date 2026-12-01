import type { LucideIcon } from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/ui';

/** Honest placeholder: no fake data, says what arrives and when. */
export function ComingSoonPage({ title, description, icon: Icon, phase, details }: {
  title: string; description: string; icon: LucideIcon; phase: string; details: string;
}) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <EmptyState icon={<Icon className="size-8" />} title={`Arrives in ${phase}`}>{details}</EmptyState>
    </>
  );
}
