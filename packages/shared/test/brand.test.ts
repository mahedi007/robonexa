import { describe, expect, it } from 'vitest';
import { DEFAULT_BRAND, resolveBrand } from '../src/brand';

describe('resolveBrand', () => {
  it('returns defaults with no input', () => {
    expect(resolveBrand()).toEqual(DEFAULT_BRAND);
  });
  it('applies env with APP_ or VITE_ prefix', () => {
    const b = resolveBrand({ VITE_BRAND_NAME: 'Nexa Two', APP_BRAND_ACCENT_COLOR: '#111111' });
    expect(b.name).toBe('Nexa Two');
    expect(b.accentColor).toBe('#111111');
  });
  it('runtime override beats env', () => {
    const b = resolveBrand({ APP_BRAND_NAME: 'FromEnv' }, { name: 'FromAdmin' });
    expect(b.name).toBe('FromAdmin');
  });
  it('ignores invalid fields instead of breaking the brand', () => {
    const b = resolveBrand({}, { name: '', accentColor: 'blue', supportEmail: 'not-an-email' });
    expect(b.name).toBe(DEFAULT_BRAND.name);
    expect(b.accentColor).toBe(DEFAULT_BRAND.accentColor);
    expect(b.supportEmail).toBeNull();
  });
});
