// M33-1 (docs/68 mục 4): hạn trả lời và hạn sửa của phiếu góp ý theo giờ làm việc (8:00–17:30, thứ Hai–thứ Bảy, giờ Việt Nam).
// Lấy nguyên từ phần mềm MIG (src/support/sla.ts, cùng chủ dự án); chỉ đổi chỗ nhập kiểu mức ưu tiên.
import type { Priority } from './feedback-rules.js';

const TZ = 'Asia/Ho_Chi_Minh';
const OPEN_MIN = 8 * 60;
const CLOSE_MIN = 17 * 60 + 30;

interface Zoned {
  weekday: string;
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
}

function zonedParts(date: Date): Zoned {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const bag: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== 'literal') bag[part.type] = part.value;
  }
  let hh = Number(bag.hour);
  if (hh === 24) hh = 0;
  return {
    weekday: bag.weekday,
    y: Number(bag.year),
    m: Number(bag.month),
    d: Number(bag.day),
    hh,
    mm: Number(bag.minute),
  };
}

function ictToUtc(y: number, m: number, d: number, hh: number, mm: number): Date {
  return new Date(Date.UTC(y, m - 1, d, hh - 7, mm, 0, 0));
}

function isWorkingDay(weekday: string): boolean {
  return weekday !== 'Sun';
}

/** Snap to the next open minute. Times already inside Mon–Sat 08:00–17:30 stay put. */
export function nextWorkingInstant(start: Date): Date {
  let cursor = new Date(start.getTime());
  for (let guard = 0; guard < 14; guard += 1) {
    const parts = zonedParts(cursor);
    const minutes = parts.hh * 60 + parts.mm;
    if (isWorkingDay(parts.weekday) && minutes >= OPEN_MIN && minutes < CLOSE_MIN) {
      return cursor;
    }
    if (isWorkingDay(parts.weekday) && minutes < OPEN_MIN) {
      return ictToUtc(parts.y, parts.m, parts.d, 8, 0);
    }
    const nextDay = new Date(ictToUtc(parts.y, parts.m, parts.d, 8, 0).getTime() + 24 * 60 * 60 * 1000);
    cursor = nextDay;
  }
  return cursor;
}

export function addWorkingMinutes(start: Date, minutes: number): Date {
  if (minutes <= 0) return nextWorkingInstant(start);
  let cursor = nextWorkingInstant(start);
  let left = minutes;
  for (let guard = 0; guard < 400 && left > 0; guard += 1) {
    const parts = zonedParts(cursor);
    const available = CLOSE_MIN - (parts.hh * 60 + parts.mm);
    if (left <= available) {
      return new Date(cursor.getTime() + left * 60 * 1000);
    }
    left -= Math.max(0, available);
    cursor = nextWorkingInstant(
      new Date(ictToUtc(parts.y, parts.m, parts.d, 8, 0).getTime() + 24 * 60 * 60 * 1000)
    );
  }
  return cursor;
}

export function addWorkingDays(start: Date, days: number): Date {
  let cursor = nextWorkingInstant(start);
  const clock = zonedParts(cursor);
  let left = days;
  for (let guard = 0; guard < 400 && left > 0; guard += 1) {
    const parts = zonedParts(cursor);
    const next = new Date(ictToUtc(parts.y, parts.m, parts.d, clock.hh, clock.mm).getTime() + 24 * 60 * 60 * 1000);
    const nextParts = zonedParts(next);
    cursor = ictToUtc(nextParts.y, nextParts.m, nextParts.d, clock.hh, clock.mm);
    if (isWorkingDay(zonedParts(cursor).weekday)) left -= 1;
  }
  return cursor;
}

export interface SlaDue {
  responseDueAt: string;
  fixDueAt: string;
}

export function computeSla(priority: Priority, createdAt: Date): SlaDue {
  const responseMinutes: Record<Priority, number | null> = {
    P1: 60,
    P2: 4 * 60,
    P3: null,
    P4: null,
  };
  const responseDays: Record<Priority, number> = { P1: 0, P2: 0, P3: 1, P4: 2 };
  const fixDays: Record<Priority, number | null> = { P1: 1, P2: 3, P3: 10, P4: null };

  const responseDue =
    responseMinutes[priority] != null
      ? addWorkingMinutes(createdAt, responseMinutes[priority] as number)
      : addWorkingDays(createdAt, responseDays[priority]);
  const fix = fixDays[priority];
  return {
    responseDueAt: responseDue.toISOString(),
    fixDueAt: fix == null ? '' : addWorkingDays(createdAt, fix).toISOString(),
  };
}

export function isPastDue(iso: string, now = new Date()): boolean {
  if (!iso) return false;
  const due = new Date(iso);
  return !Number.isNaN(due.getTime()) && due.getTime() < now.getTime();
}
