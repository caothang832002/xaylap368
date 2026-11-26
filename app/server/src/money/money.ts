// docs/40 mục 4.2 — Tiền.
// - Tiền là số nguyên đồng kiểu bigint (PostgreSQL BigInt). Không dùng number, không dùng số thực.
// - Tỷ lệ là số nguyên phần vạn (10% = 1000).
// - Khối lượng là số thập phân cố định 4 chữ số lẻ, lưu dạng bigint đã nhân 10.000.
// - Phép tính có tỷ lệ hoặc khối lượng: nhân trước, chia sau, làm tròn MỘT lần ở bước cuối,
//   qua hàm chuẩn duy nhất roundMoney().
// - Thứ tự làm tròn:
//   * Thành tiền BOQ: tính và làm tròn theo TỪNG DÒNG (lineAmount), rồi cộng các dòng.
//   * Giữ lại, thu hồi tạm ứng, chia liên danh: tính trên TỔNG rồi làm tròn một lần (applyRate, allocate).
// - Chia một số tiền cho nhiều phần: phần lẻ do làm tròn dồn vào MỘT dòng chỉ định, để tổng các phần
//   luôn bằng số gốc (allocate).

export type Money = bigint;

export const RATE_SCALE = 10_000n; // phần vạn
export const QUANTITY_SCALE = 10_000n; // 4 chữ số lẻ
export const QUANTITY_DECIMALS = 4;

/** Cách làm tròn, cấu hình theo hợp đồng. Mặc định: làm tròn đến đồng, nửa lên (HALF_UP). */
export type RoundingMode = 'HALF_UP' | 'DOWN' | 'UP';

export interface RoundingRule {
  mode: RoundingMode;
  /** Làm tròn đến bội của `unit` đồng (1, 10, 100, 1000…). */
  unit: bigint;
}

export const DEFAULT_ROUNDING: RoundingRule = { mode: 'HALF_UP', unit: 1n };

function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/**
 * HÀM LÀM TRÒN CHUẨN DUY NHẤT: trả về numerator / denominator làm tròn đến bội của rule.unit đồng.
 * HALF_UP làm tròn nửa ra xa số 0 (đối xứng cho số âm); DOWN cắt về phía 0; UP ra xa số 0.
 */
export function roundMoney(numerator: bigint, denominator: bigint, rule: RoundingRule = DEFAULT_ROUNDING): Money {
  if (denominator === 0n) throw new RangeError('Chia cho 0 khi tính tiền.');
  if (rule.unit <= 0n) throw new RangeError('Đơn vị làm tròn phải lớn hơn 0.');
  const negative = numerator < 0n !== denominator < 0n && numerator !== 0n;
  const n = abs(numerator);
  const d = abs(denominator) * rule.unit;
  let q = n / d;
  const r = n % d;
  if (r !== 0n) {
    if (rule.mode === 'UP' || (rule.mode === 'HALF_UP' && 2n * r >= d)) q += 1n;
  }
  const result = q * rule.unit;
  return negative ? -result : result;
}

/** Số tiền × tỷ lệ phần vạn, làm tròn một lần. */
export function applyRate(base: Money, rateBp: number | bigint, rule: RoundingRule = DEFAULT_ROUNDING): Money {
  return roundMoney(base * BigInt(rateBp), RATE_SCALE, rule);
}

/** Thành tiền một dòng BOQ = khối lượng × đơn giá, làm tròn theo dòng. */
export function lineAmount(quantity: bigint, unitPrice: Money, rule: RoundingRule = DEFAULT_ROUNDING): Money {
  return roundMoney(quantity * unitPrice, QUANTITY_SCALE, rule);
}

export function sumMoney(values: Iterable<Money>): Money {
  let total = 0n;
  for (const v of values) total += v;
  return total;
}

/** Các phần thường trong phép chia làm tròn xuống, để toàn bộ phần lẻ dồn vào dòng chỉ định. */
export const ALLOCATION_ROUNDING: RoundingRule = { mode: 'DOWN', unit: 1n };

/**
 * Chia `total` theo trọng số `weights` (bigint, ví dụ giá trị phần việc từng thành viên).
 * Mọi phần trừ `remainderIndex` làm tròn bằng roundMoney (mặc định làm tròn xuống đến đồng);
 * phần lẻ dồn vào phần `remainderIndex`, nên tổng các phần luôn đúng bằng `total`.
 */
export function allocate(
  total: Money,
  weights: readonly bigint[],
  remainderIndex: number,
  rule: RoundingRule = ALLOCATION_ROUNDING,
): Money[] {
  if (weights.length === 0) throw new RangeError('Cần ít nhất một phần để chia.');
  if (remainderIndex < 0 || remainderIndex >= weights.length) throw new RangeError('Dòng nhận phần lẻ không hợp lệ.');
  if (weights.some((w) => w < 0n)) throw new RangeError('Trọng số không được âm.');
  const weightSum = sumMoney(weights);
  if (weightSum === 0n) throw new RangeError('Tổng trọng số phải lớn hơn 0.');
  const shares = weights.map((w, i) => (i === remainderIndex ? 0n : roundMoney(total * w, weightSum, rule)));
  shares[remainderIndex] = total - sumMoney(shares);
  return shares;
}

/** Chia đều `total` thành `parts` phần, phần lẻ dồn vào phần `remainderIndex` (mặc định phần cuối). */
export function splitEvenly(total: Money, parts: number, remainderIndex = parts - 1): Money[] {
  return allocate(total, Array.from({ length: parts }, () => 1n), remainderIndex);
}

// ---------------------------------------------------------------------------
// Khối lượng: số thập phân cố định, không qua số thực.
// ---------------------------------------------------------------------------

const DECIMAL_PATTERN = /^(-?)(\d+)(?:[.,](\d+))?$/;

/**
 * Chuỗi thập phân → khối lượng (bigint × 10.000). Quá 4 chữ số lẻ thì làm tròn nửa lên
 * (khối lượng không phải tiền; ghi rõ để người nhập biết).
 */
export function parseQuantity(text: string): bigint | null {
  const match = DECIMAL_PATTERN.exec(text.trim());
  if (!match) return null;
  const [, sign, intPart, fracRaw = ''] = match;
  const frac = fracRaw.padEnd(QUANTITY_DECIMALS + 1, '0');
  let scaled = BigInt(intPart) * QUANTITY_SCALE + BigInt(frac.slice(0, QUANTITY_DECIMALS));
  if (Number(frac[QUANTITY_DECIMALS]) >= 5) scaled += 1n;
  return sign === '-' ? -scaled : scaled;
}

/** Khối lượng (bigint × 10.000) → chuỗi "123.4560" để lưu vào cột Decimal. */
export function formatQuantity(scaled: bigint): string {
  const negative = scaled < 0n;
  const a = abs(scaled);
  const intPart = a / QUANTITY_SCALE;
  const frac = (a % QUANTITY_SCALE).toString().padStart(QUANTITY_DECIMALS, '0');
  return `${negative ? '-' : ''}${intPart}.${frac}`;
}

/** Chuỗi số nguyên đồng → bigint. Nhận dấu chấm, phẩy, khoảng trắng phân cách hàng nghìn kiểu Việt Nam. */
export function parseMoneyText(text: string): Money | null {
  const cleaned = text.trim().replace(/[\s.]/g, '').replace(/đ$/i, '');
  if (!/^-?\d+$/.test(cleaned)) return null;
  return BigInt(cleaned);
}

export function roundingRuleOf(contract: { roundingMode: RoundingMode; roundingUnit: bigint }): RoundingRule {
  return { mode: contract.roundingMode, unit: contract.roundingUnit };
}
