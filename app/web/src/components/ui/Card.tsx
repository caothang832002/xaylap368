// GD-1 (docs/60 mục 1, 3): Thẻ nội dung và Ô số liệu (KPI) ở đầu trang chi tiết.
import { useEffect, useRef, type HTMLAttributes, ReactNode } from 'react';

export function Card({ title, actions, children, tone, className, ...rest }: { title?: string; actions?: ReactNode; children: ReactNode; tone?: 'loi' | 'cho' } & Omit<HTMLAttributes<HTMLElement>, 'title'>) {
  return (
    <section className={['ui-the', tone ? `ui-the-${tone}` : '', className ?? ''].filter(Boolean).join(' ')} {...rest}>
      {(title || actions) && (
        <header className="ui-the-dau">
          {title && <h2>{title}</h2>}
          {actions && <div className="ui-the-nut">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export type Tone = 'dat' | 'cho' | 'loi' | 'nhap' | 'tin';

/** Ô số liệu: nhãn, số lớn (chữ số đều), ghi chú nhỏ. */
export function Kpi({ label, value, note, tone, icon }: { label: string; value: ReactNode; note?: ReactNode; tone?: Tone; icon?: ReactNode }) {
  return (
    <div className={`ui-so-lieu${tone ? ` ui-so-lieu-${tone}` : ''}`}>
      <div className="ui-so-lieu-nhan">
        {icon && <span aria-hidden="true">{icon}</span>}
        {label}
      </div>
      <div className="ui-so-lieu-gia-tri">{value}</div>
      {note && <div className="ui-so-lieu-ghi-chu">{note}</div>}
    </div>
  );
}

export function KpiRow({ children }: { children: ReactNode }) {
  return <div className="ui-hang-so-lieu">{children}</div>;
}

/** Đầu trang: tiêu đề, trạng thái, nút hành động chính bên phải. */
export function PageHeader({ title, status, actions, children }: { title: string; status?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="ui-dau-trang">
      <div className="ui-dau-trang-chu">
        <h1>
          {title} {status}
        </h1>
        {children}
      </div>
      {actions && <div className="ui-dau-trang-nut">{actions}</div>}
    </header>
  );
}

/** GD-3: khối gập mở (ví dụ form "Lập … mới" đặt ngay trên danh sách). Đóng sẵn để trang danh sách gọn. */
export function Collapsible({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (defaultOpen && ref.current) ref.current.open = true;
  }, [defaultOpen]);
  return (
    <details ref={ref} className="ui-the ui-gap-mo">
      <summary>{title}</summary>
      {children}
    </details>
  );
}
