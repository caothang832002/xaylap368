// GD-5 (docs/60 mục 15): danh sách việc sắp đến hạn — ô đánh dấu, hạn "Hôm nay" đỏ, "Ngày mai" cam, việc xong gạch ngang.
import type { ReactNode } from 'react';
import { formatDate } from '../../format';
import { Avatar } from './Avatar';
import type { Tone } from './Card';
import { EmptyState, Skeleton, StatusBadge } from './Feedback';

export type DueUrgency = 'overdue' | 'today' | 'tomorrow' | 'upcoming' | 'none' | 'done';

export interface DueBadgeInfo {
  label: string;
  tone: Tone;
  urgency: DueUrgency;
}

/** Chuẩn hóa mốc ngày sang chuỗi lịch YYYY-MM-DD (không phụ thuộc múi giờ UTC khi so ngày lịch). */
function toIsoDate(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    return match ? match[1] : null;
  }
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, '0');
  const d = String(value.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffCalendarDays(targetIso: string, refIso: string): number {
  const [ty, tm, td] = targetIso.split('-').map(Number);
  const [ry, rm, rd] = refIso.split('-').map(Number);
  const targetMs = Date.UTC(ty, tm - 1, td);
  const refMs = Date.UTC(ry, rm - 1, rd);
  return Math.round((targetMs - refMs) / 86_400_000);
}

/**
 * Tính nhãn và màu cho hạn hoàn thành theo docs/60 mục 15:
 * - Quá hạn: đỏ ("Quá hạn N ngày")
 * - Hôm nay: đỏ ("Hôm nay")
 * - Ngày mai: cam ("Ngày mai")
 * - Sau ngày mai: xám (dd/mm/yyyy)
 * - Đã xong: xám (không còn báo đỏ/cam)
 */
export function dueBadgeInfo(
  dueDate: string | null | undefined,
  referenceDate: string | Date = new Date(),
  completed = false,
): DueBadgeInfo {
  const targetIso = toIsoDate(dueDate);
  if (!targetIso) {
    return { label: 'Không có hạn', tone: 'nhap', urgency: completed ? 'done' : 'none' };
  }
  if (completed) {
    return { label: formatDate(targetIso), tone: 'nhap', urgency: 'done' };
  }
  const refIso = toIsoDate(referenceDate) ?? toIsoDate(new Date())!;
  const days = diffCalendarDays(targetIso, refIso);
  if (days < 0) return { label: `Quá hạn ${Math.abs(days)} ngày`, tone: 'loi', urgency: 'overdue' };
  if (days === 0) return { label: 'Hôm nay', tone: 'loi', urgency: 'today' };
  if (days === 1) return { label: 'Ngày mai', tone: 'cho', urgency: 'tomorrow' };
  return { label: formatDate(targetIso), tone: 'nhap', urgency: 'upcoming' };
}

export interface DueTaskItem {
  id: string;
  title: string;
  /** Ngày hạn dạng YYYY-MM-DD hoặc chuỗi ISO; null/undefined nếu không có hạn. */
  dueDate?: string | null;
  /** Nhãn hạn tùy chỉnh (ghi đè nhãn tự tính từ dueDate). */
  dueLabel?: string;
  /** Việc đã hoàn thành: ô đánh dấu được chọn và tiêu đề gạch ngang. */
  completed?: boolean;
  /** Khóa ô đánh dấu (ví dụ đang lưu hoặc chỉ xem). */
  disabled?: boolean;
  /** Đường dẫn mở bản ghi gốc khi bấm tiêu đề. */
  href?: string;
  /** Thông tin phụ (dự án, nguồn việc…). */
  meta?: string;
  /** Người phụ trách hiển thị bằng vòng chữ viết tắt. */
  assignee?: { name: string; seed?: string } | null;
}

export interface DueTaskListProps {
  items: DueTaskItem[];
  /** Gọi khi người dùng đánh dấu xong hoặc bỏ đánh dấu một việc. */
  onToggle?: (id: string, completed: boolean) => void;
  /** Ngày tham chiếu để tính "Hôm nay" / "Ngày mai" / "Quá hạn" (mặc định là ngày hiện tại). */
  today?: string | Date;
  /** Đang tải dữ liệu → hiện khung chờ. */
  loading?: boolean;
  /** Nội dung khi chưa có việc nào. */
  empty?: { title: string; hint?: string; action?: ReactNode };
  /** Tên vùng danh sách cho trình đọc màn hình. */
  ariaLabel?: string;
}

export function DueTaskList({
  items,
  onToggle,
  today,
  loading = false,
  empty,
  ariaLabel = 'Việc sắp đến hạn',
}: DueTaskListProps) {
  if (loading) {
    return <Skeleton lines={4} label="Đang tải danh sách việc sắp đến hạn…" />;
  }
  if (items.length === 0) {
    return (
      <EmptyState
        title={empty?.title ?? 'Không có việc nào sắp đến hạn.'}
        hint={empty?.hint}
        action={empty?.action}
      />
    );
  }
  const refDate = today ?? new Date();
  return (
    <ul className="ui-viec-han" aria-label={ariaLabel}>
      {items.map((item) => {
        const done = Boolean(item.completed);
        const due = dueBadgeInfo(item.dueDate, refDate, done);
        const checkboxDisabled = Boolean(item.disabled || !onToggle);
        return (
          <li key={item.id} className={`ui-viec-han-muc${done ? ' ui-viec-han-xong' : ''}`}>
            <label className="ui-viec-han-chon">
              <input
                type="checkbox"
                checked={done}
                disabled={checkboxDisabled}
                aria-label={`Đánh dấu hoàn thành: ${item.title}`}
                onChange={(e) => onToggle?.(item.id, e.target.checked)}
              />
            </label>
            <div className="ui-viec-han-noi-dung">
              {item.href ? (
                <a className="ui-viec-han-ten" href={item.href}>
                  {item.title}
                </a>
              ) : (
                <span className="ui-viec-han-ten">{item.title}</span>
              )}
              {item.meta && <span className="ui-viec-han-phu">{item.meta}</span>}
            </div>
            <div className="ui-viec-han-phai">
              {item.assignee && <Avatar name={item.assignee.name} seed={item.assignee.seed} size="sm" />}
              <StatusBadge tone={due.tone}>{item.dueLabel ?? due.label}</StatusBadge>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
