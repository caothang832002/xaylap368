// M21-6 (docs/54 mục 3.5, 4.6, 4.7; kiểm thử M21 số 11, 12): hàm thuần năng suất thực tế và bộ số liệu tham khảo.
// - Đầu vào là "dòng – ngày": khối lượng nhật ký đã xác nhận của một dòng BOQ trong một ngày (đơn vị dòng BOQ và đơn vị chuẩn), giờ công
//   theo tổ, khối lượng tổ tự ghi trên thẻ (TimesheetQuantity), giờ máy theo máy. KHÔNG có dữ liệu từng người (PL-17).
// - Ngày có số liệu đầy đủ = có khối lượng > 0 và có giờ công (cùng ý cờ THIEU_KHOI_LUONG, THIEU_GIO của M21-5).
// - Năng suất nhân công = khối lượng ÷ công (đv/công, 4 chữ số lẻ); hao phí = giờ công ÷ khối lượng (6 chữ số lẻ, hàm của M21-5); năng
//   suất máy = khối lượng ÷ giờ máy chạy (đv/giờ máy, 4 chữ số lẻ); tỷ lệ giờ chờ = giờ chờ ÷ (chạy + chờ), phần vạn. Mỗi số làm tròn một
//   lần, nửa lên (`roundMoney`).
// - Theo tổ: (a) tổ có ghi khối lượng tổ trên thẻ cho dòng đó trong ngày → dùng khối lượng tổ; (b) không tổ nào ghi và chỉ MỘT tổ có giờ
//   trên dòng trong ngày → cả khối lượng nhật ký tính cho tổ đó; (c) nhiều tổ cùng làm mà không ghi khối lượng tổ → KHÔNG chia (không tự
//   chia theo giờ), đếm "không tách được theo tổ".
// - Theo máy: máy chạy một mình trên dòng trong ngày thì khối lượng tính cho máy đó; không thì chỉ tính theo loại máy.
import { QUANTITY_SCALE, RATE_SCALE, roundMoney, type Money } from '../money/money.js';
import { hoursPerUnit, materialPerUnit, unitCostOf } from './daily-unit-cost-calc.js';

export type CrewKindValue = 'CUA_368' | 'THAU_PHU' | 'KHOAN';

export interface CrewDay {
  kind: CrewKindValue;
  laborMinutes: number;
  /** Số công (× 10.000). */
  workdays: bigint;
  /** Khối lượng tổ tự ghi trên thẻ (đơn vị dòng BOQ, × 10.000); trống nếu không ghi. */
  reportedQuantity: bigint | null;
}

export interface MachineDay {
  machineType: string;
  runMinutes: number;
  idleMinutes: number;
}

export interface LineDayFact {
  date: string;
  boqLineKey: string;
  workTypeId: string | null;
  wbsNodeId: string | null;
  /** Hệ số quy đổi đơn vị dòng BOQ → đơn vị chuẩn (× 1.000.000); trống = 1. */
  conversionFactor: bigint | null;
  quantity: bigint;
  standardQuantity: bigint;
  crews: Map<string, CrewDay>;
  machines: Map<string, MachineDay>;
}

export const isFullDay = (f: LineDayFact) => f.quantity > 0n && [...f.crews.values()].some((c) => c.laborMinutes > 0);
const convert = (q: bigint, factor: bigint | null) => (factor ? roundMoney(q * factor, 1_000_000n) : q);
const fmt = (v: bigint | null) => {
  if (v === null) return null;
  const neg = v < 0n;
  const a = neg ? -v : v;
  return `${neg ? '-' : ''}${a / QUANTITY_SCALE}.${(a % QUANTITY_SCALE).toString().padStart(4, '0')}`;
};
const rate6 = (v: bigint | null) => (v === null ? null : `${v / 1_000_000n}.${(v % 1_000_000n).toString().padStart(6, '0')}`);

/** Khối lượng ÷ công (cả hai × 10.000) → đv/công × 10.000. */
export function unitsPerWorkday(quantity: bigint, workdays: bigint): bigint | null {
  return workdays > 0n ? roundMoney(quantity * QUANTITY_SCALE, workdays) : null;
}

/** Khối lượng (× 10.000) ÷ giờ (từ phút) → đv/giờ × 10.000. */
export function unitsPerHour(quantity: bigint, minutes: number): bigint | null {
  return minutes > 0 ? roundMoney(quantity * 60n, BigInt(minutes)) : null;
}

export function idleRatioBp(runMinutes: number, idleMinutes: number): number | null {
  const total = runMinutes + idleMinutes;
  return total > 0 ? Number(roundMoney(BigInt(idleMinutes) * RATE_SCALE, BigInt(total))) : null;
}

// ---------------------------------------------------------------- Theo loại công việc

export interface WorkTypeProductivity {
  workTypeId: string;
  days: number;
  standardQuantity: bigint;
  laborMinutes: number;
  workdays: bigint;
  machines: Map<string, { standardQuantity: bigint; runMinutes: number; idleMinutes: number }>;
}

/** Gộp các dòng – ngày có số liệu đầy đủ theo loại công việc (dòng chưa gắn loại công việc bỏ qua). */
export function productivityByWorkType(facts: readonly LineDayFact[]): Map<string, WorkTypeProductivity> {
  const out = new Map<string, WorkTypeProductivity>();
  const days = new Map<string, Set<string>>();
  for (const f of facts) {
    if (!f.workTypeId || !isFullDay(f)) continue;
    const w = out.get(f.workTypeId) ?? { workTypeId: f.workTypeId, days: 0, standardQuantity: 0n, laborMinutes: 0, workdays: 0n, machines: new Map() };
    w.standardQuantity += f.standardQuantity;
    for (const c of f.crews.values()) {
      w.laborMinutes += c.laborMinutes;
      w.workdays += c.workdays;
    }
    const types = new Map<string, { run: number; idle: number }>();
    for (const m of f.machines.values()) {
      const t = types.get(m.machineType) ?? { run: 0, idle: 0 };
      t.run += m.runMinutes;
      t.idle += m.idleMinutes;
      types.set(m.machineType, t);
    }
    for (const [type, t] of types) {
      const agg = w.machines.get(type) ?? { standardQuantity: 0n, runMinutes: 0, idleMinutes: 0 };
      if (t.run > 0) agg.standardQuantity += f.standardQuantity;
      agg.runMinutes += t.run;
      agg.idleMinutes += t.idle;
      w.machines.set(type, agg);
    }
    out.set(f.workTypeId, w);
    const d = days.get(f.workTypeId) ?? new Set<string>();
    d.add(f.date);
    days.set(f.workTypeId, d);
  }
  for (const [id, w] of out) w.days = days.get(id)!.size;
  return out;
}

export function workTypeView(w: WorkTypeProductivity) {
  return {
    soNgay: w.days,
    khoiLuongChuan: fmt(w.standardQuantity),
    cong: fmt(w.workdays),
    donViTrenCong: fmt(unitsPerWorkday(w.standardQuantity, w.workdays)),
    gioCongTrenDv: rate6(hoursPerUnit(w.laborMinutes, w.standardQuantity)),
    may: [...w.machines].sort(([a], [b]) => a.localeCompare(b)).map(([loaiMay, m]) => ({
      loaiMay, gioChay: fmt(BigInt(Math.round((m.runMinutes * 10_000) / 60))), donViTrenGioMay: fmt(unitsPerHour(m.standardQuantity, m.runMinutes)),
      gioMayTrenDv: rate6(hoursPerUnit(m.runMinutes, m.standardQuantity)), tyLeGioChoPhanVan: idleRatioBp(m.runMinutes, m.idleMinutes),
    })),
  };
}

// ---------------------------------------------------------------- Theo tổ, theo máy

export interface CrewProductivity {
  crewId: string;
  workTypeId: string;
  days: number;
  standardQuantity: bigint;
  workdays: bigint;
  laborMinutes: number;
}

/** Năng suất theo tổ (mục 4.6): chỉ khi xác định được khối lượng của tổ. Trả thêm số dòng – ngày không tách được theo tổ. */
export function productivityByCrew(facts: readonly LineDayFact[]): { rows: CrewProductivity[]; unsplit: number } {
  const out = new Map<string, CrewProductivity & { dates: Set<string> }>();
  let unsplit = 0;
  for (const f of facts) {
    if (!f.workTypeId) continue;
    const working = [...f.crews].filter(([, c]) => c.laborMinutes > 0);
    if (!working.length) continue;
    const reported = working.filter(([, c]) => c.reportedQuantity !== null && c.reportedQuantity > 0n);
    let shares: [string, bigint][];
    if (reported.length) shares = reported.map(([id, c]) => [id, convert(c.reportedQuantity!, f.conversionFactor)]);
    else if (working.length === 1 && f.quantity > 0n) shares = [[working[0]![0], f.standardQuantity]];
    else {
      if (working.length > 1) unsplit += 1;
      continue;
    }
    for (const [crewId, q] of shares) {
      const c = f.crews.get(crewId)!;
      const key = `${crewId}|${f.workTypeId}`;
      const agg = out.get(key) ?? { crewId, workTypeId: f.workTypeId, days: 0, standardQuantity: 0n, workdays: 0n, laborMinutes: 0, dates: new Set<string>() };
      agg.standardQuantity += q;
      agg.workdays += c.workdays;
      agg.laborMinutes += c.laborMinutes;
      agg.dates.add(f.date);
      out.set(key, agg);
    }
  }
  return { rows: [...out.values()].map(({ dates, ...r }) => ({ ...r, days: dates.size })), unsplit };
}

export interface MachineProductivity {
  machineId: string;
  machineType: string;
  workTypeId: string;
  days: number;
  standardQuantity: bigint;
  runMinutes: number;
  idleMinutes: number;
}

/** Năng suất theo máy: chỉ dòng – ngày có đúng một máy chạy (giờ chạy > 0) và có khối lượng. */
export function productivityByMachine(facts: readonly LineDayFact[]): MachineProductivity[] {
  const out = new Map<string, MachineProductivity & { dates: Set<string> }>();
  for (const f of facts) {
    if (!f.workTypeId || f.quantity <= 0n) continue;
    const running = [...f.machines].filter(([, m]) => m.runMinutes > 0);
    if (running.length !== 1) continue;
    const [machineId, m] = running[0]!;
    const key = `${machineId}|${f.workTypeId}`;
    const agg = out.get(key) ?? { machineId, machineType: m.machineType, workTypeId: f.workTypeId, days: 0, standardQuantity: 0n, runMinutes: 0, idleMinutes: 0, dates: new Set<string>() };
    agg.standardQuantity += f.standardQuantity;
    agg.runMinutes += m.runMinutes;
    agg.idleMinutes += m.idleMinutes;
    agg.dates.add(f.date);
    out.set(key, agg);
  }
  return [...out.values()].map(({ dates, ...r }) => ({ ...r, days: dates.size }));
}

// ---------------------------------------------------------------- Bộ số liệu tham khảo

export interface DayCost {
  /** Vật tư xuất ròng theo vật tư (× 10.000). */
  materials: Map<string, bigint>;
  amount: Money;
}

export interface ReferenceValueRow {
  kind: 'GIO_CONG_TREN_DV' | 'GIO_MAY_TREN_DV' | 'VAT_TU_TREN_DV' | 'DON_GIA_TRUC_TIEP';
  machineType: string | null;
  materialId: string | null;
  rate: bigint | null;
  amount: Money | null;
  basisQuantity: bigint;
  daysWithData: number;
  daysExcluded: number;
}

export interface ReferenceDay {
  date: string;
  standardQuantity: bigint;
  laborMinutes: number;
  machines: Map<string, number>;
  materials: Map<string, bigint>;
  amount: Money;
  hasCost: boolean;
}

/** Gộp các dòng – ngày ĐẦY ĐỦ của một loại công việc theo ngày (kèm vật tư, tiền trực tiếp của M21-5 nếu có). */
export function referenceDays(facts: readonly LineDayFact[], costs: ReadonlyMap<string, DayCost>): ReferenceDay[] {
  const out = new Map<string, ReferenceDay>();
  for (const f of facts) {
    if (!isFullDay(f)) continue;
    const d = out.get(f.date) ?? { date: f.date, standardQuantity: 0n, laborMinutes: 0, machines: new Map(), materials: new Map(), amount: 0n, hasCost: false };
    d.standardQuantity += f.standardQuantity;
    for (const c of f.crews.values()) d.laborMinutes += c.laborMinutes;
    for (const m of f.machines.values()) if (m.runMinutes > 0) d.machines.set(m.machineType, (d.machines.get(m.machineType) ?? 0) + m.runMinutes);
    const cost = costs.get(`${f.date}|${f.boqLineKey}`);
    if (cost) {
      d.hasCost = true;
      d.amount += cost.amount;
      for (const [id, q] of cost.materials) d.materials.set(id, (d.materials.get(id) ?? 0n) + q);
    }
    out.set(f.date, d);
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Số liệu của bộ từ các ngày đầy đủ trừ ngày bị loại: tổng khối lượng (đơn vị chuẩn), giờ công/đv, giờ máy/đv theo loại máy, vật tư/đv
 * theo vật tư, đơn giá trực tiếp (đồng/đv chuẩn, chỉ khi mọi ngày dùng đều có số giá thành ngày M21-5).
 */
export function referenceValues(days: readonly ReferenceDay[], excluded: ReadonlySet<string>): ReferenceValueRow[] {
  const used = days.filter((d) => !excluded.has(d.date));
  const daysExcluded = days.length - used.length;
  const q = used.reduce((s, d) => s + d.standardQuantity, 0n);
  if (!used.length || q <= 0n) return [];
  const base = { basisQuantity: q, daysWithData: used.length, daysExcluded, machineType: null, materialId: null, amount: null };
  const rows: ReferenceValueRow[] = [{ ...base, kind: 'GIO_CONG_TREN_DV', rate: hoursPerUnit(used.reduce((s, d) => s + d.laborMinutes, 0), q) }];
  const machines = new Map<string, number>();
  for (const d of used) for (const [t, m] of d.machines) machines.set(t, (machines.get(t) ?? 0) + m);
  for (const [t, m] of [...machines].sort(([a], [b]) => a.localeCompare(b))) rows.push({ ...base, kind: 'GIO_MAY_TREN_DV', machineType: t, rate: hoursPerUnit(m, q) });
  const materials = new Map<string, bigint>();
  for (const d of used) for (const [id, v] of d.materials) materials.set(id, (materials.get(id) ?? 0n) + v);
  for (const [id, v] of [...materials].sort(([a], [b]) => a.localeCompare(b))) if (v !== 0n) rows.push({ ...base, kind: 'VAT_TU_TREN_DV', materialId: id, rate: materialPerUnit(v, q) });
  if (used.every((d) => d.hasCost)) rows.push({ ...base, kind: 'DON_GIA_TRUC_TIEP', rate: null, amount: unitCostOf(used.reduce((s, d) => s + d.amount, 0n), q) });
  return rows;
}

/** Tháng giá: tháng của ngày giữa khoảng số liệu (ngày 1 của tháng). */
export function priceMonthOf(fromIso: string, toIso: string): string {
  const from = new Date(`${fromIso}T00:00:00.000Z`).getTime();
  const to = new Date(`${toIso}T00:00:00.000Z`).getTime();
  const mid = new Date(from + Math.floor((to - from) / 86_400_000 / 2) * 86_400_000);
  return `${mid.toISOString().slice(0, 7)}-01`;
}
