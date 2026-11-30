// M20-2 (docs/53 mục 3.1, 4.4): ngày sinh của mẫu việc định kỳ. Hàm thuần, không đọc cơ sở dữ liệu.
// Một lần chạy chỉ giữ kỳ mới nhất chưa ghi và đánh dấu các kỳ cũ hơn là bỏ qua.
import { addCalendarDays, isWorkingDay, weekday, type WorkCalendar } from './work-calendar.js';

export const RECURRING_RULES = ['HANG_NGAY_LAM_VIEC', 'HANG_TUAN', 'HANG_THANG', 'HANG_QUY'] as const;
export type RecurringRuleName = (typeof RECURRING_RULES)[number];

export interface RecurrenceSpec {
  rule: RecurringRuleName;
  /** 1 = thứ hai … 7 = chủ nhật. Bắt buộc với HANG_TUAN. */
  weekday: number | null;
  /** Ngày trong tháng 1–31. Tháng ngắn lấy ngày cuối. Bắt buộc với HANG_THANG và HANG_QUY. */
  monthDay: number | null;
  startsOn: string;
  endsOn: string | null;
}

export interface OccurrencePlan {
  /** Kỳ mới nhất chưa ghi, hoặc null nếu không còn kỳ nào đến hôm nay. */
  generate: string | null;
  /** Các kỳ cũ hơn chưa ghi — không sinh việc. */
  skip: string[];
}

function limitOf(spec: RecurrenceSpec, through: string): string {
  if (spec.endsOn && spec.endsOn < through) return spec.endsOn;
  return through;
}

function monthIndex(year: number, month: number): number {
  return year * 12 + (month - 1);
}

function fromIndex(index: number): { year: number; month: number } {
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Ngày `day` trong tháng, kẹp về ngày cuối nếu tháng ngắn hơn. */
export function clampMonthDay(year: number, month: number, day: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clamped = Math.min(Math.max(day, 1), last);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}

function monthDates(spec: RecurrenceSpec, through: string, step: number): string[] {
  const day = spec.monthDay;
  if (day == null || day < 1 || day > 31) return [];
  const limit = limitOf(spec, through);
  const [startYear, startMonth] = spec.startsOn.split('-').map(Number);
  const [endYear, endMonth] = limit.split('-').map(Number);
  const endIndex = monthIndex(endYear, endMonth);
  const out: string[] = [];
  for (let index = monthIndex(startYear, startMonth), guard = 0; index <= endIndex && guard < 4000; index += step, guard += 1) {
    const cursor = fromIndex(index);
    const date = clampMonthDay(cursor.year, cursor.month, day);
    if (date > limit) break;
    if (date >= spec.startsOn) out.push(date);
  }
  return out;
}

/** Mọi ngày sinh từ ngày bắt đầu đến hết `through` (và không quá ngày kết thúc). */
export function occurrenceDates(spec: RecurrenceSpec, through: string, calendar: WorkCalendar): string[] {
  if (through < spec.startsOn) return [];
  const limit = limitOf(spec, through);
  if (limit < spec.startsOn) return [];
  if (spec.rule === 'HANG_NGAY_LAM_VIEC') {
    const out: string[] = [];
    let cursor = spec.startsOn;
    for (let guard = 0; cursor <= limit && guard < 4000; guard += 1) {
      if (isWorkingDay(cursor, calendar)) out.push(cursor);
      cursor = addCalendarDays(cursor, 1);
    }
    return out;
  }
  if (spec.rule === 'HANG_TUAN') {
    const wanted = spec.weekday;
    if (wanted == null || wanted < 1 || wanted > 7) return [];
    const delta = (wanted - weekday(spec.startsOn) + 7) % 7;
    const out: string[] = [];
    let cursor = addCalendarDays(spec.startsOn, delta);
    for (let guard = 0; cursor <= limit && guard < 4000; guard += 1) {
      out.push(cursor);
      cursor = addCalendarDays(cursor, 7);
    }
    return out;
  }
  if (spec.rule === 'HANG_THANG') return monthDates(spec, through, 1);
  if (spec.rule === 'HANG_QUY') return monthDates(spec, through, 3);
  return [];
}

/**
 * Trong các ngày chưa ghi, chỉ sinh kỳ mới nhất. Các kỳ cũ hơn là bỏ qua.
 * Chạy lại khi mọi ngày đã ghi thì không sinh và không bỏ qua thêm.
 */
export function planOccurrences(dates: readonly string[], recorded: ReadonlySet<string>): OccurrencePlan {
  const pending = dates.filter((day) => !recorded.has(day));
  if (pending.length === 0) return { generate: null, skip: [] };
  return { generate: pending[pending.length - 1], skip: pending.slice(0, -1) };
}
