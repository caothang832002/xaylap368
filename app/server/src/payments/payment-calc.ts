// M4-1 (docs/43 mục 2, 3; PL-03 chưa đối chiếu bản gốc): hàm thuần cho kỳ thanh toán — dòng kỳ theo loại giá, lũy kế.
// Tiền là số nguyên đồng (bigint); khối lượng là số nguyên × 10.000; tỷ lệ là số nguyên phần vạn. Không qua số thực.
// Làm tròn: dùng module tiền của M1 (docs/40 mục 4.2) với quy tắc làm tròn GHI TRONG HỢP ĐỒNG (roundingMode, roundingUnit):
// - dòng theo khối lượng: thành tiền kỳ này = khối lượng kỳ này × đơn giá, làm tròn theo TỪNG DÒNG rồi mới cộng;
// - dòng trọn gói: giá trị lũy kế = giá trị dòng × tỷ lệ lũy kế, làm tròn MỘT lần trên lũy kế; kỳ này = lũy kế − đã tính các
//   kỳ trước, nên cộng các kỳ luôn đúng bằng lũy kế và ở 100% đúng bằng giá trị dòng đến từng đồng.
import { applyRate, formatQuantity, lineAmount, type RoundingRule } from '../money/money.js';

export type PriceType = 'TRON_GOI' | 'DON_GIA_CO_DINH' | 'DON_GIA_DIEU_CHINH' | 'THEO_THOI_GIAN';
export type LineBasis = 'KHOI_LUONG' | 'TY_LE';

/** PL-03 (TC-PL-009): phần trọn gói thanh toán theo tỷ lệ hoàn thành, không đòi khối lượng chi tiết. */
export function basisOf(priceType: PriceType): LineBasis {
  return priceType === 'TRON_GOI' ? 'TY_LE' : 'KHOI_LUONG';
}

export interface BoqForPayment {
  lineKey: string;
  priceType: PriceType;
  description: string;
  /** Khối lượng hợp đồng (× 10.000). */
  quantity: bigint;
  unitPrice: bigint;
  /** Giá trị dòng theo hợp đồng (thành tiền BOQ). */
  lineValue: bigint;
}

/** Phần đã tính ở MỘT kỳ trước cho một dòng BOQ. */
export interface PriorLine {
  lineKey: string;
  periodNo: number;
  quantity: bigint;
  percentBp: number | null;
  amount: bigint;
  /** M11-4 (docs/47 mục 4.5): phần phát sinh đã trả TRƯỚC phụ lục, nay tính vào lũy kế của dòng BOQ (không phải dòng kỳ thật). */
  prepaid?: boolean;
}

export interface PreviousTotal {
  quantity: bigint;
  /** Tỷ lệ lũy kế của kỳ gần nhất có ghi dòng này (dòng trọn gói). */
  percentBp: number;
  amount: bigint;
  /** Trong `amount`, phần đã trả trước phụ lục (M11-4). Có phần này thì lũy kế thành tiền của dòng không được vượt giá trị dòng. */
  prepaidAmount?: bigint;
}

const NO_PREVIOUS: PreviousTotal = { quantity: 0n, percentBp: 0, amount: 0n };

/** Lũy kế các kỳ trước theo dòng BOQ. */
export function previousTotals(prior: readonly PriorLine[]): Map<string, PreviousTotal> {
  const totals = new Map<string, PreviousTotal & { lastPeriod: number }>();
  for (const p of prior) {
    const t = totals.get(p.lineKey) ?? { ...NO_PREVIOUS, lastPeriod: -1 };
    t.quantity += p.quantity;
    t.amount += p.amount;
    if (p.prepaid) t.prepaidAmount = (t.prepaidAmount ?? 0n) + p.amount;
    if (p.percentBp !== null && p.periodNo > t.lastPeriod) {
      t.percentBp = p.percentBp;
      t.lastPeriod = p.periodNo;
    }
    totals.set(p.lineKey, t);
  }
  return totals;
}

export interface LineInput {
  lineKey: string;
  /** Khối lượng kỳ này (× 10.000) — dòng theo khối lượng. */
  quantity?: bigint | null;
  /** Tỷ lệ hoàn thành lũy kế đến hết kỳ này, phần vạn — dòng trọn gói. */
  percentBp?: number | null;
}

export interface ComputedLine {
  lineKey: string;
  basis: LineBasis;
  unitPrice: bigint;
  quantity: bigint;
  percentBp: number | null;
  amount: bigint;
}

export interface ComputeResult {
  lines: ComputedLine[];
  errors: string[];
}

/**
 * Tính các dòng KỲ NÀY từ dữ liệu nhập. Trả về lỗi (tiếng Việt) thay vì ném, để báo hết một lượt.
 * - Dòng theo khối lượng: khối lượng > 0; lũy kế thanh toán không vượt lũy kế đã nghiệm thu (docs/43 mục 3: khối lượng kỳ
 *   này mặc định = đã nghiệm thu chưa thanh toán, sửa được TRONG giới hạn đó — quy tắc nghiệp vụ, không phải ngưỡng pháp lý).
 * - Dòng trọn gói: chỉ nhập tỷ lệ lũy kế (0 < tỷ lệ ≤ 100%, lớn hơn kỳ trước); không nhận khối lượng chi tiết.
 */
export function computeLines(
  boq: readonly BoqForPayment[],
  previous: ReadonlyMap<string, PreviousTotal>,
  accepted: ReadonlyMap<string, bigint>,
  inputs: readonly LineInput[],
  rule: RoundingRule,
): ComputeResult {
  const byKey = new Map(boq.map((b) => [b.lineKey, b]));
  const seen = new Set<string>();
  const lines: ComputedLine[] = [];
  const errors: string[] = [];
  for (const input of inputs) {
    const line = byKey.get(input.lineKey);
    if (!line) {
      errors.push('Có dòng không thuộc phiên bản hợp đồng áp dụng cho kỳ này.');
      continue;
    }
    const name = `Dòng "${line.description}"`;
    if (seen.has(input.lineKey)) {
      errors.push(`${name}: mỗi dòng BOQ chỉ ghi một lần trong một kỳ.`);
      continue;
    }
    seen.add(input.lineKey);
    const prev = previous.get(input.lineKey) ?? NO_PREVIOUS;
    if (basisOf(line.priceType) === 'TY_LE') {
      if (input.quantity != null) {
        errors.push(`${name}: phần trọn gói thanh toán theo tỷ lệ hoàn thành, không nhập khối lượng chi tiết.`);
        continue;
      }
      const bp = input.percentBp;
      if (bp == null || !Number.isInteger(bp) || bp <= 0 || bp > 10_000) {
        errors.push(`${name}: tỷ lệ hoàn thành lũy kế phải lớn hơn 0 và không quá 100%.`);
        continue;
      }
      if (bp <= prev.percentBp) {
        errors.push(`${name}: tỷ lệ hoàn thành lũy kế ${formatBp(bp)} phải lớn hơn tỷ lệ đến hết kỳ trước ${formatBp(prev.percentBp)}.`);
        continue;
      }
      const cumulative = applyRate(line.lineValue, bp, rule);
      lines.push({ lineKey: line.lineKey, basis: 'TY_LE', unitPrice: line.unitPrice, quantity: 0n, percentBp: bp, amount: cumulative - prev.amount });
    } else {
      if (input.percentBp != null) {
        errors.push(`${name}: phần theo đơn giá thanh toán theo khối lượng, không nhập tỷ lệ.`);
        continue;
      }
      const quantity = input.quantity;
      if (quantity == null || quantity <= 0n) {
        errors.push(`${name}: khối lượng kỳ này phải lớn hơn 0.`);
        continue;
      }
      const limit = accepted.get(line.lineKey) ?? 0n;
      if (prev.quantity + quantity > limit) {
        errors.push(`${name}: lũy kế thanh toán ${formatQuantity(prev.quantity + quantity)} vượt lũy kế đã nghiệm thu ${formatQuantity(limit)}.`);
        continue;
      }
      // TC-PL-018 (M4-2): phần vượt khối lượng hợp đồng là phát sinh CHƯA được duyệt (chưa có phụ lục hiệu lực nâng khối lượng)
      // nên không được đưa vào giá trị đề nghị. Quy tắc nghiệp vụ của đặc tả docs/43, không phải quy tắc pháp lý CHAN.
      if (prev.quantity + quantity > line.quantity) {
        errors.push(`${name}: lũy kế thanh toán ${formatQuantity(prev.quantity + quantity)} vượt khối lượng hợp đồng ${formatQuantity(line.quantity)}; phần vượt là phát sinh chưa được duyệt nên chưa đưa vào giá trị đề nghị (cần phụ lục có hiệu lực).`);
        continue;
      }
      let amount = lineAmount(quantity, line.unitPrice, rule);
      // M11-4 (docs/47 mục 4.5, kiểm thử 5): dòng đã có phần trả trước phụ lục — số tiền đã trả quy ra khối lượng có thể lệch vài đồng do
      // làm tròn, nên chặn lũy kế thành tiền ở đúng giá trị dòng của hợp đồng: không thanh toán hai lần, đúng đến từng đồng.
      if ((prev.prepaidAmount ?? 0n) > 0n && prev.amount + amount > line.lineValue) amount = line.lineValue > prev.amount ? line.lineValue - prev.amount : 0n;
      lines.push({ lineKey: line.lineKey, basis: 'KHOI_LUONG', unitPrice: line.unitPrice, quantity, percentBp: null, amount });
    }
  }
  return { lines, errors };
}

/** Khối lượng được thanh toán lũy kế của một dòng: đã nghiệm thu, nhưng không quá khối lượng hợp đồng (TC-PL-018). */
export function payableLimit(line: BoqForPayment, accepted: ReadonlyMap<string, bigint>): bigint {
  const done = accepted.get(line.lineKey) ?? 0n;
  return done < line.quantity ? done : line.quantity;
}

/** Phần đã nghiệm thu vượt khối lượng hợp đồng: phát sinh chờ duyệt, chưa vào giá trị đề nghị (TC-PL-018). */
export function pendingVariationQuantity(line: BoqForPayment, accepted: ReadonlyMap<string, bigint>): bigint {
  const done = accepted.get(line.lineKey) ?? 0n;
  return done > line.quantity ? done - line.quantity : 0n;
}

/**
 * Mặc định khi lập kỳ: mỗi dòng theo khối lượng lấy phần ĐÃ NGHIỆM THU CHƯA THANH TOÁN, không quá khối lượng hợp đồng
 * (TC-PL-018). Dòng trọn gói để người lập nhập tỷ lệ.
 */
export function defaultInputs(boq: readonly BoqForPayment[], previous: ReadonlyMap<string, PreviousTotal>, accepted: ReadonlyMap<string, bigint>): LineInput[] {
  return boq
    .filter((b) => basisOf(b.priceType) === 'KHOI_LUONG')
    .map((b) => ({ lineKey: b.lineKey, quantity: payableLimit(b, accepted) - (previous.get(b.lineKey)?.quantity ?? 0n) }))
    .filter((l) => l.quantity > 0n);
}

/** Phần vạn → "12,5%". */
export function formatBp(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${whole},${frac}%` : `${whole}%`;
}
