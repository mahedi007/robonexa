import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from './auth';
import type { Membership } from './types';

const KEY = 'aiw:dash:org';
interface OrgState {
  current: Membership | null;
  memberships: Membership[];
  select: (orgId: string) => void;
}
const OrgContext = createContext<OrgState>({ current: null, memberships: [], select: () => {} });

export function OrgProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const memberships = (me?.memberships ?? []).filter((m) => m.organizations);
  const [selected, setSelected] = useState<string | null>(() => {
    try { return localStorage.getItem(KEY); } catch { return null; }
  });
  useEffect(() => {
    if (!memberships.length) return;
    const valid = memberships.some((m) => m.organizations!.id === selected);
    if (!valid) setSelected(me?.profile?.default_org_id ?? memberships[0]!.organizations!.id);
  }, [memberships, selected, me?.profile?.default_org_id]);
  const current = memberships.find((m) => m.organizations!.id === selected) ?? memberships[0] ?? null;
  const select = (id: string) => {
    setSelected(id);
    try { localStorage.setItem(KEY, id); } catch { /* storage unavailable */ }
  };
  return <OrgContext.Provider value={{ current, memberships, select }}>{children}</OrgContext.Provider>;
}
export const useOrg = () => useContext(OrgContext);
