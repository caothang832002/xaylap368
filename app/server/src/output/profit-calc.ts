// M21-4 (docs/54 mục 3.3, 4.3; kiểm thử M21 số 6, 7): phần tính thuần của hiệu quả kinh doanh dự án.
// - Đây là SỐ QUẢN TRỊ nội bộ, không phải số kế toán (PL-64, CHUA-DOI-CHIEU). Không có quy tắc pháp lý chặn.
// - Tiền là số nguyên đồng (bigint). Chỉ có ba phép chia, mỗi phép làm tròn MỘT lần, nửa lên đến đồng (`roundMoney` của module tiền):
//   tách thuế GTGT (mỗi kỳ tháng × mỗi hợp đồng một lần), tỷ suất lãi gộp (phần vạn), chia doanh thu tháng của hợp đồng về các hạng mục
//   theo tỷ trọng giá trị dòng BOQ (`allocate`, phần lẻ dồn vào hạng mục lớn nhất — để tổng các hạng mục luôn bằng tổng dự án).
import { allocate, roundMoney, type Money } from '../money/money.js';
import type { ActualMeasure } from './output-actual-calc.js';
import type { RevenueBasis } from './output-config.js';

/** Cơ sở doanh thu (cấu hình `sanLuong.coSoDoanhThu`) → thước đo sản lượng của M21-3. */
export const BASIS_MEASURE: Record<RevenueBasis, ActualMeasure> = { NGHIEM_THU: 'NGHIEM_THU', THANH_TOAN_CHOT: 'THANH_TOAN_CHOT', NHAT_KY_XAC_NHAN: 'NHAT_KY' };

export const BASIS_LABELS: Record<RevenueBasis, string> = {
  NGHIEM_THU: 'theo giá trị nghiệm thu đã ký',
  THANH_TOAN_CHOT: 'theo kỳ thanh toán đã chốt',
  NHAT_KY_XAC_NHAN: 'theo sản lượng nhật ký đã xác nhận',
};

/** Nhãn cố định trên mọi màn hình hiệu quả (docs/54 mục 4.11, PL-64). */
export const MANAGEMENT_FIGURES_LABEL = 'Số quản trị, không phải số kế toán';
export const VAT_NOT_SPLIT_LABEL = 'chưa tách thuế GTGT — không so được trực tiếp với chi phí trước thuế';

/** Quy tắc làm tròn của phép tách thuế và tỷ suất: nửa lên đến đồng (docs/54 mục 4.3, ghi rõ ở đây). */
const HALF_UP_DONG = { mode: 'HALF_UP' as const, unit: 1n };

export interface VatSetting {
  /** Thuế suất (phần vạn); null = kế toán chưa nhập. */
  vatRateBp: number | null;
  /** Đơn giá hợp đồng đã gồm thuế GTGT. */
  priceIncludesVat: boolean;
}

/**
 * Doanh thu trước thuế của một khoản (một tháng của một hợp đồng): chưa nhập thuế suất thì giữ nguyên và báo "chưa tách"; đơn giá chưa
 * gồm thuế thì giữ nguyên (đã là trước thuế); đơn giá đã gồm thuế thì = giá trị × 10.000 ÷ (10.000 + thuế suất), làm tròn một lần.
 */
export function splitVat(gross: Money, setting: VatSetting): { net: Money; split: boolean } {
  if (setting.vatRateBp === null) return { net: gross, split: false };
  if (!setting.priceIncludesVat) return { net: gross, split: true };
  return { net: roundMoney(gross * 10_000n, BigInt(10_000 + setting.vatRateBp), HALF_UP_DONG), split: true };
}

/** Tỷ suất lãi gộp = lãi gộp ÷ doanh thu, phần vạn, làm tròn một lần nửa lên; doanh thu bằng 0 thì để trống. */
export function marginBp(profit: Money, revenue: Money): number | null {
  if (revenue === 0n) return null;
  return Number(roundMoney(profit * 10_000n, revenue, HALF_UP_DONG));
}

/**
 * Chia một số tiền về các khóa theo trọng số dương (giá trị dòng BOQ trước khi chia liên danh, tách thuế). Không có trọng số dương nào
 * thì cả số vào khóa `fallback` ("chung toàn dự án"). Tổng các phần luôn bằng đúng số tiền.
 */
export function spreadByWeights(total: Money, weights: ReadonlyMap<string, Money>, fallback = ''): Map<string, Money> {
  const keys = [...weights.entries()].filter(([, w]) => w > 0n);
  if (total === 0n) return new Map();
  if (!keys.length) return new Map([[fallback, total]]);
  let largest = 0;
  keys.forEach(([, w], i) => {
    if (w > keys[largest]![1]) largest = i;
  });
  const parts = allocate(total, keys.map(([, w]) => w), largest);
  return new Map(keys.map(([k], i) => [k, parts[i]!]));
}

/** Một ô của tháng: hạng mục (null = chung toàn dự án) × khoản mục chi phí (null = dòng doanh thu). */
export interface ProfitCell {
  wbsNodeId: string | null;
  costCodeId: string | null;
  amount: Money;
}

/** Số của một tháng của dự án (tính trực tiếp hoặc đọc từ bản chốt). */
export interface MonthFigures {
  /** YYYY-MM */
  month: string;
  /** Sản lượng theo nhật ký đã xác nhận, phần 368, theo đơn giá hợp đồng (cột luôn hiện cạnh doanh thu). */
  outputDiary: Money;
  /** Doanh thu phần 368 theo cơ sở (sau tách thuế nếu có). */
  revenue: Money;
  /** Có hợp đồng có doanh thu trong tháng mà chưa tách thuế. */
  vatNotSplit: boolean;
  cells: ProfitCell[];
}

export const emptyMonth = (month: string): MonthFigures => ({ month, outputDiary: 0n, revenue: 0n, vatNotSplit: false, cells: [] });

export const costOf = (m: MonthFigures): Money => m.cells.reduce((s, c) => (c.costCodeId ? s + c.amount : s), 0n);

/** Cộng các ô cùng (hạng mục, khoản mục), bỏ ô bằng 0. */
export function mergeCells(cells: readonly ProfitCell[]): ProfitCell[] {
  const map = new Map<string, ProfitCell>();
  for (const c of cells) {
    const key = `${c.wbsNodeId ?? ''}|${c.costCodeId ?? ''}`;
    const row = map.get(key) ?? { wbsNodeId: c.wbsNodeId, costCodeId: c.costCodeId, amount: 0n };
    row.amount += c.amount;
    map.set(key, row);
  }
  return [...map.values()].filter((c) => c.amount !== 0n);
}

/** Số gốc đã đổi sau khi chốt: so doanh thu, chi phí, sản lượng nhật ký và từng ô. */
export function figuresDiffer(a: MonthFigures, b: MonthFigures): boolean {
  if (a.revenue !== b.revenue || a.outputDiary !== b.outputDiary || costOf(a) !== costOf(b)) return true;
  const key = (c: ProfitCell) => `${c.wbsNodeId ?? ''}|${c.costCodeId ?? ''}|${c.amount}`;
  const left = mergeCells(a.cells).map(key).sort();
  const right = mergeCells(b.cells).map(key).sort();
  return left.length !== right.length || left.some((k, i) => k !== right[i]);
}

/** Lãi và tỷ suất của một cặp doanh thu – chi phí. */
export function profitOf(revenue: Money, cost: Money): { laiGop: Money; tySuatLaiGopPhanVan: number | null } {
  const laiGop = revenue - cost;
  return { laiGop, tySuatLaiGopPhanVan: marginBp(laiGop, revenue) };
}
