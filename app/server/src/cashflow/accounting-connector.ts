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

/** M15-2 (docs/51 mục M15.4): một chứng từ xuất sang kế toán, đã tra mã bên kế toán. Tiền là số nguyên đồng. */
export interface VoucherExportRow {
  khoaNghiepVu: string;
  loai: string;
  tenLoai: string;
  lanThayDoi: number;
  ngay: string;
  so: string;
  dienGiai: string;
  duAn: string | null;
  maLoaiChungTu: string | null;
  maDoiTuong: string | null;
  tenDoiTuong: string | null;
  maCongTrinh: string | null;
  maKhac: string | null;
  truocThue: bigint | null;
  thue: bigint | null;
  soTien: bigint;
  taiKhoanNo: string | null;
  taiKhoanCo: string | null;
  taiKhoanThue: string | null;
  maHachToan: string | null;
}

/** Dòng chi tiết (vật tư) của chứng từ có dòng — phiếu kho, hóa đơn nhà cung cấp. */
export interface VoucherExportLine {
  khoaNghiepVu: string;
  stt: number;
  maVatTu: string | null;
  tenVatTu: string | null;
  donVi: string | null;
  soLuong: string;
  giaTri: bigint | null;
}

export interface VoucherExport {
  ngayXuat: string;
  chungTu: VoucherExportRow[];
  dong: VoucherExportLine[];
  /** Chứng từ đã xuất mà chứng từ gốc bị sửa, hủy: kế toán hủy bên mình. */
  canHuy: VoucherExportRow[];
}

export interface ImportedResult {
  dong: number;
  khoaNghiepVu: string;
  maHachToan: string;
}

export interface ResultImport {
  ketQua: ImportedResult[];
  /** Lỗi đọc tệp (thiếu trang, sai tiêu đề, dòng thiếu khóa): có lỗi thì không ghi gì. */
  loi: string[];
}

export interface AccountingConnector {
  readonly ma: string;
  readonly ten: string;
  /** Có gửi dữ liệu ra ngoài hệ thống không (bản mặc định: không). */
  readonly goiRaNgoai: boolean;
  export(data: AccountingExport): Promise<{ fileName: string; mimeType: string; content: Buffer }>;
  import(file: Buffer): Promise<AccountingImport>;
  /** M15-2: xuất chứng từ (kèm khóa nghiệp vụ — xuất lại cùng chứng từ thì cùng khóa, bên kế toán dùng khóa để bỏ bản trùng). */
  exportVouchers(data: VoucherExport): Promise<{ fileName: string; mimeType: string; content: Buffer }>;
  /** M15-2: đọc kết quả hạch toán (khóa nghiệp vụ → mã chứng từ bên kế toán). */
  importResults(file: Buffer): Promise<ResultImport>;
}

export const SHEET_VOUCHERS = 'Chung tu';
export const SHEET_VOUCHER_LINES = 'Dong chung tu';
export const SHEET_CANCELS = 'Chung tu can huy';
export const VOUCHER_HEADERS = ['Khóa nghiệp vụ', 'Loại chứng từ', 'Mã loại chứng từ', 'Lần thay đổi', 'Ngày', 'Số', 'Diễn giải', 'Dự án', 'Mã đối tượng', 'Tên đối tượng', 'Mã công trình', 'Mã khác', 'Trước thuế', 'Thuế', 'Số tiền', 'TK nợ', 'TK có', 'TK thuế', 'Mã chứng từ bên kế toán'];
export const VOUCHER_LINE_HEADERS = ['Khóa nghiệp vụ', 'STT', 'Mã vật tư', 'Tên vật tư', 'Đơn vị', 'Số lượng', 'Giá trị'];
export const RESULT_KEY_HEADER = 'Khóa nghiệp vụ';
export const RESULT_REF_HEADER = 'Mã chứng từ bên kế toán';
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
   * M15-2: tệp chứng từ — trang "Chung tu" một dòng một chứng từ (khóa nghiệp vụ, mã đã ánh xạ, tiền số nguyên đồng, cột cuối để
   * kế toán điền mã chứng từ bên kế toán rồi nhập lại), trang "Dong chung tu" (dòng vật tư), trang "Chung tu can huy". Bố cục riêng
   * của phần mềm, không theo mẫu của phần mềm kế toán nào. Không gọi ra ngoài.
   */
  async exportVouchers(data: VoucherExport) {
    const workbook = new ExcelJS.Workbook();
    const row = (v: VoucherExportRow) => [v.khoaNghiepVu, v.tenLoai, v.maLoaiChungTu, v.lanThayDoi, v.ngay, v.so, v.dienGiai, v.duAn, v.maDoiTuong, v.tenDoiTuong, v.maCongTrinh, v.maKhac,
      v.truocThue === null ? null : moneyCell(v.truocThue), v.thue === null ? null : moneyCell(v.thue), moneyCell(v.soTien), v.taiKhoanNo, v.taiKhoanCo, v.taiKhoanThue, v.maHachToan];
    addSheet(workbook, SHEET_VOUCHERS, `Chứng từ xuất sang kế toán (xuất ngày ${data.ngayXuat}) — điền cột "${RESULT_REF_HEADER}" rồi nhập lại`, VOUCHER_HEADERS, data.chungTu.map(row), [12, 13, 14]);
    addSheet(workbook, SHEET_VOUCHER_LINES, `Dòng vật tư của chứng từ (xuất ngày ${data.ngayXuat})`, VOUCHER_LINE_HEADERS,
      data.dong.map((l) => [l.khoaNghiepVu, l.stt, l.maVatTu, l.tenVatTu, l.donVi, l.soLuong, l.giaTri === null ? null : moneyCell(l.giaTri)]), [6]);
    addSheet(workbook, SHEET_CANCELS, `Chứng từ cần hủy bên kế toán (chứng từ gốc đã sửa hoặc hủy sau khi xuất)`, VOUCHER_HEADERS, data.canHuy.map(row), [12, 13, 14]);
    return { fileName: `chung-tu-ke-toan-${data.ngayXuat}.xlsx`, mimeType: XLSX_MIME, content: Buffer.from(await workbook.xlsx.writeBuffer()) };
  }

  /** M15-2: đọc trang "Chung tu" của tệp đã xuất mà kế toán điền mã chứng từ; dòng không có mã thì bỏ qua. */
  async importResults(file: Buffer): Promise<ResultImport> {
    const result: ResultImport = { ketQua: [], loi: [] };
    let sheets;
    try {
      sheets = await readWorkbook(file);
    } catch {
      return { ketQua: [], loi: ['Không đọc được tệp. Hãy dùng tệp Excel (.xlsx) xuất từ phần mềm.'] };
    }
    const sheet = sheets.find((x) => x.name === SHEET_VOUCHERS);
    if (!sheet) return { ketQua: [], loi: [`Tệp không có trang "${SHEET_VOUCHERS}". Hãy dùng tệp chứng từ xuất từ phần mềm.`] };
    const header = (sheet.rows[HEADER_ROW - 1] ?? []).map(text);
    const keyCol = header.indexOf(RESULT_KEY_HEADER);
    const refCol = header.indexOf(RESULT_REF_HEADER);
    if (keyCol < 0 || refCol < 0) return { ketQua: [], loi: [`Trang "${SHEET_VOUCHERS}": dòng ${HEADER_ROW} phải có cột "${RESULT_KEY_HEADER}" và "${RESULT_REF_HEADER}".`] };
    const seen = new Map<string, number>();
    sheet.rows.slice(HEADER_ROW).forEach((cells, i) => {
      const dong = HEADER_ROW + 1 + i;
      const key = text(cells[keyCol]);
      const ref = text(cells[refCol]);
      if (ref === '') return;
      const where = `Trang "${SHEET_VOUCHERS}" dòng ${dong}`;
      if (key === '') return void result.loi.push(`${where}: có mã chứng từ nhưng thiếu khóa nghiệp vụ.`);
      if (ref.length > 100) return void result.loi.push(`${where}: mã chứng từ dài quá 100 ký tự.`);
      if (seen.has(key)) return void result.loi.push(`${where}: khóa ${key} lặp lại (đã có ở dòng ${seen.get(key)}).`);
      seen.set(key, dong);
      result.ketQua.push({ dong, khoaNghiepVu: key, maHachToan: ref });
    });
    return result;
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

/**
 * M15-2 (docs/51 mục M15.4): khung cho bộ kết nối một phần mềm kế toán cụ thể — lớp rỗng có tên cấu hình. Chỉ viết phần gọi khi 368 cho
 * biết phần mềm và có tài liệu kết nối chính thức của phần mềm đó. Khóa, mật khẩu (nếu có) chỉ đọc từ biến môi trường lúc gọi, không
 * ghi vào cơ sở dữ liệu hay nhật ký giao tiếp (INT-03).
 */
export class SoftwareAccountingConnectorFrame implements AccountingConnector {
  readonly goiRaNgoai = true;
  constructor(
    readonly ma: string,
    readonly ten: string,
  ) {}
  private notReady(): never {
    throw new Error(`Bộ kết nối "${this.ten}" chưa được viết: cần tài liệu kết nối chính thức của phần mềm kế toán này. Hãy dùng bộ kết nối Excel.`);
  }
  async export(): Promise<never> { return this.notReady(); }
  async import(): Promise<never> { return this.notReady(); }
  async exportVouchers(): Promise<never> { return this.notReady(); }
  async importResults(): Promise<never> { return this.notReady(); }
}

/** Mã bộ kết nối mặc định và biến môi trường chọn bộ kết nối (chỉ là mã, không phải bí mật). */
export const DEFAULT_CONNECTOR = 'EXCEL';
export const CONNECTOR_ENV = 'KE_TOAN_BO_KET_NOI';

/** Các bộ kết nối có trong phần mềm. Bộ cho phần mềm cụ thể thêm vào đây khi viết (dùng `SoftwareAccountingConnectorFrame` làm khung). */
export const CONNECTORS: Record<string, () => AccountingConnector> = {
  EXCEL: () => new ExcelAccountingConnector(),
};

/** Kết nối đang dùng: theo biến môi trường KE_TOAN_BO_KET_NOI (mặc định EXCEL). Mã không có trong danh sách thì báo lỗi rõ. */
export function accountingConnector(code: string = process.env[CONNECTOR_ENV] || DEFAULT_CONNECTOR): AccountingConnector {
  const make = CONNECTORS[code];
  if (!make) throw new Error(`Chưa có bộ kết nối kế toán "${code}" (biến ${CONNECTOR_ENV}). Các bộ đang có: ${Object.keys(CONNECTORS).join(', ')}.`);
  return make();
}
