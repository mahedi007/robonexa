import { useBrand } from '@/lib/config';

/** Logo if configured, otherwise a neutral monogram in the accent colour. */
export function BrandMark({ size = 24 }: { size?: number }) {
  const brand = useBrand();
  if (brand.logoUrl) return <img src={brand.logoUrl} alt="" width={size} height={size} className="rounded" />;
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className="inline-flex items-center justify-center rounded-md bg-accent text-[11px] font-bold text-accent-fg"
    >
      {brand.shortName.slice(0, 1).toUpperCase()}
    </span>
  );
}
