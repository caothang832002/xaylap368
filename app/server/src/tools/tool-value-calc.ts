// M31-11 (docs/64 mục 3.7, 4.7; kiểm thử số 13, 14): hàm thuần cho kiểm kê, hiệu chuẩn, giá trị ghi nhận và phân bổ tham khảo.
// Tiền là số nguyên đồng (bigint), khối lượng là bigint × 10.000 — không qua số thực.
import type { ToolCalibrationResult } from '../generated/prisma/enums.js';
import { QUANTITY_SCALE } from '../money/money.js';

const DAY_MS = 86_400_000;

/** Ngày hôm nay theo giờ Việt Nam (UTC+7), dạng Date lúc 00:00 UTC. */
export function vnToday(at: Date = new Date()): Date {
  return new Date(`${new Date(at.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

export function daysUntil(today: Date, due: Date): number {
  return Math.round((due.getTime() - today.getTime()) / DAY_MS);
}

/**
 * Cộng số tháng theo lịch (giữ ngày; ngày không có trong tháng đích thì lấy ngày cuối tháng, ví dụ 31/01 + 1 tháng = 28/02 hoặc 29/02).
 * Dùng tính hạn hiệu chuẩn mặc định = ngày hiệu chuẩn + chu kỳ của loại (docs/64 mục 3.7).
 */
export function addMonthsDate(date: Date, months: number): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + months;
  const target = new Date(Date.UTC(y, m, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(date.getUTCDate(), lastDay)));
}

// ---------------------------------------------------------------------------
// Hiệu chuẩn, kiểm định (PL-55 mở rộng sang thiết bị đo đạc — chỉ cảnh báo)
// ---------------------------------------------------------------------------

export type CalibrationState = 'KHONG_CAN' | 'CHUA_CO' | 'CON_HAN' | 'SAP_HET_HAN' | 'HET_HAN' | 'KHONG_DAT';

export const CALIBRATION_STATE_LABELS: Record<CalibrationState, string> = {
  KHONG_CAN: 'Không cần hiệu chuẩn',
  CHUA_CO: 'Chưa có hiệu chuẩn',
  CON_HAN: 'Còn hạn hiệu chuẩn',
  SAP_HET_HAN: 'Sắp hết hạn hiệu chuẩn',
  HET_HAN: 'Chưa đủ điều kiện đo (quá hạn hiệu chuẩn)',
  KHONG_DAT: 'Chưa đủ điều kiện đo (lần hiệu chuẩn gần nhất không đạt)',
};

export interface CalibrationRef {
  date: Date;
  result: ToolCalibrationResult;
  nextDueDate: Date;
  createdAt?: Date;
}

/** Lần hiệu chuẩn gần nhất: ngày lớn nhất, cùng ngày thì lần ghi sau. */
export function latestCalibration<T extends CalibrationRef>(rows: readonly T[]): T | null {
  let best: T | null = null;
  for (const r of rows) {
    if (!best) {
      best = r;
      continue;
    }
    const d = r.date.getTime() - best.date.getTime();
    if (d > 0 || (d === 0 && (r.createdAt?.getTime() ?? 0) >= (best.createdAt?.getTime() ?? 0))) best = r;
  }
  return best;
}

/**
 * Trạng thái hiệu chuẩn của một cái (docs/64 mục 4.7): quá hạn hoặc lần gần nhất KHONG_DAT → "chưa đủ điều kiện đo";
 * chưa từng có lần nào → "chưa có hiệu chuẩn"; còn ≤ `warnDays` ngày → sắp hết hạn.
 */
export function calibrationState(requires: boolean, last: CalibrationRef | null, today: Date, warnDays: number): CalibrationState {
  if (!requires) return 'KHONG_CAN';
  if (!last) return 'CHUA_CO';
  if (last.result === 'KHONG_DAT') return 'KHONG_DAT';
  const left = daysUntil(today, last.nextDueDate);
  if (left < 0) return 'HET_HAN';
  if (left <= warnDays) return 'SAP_HET_HAN';
  return 'CON_HAN';
}

/** Thiết bị chưa đủ điều kiện đo: dùng để cảnh báo (không chặn) khi chọn trên phiếu kiểm tra chất lượng. */
export function notFitForMeasurement(state: CalibrationState): boolean {
  return state === 'HET_HAN' || state === 'KHONG_DAT';
}

/** Mốc nhắc HIEU_CHUAN_CONG_CU: trước hạn `warnDays` ngày (một mốc) và quá hạn — khóa theo mốc nên không trùng. */
export function calibrationReminderLevel(
  today: Date,
  due: Date,
  warnDays: number,
): { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number } | null {
  const left = daysUntil(today, due);
  if (left < 0) return { kind: 'QUA_HAN', daysLeft: left };
  if (left <= warnDays) return { kind: 'MOC', moc: warnDays, daysLeft: left };
  return null;
}

// ---------------------------------------------------------------------------
// Giá trị ghi nhận và phân bổ tham khảo — CHỈ GHI NHẬN, không phải cách hạch toán
// ---------------------------------------------------------------------------

/**
 * Giá trị của một lô = đơn giá tham khảo × số lượng (số lượng có 4 chữ số lẻ).
 * Cách làm tròn do phần mềm chọn: làm tròn XUỐNG đến đồng (giá trị chỉ để xem).
 */
export function lotValue(unitValue: bigint | null, quantityScaled: bigint): bigint | null {
  if (unitValue === null) return null;
  return (unitValue * quantityScaled) / QUANTITY_SCALE;
}

export interface AmortizationRow {
  thang: string; // YYYY-MM
  soTien: bigint;
  luyKe: bigint;
}

/**
 * Bảng phân bổ tham khảo (docs/64 mục 4.7): giá trị ÷ số tháng, mỗi tháng làm tròn XUỐNG đến đồng,
 * phần dư dồn vào tháng cuối. Cách chia do phần mềm chọn — ghi trên màn hình là "không phải cách hạch toán".
 */
export function amortizationSchedule(value: bigint, months: number, start: Date): AmortizationRow[] {
  if (months <= 0 || value < 0n) return [];
  const base = value / BigInt(months);
  const rows: AmortizationRow[] = [];
  let acc = 0n;
  for (let i = 0; i < months; i++) {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
    const amount = i === months - 1 ? value - base * BigInt(months - 1) : base;
    acc += amount;
    rows.push({ thang: d.toISOString().slice(0, 7), soTien: amount, luyKe: acc });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Kiểm kê
// ---------------------------------------------------------------------------

/**
 * Không ai tự duyệt bản kiểm kê do chính mình đếm một mình (docs/64 mục 4.7):
 * duyệt được khi tổ kiểm kê có ít nhất 2 người, hoặc người duyệt không ở trong tổ kiểm kê.
 */
export function canApproveStocktake(approverId: string, counterIds: readonly string[]): boolean {
  const counters = new Set(counterIds);
  return counters.size >= 2 || !counters.has(approverId);
}

export interface StocktakeLineRef {
  toolItemId: string | null;
  isExtra: boolean;
  expectedQuantity: bigint;
  present: boolean | null;
  countedQuantity: bigint | null;
}

/**
 * Chênh lệch của một dòng (đơn vị × 10.000): cái — thiếu −1, thừa/ở sai chỗ +1, có mặt 0; lô — số đếm − dự kiến.
 * Dòng chưa đếm trả null.
 */
export function stocktakeLineDiff(line: StocktakeLineRef): bigint | null {
  if (line.toolItemId) {
    if (line.isExtra) return QUANTITY_SCALE;
    if (line.present === null) return null;
    return line.present ? 0n : -QUANTITY_SCALE;
  }
  if (line.countedQuantity === null) return null;
  return line.countedQuantity - line.expectedQuantity;
}

/**
 * Dựng lại vị trí từ khóa vị trí (ngược với locationKey của tool-calc.ts) — dùng cho biên bản theo lô.
 * Trả null nếu khóa không đúng dạng.
 */
export function locationRefFromKey(
  key: string,
  scopeProjectId: string | null,
): {
  locationKind: 'KHO' | 'DU_AN' | 'NGUOI_DUNG' | 'CONG_NHAN' | 'TO_DOI' | 'DANG_CHUYEN';
  warehouseId?: string | null;
  locationProjectId?: string | null;
  holderUserId?: string | null;
  holderWorkerId?: string | null;
  holderCrewId?: string | null;
  transferId?: string | null;
  scopeProjectId: string | null;
} | null {
  const [kind, id, scope] = key.split(':');
  if (!id) return null;
  const sc = scope !== undefined ? (scope || null) : scopeProjectId;
  switch (kind) {
    case 'KHO':
      return { locationKind: 'KHO', warehouseId: id, scopeProjectId };
    case 'DU_AN':
      return { locationKind: 'DU_AN', locationProjectId: id, scopeProjectId: id };
    case 'NGUOI_DUNG':
      return { locationKind: 'NGUOI_DUNG', holderUserId: id, scopeProjectId: sc };
    case 'CONG_NHAN':
      return { locationKind: 'CONG_NHAN', holderWorkerId: id, scopeProjectId: sc };
    case 'TO_DOI':
      return { locationKind: 'TO_DOI', holderCrewId: id, scopeProjectId: sc };
    case 'DANG_CHUYEN':
      return { locationKind: 'DANG_CHUYEN', transferId: id, scopeProjectId };
    default:
      return null;
  }
}
