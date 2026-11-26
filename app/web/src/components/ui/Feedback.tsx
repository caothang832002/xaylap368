// GD-1 (docs/60 mục 1): Nhãn trạng thái, Thông báo, Ô trống (empty state), Khung tải (skeleton).
import type { ReactNode } from 'react';
import type { Tone } from './Card';

/** Nhãn trạng thái: xanh lá (đạt, hiệu lực), vàng (sắp hạn, chờ), đỏ (quá hạn, lỗi), xám (nháp, hủy), xanh dương (thông tin). */
export function StatusBadge({ tone = 'nhap', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`ui-nhan ui-nhan-${tone}`}>{children}</span>;
}

/**
 * Thông báo trong trang. Lỗi dùng role="alert" để trình đọc màn hình đọc ngay; thông báo khác là vùng trạng thái.
 * `passive` (GD-3): ghi chú có sẵn từ lúc mở trang (không phải kết quả của thao tác vừa làm) — role="note", không đọc chen ngang.
 */
export function Notice({ tone = 'tin', title, children, onClose, passive }: { tone?: Exclude<Tone, 'nhap'>; title?: string; children: ReactNode; onClose?: () => void; passive?: boolean }) {
  return (
    <div className={`ui-thong-bao ui-thong-bao-${tone}`} role={passive ? 'note' : tone === 'loi' ? 'alert' : 'status'}>
      <div>
        {title && <strong>{title} </strong>}
        {children}
      </div>
      {onClose && (
        <button type="button" className="ui-thong-bao-dong" aria-label="Đóng thông báo" onClick={onClose}>
          ×
        </button>
      )}
    </div>
  );
}

/** Ô trống: nói rõ vì sao chưa có gì và làm gì tiếp theo. */
export function EmptyState({ title, hint, action, icon }: { title: string; hint?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="ui-o-trong">
      {icon && <div className="ui-o-trong-bieu-tuong" aria-hidden="true">{icon}</div>}
      <p className="ui-o-trong-tieu-de">{title}</p>
      {hint && <p className="ui-o-trong-goi-y">{hint}</p>}
      {action && <div>{action}</div>}
    </div>
  );
}

/**
 * Khung tải: các thanh xám giữ chỗ trong lúc chờ dữ liệu. `quiet`: không tự xưng là vùng trạng thái (dùng ở chỗ trang đã
 * có vùng trạng thái riêng, để trình đọc màn hình không đọc chồng), chỉ kèm dòng chữ ẩn.
 */
export function Skeleton({ lines = 3, label = 'Đang tải…', quiet }: { lines?: number; label?: string; quiet?: boolean }) {
  const bars = Array.from({ length: lines }, (_, i) => <span key={i} style={{ width: `${92 - ((i * 17) % 40)}%` }} />);
  if (quiet) {
    return (
      <div className="ui-khung-tai">
        <p className="ui-an">{label}</p>
        {bars}
      </div>
    );
  }
  return (
    <div className="ui-khung-tai" role="status" aria-label={label}>
      {bars}
    </div>
  );
}
