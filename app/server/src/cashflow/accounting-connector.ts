// M5-3 (docs/44 mục 3): lớp kết nối kế toán. Phần mềm chưa nối phần mềm kế toán và hóa đơn điện tử; mọi kết nối sau này cài
// giao diện `AccountingConnector`. Bản mặc định `ExcelAccountingConnector` chỉ xuất, nhập tệp Excel — KHÔNG gọi ra ngoài.
// Tiền trong tệp là số nguyên đồng; số vượt giới hạn số nguyên an toàn ghi dạng chữ để không mất đồng nào (không qua số thực).
// Bố cục tệp là bố cục riêng của phần mềm, không phải mẫu sổ của nhà nước hay của phần mềm kế toán nào.
import ExcelJS from 'exceljs';
import { readWorkbook } from '../boq/excel.js';
import type { CellValue } from '../boq/readers/types.js';
import { parseMoneyText } from '../money/money.js';

export interface AccountingInvoiceRow {
  kyHieu: string;
  so: string;
  ngay: string;
  loai: string;
  doiTac: string | null;
  giaTriTruocThue: bigint;
  thueSuatPhanVan: number | null;
  thue: bigint;
  tong: bigint;
  trangThai: string;
  soHoaDonGoc: string | null;
  ky: number | null;
  ghiChu: string | null;
}

export interface AccountingCashRow {
  ngay: string;
  chieu: string;
  soTien: bigint;
  chungTu: string;
  doiTac: string | null;
  daPhanBo: bigint;
  chuaPhanBo: bigint;
  trangThai: string;
  ghiChu: string | null;
}

export interface AccountingDebtRow {
  khoan: string;
  giaTri: bigint;
  dieuChinhHoaDon: bigint;
  daThuChi: bigint;
  conLai: bigint;
  conLai368: bigint;
  hanThanhToan: string | null;
  nhomTuoi: string;
  soNgayQuaHan: number | null;
}

export interface AccountingExport {
  soHopDong: string;
  ngayXuat: string;
  hoaDon: AccountingInvoiceRow[];
  thuChi: AccountingCashRow[];
  congNo: AccountingDebtRow[];
}

export interface ImportedInvoice {
  dong: number;
  kyHieu: string;
  so: string;
  ngay: string;
  giaTriTruocThue: bigint;
  thueSuatPhanVan: number | null;
  thue: bigint | null;
  ghiChu: string | null;
}

export interface ImportedCash {
  dong: number;
  ngay: string;
  soTien: bigint;
  chungTu: string;
  ghiChu: string | null;
}

export interface AccountingImport {
  hoaDon: ImportedInvoice[];
  thuChi: ImportedCash[];
  /** Lỗi đọc tệp theo trang tính và dòng; có lỗi thì không ghi gì. */
  loi: string[];
}

export interface AccountingConnector {
  readonly ma: string;
  readonly ten: string;
  /** Có gửi dữ liệu ra ngoài hệ thống không (bản mặc định: không). */
  readonly goiRaNgoai: boolean;
  export(data: AccountingExport): Promise<{ fileName: string; mimeType: string; content: Buffer }>;
  import(file: Buffer): Promise<AccountingImport>;
}

export const SHEET_INVOICES = 'Hoa don';
export const SHEET_CASH = 'Thu chi';
export const SHEET_DEBTS = 'Cong no';
export const INVOICE_HEADERS = ['Ký hiệu', 'Số', 'Ngày', 'Loại', 'Đối tác', 'Giá trị trước thuế', 'Thuế suất (%)', 'Tiền thuế', 'Tổng tiền', 'Trạng thái', 'Số hóa đơn gốc', 'Kỳ thanh toán', 'Ghi chú'];
export const CASH_HEADERS = ['Ngày', 'Thu/Chi', 'Số tiền', 'Chứng từ', 'Đối tác', 'Đã phân bổ', 'Chưa phân bổ', 'Trạng thái', 'Ghi chú'];
export const DEBT_HEADERS = ['Khoản', 'Giá trị', 'Điều chỉnh hóa đơn', 'Đã thu/chi', 'Còn lại', 'Còn lại phần 368', 'Hạn thanh toán', 'Nhóm tuổi nợ', 'Số ngày quá hạn'];
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const HEADER_ROW = 3; // dòng 1: tên bảng, dòng 2: ghi chú, dòng 3: tiêu đề cột

/** Tiền ghi vào ô: số khi nằm trong giới hạn số nguyên an toàn, ngược lại ghi dạng chữ. */
function moneyCell(value: bigint): number | string {
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  return value <= max && value >= -max ? Number(value) : value.toString();
}

/** Thuế suất phần vạn → phần trăm dạng chữ ("8", "7,5"), không qua số thực. */
function ratePercent(bp: number | null): string {
  if (bp === null) return '';
  const frac = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${Math.trunc(bp / 100)},${frac}` : String(Math.trunc(bp / 100));
}

function addSheet(workbook: ExcelJS.Workbook, name: string, title: string, headers: string[], rows: (string | number | null)[][], moneyColumns: number[]) {
  const ws = workbook.addWorksheet(name);
  ws.addRow([title]).font = { bold: true, size: 13 };
  ws.addRow(['Dữ liệu xuất từ phần mềm quản trị Xây lắp 368 — bố cục riêng của phần mềm, không phải mẫu sổ nhà nước. Tiền: đồng.']);
  ws.addRow(headers).font = { bold: true };
  headers.forEach((h, i) => (ws.getColumn(i + 1).width = Math.max(14, Math.min(40, h.length + 6))));
  for (const values of rows) {
    const row = ws.addRow(values.map((v) => v ?? ''));
    for (const c of moneyColumns) if (typeof values[c] === 'number') row.getCell(c + 1).numFmt = '#,##0';
  }
}

const text = (v: CellValue): string => (v === null || v === undefined ? '' : String(v).trim());

/** Ngày trong ô: "YYYY-MM-DD" (ô kiểu ngày) hoặc "dd/mm/yyyy" → "YYYY-MM-DD"; sai thì null. */
function parseDateCell(v: CellValue): string | null {
  const s = text(v);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  const vn = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  const value = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : vn ? `${vn[3]}-${vn[2].padStart(2, '0')}-${vn[1].padStart(2, '0')}` : null;
  if (!value) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}

/** Tiền trong ô: số nguyên, hoặc chữ có dấu chấm phân cách hàng nghìn. Số lẻ thì null (không tự làm tròn). */
function parseMoneyCell(v: CellValue): bigint | null {
  if (typeof v === 'number') return Number.isSafeInteger(v) ? BigInt(v) : null;
  return parseMoneyText(text(v));
}

/** Thuế suất phần trăm ("8", "7,5", 10) → phần vạn; ô trống → null; sai → 'SAI'. */
function parseRateCell(v: CellValue): number | null | 'SAI' {
  const s = text(v).replace('%', '').trim();
  if (s === '') return null;
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(s);
  const bp = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : -1;
  return bp < 0 || bp > 10_000 ? 'SAI' : bp;
}

export class ExcelAccountingConnector implements AccountingConnector {
  readonly ma = 'EXCEL';
  readonly ten = 'Xuất, nhập tệp Excel (mặc định)';
  readonly goiRaNgoai = false;

  async export(data: AccountingExport) {
    const workbook = new ExcelJS.Workbook();
    addSheet(workbook, SHEET_INVOICES, `Sổ hóa đơn — hợp đồng ${data.soHopDong} (xuất ngày ${data.ngayXuat})`, INVOICE_HEADERS,
      data.hoaDon.map((i) => [i.kyHieu, i.so, i.ngay, i.loai, i.doiTac, moneyCell(i.giaTriTruocThue), ratePercent(i.thueSuatPhanVan), moneyCell(i.thue), moneyCell(i.tong), i.trangThai, i.soHoaDonGoc, i.ky, i.ghiChu]), [5, 7, 8]);
    addSheet(workbook, SHEET_CASH, `Sổ thu chi — hợp đồng ${data.soHopDong} (xuất ngày ${data.ngayXuat})`, CASH_HEADERS,
      data.thuChi.map((c) => [c.ngay, c.chieu, moneyCell(c.soTien), c.chungTu, c.doiTac, moneyCell(c.daPhanBo), moneyCell(c.chuaPhanBo), c.trangThai, c.ghiChu]), [2, 5, 6]);
    addSheet(workbook, SHEET_DEBTS, `Công nợ — hợp đồng ${data.soHopDong} (tính đến ngày ${data.ngayXuat})`, DEBT_HEADERS,
      data.congNo.map((d) => [d.khoan, moneyCell(d.giaTri), moneyCell(d.dieuChinhHoaDon), moneyCell(d.daThuChi), moneyCell(d.conLai), moneyCell(d.conLai368), d.hanThanhToan, d.nhomTuoi, d.soNgayQuaHan]), [1, 2, 3, 4, 5]);
    return { fileName: `dong-tien-${data.ngayXuat}.xlsx`, mimeType: XLSX_MIME, content: Buffer.from(await workbook.xlsx.writeBuffer()) };
  }

  /**
   * Đọc tệp cùng bố cục với tệp xuất: trang "Hoa don" (chỉ nhận hóa đơn GỐC còn hiệu lực) và trang "Thu chi" (chỉ nhận dòng còn
   * hiệu lực). Hóa đơn điều chỉnh, thay thế và phân bổ phải nhập trên màn hình để có đủ kiểm tra. Thiếu cả hai trang là lỗi.
   */
  async import(file: Buffer): Promise<AccountingImport> {
    const sheets = await readWorkbook(file);
    const result: AccountingImport = { hoaDon: [], thuChi: [], loi: [] };
    const invoices = sheets.find((s) => s.name === SHEET_INVOICES);
    const cash = sheets.find((s) => s.name === SHEET_CASH);
    if (!invoices && !cash) result.loi.push(`Tệp không có trang "${SHEET_INVOICES}" hay "${SHEET_CASH}". Hãy dùng tệp xuất từ phần mềm làm mẫu.`);
    const checkHeader = (name: string, rows: CellValue[][], expected: string[], needed: number) => {
      const header = (rows[HEADER_ROW - 1] ?? []).map(text);
      const ok = expected.slice(0, needed).every((h, i) => header[i] === h);
      if (!ok) result.loi.push(`Trang "${name}": dòng ${HEADER_ROW} phải là tiêu đề cột "${expected.slice(0, needed).join('", "')}".`);
      return ok;
    };
    if (invoices && checkHeader(SHEET_INVOICES, invoices.rows, INVOICE_HEADERS, 10)) {
      invoices.rows.slice(HEADER_ROW).forEach((cells, i) => {
        const dong = HEADER_ROW + 1 + i;
        if (cells.every((c) => text(c) === '')) return;
        const where = `Trang "${SHEET_INVOICES}" dòng ${dong}`;
        const [kyHieu, so, ngay, loai, , truocThue, thueSuat, thue, , trangThai, , , ghiChu] = cells;
        if (text(loai) !== '' && text(loai) !== 'GOC') return void (text(loai) === 'DIEU_CHINH' || text(loai) === 'THAY_THE' ? null : result.loi.push(`${where}: loại "${text(loai)}" không hợp lệ.`));
        if (text(trangThai) !== '' && text(trangThai) !== 'HIEU_LUC') return;
        const date = parseDateCell(ngay);
        const amount = parseMoneyCell(truocThue);
        const rate = parseRateCell(thueSuat);
        const vat = text(thue) === '' ? null : parseMoneyCell(thue);
        const problems = [
          text(kyHieu) === '' && 'thiếu ký hiệu',
          text(so) === '' && 'thiếu số hóa đơn',
          !date && 'ngày phải có dạng dd/mm/yyyy',
          (amount === null || amount <= 0n) && 'giá trị trước thuế phải là số nguyên đồng lớn hơn 0',
          rate === 'SAI' && 'thuế suất phải là số phần trăm từ 0 đến 100',
          text(thue) !== '' && vat === null && 'tiền thuế phải là số nguyên đồng',
        ].filter(Boolean);
        if (problems.length) return void result.loi.push(`${where}: ${problems.join('; ')}.`);
        result.hoaDon.push({ dong, kyHieu: text(kyHieu), so: text(so), ngay: date!, giaTriTruocThue: amount!, thueSuatPhanVan: rate as number | null, thue: vat, ghiChu: text(ghiChu) || null });
      });
    }
    if (cash && checkHeader(SHEET_CASH, cash.rows, CASH_HEADERS, 4)) {
      cash.rows.slice(HEADER_ROW).forEach((cells, i) => {
        const dong = HEADER_ROW + 1 + i;
        if (cells.every((c) => text(c) === '')) return;
        const where = `Trang "${SHEET_CASH}" dòng ${dong}`;
        const [ngay, , soTien, chungTu, , , , trangThai, ghiChu] = cells;
        if (text(trangThai) !== '' && text(trangThai) !== 'HIEU_LUC') return;
        const date = parseDateCell(ngay);
        const amount = parseMoneyCell(soTien);
        const problems = [!date && 'ngày phải có dạng dd/mm/yyyy', (amount === null || amount <= 0n) && 'số tiền phải là số nguyên đồng lớn hơn 0', text(chungTu) === '' && 'thiếu số chứng từ'].filter(Boolean);
        if (problems.length) return void result.loi.push(`${where}: ${problems.join('; ')}.`);
        result.thuChi.push({ dong, ngay: date!, soTien: amount!, chungTu: text(chungTu), ghiChu: text(ghiChu) || null });
      });
    }
    const seen = new Set<string>();
    for (const inv of result.hoaDon) {
      const key = `${inv.kyHieu}|${inv.so}`;
      if (seen.has(key)) result.loi.push(`Trang "${SHEET_INVOICES}" dòng ${inv.dong}: ký hiệu ${inv.kyHieu} số ${inv.so} bị lặp trong tệp.`);
      seen.add(key);
    }
    return result;
  }
}

/** Kết nối đang dùng. Bản đầu chỉ có bản mặc định; thêm kết nối khác thì chọn ở đây theo cấu hình. */
export function accountingConnector(): AccountingConnector {
  return new ExcelAccountingConnector();
}
