// M32-8 (docs/67 mục 4.6): bộ ghi Excel theo bố cục cho báo cáo dựng sẵn (ExcelJS, như `writeTableXlsx`).
// - Dòng đầu vẫn ghi tham số, người chạy, thời điểm, câu "Số liệu quản trị, không phải báo cáo theo mẫu nhà nước" (M25).
// - Tiền ghi DẠNG SỐ (khác `writeTableXlsx`) để công thức cộng được; số nguyên đồng có trị tuyệt đối vượt 9.007.199.254.740.991 thì
//   KHÔNG lặng lẽ làm tròn mà báo lỗi xuất (mã EXCEL_SO_QUA_LON). Định dạng `#,##0`; khối lượng `#,##0.0000`; phần vạn → phần trăm.
// - Dòng tổng nhóm là `SUM` trên đúng dải dòng chi tiết của nhóm; dòng tổng cộng là tổng các ô tổng nhóm (không cộng chồng); mỗi công thức
//   ghi kèm `result` do máy chủ cộng bằng bigint. Không tham chiếu trang khác, không INDIRECT/OFFSET; nhóm rỗng ghi 0, không sinh SUM.
// - Trước khi trả tệp: đọc lại sổ, kiểm không ô lỗi, mọi công thức chỉ trỏ vào vùng dữ liệu của trang, `result` dòng tổng = tổng máy chủ;
//   sai → lỗi 500 có mã EXCEL_KIEM_LAI_LOI, ghi nhật ký, không trả tệp hỏng.
// Tiền tính bằng số nguyên đồng (bigint), không dùng số thực khi cộng (CLAUDE.md).
import { InternalServerErrorException, Logger } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { formatVnDate, formatVnDateTime, MANAGEMENT_DISCLAIMER } from './report-excel.js';
import { resolveLayout, type LayoutColumn, type ReportLayout } from './report-layout.js';
import type { ReportRunOutput } from './report-types.js';

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const QTY_SCALE = 10_000n;
const ERROR_TEXTS = ['#REF!', '#VALUE!', '#DIV/0!', '#N/A', '#NAME?', '#NUM!', '#NULL!'];
const logger = new Logger('ReportLayoutExcel');

export class LayoutExportError extends InternalServerErrorException {
  constructor(readonly ma: 'EXCEL_SO_QUA_LON' | 'EXCEL_KIEM_LAI_LOI' | 'EXCEL_TONG_LECH', message: string) {
    super({ ma, message });
  }
}

/** Số thứ tự cột (1 = A) → chữ cột Excel. */
export function columnLetter(index: number): string {
  let n = index;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function toBigInt(value: string | number | bigint): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return Number.isInteger(value) ? BigInt(value) : null;
  return /^-?\d+$/.test(value.trim()) ? BigInt(value.trim()) : null;
}

/** Khối lượng dạng chuỗi tối đa 4 chữ số lẻ → số nguyên phần vạn đơn vị (để cộng chính xác). */
export function quantityScaled(value: string | number | bigint): bigint | null {
  if (typeof value === 'bigint') return value * QTY_SCALE;
  const text = String(value).trim();
  const m = /^(-?)(\d+)(?:[.,](\d{1,4}))?$/.exec(text);
  if (!m) return null;
  const scaled = BigInt(m[2]!) * QTY_SCALE + BigInt((m[3] ?? '').padEnd(4, '0') || '0');
  return m[1] === '-' ? -scaled : scaled;
}

function safeMoney(amount: bigint, where: string): number {
  if (amount > MAX_SAFE || amount < -MAX_SAFE) {
    throw new LayoutExportError('EXCEL_SO_QUA_LON', `Số ${amount.toString()} đồng ở ${where} vượt giới hạn ghi chính xác của Excel; không xuất để tránh làm tròn sai.`);
  }
  return Number(amount);
}

/** Một ô của bảng: giá trị ghi vào Excel và phần đóng góp vào tổng (bigint) nếu cột có tổng. */
function cellOf(column: LayoutColumn, raw: string | number | bigint | null | undefined, where: string): { value: ExcelJS.CellValue; sum: bigint | null } {
  if (raw === null || raw === undefined || raw === '') return { value: null, sum: null };
  switch (column.kieu) {
    case 'tien': {
      const amount = toBigInt(raw);
      if (amount === null) return { value: String(raw), sum: null };
      return { value: safeMoney(amount, where), sum: amount };
    }
    case 'so': {
      const whole = toBigInt(raw);
      if (whole !== null) return { value: safeMoney(whole, where), sum: whole };
      const n = Number(raw);
      return { value: Number.isFinite(n) ? n : String(raw), sum: null };
    }
    case 'khoiLuong': {
      const scaled = quantityScaled(raw);
      if (scaled === null) return { value: String(raw), sum: null };
      return { value: Number(scaled) / Number(QTY_SCALE), sum: scaled };
    }
    case 'phanVan': {
      const n = Number(raw);
      // Tỷ lệ chỉ hiển thị, không cộng; chia cho 0 đã thành null ở tầng tính → ô trống.
      return { value: Number.isFinite(n) ? n / 10_000 : null, sum: null };
    }
    case 'ngay':
      return { value: typeof raw === 'string' ? formatVnDate(raw) : String(raw), sum: null };
    default:
      return { value: typeof raw === 'bigint' ? raw.toString() : raw, sum: null };
  }
}

function numberFormat(column: LayoutColumn): string | undefined {
  if (column.kieu === 'tien' || column.kieu === 'so') return '#,##0';
  if (column.kieu === 'khoiLuong') return '#,##0.0000';
  if (column.kieu === 'phanVan') return '0.00%';
  return undefined;
}

/** Cột có dòng tổng: cột khai `coTong` kiểu tiền, số, khối lượng (tỷ lệ không cộng). */
function hasTotal(column: LayoutColumn): boolean {
  return Boolean(column.coTong) && (column.kieu === 'tien' || column.kieu === 'so' || column.kieu === 'khoiLuong');
}

function totalNumber(column: LayoutColumn, sum: bigint, where: string): number {
  return column.kieu === 'khoiLuong' ? Number(sum) / Number(QTY_SCALE) : safeMoney(sum, where);
}

export interface LayoutExpectation {
  /** Dòng đầu và cuối của vùng dữ liệu (chi tiết + tổng); công thức chỉ được trỏ vào đây. */
  dataStart: number;
  dataEnd: number;
  columnCount: number;
  /** Địa chỉ ô tổng → giá trị máy chủ tính. */
  totals: Map<string, number>;
}

const SUM_RE = /^SUM\(([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)\)$/;
const ADD_RE = /^[A-Z]{1,3}\d+(\+[A-Z]{1,3}\d+)*$/;

function columnNumber(letters: string): number {
  return [...letters].reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0);
}

/** Đọc lại sổ đã ghi và liệt kê lỗi: ô lỗi, công thức ngoài vùng/ngoài trang/hàm lạ, `result` lệch tổng máy chủ, thiếu ô tổng. */
export async function verifyLayoutWorkbook(buffer: Buffer, expectation: LayoutExpectation): Promise<string[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const problems: string[] = [];
  const seen = new Set<string>();
  const inArea = (letters: string, row: number) => {
    const col = columnNumber(letters);
    return row >= expectation.dataStart && row <= expectation.dataEnd && col >= 1 && col <= expectation.columnCount;
  };
  workbook.eachSheet((sheet) => {
    sheet.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        const value = cell.value as unknown;
        const address = cell.address;
        if (value && typeof value === 'object' && 'error' in (value as Record<string, unknown>)) {
          problems.push(`${address}: ô lỗi ${(value as { error: string }).error}`);
          return;
        }
        if (typeof value === 'string' && ERROR_TEXTS.includes(value.trim())) {
          problems.push(`${address}: ô lỗi ${value}`);
          return;
        }
        if (value && typeof value === 'object' && ('formula' in (value as Record<string, unknown>) || 'sharedFormula' in (value as Record<string, unknown>))) {
          const formula = String((value as { formula?: string }).formula ?? '').replace(/^=/, '').replace(/\s+/g, '');
          const result = (value as { result?: unknown }).result;
          if (result && typeof result === 'object' && 'error' in (result as Record<string, unknown>)) problems.push(`${address}: kết quả công thức lỗi`);
          if (!formula || formula.includes('!')) {
            problems.push(`${address}: công thức không hợp lệ hoặc trỏ sang trang khác (${formula || 'trống'})`);
            return;
          }
          const sum = SUM_RE.exec(formula);
          if (sum) {
            const [, c1, r1, c2, r2] = sum;
            if (c1 !== c2 || Number(r1) > Number(r2) || !inArea(c1!, Number(r1)) || !inArea(c2!, Number(r2))) problems.push(`${address}: SUM ngoài vùng dữ liệu (${formula})`);
          } else if (ADD_RE.test(formula)) {
            for (const ref of formula.split('+')) {
              const m = /^([A-Z]{1,3})(\d+)$/.exec(ref)!;
              if (!inArea(m[1]!, Number(m[2]))) problems.push(`${address}: tham chiếu ngoài vùng dữ liệu (${ref})`);
            }
          } else {
            problems.push(`${address}: công thức không được phép (${formula})`);
          }
          const expected = expectation.totals.get(address);
          if (expected === undefined) problems.push(`${address}: công thức không thuộc dòng tổng`);
          // ExcelJS không ghi `result` bằng 0 vào tệp (đọc lại thành undefined) — coi như 0.
          else if ((result === undefined ? 0 : result) !== expected) problems.push(`${address}: kết quả ${String(result)} khác tổng máy chủ ${expected}`);
          seen.add(address);
        }
      });
    });
  });
  for (const [address, expected] of expectation.totals) {
    if (!seen.has(address)) problems.push(`${address}: thiếu ô tổng (máy chủ tính ${expected})`);
  }
  return problems;
}

export interface LayoutWorkbook {
  buffer: Buffer;
  expectation: LayoutExpectation;
}

/** Dựng sổ (chưa kiểm lại). Tách riêng để kiểm thử dựng được tệp sai và thấy bộ kiểm bắt được. */
export async function buildLayoutWorkbook(result: ReportRunOutput, layout: ReportLayout | null): Promise<LayoutWorkbook> {
  const plan = resolveLayout(result, layout);
  const columns = plan.cot;
  const width = Math.max(columns.length, 1);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'xaylap368';
  const sheetName = (result.tenBaoCao.replace(/[\\/*?:[\]]/g, ' ').replace(/\s+/g, ' ').trim() || 'Bao cao').slice(0, 31);
  const sheet = workbook.addWorksheet(sheetName, {
    pageSetup: { orientation: 'landscape', paperSize: 8 as unknown as ExcelJS.PaperSize, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  columns.forEach((column, index) => {
    sheet.getColumn(index + 1).width = column.doRong ?? (column.kieu === 'tien' ? 20 : column.kieu === 'khoiLuong' ? 16 : 18);
  });
  const last = columnLetter(width);
  let r = 1;
  const line = (text: string, font?: Partial<ExcelJS.Font>) => {
    const cell = sheet.getCell(`A${r}`);
    cell.value = text;
    if (font) cell.font = font;
    if (width > 1) sheet.mergeCells(`A${r}:${last}${r}`);
    r += 1;
  };
  line(plan.tieuDe, { bold: true, size: 14 });
  for (const text of plan.dongPhu) line(text, { italic: true });
  line(`Tham số: ${result.nhanThamSo}`);
  line(`Thời điểm chạy: ${formatVnDateTime(result.chayLuc)} — Người chạy: ${result.nguoiChay.hoTen} (${result.nguoiChay.tenDangNhap})`);
  line(`${MANAGEMENT_DISCLAIMER}.`, { italic: true });
  if (result.daCheCot) line('Lưu ý: Một số cột nhạy cảm (giá trị, đơn giá) đã được che theo phân quyền người xem.');
  for (const note of result.ghiChu) line(`Ghi chú: ${note}`);
  r += 1;

  // Tiêu đề nhiều tầng: tầng trên cùng trước; ô tiêu đề cột kéo dọc từ dưới tầng cuối cùng phủ cột đó tới dòng tiêu đề gốc.
  const headerTop = r;
  const baseRow = headerTop + plan.tang.length;
  const border: Partial<ExcelJS.Borders> = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
  const headStyle = (cell: ExcelJS.Cell) => {
    cell.font = { bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = border;
  };
  plan.tang.forEach((tier, depth) => {
    const rowNo = headerTop + depth;
    for (const run of tier) {
      const cell = sheet.getCell(`${columnLetter(run.tu + 1)}${rowNo}`);
      cell.value = run.nhan;
      headStyle(cell);
      if (run.den > run.tu) sheet.mergeCells(`${columnLetter(run.tu + 1)}${rowNo}:${columnLetter(run.den + 1)}${rowNo}`);
    }
  });
  columns.forEach((column, index) => {
    let lowestCovered = -1;
    plan.tang.forEach((tier, depth) => {
      if (tier.some((run) => index >= run.tu && index <= run.den)) lowestCovered = depth;
    });
    const startRow = headerTop + lowestCovered + 1;
    const letter = columnLetter(index + 1);
    const cell = sheet.getCell(`${letter}${startRow}`);
    cell.value = column.donVi ? `${column.nhan} (${column.donVi})` : column.nhan;
    headStyle(cell);
    if (startRow < baseRow) sheet.mergeCells(`${letter}${startRow}:${letter}${baseRow}`);
  });
  sheet.views = [{ state: 'frozen', ySplit: baseRow, xSplit: 0 }];
  r = baseRow + 1;

  // Dữ liệu và dòng tổng.
  const dataStart = r;
  const totals = new Map<string, number>();
  const totalColumns = columns.map((column, index) => ({ column, index })).filter(({ column }) => hasTotal(column));
  const labelIndex = columns.findIndex((column) => !hasTotal(column));
  const grand = new Map<number, bigint>(totalColumns.map(({ index }) => [index, 0n]));
  const groupTotalRows: number[] = [];
  const showGroups = plan.nhom.some((group) => group.nhan !== null);
  const styleRow = (rowNo: number, bold: boolean) => {
    columns.forEach((column, index) => {
      const cell = sheet.getCell(`${columnLetter(index + 1)}${rowNo}`);
      cell.border = border;
      const format = numberFormat(column);
      if (format) cell.numFmt = format;
      if (bold) cell.font = { bold: true };
    });
  };
  const writeTotalRow = (rowNo: number, labelText: string, sums: Map<number, bigint>, formulaOf: (letter: string) => string | null) => {
    if (labelIndex >= 0) sheet.getCell(`${columnLetter(labelIndex + 1)}${rowNo}`).value = labelText;
    for (const { column, index } of totalColumns) {
      const letter = columnLetter(index + 1);
      const value = totalNumber(column, sums.get(index) ?? 0n, `${labelText} cột ${column.nhan}`);
      const formula = formulaOf(letter);
      const cell = sheet.getCell(`${letter}${rowNo}`);
      if (formula) {
        cell.value = { formula, result: value };
        totals.set(`${letter}${rowNo}`, value);
      } else {
        cell.value = value;
      }
    }
    styleRow(rowNo, true);
  };

  for (const group of plan.nhom) {
    if (showGroups) {
      const cell = sheet.getCell(`A${r}`);
      cell.value = group.nhan ?? 'Khác';
      cell.font = { bold: true };
      if (width > 1) sheet.mergeCells(`A${r}:${last}${r}`);
      r += 1;
    }
    const first = r;
    const sums = new Map<number, bigint>(totalColumns.map(({ index }) => [index, 0n]));
    for (const row of group.dong) {
      columns.forEach((column, index) => {
        const { value, sum } = cellOf(column, row.o[column.ma], `dòng ${row.key} cột ${column.nhan}`);
        sheet.getCell(`${columnLetter(index + 1)}${r}`).value = value;
        if (sum !== null && sums.has(index)) sums.set(index, sums.get(index)! + sum);
      });
      styleRow(r, false);
      r += 1;
    }
    const lastDetail = r - 1;
    for (const [index, sum] of sums) grand.set(index, grand.get(index)! + sum);
    if (showGroups && totalColumns.length) {
      const hasRows = group.dong.length > 0;
      writeTotalRow(r, `Cộng ${group.nhan ?? 'Khác'}`, sums, (letter) => (hasRows ? `SUM(${letter}${first}:${letter}${lastDetail})` : null));
      if (hasRows) groupTotalRows.push(r);
      r += 1;
    }
  }
  if (totalColumns.length) {
    const detailEnd = r - 1;
    writeTotalRow(r, 'TỔNG CỘNG', grand, (letter) => {
      if (showGroups) return groupTotalRows.length ? groupTotalRows.map((rowNo) => `${letter}${rowNo}`).join('+') : null;
      return detailEnd >= dataStart ? `SUM(${letter}${dataStart}:${letter}${detailEnd})` : null;
    });
    // Tổng cộng phải khớp dòng tổng của kết quả báo cáo (cùng số liệu, chỉ khác cách trình bày).
    for (const { column, index } of totalColumns) {
      const expected = result.tong[column.ma];
      if (column.kieu !== 'tien' || expected === undefined || expected === null) continue;
      const own = toBigInt(expected);
      if (own !== null && own !== grand.get(index)) {
        throw new LayoutExportError('EXCEL_TONG_LECH', `Tổng cột ${column.nhan} theo bố cục (${grand.get(index)!.toString()}) khác tổng báo cáo (${own.toString()}).`);
      }
    }
    r += 1;
  }
  const dataEnd = Math.max(r - 1, dataStart);

  // Khối ký: chỉ là dòng chữ trong tệp, không phải chữ ký số.
  if (plan.khoiKy.length) {
    r += 1;
    const span = Math.max(1, Math.floor(width / plan.khoiKy.length));
    plan.khoiKy.forEach((signer, index) => {
      const from = Math.min(index * span + 1, width);
      const to = index === plan.khoiKy.length - 1 ? width : Math.min(from + span - 1, width);
      const title = sheet.getCell(`${columnLetter(from)}${r}`);
      title.value = signer.chucDanh;
      title.font = { bold: true };
      title.alignment = { horizontal: 'center' };
      const note = sheet.getCell(`${columnLetter(from)}${r + 1}`);
      note.value = signer.ghiChu || null;
      note.alignment = { horizontal: 'center' };
      note.font = { italic: true };
      if (to > from) {
        sheet.mergeCells(`${columnLetter(from)}${r}:${columnLetter(to)}${r}`);
        sheet.mergeCells(`${columnLetter(from)}${r + 1}:${columnLetter(to)}${r + 1}`);
      }
    });
  }

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return { buffer, expectation: { dataStart, dataEnd, columnCount: width, totals } };
}

/**
 * Xuất báo cáo theo bố cục (docs/67 mục 4.6). Kiểm số dòng tối đa như `buildReportExcel`; đọc lại tệp trước khi trả,
 * có lỗi thì báo 500 kèm mã, ghi nhật ký máy chủ, không trả tệp.
 */
export async function writeLayoutXlsx(result: ReportRunOutput, layout: ReportLayout | null): Promise<Buffer> {
  const built = await buildLayoutWorkbook(result, layout);
  const problems = await verifyLayoutWorkbook(built.buffer, built.expectation);
  if (problems.length) {
    logger.error(`Xuất Excel theo bố cục ${result.maBaoCao} lỗi khi kiểm lại: ${problems.slice(0, 10).join('; ')}`);
    throw new LayoutExportError('EXCEL_KIEM_LAI_LOI', `Tệp Excel theo bố cục không qua bước kiểm lại (${problems.length} lỗi) — không trả tệp hỏng.`);
  }
  return built.buffer;
}
