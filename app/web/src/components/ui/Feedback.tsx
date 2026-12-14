// GD-1, GD-5 (docs/60 mục 1, 15): Nhãn trạng thái viên thuốc, Thông báo, Ô trống (empty state), Khung tải (skeleton).
import { EmptySketch } from '../../ux/NetVe';
import type { ReactNode } from 'react';
import { label } from '../../format';
import type { Tone } from './Card';
import { statusTone, type StatusDomain } from './status';

/**
 * Nhãn trạng thái dạng viên thuốc màu nhạt chữ đậm:
 * xanh lá (đạt, hiệu lực), cam (sắp hạn, chờ), đỏ (quá hạn, lỗi), xám (nháp, hủy), tím – xanh dương (đang làm, thông tin).
 * Có thể truyền trực tiếp `tone`, hoặc truyền `status` để tự tra màu trong bảng STATUS_TONES dùng chung cho mọi phân hệ.
 */
export function StatusBadge({
  tone,
  status,
  domain,
  children,
}: {
  tone?: Tone;
  status?: string | null;
  domain?: StatusDomain;
  children?: ReactNode;
}) {
  const resolvedTone = tone ?? statusTone(status, domain);
  const content = children ?? (status ? label(status) : '—');
  return <span className={`ui-nhan ui-nhan-${resolvedTone}`}>{content}</span>;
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
  void icon; // BẢN THỬ unslop: ô trống dùng hình vẽ tay chung thay cho biểu tượng.
  return (
    <div className="ui-o-trong">
      <EmptySketch />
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
