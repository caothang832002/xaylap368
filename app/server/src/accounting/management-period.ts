// M15-3 (docs/51 mục M15.3, M15.4; FIN-03): khóa kỳ quản trị theo tháng.
// Chứng từ có ngày trong tháng đã khóa KHÔNG lập mới, không sửa, không hủy, không chốt, không hủy chốt ở các phân hệ tiền
// (M4 kỳ thanh toán, M5 hóa đơn và thu chi, M9 phiếu kho – hóa đơn và chi trả nhà cung cấp, M12 sổ chi phí ghi tay, M13 duyệt thẻ
// chấm công). Sửa bằng chứng từ điều chỉnh có ngày trong kỳ đang mở. Đây là kiểm soát nội bộ, KHÔNG phải quy tắc pháp lý, nên được
// chặn (docs/51 mục M15.4). Tháng chưa có dòng ManagementPeriod là đang mở.
// Gọi `assertPeriodsOpen` TRONG giao dịch của nghiệp vụ gốc, trước khi ghi.
import { ConflictException } from '@nestjs/common';

/** Bảng kỳ quản trị không lọc theo dự án nên client đã lọc, client gốc và client trong giao dịch đều đọc được. */
type PeriodReader = { managementPeriod: { findMany(args: { where: { month: { in: Date[] }; status: 'KHOA' }; select: { month: true } }): Promise<{ month: Date }[]> } };

/** Ngày đầu tháng (UTC) của một ngày. */
export function monthStartOf(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

/** "YYYY-MM" của một ngày. */
export function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** "MM/YYYY" để hiện trong thông báo. */
export function monthText(date: Date): string {
  return `${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;
}

/** Đọc "YYYY-MM" thành ngày đầu tháng; sai dạng thì null. */
export function parseMonth(value: string): Date | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return null;
  return new Date(`${value}-01T00:00:00.000Z`);
}

/** Tháng đã kết thúc trước ngày `today` (chỉ khóa được tháng đã qua). */
export function monthEnded(month: Date, today: Date): boolean {
  return Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1) <= today.getTime();
}

/** Câu báo lỗi khi một trong các ngày rơi vào tháng đã khóa; null khi mọi ngày đều trong kỳ đang mở. */
export function lockedPeriodMessage(lockedMonths: ReadonlySet<string>, dates: readonly Date[], action: string): string | null {
  const hit = [...new Set(dates.map(monthKey))].filter((key) => lockedMonths.has(key)).sort();
  if (!hit.length) return null;
  const months = hit.map((key) => monthText(new Date(`${key}-01T00:00:00.000Z`))).join(', ');
  return `Kỳ quản trị tháng ${months} đã khóa: không ${action} chứng từ có ngày trong tháng đã khóa. Hãy lập chứng từ điều chỉnh có ngày trong kỳ đang mở, hoặc đề nghị kế toán trưởng mở lại kỳ.`;
}

/** Câu báo lỗi khi một trong các ngày thuộc tháng đã khóa (đọc cơ sở dữ liệu); null khi mọi ngày đều trong kỳ đang mở. */
export async function lockedPeriodProblem(client: object, dates: readonly (Date | null | undefined)[], action: string): Promise<{ message: string; months: string[] } | null> {
  const db = client as PeriodReader;
  const real = dates.filter((d): d is Date => d instanceof Date);
  if (!real.length) return null;
  const months = [...new Map(real.map((d) => [monthKey(d), monthStartOf(d)])).values()];
  const locked = await db.managementPeriod.findMany({ where: { month: { in: months }, status: 'KHOA' }, select: { month: true } });
  if (!locked.length) return null;
  const message = lockedPeriodMessage(new Set(locked.map((row) => monthKey(row.month))), real, action);
  return message ? { message, months: locked.map((row) => monthKey(row.month)).sort() } : null;
}

/**
 * Chặn khi một trong các ngày chứng từ thuộc tháng đã khóa. `action` là động từ tiếng Việt ("ghi", "hủy", "chốt"…).
 * Ngày null (chứng từ chưa có ngày) thì bỏ qua.
 */
export async function assertPeriodsOpen(client: object, dates: readonly (Date | null | undefined)[], action: string): Promise<void> {
  const problem = await lockedPeriodProblem(client, dates, action);
  if (problem) throw new ConflictException({ message: problem.message, kyQuanTriKhoa: problem.months });
}
