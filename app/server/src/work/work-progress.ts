// M30-3 (docs/63 mục 4.2–4.3): số máy tính và % hiệu lực của việc.
// Mọi tỷ lệ là số nguyên phần vạn (0..10.000). Làm tròn nửa lên chỉ ở bước cuối,
// bằng phép chia nguyên (tử * 10.000 + mẫu / 2) / mẫu — không dùng số thực.
// % hiệu lực không lưu: chấm sau báo thì lấy chấm, không thì lấy báo, chưa báo thì lấy số máy tính.

import { addCalendarDays, isWorkingDay, vnDate, type WorkCalendar } from './work-calendar.js';

export const NEW_PROGRESS_MODES = ['TU_NHAP', 'KHOI_LUONG', 'DANH_MUC_KIEM', 'VIEC_CON_TY_TRONG', 'THOI_GIAN'] as const;

/** Cách mới trước, cách cũ của M20 vẫn chọn được. */
export const PROGRESS_MODE_ORDER = [...NEW_PROGRESS_MODES, 'NHAP_TAY', 'THEO_VIEC_CON', 'THEO_DANH_MUC'] as const;

export type ProgressSource = 'BAO' | 'CHAM' | 'MAY_TINH';

const APPEND_MESSAGE = 'Báo cáo tiến độ và lần chấm lại chỉ được thêm, không sửa, không xóa.';

export function progressAppendOnlyMessage(): string {
  return APPEND_MESSAGE;
}

export function isNewProgressMode(mode: string): boolean {
  return (NEW_PROGRESS_MODES as readonly string[]).includes(mode);
}

export interface ProgressCheck {
  weight: number;
  done: boolean;
  skipped: boolean;
  /** M20: có lý do bỏ qua khi báo xong. Cách THEO_DANH_MUC vẫn đếm cờ này; DANH_MUC_KIEM chỉ nhìn `skipped`. */
  hasSkipReason: boolean;
}

/** Một việc và cây con đã tải (tối đa 3 tầng). Thời điểm là giờ máy, ngày là YYYY-MM-DD. */
export interface ProgressNode {
  mode: string;
  status: string;
  /** Cột cũ, số nguyên 0–100. */
  progressPercent: number;
  /** Khối lượng đã nhân 10.000 (4 chữ số lẻ). */
  plannedQtyScaled: bigint | null;
  doneQtyScaled: bigint | null;
  weight: number;
  startDate: string | null;
  dueDate: string | null;
  /** Đã báo xong (kể cả chờ duyệt) — gỡ chặn 9.900 của cách thời gian. */
  reportedDone: boolean;
  reportedPercentBp: number | null;
  reportedAt: Date | null;
  assessedPercentBp: number | null;
  assessedAt: Date | null;
  reportedExpectedOn: string | null;
  assessedExpectedOn: string | null;
  checks: ProgressCheck[];
  children: ProgressNode[];
}

export interface ModeFacts {
  plannedScaled: bigint | null;
  countableChecks: number;
  validChildren: number;
  startDate: string | null;
  workingSpan: number;
}

const QTY_TEXT = /^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/;

/** Chuỗi khối lượng → số nguyên đã nhân 10.000. Sai định dạng thì null. */
export function decimalToScaled(text: string): bigint | null {
  const trimmed = text.trim();
  if (!QTY_TEXT.test(trimmed)) return null;
  const [whole, frac = ''] = trimmed.split('.');
  const digits = (frac + '0000').slice(0, 4);
  return BigInt(whole) * 10000n + BigInt(digits);
}

/** Số đã nhân 10.000 → chữ không phần thập phân thừa. */
export function scaledToText(scaled: bigint): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const whole = abs / 10000n;
  const frac = (abs % 10000n).toString().padStart(4, '0').replace(/0+$/, '');
  const body = frac.length > 0 ? `${whole.toString()}.${frac}` : whole.toString();
  return negative ? `-${body}` : body;
}

/** (tử * 10.000 + mẫu / 2) / mẫu, chia nguyên. Mẫu phải dương. */
export function roundRatioBp(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) return 0;
  return Number((numerator * 10000n + denominator / 2n) / denominator);
}

/** Phần vạn → phần trăm 0–100, làm tròn nửa lên. */
export function percentFromBp(bp: number): number {
  const clamped = Math.min(10000, Math.max(0, Math.trunc(bp)));
  return Math.floor((clamped + 50) / 100);
}

export function quantityPercentBp(doneScaled: bigint, plannedScaled: bigint): number | null {
  if (plannedScaled <= 0n) return null;
  if (doneScaled <= 0n) return 0;
  if (doneScaled >= plannedScaled) return 10000;
  return roundRatioBp(doneScaled, plannedScaled);
}

/** Σ tỷ trọng mục đã xong ÷ Σ tỷ trọng mục không bỏ qua. Không còn mục thì null. */
export function checklistPercentBp(items: readonly ProgressCheck[]): number | null {
  let done = 0n;
  let total = 0n;
  for (const item of items) {
    if (item.skipped) continue;
    const weight = BigInt(item.weight > 0 ? item.weight : 1);
    total += weight;
    if (item.done) done += weight;
  }
  if (total <= 0n) return null;
  return roundRatioBp(done, total);
}

/** Số ngày làm việc từ `fromIso` đến `toIso`, tính cả hai đầu. */
export function inclusiveWorkingDays(fromIso: string, toIso: string, calendar: WorkCalendar): number {
  if (toIso < fromIso) return 0;
  let count = 0;
  let cursor = fromIso;
  for (let guard = 0; cursor <= toIso && guard < 4000; guard += 1) {
    if (isWorkingDay(cursor, calendar)) count += 1;
    cursor = addCalendarDays(cursor, 1);
  }
  return count;
}

/**
 * Cách thời gian. `reportedDone` gỡ trần 9.900 (việc đã báo xong).
 * Thiếu ngày bắt đầu hoặc khoảng hạn không có ngày làm việc thì null.
 */
export function timePercentBp(calendar: WorkCalendar, startIso: string | null, dueIso: string | null, todayIso: string, reportedDone: boolean): number | null {
  if (!startIso || !dueIso) return null;
  const total = inclusiveWorkingDays(startIso, dueIso, calendar);
  if (total <= 0) return null;
  const elapsed = todayIso < startIso ? 0 : inclusiveWorkingDays(startIso, todayIso, calendar);
  let bp = roundRatioBp(BigInt(elapsed), BigInt(total));
  if (bp > 10000) bp = 10000;
  if (!reportedDone && bp > 9900) return 9900;
  return bp;
}

function legacyChildPercent(children: readonly { status: string }[]): number {
  const counted = children.filter((child) => child.status !== 'HUY');
  if (counted.length === 0) return 0;
  return Math.round((counted.filter((child) => child.status === 'HOAN_THANH').length * 100) / counted.length);
}

function legacyChecklistPercent(items: readonly ProgressCheck[]): number {
  if (items.length === 0) return 0;
  const finished = items.filter((item) => item.done || item.hasSkipReason).length;
  return Math.round((finished * 100) / items.length);
}

function clampBp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(10000, Math.max(0, Math.round(value)));
}

/** Số máy tính hiện tại. `depth` đếm tầng đã đi; quá 3 tầng thì cách tỷ trọng việc con trả 0. */
export function computerPercentBp(node: ProgressNode, calendar: WorkCalendar, today: string, depth = 0): number | null {
  const keepEntered = node.mode === 'TU_NHAP' || node.mode === 'NHAP_TAY';
  if (!keepEntered && (node.status === 'CHO_DUYET_KET_QUA' || node.status === 'HOAN_THANH')) return 10000;
  switch (node.mode) {
    case 'TU_NHAP':
      return node.reportedPercentBp;
    case 'NHAP_TAY':
      return clampBp(node.progressPercent * 100);
    case 'THEO_VIEC_CON':
      return legacyChildPercent(node.children) * 100;
    case 'THEO_DANH_MUC':
      return legacyChecklistPercent(node.checks) * 100;
    case 'KHOI_LUONG':
      return quantityPercentBp(node.doneQtyScaled ?? 0n, node.plannedQtyScaled ?? 0n);
    case 'DANH_MUC_KIEM':
      return checklistPercentBp(node.checks);
    case 'VIEC_CON_TY_TRONG': {
      if (depth >= 3) return 0;
      let numerator = 0n;
      let denominator = 0n;
      for (const child of node.children) {
        if (child.status === 'HUY' || child.status === 'TU_CHOI_NHAN') continue;
        const bp = child.status === 'HOAN_THANH' ? 10000 : effectiveOf(child, calendar, today, depth + 1).bp;
        const weight = BigInt(child.weight > 0 ? child.weight : 1);
        numerator += weight * BigInt(bp);
        denominator += weight;
      }
      if (denominator <= 0n) return null;
      return Number((numerator + denominator / 2n) / denominator);
    }
    case 'THOI_GIAN':
      return timePercentBp(calendar, node.startDate, node.dueDate, today, node.reportedDone);
    default:
      return null;
  }
}

/** % hiệu lực và nguồn. Lần chấm chỉ thắng khi thời điểm chấm đứng sau thời điểm báo. */
export function effectiveOf(node: ProgressNode, calendar: WorkCalendar, today: string, depth = 0): { bp: number; source: ProgressSource } {
  const assessWins = node.assessedAt != null && node.assessedPercentBp != null && (node.reportedAt == null || node.assessedAt.getTime() > node.reportedAt.getTime());
  if (assessWins) return { bp: node.assessedPercentBp ?? 0, source: 'CHAM' };
  if (node.reportedAt != null && node.reportedPercentBp != null) return { bp: node.reportedPercentBp, source: 'BAO' };
  if (node.mode === 'TU_NHAP' || node.mode === 'NHAP_TAY') return { bp: clampBp(node.progressPercent * 100), source: 'MAY_TINH' };
  return { bp: computerPercentBp(node, calendar, today, depth) ?? 0, source: 'MAY_TINH' };
}

export interface ExpectedSnapshot {
  reportedAt: Date | null;
  assessedAt: Date | null;
  reportedPercentBp: number | null;
  assessedPercentBp: number | null;
  reportedExpectedOn: string | null;
  assessedExpectedOn: string | null;
}

/** Ngày dự kiến đang hiệu lực: dòng muộn hơn; dòng đó không ghi ngày thì lấy ngày của dòng kia. */
export function inForceExpectedOn(row: ExpectedSnapshot): string | null {
  const assessWins = row.assessedAt != null && row.assessedPercentBp != null && (row.reportedAt == null || row.assessedAt.getTime() > row.reportedAt.getTime());
  if (assessWins) return row.assessedExpectedOn ?? row.reportedExpectedOn;
  if (row.reportedAt != null && row.reportedPercentBp != null) return row.reportedExpectedOn ?? row.assessedExpectedOn;
  if (row.assessedAt != null && row.assessedPercentBp != null) return row.assessedExpectedOn;
  return null;
}

/** Muộn hơn hạn hiệu lực theo ngày lịch Việt Nam. Cùng ngày không phải trễ. */
export function isForecastLate(expectedOn: string | null, dueAt: Date): boolean {
  if (!expectedOn) return false;
  return expectedOn > vnDate(dueAt);
}

/** Lý do từng cách, để màn hình hiện cách dùng được và lý do cách còn lại. */
export function modeChoiceList(facts: ModeFacts): { ma: string; lyDo: string | null }[] {
  return PROGRESS_MODE_ORDER.map((ma) => ({ ma, lyDo: rejectProgressMode(ma, facts) }));
}

/** Lý do không chọn được cách tính. Cách cũ của M20 luôn chọn được. */
export function rejectProgressMode(mode: string, facts: ModeFacts): string | null {
  if (mode === 'KHOI_LUONG' && (facts.plannedScaled == null || facts.plannedScaled <= 0n)) {
    return 'Cách tính theo khối lượng cần khối lượng phải làm lớn hơn 0.';
  }
  if (mode === 'DANH_MUC_KIEM' && facts.countableChecks < 1) return 'Chưa có danh mục kiểm.';
  if (mode === 'VIEC_CON_TY_TRONG' && facts.validChildren < 1) return 'Chưa có việc con.';
  if (mode === 'THOI_GIAN') {
    if (!facts.startDate) return 'Cách tính theo thời gian cần ngày bắt đầu.';
    if (facts.workingSpan <= 0) return 'Khoảng từ ngày bắt đầu đến hạn không có ngày làm việc.';
  }
  return null;
}

/** Số trên thẻ Kanban: chấm sau báo thì lấy chấm, không thì lấy báo, chưa báo thì số máy tính của chính việc (không tải cây con). */
export interface BoardProgressInput {
  mode: string;
  status: string;
  progressPercent: number;
  plannedQtyScaled: bigint | null;
  doneQtyScaled: bigint | null;
  startDate: string | null;
  dueAt: Date;
  reportedDoneAt: Date | null;
  reportedPercentBp: number | null;
  reportedAt: Date | null;
  assessedPercentBp: number | null;
  assessedAt: Date | null;
  reportedExpectedOn: string | null;
  assessedExpectedOn: string | null;
  checks: readonly ProgressCheck[];
}

export function boardCardProgress(row: BoardProgressInput, calendar: WorkCalendar, today: string): { bp: number; source: ProgressSource; late: boolean } {
  const assessWins = row.assessedAt != null && row.assessedPercentBp != null && (row.reportedAt == null || row.assessedAt.getTime() > row.reportedAt.getTime());
  let bp: number;
  let source: ProgressSource;
  if (assessWins) {
    bp = row.assessedPercentBp ?? 0;
    source = 'CHAM';
  } else if (row.reportedAt != null && row.reportedPercentBp != null) {
    bp = row.reportedPercentBp;
    source = 'BAO';
  } else {
    bp = boardMachineBp(row, calendar, today);
    source = 'MAY_TINH';
  }
  const expected = inForceExpectedOn({
    reportedAt: row.reportedAt,
    assessedAt: row.assessedAt,
    reportedPercentBp: row.reportedPercentBp,
    assessedPercentBp: row.assessedPercentBp,
    reportedExpectedOn: row.reportedExpectedOn,
    assessedExpectedOn: row.assessedExpectedOn,
  });
  return { bp, source, late: isForecastLate(expected, row.dueAt) };
}

function boardMachineBp(row: BoardProgressInput, calendar: WorkCalendar, today: string): number {
  const dueDate = vnDate(row.dueAt);
  const reportedDone = row.reportedDoneAt != null || row.status === 'CHO_DUYET_KET_QUA' || row.status === 'HOAN_THANH';
  const keepEntered = row.mode === 'TU_NHAP' || row.mode === 'NHAP_TAY';
  if (!keepEntered && (row.status === 'CHO_DUYET_KET_QUA' || row.status === 'HOAN_THANH')) return 10000;
  if (row.mode === 'THOI_GIAN') {
    const live = timePercentBp(calendar, row.startDate, dueDate, today, reportedDone);
    if (live != null) return live;
  }
  if (row.mode === 'KHOI_LUONG') {
    const live = quantityPercentBp(row.doneQtyScaled ?? 0n, row.plannedQtyScaled ?? 0n);
    if (live != null) return live;
  }
  if (row.mode === 'DANH_MUC_KIEM') {
    const live = checklistPercentBp(row.checks);
    if (live != null) return live;
  }
  return clampBp(row.progressPercent * 100);
}
