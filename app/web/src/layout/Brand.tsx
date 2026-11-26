// GD-1 (docs/60 mục 2): biểu trưng tạm — chữ "368" trong khối vuông màu chính, kèm tên. Có logo thật thì đặt BRAND.logoUrl.
import { BRAND } from '../brand';

export function BrandMark({ size = 36 }: { size?: number }) {
  if (BRAND.logoUrl) return <img src={BRAND.logoUrl} alt={BRAND.name} width={size} height={size} />;
  return (
    <span className="bo-cuc-bieu-trung" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} aria-hidden="true">
      {BRAND.mark}
    </span>
  );
}

export function BrandLockup({ href, compact }: { href?: string; compact?: boolean }) {
  const content = (
    <>
      <BrandMark />
      {!compact && <span className="bo-cuc-ten">{BRAND.name}</span>}
    </>
  );
  return href ? (
    <a className="bo-cuc-thuong-hieu" href={href} aria-label={BRAND.name}>
      {content}
    </a>
  ) : (
    <span className="bo-cuc-thuong-hieu">{content}</span>
  );
}
