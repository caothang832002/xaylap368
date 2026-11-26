// GD-1 (docs/60 mục 1): Nút — chính, phụ, nguy hiểm, chỉ chữ. Vùng bấm tối thiểu 44px trên điện thoại.
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'chinh' | 'phu' | 'nguy-hiem' | 'chu';

function classOf(variant: ButtonVariant, small: boolean | undefined, extra: string | undefined): string {
  return ['ui-nut', `ui-nut-${variant}`, small ? 'ui-nut-nho' : '', extra ?? ''].filter(Boolean).join(' ');
}

interface Common {
  variant?: ButtonVariant;
  /** Biểu tượng đặt trước chữ (thành phần của lucide-react). */
  icon?: ReactNode;
  small?: boolean;
}

export function Button({ variant = 'chinh', icon, small, className, children, type = 'button', ...rest }: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={classOf(variant, small, className)} {...rest}>
      {icon && <span className="ui-nut-bieu-tuong" aria-hidden="true">{icon}</span>}
      {children}
    </button>
  );
}

/** Đường dẫn có hình nút (ví dụ nút hành động chính ở đầu trang danh sách). */
export function ButtonLink({ variant = 'chinh', icon, small, className, children, ...rest }: Common & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a className={classOf(variant, small, className)} {...rest}>
      {icon && <span className="ui-nut-bieu-tuong" aria-hidden="true">{icon}</span>}
      {children}
    </a>
  );
}
