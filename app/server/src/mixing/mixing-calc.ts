// M16-1 (docs/51 mục M16.3, M16.4; MIX-01): hàm thuần của trạm trộn — cấu hình tramTron, chọn phiên bản cấp phối hiệu lực, khối lượng
// đặt, đánh giá sai số cân, gom tiêu hao nguyên liệu, đơn giá chuyển nội bộ hiệu lực.
// Khối lượng là bigint × 10.000 (4 chữ số lẻ, module tiền). Sai số so sánh trên số chính xác, không làm tròn giữa chừng (docs/51 M16.4).
import { z } from 'zod';
import { QUANTITY_SCALE, RATE_SCALE } from '../money/money.js';

export const MIXING_SETTING_KEY = 'tramTron';

export interface MixingConfig {
  /** Loại sản phẩm của trạm (mã → tên). */
  loaiSanPham: { ma: string; ten: string }[];
  /** Số vé giao: tự tăng hay số in sẵn (dùng ở M16-2). */
  soVe: 'TU_TANG' | 'IN_SAN';
  /** Giờ tối đa từ trạm đến công trường để cảnh báo; null = không đánh giá (M16-2). */
  gioToiDaDenCongTruong: number | null;
  /** Vé chưa xác nhận nhận sau số giờ này thì nhắc (M16-2). */
  gioNhacVeChuaNhan: number;
}

/** Mặc định do phần mềm đặt (docs/51 M16.3), 368 sửa được. Không có sai số cân mặc định — sai số nằm ở từng cấp phối. */
export const DEFAULT_MIXING_CONFIG: MixingConfig = {
  loaiSanPham: [
    { ma: 'BE_TONG_XI_MANG', ten: 'Bê tông xi măng' },
    { ma: 'BE_TONG_NHUA', ten: 'Bê tông nhựa' },
    { ma: 'CAP_PHOI', ten: 'Cấp phối' },
    { ma: 'KHAC', ten: 'Khác' },
  ],
  soVe: 'TU_TANG',
  gioToiDaDenCongTruong: null,
  gioNhacVeChuaNhan: 24,
};

export const MixingConfigInput = z
  .object({
    loaiSanPham: z
      .array(z.object({ ma: z.string().trim().regex(/^[A-Z0-9_]{1,40}$/, 'Mã loại sản phẩm chỉ gồm chữ in hoa, số, dấu gạch dưới.'), ten: z.string().trim().min(1).max(100) }).strict())
      .min(1, 'Phải có ít nhất một loại sản phẩm.')
      .max(50),
    soVe: z.enum(['TU_TANG', 'IN_SAN']),
    gioToiDaDenCongTruong: z.number().int().min(1).max(72).nullable(),
    gioNhacVeChuaNhan: z.number().int().min(1).max(720),
  })
  .strict()
  .refine((v) => new Set(v.loaiSanPham.map((x) => x.ma)).size === v.loaiSanPham.length, { message: 'Mã loại sản phẩm bị trùng.' });

export function mixingConfigOf(value: unknown): MixingConfig {
  const parsed = MixingConfigInput.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_MIXING_CONFIG;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Ngày Việt Nam (UTC+7) của thời điểm trộn, dạng Date 00:00 UTC (cột @db.Date). */
export function vietnamDayOf(instant: Date): Date {
  return new Date(`${new Date(instant.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

export interface DesignVersion {
  id: string;
  version: number;
  status: 'NHAP' | 'DA_DUYET' | 'HET_HIEU_LUC';
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

/**
 * MIX-01: phiên bản dùng cho mẻ = phiên bản ĐÃ DUYỆT có hiệu lực tại ngày trộn (từ ≤ ngày ≤ đến); nhiều phiên bản cùng hiệu lực thì
 * số phiên bản lớn nhất thắng. Phiên bản nháp, hết hiệu lực không bao giờ được chọn. Không có thì null.
 */
export function designVersionAt<T extends DesignVersion>(versions: readonly T[], day: Date): T | null {
  let best: T | null = null;
  for (const v of versions) {
    if (v.status !== 'DA_DUYET') continue;
    if (v.effectiveFrom.getTime() > day.getTime()) continue;
    if (v.effectiveTo && v.effectiveTo.getTime() < day.getTime()) continue;
    if (!best || v.version > best.version) best = v;
  }
  return best;
}

/**
 * Khối lượng đặt chính xác = khối lượng thành phần cho một đơn vị × khối lượng sản phẩm của mẻ.
 * Cả hai là bigint × 10.000 nên tích là bigint × 10^8 (không làm tròn).
 */
export function exactTarget(quantityPerUnit: bigint, batchQuantity: bigint): bigint {
  return quantityPerUnit * batchQuantity;
}

/** Làm tròn số × 10^8 về × 10^4 (nửa lên) — chỉ để lưu, hiển thị khối lượng đặt. */
export function roundToQuantity(scaled8: bigint): bigint {
  const negative = scaled8 < 0n;
  const a = negative ? -scaled8 : scaled8;
  const q = (a + QUANTITY_SCALE / 2n) / QUANTITY_SCALE;
  return negative ? -q : q;
}

export interface ToleranceResult {
  /** Lệch (thực − đặt) ÷ đặt, phần vạn, làm tròn nửa lên ra xa số 0; null khi khối lượng đặt bằng 0. */
  deviationBp: number | null;
  /** Vượt sai số cho phép. Không có sai số cho phép thì luôn false (không đánh giá). */
  exceeded: boolean;
}

/**
 * Đánh giá sai số một thành phần. `target8` là khối lượng đặt × 10^8 (chính xác), `actual` là thực cân × 10^4.
 * Vượt khi |thực − đặt| ÷ đặt > sai số cho phép, so trên số nguyên: |thực×10^4 − đặt| × 10.000 > sai số × đặt.
 * Khối lượng đặt bằng 0 mà có sai số cho phép: vượt khi thực cân khác 0.
 */
export function evaluateTolerance(target8: bigint, actual: bigint, toleranceBp: number | null): ToleranceResult {
  const actual8 = actual * QUANTITY_SCALE;
  const diff = actual8 - target8;
  const absDiff = diff < 0n ? -diff : diff;
  let deviationBp: number | null = null;
  if (target8 !== 0n) {
    const num = absDiff * RATE_SCALE;
    const rounded = (num * 2n + target8) / (target8 * 2n); // nửa lên
    deviationBp = Number(diff < 0n ? -rounded : rounded);
  }
  if (toleranceBp === null) return { deviationBp, exceeded: false };
  if (target8 === 0n) return { deviationBp, exceeded: actual !== 0n };
  return { deviationBp, exceeded: absDiff * RATE_SCALE > BigInt(toleranceBp) * target8 };
}

export interface ConsumptionLine {
  materialId: string;
  actualQuantity: bigint;
}

/** Gom thực cân của nhiều mẻ theo vật tư (giữ thứ tự xuất hiện đầu tiên). Bỏ dòng tổng bằng 0. */
export function aggregateConsumption(lines: readonly ConsumptionLine[]): { materialId: string; quantity: bigint }[] {
  const totals = new Map<string, bigint>();
  for (const l of lines) totals.set(l.materialId, (totals.get(l.materialId) ?? 0n) + l.actualQuantity);
  return [...totals].filter(([, q]) => q !== 0n).map(([materialId, quantity]) => ({ materialId, quantity }));
}

/** Đơn giá chuyển nội bộ hiệu lực tại ngày: dòng mới nhất có hiệu lực từ ≤ ngày; cùng ngày thì dòng ghi sau thắng. */
export function transferPriceAt<T extends { effectiveFrom: Date; createdAt: Date }>(rows: readonly T[], day: Date): T | null {
  let best: T | null = null;
  for (const r of rows) {
    if (r.effectiveFrom.getTime() > day.getTime()) continue;
    if (!best || r.effectiveFrom.getTime() > best.effectiveFrom.getTime() || (r.effectiveFrom.getTime() === best.effectiveFrom.getTime() && r.createdAt.getTime() > best.createdAt.getTime())) best = r;
  }
  return best;
}
