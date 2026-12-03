// M21-8 (docs/54 mục 3.7, 4.9; kiểm thử M21 số 14): hàm thuần của kế hoạch huy động nguồn lực. Không lưu nhu cầu — tính khi xem.
// Đơn vị (không dùng số thực): khối lượng, công, giờ, lượng vật tư = số nguyên × 10.000 (4 chữ số lẻ); hao phí = số nguyên × 1.000.000.
// Làm tròn: mỗi (dòng kế hoạch × kỳ) làm tròn MỘT lần, nửa lên (roundMoney), rồi mới cộng.
//
// Quyết định của luồng A (đặc tả chưa nói rõ, ghi lại để 368 xem — docs/54 mục 9):
// - Kỳ: tầm nhìn tính từ tháng hiện tại (sanLuong.tamNhinHuyDongThang tháng); chia tuần cho sanLuong.soTuanChiaTuanHuyDong tuần đầu, bắt
//   đầu từ tuần (thứ Hai – Chủ nhật) chứa ngày xem. Khối lượng tháng của dòng kế hoạch chia cho các tuần theo số ngày làm việc của tháng
//   rơi vào từng tuần (ĐÚNG hàm chia của M12-13/M21-2 `splitQuantityAcrossPeriods`); tuần nằm giữa hai tháng nhận phần của cả hai tháng.
// - Nhu cầu công = khối lượng chuẩn × giờ công/đv ÷ (phút một công ÷ 60) — "số giờ một công" lấy từ cấu hình chamCong.phutMotCong.
// - Hao phí máy ghi theo CA thì đổi ra giờ máy bằng sanLuong.gioChayMayBinhQuanNgay (một ca = một ngày chạy bình quân).
// - Khả năng đáp ứng: một công nhân một ngày làm việc = một công (bản này coi số giờ một ca bằng số giờ một công, gộp mọi nghề);
//   tổ đội tính theo số công nhân đang thuộc tổ; chỉ tính điều động đã xác nhận (XAC_NHAN, DANG_O, KET_THUC trong khoảng ngày),
//   điều động KE_HOACH chưa tính; ngày làm việc theo lịch làm việc của dự án.
import { roundMoney } from '../money/money.js';
import { normQuantity, NORM_SCALE } from '../stock/norm-calc.js';
import { addDays, monthRange, splitQuantityAcrossPeriods, weekRangeContaining, weeksCovering, type DateRange } from '../schedule/period-plan-calc.js';
import { workdaysBetween, type WorkCalendar } from '../schedule/schedule-calc.js';
import { convertQuantity } from './productivity-calc.js';

export const RESOURCE_SOURCES = ['NOI_BO', 'THUC_TE_30', 'BO_THAM_KHAO'] as const;
export type ResourceSource = (typeof RESOURCE_SOURCES)[number];

export interface Period extends DateRange {
  kind: 'THANG' | 'TUAN';
}

/** Các kỳ của tầm nhìn: `months` tháng từ tháng chứa `today`, và `weeks` tuần đầu từ tuần chứa `today`. */
export function horizonPeriods(today: Date, months: number, weeks: number): { months: Period[]; weeks: Period[] } {
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth() + 1;
  const ms: Period[] = [];
  for (let i = 0; i < months; i += 1) {
    const idx = m - 1 + i;
    ms.push({ kind: 'THANG', ...monthRange(y + Math.floor(idx / 12), (idx % 12) + 1) });
  }
  const ws: Period[] = [];
  let w = weekRangeContaining(today);
  for (let i = 0; i < weeks; i += 1) {
    ws.push({ kind: 'TUAN', ...w });
    w = { from: addDays(w.from, 7), to: addDays(w.from, 13) };
  }
  return { months: ms, weeks: ws };
}

/**
 * Phần khối lượng của một tháng kế hoạch rơi vào từng tuần cần xét (theo số ngày làm việc). Chia trên TOÀN BỘ các tuần phủ tháng để
 * tổng các tuần của tháng luôn bằng đúng khối lượng tháng, rồi chỉ trả các tuần có trong `weeks`.
 */
export function monthQuantityInWeeks(calendar: WorkCalendar, month: DateRange, quantity: bigint, weeks: readonly DateRange[]): Map<string, bigint> {
  const out = new Map<string, bigint>();
  if (quantity <= 0n) return out;
  const slices = splitQuantityAcrossPeriods(calendar, { plannedStart: month.from, plannedEnd: month.to, plannedQuantity: quantity }, weeksCovering(month.from, month.to));
  const wanted = new Set(weeks.map((w) => w.from.getTime()));
  for (const s of slices) if (wanted.has(s.period.from.getTime()) && s.quantity > 0n) out.set(isoDay(s.period.from), s.quantity);
  return out;
}

export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export interface MachineRate {
  unit: 'GIO_MAY' | 'CA';
  /** Hao phí × 1.000.000 trên một đơn vị chuẩn. */
  rate: bigint;
}

export interface LineConsumption {
  /** Giờ công trên một đơn vị chuẩn (× 1.000.000); null = chưa có hao phí nhân công. */
  laborHoursPerUnit: bigint | null;
  machines: ReadonlyMap<string, MachineRate>;
  /** Định mức vật tư M9 trên một đơn vị dòng BOQ (× 1.000.000). */
  materials: ReadonlyMap<string, bigint>;
}

export interface LineDemand {
  /** Công × 10.000. */
  workdays: bigint | null;
  /** Giờ máy theo loại máy × 10.000. */
  machineHours: Map<string, bigint>;
  /** Lượng vật tư × 10.000. */
  materials: Map<string, bigint>;
}

/**
 * Nhu cầu của một khối lượng kế hoạch (đơn vị dòng BOQ, × 10.000): công = KL chuẩn × giờ công/đv ÷ giờ một công; giờ máy = KL chuẩn ×
 * giờ máy/đv (ca × giờ chạy bình quân một ngày); vật tư = KL dòng BOQ × định mức M9 (đúng hàm normQuantity của M9).
 */
export function lineDemand(quantity: bigint, conversionFactor: bigint | null, c: LineConsumption, minutesPerWorkday: number, machineHoursPerDay: number): LineDemand {
  const std = conversionFactor ? convertQuantity(quantity, conversionFactor) : quantity;
  const workdays = c.laborHoursPerUnit === null ? null : roundMoney(std * c.laborHoursPerUnit * 60n, NORM_SCALE * BigInt(minutesPerWorkday));
  const machineHours = new Map<string, bigint>();
  for (const [type, m] of c.machines) {
    const hours = m.unit === 'CA' ? roundMoney(std * m.rate * BigInt(machineHoursPerDay), NORM_SCALE) : roundMoney(std * m.rate, NORM_SCALE);
    machineHours.set(type, hours);
  }
  const materials = new Map<string, bigint>();
  for (const [id, rate] of c.materials) materials.set(id, normQuantity(rate, quantity));
  return { workdays, machineHours, materials };
}

export interface AssignmentSpan {
  kind: 'MAY' | 'TO_DOI' | 'CONG_NHAN';
  fromDate: Date;
  toDate: Date | null;
  /** Số công nhân (CONG_NHAN = 1, TO_DOI = số công nhân của tổ); máy = 0. */
  headcount: number;
  machineType: string | null;
}

/** Số ngày làm việc của điều động rơi vào kỳ. */
export function assignmentWorkdays(calendar: WorkCalendar, a: Pick<AssignmentSpan, 'fromDate' | 'toDate'>, period: DateRange): number {
  const start = a.fromDate > period.from ? a.fromDate : period.from;
  const end = a.toDate && a.toDate < period.to ? a.toDate : period.to;
  return end < start ? 0 : workdaysBetween(calendar, start, end);
}

export interface Capacity {
  /** Công có thể × 10.000. */
  workdays: bigint;
  /** Giờ máy có thể theo loại máy × 10.000. */
  machineHours: Map<string, bigint>;
}

/** Khả năng đáp ứng trong kỳ theo điều động M13: công = Σ người × ngày làm việc; giờ máy = Σ máy × ngày làm việc × giờ chạy bình quân. */
export function capacityOf(calendar: WorkCalendar, spans: readonly AssignmentSpan[], period: DateRange, machineHoursPerDay: number): Capacity {
  let workdays = 0n;
  const machineHours = new Map<string, bigint>();
  for (const a of spans) {
    const days = BigInt(assignmentWorkdays(calendar, a, period));
    if (days === 0n) continue;
    if (a.kind === 'MAY') {
      if (!a.machineType) continue;
      machineHours.set(a.machineType, (machineHours.get(a.machineType) ?? 0n) + days * BigInt(machineHoursPerDay) * 10_000n);
    } else {
      workdays += days * BigInt(a.headcount) * 10_000n;
    }
  }
  return { workdays, machineHours };
}

/** Chênh = có thể − nhu cầu; âm là thiếu (tô đỏ). */
export function gapOf(capacity: bigint, demand: bigint): { gap: bigint; short: boolean } {
  const gap = capacity - demand;
  return { gap, short: gap < 0n };
}

/**
 * Số đề nghị điền sẵn cho đề xuất vật tư của một tháng: nhu cầu − tồn kho dự án − đề xuất đang chờ, không âm. Chỉ là số gợi ý cho form
 * M9 (người lập sửa và gửi theo luồng M9; phần mềm không tự gửi).
 */
export function suggestedRequisition(demand: bigint, onHand: bigint, pending: bigint): bigint {
  const q = demand - (onHand > 0n ? onHand : 0n) - pending;
  return q > 0n ? q : 0n;
}

// ---------------------------------------------------------------- M21-8b: hàng "nhu cầu" của bảng điều phối M13

/** Nhu cầu và khả năng đáp ứng của MỘT dự án trong MỘT tuần (đọc từ kế hoạch huy động của dự án đó). */
export interface ProjectWeekDemand {
  projectId: string;
  weekStart: string;
  /** Nhu cầu công và số công có thể (phần vạn). */
  workdays: bigint;
  capacityWorkdays: bigint;
  /** Giờ máy theo loại máy: nhu cầu và có thể (phần vạn). */
  machineHours: ReadonlyMap<string, bigint>;
  capacityMachineHours: ReadonlyMap<string, bigint>;
}

export interface BoardDemandCell {
  weekStart: string;
  demand: bigint;
  capacity: bigint;
  /** Tổng phần thiếu của từng dự án (máy, người ở dự án này không bù cho dự án khác) — luôn ≥ 0. */
  shortage: bigint;
  shortByProject: { projectId: string; shortage: bigint }[];
}

/**
 * M21-8b (docs/54 mục 4.9 gạch cuối): gộp nhu cầu của các dự án thành hàng "nhu cầu" của bảng điều phối theo tuần, cho từng loại máy và
 * cho nhân công (tổ đội, công nhân — bản này gộp, chưa tách nghề). Phần thiếu tính RIÊNG từng dự án rồi cộng: một dự án thừa máy không
 * bù cho dự án khác đang thiếu (muốn bù thì phải điều động — đúng việc của bảng điều phối). Loại máy chỉ có khả năng mà không có nhu cầu
 * thì không lên hàng nhu cầu.
 */
export function boardDemand(rows: readonly ProjectWeekDemand[], weekStarts: readonly string[]): { machines: Map<string, BoardDemandCell[]>; labor: BoardDemandCell[] } {
  const empty = (w: string): BoardDemandCell => ({ weekStart: w, demand: 0n, capacity: 0n, shortage: 0n, shortByProject: [] });
  const add = (cell: BoardDemandCell, projectId: string, need: bigint, can: bigint) => {
    cell.demand += need;
    cell.capacity += can;
    if (need > can) {
      cell.shortage += need - can;
      cell.shortByProject.push({ projectId, shortage: need - can });
    }
  };
  const labor = weekStarts.map(empty);
  const machines = new Map<string, BoardDemandCell[]>();
  const index = new Map(weekStarts.map((w, i) => [w, i]));
  for (const r of rows) {
    const i = index.get(r.weekStart);
    if (i === undefined) continue;
    if (r.workdays > 0n) add(labor[i]!, r.projectId, r.workdays, r.capacityWorkdays);
    for (const [type, need] of r.machineHours) {
      if (need <= 0n) continue;
      if (!machines.has(type)) machines.set(type, weekStarts.map(empty));
      add(machines.get(type)![i]!, r.projectId, need, r.capacityMachineHours.get(type) ?? 0n);
    }
  }
  // Khả năng của dự án có máy loại đó nhưng tuần đó không có nhu cầu: vẫn cộng vào "có thể" để phòng thiết bị thấy máy đang rảnh ở đâu.
  for (const r of rows) {
    const i = index.get(r.weekStart);
    if (i === undefined) continue;
    if (r.workdays <= 0n) labor[i]!.capacity += r.capacityWorkdays;
    for (const [type, can] of r.capacityMachineHours) {
      const cells = machines.get(type);
      if (cells && (r.machineHours.get(type) ?? 0n) <= 0n) cells[i]!.capacity += can;
    }
  }
  for (const cells of [labor, ...machines.values()]) for (const c of cells) c.shortByProject.sort((a, b) => (a.shortage > b.shortage ? -1 : a.shortage < b.shortage ? 1 : a.projectId.localeCompare(b.projectId)));
  return { machines, labor };
}
