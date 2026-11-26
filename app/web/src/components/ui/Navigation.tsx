// GD-1 (docs/60 mục 1): Thanh thẻ (tabs), Đường dẫn vị trí (breadcrumb), Phân trang.
import type { ReactNode } from 'react';

export interface TabItem {
  id: string;
  label: ReactNode;
  href: string;
}

/** Thanh thẻ dạng đường dẫn (mỗi thẻ là một địa chỉ, mở lại đúng thẻ khi tải lại trang). */
export function Tabs({ items, active, label }: { items: TabItem[]; active: string; label: string }) {
  return (
    <nav className="ui-the-chon" aria-label={label}>
      {items.map((t) => (
        <a key={t.id} href={t.href} className={t.id === active ? 'active' : undefined} aria-current={t.id === active ? 'page' : undefined}>
          {t.label}
        </a>
      ))}
    </nav>
  );
}

export function Breadcrumb({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav className="ui-vi-tri" aria-label="Vị trí">
      <ol>
        {items.map((item, i) => (
          <li key={i}>{item.href && i < items.length - 1 ? <a href={item.href}>{item.label}</a> : <span aria-current={i === items.length - 1 ? 'page' : undefined}>{item.label}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}

/** Phân trang: trang hiện tại đếm từ 1. */
export function Pagination({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className="ui-phan-trang" aria-label="Phân trang">
      <span>
        {from}–{to} trong {total}
      </span>
      <button type="button" className="ui-nut ui-nut-phu ui-nut-nho" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Trang trước
      </button>
      <span aria-current="page">
        Trang {page}/{pages}
      </span>
      <button type="button" className="ui-nut ui-nut-phu ui-nut-nho" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        Trang sau
      </button>
    </nav>
  );
}
