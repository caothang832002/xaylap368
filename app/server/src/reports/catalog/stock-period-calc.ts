// M25-1 (docs/58 mục B.4 số 5): hàm thuần tính báo cáo Tồn kho trong kỳ (TON_KHO_KY).
// Dùng lại kiểu và hàm sổ kho M9-1 (`Balance`, `ZERO`, `stockKey`, `sumBalances`, `VoucherKind`).
// Số lượng là bigint × 10.000 (4 chữ số lẻ); giá trị là số nguyên đồng (bigint). Không qua số thực.
// Bất biến: tonCuoi = tonDau + nhap - xuat + hoan + dieuChuyenDen - dieuChuyenDi + dieuChinhKiemKe,
// và bằng tổng các bút toán sổ kho đến hết ngày cuối kỳ (`date <= toDate`).

import { stockKey, sumBalances, ZERO, type Balance, type VoucherKind } from '../../stock/stock-calc.js';

export type StockPeriodBucket =
  | 'tonDau'
  | 'nhap'
  | 'xuat'
  | 'hoan'
  | 'dieuChuyenDen'
  | 'dieuChuyenDi'
  | 'dieuChinhKiemKe'
  | 'tonCuoi';

export interface StockPeriodEntryInput {
  warehouseId: string;
  materialId: string;
  voucherId: string;
  voucherKind: VoucherKind;
  /** Ngày chứng từ dạng YYYY-MM-DD. */
  date: string;
  /** Số lượng có dấu (× 10.000). */
  quantity: bigint;
  /** Giá trị có dấu (đồng). */
  value: bigint;
  seq: number;
}

export interface StockPeriodRowCalc {
  key: string;
  warehouseId: string;
  materialId: string;
  tonDau: Balance;
  nhap: Balance;
  xuat: Balance;
  hoan: Balance;
  dieuChuyenDen: Balance;
  dieuChuyenDi: Balance;
  dieuChinhKiemKe: Balance;
  tonCuoi: Balance;
}

const add = (a: Balance, dq: bigint, dv: bigint): Balance => ({
  quantity: a.quantity + dq,
  value: a.value + dv,
});

function emptyRow(warehouseId: string, materialId: string): StockPeriodRowCalc {
  return {
    key: stockKey(warehouseId, materialId),
    warehouseId,
    materialId,
    tonDau: ZERO,
    nhap: ZERO,
    xuat: ZERO,
    hoan: ZERO,
    dieuChuyenDen: ZERO,
    dieuChuyenDi: ZERO,
    dieuChinhKiemKe: ZERO,
    tonCuoi: ZERO,
  };
}

/**
 * Tổng hợp các bút toán sổ kho (đến hết `toDate`) thành từng dòng (kho × vật tư) của kỳ `[fromDate, toDate]`.
 * - Chỉ giữ dòng có tồn đầu khác 0, hoặc có phát sinh trong kỳ, hoặc tồn cuối khác 0.
 * - `tonDau` dùng `sumBalances` của M9-1 trên các bút toán có `date < fromDate`.
 * - `tonCuoi` khớp chính xác tổng bút toán sổ kho tại ngày `toDate`.
 */
export function aggregateStockPeriod(
  entries: readonly StockPeriodEntryInput[],
  fromDate: string,
  toDate: string,
): StockPeriodRowCalc[] {
  const beforeEntries = entries.filter((e) => e.date < fromDate);
  const openingMap = sumBalances(
    beforeEntries.map((e) => ({ key: stockKey(e.warehouseId, e.materialId), quantity: e.quantity, value: e.value })),
  );

  const rows = new Map<string, StockPeriodRowCalc>();
  const ensure = (warehouseId: string, materialId: string): StockPeriodRowCalc => {
    const key = stockKey(warehouseId, materialId);
    let r = rows.get(key);
    if (!r) {
      r = emptyRow(warehouseId, materialId);
      const opening = openingMap.get(key);
      if (opening) r.tonDau = opening;
      rows.set(key, r);
    }
    return r;
  };

  for (const [key, b] of openingMap) {
    if (b.quantity !== 0n || b.value !== 0n) {
      const [warehouseId, materialId] = key.split(':');
      ensure(warehouseId, materialId);
    }
  }

  for (const e of entries) {
    if (e.date < fromDate || e.date > toDate) continue;
    const r = ensure(e.warehouseId, e.materialId);
    switch (e.voucherKind) {
      case 'PHIEU_NHAP':
        r.nhap = add(r.nhap, e.quantity, e.value);
        break;
      case 'PHIEU_XUAT':
        // Bút toán xuất mang dấu âm trong sổ kho; báo cáo trình bày cột Xuất là số dương.
        r.xuat = add(r.xuat, -e.quantity, -e.value);
        break;
      case 'PHIEU_HOAN':
        r.hoan = add(r.hoan, e.quantity, e.value);
        break;
      case 'DIEU_CHUYEN':
        if (e.quantity >= 0n) {
          r.dieuChuyenDen = add(r.dieuChuyenDen, e.quantity, e.value);
        } else {
          r.dieuChuyenDi = add(r.dieuChuyenDi, -e.quantity, -e.value);
        }
        break;
      case 'KIEM_KE':
      case 'DIEU_CHINH':
        // Giữ nguyên dấu: dương là tăng (thừa / điều chỉnh tăng), âm là giảm (thiếu / điều chỉnh giảm).
        r.dieuChinhKiemKe = add(r.dieuChinhKiemKe, e.quantity, e.value);
        break;
    }
  }

  for (const r of rows.values()) {
    r.tonCuoi = {
      quantity:
        r.tonDau.quantity +
        r.nhap.quantity -
        r.xuat.quantity +
        r.hoan.quantity +
        r.dieuChuyenDen.quantity -
        r.dieuChuyenDi.quantity +
        r.dieuChinhKiemKe.quantity,
      value:
        r.tonDau.value +
        r.nhap.value -
        r.xuat.value +
        r.hoan.value +
        r.dieuChuyenDen.value -
        r.dieuChuyenDi.value +
        r.dieuChinhKiemKe.value,
    };
  }

  return [...rows.values()];
}

const COLUMN_TO_BUCKET: Readonly<Record<string, { bucket: StockPeriodBucket; sign: 1n | -1n }>> = {
  tonDauSoLuong: { bucket: 'tonDau', sign: 1n },
  tonDauGiaTri: { bucket: 'tonDau', sign: 1n },
  nhapSoLuong: { bucket: 'nhap', sign: 1n },
  nhapGiaTri: { bucket: 'nhap', sign: 1n },
  xuatSoLuong: { bucket: 'xuat', sign: -1n },
  xuatGiaTri: { bucket: 'xuat', sign: -1n },
  hoanSoLuong: { bucket: 'hoan', sign: 1n },
  hoanGiaTri: { bucket: 'hoan', sign: 1n },
  dieuChuyenDenSoLuong: { bucket: 'dieuChuyenDen', sign: 1n },
  dieuChuyenDenGiaTri: { bucket: 'dieuChuyenDen', sign: 1n },
  dieuChuyenDiSoLuong: { bucket: 'dieuChuyenDi', sign: -1n },
  dieuChuyenDiGiaTri: { bucket: 'dieuChuyenDi', sign: -1n },
  dieuChinhKiemKeSoLuong: { bucket: 'dieuChinhKiemKe', sign: 1n },
  dieuChinhKiemKeGiaTri: { bucket: 'dieuChinhKiemKe', sign: 1n },
  tonCuoiSoLuong: { bucket: 'tonCuoi', sign: 1n },
  tonCuoiGiaTri: { bucket: 'tonCuoi', sign: 1n },
};

export interface MatchedStockEntry {
  entry: StockPeriodEntryInput;
  /** Số lượng đã đổi dấu khớp đúng cột đang xem (ví dụ cột Xuất là số dương). */
  displayQuantity: bigint;
  /** Giá trị đã đổi dấu khớp đúng cột đang xem. */
  displayValue: bigint;
}

/** Lọc đúng các bút toán đã cộng nên một ô (cột) của dòng (kho × vật tư) trong báo cáo tồn kho kỳ. */
export function filterEntriesForStockColumn(
  entries: readonly StockPeriodEntryInput[],
  fromDate: string,
  toDate: string,
  column: string,
): MatchedStockEntry[] | null {
  const spec = COLUMN_TO_BUCKET[column];
  if (!spec) return null;

  const matched: MatchedStockEntry[] = [];
  for (const entry of entries) {
    let include = false;
    switch (spec.bucket) {
      case 'tonDau':
        include = entry.date < fromDate;
        break;
      case 'tonCuoi':
        include = entry.date <= toDate;
        break;
      case 'nhap':
        include = entry.date >= fromDate && entry.date <= toDate && entry.voucherKind === 'PHIEU_NHAP';
        break;
      case 'xuat':
        include = entry.date >= fromDate && entry.date <= toDate && entry.voucherKind === 'PHIEU_XUAT';
        break;
      case 'hoan':
        include = entry.date >= fromDate && entry.date <= toDate && entry.voucherKind === 'PHIEU_HOAN';
        break;
      case 'dieuChuyenDen':
        include = entry.date >= fromDate && entry.date <= toDate && entry.voucherKind === 'DIEU_CHUYEN' && entry.quantity >= 0n;
        break;
      case 'dieuChuyenDi':
        include = entry.date >= fromDate && entry.date <= toDate && entry.voucherKind === 'DIEU_CHUYEN' && entry.quantity < 0n;
        break;
      case 'dieuChinhKiemKe':
        include =
          entry.date >= fromDate &&
          entry.date <= toDate &&
          (entry.voucherKind === 'KIEM_KE' || entry.voucherKind === 'DIEU_CHINH');
        break;
    }
    if (include) {
      matched.push({
        entry,
        displayQuantity: entry.quantity * spec.sign,
        displayValue: entry.value * spec.sign,
      });
    }
  }
  return matched;
}
