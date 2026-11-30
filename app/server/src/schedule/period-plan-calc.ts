// M12-13 (docs/58 mục A.3, A.4.5; docs/54 mục 4.1): hàm thuần của kế hoạch kỳ (tháng, tuần) và hàm chia khối lượng theo ngày
// làm việc DÙNG CHUNG với M21 (khởi tạo kế hoạch sản lượng từ tiến độ).
// - Khối lượng là số nguyên bigint × 10.000 (4 chữ số lẻ), tiền là số nguyên đồng bigint, tỷ lệ là phần vạn (10.000 = 100%).
//   KHÔNG dùng số thực.
// - Chia theo ngày làm việc: mọi kỳ trước kỳ cuối làm tròn xuống (DOWN, đến 0,0001); toàn bộ phần lẻ dồn vào kỳ CUỐI có ngày
//   làm việc của công việc (dùng cùng hàm allocate() của module tiền), nên tổng các kỳ luôn bằng ĐÚNG khối lượng kế hoạch.
// - % đạt = thực hiện ÷ kế hoạch × 10.000, làm tròn MỘT lần (HALF_UP) bằng roundMoney().
import { can, type UserContext } from '../access/user-context.js';
import { allocate, DEFAULT_ROUNDING, RATE_SCALE, roundMoney } from '../money/money.js';
import { daysBetween } from '../reminders/reminders.js';
import {
  DEFAULT_PERIOD_PLAN_CONFIG, PERIOD_PLAN_ACTUAL_SOURCES, workdaysBetween,
  type PeriodPlanActualSource, type PeriodPlanConfig, type WorkCalendar,
} from './schedule-calc.js';

export { DEFAULT_PERIOD_PLAN_CONFIG, PERIOD_PLAN_ACTUAL_SOURCES };
export type { PeriodPlanActualSource, PeriodPlanConfig };

export const PERIOD_PLAN_KINDS = ['THANG', 'TUAN'] as const;
export type PeriodPlanKind = (typeof PERIOD_PLAN_KINDS)[number];

export const PERIOD_PLAN_STATUSES = ['NHAP', 'DA_GIAO', 'DA_DONG'] as const;
export type PeriodPlanStatus = (typeof PERIOD_PLAN_STATUSES)[number];

export interface DateRange {
  from: Date;
  to: Date;
}

export interface SplittableTask {
  plannedStart: Date;
  plannedEnd: Date;
  /** Khối lượng kế hoạch (× 10.000). */
  plannedQuantity: bigint;
}

const DAY_MS = 86_400_000;

export function utcDay(year: number, monthIndex0: number, dayOfMonth: number): Date {
  return new Date(Date.UTC(year, monthIndex0, dayOfMonth));
}

export function dayBefore(date: Date): Date {
  return new Date(date.getTime() - DAY_MS);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Khoảng ngày của một tháng lịch (từ ngày 1 đến ngày cuối tháng). `month1` = 1..12. */
export function monthRange(year: number, month1: number): DateRange {
  const from = utcDay(year, month1 - 1, 1);
  const to = utcDay(year, month1, 0);
  return { from, to };
}

/** Đọc chuỗi "YYYY-MM" thành khoảng ngày của tháng lịch; sai định dạng hoặc tháng không hợp lệ thì trả null. */
export function parseMonthText(text: string): DateRange | null {
  const match = /^(\d{4})-(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1900 || year > 2200 || month < 1 || month > 12) return null;
  return monthRange(year, month);
}

/** Khoảng [from, to] có phải đúng trọn một tháng lịch (từ ngày 1 đến ngày cuối tháng đó) không. */
export function isExactMonthRange(from: Date, to: Date): boolean {
  if (from.getUTCDate() !== 1) return false;
  const expected = monthRange(from.getUTCFullYear(), from.getUTCMonth() + 1);
  return expected.to.getTime() === to.getTime();
}

/** Khoảng [from, to] có phải đúng trọn một tuần lịch (thứ Hai đến Chủ nhật liền sau) không. */
export function isExactWeekRange(from: Date, to: Date): boolean {
  return from.getUTCDay() === 1 && to.getTime() - from.getTime() === 6 * DAY_MS;
}

/** Tuần lịch (thứ Hai .. Chủ nhật) chứa `date`. */
export function weekRangeContaining(date: Date): DateRange {
  const weekday = date.getUTCDay();
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
  const from = addDays(date, mondayOffset);
  return { from, to: addDays(from, 6) };
}

/** Hai khoảng ngày có giao nhau (tính cả hai đầu) không. */
export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  return a.from.getTime() <= b.to.getTime() && b.from.getTime() <= a.to.getTime();
}

/** Tất cả các tháng lịch giao với [start, end], xếp tăng dần. */
export function monthsCovering(start: Date, end: Date): DateRange[] {
  if (end < start) return [];
  const result: DateRange[] = [];
  let year = start.getUTCFullYear();
  let month = start.getUTCMonth() + 1;
  const endYear = end.getUTCFullYear();
  const endMonth = end.getUTCMonth() + 1;
  while (year < endYear || (year === endYear && month <= endMonth)) {
    result.push(monthRange(year, month));
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return result;
}

/** Tất cả các tuần lịch (thứ Hai .. Chủ nhật) giao với [start, end], xếp tăng dần. */
export function weeksCovering(start: Date, end: Date): DateRange[] {
  if (end < start) return [];
  const result: DateRange[] = [];
  let current = weekRangeContaining(start);
  while (current.from.getTime() <= end.getTime()) {
    result.push(current);
    const nextFrom = addDays(current.from, 7);
    current = { from: nextFrom, to: addDays(nextFrom, 6) };
  }
  return result;
}

export interface PeriodSplitSlice {
  period: DateRange;
  workdays: number;
  /** Khối lượng rơi vào kỳ này (× 10.000). */
  quantity: bigint;
}

/**
 * Chia `task.plannedQuantity` cho danh sách kỳ không chồng lên nhau (đã xếp tăng dần) theo số ngày làm việc của `task`
 * rơi vào từng kỳ (docs/58 mục A.4.5; docs/54 mục 4.1).
 * - Các kỳ trước kỳ cuối có ngày làm việc: làm tròn xuống đến 0,0001;
 * - Kỳ cuối có ngày làm việc nhận toàn bộ phần lẻ → tổng các kỳ luôn bằng đúng `task.plannedQuantity`.
 * - Trường hợp đặc biệt công việc có 0 ngày làm việc (ví dụ 1 ngày rơi vào Chủ nhật/ngày nghỉ): toàn bộ khối lượng vào kỳ
 *   cuối giao với công việc.
 */
export function splitQuantityAcrossPeriods(
  calendar: WorkCalendar,
  task: SplittableTask,
  periods: readonly DateRange[],
): PeriodSplitSlice[] {
  if (!periods.length || task.plannedQuantity <= 0n || task.plannedEnd < task.plannedStart) {
    return periods.map((period) => ({ period, workdays: 0, quantity: 0n }));
  }

  const workdaysList = periods.map((period) => {
    const start = period.from > task.plannedStart ? period.from : task.plannedStart;
    const end = period.to < task.plannedEnd ? period.to : task.plannedEnd;
    return end < start ? 0 : workdaysBetween(calendar, start, end);
  });

  const activeIndices: number[] = [];
  for (let i = 0; i < workdaysList.length; i += 1) {
    if (workdaysList[i] > 0) activeIndices.push(i);
  }

  const quantities = periods.map(() => 0n);
  if (activeIndices.length > 0) {
    const weights = activeIndices.map((idx) => BigInt(workdaysList[idx]));
    const shares = allocate(task.plannedQuantity, weights, weights.length - 1);
    activeIndices.forEach((idx, pos) => {
      quantities[idx] = shares[pos];
    });
  } else {
    // 0 ngày làm việc trên toàn khoảng công việc: dồn vào kỳ cuối giao với [plannedStart, plannedEnd].
    let lastOverlap = -1;
    for (let i = 0; i < periods.length; i += 1) {
      if (rangesOverlap({ from: task.plannedStart, to: task.plannedEnd }, periods[i])) lastOverlap = i;
    }
    if (lastOverlap >= 0) quantities[lastOverlap] = task.plannedQuantity;
  }

  return periods.map((period, i) => ({ period, workdays: workdaysList[i], quantity: quantities[i] }));
}

/** Chia một công việc ra tất cả các tháng lịch phủ khoảng ngày của nó (dùng chung cho M21 mục 4.1). */
export function splitQuantityByMonths(calendar: WorkCalendar, task: SplittableTask): PeriodSplitSlice[] {
  return splitQuantityAcrossPeriods(calendar, task, monthsCovering(task.plannedStart, task.plannedEnd));
}

/** Chia một công việc (hoặc một dòng kế hoạch tháng) ra tất cả các tuần lịch phủ khoảng ngày của nó. */
export function splitQuantityByWeeks(calendar: WorkCalendar, task: SplittableTask): PeriodSplitSlice[] {
  return splitQuantityAcrossPeriods(calendar, task, weeksCovering(task.plannedStart, task.plannedEnd));
}

export interface SplitByWorkdaysResult {
  /** Phần khối lượng của công việc rơi vào kỳ đang xét (× 10.000). */
  quantity: bigint;
  /** Tổng phần khối lượng theo lịch của các kỳ đứng trước kỳ đang xét (× 10.000). */
  scheduledBefore: bigint;
  /** Số ngày làm việc của công việc rơi vào kỳ đang xét. */
  workdaysInPeriod: number;
  /** Tổng số ngày làm việc của toàn công việc. */
  totalWorkdays: number;
  /** Có phải kỳ cuối có khối lượng của công việc (kỳ nhận phần lẻ) không. */
  isLastPeriod: boolean;
}

/**
 * Hàm chia khối lượng theo ngày làm việc DÙNG CHUNG giữa M12-13 (kế hoạch kỳ) và M21 (kế hoạch sản lượng từ tiến độ)
 * (docs/58 mục A.4.5, kiểm thử A.7 số 7; docs/54 mục 4.1).
 * Tính trên đầy đủ phân hoạch các tháng (khi `kind = 'THANG'`) hoặc tuần (khi `kind = 'TUAN'`) phủ công việc,
 * nên gọi lần lượt cho từng kỳ rồi cộng lại luôn bằng ĐÚNG `task.plannedQuantity`.
 */
export function splitQuantityByWorkdays(
  task: SplittableTask,
  period: DateRange & { kind: PeriodPlanKind },
  calendar: WorkCalendar,
): SplitByWorkdaysResult {
  const totalWorkdays = task.plannedEnd < task.plannedStart ? 0 : workdaysBetween(calendar, task.plannedStart, task.plannedEnd);
  if (task.plannedQuantity <= 0n || task.plannedEnd < task.plannedStart) {
    return { quantity: 0n, scheduledBefore: 0n, workdaysInPeriod: 0, totalWorkdays, isLastPeriod: false };
  }
  const partition = period.kind === 'THANG'
    ? monthsCovering(task.plannedStart, task.plannedEnd)
    : weeksCovering(task.plannedStart, task.plannedEnd);
  const slices = splitQuantityAcrossPeriods(calendar, task, partition);
  let lastNonZeroIndex = -1;
  for (let i = 0; i < slices.length; i += 1) {
    if (slices[i].quantity > 0n) lastNonZeroIndex = i;
  }

  let quantity = 0n;
  let scheduledBefore = 0n;
  let workdaysInPeriod = 0;
  let isLastPeriod = false;
  for (let i = 0; i < slices.length; i += 1) {
    const s = slices[i];
    if (s.period.from.getTime() === period.from.getTime() && s.period.to.getTime() === period.to.getTime()) {
      quantity = s.quantity;
      workdaysInPeriod = s.workdays;
      isLastPeriod = i === lastNonZeroIndex;
    } else if (s.period.to.getTime() < period.from.getTime()) {
      scheduledBefore += s.quantity;
    }
  }
  return { quantity, scheduledBefore, workdaysInPeriod, totalWorkdays, isLastPeriod };
}

/**
 * Điều chỉnh khối lượng kỳ khi bật tùy chọn "trừ khối lượng đã thực hiện trước kỳ" (docs/58 mục A.4.5):
 * kế hoạch kỳ = min(phần theo lịch + phần chậm trước đó, khối lượng còn lại).
 * - phần chậm trước đó = max(0, theo lịch trước kỳ − đã thực hiện trước kỳ)
 * - khối lượng còn lại = max(0, tổng kế hoạch công việc − đã thực hiện trước kỳ)
 */
export function adjustForPriorActual(
  scheduledInPeriod: bigint,
  scheduledBefore: bigint,
  totalPlanned: bigint,
  actualBefore: bigint,
): { planned: bigint; backlogBefore: bigint; remaining: bigint } {
  const remaining = totalPlanned > actualBefore ? totalPlanned - actualBefore : 0n;
  const backlogBefore = scheduledBefore > actualBefore ? scheduledBefore - actualBefore : 0n;
  const desired = scheduledInPeriod + backlogBefore;
  const planned = desired < remaining ? desired : remaining;
  return { planned, backlogBefore, remaining };
}

/**
 * % đạt (phần vạn, 10.000 = 100%): làm tròn MỘT lần (HALF_UP) qua roundMoney() — không qua số thực.
 * Khối lượng kế hoạch ≤ 0 thì trả null; thực hiện có thể vượt 100% (không cắt ở 10.000).
 */
export function achievementPercentBp(actual: bigint, planned: bigint): number | null {
  if (planned <= 0n) return null;
  if (actual <= 0n) return 0;
  return Number(roundMoney(actual * RATE_SCALE, planned, DEFAULT_ROUNDING));
}

/** Thước đo thực hiện áp cho hợp đồng theo cấu hình `tienDo.keHoachKy`. */
export function actualMeasureFor(contractDirection: 'NHAN_THAU' | 'GIAO_THAU', config: PeriodPlanConfig): PeriodPlanActualSource {
  return contractDirection === 'GIAO_THAU' ? config.thuocDoGiaoThau : config.thuocDoNhanThau;
}

/** Kỳ đã giao có đến hạn tự đóng tại ngày `asOf` không (sau `afterDays` ngày kể từ ngày kết thúc kỳ). */
export function shouldAutoClose(toDate: Date, asOf: Date, afterDays: number): boolean {
  if (afterDays <= 0) return false;
  return daysBetween(toDate, asOf) >= afterDays;
}

/**
 * Quyền bấm "Giao" (và đóng thủ công) kế hoạch kỳ (docs/58 mục A.4.5, A.5):
 * người có `TIEN_DO_DUYET` hoặc có vai trò `CHI_HUY_TRUONG` của dự án (hoặc toàn công ty).
 */
export function canIssuePeriodPlan(me: UserContext, projectId: string): boolean {
  if (can(me, 'TIEN_DO_DUYET', projectId)) return true;
  return me.roles.some((r) => r.role === 'CHI_HUY_TRUONG' && (r.projectId === null || r.projectId === projectId));
}
