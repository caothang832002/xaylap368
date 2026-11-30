// M20-1 (docs/53 mục 4.3): lịch làm việc của việc khi chưa có lịch M19/M12.
// Thứ hai–thứ sáu và ngày nghỉ trong cấu hình `giaoViec`. Giờ Việt Nam UTC+7.
// Hạn chỉ có ngày = hết ngày đó (23:59:59.999 +07). Số ngày trễ là số nguyên ngày làm việc, không tính theo giờ trong cùng một ngày.

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

export interface WorkCalendar {
  /** 1 = thứ hai … 7 = chủ nhật. */
  ngayLamViec: readonly number[];
  /** YYYY-MM-DD, ngày nghỉ thêm (lễ). */
  ngayNghi: readonly string[];
}

/** Ngày lịch Việt Nam của một thời điểm. */
export function vnDate(instant: Date): string {
  return new Date(instant.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** 23:59:59.999 giờ Việt Nam của ngày `iso` (YYYY-MM-DD). */
export function endOfVnDay(iso: string): Date {
  return new Date(`${iso}T16:59:59.999Z`);
}

function utcDay(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

export function addCalendarDays(iso: string, days: number): string {
  return new Date(utcDay(iso).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** 1 = thứ hai … 7 = chủ nhật, theo ngày lịch (không phụ thuộc múi giờ máy). */
export function weekday(iso: string): number {
  const js = utcDay(iso).getUTCDay();
  return js === 0 ? 7 : js;
}

export function isWorkingDay(iso: string, calendar: WorkCalendar): boolean {
  if (calendar.ngayNghi.includes(iso)) return false;
  return calendar.ngayLamViec.includes(weekday(iso));
}

/** 00:00 giờ Việt Nam của ngày `iso`. */
export function startOfVnDay(iso: string): Date {
  return new Date(`${iso}T00:00:00+07:00`);
}

/**
 * Số giờ nằm trên ngày làm việc từ `from` đến `to` (M20-2, chờ nhận).
 * Ngày nghỉ không tính. Cùng một ngày làm việc thì lấy đúng số giờ trôi qua.
 * Thứ sáu 10:00 đến thứ hai 10:00 = 24 (14 giờ thứ sáu + 10 giờ thứ hai).
 */
export function workingHoursElapsed(from: Date, to: Date, calendar: WorkCalendar): number {
  if (to.getTime() <= from.getTime()) return 0;
  const startDay = vnDate(from);
  const endDay = vnDate(to);
  if (startDay === endDay) {
    if (!isWorkingDay(startDay, calendar)) return 0;
    return (to.getTime() - from.getTime()) / 3_600_000;
  }
  let hours = 0;
  if (isWorkingDay(startDay, calendar)) {
    const next = startOfVnDay(addCalendarDays(startDay, 1));
    hours += (next.getTime() - from.getTime()) / 3_600_000;
  }
  let cursor = addCalendarDays(startDay, 1);
  for (let guard = 0; cursor < endDay && guard < 4000; guard += 1) {
    if (isWorkingDay(cursor, calendar)) hours += 24;
    cursor = addCalendarDays(cursor, 1);
  }
  if (isWorkingDay(endDay, calendar)) {
    hours += (to.getTime() - startOfVnDay(endDay).getTime()) / 3_600_000;
  }
  return hours;
}

/**
 * Số ngày làm việc nằm chặt sau `fromDay` và tới hết `toDay`.
 * Cùng ngày hoặc `toDay` trước `fromDay` thì bằng 0.
 */
export function workingDaysAfter(fromDay: string, toDay: string, calendar: WorkCalendar): number {
  if (toDay <= fromDay) return 0;
  let count = 0;
  let cursor = addCalendarDays(fromDay, 1);
  for (let guard = 0; cursor <= toDay && guard < 4000; guard += 1) {
    if (isWorkingDay(cursor, calendar)) count += 1;
    cursor = addCalendarDays(cursor, 1);
  }
  return count;
}

/**
 * Số ngày trễ: ngày báo xong trừ hạn hiệu lực, theo ngày lịch Việt Nam.
 * Cùng ngày = 0 dù khác giờ. Âm = sớm. Không phải thời điểm người giao bấm duyệt.
 */
export function lateWorkingDays(reportedAt: Date, dueAt: Date, calendar: WorkCalendar): number {
  const reportDay = vnDate(reportedAt);
  const dueDay = vnDate(dueAt);
  if (reportDay === dueDay) return 0;
  if (reportDay > dueDay) return workingDaysAfter(dueDay, reportDay, calendar);
  return -workingDaysAfter(reportDay, dueDay, calendar);
}

/** Ngày làm việc có ngày lịch ≥ ngày tạm dừng và < ngày tiếp tục. */
export function pausedWorkingDays(pausedAt: Date, resumedAt: Date, calendar: WorkCalendar): number {
  const fromDay = vnDate(pausedAt);
  const toDay = vnDate(resumedAt);
  if (toDay <= fromDay) return 0;
  let count = 0;
  let cursor = fromDay;
  for (let guard = 0; cursor < toDay && guard < 4000; guard += 1) {
    if (isWorkingDay(cursor, calendar)) count += 1;
    cursor = addCalendarDays(cursor, 1);
  }
  return count;
}

/** Dời một ngày lịch thêm `delta` ngày làm việc (âm = lùi). Ngày xuất phát không tính. */
export function addCalendarWorkingDays(iso: string, delta: number, calendar: WorkCalendar): string {
  if (delta === 0) return iso;
  const step = delta > 0 ? 1 : -1;
  let left = Math.abs(delta);
  let cursor = iso;
  for (let guard = 0; left > 0 && guard < 4000; guard += 1) {
    cursor = addCalendarDays(cursor, step);
    if (isWorkingDay(cursor, calendar)) left -= 1;
  }
  return cursor;
}

/**
 * Cộng số ngày làm việc vào hạn. Hạn chỉ ngày vẫn hết ngày Việt Nam.
 * Hạn có giờ giữ nguyên giờ Việt Nam, chỉ đổi ngày.
 */
export function shiftDue(dueAt: Date, dueDateOnly: boolean, workingDays: number, calendar: WorkCalendar): Date {
  if (workingDays === 0) return dueAt;
  const shifted = addCalendarWorkingDays(vnDate(dueAt), workingDays, calendar);
  if (dueDateOnly) return endOfVnDay(shifted);
  const clock = new Date(dueAt.getTime() + VN_OFFSET_MS);
  const hh = String(clock.getUTCHours()).padStart(2, '0');
  const mm = String(clock.getUTCMinutes()).padStart(2, '0');
  const ss = String(clock.getUTCSeconds()).padStart(2, '0');
  const ms = String(clock.getUTCMilliseconds()).padStart(3, '0');
  return new Date(new Date(`${shifted}T${hh}:${mm}:${ss}.${ms}Z`).getTime() - VN_OFFSET_MS);
}

/**
 * Quá 2N ngày làm việc kể từ ngày báo xong (không tính ngày báo) thì tự hoàn thành.
 * N = 1: báo thứ hai, thứ tư mới 2 ngày (chưa), thứ năm là 3 ngày (bật).
 */
export function approvalWaitExceeded(reportedAt: Date, now: Date, waitWorkingDays: number, calendar: WorkCalendar): boolean {
  return workingDaysAfter(vnDate(reportedAt), vnDate(now), calendar) > 2 * waitWorkingDays;
}

export function parseDue(value: string): { at: Date; dateOnly: boolean } | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = utcDay(value);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
    return { at: endOfVnDay(value), dateOnly: true };
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return null;
  return { at, dateOnly: false };
}

/**
 * Điểm đưa vào chỉ tiêu DIEM_CHAT_LUONG_VIEC (việc M20-6 sẽ dùng).
 * Việc tự hoàn thành, hoặc không có điểm nguyên 1–5, thì bỏ qua (null) — không tính vào trung bình.
 */
export function qualityPointForKpi(task: { autoCompleted: boolean; quality: number | null | undefined }): number | null {
  if (task.autoCompleted) return null;
  const quality = task.quality;
  if (typeof quality !== 'number' || !Number.isInteger(quality) || quality < 1 || quality > 5) return null;
  return quality;
}

/** Trung bình các điểm không null. Rỗng thì null. */
export function averageQuality(points: readonly (number | null)[]): number | null {
  const values = points.filter((point): point is number => point != null);
  if (values.length === 0) return null;
  return values.reduce((sum, point) => sum + point, 0) / values.length;
}
