// M21-3 (docs/54 mục 4.2, 4.10; kiểm thử M21 số 3, 4, 5): phần tính thuần của sản lượng thực hiện theo ba thước đo.
// - KHÔNG có công thức mới ngoài phép nhân khối lượng × đơn giá (đã làm ở phân hệ gốc): mỗi "dữ kiện" (OutputFact) là một khoản tiền
//   lấy đúng từ nơi đã tính nó — dòng nhật ký đã xác nhận (lineAmount của M2/M3), dòng sự kiện nghiệm thu M3, dòng kỳ thanh toán chốt M4.
// - Phần của 368 (hàm chia liên danh có sẵn `ownShare`) áp cho TỪNG Ô (hợp đồng × thước đo × tháng, hoặc hợp đồng × hạng mục) rồi mới
//   cộng, để tháng → quý → năm cộng khớp. Hợp đồng không liên danh: bằng toàn bộ, không có làm tròn nào.
// - % hoàn thành = thực hiện ÷ kế hoạch theo phần vạn, làm tròn một lần (nửa lên); kế hoạch bằng 0 thì không có %.
import { roundMoney, type Money } from '../money/money.js';

export const ACTUAL_MEASURES = ['NHAT_KY', 'NGHIEM_THU', 'THANH_TOAN_CHOT'] as const;
export type ActualMeasure = (typeof ACTUAL_MEASURES)[number];

/** Một khoản sản lượng thực hiện (tiền theo đơn giá hợp đồng nhận thầu, CHƯA chia liên danh). */
export interface OutputFact {
  measure: ActualMeasure;
  contractId: string;
  /** Ngày tính vào kỳ (YYYY-MM-DD): ngày nhật ký, ngày nghiệm thu, ngày chốt kỳ thanh toán (giờ Việt Nam). */
  date: string;
  /** Bản ghi gốc: nhật ký, biên bản nghiệm thu, kỳ thanh toán. */
  sourceId: string;
  wbsNodeId: string | null;
  boqLineKey: string | null;
  amount: Money;
  /**
   * M25-2b: khối lượng (× 10.000, như parseQuantity) của chính dòng đã cho ra `amount` — dòng nhật ký, dòng sự kiện nghiệm thu, dòng kỳ
   * thanh toán theo khối lượng. null khi không có khối lượng: phần "chung" (phát sinh, điều chỉnh giá, phần chênh không chia được theo
   * dòng) và dòng thanh toán theo tỷ lệ % (TY_LE). Khối lượng KHÔNG chia liên danh (là khối lượng thực của dòng BOQ; chỉ tiền mới chia).
   */
  quantity: bigint | null;
}

export type MeasureValues = Record<ActualMeasure, Money>;

export const zeroValues = (): MeasureValues => ({ NHAT_KY: 0n, NGHIEM_THU: 0n, THANH_TOAN_CHOT: 0n });

export function yearMonthOf(iso: string): { year: number; month: number } {
  return { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) };
}

/** % hoàn thành theo phần vạn (10.000 = 100%), làm tròn một lần nửa lên; kế hoạch không dương thì null. */
export function completionBp(actual: Money, plan: Money): number | null {
  if (plan <= 0n) return null;
  return Number(roundMoney(actual * 10_000n, plan, { mode: 'HALF_UP', unit: 1n }));
}

/** Sản lượng tháng dưới ngưỡng nhắc: kế hoạch tháng dương và thực hiện < ngưỡng (phần vạn) × kế hoạch. */
export function belowMonthlyThreshold(actual: Money, plan: Money, thresholdBp: number): boolean {
  return plan > 0n && actual * 10_000n < plan * BigInt(thresholdBp);
}

/**
 * Cộng dữ kiện của MỘT hợp đồng theo tháng của năm `year` cho từng thước đo, rồi lấy phần 368 của từng ô tháng.
 * `share` là hàm chia liên danh của hợp đồng đó.
 */
export function monthlyByMeasure(facts: readonly OutputFact[], year: number, share: (amount: Money) => Money): Map<number, MeasureValues> {
  const raw = new Map<number, MeasureValues>();
  for (const f of facts) {
    const ym = yearMonthOf(f.date);
    if (ym.year !== year) continue;
    const row = raw.get(ym.month) ?? zeroValues();
    row[f.measure] += f.amount;
    raw.set(ym.month, row);
  }
  for (const row of raw.values()) for (const m of ACTUAL_MEASURES) row[m] = share(row[m]);
  return raw;
}

/** Tổng phần 368 của các dữ kiện có ngày ≤ `toIso` (lũy kế từ đầu dự án), cộng theo từng tháng đã chia như monthlyByMeasure. */
export function cumulativeByMeasure(facts: readonly OutputFact[], toIso: string, share: (amount: Money) => Money): MeasureValues {
  const byMonth = new Map<string, MeasureValues>();
  for (const f of facts) {
    if (f.date > toIso) continue;
    const key = f.date.slice(0, 7);
    const row = byMonth.get(key) ?? zeroValues();
    row[f.measure] += f.amount;
    byMonth.set(key, row);
  }
  const total = zeroValues();
  for (const row of byMonth.values()) for (const m of ACTUAL_MEASURES) total[m] += share(row[m]);
  return total;
}

/** Nhóm dữ kiện theo khóa (hạng mục, dòng BOQ) trong khoảng ngày [fromIso, toIso], rồi lấy phần 368 của từng ô. */
export function groupedByMeasure(facts: readonly OutputFact[], fromIso: string, toIso: string, keyOf: (f: OutputFact) => string, share: (amount: Money) => Money): Map<string, MeasureValues> {
  const raw = new Map<string, MeasureValues>();
  for (const f of facts) {
    if (f.date < fromIso || f.date > toIso) continue;
    const key = keyOf(f);
    const row = raw.get(key) ?? zeroValues();
    row[f.measure] += f.amount;
    raw.set(key, row);
  }
  for (const row of raw.values()) for (const m of ACTUAL_MEASURES) row[m] = share(row[m]);
  return raw;
}

/** Khối lượng theo ba thước đo (× 10.000). */
export type MeasureQuantities = Record<ActualMeasure, bigint>;

/**
 * M25-2b (docs/58 mục B.4 số 2): cộng KHỐI LƯỢNG của dữ kiện theo khóa trong khoảng ngày [fromIso, toIso]. Chỉ cộng dữ kiện có khối
 * lượng; không chia liên danh. Bên gọi chỉ dùng cho khóa dòng BOQ (hạng mục gồm nhiều đơn vị khác nhau nên không cộng khối lượng).
 */
export function groupedQuantityByMeasure(facts: readonly OutputFact[], fromIso: string, toIso: string, keyOf: (f: OutputFact) => string): Map<string, MeasureQuantities> {
  const out = new Map<string, MeasureQuantities>();
  for (const f of facts) {
    if (f.quantity === null || f.date < fromIso || f.date > toIso) continue;
    const key = keyOf(f);
    const row = out.get(key) ?? { NHAT_KY: 0n, NGHIEM_THU: 0n, THANH_TOAN_CHOT: 0n };
    row[f.measure] += f.quantity;
    out.set(key, row);
  }
  return out;
}

export function addValues(into: MeasureValues, add: MeasureValues): MeasureValues {
  for (const m of ACTUAL_MEASURES) into[m] += add[m];
  return into;
}

/** Ngày cuối của tháng (YYYY-MM-DD). */
export function lastIsoOfMonth(year: number, month: number): string {
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

/**
 * Tháng cuối được tính vào "lũy kế": năm đã qua → 12; năm hiện tại → tháng hiện tại; năm sau → 0 (chưa có tháng nào).
 */
export function cutoffMonth(year: number, todayIso: string): number {
  const now = yearMonthOf(todayIso);
  if (year < now.year) return 12;
  if (year > now.year) return 0;
  return now.month;
}
