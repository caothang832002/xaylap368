// Lõi nhận dạng dòng tiêu đề và cột BOQ, không phụ thuộc phần mềm dự toán.
// Duyệt các dòng đầu trang; với mỗi dòng (và cặp dòng khi tiêu đề hai tầng) chấm điểm khớp từ khóa,
// chọn dòng có điểm cao nhất mà có đủ cột bắt buộc (nội dung công việc, khối lượng).
import { normalizeText } from './text.js';
import { BOQ_FIELDS, type BoqField, type BoqSheet, type ColumnMapping, type HeaderMatch } from './types.js';

/** Từ khóa mặc định (đã bỏ dấu). Plugin bổ sung từ khóa riêng của phần mềm. */
export const DEFAULT_SYNONYMS: Record<BoqField, string[]> = {
  code: ['ma hieu', 'ma hieu don gia', 'ma hieu dg', 'ma cong viec', 'ma cv', 'ma dinh muc', 'ma so', 'ma hieu cong viec', 'ma'],
  description: [
    'noi dung cong viec',
    'ten cong viec',
    'noi dung',
    'dien giai',
    'hang muc cong viec',
    'ten cong tac',
    'danh muc cong viec',
    'cong viec',
    'ten cong viec / dien giai khoi luong',
  ],
  unit: ['don vi', 'don vi tinh', 'dvt', 'd.vi', 'dv', 'don vi do'],
  quantity: ['khoi luong', 'k.luong', 'kl', 'khoi luong thi cong', 'khoi luong hop dong'],
  unitPrice: ['don gia', 'd.gia', 'don gia tong hop', 'don gia (dong)', 'don gia du thau', 'don gia hop dong', 'don gia tong'],
  amount: ['thanh tien', 't.tien', 'thanh tien (dong)', 'gia tri', 'gia tri (dong)', 'thanh tien tong'],
};

export const REQUIRED_FIELDS: readonly BoqField[] = ['description', 'quantity'];

const MAX_HEADER_SCAN_ROWS = 40;

function mergeSynonyms(extra?: Partial<Record<BoqField, string[]>>): Record<BoqField, string[]> {
  const merged = { ...DEFAULT_SYNONYMS };
  if (extra) for (const field of BOQ_FIELDS) merged[field] = [...(extra[field] ?? []), ...merged[field]];
  return merged;
}

/** Điểm khớp một ô tiêu đề với một trường: 3 = trùng khớp, 2 = bắt đầu bằng, 1 = có chứa (chỉ từ khóa dài). */
function cellScore(text: string, synonyms: string[]): number {
  if (!text) return 0;
  let best = 0;
  for (const syn of synonyms) {
    if (text === syn) return 3;
    if (text.startsWith(`${syn} `) || text.startsWith(`${syn}(`)) best = Math.max(best, 2);
    else if (syn.length >= 5 && text.includes(syn)) best = Math.max(best, 1);
  }
  return best;
}

function headerTexts(sheet: BoqSheet, row: number, depth: number): string[] {
  const width = Math.max(...sheet.rows.slice(row, row + depth).map((r) => r.length), 0);
  const texts: string[] = [];
  for (let c = 0; c < width; c++) {
    const parts: string[] = [];
    for (let r = row; r < row + depth; r++) {
      const t = normalizeText(sheet.rows[r]?.[c] ?? null);
      if (t && !parts.includes(t)) parts.push(t);
    }
    texts.push(parts.join(' '));
  }
  return texts;
}

/** Gán mỗi trường một cột khác nhau, ưu tiên cặp (trường, cột) điểm cao. */
function assignColumns(texts: string[], synonyms: Record<BoqField, string[]>): { mapping: ColumnMapping; score: number } {
  const candidates: { field: BoqField; col: number; score: number }[] = [];
  texts.forEach((text, col) => {
    for (const field of BOQ_FIELDS) {
      const score = cellScore(text, synonyms[field]);
      if (score > 0) candidates.push({ field, col, score });
    }
  });
  candidates.sort((a, b) => b.score - a.score || a.col - b.col);
  const mapping: ColumnMapping = {};
  const usedCols = new Set<number>();
  let total = 0;
  for (const c of candidates) {
    if (mapping[c.field] !== undefined || usedCols.has(c.col)) continue;
    mapping[c.field] = c.col;
    usedCols.add(c.col);
    total += c.score;
  }
  return { mapping, score: total };
}

export function detectHeader(sheet: BoqSheet, extraSynonyms?: Partial<Record<BoqField, string[]>>): HeaderMatch | null {
  const synonyms = mergeSynonyms(extraSynonyms);
  let best: HeaderMatch | null = null;
  const limit = Math.min(sheet.rows.length, MAX_HEADER_SCAN_ROWS);
  for (let row = 0; row < limit; row++) {
    for (const depth of [1, 2]) {
      if (row + depth > sheet.rows.length) continue;
      const { mapping, score } = assignColumns(headerTexts(sheet, row, depth), synonyms);
      if (!REQUIRED_FIELDS.every((f) => mapping[f] !== undefined)) continue;
      // Tiêu đề hai tầng chỉ được chọn khi khớp tốt hơn hẳn tiêu đề một tầng.
      const adjusted = depth === 2 ? score - 0.5 : score;
      if (!best || adjusted > best.score) {
        best = { headerRow: row + depth - 1, headerRows: depth, mapping, score: adjusted };
      }
    }
  }
  return best;
}
