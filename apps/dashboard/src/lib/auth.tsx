import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { api } from './api';
import type { Me } from './types';

interface AuthState {
  session: Session | null;
  loading: boolean;
  /** True right after a password-recovery link was opened. */
  recovery: boolean;
  me: Me | undefined;
  meLoading: boolean;
  refreshMe: () => Promise<unknown>;
  signOut: () => Promise<void>;
}
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovery, setRecovery] = useState(false);
  const qc = useQueryClient();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      if (event === 'SIGNED_OUT') qc.clear();
    });
    return () => sub.subscription.unsubscribe();
  }, [qc]);

  const meQuery = useQuery({
    queryKey: ['me', session?.user.id],
    queryFn: () => api<Me>('/v1/me'),
    enabled: !!session,
    staleTime: 60_000,
  });

  const value = useMemo<AuthState>(() => ({
    session,
    loading,
    recovery,
    me: meQuery.data,
    meLoading: meQuery.isLoading,
    refreshMe: () => meQuery.refetch(),
    signOut: async () => {
      await supabase.auth.signOut();
    },
  }), [session, loading, recovery, meQuery.data, meQuery.isLoading, meQuery]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
