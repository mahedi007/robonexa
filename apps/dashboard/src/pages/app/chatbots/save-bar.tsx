import { Alert, Button } from '@/components/ui';

/** Consistent save area for every settings tab. */
export function SaveBar({ pending, error, saved, dirty, label = 'Save changes', disabled }: {
  pending: boolean; error: unknown; saved: boolean; dirty: boolean; label?: string; disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-zinc-100 px-4 py-3">
      <Button type="submit" loading={pending} disabled={!dirty || disabled}>{label}</Button>
      {error ? <Alert tone="error">{(error as Error).message}</Alert> : saved && !dirty ? <span className="text-sm text-emerald-700" role="status">Saved</span> : dirty ? <span className="text-sm text-zinc-500">Unsaved changes</span> : null}
    </div>
  );
}
