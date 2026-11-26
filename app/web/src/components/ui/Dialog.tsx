// GD-1 (docs/60 mục 1): Hộp thoại — đóng bằng phím Esc hoặc nút Đóng; nền mờ phía sau.
import { useEffect, useId, type ReactNode } from 'react';

export function Dialog({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="ui-hop-thoai-nen" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ui-hop-thoai" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="ui-nut ui-nut-chu ui-nut-nho" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="ui-hop-thoai-than">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}
