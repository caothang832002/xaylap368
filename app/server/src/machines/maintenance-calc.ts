// M13-5 (docs/49 mục 4.5, 4.6): hàm thuần của nhiên liệu, bảo dưỡng, sửa chữa — tiêu hao thực tế so định mức, kế hoạch bảo dưỡng
// đến hạn theo giờ máy hoặc theo ngày (cái nào trước), luồng trạng thái lệnh và trạng thái máy, thời gian dừng máy.
// Số đồng hồ, số lít, định mức là số nguyên nhân 10.000 (4 chữ số lẻ, như money.parseQuantity). Không có công thức tiền ở đây.
import { formatQuantity } from '../money/money.js';

const SCALE = 10_000n;
const DAY_MS = 86_400_000;

/** Làm tròn nửa lên (số không âm) của phép chia số nguyên lớn; số âm làm tròn đối xứng. */
function divRound(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new Error('chia cho 0');
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const q = (n * 2n + d) / (2n * d);
  return negative ? -q : q;
}

/** Hiển thị số 4 chữ số lẻ kiểu Việt Nam, bỏ số 0 thừa: 12.5000 → "12,5". */
export function quantityText(scaled: bigint): string {
  return formatQuantity(scaled).replace(/\.?0+$/, '').replace('.', ',');
}

// ---------------------------------------------------------------- Tiêu hao nhiên liệu (docs/49 mục 4.5)

export type Measure = 'GIO_MAY' | 'CA' | 'KM';

export const CONSUMPTION_UNIT: Record<Measure, string> = { GIO_MAY: 'lít/giờ', CA: 'lít/ca', KM: 'lít/100 km' };

export interface ConsumptionInput {
  measure: Measure;
  /** Định mức của máy (null = chưa có — không đánh giá). */
  norm: bigint | null;
  /** Tổng số lít trong khoảng ngày (đã trừ hoàn kho). */
  liters: bigint;
  /** Tổng phút chạy trên thẻ chấm công đã duyệt (máy đo theo giờ). */
  runMinutes: number;
  /** Số ca có giờ chạy trên thẻ đã duyệt (máy chấm theo ca). */
  shifts: number;
  /** Tổng km theo số đồng hồ đầu – cuối ca trên thẻ đã duyệt (xe). */
  km: bigint;
}

export interface ConsumptionResult {
  donVi: string;
  /** Tiêu hao thực tế (4 chữ số lẻ) hoặc null khi chưa có giờ chạy, ca, km để chia. */
  thucTe: bigint | null;
  dinhMuc: bigint | null;
  /** Lệch so định mức, phần vạn (1500 = 15%). null khi không đánh giá. */
  lechPhanVan: number | null;
  batThuong: boolean;
  ghiChu: string;
}

/**
 * Tiêu hao thực tế = tổng lít ÷ tổng giờ chạy (hoặc ÷ số ca, hoặc ÷ km × 100) — phép chia do phần mềm chọn để đối chiếu, không phải
 * định mức nhà nước (docs/49 mục 4.5). Lệch quá ± ngưỡng (phần trăm) thì "tiêu hao bất thường". Máy chưa có định mức không đánh giá.
 * Kết quả làm tròn đến 4 chữ số lẻ; lệch làm tròn đến phần vạn.
 */
export function fuelConsumption(input: ConsumptionInput, thresholdPercent: number): ConsumptionResult {
  const donVi = CONSUMPTION_UNIT[input.measure];
  let actual: bigint | null = null;
  if (input.measure === 'GIO_MAY' && input.runMinutes > 0) actual = divRound(input.liters * 60n, BigInt(input.runMinutes));
  if (input.measure === 'CA' && input.shifts > 0) actual = divRound(input.liters, BigInt(input.shifts));
  if (input.measure === 'KM' && input.km > 0n) actual = divRound(input.liters * 100n * SCALE, input.km);
  const base = { donVi, thucTe: actual, dinhMuc: input.norm };
  if (input.norm === null || input.norm <= 0n) return { ...base, lechPhanVan: null, batThuong: false, ghiChu: 'Chưa có định mức nên không đánh giá.' };
  if (actual === null) {
    const what = input.measure === 'GIO_MAY' ? 'giờ chạy' : input.measure === 'CA' ? 'ca máy' : 'số km';
    return { ...base, lechPhanVan: null, batThuong: false, ghiChu: `Chưa có ${what} trên thẻ chấm công đã duyệt trong khoảng này nên chưa tính được.` };
  }
  const deviation = Number(divRound((actual - input.norm) * 10_000n, input.norm));
  const abnormal = Math.abs(deviation) > thresholdPercent * 100;
  const pct = `${deviation > 0 ? '+' : ''}${(deviation / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`;
  return {
    ...base,
    lechPhanVan: deviation,
    batThuong: abnormal,
    ghiChu: `Thực tế ${quantityText(actual)} ${donVi}, định mức ${quantityText(input.norm)} ${donVi} (lệch ${pct}${abnormal ? `, quá ngưỡng ±${thresholdPercent}%` : ''}).`,
  };
}

// ---------------------------------------------------------------- Kế hoạch bảo dưỡng (docs/49 mục 4.6)

export interface PlanCycle {
  intervalHours: bigint | null;
  intervalDays: number | null;
  /** null = 10% chu kỳ (mặc định của đặc tả). */
  warnHours: bigint | null;
  warnDays: number | null;
}

export interface PlanState {
  trangThai: 'DEN_HAN' | 'SAP_DEN_HAN' | 'CHUA_DEN_HAN';
  /** Giờ máy đã chạy từ lần làm gần nhất (null khi không tính được theo giờ). */
  gioDaChay: bigint | null;
  soNgay: number;
  /** Còn bao nhiêu giờ, bao nhiêu ngày tới hạn (âm là đã quá). */
  conGio: bigint | null;
  conNgay: number | null;
  lyDo: string | null;
}

const dayNumber = (d: Date) => Math.floor(d.getTime() / DAY_MS);

/**
 * Đến hạn khi giờ máy hiện tại − giờ lần làm gần nhất ≥ chu kỳ giờ, hoặc số ngày ≥ chu kỳ ngày (cái nào đến trước). Sắp đến hạn khi còn
 * không quá mức báo trước (mặc định 10% chu kỳ). Chu kỳ giờ chỉ xét khi biết cả số đồng hồ hiện tại và mốc lần làm gần nhất.
 */
export function planState(cycle: PlanCycle, last: { meter: bigint | null; date: Date }, current: { meter: bigint | null; date: Date }): PlanState {
  const days = dayNumber(current.date) - dayNumber(last.date);
  const run = cycle.intervalHours !== null && last.meter !== null && current.meter !== null ? current.meter - last.meter : null;
  const leftHours = run !== null && cycle.intervalHours !== null ? cycle.intervalHours - run : null;
  const leftDays = cycle.intervalDays !== null ? cycle.intervalDays - days : null;
  const reasons: string[] = [];
  if (leftHours !== null && leftHours <= 0n) reasons.push(`đã chạy ${quantityText(run!)} giờ từ lần làm gần nhất (chu kỳ ${quantityText(cycle.intervalHours!)} giờ)`);
  if (leftDays !== null && leftDays <= 0) reasons.push(`đã ${days} ngày từ lần làm gần nhất (chu kỳ ${cycle.intervalDays} ngày)`);
  const base = { gioDaChay: run, soNgay: days, conGio: leftHours, conNgay: leftDays };
  if (reasons.length) return { ...base, trangThai: 'DEN_HAN', lyDo: reasons.join('; ') };
  const warnH = cycle.intervalHours !== null ? (cycle.warnHours ?? divRound(cycle.intervalHours, 10n)) : null;
  const warnD = cycle.intervalDays !== null ? (cycle.warnDays ?? Math.ceil(cycle.intervalDays / 10)) : null;
  const soon: string[] = [];
  if (leftHours !== null && warnH !== null && leftHours <= warnH) soon.push(`còn ${quantityText(leftHours)} giờ máy`);
  if (leftDays !== null && warnD !== null && leftDays <= warnD) soon.push(`còn ${leftDays} ngày`);
  if (soon.length) return { ...base, trangThai: 'SAP_DEN_HAN', lyDo: soon.join('; ') };
  return { ...base, trangThai: 'CHUA_DEN_HAN', lyDo: null };
}

// ---------------------------------------------------------------- Lệnh sửa chữa, bảo dưỡng (docs/49 mục 4.6)

export type WorkOrderStatus = 'MOI' | 'DA_DUYET' | 'DANG_SUA' | 'CHO_PHU_TUNG' | 'XONG' | 'DONG' | 'HUY';
export type MachineStatus = 'SAN_SANG' | 'DANG_LAM' | 'HONG' | 'DANG_SUA' | 'NGUNG_DUNG' | 'DA_TRA';

export const OPEN_WORK_ORDER_STATUSES: readonly WorkOrderStatus[] = ['MOI', 'DA_DUYET', 'DANG_SUA', 'CHO_PHU_TUNG'];

export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  MOI: 'mới', DA_DUYET: 'đã duyệt', DANG_SUA: 'đang sửa', CHO_PHU_TUNG: 'chờ phụ tùng', XONG: 'xong', DONG: 'đã đóng', HUY: 'đã hủy',
};

/** Bước chuyển được phép. Lệnh xong rồi chỉ đóng; đã đóng, đã hủy thì không đổi nữa. */
export const WORK_ORDER_TRANSITIONS: Record<WorkOrderStatus, readonly WorkOrderStatus[]> = {
  MOI: ['DA_DUYET', 'HUY'],
  DA_DUYET: ['DANG_SUA', 'CHO_PHU_TUNG', 'HUY'],
  DANG_SUA: ['CHO_PHU_TUNG', 'XONG'],
  CHO_PHU_TUNG: ['DANG_SUA', 'XONG', 'HUY'],
  XONG: ['DONG'],
  DONG: [],
  HUY: [],
};

export function transitionProblem(from: WorkOrderStatus, to: WorkOrderStatus): string | null {
  if (WORK_ORDER_TRANSITIONS[from].includes(to)) return null;
  return `Lệnh đang ở trạng thái "${WORK_ORDER_STATUS_LABELS[from]}" nên không chuyển sang "${WORK_ORDER_STATUS_LABELS[to]}" được.`;
}

/**
 * Trạng thái máy khi lệnh không còn giữ máy (xong hoặc hủy) và không còn lệnh nào khác đang giữ: về trạng thái trước khi hỏng nếu
 * đó là "đang làm", còn lại "sẵn sàng" (docs/49 mục 4.6). Máy không ở HONG/DANG_SUA thì giữ nguyên (người khác đã đổi tay).
 */
export function restoredMachineStatus(current: MachineStatus, before: MachineStatus | null): MachineStatus {
  if (current !== 'HONG' && current !== 'DANG_SUA') return current;
  return before === 'DANG_LAM' ? 'DANG_LAM' : 'SAN_SANG';
}

/** Thời gian dừng máy (phút) = từ lúc báo mức dừng máy đến lúc xong; lệnh còn mở thì tính đến `now`. Không dừng máy thì 0. */
export function downtimeMinutes(order: { downtimeFrom: Date | null; finishedAt: Date | null }, now: Date): number {
  if (!order.downtimeFrom) return 0;
  const end = order.finishedAt ?? now;
  return Math.max(0, Math.round((end.getTime() - order.downtimeFrom.getTime()) / 60_000));
}
