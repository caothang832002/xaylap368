// M13-2 (docs/49 mục 4.2–4.4): hàm thuần của thẻ chấm công — kiểm tra chặn theo dòng, quy đổi công, đánh giá giờ làm thêm (PL-52).
// Giờ ghi bằng PHÚT (số nguyên). Công = phút × 10.000 ÷ số phút một công, làm tròn nửa lên MỘT lần ở chữ số lẻ thứ tư khi lưu.
import { formatQuantity } from '../money/money.js';
import { roundMoney } from '../money/money.js';

export const PL52_RULE_CODE = 'PL-52-GIO-LAM-THEM';
export const PL52_NO_THRESHOLD = 'Chưa có ngưỡng giờ làm thêm — chờ pháp chế nhập (PL-52, CHUA-DOI-CHIEU).';

export interface SheetWorkerInput {
  workerId: string;
  attendance: 'CO_MAT' | 'VANG_CO_PHEP' | 'VANG_KHONG_PHEP' | 'NGHI_OM' | 'DIEU_DI';
  regularMinutes: number;
  overtimeMinutes: number;
}

export interface SheetLaborInput {
  workerId: string;
  regularMinutes: number;
  overtimeMinutes: number;
}

/**
 * Lỗi chặn khi gửi duyệt (docs/49 mục 4.2), mỗi lỗi một câu tiếng Việt có tên công nhân:
 * vắng mà có giờ; giờ một người một ca vượt mức chặn cấu hình; tổng phân bổ (giờ thường, giờ làm thêm) khác giờ của dòng công nhân
 * (sai lệch cho phép 0); phân bổ cho người không có trên thẻ. Giờ âm bị chặn từ đầu vào và cơ sở dữ liệu.
 */
export function sheetProblems(workers: readonly SheetWorkerInput[], labor: readonly SheetLaborInput[], maxMinutesPerShift: number, nameOf: (workerId: string) => string): string[] {
  const problems: string[] = [];
  const byWorker = new Map<string, { regular: number; overtime: number }>();
  for (const l of labor) {
    const sum = byWorker.get(l.workerId) ?? { regular: 0, overtime: 0 };
    sum.regular += l.regularMinutes;
    sum.overtime += l.overtimeMinutes;
    byWorker.set(l.workerId, sum);
  }
  const onSheet = new Set(workers.map((w) => w.workerId));
  for (const w of workers) {
    const name = nameOf(w.workerId);
    const total = w.regularMinutes + w.overtimeMinutes;
    if (w.attendance !== 'CO_MAT' && total > 0) problems.push(`${name}: vắng mặt nhưng có giờ công.`);
    if (total > maxMinutesPerShift) problems.push(`${name}: ${hoursText(total)} giờ trong một ca, vượt mức tối đa ${hoursText(maxMinutesPerShift)} giờ (cấu hình chấm công).`);
    const allocated = byWorker.get(w.workerId) ?? { regular: 0, overtime: 0 };
    if (allocated.regular !== w.regularMinutes) problems.push(`${name}: đã phân bổ ${hoursText(allocated.regular)} giờ thường cho các dòng công việc, khác ${hoursText(w.regularMinutes)} giờ thường đã chấm.`);
    if (allocated.overtime !== w.overtimeMinutes) problems.push(`${name}: đã phân bổ ${hoursText(allocated.overtime)} giờ làm thêm cho các dòng công việc, khác ${hoursText(w.overtimeMinutes)} giờ làm thêm đã chấm.`);
  }
  for (const id of byWorker.keys()) if (!onSheet.has(id)) problems.push(`${nameOf(id)}: có phân bổ giờ công nhưng không có trong danh sách công nhân của thẻ.`);
  return problems;
}

/** Phút → giờ dạng chữ, dấu phẩy thập phân (ví dụ 450 → "7,5"). Chỉ để hiển thị. */
export function hoursText(minutes: number): string {
  const whole = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (rest === 0) return String(whole);
  return `${whole},${String(Math.round((rest / 60) * 100)).padStart(2, '0').replace(/0+$/, '')}`;
}

/** Công (4 chữ số lẻ, dạng chuỗi) = phút ÷ số phút một công, làm tròn nửa lên một lần. */
export function workdays(minutes: number, minutesPerWorkday: number): string {
  return formatQuantity(roundMoney(BigInt(minutes) * 10_000n, BigInt(minutesPerWorkday)));
}

/** Tham số của quy tắc PL-52 (giờ). Trống (null, thiếu, không phải số dương) = chưa có ngưỡng ở mức đó. */
export interface OvertimeLimits {
  gioiHanGioNgay: number | null;
  gioiHanGioThang: number | null;
  gioiHanGioNam: number | null;
}

export function overtimeLimitsOf(params: unknown): OvertimeLimits {
  const p = (params && typeof params === 'object' ? params : {}) as Record<string, unknown>;
  const pick = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  return { gioiHanGioNgay: pick(p.gioiHanGioNgay), gioiHanGioThang: pick(p.gioiHanGioThang), gioiHanGioNam: pick(p.gioiHanGioNam) };
}

export function hasAnyLimit(l: OvertimeLimits): boolean {
  return l.gioiHanGioNgay !== null || l.gioiHanGioThang !== null || l.gioiHanGioNam !== null;
}

/** Phút làm thêm đã có của một công nhân (kể cả thẻ đang xét) trong ngày, tháng, năm của thẻ. */
export interface OvertimeTotals {
  day: number;
  month: number;
  year: number;
}

/** Các mức vượt của một công nhân (rỗng = không vượt). Chỉ so với ngưỡng đã nhập; không tự đặt ngưỡng nào. */
export function overtimeBreaches(totals: OvertimeTotals, limits: OvertimeLimits): string[] {
  const out: string[] = [];
  const over = (minutes: number, hours: number | null, label: string) => {
    if (hours !== null && minutes > Math.round(hours * 60)) out.push(`${hoursText(minutes)} giờ làm thêm trong ${label}, vượt ngưỡng ${String(hours).replace('.', ',')} giờ`);
  };
  over(totals.day, limits.gioiHanGioNgay, 'ngày');
  over(totals.month, limits.gioiHanGioThang, 'tháng');
  over(totals.year, limits.gioiHanGioNam, 'năm');
  return out;
}
