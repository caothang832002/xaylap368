// M12-3 (docs/48 mục 4.2, 4.3): phần tính % thực tế, % kế hoạch, chênh lệch và cảnh báo chậm của tiến độ (hàm thuần).
// - Tỷ lệ là số nguyên phần vạn (10.000 = 100%), chia nguyên làm tròn xuống MỘT lần — như diary-progress.ts, không qua số thực.
// - % kế hoạch TUYẾN TÍNH theo ngày làm việc: số ngày làm việc đã qua (tính cả ngày xem) ÷ thời lượng. Đây là cách tính do
//   phần mềm chọn (docs/48 mục 4.2, mục 9 điểm 3 chờ 368 xác nhận); màn hình phải ghi rõ.
// - % thực tế: theo khối lượng nhật ký ĐÃ XÁC NHẬN (tối đa 100%), nhập tay, hoặc bình quân việc con theo thời lượng kế hoạch.
// - Cảnh báo chậm theo ngưỡng cấu hình (mặc định −10 điểm %: vàng, −20: đỏ); quá ngày kết thúc kế hoạch chưa xong: đỏ.
//   Chỉ cảnh báo — không chặn nhật ký, không tự dời lịch.
import { shiftWorkdays, workdaysBetween, type DependencyKind, type ProgressMode, type TaskKind, type WorkCalendar } from './schedule-calc.js';

export const FULL_BP = 10_000;

/** % kế hoạch tại ngày `at` của một việc có ngày `start`–`end` (phần vạn, 0..10.000). Mốc: đến ngày mốc là 100%. */
export function plannedPercentBp(calendar: WorkCalendar, kind: TaskKind, start: Date, end: Date, at: Date): number {
  if (at < start) return 0;
  if (kind === 'MOC' || at >= end) return FULL_BP;
  const duration = workdaysBetween(calendar, start, end);
  if (duration <= 0) return FULL_BP;
  return Math.min(FULL_BP, Math.floor((workdaysBetween(calendar, start, at) * FULL_BP) / duration));
}

/** % thực tế theo khối lượng: Σ khối lượng đã xác nhận ÷ Σ khối lượng kế hoạch của công việc, tối đa 100%. Chưa có kế hoạch: null. */
export function quantityPercentBp(done: bigint, planned: bigint): number | null {
  if (planned <= 0n) return null;
  if (done <= 0n) return 0;
  const bp = (done * BigInt(FULL_BP)) / planned;
  return bp >= BigInt(FULL_BP) ? FULL_BP : Number(bp);
}

/** Bình quân gia quyền theo trọng số (thời lượng kế hoạch); mọi trọng số bằng 0 (toàn mốc) thì bình quân đều. Không có phần tử: null. */
export function weightedPercentBp(items: readonly { percentBp: number; weight: number }[]): number | null {
  if (!items.length) return null;
  const total = items.reduce((sum, i) => sum + i.weight, 0);
  if (total <= 0) return Math.floor(items.reduce((sum, i) => sum + i.percentBp, 0) / items.length);
  return Math.floor(items.reduce((sum, i) => sum + i.percentBp * i.weight, 0) / total);
}

/** % nhập tay có hiệu lực tại ngày `at`: lần ghi có ngày ghi muộn nhất không sau `at` (cùng ngày thì lần ghi sau cùng). */
export function manualPercentAt(logs: readonly { percentBp: number; recordedDate: Date; createdAt: Date }[], at: Date): number | null {
  let best: { percentBp: number; recordedDate: Date; createdAt: Date } | null = null;
  for (const log of logs) {
    if (log.recordedDate > at) continue;
    if (!best || log.recordedDate > best.recordedDate || (log.recordedDate.getTime() === best.recordedDate.getTime() && log.createdAt > best.createdAt)) best = log;
  }
  return best ? best.percentBp : null;
}

export type DelayLevel = 'VANG' | 'DO' | null;

/**
 * Mức cảnh báo chậm (docs/48 mục 4.3). `varianceBp` = % thực tế − % kế hoạch. Ngưỡng tính bằng điểm % (10 = 10 điểm %).
 * Quá ngày kết thúc kế hoạch mà chưa 100% → đỏ.
 */
export function delayLevel(varianceBp: number, thresholds: { vangDiem: number; doDiem: number }, overdue: boolean): DelayLevel {
  if (overdue || varianceBp <= -thresholds.doDiem * 100) return 'DO';
  return varianceBp <= -thresholds.vangDiem * 100 ? 'VANG' : null;
}

/**
 * Dự kiến kết thúc (chỉ để tham khảo, docs/48 mục 4.2): hôm nay + phần thời lượng còn lại theo % thực tế, tính theo ngày làm
 * việc. Chỉ có khi 0% < % thực tế < 100%.
 */
export function forecastEnd(calendar: WorkCalendar, durationDays: number, actualBp: number, at: Date): Date | null {
  if (actualBp <= 0 || actualBp >= FULL_BP || durationDays <= 0) return null;
  const remaining = Math.ceil((durationDays * (FULL_BP - actualBp)) / FULL_BP);
  return shiftWorkdays(calendar, at, remaining);
}

// ---------------------------------------------------------------- Chia khối lượng nhật ký về công việc

export interface DiaryLine {
  lineKey: string;
  quantity: bigint;
  wbsNodeId: string | null;
  date: Date;
}

export interface TaskQuantityLink {
  taskId: string;
  lineKey: string;
  /** Hạng mục WBS của công việc (để phân định khi một dòng BOQ gắn nhiều công việc). */
  wbsNodeId: string | null;
}

export interface Allocation {
  /** taskId → lineKey → các lần ghi nhận (ngày, khối lượng) theo thứ tự ngày. */
  byTask: Map<string, Map<string, { date: Date; quantity: bigint }[]>>;
  /** lineKey → khối lượng nhật ký không phân định được về công việc nào. */
  unallocated: Map<string, bigint>;
}

/**
 * Chia khối lượng nhật ký đã xác nhận về công việc (docs/48 mục 4.2):
 * - dòng BOQ chỉ gắn MỘT công việc: toàn bộ về công việc đó;
 * - dòng BOQ gắn NHIỀU công việc: theo hạng mục WBS của dòng nhật ký — về công việc có hạng mục trùng, hoặc có hạng mục là
 *   cấp trên gần nhất của hạng mục nhật ký. Không có hoặc có nhiều hơn một công việc như vậy: KHÔNG phân định được (không tính
 *   cho công việc nào, để cảnh báo và người dùng chọn nhập tay).
 */
export function allocateDiaryLines(links: readonly TaskQuantityLink[], diaryLines: readonly DiaryLine[], wbsParent: ReadonlyMap<string, string | null>): Allocation {
  const byLine = new Map<string, TaskQuantityLink[]>();
  for (const link of links) byLine.set(link.lineKey, [...(byLine.get(link.lineKey) ?? []), link]);
  const distance = (from: string, ancestor: string): number | null => {
    let current: string | null = from;
    const seen = new Set<string>();
    for (let d = 0; current && !seen.has(current); d++) {
      if (current === ancestor) return d;
      seen.add(current);
      current = wbsParent.get(current) ?? null;
    }
    return null;
  };
  const result: Allocation = { byTask: new Map(), unallocated: new Map() };
  for (const line of [...diaryLines].sort((a, b) => a.date.getTime() - b.date.getTime())) {
    const sharing = byLine.get(line.lineKey);
    if (!sharing?.length) continue;
    let target: TaskQuantityLink | null = sharing.length === 1 ? sharing[0] : null;
    if (!target && line.wbsNodeId) {
      const scored = sharing.map((s) => ({ s, d: s.wbsNodeId ? distance(line.wbsNodeId!, s.wbsNodeId) : null })).filter((x): x is { s: TaskQuantityLink; d: number } => x.d !== null);
      const nearest = Math.min(...scored.map((x) => x.d));
      const best = scored.filter((x) => x.d === nearest);
      if (best.length === 1) target = best[0].s;
    }
    if (!target) {
      result.unallocated.set(line.lineKey, (result.unallocated.get(line.lineKey) ?? 0n) + line.quantity);
      continue;
    }
    const perTask = result.byTask.get(target.taskId) ?? new Map<string, { date: Date; quantity: bigint }[]>();
    perTask.set(line.lineKey, [...(perTask.get(line.lineKey) ?? []), { date: line.date, quantity: line.quantity }]);
    result.byTask.set(target.taskId, perTask);
  }
  return result;
}

/** Ngày nhật ký đầu tiên có khối lượng, và ngày lũy kế đạt đủ tổng khối lượng kế hoạch (chưa đạt: null). */
export function actualDatesFromDiary(entries: readonly { date: Date; quantity: bigint }[], planned: bigint): { start: Date | null; end: Date | null } {
  const sorted = entries.filter((e) => e.quantity > 0n).sort((a, b) => a.date.getTime() - b.date.getTime());
  if (!sorted.length) return { start: null, end: null };
  let cumulative = 0n;
  let end: Date | null = null;
  for (const e of sorted) {
    cumulative += e.quantity;
    if (planned > 0n && cumulative >= planned) {
      end = e.date;
      break;
    }
  }
  return { start: sorted[0].date, end };
}

// ---------------------------------------------------------------- Tính cả bản tiến độ

export interface ProgressTask {
  id: string;
  parentId: string | null;
  kind: TaskKind;
  mode: ProgressMode;
  /** Ngày kế hoạch đang SO (theo baseline được chọn, hoặc ngày kế hoạch hiện tại). */
  start: Date;
  end: Date;
  /** Thời lượng theo ngày đang so (ngày làm việc). */
  duration: number;
  manualBp: number | null;
  /** Σ khối lượng kế hoạch và Σ khối lượng nhật ký đã xác nhận được chia về công việc. */
  planned: bigint;
  done: bigint;
}

export interface ProgressResult {
  actualBp: number;
  plannedBp: number;
  varianceBp: number;
  overdue: boolean;
  level: DelayLevel;
}

/**
 * % thực tế, % kế hoạch, chênh lệch và mức cảnh báo của từng việc. Việc tóm tắt lấy % kế hoạch và (khi theo việc con) % thực tế
 * bằng bình quân việc con theo thời lượng kế hoạch — hai vế cùng một cách tính nên so được với nhau.
 */
export function computeProgress(calendar: WorkCalendar, tasks: readonly ProgressTask[], at: Date, thresholds: { vangDiem: number; doDiem: number }): Map<string, ProgressResult> {
  const children = new Map<string, ProgressTask[]>();
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) if (t.parentId && ids.has(t.parentId)) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t]);
  const results = new Map<string, ProgressResult>();
  const visiting = new Set<string>();
  const compute = (task: ProgressTask): ProgressResult => {
    const cached = results.get(task.id);
    if (cached) return cached;
    const kids = visiting.has(task.id) ? [] : (children.get(task.id) ?? []);
    visiting.add(task.id);
    let plannedBp: number;
    let actualBp: number;
    if (kids.length) {
      const parts = kids.map((k) => ({ r: compute(k), weight: k.duration }));
      plannedBp = weightedPercentBp(parts.map((p) => ({ percentBp: p.r.plannedBp, weight: p.weight }))) ?? 0;
      actualBp = task.mode === 'NHAP_TAY' ? (task.manualBp ?? 0) : (weightedPercentBp(parts.map((p) => ({ percentBp: p.r.actualBp, weight: p.weight }))) ?? 0);
    } else {
      plannedBp = plannedPercentBp(calendar, task.kind, task.start, task.end, at);
      actualBp = task.mode === 'THEO_KHOI_LUONG' ? (quantityPercentBp(task.done, task.planned) ?? 0) : (task.manualBp ?? 0);
    }
    visiting.delete(task.id);
    const overdue = at > task.end && actualBp < FULL_BP;
    const varianceBp = actualBp - plannedBp;
    const result = { actualBp, plannedBp, varianceBp, overdue, level: delayLevel(varianceBp, thresholds, overdue) };
    results.set(task.id, result);
    return result;
  };
  for (const t of tasks) compute(t);
  return results;
}

/** Phụ thuộc FS bị vi phạm theo THỰC TẾ (docs/48 mục 4.3): việc sau đã có khối lượng khi việc trước chưa xong. Chỉ cảnh báo. */
export function actualDependencyViolated(kind: DependencyKind, predecessorActualBp: number, successorActualBp: number): boolean {
  return kind === 'FS' && successorActualBp > 0 && predecessorActualBp < FULL_BP;
}

// ---------------------------------------------------------------- M12-10: cột mới của bảng tiến độ (docs/58 mục A.4.2)

export interface ColumnInput {
  kind: TaskKind;
  /** Ngày kế hoạch đang so (cùng ngày dùng tính % kế hoạch). */
  start: Date;
  end: Date;
  /** Thời lượng theo ngày đang so (ngày làm việc). */
  duration: number;
  actualBp: number;
  plannedBp: number;
  /** Σ khối lượng kế hoạch và Σ khối lượng nhật ký đã xác nhận (×10.000); `null` khi việc không có dòng khối lượng. */
  planned: bigint | null;
  done: bigint | null;
}

export interface ColumnResult {
  soNgayDaQua: number;
  khoiLuongCanDat: bigint | null;
  chenhLechKhoiLuong: bigint | null;
  soNgayDat: number;
  chenhLechNgay: number;
}

/**
 * Cột tại ngày xem X (docs/58 mục A.4.2), tính từ đúng % kế hoạch và % thực tế của M12-3 (không công thức thứ hai):
 * - số ngày đã qua = số ngày làm việc từ bắt đầu đến X (0 nếu chưa bắt đầu, tối đa bằng thời lượng);
 * - khối lượng cần đạt = khối lượng kế hoạch × % kế hoạch tại X, làm tròn 4 chữ số (nửa lên) — khối lượng lưu ×10.000 nên
 *   phép chia cho 10.000 phần vạn là làm tròn một lần;
 * - chênh lệch khối lượng = thực tế − cần đạt;
 * - số ngày đạt = % thực tế × thời lượng, làm tròn xuống; chênh lệch ngày = số ngày đạt − số ngày đã qua (âm = chậm).
 */
export function scheduleColumns(calendar: WorkCalendar, input: ColumnInput, at: Date): ColumnResult {
  const soNgayDaQua = at < input.start ? 0 : Math.min(workdaysBetween(calendar, input.start, at), input.duration);
  const khoiLuongCanDat = input.planned === null ? null : (input.planned * BigInt(input.plannedBp) + BigInt(FULL_BP / 2)) / BigInt(FULL_BP);
  const chenhLechKhoiLuong = khoiLuongCanDat === null || input.done === null ? null : input.done - khoiLuongCanDat;
  const soNgayDat = Math.floor((input.actualBp * input.duration) / FULL_BP);
  return { soNgayDaQua, khoiLuongCanDat, chenhLechKhoiLuong, soNgayDat, chenhLechNgay: soNgayDat - soNgayDaQua };
}
