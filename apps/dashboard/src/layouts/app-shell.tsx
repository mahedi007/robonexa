import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { LogOut, Menu, Shield, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useBrand } from '@/lib/config';
import { useOrg } from '@/lib/org';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui';
import { BrandMark } from './brand-mark';
import { ADMIN_NAV, APP_NAV } from './nav';

function NavItem({ to, label, icon: Icon, end, onNavigate }: { to: string; label: string; icon: typeof Menu; end?: boolean; onNavigate?: () => void }) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={({ isActive }) => cn(
        'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors',
        isActive ? 'bg-zinc-200/70 text-zinc-900' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900',
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden /> {label}
    </NavLink>
  );
}

export function AppShell({ area }: { area: 'app' | 'admin' }) {
  const brand = useBrand();
  const { me, signOut } = useAuth();
  const { current, memberships, select } = useOrg();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col gap-4 p-3">
      <div className="flex items-center gap-2 px-1.5 py-1 text-sm font-semibold"><BrandMark size={22} /> {brand.name}</div>
      {area === 'app' && memberships.length > 0 && (
        <label className="block px-1">
          <span className="sr-only">Workspace</span>
          <select
            value={current?.organizations?.id ?? ''}
            onChange={(e) => select(e.target.value)}
            className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-[13px]"
          >
            {memberships.map((m) => <option key={m.organizations!.id} value={m.organizations!.id}>{m.organizations!.name}</option>)}
          </select>
        </label>
      )}
      <div className="flex-1 space-y-0.5 overflow-y-auto">
        {(area === 'app' ? APP_NAV : ADMIN_NAV).map((item) => (
          <NavItem key={item.to} {...item} end={'end' in item ? item.end : false} onNavigate={close} />
        ))}
      </div>
      <div className="space-y-0.5 border-t border-zinc-200 pt-3">
        {me?.isPlatformAdmin && (area === 'app'
          ? <NavItem to="/admin/invitations" label="Platform admin" icon={Shield} onNavigate={close} />
          : memberships.length > 0 && <NavItem to="/app" label="Back to workspace" icon={Shield} onNavigate={close} />)}
        <div className="truncate px-2.5 py-1 text-xs text-zinc-500" title={me?.user.email ?? ''}>{me?.user.email}</div>
        <button
          onClick={async () => { await signOut(); navigate('/login'); }}
          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
        >
          <LogOut className="size-4" aria-hidden /> Sign out
        </button>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 border-r border-zinc-200 bg-zinc-50 md:block">
        <div className="sticky top-0 h-screen">{sidebar}</div>
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-zinc-950/30" onClick={close} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-zinc-200 bg-zinc-50">
            <button onClick={close} className="absolute right-2 top-2 rounded p-1.5 text-zinc-500 hover:bg-zinc-100" aria-label="Close navigation"><X className="size-4" /></button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b border-zinc-200 bg-white/90 px-4 backdrop-blur md:px-6">
          <button onClick={() => setOpen(true)} className="rounded p-1.5 text-zinc-600 hover:bg-zinc-100 md:hidden" aria-label="Open navigation"><Menu className="size-4" /></button>
          <span className="truncate text-sm text-zinc-500">
            {area === 'admin' ? 'Platform administration' : current?.organizations?.name}
          </span>
          {area === 'app' && current?.organizations?.status === 'suspended' && <Badge tone="red">Suspended</Badge>}
          {area === 'app' && current && <span className="ml-auto"><Badge>{current.role}</Badge></span>}
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-8 md:py-8"><Outlet /></main>
      </div>
    </div>
  );
}
