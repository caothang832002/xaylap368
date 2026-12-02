// M25-3 (docs/58 mục B.5): hàm thuần cho bảng ghép nhận – giao (SubcontractLineMapping).
// - Hệ số quy đổi khối lượng là số nguyên × 10.000 (4 chữ số lẻ, > 0; mặc định 1).
// - Quy đổi khối lượng và đơn giá theo số nguyên bigint qua hàm làm tròn chuẩn roundMoney(), không qua số thực.
// - Gợi ý ghép theo dòng cha (parentLineKey), mã hiệu, tên gần đúng: chỉ trả gợi ý, KHÔNG tự lưu (B.9 số 5).

import { formatQuantity, parseQuantity, QUANTITY_SCALE, roundMoney, type Money } from '../money/money.js';

export const DEFAULT_CONVERSION_FACTOR = QUANTITY_SCALE; // 1.0000

const POSITIVE_DECIMAL_4 = /^\d+(?:[.,]\d{1,4})?$/;

/** Phân tích hệ số quy đổi khối lượng (số dương, tối đa 4 chữ số lẻ) → bigint × 10.000. */
export function parseConversionFactor(raw: string | number | null | undefined): bigint | null {
  if (raw === null || raw === undefined) return DEFAULT_CONVERSION_FACTOR;
  const text = String(raw).trim();
  if (!text) return DEFAULT_CONVERSION_FACTOR;
  if (!POSITIVE_DECIMAL_4.test(text)) return null;
  const scaled = parseQuantity(text);
  if (scaled === null || scaled <= 0n) return null;
  return scaled;
}

/** Hiển thị hệ số quy đổi gọn, bỏ số 0 vô nghĩa ở cuối phần thập phân (10000n → "1", 12500n → "1.25"). */
export function formatConversionFactor(scaled: bigint): string {
  const full = formatQuantity(scaled);
  return full.replace(/\.?0+$/, '');
}

/** Đọc giá trị Decimal của Prisma (hoặc chuỗi/số) sang bigint × 10.000. */
export function decimalToScaled(value: { toFixed(digits: number): string } | string | number): bigint {
  const text = typeof value === 'object' && value !== null ? value.toFixed(4) : String(value);
  return parseQuantity(text) ?? 0n;
}

/**
 * Quy đổi khối lượng giao thầu sang đơn vị của dòng nhận thầu:
 * KL quy đổi = KL giao thầu × hệ số quy đổi (làm tròn một lần bằng roundMoney).
 */
export function convertSubcontractQuantity(quantity: bigint, factor: bigint): bigint {
  if (factor === QUANTITY_SCALE) return quantity;
  return roundMoney(quantity * factor, QUANTITY_SCALE);
}

/**
 * Đơn giá giao thầu quy đổi về 1 đơn vị của dòng nhận thầu:
 * Nếu 1 đơn vị giao thầu = f đơn vị nhận thầu, thì đơn giá trên 1 đơn vị nhận thầu = đơn giá giao thầu / f.
 */
export function effectiveSubcontractUnitPrice(unitPrice: Money, factor: bigint): Money {
  if (factor === QUANTITY_SCALE) return unitPrice;
  return roundMoney(unitPrice * QUANTITY_SCALE, factor);
}

export interface MappingBoqCandidate {
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  parentLineKey?: string | null;
}

export interface MappingSuggestion {
  subcontractLineKey: string;
  mainLineKey: string;
  heSoQuyDoi: string;
  lyDo: string;
  doTuongDong: number;
}

function normalizeVietnamese(raw: string | null | undefined): string {
  return (raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenSet(raw: string | null | undefined): Set<string> {
  const norm = normalizeVietnamese(raw);
  if (!norm) return new Set();
  const parts = norm.split(/\s+/);
  const longTokens = parts.filter((t) => t.length >= 2);
  return new Set(longTokens.length > 0 ? longTokens : parts);
}

/**
 * Gợi ý ghép dòng BOQ giao thầu chưa ghép với dòng BOQ nhận thầu theo thứ tự ưu tiên:
 * (1) parentLineKey đã gắn trên dòng BOQ giao thầu;
 * (2) trùng mã hiệu sau chuẩn hóa;
 * (3) trùng nội dung công việc sau chuẩn hóa;
 * (4) gần giống nội dung (hệ số Jaccard từ ≥ 40%).
 * Chỉ trả về gợi ý để người dùng xác nhận — tuyệt đối không ghi xuống cơ sở dữ liệu (B.9 số 5).
 */
export function suggestSubcontractMappings(
  subLines: readonly MappingBoqCandidate[],
  mainLines: readonly MappingBoqCandidate[],
  alreadyMappedSubKeys: ReadonlySet<string>,
): MappingSuggestion[] {
  if (!subLines.length || !mainLines.length) return [];

  const mainByKey = new Map(mainLines.map((m) => [m.lineKey, m]));
  const preparedMain = mainLines.map((main) => ({
    main,
    code: normalizeVietnamese(main.code),
    desc: normalizeVietnamese(main.description),
    tokens: tokenSet(main.description),
  }));

  const suggestions: MappingSuggestion[] = [];

  for (const sub of subLines) {
    if (alreadyMappedSubKeys.has(sub.lineKey)) continue;

    // Ưu tiên 1: dòng BOQ giao thầu đã có parentLineKey trỏ đúng dòng nhận thầu.
    if (sub.parentLineKey && mainByKey.has(sub.parentLineKey)) {
      suggestions.push({
        subcontractLineKey: sub.lineKey,
        mainLineKey: sub.parentLineKey,
        heSoQuyDoi: '1',
        lyDo: 'Theo dòng cha trên BOQ giao thầu',
        doTuongDong: 100,
      });
      continue;
    }

    const subCode = normalizeVietnamese(sub.code);
    const subDesc = normalizeVietnamese(sub.description);
    const subTokens = tokenSet(sub.description);

    let best: { main: MappingBoqCandidate; score: number; reason: string } | null = null;

    for (const candidate of preparedMain) {
      if (subCode && candidate.code && subCode === candidate.code) {
        best = { main: candidate.main, score: 100, reason: `Trùng mã hiệu ${sub.code}` };
        break;
      }
      if (subDesc && candidate.desc && subDesc === candidate.desc) {
        if (!best || 95 > best.score) {
          best = { main: candidate.main, score: 95, reason: 'Trùng tên công việc' };
        }
        continue;
      }
      if (subTokens.size > 0 && candidate.tokens.size > 0) {
        let overlap = 0;
        for (const token of subTokens) {
          if (candidate.tokens.has(token)) overlap += 1;
        }
        const union = subTokens.size + candidate.tokens.size - overlap;
        const score = union > 0 ? Math.round((overlap * 100) / union) : 0;
        if (score >= 40 && (!best || score > best.score)) {
          best = { main: candidate.main, score, reason: `Gần giống nội dung (${score}%)` };
        }
      }
    }

    if (best) {
      suggestions.push({
        subcontractLineKey: sub.lineKey,
        mainLineKey: best.main.lineKey,
        heSoQuyDoi: '1',
        lyDo: best.reason,
        doTuongDong: best.score,
      });
    }
  }

  return suggestions;
}
