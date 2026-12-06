// M32-13 (docs/67 mục 3.6, 4.7, 6.12): đọc bảng Excel đường kính, đơn trọng của danh mục vật tư (thép).
// - Bảng cần cột "Mã vật tư"; cột "Đường kính" (mm) và "Đơn trọng" (kg/m) — có ít nhất một trong hai.
// - Không có bảng đơn trọng mặc định trong mã: số do phòng vật tư nhập theo bảng công ty dùng (CHUA-DOI-CHIEU, không phải yêu cầu pháp lý).
// - Đơn trọng đọc bằng parseQuantity (số nguyên × 10.000, không qua số thực); kiểm đúng như API sửa vật tư (steelProblem).
import type { BoqSheet, CellValue } from '../boq/readers/types.js';
import { normalizeText } from '../boq/readers/text.js';
import { parseQuantity } from '../money/money.js';
import { steelProblem } from './steel-calc.js';

const HEADERS = {
  code: ['ma vat tu', 'ma vt', 'ma'],
  diameter: ['duong kinh', 'duong kinh mm', 'duong kinh (mm)', 'phi'],
  weight: ['don trong', 'don trong kg/m', 'don trong (kg/m)', 'kg/m', 'trong luong don vi'],
} as const;
type Col = keyof typeof HEADERS;

export interface SteelMaterialRef { id: string; code: string; unit: string }
export interface SteelExcelRow { rowNumber: number; materialId: string; code: string; unit: string; diameterMm: number | null; unitWeight: bigint | null }
export interface SteelExcelResult { sheetName: string | null; rowCount: number; rows: SteelExcelRow[]; errors: string[] }

const cell = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v).trim());

function findHeader(rows: CellValue[][]): { headerRow: number; cols: Partial<Record<Col, number>> } | null {
  for (let r = 0; r < Math.min(rows.length, 25); r++) {
    const cols: Partial<Record<Col, number>> = {};
    (rows[r] ?? []).forEach((c, i) => {
      const norm = normalizeText(c ?? null);
      for (const field of Object.keys(HEADERS) as Col[]) if (cols[field] === undefined && (HEADERS[field] as readonly string[]).includes(norm)) cols[field] = i;
    });
    if (cols.code !== undefined && (cols.diameter !== undefined || cols.weight !== undefined)) return { headerRow: r, cols };
  }
  return null;
}

export function parseSteelExcel(sheets: readonly BoqSheet[], materialsByCode: ReadonlyMap<string, SteelMaterialRef>, maxRows = 2000): SteelExcelResult {
  for (const sheet of sheets) {
    const found = findHeader(sheet.rows);
    if (!found) continue;
    const { headerRow, cols } = found;
    const rows: SteelExcelRow[] = [];
    const errors: string[] = [];
    const seen = new Set<string>();
    let count = 0;
    for (let r = headerRow + 1; r < sheet.rows.length; r++) {
      const row = sheet.rows[r] ?? [];
      const code = cell(row[cols.code!]);
      const diameterText = cols.diameter !== undefined ? cell(row[cols.diameter]) : '';
      const weightText = cols.weight !== undefined ? cell(row[cols.weight]) : '';
      if (!code && !diameterText && !weightText) continue;
      count++;
      const rowNumber = r + 1;
      if (count > maxRows) { errors.push(`Tệp có quá ${maxRows} dòng.`); break; }
      const material = materialsByCode.get(code.toLowerCase());
      if (!material) { errors.push(`Dòng ${rowNumber}: không có vật tư mã "${code}" trong danh mục.`); continue; }
      if (seen.has(material.id)) { errors.push(`Dòng ${rowNumber}: mã "${code}" xuất hiện hai lần trong tệp.`); continue; }
      seen.add(material.id);
      if (!diameterText && !weightText) { errors.push(`Dòng ${rowNumber}: mã "${code}" chưa ghi đường kính hay đơn trọng.`); continue; }
      let diameterMm: number | null = null;
      let unitWeight: bigint | null = null;
      if (diameterText) {
        if (!/^\d+([.,]0+)?$/.test(diameterText)) { errors.push(`Dòng ${rowNumber}: đường kính phải là số nguyên từ 1 đến 100 mm.`); continue; }
        diameterMm = Number(diameterText.replace(/[.,]0+$/, ''));
      }
      if (weightText) {
        if (!/^\d+([.,]\d{1,4})?$/.test(weightText)) { errors.push(`Dòng ${rowNumber}: đơn trọng phải là số dương, tối đa 4 chữ số lẻ.`); continue; }
        unitWeight = parseQuantity(weightText.replace(',', '.'));
      }
      const problem = steelProblem(material.unit, unitWeight, diameterMm);
      if (problem) { errors.push(`Dòng ${rowNumber}: ${problem}`); continue; }
      rows.push({ rowNumber, materialId: material.id, code: material.code, unit: material.unit, diameterMm, unitWeight });
    }
    if (count === 0) errors.push('Bảng không có dòng dữ liệu.');
    return { sheetName: sheet.name, rowCount: count, rows, errors };
  }
  return { sheetName: null, rowCount: 0, rows: [], errors: ['Không tìm thấy bảng: cần cột "Mã vật tư" và cột "Đường kính" hoặc "Đơn trọng".'] };
}
