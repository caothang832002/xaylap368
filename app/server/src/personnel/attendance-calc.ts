// M19-4 (docs/52 mục 3.4, 4.4; PL-52): hàm thuần của chấm công văn phòng, đơn nghỉ, phép năm, bảng công tháng hợp nhất.
// Công, ngày nghỉ ghi PHẦN VẠN (10.000 = 1 công / 1 ngày) — số nguyên, không dùng số thực.
// Lịch: ngày làm việc trong tuần lấy từ cấu hình lịch `tienDo` của M12 (0 = chủ nhật … 6 = thứ bảy, như schedule-calc);
// ngày lễ do phòng nhân sự nhập (bảng Holiday — phần mềm không nạp sẵn, PL-58 CHUA-DOI-CHIEU).
import type { AttendanceSymbol } from './hr-config.js';

const DAY_MS = 86_400_000;
export const FULL_BP = 10_000;
export const HALF_BP = 5_000;

export interface HrCalendar {
  /** Ngày làm việc trong tuần theo getUTCDay (0 = chủ nhật). */
  workdays: ReadonlySet<number>;
  /** Ngày lễ đã nhập: YYYY-MM-DD → có hưởng lương. */
  holidays: ReadonlyMap<string, boolean>;
}

export type DayType = 'THUONG' | 'NGHI_TUAN' | 'LE';

export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

export function dayType(iso: string, cal: HrCalendar): DayType {
  if (cal.holidays.has(iso)) return 'LE';
  return cal.workdays.has(utc(iso).getUTCDay()) ? 'THUONG' : 'NGHI_TUAN';
}

/** Mọi ngày của tháng (tháng = ngày đầu tháng UTC). */
export function monthDays(month: Date): string[] {
  const out: string[] = [];
  const end = Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1);
  for (let t = Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1); t < end; t += DAY_MS) out.push(isoDay(new Date(t)));
  return out;
}

export function monthEnd(month: Date): Date {
  return new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0));
}

/** Ngày làm việc theo lịch (bỏ ngày nghỉ tuần và ngày lễ đã nhập) của tháng. */
export function workingDaysOfMonth(month: Date, cal: HrCalendar): string[] {
  return monthDays(month).filter((d) => dayType(d, cal) === 'THUONG');
}

/**
 * Ngày nghỉ của một đơn (docs/52 mục 4.4): chỉ ngày làm việc theo lịch, bỏ ngày nghỉ hằng tuần và ngày lễ đã nhập.
 * Nửa ngày đầu: ngày đầu tính 0,5; nửa ngày cuối: ngày cuối tính 0,5 (đơn một ngày có cờ nửa ngày thì tính 0,5).
 */
export function leaveDays(from: Date, to: Date, halfStart: boolean, halfEnd: boolean, cal: HrCalendar): { ngay: string; phanVan: number }[] {
  const out: { ngay: string; phanVan: number }[] = [];
  if (to < from) return out;
  const first = isoDay(from);
  const last = isoDay(to);
  for (let t = from.getTime(); t <= to.getTime(); t += DAY_MS) {
    const iso = isoDay(new Date(t));
    if (dayType(iso, cal) !== 'THUONG') continue;
    const half = (iso === first && halfStart) || (iso === last && halfEnd);
    out.push({ ngay: iso, phanVan: half ? HALF_BP : FULL_BP });
  }
  return out;
}

export const sumBp = (rows: readonly { phanVan: number }[]) => rows.reduce((s, r) => s + r.phanVan, 0);

/** Hai khoảng ngày (tính cả hai đầu) có chồng nhau không. */
export function rangesOverlap(a: { from: Date; to: Date }, b: { from: Date; to: Date }): boolean {
  return a.from.getTime() <= b.to.getTime() && b.from.getTime() <= a.to.getTime();
}

/** Phần vạn → chữ (dấu phẩy thập phân, bỏ số 0 thừa): 25000 → "2,5". */
export function bpText(bp: number): string {
  const sign = bp < 0 ? '-' : '';
  const abs = Math.abs(bp);
  const whole = Math.floor(abs / FULL_BP);
  const rest = abs % FULL_BP;
  return rest === 0 ? `${sign}${whole}` : `${sign}${whole},${String(rest).padStart(4, '0').replace(/0+$/, '')}`;
}

/** Số thập phân dạng chuỗi (Decimal 4 chữ số lẻ của thẻ M13, ví dụ "1.0000") → phần vạn. Không qua số thực. */
export function decimalToBp(value: string | null | undefined): number {
  if (!value) return 0;
  const m = /^(-?)(\d+)(?:\.(\d{1,4})\d*)?$/.exec(value.trim());
  if (!m) return 0;
  const bp = Number(m[2]) * FULL_BP + Number((m[3] ?? '').padEnd(4, '0'));
  return m[1] ? -bp : bp;
}

/** Phép năm: còn lại = được hưởng + chuyển sang − đã dùng (phần vạn). */
export function leaveBalance(entitledBp: number, carriedBp: number, usedBp: number) {
  return { duocHuong: entitledBp, chuyenSang: carriedBp, daDung: usedBp, conLai: entitledBp + carriedBp - usedBp };
}

/** Cảnh báo vượt phép (không chặn — người duyệt vẫn duyệt được, ghi "vượt phép"). null khi không vượt. */
export function overBalanceWarning(requestBp: number, remainingBp: number): string | null {
  if (requestBp <= remainingBp) return null;
  return `Vượt phép: đơn xin ${bpText(requestBp)} ngày phép năm, số phép còn lại ${bpText(remainingBp)} ngày. Người duyệt vẫn duyệt được; đơn được ghi "vượt phép".`;
}

export interface OfficeDay {
  ngay: string;
  kyHieu: string;
  phanVan: number;
  phutLamThem: number;
  nguon: 'NHAP_TAY' | 'DON_NGHI' | 'NHAP_TEP';
}

export interface SheetDay {
  ngay: string;
  /** Công giờ thường từ thẻ M13 đã duyệt (phần vạn). */
  phanVan: number;
  phutLamThem: number;
}

export interface SummaryDay {
  ngay: string;
  kyHieu: string | null;
  cong: number;
  nguon: 'NHAP_TAY' | 'DON_NGHI' | 'NHAP_TEP' | 'THE_CHAM_CONG' | 'TRONG';
}

export interface MonthSummary {
  actualBp: number;
  paidLeave: Record<string, number>;
  unpaidBp: number;
  overtimeRegularMin: number;
  overtimeRestDayMin: number;
  overtimeHolidayMin: number;
  standardBp: number;
  days: SummaryDay[];
}

/**
 * Bảng công tháng hợp nhất của một nhân viên (docs/52 mục 3.4): chấm công văn phòng + công từ thẻ M13 đã duyệt (chỉ đọc).
 * Giờ làm thêm phân loại theo lịch (ngày thường, ngày nghỉ tuần, ngày lễ), không theo hệ số. Công chuẩn = số ngày làm việc × 1 công.
 * Ký hiệu không còn trong cấu hình thì tính như nghỉ không lương (để người chốt thấy và sửa).
 */
export function summarizeMonth(month: Date, cal: HrCalendar, symbols: readonly AttendanceSymbol[], office: readonly OfficeDay[], sheets: readonly SheetDay[]): MonthSummary {
  const bySymbol = new Map(symbols.map((s) => [s.ma, s]));
  const officeByDay = new Map(office.map((o) => [o.ngay, o]));
  const sheetByDay = new Map<string, SheetDay>();
  for (const s of sheets) {
    const prev = sheetByDay.get(s.ngay);
    sheetByDay.set(s.ngay, prev ? { ngay: s.ngay, phanVan: prev.phanVan + s.phanVan, phutLamThem: prev.phutLamThem + s.phutLamThem } : { ...s });
  }
  const out: MonthSummary = { actualBp: 0, paidLeave: {}, unpaidBp: 0, overtimeRegularMin: 0, overtimeRestDayMin: 0, overtimeHolidayMin: 0, standardBp: workingDaysOfMonth(month, cal).length * FULL_BP, days: [] };
  const addOvertime = (iso: string, minutes: number) => {
    if (minutes <= 0) return;
    const type = dayType(iso, cal);
    if (type === 'LE') out.overtimeHolidayMin += minutes;
    else if (type === 'NGHI_TUAN') out.overtimeRestDayMin += minutes;
    else out.overtimeRegularMin += minutes;
  };
  for (const iso of monthDays(month)) {
    const sheet = sheetByDay.get(iso);
    const entry = officeByDay.get(iso);
    if (sheet) {
      out.actualBp += sheet.phanVan;
      addOvertime(iso, sheet.phutLamThem);
      out.days.push({ ngay: iso, kyHieu: null, cong: sheet.phanVan, nguon: 'THE_CHAM_CONG' });
      continue;
    }
    if (!entry) {
      out.days.push({ ngay: iso, kyHieu: null, cong: 0, nguon: 'TRONG' });
      continue;
    }
    const symbol = bySymbol.get(entry.kyHieu);
    if (!symbol || symbol.loai === 'NGHI_KHONG_LUONG' || (!symbol.tinhLuong && symbol.loai !== 'DI_LAM' && symbol.loai !== 'CONG_TAC')) out.unpaidBp += entry.phanVan;
    else if (symbol.loai === 'DI_LAM' || symbol.loai === 'CONG_TAC') out.actualBp += entry.phanVan;
    else out.paidLeave[symbol.ma] = (out.paidLeave[symbol.ma] ?? 0) + entry.phanVan;
    addOvertime(iso, entry.phutLamThem);
    out.days.push({ ngay: iso, kyHieu: entry.kyHieu, cong: entry.phanVan, nguon: entry.nguon });
  }
  return out;
}

/** Ngày làm việc trong tháng chưa có ký hiệu (không có chấm công văn phòng, không có thẻ M13 đã duyệt). */
export function missingWorkdays(month: Date, cal: HrCalendar, covered: ReadonlySet<string>, from?: Date | null, to?: Date | null): string[] {
  return workingDaysOfMonth(month, cal).filter((d) => !covered.has(d) && (!from || d >= isoDay(from)) && (!to || d <= isoDay(to)));
}

/**
 * PL-52 (docs/52 mục 4.4): phút làm thêm trong ngày, tháng, năm của ngày `at`, CỘNG cả chấm công văn phòng và thẻ M13 đã duyệt.
 * Ngưỡng và cách so dùng đúng hàm của M13-2 (overtimeBreaches) — không có quy tắc thứ hai.
 */
export function overtimeTotalsAt(at: Date, office: readonly { ngay: string; phut: number }[], sheets: readonly { ngay: string; phut: number }[]): { day: number; month: number; year: number } {
  const iso = isoDay(at);
  const all = [...office, ...sheets].filter((x) => x.ngay.slice(0, 4) === iso.slice(0, 4));
  const sum = (pred: (x: { ngay: string }) => boolean) => all.filter(pred).reduce((s, x) => s + x.phut, 0);
  return { day: sum((x) => x.ngay === iso), month: sum((x) => x.ngay.slice(0, 7) === iso.slice(0, 7)), year: sum(() => true) };
}
