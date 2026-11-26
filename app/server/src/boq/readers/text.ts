// Chuẩn hóa chữ tiếng Việt để so khớp tiêu đề: bỏ dấu, đ → d, chữ thường, gộp khoảng trắng.
import type { CellValue } from './types.js';

export function normalizeText(value: CellValue): string {
  if (value === null) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Toàn bộ chữ trong các dòng đầu và cuối trang (để tìm dấu hiệu phần mềm). */
export function sheetSignatureText(rows: CellValue[][], head = 12, tail = 8): string {
  const pick = [...rows.slice(0, head), ...rows.slice(Math.max(head, rows.length - tail))];
  return pick
    .flat()
    .map((c) => normalizeText(c))
    .filter(Boolean)
    .join(' | ');
}
