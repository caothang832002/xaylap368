// Phân tích các dòng BOQ theo cách ghép cột; đối chiếu thành tiền từng dòng và tổng với tệp gốc.
// Tiền và khối lượng đổi sang bigint ngay khi đọc; không tính toán bằng số thực (docs/40 mục 4.2).
import {
  DEFAULT_ROUNDING,
  formatQuantity,
  lineAmount,
  parseQuantity,
  QUANTITY_DECIMALS,
  roundMoney,
  sumMoney,
  type Money,
  type RoundingRule,
} from '../money/money.js';
import { normalizeText } from './readers/text.js';
import type { BoqReaderPlugin, BoqSheet, CellValue, ColumnMapping } from './readers/types.js';

/** Lệch thành tiền tối đa chấp nhận (đồng), do tệp gốc làm tròn hoặc lưu số thực. */
export const AMOUNT_TOLERANCE = 1n;

export interface ParsedBoqLine {
  /** Số dòng trong tệp Excel (đánh số từ 1, như Excel hiển thị). */
  sourceRow: number;
  section: string | null;
  code: string | null;
  description: string;
  unit: string | null;
  /** Khối lượng dạng chuỗi thập phân 4 chữ số lẻ. */
  quantity: string;
  unitPrice: Money;
  /** Thành tiền phần mềm tính lại (làm tròn theo dòng). */
  amount: Money;
  /** Thành tiền ghi trong tệp gốc (đã đổi về đồng), nếu có cột thành tiền. */
  fileAmount: Money | null;
  /** Thành tiền tệp gốc lệch so với tính lại quá AMOUNT_TOLERANCE. */
  mismatch: boolean;
}

export interface BoqRowError {
  sourceRow: number;
  message: string;
}

export interface ParsedBoq {
  lines: ParsedBoqLine[];
  errors: BoqRowError[];
  /** Tổng thành tiền phần mềm tính lại. */
  computedTotal: Money;
  /** Tổng ghi trên dòng "Tổng cộng" của tệp, nếu tìm thấy. */
  fileTotal: Money | null;
  /** Tổng cột thành tiền của tệp (cộng từng dòng). */
  fileLinesTotal: Money | null;
  mismatchedRows: number[];
}

/**
 * Đổi chuỗi số kiểu Việt Nam hoặc quốc tế thành chuỗi thập phân chuẩn "1234.5".
 * Có cả "." và "," thì dấu đứng sau là dấu thập phân; chỉ có "," thì là dấu thập phân (kiểu Việt Nam);
 * chỉ có "." theo nhóm 3 chữ số (1.234.567) thì là dấu phân cách hàng nghìn.
 */
export function normalizeNumericText(text: string): string | null {
  let t = text.trim().replace(/\s/g, '').replace(/đ$/i, '');
  if (t === '' || t === '-') return null;
  const lastDot = t.lastIndexOf('.');
  const lastComma = t.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const decimalSep = lastDot > lastComma ? '.' : ',';
    const thousandSep = decimalSep === '.' ? ',' : '.';
    t = t.split(thousandSep).join('').replace(decimalSep, '.');
  } else if (lastComma >= 0) {
    t = /^-?\d{1,3}(,\d{3}){2,}$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
  } else if (lastDot >= 0 && /^-?\d{1,3}(\.\d{3})+$/.test(t)) {
    t = t.replace(/\./g, '');
  }
  return /^-?\d+(\.\d+)?$/.test(t) ? t : null;
}

/** Ô → chuỗi thập phân. Số trong Excel là số thực double: đổi qua 15 chữ số có nghĩa (giới hạn chính xác của double). */
function cellDecimal(value: CellValue): string | null {
  if (value === null) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const text = Math.abs(value) >= 1e21 ? null : value.toPrecision(15);
    if (!text || text.includes('e')) return Number.isSafeInteger(value) ? String(value) : null;
    return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
  }
  return normalizeNumericText(value);
}

/** Ô → số tiền nguyên đồng, làm tròn theo quy tắc hợp đồng (qua roundMoney). */
export function cellMoney(value: CellValue, rule: RoundingRule = DEFAULT_ROUNDING): Money | null {
  const text = cellDecimal(value);
  if (text === null) return null;
  const [intPart, frac = ''] = text.replace('-', '').split('.');
  const scale = 10n ** BigInt(frac.length);
  const scaled = BigInt(intPart) * scale + (frac ? BigInt(frac) : 0n);
  return roundMoney(text.startsWith('-') ? -scaled : scaled, scale, rule);
}

export function cellQuantity(value: CellValue): bigint | null {
  const text = cellDecimal(value);
  return text === null ? null : parseQuantity(text);
}

function cellText(value: CellValue): string | null {
  if (value === null) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

const TOTAL_ROW = /^(tong cong|tong gia tri|tong so|cong)\b/;
const SUBTOTAL_ROW = /^(cong hang muc|cong phan|cong muc|tong hang muc|tong phan|cong:|tong:)/;
const NUMBERING = /^[([]?\d{1,2}[)\]]?$/;

function get(row: CellValue[], col: number | undefined): CellValue {
  return col === undefined ? null : (row[col] ?? null);
}

/**
 * `quantityOnly` (M17-3b, BOQ mời thầu): chỉ đọc mã, nội dung, đơn vị, khối lượng — bỏ qua cột đơn giá, thành tiền (bảng khối lượng
 * mời thầu thường để trống giá). Đơn giá trả về 0, không đối chiếu thành tiền.
 */
export interface ParseOptions {
  quantityOnly?: boolean;
}

export function parseBoqRows(
  sheet: BoqSheet,
  headerRow: number,
  mapping: ColumnMapping,
  plugin: BoqReaderPlugin | null,
  rule: RoundingRule = DEFAULT_ROUNDING,
  options: ParseOptions = {},
): ParsedBoq {
  const lines: ParsedBoqLine[] = [];
  const errors: BoqRowError[] = [];
  let fileTotal: Money | null = null;
  let section: string | null = null;

  for (let r = headerRow + 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r] ?? [];
    const sourceRow = r + 1;
    if (row.every((c) => c === null)) continue;
    if (plugin?.skipRow?.(row, mapping)) continue;

    const description = cellText(get(row, mapping.description));
    const rawQuantity = get(row, mapping.quantity);
    const rawUnitPrice = options.quantityOnly ? null : get(row, mapping.unitPrice);
    const rawAmount = options.quantityOnly ? null : get(row, mapping.amount);
    const norm = normalizeText(description);

    // Dòng đánh số cột "(1) (2) (3)…" ngay dưới tiêu đề.
    if (description !== null && NUMBERING.test(description) && NUMBERING.test(String(get(row, mapping.quantity) ?? ''))) {
      continue;
    }
    // Dòng tổng cộng: lấy để đối chiếu, không nhận làm dòng BOQ.
    if (rawQuantity === null && TOTAL_ROW.test(norm) && !SUBTOTAL_ROW.test(norm)) {
      fileTotal = cellMoney(rawAmount, rule);
      continue;
    }
    if (rawQuantity === null && SUBTOTAL_ROW.test(norm)) continue;
    // Dòng nhóm (tiêu đề hạng mục) không có khối lượng.
    if (rawQuantity === null && rawUnitPrice === null) {
      if (description) section = description;
      continue;
    }

    const rowErrors: string[] = [];
    if (!description) rowErrors.push('thiếu nội dung công việc');
    const quantity = cellQuantity(rawQuantity);
    if (quantity === null) rowErrors.push(`khối lượng "${rawQuantity ?? ''}" không phải số`);
    else if (quantity < 0n) rowErrors.push('khối lượng âm');
    let unitPrice: Money | null = null;
    if (options.quantityOnly) unitPrice = 0n;
    else if (mapping.unitPrice === undefined) rowErrors.push('chưa ghép cột đơn giá');
    else {
      unitPrice = cellMoney(rawUnitPrice, rule);
      if (unitPrice === null) rowErrors.push(`đơn giá "${rawUnitPrice ?? ''}" không phải số`);
      else if (unitPrice < 0n) rowErrors.push('đơn giá âm');
    }
    const fileAmount = rawAmount === null ? null : cellMoney(rawAmount, rule);
    if (rawAmount !== null && fileAmount === null) rowErrors.push(`thành tiền "${rawAmount}" không phải số`);

    if (rowErrors.length > 0 || quantity === null || unitPrice === null || !description) {
      errors.push({ sourceRow, message: `Dòng ${sourceRow}: ${rowErrors.join('; ')}.` });
      continue;
    }
    const amount = lineAmount(quantity, unitPrice, rule);
    const diff = fileAmount === null ? 0n : fileAmount - amount;
    lines.push({
      sourceRow,
      section,
      code: cellText(get(row, mapping.code)),
      description,
      unit: cellText(get(row, mapping.unit)),
      quantity: formatQuantity(quantity),
      unitPrice,
      amount,
      fileAmount,
      mismatch: diff > AMOUNT_TOLERANCE || diff < -AMOUNT_TOLERANCE,
    });
  }

  const fileAmounts = lines.map((l) => l.fileAmount).filter((v): v is Money => v !== null);
  return {
    lines,
    errors,
    computedTotal: sumMoney(lines.map((l) => l.amount)),
    fileTotal,
    fileLinesTotal: mapping.amount === undefined || options.quantityOnly ? null : sumMoney(fileAmounts),
    mismatchedRows: lines.filter((l) => l.mismatch).map((l) => l.sourceRow),
  };
}

export { QUANTITY_DECIMALS };
