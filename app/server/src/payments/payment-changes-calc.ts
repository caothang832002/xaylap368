// M11-4 (docs/47 mục 4.5; PL-25, PL-26 — CHUA-DOI-CHIEU; TC-PL-018): hàm thuần nối thay đổi hợp đồng sang kỳ thanh toán.
// Tiền là số nguyên đồng (bigint); khối lượng là số nguyên × 10.000. Không qua số thực. Làm tròn bằng quy tắc GHI TRONG HỢP ĐỒNG.
// Không có công thức điều chỉnh giá theo chỉ số ở đây (chờ văn bản gốc, Issue #35): chỉ áp đơn giá điều chỉnh ĐÃ được chấp thuận.
import { allocate, lineAmount, QUANTITY_SCALE, type Money, type RoundingRule } from '../money/money.js';

/**
 * PL-26 (docs/47 mục 4.5): phần chênh của một dòng kỳ theo khối lượng = (đơn giá điều chỉnh − đơn giá hợp đồng) × khối lượng kỳ này,
 * làm tròn THEO DÒNG bằng quy tắc làm tròn của hợp đồng. Có thể âm (điều chỉnh giảm).
 */
export function priceDifference(quantity: bigint, baseUnitPrice: Money, adjustedUnitPrice: Money, rule: RoundingRule): Money {
  return lineAmount(quantity, adjustedUnitPrice - baseUnitPrice, rule);
}

const dayOf = (date: Date) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());

/** Đơn giá điều chỉnh áp cho kỳ có NGÀY CUỐI KỲ nằm trong khoảng [từ ngày, đến ngày] (tính cả hai đầu). */
export function coversPeriodEnd(range: { fromDate: Date; toDate: Date }, periodEnd: Date): boolean {
  return dayOf(range.fromDate) <= dayOf(periodEnd) && dayOf(periodEnd) <= dayOf(range.toDate);
}

/** Hai khoảng ngày giao nhau (tính cả hai đầu). */
export function rangesOverlap(a: { fromDate: Date; toDate: Date }, b: { fromDate: Date; toDate: Date }): boolean {
  return dayOf(a.fromDate) <= dayOf(b.toDate) && dayOf(b.fromDate) <= dayOf(a.toDate);
}

export interface ApprovedVariationLine {
  /** Khóa dòng BOQ nhận phần đã trả khi phụ lục có hiệu lực: khóa dòng mới sinh ra, hoặc khóa dòng có sẵn. */
  targetKey: string | null;
  approvedAmount: Money;
  unitPrice: Money;
}

export interface PaidShare {
  lineKey: string;
  amount: Money;
  /** Khối lượng tương đương của số tiền đã trả (× 10.000) — để giới hạn khối lượng còn được thanh toán của dòng. */
  quantity: bigint;
}

/**
 * Không thanh toán hai lần (docs/47 mục 4.5, kiểm thử 5): số tiền phát sinh đã trả TRƯỚC phụ lục được chia cho các dòng của thay
 * đổi theo tỷ trọng thành tiền chấp thuận; các phần làm tròn xuống đến đồng, phần lẻ dồn vào dòng có thành tiền chấp thuận lớn nhất,
 * nên tổng các phần luôn đúng bằng số đã trả đến từng đồng. Dòng có thành tiền chấp thuận không dương (dòng giảm, dòng không được
 * chấp thuận) không nhận phần nào. Khối lượng tương đương = số tiền ÷ đơn giá, làm tròn gần nhất đến 4 chữ số lẻ.
 */
export function allocatePaidVariation(paid: Money, lines: readonly ApprovedVariationLine[]): PaidShare[] {
  const positive = lines.filter((l) => l.targetKey && l.approvedAmount > 0n);
  if (paid === 0n || !positive.length) return [];
  let largest = 0;
  positive.forEach((l, i) => {
    if (l.approvedAmount > positive[largest].approvedAmount) largest = i;
  });
  const shares = allocate(paid, positive.map((l) => l.approvedAmount), largest);
  return positive.map((l, i) => ({ lineKey: l.targetKey!, amount: shares[i], quantity: quantityOfAmount(shares[i], l.unitPrice) }));
}

/** Khối lượng (× 10.000) tương đương một số tiền theo đơn giá, làm tròn gần nhất; đơn giá không dương thì 0. */
export function quantityOfAmount(amount: Money, unitPrice: Money): bigint {
  if (unitPrice <= 0n || amount <= 0n) return 0n;
  return (amount * QUANTITY_SCALE * 2n + unitPrice) / (unitPrice * 2n);
}

/**
 * TC-PL-018 (PL-25, docs/47 mục 4.5): kiểm tra một khoản phát sinh đưa vào kỳ trước khi có phụ lục. Trả về lỗi (tiếng Việt), rỗng = được.
 * - Chỉ thay đổi loại phát sinh ĐÃ được chấp thuận (toàn bộ hoặc một phần) và chưa vào phụ lục.
 * - Tổng đưa vào các kỳ (không tính kỳ đã hủy) không vượt giá trị chấp thuận.
 */
export function checkVariationPayment(input: { number: string; kind: string; status: string; approvedAmount: Money | null; inOtherPeriods: Money; amount: Money }): string[] {
  const label = `Thay đổi ${input.number}`;
  if (input.kind !== 'PHAT_SINH') return [`${label}: chỉ thay đổi loại phát sinh mới đưa vào mục phát sinh của kỳ.`];
  if (input.status === 'DA_VAO_PHU_LUC') return [`${label} đã vào phụ lục: thanh toán theo dòng BOQ của phụ lục, không đưa vào kỳ theo đường trước phụ lục nữa.`];
  if (input.status !== 'CHAP_THUAN' && input.status !== 'CHAP_THUAN_MOT_PHAN') return [`${label} chưa được chấp thuận nên chưa đưa vào giá trị đề nghị của kỳ thanh toán (TC-PL-018).`];
  const approved = input.approvedAmount ?? 0n;
  if (approved <= 0n) return [`${label}: giá trị chấp thuận không dương nên không thanh toán trước phụ lục được; hãy đưa vào phụ lục.`];
  if (input.amount <= 0n) return [`${label}: số tiền đưa vào kỳ phải lớn hơn 0.`];
  if (input.inOtherPeriods + input.amount > approved) return [`${label}: tổng đưa vào các kỳ ${(input.inOtherPeriods + input.amount).toString()} đồng vượt giá trị chấp thuận ${approved.toString()} đồng.`];
  return [];
}
