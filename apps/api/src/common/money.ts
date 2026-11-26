/**
 * Tính tiền dùng chung cho toàn hệ thống (docs/40-dac-ta-M1-hop-dong.md, mục 4.2).
 *
 * Quy ước:
 * - Tiền là số nguyên đồng, kiểu `bigint`. Không dùng `number` cho tiền.
 * - Tỷ lệ là số nguyên phần vạn: 10% = 1000, 2,5% = 250.
 * - Nhân trước, chia sau, làm tròn MỘT lần ở bước cuối qua `divRound`.
 * - Cách làm tròn cấu hình theo hợp đồng; mặc định `HALF_UP` (nửa lên) đến đồng.
 */

export type Money = bigint;
/** Tỷ lệ phần vạn. 10000 = 100%. */
export type BasisPoints = number;

export const BASIS_POINTS_DENOMINATOR = 10_000n;

export type RoundingMode = 'HALF_UP' | 'DOWN' | 'UP';

/** Làm tròn mặc định nếu hợp đồng không ghi khác. */
export const DEFAULT_ROUNDING: RoundingMode = 'HALF_UP';

function assertBasisPoints(rate: BasisPoints): void {
  if (!Number.isInteger(rate)) {
    throw new Error(`Tỷ lệ phải là số nguyên phần vạn, nhận được: ${rate}`);
  }
}

/**
 * Chia hai số nguyên và làm tròn theo chế độ chỉ định.
 * "Nửa lên" làm tròn ra xa số 0 khi phần dư đúng bằng một nửa (−2,5 → −3), để số âm và dương đối xứng.
 */
export function divRound(numerator: bigint, denominator: bigint, mode: RoundingMode = DEFAULT_ROUNDING): bigint {
  if (denominator === 0n) throw new Error('Không chia được cho 0');
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const quotient = abs / denominator;
  const remainder = abs % denominator;
  let result = quotient;
  if (remainder !== 0n) {
    if (mode === 'UP') result = quotient + 1n;
    else if (mode === 'HALF_UP' && remainder * 2n >= denominator) result = quotient + 1n;
  }
  return negative ? -result : result;
}

/** Số tiền × tỷ lệ phần vạn, làm tròn một lần. Ví dụ: applyRate(1_000_000n, 1000) = 100_000n (10%). */
export function applyRate(amount: Money, rate: BasisPoints, mode: RoundingMode = DEFAULT_ROUNDING): Money {
  assertBasisPoints(rate);
  return divRound(amount * BigInt(rate), BASIS_POINTS_DENOMINATOR, mode);
}

/**
 * Thành tiền một dòng BOQ = khối lượng × đơn giá.
 * Khối lượng có phần thập phân nên truyền dạng số nguyên kèm số chữ số thập phân:
 * 12,345 m3 → quantityScaled = 12345n, quantityScale = 3.
 * Làm tròn theo từng dòng (mục 4.2), sau đó mới cộng các dòng.
 */
export function lineAmount(
  quantityScaled: bigint,
  quantityScale: number,
  unitPrice: Money,
  mode: RoundingMode = DEFAULT_ROUNDING,
): Money {
  if (!Number.isInteger(quantityScale) || quantityScale < 0 || quantityScale > 6) {
    throw new Error(`Số chữ số thập phân của khối lượng không hợp lệ: ${quantityScale}`);
  }
  return divRound(quantityScaled * unitPrice, 10n ** BigInt(quantityScale), mode);
}

export function sumMoney(values: readonly Money[]): Money {
  return values.reduce((acc, v) => acc + v, 0n);
}

/**
 * Chia một số tiền theo trọng số (ví dụ phần việc của các thành viên liên danh).
 * Mỗi phần làm tròn xuống; phần lẻ còn lại dồn vào dòng chỉ định `remainderIndex`,
 * để tổng các phần luôn đúng bằng số gốc (mục 4.2).
 */
export function allocate(amount: Money, weights: readonly bigint[], remainderIndex = 0): Money[] {
  if (weights.length === 0) throw new Error('Cần ít nhất một phần để chia');
  if (weights.some((w) => w < 0n)) throw new Error('Trọng số không được âm');
  if (remainderIndex < 0 || remainderIndex >= weights.length) throw new Error('Dòng nhận phần lẻ không hợp lệ');
  const total = sumMoney(weights);
  if (total === 0n) throw new Error('Tổng trọng số bằng 0');
  const parts = weights.map((w) => divRound(amount * w, total, 'DOWN'));
  parts[remainderIndex] += amount - sumMoney(parts);
  return parts;
}

/** Hiển thị kiểu Việt Nam: 1.234.567.890 đ */
export function formatVnd(amount: Money): string {
  const negative = amount < 0n;
  const digits = (negative ? -amount : amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}${digits} đ`;
}
