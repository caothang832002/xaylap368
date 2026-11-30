// Đọc tệp Excel (.xlsx) thành lưới ô cho bộ đọc BOQ; ghi tệp Excel xuất BOQ.
// Tệp .xls (định dạng cũ) chưa đọc được: báo người dùng lưu lại dạng .xlsx.
import ExcelJS from 'exceljs';
import type { BoqSheet, CellValue } from './readers/types.js';

const MAX_ROWS = 20_000;
const MAX_COLS = 60;

/** Tùy chọn đọc. `keepTime`: ô ngày giờ có phần giờ khác 0 đọc thành "YYYY-MM-DD HH:mm:ss" (giờ ghi trong tệp, không đổi múi giờ) — M16-1b. */
export interface ReadOptions {
  keepTime?: boolean;
}

function dateToValue(value: Date, keepTime: boolean): string {
  const iso = value.toISOString();
  if (!keepTime || iso.slice(11, 19) === '00:00:00') return iso.slice(0, 10);
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
}

function cellToValue(value: ExcelJS.CellValue, keepTime = false): CellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value.trim() === '' ? null : value.trim();
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return dateToValue(value, keepTime);
  if (typeof value === 'object') {
    if ('result' in value) return cellToValue((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue, keepTime);
    if ('richText' in value) return cellToValue((value as ExcelJS.CellRichTextValue).richText.map((r) => r.text).join(''));
    if ('text' in value) return cellToValue((value as ExcelJS.CellHyperlinkValue).text);
    if ('error' in value) return null;
  }
  return null;
}

export class UnsupportedFileError extends Error {}

export async function readWorkbook(buffer: Buffer, options: ReadOptions = {}): Promise<BoqSheet[]> {
  // Tệp .xlsx là tệp zip, bắt đầu bằng "PK". Tệp .xls cũ bắt đầu bằng chữ ký OLE D0 CF 11 E0.
  if (buffer.length >= 4 && buffer.readUInt32BE(0) === 0xd0cf11e0) {
    throw new UnsupportedFileError('Tệp .xls (Excel 97-2003) chưa được hỗ trợ. Hãy mở bằng Excel và lưu lại dạng .xlsx.');
  }
  if (buffer.length < 2 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new UnsupportedFileError('Tệp không phải bảng tính Excel .xlsx.');
  }
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new UnsupportedFileError('Không đọc được tệp Excel (tệp hỏng hoặc có mật khẩu).');
  }
  const sheets: BoqSheet[] = [];
  workbook.eachSheet((ws) => {
    const rowCount = Math.min(ws.rowCount, MAX_ROWS);
    const colCount = Math.min(ws.columnCount, MAX_COLS);
    const rows: CellValue[][] = [];
    for (let r = 1; r <= rowCount; r++) {
      const row = ws.getRow(r);
      const values: CellValue[] = [];
      for (let c = 1; c <= colCount; c++) {
        const cell = row.getCell(c);
        // Ô gộp: ExcelJS trả giá trị của ô gốc qua cell.master.
        const source = cell.isMerged ? cell.master : cell;
        values.push(cellToValue(source.value, options.keepTime ?? false));
      }
      while (values.length > 0 && values[values.length - 1] === null) values.pop();
      rows.push(values);
    }
    sheets.push({ name: ws.name, rows });
  });
  return sheets;
}

export interface ExportColumn {
  header: string;
  key: string;
  width?: number;
}

/** Ghi một bảng ra tệp .xlsx. Dữ liệu truyền vào PHẢI đã qua toOutput() (che trường theo quyền). */
export async function writeTableXlsx(
  sheetName: string,
  title: string,
  columns: ExportColumn[],
  rows: Record<string, unknown>[],
  metaLines?: readonly string[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet(sheetName);
  ws.addRow([title]).font = { bold: true, size: 13 };
  if (metaLines?.length) {
    for (const line of metaLines) {
      ws.addRow([line]).font = { italic: true };
    }
  }
  ws.addRow([]);
  const header = ws.addRow(columns.map((c) => c.header));
  header.font = { bold: true };
  columns.forEach((c, i) => {
    ws.getColumn(i + 1).width = c.width ?? 16;
  });
  for (const row of rows) {
    ws.addRow(columns.map((c) => {
      const v = row[c.key];
      return v === null || v === undefined ? '' : (v as string | number);
    }));
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
