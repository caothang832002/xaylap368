// M26-1 (docs/58 mục C.1; docs/53 mục 3.2, 4.5): một mục việc gộp cho trang Hôm nay.
// Mức gấp tính lúc xem từ hạn, cờ khẩn và ngày hôm nay — không lưu.

export const TASK_GROUPS = ['TOI_LAM', 'TOI_DUYET', 'TOI_GIAO', 'TOI_THEO_DOI'] as const;
export type TaskGroup = (typeof TASK_GROUPS)[number];

export const URGENCIES = ['QUA_HAN', 'DEN_HAN', 'KHAN', 'BINH_THUONG'] as const;
export type Urgency = (typeof URGENCIES)[number];

/** Mục một nguồn trả về, trước khi tính mức gấp và gắn tên dự án. */
export interface TaskDraft {
  /** Mã loại của phân hệ gốc (NHAT_KY, DE_XUAT_VAT_TU, …). */
  kind: string;
  title: string;
  projectId: string | null;
  due: Date | null;
  /** Khẩn theo nguồn (ví dụ tồn tại nghiêm trọng). Quá hạn và đến hạn hôm nay vẫn thắng mức này. */
  urgent: boolean;
  /** Đường dẫn bấm vào, không có dấu # đầu. */
  href: string;
  group: TaskGroup;
  entityId: string;
  /** Việc M20 đang chờ chính người này bấm nhận. Nguồn khác không đặt. */
  waitingAccept?: boolean;
}

const URGENCY_RANK: Record<Urgency, number> = { QUA_HAN: 0, DEN_HAN: 1, KHAN: 2, BINH_THUONG: 3 };

export function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Mức gấp: quá hạn, đến hạn hôm nay, khẩn, còn lại. */
export function urgencyOf(due: Date | null, urgent: boolean, today: Date): Urgency {
  const dueDay = due ? isoDate(due) : null;
  const todayDay = isoDate(today);
  if (dueDay && dueDay < todayDay) return 'QUA_HAN';
  if (dueDay && dueDay === todayDay) return 'DEN_HAN';
  if (urgent) return 'KHAN';
  return 'BINH_THUONG';
}

/** Sắp quá hạn → đến hạn hôm nay → khẩn → còn lại, rồi theo hạn (không hạn xếp sau), rồi tiêu đề. */
export function compareTasks(a: Pick<TaskDraft, 'due' | 'urgent' | 'title' | 'entityId'>, b: Pick<TaskDraft, 'due' | 'urgent' | 'title' | 'entityId'>, today: Date): number {
  const byUrgency = URGENCY_RANK[urgencyOf(a.due, a.urgent, today)] - URGENCY_RANK[urgencyOf(b.due, b.urgent, today)];
  if (byUrgency !== 0) return byUrgency;
  const aDue = a.due ? isoDate(a.due) : '9999-12-31';
  const bDue = b.due ? isoDate(b.due) : '9999-12-31';
  if (aDue !== bDue) return aDue < bDue ? -1 : 1;
  const byTitle = a.title.localeCompare(b.title, 'vi');
  if (byTitle !== 0) return byTitle;
  return a.entityId.localeCompare(b.entityId);
}

/**
 * Tuần lịch chứa `day`: thứ Hai đến Chủ nhật, theo ngày UTC cùng quy ước `today()` của máy chủ.
 * 2026-11-29 (Chủ nhật) thuộc tuần 2026-11-23 .. 2026-11-29.
 */
export function currentWeek(day: Date): { from: Date; to: Date } {
  const start = new Date(`${isoDate(day)}T00:00:00.000Z`);
  const weekday = start.getUTCDay();
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
  const from = new Date(start.getTime() + mondayOffset * 86_400_000);
  const to = new Date(from.getTime() + 6 * 86_400_000);
  return { from, to };
}
