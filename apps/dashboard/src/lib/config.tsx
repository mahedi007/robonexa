import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DEFAULT_BRAND, resolveBrand } from '@robonexa/shared';
import { api } from './api';
import type { PublicConfig } from './types';

const fallback: PublicConfig = {
  brand: resolveBrand(import.meta.env as unknown as Record<string, string | undefined>, null, ['VITE_']),
  registration: { mode: 'invite_only' },
  languages: ['en', 'bn', 'bn-Latn'],
};
const ConfigContext = createContext<PublicConfig>(fallback);

/** Brand + registration mode come from the API (admin-editable), with build-time env as fallback. */
export function ConfigProvider({ children }: { children: ReactNode }) {
  const { data } = useQuery({
    queryKey: ['public-config'],
    queryFn: () => api<PublicConfig>('/v1/public/config', { auth: false }),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const config = data ?? fallback;
  useEffect(() => {
    document.title = config.brand.name || DEFAULT_BRAND.name;
    document.documentElement.style.setProperty('--brand-accent', config.brand.accentColor);
  }, [config.brand]);
  return <ConfigContext.Provider value={config}>{children}</ConfigContext.Provider>;
}
export const useConfig = () => useContext(ConfigContext);
export const useBrand = () => useContext(ConfigContext).brand;
