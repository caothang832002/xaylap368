// M5-3 (docs/44 mục 5): kiểu dữ liệu và hàm thuần của màn hình dòng tiền. Tiền là chuỗi số nguyên đồng từ máy chủ; giao diện
// KHÔNG tự tính tiền (thuế, công nợ, tuổi nợ, phần của 368 đều do máy chủ tính) — chỉ kiểm dạng nhập rồi gửi đi (docs/40 mục 4.2).
import type { Tone } from '../components/ui';
import { formatDate, formatMoney, parsePercentBp } from '../format';
import { parseMoneyInput } from '../payments/model';

export const CASHFLOW_TABS = [
  ['tong-hop', 'Ba mốc'],
  ['hoa-don', 'Hóa đơn'],
  ['thu-chi', 'Thu chi'],
  ['cong-no', 'Công nợ'],
  ['lien-danh', 'Liên danh'],
  ['du-bao', 'Dự báo'],
] as const;
export type CashflowTab = (typeof CASHFLOW_TABS)[number][0];
export const isCashflowTab = (value: string | undefined): value is CashflowTab => CASHFLOW_TABS.some(([code]) => code === value);

export interface Summary {
  chieu: 'THU' | 'CHI';
  daNghiemThu: string;
  nghiaVuHoaDon: { soChoLap: number; giaTriChoLap: string; soQuaHan: number; soMien: number };
  hoaDon: { soHoaDon: number; truocThue: string; thue: string; tong: string };
  thuChi: { soLan: number; tong: string; daPhanBo: string; chuaPhanBo: string };
  kyThanhToan: { id: string; periodNo: number; status: string; giaTri: string | null; daThuChi: string; conLai: string | null }[];
  /** M32-16f: nợ trên phiếu giá đầu kỳ của dự án (đích phân bổ tiền thu sau ngày chốt); null khi không có số đầu kỳ đã duyệt còn nợ. */
  noDauKy?: { id: string; ngayChot: string; noPhieuGia: string; daPhanBo: string; conLai: string } | null;
}

export interface Obligation {
  id: string;
  amount: string;
  arisenDate: string;
  dueDate: string | null;
  ruleCode: string | null;
  ruleVersion: number | null;
  trangThai: 'CHO_LAP' | 'DA_LAP' | 'MIEN' | 'HET_CAN_CU';
  exemptReason: string | null;
  soHoaDon: number;
  daLapSauThue: string;
  quaHan: boolean;
  soNgayQuaHan: number | null;
  bienBan: { id: string; so: string; phienBan: number } | null;
  canhBao: string[];
}

export interface Invoice {
  id: string;
  kind: 'GOC' | 'DIEU_CHINH' | 'THAY_THE';
  number: string;
  series: string;
  date: string;
  amountBeforeTax: string;
  vatRateBp: number | null;
  vatAmount: string;
  totalAmount: string;
  paymentPeriodId: string | null;
  obligationId: string | null;
  originalInvoiceId: string | null;
  note: string | null;
  cancelReason: string | null;
  trangThai: 'HIEU_LUC' | 'DA_HUY' | 'BI_THAY_THE';
  giaTriHieuLuc?: { truocThue: string; thue: string; tong: string };
  daPhanBo?: string;
  conLai?: string;
}

export interface CashEntry {
  id: string;
  direction: 'THU' | 'CHI';
  date: string;
  amount: string;
  documentRef: string;
  note: string | null;
  cancelReason: string | null;
  trangThai: 'HIEU_LUC' | 'DA_HUY';
  daPhanBo: string;
  chuaPhanBo: string;
  allocations: { id: string; invoiceId: string | null; paymentPeriodId: string | null; openingBalanceId?: string | null; amount: string }[];
}

export interface DebtItem {
  loai: 'KY' | 'HOA_DON';
  id: string;
  nhan: string;
  giaTri: string;
  dieuChinhHoaDon: string;
  daThuChi: string;
  conLai: string;
  conLai368: string;
  hanThanhToan: string | null;
  nguonHan: 'NHAP_TAY' | 'HOP_DONG' | 'MAC_DINH' | null;
  nhomTuoi: string;
  soNgayQuaHan: number | null;
}

export interface AgingRow {
  nhom: string;
  soKhoan: number;
  conLai: string;
  conLai368: string;
}

export interface Debt {
  loaiCongNo: 'PHAI_THU' | 'PHAI_TRA';
  doiTac: string | null;
  laLienDanh: boolean;
  soNgayThanhToan: number;
  nguonSoNgayThanhToan: 'HOP_DONG' | 'MAC_DINH';
  khoan: DebtItem[];
  tong: { giaTri: string; daThuChi: string; conLai: string; quaHan: string; thuTruocChuaPhanBo: string; congNoRong: string };
  phan368: { conLai: string; quaHan: string; thuTruocChuaPhanBo: string; congNoRong: string };
  tuoiNo: AgingRow[];
  canhBao: string[];
}

export interface JvOverview {
  phanBo: {
    id: string;
    cashEntryId: string;
    amount: string;
    status: 'CHO_DUYET' | 'DA_DUYET' | 'TU_CHOI';
    cachChia: string;
    note: string | null;
    decisionNote: string | null;
    createdAt: string;
    tongPhanBo: string;
    dong: { id: string; thanhVienId: string; thanhVien: string | null; la368: boolean; soTien: string; daChuyenNgay: string | null; chungTuChuyen: string | null }[];
  }[];
  theoThanhVien: { thanhVienId: string; thanhVien: string; vaiTro: string; la368: boolean; duocChia: string; daChuyen: string; conPhaiChuyen: string }[];
  tong: { daDuyet: string; phan368: string; conPhaiChuyenThanhVienKhac: string; choDuyet: string };
}

export interface Forecast {
  tuNgay: string;
  soNgay: number;
  quaHan: { thu: string; chi: string };
  khoang: { tuNgay: string; denNgay: string; thu: string; chi: string; rong: string; luyKe: string }[];
  trongKy: { thu: string; chi: string; rong: string };
  sauKy: { thu: string; chi: string };
  chuaCoHan: { thu: string; chi: string };
  khoanLon: { loai: 'THU' | 'CHI'; hanThanhToan: string | null; soTien: string; hopDong: string; khoan: string }[];
  ghiChu: string;
}

export interface ImportPreview {
  tep: string;
  loi: string[];
  daGhi: boolean;
  daGhiHoaDon?: number;
  daGhiThuChi?: number;
  canhBao?: string[];
  tom: { hoaDonMoi: number; hoaDonDaCo: number; thuChiMoi: number; thuChiDaCo: number };
}

export const OBLIGATION_LABELS: Record<Obligation['trangThai'], string> = { CHO_LAP: 'Chờ lập', DA_LAP: 'Đã lập', MIEN: 'Miễn', HET_CAN_CU: 'Hết căn cứ' };
export const OBLIGATION_TONE: Record<Obligation['trangThai'], Tone> = { CHO_LAP: 'cho', DA_LAP: 'dat', MIEN: 'nhap', HET_CAN_CU: 'nhap' };
export const INVOICE_KIND_LABELS: Record<Invoice['kind'], string> = { GOC: 'Gốc', DIEU_CHINH: 'Điều chỉnh', THAY_THE: 'Thay thế' };
export const RECORD_STATE_LABELS: Record<string, string> = { HIEU_LUC: 'Hiệu lực', DA_HUY: 'Đã hủy', BI_THAY_THE: 'Bị thay thế' };
export const RECORD_STATE_TONE: Record<string, Tone> = { HIEU_LUC: 'dat', DA_HUY: 'nhap', BI_THAY_THE: 'nhap' };
export const DUE_SOURCE_LABELS: Record<string, string> = { NHAP_TAY: 'ghi tay', HOP_DONG: 'theo số ngày của hợp đồng', MAC_DINH: 'theo số ngày mặc định' };

/** Nhãn nhóm tuổi nợ từ mã của máy chủ: "0-30" → "Quá hạn 0–30 ngày", "TREN_90" → "Quá hạn trên 90 ngày". */
export function agingLabel(code: string): string {
  if (code === 'CHUA_CO_HAN') return 'Chưa có hạn';
  if (code === 'CHUA_DEN_HAN') return 'Chưa đến hạn';
  if (code === 'DA_TRA_DU') return 'Đã đủ';
  const over = /^TREN_(\d+)$/.exec(code);
  if (over) return `Quá hạn trên ${over[1]} ngày`;
  const range = /^(\d+)-(\d+)$/.exec(code);
  return range ? `Quá hạn ${range[1]}–${range[2]} ngày` : code;
}

export function agingTone(code: string): Tone {
  if (code === 'CHUA_DEN_HAN' || code === 'DA_TRA_DU') return 'dat';
  if (code === 'CHUA_CO_HAN') return 'nhap';
  return /^0-/.test(code) ? 'cho' : 'loi';
}

export interface InvoiceForm {
  loai: Invoice['kind'];
  kyHieu: string;
  so: string;
  ngay: string;
  truocThue: string;
  thueSuat: string;
  thue: string;
  nghiaVuId: string;
  kyThanhToanId: string;
  hoaDonGocId: string;
  ghiChu: string;
}

export const EMPTY_INVOICE_FORM: InvoiceForm = { loai: 'GOC', kyHieu: '', so: '', ngay: '', truocThue: '', thueSuat: '', thue: '', nghiaVuId: '', kyThanhToanId: '', hoaDonGocId: '', ghiChu: '' };

/** Ô nhập của form hóa đơn → dữ liệu gửi máy chủ. Tiền thuế bỏ trống thì KHÔNG gửi, để máy chủ tính theo thuế suất. */
export function toInvoicePayload(form: InvoiceForm): Record<string, unknown> {
  if (!form.kyHieu.trim() || !form.so.trim()) throw new Error('Cần ghi ký hiệu và số hóa đơn.');
  if (!form.ngay) throw new Error('Cần chọn ngày hóa đơn.');
  const adjust = form.loai === 'DIEU_CHINH';
  const amount = parseMoneyInput(form.truocThue, 'Giá trị trước thuế', adjust);
  if (amount === '0' || amount === '-0') throw new Error(adjust ? 'Giá trị điều chỉnh phải khác 0 (số âm là điều chỉnh giảm).' : 'Giá trị trước thuế phải lớn hơn 0.');
  if (form.loai !== 'GOC' && !form.hoaDonGocId) throw new Error('Hóa đơn điều chỉnh, thay thế phải chọn hóa đơn gốc.');
  const payload: Record<string, unknown> = { loai: form.loai, kyHieu: form.kyHieu.trim(), so: form.so.trim(), ngay: form.ngay, giaTriTruocThue: amount, thueSuatPhanVan: parsePercentBp(form.thueSuat, 'Thuế suất'), ghiChu: form.ghiChu.trim() || null };
  if (form.thue.trim() !== '') payload.thue = parseMoneyInput(form.thue, 'Tiền thuế', adjust);
  if (form.loai !== 'GOC') payload.hoaDonGocId = form.hoaDonGocId;
  // Hóa đơn điều chỉnh luôn theo nghĩa vụ và kỳ của hóa đơn gốc: không gửi hai trường này.
  if (!adjust) {
    if (form.nghiaVuId) payload.nghiaVuId = form.nghiaVuId;
    if (form.kyThanhToanId) payload.kyThanhToanId = form.kyThanhToanId;
  }
  return payload;
}

export interface CashForm {
  ngay: string;
  soTien: string;
  chungTu: string;
  ghiChu: string;
  /** "" = chưa phân bổ; "hd:<mã>" = vào hóa đơn; "ky:<mã>" = vào kỳ thanh toán; "dk:<mã>" = vào nợ phiếu giá đầu kỳ (M32-16f). */
  dich: string;
  soTienPhanBo: string;
}

export const EMPTY_CASH_FORM: CashForm = { ngay: '', soTien: '', chungTu: '', ghiChu: '', dich: '', soTienPhanBo: '' };

/** Đích phân bổ đã chọn → một dòng phân bổ gửi máy chủ. */
export type AllocationPayload = { hoaDonId?: string; kyThanhToanId?: string; noDauKyId?: string; soTien: string };

export function toAllocation(dich: string, amount: string): AllocationPayload {
  const [kind, id] = [dich.slice(0, 2), dich.slice(3)];
  if ((kind !== 'hd' && kind !== 'ky' && kind !== 'dk') || !id) throw new Error('Cần chọn hóa đơn hoặc kỳ thanh toán để phân bổ.');
  if (amount === '0') throw new Error('Số tiền phân bổ phải lớn hơn 0.');
  return kind === 'hd' ? { hoaDonId: id, soTien: amount } : kind === 'ky' ? { kyThanhToanId: id, soTien: amount } : { noDauKyId: id, soTien: amount };
}

/** Form ghi thu chi → dữ liệu gửi máy chủ. Chọn đích mà bỏ trống số phân bổ thì phân bổ cả lần thu chi. */
export function toCashPayload(form: CashForm): Record<string, unknown> {
  if (!form.ngay) throw new Error('Cần chọn ngày thu chi.');
  const amount = parseMoneyInput(form.soTien, 'Số tiền');
  if (amount === '0') throw new Error('Số tiền phải lớn hơn 0.');
  if (!form.chungTu.trim()) throw new Error('Cần ghi số chứng từ.');
  const payload: Record<string, unknown> = { ngay: form.ngay, soTien: amount, chungTu: form.chungTu.trim(), ghiChu: form.ghiChu.trim() || null };
  if (form.dich) payload.phanBo = [toAllocation(form.dich, form.soTienPhanBo.trim() === '' ? amount : parseMoneyInput(form.soTienPhanBo, 'Số tiền phân bổ'))];
  return payload;
}

/** Thêm một dòng phân bổ vào các phân bổ đang có của một lần thu chi (cùng đích thì thay số tiền). */
export function mergeAllocation(entry: CashEntry, dich: string, amountText: string): AllocationPayload[] {
  const added = toAllocation(dich, parseMoneyInput(amountText, 'Số tiền phân bổ'));
  const kept = entry.allocations
    .filter((a) => !(added.hoaDonId && a.invoiceId === added.hoaDonId) && !(added.kyThanhToanId && a.paymentPeriodId === added.kyThanhToanId) && !(added.noDauKyId && a.openingBalanceId === added.noDauKyId))
    .map((a): AllocationPayload => (a.invoiceId ? { hoaDonId: a.invoiceId, soTien: a.amount } : a.paymentPeriodId ? { kyThanhToanId: a.paymentPeriodId, soTien: a.amount } : { noDauKyId: a.openingBalanceId!, soTien: a.amount }));
  return [...kept, added];
}

/** M32-16f: đích "nợ phiếu giá đầu kỳ" trong ô chọn phân bổ (máy chủ còn kiểm: ngày thu sau ngày chốt, không vượt nợ còn lại). */
export function openingTarget(o: NonNullable<Summary['noDauKy']>): { value: string; text: string } {
  return { value: `dk:${o.id}`, text: `Nợ phiếu giá đầu kỳ (đến ${formatDate(o.ngayChot)}, còn ${formatMoney(o.conLai)} đ) — chỉ tiền thu sau ngày chốt` };
}
