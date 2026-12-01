// M20-4 (docs/53 mục 3.4, 4.7): hàm thuần tính kỳ báo cáo định kỳ (tuần, tháng, quý), hạn nộp theo lịch làm việc và trạng thái trễ.
// Mọi tính toán ngày theo lịch Việt Nam (UTC+7), dùng chung WorkCalendar của M20-1.
import { addCalendarDays, isWorkingDay, weekday, type WorkCalendar } from './work-calendar.js';
import { clampMonthDay } from './work-recurrence.js';

export const PERIODIC_REPORT_SUBJECTS = ['CA_NHAN', 'DON_VI', 'DU_AN'] as const;
export type PeriodicReportSubjectName = (typeof PERIODIC_REPORT_SUBJECTS)[number];

export const PERIODIC_REPORT_CYCLES = ['TUAN', 'THANG', 'QUY'] as const;
export type PeriodicReportCycleName = (typeof PERIODIC_REPORT_CYCLES)[number];

export const REPORT_SECTION_KINDS = [
  'VIEC_TRONG_KY',
  'CHI_TIEU',
  'SO_LIEU_DU_AN',
  'BAO_CAO_DUNG_SAN',
  'VIET_TAY',
  'KE_HOACH_KY_SAU',
] as const;
export type ReportSectionKindName = (typeof REPORT_SECTION_KINDS)[number];

export const PERIODIC_REPORT_STATUSES = [
  'CHUA_LAP',
  'NHAP',
  'DA_NOP',
  'DA_XEM',
  'TRA_LAI',
  'DA_DUYET_GUI',
  'DA_GUI',
] as const;
export type PeriodicReportStatusName = (typeof PERIODIC_REPORT_STATUSES)[number];

/** Các trạng thái đã nộp (tính báo cáo đúng hạn, tham khảo đơn vị...). */
export const SUBMITTED_REPORT_STATUSES = ['DA_NOP', 'DA_XEM', 'DA_DUYET_GUI', 'DA_GUI'] as const;

export const RECIPIENT_RULES = ['QUAN_LY_TRUC_TIEP', 'TRUONG_DON_VI', 'GIAM_DOC_DU_AN'] as const;
export type RecipientRuleName = (typeof RECIPIENT_RULES)[number];

export const PROJECT_METRIC_CODES = [
  'NHAT_KY_XAC_NHAN',
  'NGHIEM_THU_DAT',
  'THANH_TOAN_CHOT',
  'THU_TIEN',
  'TIEN_DO',
  'TON_TAI_MO',
] as const;
export type ProjectMetricCode = (typeof PROJECT_METRIC_CODES)[number];

export interface ReportPeriodRange {
  periodKey: string;
  /** YYYY-MM-DD (UTC @db.Date) */
  from: string;
  /** YYYY-MM-DD (UTC @db.Date) */
  to: string;
}

const DUE_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidDueTime(value: string): boolean {
  return DUE_TIME_RE.test(value);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function utcMs(iso: string): number {
  return Date.parse(`${iso}T00:00:00.000Z`);
}

/** Kỳ báo cáo chứa ngày `dateIso` (YYYY-MM-DD): TUAN (T2–CN, mã ISO YYYY-Www), THANG (YYYY-MM), QUY (YYYY-Qq). */
export function periodForDate(cycle: PeriodicReportCycleName, dateIso: string): ReportPeriodRange {
  const [year, month] = dateIso.split('-').map(Number);
  if (cycle === 'TUAN') {
    const wd = weekday(dateIso);
    const from = addCalendarDays(dateIso, -(wd - 1));
    const to = addCalendarDays(from, 6);
    const thursday = addCalendarDays(from, 3);
    const isoYear = Number(thursday.slice(0, 4));
    const jan1 = `${isoYear}-01-01`;
    const dayOfYear = Math.floor((utcMs(thursday) - utcMs(jan1)) / 86_400_000) + 1;
    const weekNo = Math.floor((dayOfYear - 1) / 7) + 1;
    return { periodKey: `${isoYear}-W${pad2(weekNo)}`, from, to };
  }
  if (cycle === 'THANG') {
    const from = `${String(year).padStart(4, '0')}-${pad2(month)}-01`;
    const to = clampMonthDay(year, month, 31);
    return { periodKey: `${String(year).padStart(4, '0')}-${pad2(month)}`, from, to };
  }
  const quarter = Math.floor((month - 1) / 3) + 1;
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const from = `${String(year).padStart(4, '0')}-${pad2(startMonth)}-01`;
  const to = clampMonthDay(year, endMonth, 31);
  return { periodKey: `${String(year).padStart(4, '0')}-Q${quarter}`, from, to };
}

/**
 * Tính thời điểm hạn nộp trong một kỳ theo lịch làm việc (giờ Việt Nam UTC+7).
 * Nếu ngày hạn rơi vào ngày nghỉ (cuối tuần hoặc lễ), tự dời sang ngày làm việc kế tiếp để không ép nộp sớm hơn ngày nghỉ.
 */
export function computeReportDueAt(
  cycle: PeriodicReportCycleName,
  period: Pick<ReportPeriodRange, 'from' | 'to'>,
  dueDay: number,
  dueTime: string,
  calendar: WorkCalendar,
): Date {
  const safeTime = isValidDueTime(dueTime) ? dueTime : '17:00';
  let nominalDay: string;
  if (cycle === 'TUAN') {
    const offset = Math.min(Math.max(dueDay, 1), 7) - 1;
    nominalDay = addCalendarDays(period.from, offset);
  } else if (cycle === 'THANG') {
    const [y, m] = period.from.split('-').map(Number);
    nominalDay = clampMonthDay(y, m, dueDay);
  } else {
    const [y, m] = period.to.split('-').map(Number);
    nominalDay = clampMonthDay(y, m, dueDay);
  }
  let adjusted = nominalDay;
  for (let guard = 0; !isWorkingDay(adjusted, calendar) && guard < 60; guard += 1) {
    adjusted = addCalendarDays(adjusted, 1);
  }
  return new Date(`${adjusted}T${safeTime}:00+07:00`);
}

/** Nộp trễ tính theo thời điểm nộp LẦN ĐẦU so với hạn nộp. */
export function isSubmissionLate(firstSubmittedAt: Date, dueAt: Date): boolean {
  return firstSubmittedAt.getTime() > dueAt.getTime();
}
