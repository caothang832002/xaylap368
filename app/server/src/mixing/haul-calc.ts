// M16-3 (docs/51 mục M16.3, M16.4, M16.7 số 7, 8; EQP-04): hàm thuần chấm chuyến xe — cấu hình chamChuyen, tuyến hiệu lực, khối lượng
// theo thùng xe, tổng km cho đối chiếu nhiên liệu, bảng kê tháng xe thuê theo chuyến / m3 / tấn / tấn × km, kiểm giải trình khi duyệt trả.
// Số lượng, cự ly, hệ số đầy là số nguyên nhân 10.000 (4 chữ số lẻ). Tiền: số nguyên đồng, làm tròn MỘT lần cho cả bảng kê bằng
// roundMoney (nửa lên — quy tắc mặc định của module tiền; hợp đồng thuê xe không có quy tắc làm tròn riêng). Không làm tròn giữa chừng.
import { z } from 'zod';
import { lineAmount, roundMoney, type Money } from '../money/money.js';

const SCALE = 10_000n;

export const HAUL_SETTING_KEY = 'chamChuyen';

export const HaulConfigInput = z
  .object({
    /**
     * Hệ số đầy thùng mặc định (phần vạn, 10.000 = đầy 100%). null = không có mặc định: chuyến theo thùng xe bắt buộc nhập hệ số
     * (docs/51 mục M16.3 — mặc định trống). Cấu hình của 368, không phải quy định.
     */
    heSoDayMacDinhPhanVan: z.number().int().min(1).max(20_000).nullable(),
  })
  .strict();
export type HaulConfig = z.infer<typeof HaulConfigInput>;
export const DEFAULT_HAUL_CONFIG: HaulConfig = { heSoDayMacDinhPhanVan: null };

export function haulConfigOf(stored: unknown): HaulConfig {
  const parsed = HaulConfigInput.safeParse({ ...DEFAULT_HAUL_CONFIG, ...(stored && typeof stored === 'object' ? stored : {}) });
  return parsed.success ? parsed.data : DEFAULT_HAUL_CONFIG;
}

/** Đơn vị thuê xe tính theo chuyến xe (thêm vào M13 ở việc M16-3). Các đơn vị khác (giờ, ca, ngày, tháng) tính theo chấm công M13-6. */
export const HAUL_RENTAL_UNITS = ['CHUYEN', 'M3', 'TAN', 'TAN_KM'] as const;
export type HaulRentalUnit = (typeof HAUL_RENTAL_UNITS)[number];
export const isHaulUnit = (unit: string): unit is HaulRentalUnit => (HAUL_RENTAL_UNITS as readonly string[]).includes(unit);
export const HAUL_UNIT_LABELS: Record<HaulRentalUnit, string> = { CHUYEN: 'chuyến', M3: 'm3', TAN: 'tấn', TAN_KM: 'tấn.km' };

/** Tuyến hiệu lực tại ngày: ngày hiệu lực ≤ ngày chuyến, mới nhất; cùng ngày thì dòng ghi sau thắng. Không có thì null. */
export function routeAt<T extends { effectiveFrom: Date; createdAt: Date }>(rows: readonly T[], day: Date): T | null {
  let best: T | null = null;
  for (const r of rows) {
    if (r.effectiveFrom.getTime() > day.getTime()) continue;
    if (!best || r.effectiveFrom > best.effectiveFrom || (r.effectiveFrom.getTime() === best.effectiveFrom.getTime() && r.createdAt > best.createdAt)) best = r;
  }
  return best;
}

/** Khối lượng theo thùng xe = dung tích thùng × hệ số đầy (cả hai nhân 10.000), làm tròn một lần nửa lên đến 4 chữ số lẻ. */
export function bodyQuantity(volume: bigint, fillFactor: bigint): bigint {
  return (volume * fillFactor + SCALE / 2n) / SCALE;
}

export interface TripForKm {
  distanceKm: bigint | null;
  roundTrip: boolean;
}

/** Tổng km của các chuyến: cự ly × 2 nếu tuyến tính cả chiều về; chuyến chưa có cự ly (chưa có tuyến) đếm riêng, không cộng. */
export function totalKm(trips: readonly TripForKm[]): { km: bigint; thieuCuLy: number } {
  let km = 0n;
  let missing = 0;
  for (const t of trips) {
    if (t.distanceKm === null) missing += 1;
    else km += t.distanceKm * (t.roundTrip ? 2n : 1n);
  }
  return { km, thieuCuLy: missing };
}

export interface TripForStatement {
  quantity: bigint;
  unit: 'M3' | 'TAN';
  distanceKm: bigint | null;
}

export interface HaulStatement {
  soChuyen: number;
  /** Số lượng tính tiền (nhân 10.000) theo đơn vị thuê. TAN_KM: tổng tấn × km làm tròn 4 chữ số lẻ chỉ để hiển thị. */
  soLuong: bigint;
  /** Tiền = số lượng × đơn giá, làm tròn một lần cho cả bảng kê; null khi hợp đồng chưa có đơn giá. */
  giaTri: Money | null;
  /** Số chuyến không tính được theo đơn vị thuê (khác đơn vị khối lượng, hoặc thiếu cự ly với TAN_KM). */
  soChuyenKhongTinh: number;
  dienGiai: string[];
}

/**
 * Bảng kê xe thuê theo chuyến đã xác nhận (EQP-04). CHUYEN: số chuyến; M3 / TAN: tổng khối lượng các chuyến cùng đơn vị (chuyến khác
 * đơn vị không quy đổi, đếm riêng); TAN_KM: Σ (tấn × cự ly một chiều của chuyến) — chuyến thiếu cự ly hoặc không theo tấn đếm riêng.
 */
export function haulStatement(unit: HaulRentalUnit, unitPrice: Money | null, trips: readonly TripForStatement[]): HaulStatement {
  const notes: string[] = [];
  let skipped = 0;
  let quantity = 0n;
  let amount: Money | null = null;
  if (unit === 'CHUYEN') {
    quantity = BigInt(trips.length) * SCALE;
    amount = unitPrice === null ? null : lineAmount(quantity, unitPrice);
  } else if (unit === 'M3' || unit === 'TAN') {
    for (const t of trips) {
      if (t.unit === unit) quantity += t.quantity;
      else skipped += 1;
    }
    amount = unitPrice === null ? null : lineAmount(quantity, unitPrice);
  } else {
    let product = 0n; // tấn × km, nhân 10^8
    for (const t of trips) {
      if (t.unit !== 'TAN' || t.distanceKm === null) skipped += 1;
      else product += t.quantity * t.distanceKm;
    }
    quantity = (product + SCALE / 2n) / SCALE;
    amount = unitPrice === null ? null : roundMoney(product * unitPrice, SCALE * SCALE);
    notes.push('Tấn × km = khối lượng chuyến (tấn) × cự ly một chiều của tuyến hiệu lực tại ngày chuyến.');
  }
  if (skipped) notes.push(`${skipped} chuyến không tính được theo đơn vị ${HAUL_UNIT_LABELS[unit]} (khác đơn vị khối lượng hoặc chưa có cự ly) nên không vào bảng kê.`);
  if (unitPrice === null) notes.push('Hợp đồng thuê chưa có đơn giá nên chưa tính tiền bảng kê.');
  return { soChuyen: trips.length, soLuong: quantity, giaTri: amount, soChuyenKhongTinh: skipped, dienGiai: notes };
}

/**
 * Duyệt trả hóa đơn thuê xe (đơn vị theo chuyến): số tiền hóa đơn trước thuế khác giá trị bảng kê (hoặc bảng kê chưa tính được tiền vì
 * chưa có đơn giá) thì người duyệt phải ghi giải trình. Kiểm soát nội bộ của đặc tả, không phải quy tắc pháp lý.
 */
export function explanationRequired(invoiceAmount: Money, statementValue: Money | null): boolean {
  return statementValue === null || invoiceAmount !== statementValue;
}
