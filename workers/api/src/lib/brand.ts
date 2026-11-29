import type { Context } from 'hono';
import { resolveBrand, type BrandConfig } from '@robonexa/shared';
import type { AppEnv } from '../app';

/** Effective brand = env defaults + platform_settings.branding override (admin-editable, D1). */
export async function loadBrand(c: Context<AppEnv>): Promise<BrandConfig> {
  const s = await c.var.deps.platform.getSettings(['branding']);
  return resolveBrand(c.env as unknown as Record<string, string | undefined>,
    (s.branding as Partial<BrandConfig> | undefined) ?? null, ['APP_']);
}
