// M9-5 (docs/45 mục 5): kiểu dữ liệu và hàm thuần của màn hình vật tư – kho. Số lượng, tiền là chuỗi từ máy chủ; giao diện
// KHÔNG tự tính tồn, giá bình quân, định mức, công nợ, không tự đối chiếu ba chiều — chỉ kiểm dạng nhập rồi gửi đi.
// Che giá (docs/45 mục 4): máy chủ không trả đơn giá, giá trị cho thủ kho, chỉ huy trưởng; màn hình chỉ ẩn cột theo cờ `daCheGia`.
import type { Tone } from '../components/ui';
import { canDo, type Me } from '../components/common';
import { parseQuantityInput } from '../diary/model';

/** Các thẻ của màn hình kho kèm quyền để hiện thẻ (có một trong các quyền là thấy; máy chủ vẫn là nơi quyết định). */
export const STOCK_TABS = [
  ['ton-kho', 'Tồn kho', ['KHO_XEM']],
  ['phieu', 'Nhập, xuất', ['KHO_XEM']],
  ['de-xuat', 'Đề xuất', ['KHO_XEM', 'VAT_TU_DE_XUAT', 'VAT_TU_DE_XUAT_DUYET', 'DON_MUA_XEM']],
  ['dinh-muc', 'Định mức', ['KHO_XEM']],
  ['don-mua', 'Đơn mua', ['DON_MUA_XEM']],
  ['hoa-don', 'Đối chiếu ba chiều', ['CONG_NO_NCC_XEM']],
  ['cong-no', 'Công nợ nhà cung cấp', ['CONG_NO_NCC_XEM']],
] as const;
export type StockTab = (typeof STOCK_TABS)[number][0];
export const isStockTab = (value: string | undefined): value is StockTab => STOCK_TABS.some(([code]) => code === value);
/** Quyền để hiện mục "Vật tư kho" trên menu. */
export const STOCK_MENU_PERMISSIONS = [...new Set(STOCK_TABS.flatMap(([, , permissions]) => permissions))];

/** Các thẻ người dùng được thấy ở một dự án. Chưa tải được thông tin người dùng thì hiện đủ; máy chủ sẽ từ chối nếu thiếu quyền. */
export function visibleStockTabs(me: Me | null, projectId: string): (readonly [StockTab, string])[] {
  return STOCK_TABS.filter(([, , permissions]) => me === null || permissions.some((p) => canDo(me, p, projectId))).map(([code, text]) => [code, text] as const);
}

export interface Warehouse {
  id: string;
  projectId: string | null;
  ma: string;
  ten: string;
  loai: 'CONG_TRINH' | 'CONG_TY';
  diaDiem: string | null;
  dangDung: boolean;
}

export interface StockRow {
  khoId: string;
  vatTuId: string;
  ma: string;
  ten: string;
  donVi: string;
  nhom: string | null;
  soLuong: string;
  giaTri: string | null;
  giaBinhQuan: string | null;
}

export interface ProjectStock {
  projectId: string;
  daCheGia: boolean;
  kho: { kho: Warehouse; dong: StockRow[] }[];
}

export interface Material {
  id: string;
  ma: string;
  ten: string;
  donVi: string;
  nhom: string | null;
}

export type VoucherKind = 'PHIEU_NHAP' | 'PHIEU_XUAT' | 'PHIEU_HOAN' | 'DIEU_CHUYEN' | 'KIEM_KE' | 'DIEU_CHINH';
export const VOUCHER_KIND_LABELS: Record<VoucherKind, string> = { PHIEU_NHAP: 'Phiếu nhập', PHIEU_XUAT: 'Phiếu xuất', PHIEU_HOAN: 'Phiếu hoàn', DIEU_CHUYEN: 'Điều chuyển', KIEM_KE: 'Kiểm kê', DIEU_CHINH: 'Điều chỉnh' };
export const ISSUE_TARGET_LABELS: Record<string, string> = { HANG_MUC: 'Hạng mục', TO_DOI: 'Tổ đội', THAU_PHU: 'Thầu phụ (cấp hộ)' };
export const VOUCHER_STATUS_LABELS: Record<string, string> = { NHAP: 'Nháp', DA_GHI_SO: 'Đã ghi sổ' };
export const VOUCHER_STATUS_TONE: Record<string, Tone> = { NHAP: 'nhap', DA_GHI_SO: 'dat' };

export interface VoucherHeader {
  id: string;
  projectId: string | null;
  khoId: string;
  loai: VoucherKind;
  soPhieu: string;
  trangThai: 'NHAP' | 'DA_GHI_SO';
  ngay: string;
  khoNhanId: string | null;
  nhaCungCapId: string | null;
  donMuaId: string | null;
  soChungTu: string | null;
  doiTuongXuat: 'HANG_MUC' | 'TO_DOI' | 'THAU_PHU' | null;
  hangMucId: string | null;
  toDoi: string | null;
  hopDongThauPhuId: string | null;
  lyDo: string | null;
  ghiChu: string | null;
  nguoiLapId: string | null;
  ghiSoLuc: string | null;
  nguoiDuyetVuotDinhMucId: string | null;
  soDong?: number;
}

export interface VoucherLine {
  id: string;
  vatTuId: string;
  maVatTu: string;
  tenVatTu: string;
  donVi: string;
  soLuong: string;
  soLuongChungTu: string | null;
  chenhLechChungTu: string | null;
  donGia: string | null;
  giaTri: string | null;
  coDonGia: boolean;
  soLo: string | null;
  mucVuotDinhMuc: number | null;
}

export interface Voucher extends VoucherHeader {
  daCheGia: boolean;
  tongGiaTri: string | null;
  dong: VoucherLine[];
  /** Chỉ có ở phiếu xuất còn nháp: đối chiếu định mức theo số liệu hiện tại. */
  dinhMuc?: { canhBao: { dongId: string; muc: number; noiDung: string | null }[]; canDuyet: boolean; daDuyet: boolean };
}

export interface AwaitingOrder {
  id: string;
  so: string;
  ngay: string;
  nhaCungCap: string;
  ngayGiaoDuKien: string | null;
  dong: { dongDonMuaId: string; vatTuId: string; maVatTu: string; tenVatTu: string; donVi: string; soLuongDat: string; daNhan: string; conNhan: string }[];
}

export type RequisitionStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'TU_CHOI' | 'HUY';
export const FLOW_TONE: Record<string, Tone> = { NHAP: 'nhap', CHO_DUYET: 'cho', DA_DUYET: 'dat', TU_CHOI: 'loi', HUY: 'nhap', DA_DONG: 'nhap', GIU_LAI: 'loi' };
export const FLOW_LABELS: Record<string, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', TU_CHOI: 'Từ chối', HUY: 'Đã hủy', DA_DONG: 'Đã đóng', GIU_LAI: 'Giữ lại (lệch)' };

export interface RequisitionHeader {
  id: string;
  so: string;
  trangThai: RequisitionStatus;
  ngay: string;
  ghiChu: string | null;
  giaiTrinh: string | null;
  nguoiLapId: string | null;
  ghiChuQuyetDinh: string | null;
  soDong?: number;
}

export interface Requisition extends RequisitionHeader {
  vuotNhuCau: boolean;
  dong: {
    id: string; vatTuId: string; maVatTu: string; tenVatTu: string; donVi: string; soLuong: string; soLuongDuyet: string | null; ngayCan: string | null; ghiChu: string | null;
    daDatMua: string; daNhan: string; conDuocMua: string | null; donMua: { id: string; so: string; trangThai: string }[];
    dinhMuc: { vuot: boolean; noiDung: string } | null;
  }[];
}

export interface NormComparison {
  ngay: string;
  cauHinh: { mucCanhBaoPhanVan: number; mucCanDuyetPhanVan: number; coSo: string; laMacDinh: boolean };
  dong: {
    dongBoqKey: string; maDong: string | null; noiDung: string; donViDong: string; vatTuId: string; maVatTu: string; tenVatTu: string; donVi: string;
    coDinhMuc: boolean; dinhMuc: string | null; nhuCau: string; duocPhep: string; daXuat: string; conDuocDung: string; tyLePhanVan: number | null; mucVuot: number; daDeXuat: string; conDuocDeXuat: string | null;
  }[];
  theoVatTu: { vatTuId: string; maVatTu: string; tenVatTu: string; donVi: string; nhuCau: string; duocPhep: string; daXuat: string; conDuocDung: string; tonKhoDuAn: string }[];
}

export interface PurchaseOrderHeader {
  id: string;
  so: string;
  trangThai: 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'DA_DONG' | 'HUY';
  ngay: string;
  nhaCungCapId: string;
  nhaCungCap: string;
  thueSuatPhanVan: number | null;
  tongTruocThue: string;
  tienThue: string;
  tong: string;
  dieuKhoanThanhToan: string | null;
  ngayGiaoDuKien: string | null;
  nguoiLapId: string | null;
  ghiChuQuyetDinh: string | null;
  lyDoDong: string | null;
  soDong?: number;
}

export interface PurchaseOrder extends PurchaseOrderHeader {
  bacDuyet: { denGiaTri: string | null; vaiTro: string[] };
  dong: { id: string; maVatTu: string; tenVatTu: string; donVi: string; soLuong: string; donGia: string; thanhTien: string; daNhan: string; conNhan: string; soDeXuat: string | null; goiYGia: { noiDung: string } | null }[];
  phieuNhap: { id: string; soPhieu: string; trangThai: string; ngay: string }[];
}

export interface MatchLine {
  dongId: string;
  soLuongHoaDon: string;
  luyKeHoaDon: string;
  soLuongDat: string;
  soLuongDaNhap: string;
  donGiaHoaDon: string;
  donGiaDonMua: string;
  khop: boolean;
  lech: { ma: string; noiDung: string }[];
}

export interface SupplierInvoiceHeader {
  id: string;
  donMuaId: string;
  soDonMua: string;
  nhaCungCapId: string;
  nhaCungCap: string;
  so: string;
  kyHieu: string;
  ngay: string;
  hanThanhToan: string | null;
  truocThue: string;
  tienThue: string;
  tong: string;
  trangThai: 'GIU_LAI' | 'CHO_DUYET' | 'DA_DUYET' | 'HUY';
  daTra: string;
  conPhaiTra: string;
  nguoiLapId: string | null;
  lyDoHuy: string | null;
}

export interface SupplierInvoice extends SupplierInvoiceHeader {
  canhBao: string[];
  doiChieu: { khop: boolean; dungSai: { soLuongPhanVan: number; giaPhanVan: number }; dong: MatchLine[] } | null;
  dong: { id: string; maVatTu: string; tenVatTu: string; donVi: string; soLuong: string; donGia: string; thanhTien: string }[];
}

export interface SupplierDebtRow {
  nhaCungCapId?: string;
  nhaCungCap?: string;
  giaTriDonMua: string;
  hangDaNhap: string;
  hoaDonTong: string;
  hoaDonGiuLai: string;
  hoaDonChoDuyet: string;
  hoaDonDuocDuyetTra: string;
  hangVeChuaHoaDon: string;
  daChi: string;
  traTruoc: string;
  conPhaiTra: string;
  conPhaiTraSauTraTruoc: string;
  tuoiNo: Record<string, string>;
}

export interface SupplierDebtReport {
  ngayXet: string;
  mocTuoiNoNgay: number[];
  nhaCungCap: SupplierDebtRow[];
  tong: SupplierDebtRow;
}

/** Viết thường chữ đầu để ghép vào câu báo lỗi, giữ nguyên phần còn lại (tên vật tư, mã). */
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** Số lượng bắt buộc lớn hơn 0 từ ô nhập ("12,5" → "12.5"). */
export function requiredQuantity(text: string, fieldName: string): string {
  const value = parseQuantityInput(text, fieldName);
  if (value === null) throw new Error(`Cần nhập ${lowerFirst(fieldName)}.`);
  if (/^0+(\.0+)?$/.test(value)) throw new Error(`${fieldName} phải lớn hơn 0.`);
  return value;
}

export interface ReceiptForm {
  ngay: string;
  soChungTu: string;
  /** Số lượng thực nhận và số lô theo mã dòng đơn mua; dòng để trống là không nhận lần này. */
  dong: Record<string, { soLuong: string; soLo: string }>;
}

/** Phiếu nhập theo đơn mua: chỉ gửi các dòng có ghi số lượng. Không gửi giá — giá lấy từ đơn mua ở máy chủ. */
export function toReceiptPayload(order: AwaitingOrder, form: ReceiptForm) {
  if (!form.ngay) throw new Error('Cần nhập ngày nhập kho.');
  const lines = order.dong
    .filter((d) => (form.dong[d.dongDonMuaId]?.soLuong ?? '').trim() !== '')
    .map((d) => ({ dongDonMuaId: d.dongDonMuaId, soLuong: requiredQuantity(form.dong[d.dongDonMuaId].soLuong, `Số lượng thực nhận của ${d.tenVatTu}`), soLo: form.dong[d.dongDonMuaId].soLo.trim() || null }));
  if (lines.length === 0) throw new Error('Cần ghi số lượng thực nhận cho ít nhất một dòng.');
  return { loai: 'PHIEU_NHAP', ngay: form.ngay, donMuaId: order.id, soChungTu: form.soChungTu.trim() || null, dong: lines };
}

export interface IssueForm {
  ngay: string;
  doiTuong: '' | 'HANG_MUC' | 'TO_DOI' | 'THAU_PHU';
  hangMucId: string;
  toDoi: string;
  hopDongThauPhuId: string;
  lyDo: string;
  dong: { vatTuId: string; soLuong: string }[];
}
export const EMPTY_ISSUE_FORM: IssueForm = { ngay: '', doiTuong: '', hangMucId: '', toDoi: '', hopDongThauPhuId: '', lyDo: '', dong: [{ vatTuId: '', soLuong: '' }] };

/** Phiếu xuất: phải ghi xuất cho ai (hạng mục, tổ đội hay thầu phụ) và ít nhất một dòng vật tư. */
export function toIssuePayload(form: IssueForm) {
  if (!form.ngay) throw new Error('Cần nhập ngày xuất kho.');
  if (!form.doiTuong) throw new Error('Cần chọn xuất cho hạng mục, tổ đội hay thầu phụ.');
  if (form.doiTuong === 'HANG_MUC' && !form.hangMucId) throw new Error('Cần chọn hạng mục nhận vật tư.');
  if (form.doiTuong === 'TO_DOI' && !form.toDoi.trim()) throw new Error('Cần ghi tên tổ đội nhận vật tư.');
  if (form.doiTuong === 'THAU_PHU' && !form.hopDongThauPhuId) throw new Error('Cần chọn hợp đồng giao thầu của thầu phụ nhận vật tư.');
  const lines = form.dong.filter((d) => d.vatTuId || d.soLuong.trim() !== '').map((d, i) => {
    if (!d.vatTuId) throw new Error(`Dòng ${i + 1}: cần chọn vật tư.`);
    return { vatTuId: d.vatTuId, soLuong: requiredQuantity(d.soLuong, `Số lượng dòng ${i + 1}`) };
  });
  if (lines.length === 0) throw new Error('Phiếu xuất phải có ít nhất một dòng vật tư.');
  return {
    loai: 'PHIEU_XUAT', ngay: form.ngay, doiTuongXuat: form.doiTuong,
    hangMucId: form.doiTuong === 'HANG_MUC' ? form.hangMucId : null, toDoi: form.doiTuong === 'TO_DOI' ? form.toDoi.trim() : null, hopDongThauPhuId: form.doiTuong === 'THAU_PHU' ? form.hopDongThauPhuId : null,
    lyDo: form.lyDo.trim() || null, dong: lines,
  };
}

export interface RequisitionForm {
  ngay: string;
  ghiChu: string;
  giaiTrinh: string;
  dong: { vatTuId: string; soLuong: string; ngayCan: string }[];
}
export const EMPTY_REQUISITION_FORM: RequisitionForm = { ngay: '', ghiChu: '', giaiTrinh: '', dong: [{ vatTuId: '', soLuong: '', ngayCan: '' }] };

export function toRequisitionPayload(form: RequisitionForm) {
  if (!form.ngay) throw new Error('Cần nhập ngày đề xuất.');
  const lines = form.dong.filter((d) => d.vatTuId || d.soLuong.trim() !== '').map((d, i) => {
    if (!d.vatTuId) throw new Error(`Dòng ${i + 1}: cần chọn vật tư.`);
    if (d.ngayCan && d.ngayCan < form.ngay) throw new Error(`Dòng ${i + 1}: ngày cần không được trước ngày đề xuất.`);
    return { vatTuId: d.vatTuId, soLuong: requiredQuantity(d.soLuong, `Số lượng dòng ${i + 1}`), ngayCan: d.ngayCan || null };
  });
  if (lines.length === 0) throw new Error('Đề xuất phải có ít nhất một dòng vật tư.');
  return { ngay: form.ngay, ghiChu: form.ghiChu.trim() || null, giaiTrinh: form.giaiTrinh.trim() || null, dong: lines };
}

/** Màu của mức vượt định mức: 0 trong định mức, 1 cảnh báo, 2 cần duyệt. */
export function normTone(level: number | null): Tone {
  return level === 2 ? 'loi' : level === 1 ? 'cho' : 'dat';
}
export const NORM_LEVEL_LABELS: Record<number, string> = { 0: 'Trong định mức', 1: 'Vượt — cảnh báo', 2: 'Vượt — cần duyệt' };

/** Nhãn nhóm tuổi nợ: '0-30' → 'Quá hạn 0–30 ngày'. */
export function supplierAgingLabel(group: string): string {
  if (group === 'CHUA_CO_HAN') return 'Chưa có hạn';
  if (group === 'CHUA_DEN_HAN') return 'Chưa đến hạn';
  if (group.startsWith('TREN_')) return `Quá hạn trên ${group.slice(5)} ngày`;
  return `Quá hạn ${group.replace('-', '–')} ngày`;
}

// ---------------------------------------------------------------- M9-6: biểu mẫu lập đơn mua, nhập hóa đơn, ghi chi, phiếu khác

export interface Supplier {
  id: string;
  ma: string;
  ten: string;
}

export interface OpenRequisitionLine {
  dongDeXuatId: string;
  soDeXuat: string;
  vatTuId: string;
  maVatTu: string;
  tenVatTu: string;
  donVi: string;
  soLuongDuyet: string;
  daDatMua: string;
  conDuocMua: string;
  ngayCan: string | null;
}

/** Tiền người dùng gõ ("1.500.000") → chuỗi số nguyên đồng; ô trống là lỗi. Không qua số thực. */
export function requiredMoney(text: string, fieldName: string, allowZero = true): string {
  const value = text.replace(/[\s.]/g, '');
  if (value === '') throw new Error(`Cần nhập ${lowerFirst(fieldName)}.`);
  if (!/^\d+$/.test(value)) throw new Error(`${fieldName} phải là số nguyên đồng không âm (ví dụ 1.250.000).`);
  const clean = value.replace(/^0+(?=\d)/, '');
  if (!allowZero && clean === '0') throw new Error(`${fieldName} phải lớn hơn 0.`);
  return clean;
}

/** Thuế suất người dùng gõ theo phần trăm ("10", "8") → phần vạn; ô trống → null (không tính thuế). */
export function optionalRateBp(text: string, fieldName = 'Thuế suất'): number | null {
  const value = text.trim();
  if (value === '') return null;
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value);
  const bp = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : -1;
  if (bp < 0 || bp > 10_000) throw new Error(`${fieldName} phải là số phần trăm từ 0 đến 100.`);
  return bp;
}

export interface OrderForm {
  nhaCungCapId: string;
  ngay: string;
  thueSuat: string;
  ngayGiaoDuKien: string;
  dieuKhoanThanhToan: string;
  /** Theo mã dòng đề xuất; dòng để trống số lượng là không mua ở đơn này. */
  dong: Record<string, { soLuong: string; donGia: string }>;
}
export const EMPTY_ORDER_FORM: OrderForm = { nhaCungCapId: '', ngay: '', thueSuat: '', ngayGiaoDuKien: '', dieuKhoanThanhToan: '', dong: {} };

/** Đơn mua: mua theo các dòng đề xuất đã duyệt; chỉ gửi dòng có ghi số lượng. Tiền và hạn mức duyệt do máy chủ tính. */
export function toOrderPayload(open: readonly OpenRequisitionLine[], form: OrderForm) {
  if (!form.nhaCungCapId) throw new Error('Cần chọn nhà cung cấp.');
  if (!form.ngay) throw new Error('Cần nhập ngày đơn mua.');
  const lines = open
    .filter((l) => (form.dong[l.dongDeXuatId]?.soLuong ?? '').trim() !== '')
    .map((l) => ({ dongDeXuatId: l.dongDeXuatId, soLuong: requiredQuantity(form.dong[l.dongDeXuatId].soLuong, `Số lượng mua ${l.tenVatTu}`), donGia: requiredMoney(form.dong[l.dongDeXuatId].donGia ?? '', `Đơn giá ${l.tenVatTu}`) }));
  if (lines.length === 0) throw new Error('Cần ghi số lượng mua cho ít nhất một dòng đề xuất.');
  return {
    ngay: form.ngay, nhaCungCapId: form.nhaCungCapId, thueSuatPhanVan: optionalRateBp(form.thueSuat, 'Thuế suất GTGT'),
    dieuKhoanThanhToan: form.dieuKhoanThanhToan.trim() || null, ngayGiaoDuKien: form.ngayGiaoDuKien || null, dong: lines,
  };
}

export interface SupplierInvoiceForm {
  donMuaId: string;
  kyHieu: string;
  so: string;
  ngay: string;
  hanThanhToan: string;
  thueSuat: string;
  tienThue: string;
  /** Theo mã dòng đơn mua. */
  dong: Record<string, { soLuong: string; donGia: string }>;
}
export const EMPTY_SUPPLIER_INVOICE_FORM: SupplierInvoiceForm = { donMuaId: '', kyHieu: '', so: '', ngay: '', hanThanhToan: '', thueSuat: '', tienThue: '', dong: {} };

/**
 * Hóa đơn nhà cung cấp: nhập đúng số lượng và đơn giá GHI TRÊN HÓA ĐƠN (không lấy sẵn từ đơn mua) — máy chủ đối chiếu ba chiều.
 * Tiền thuế để trống thì máy chủ tính theo thuế suất.
 */
export function toSupplierInvoicePayload(orderLines: readonly { id: string; tenVatTu: string }[], form: SupplierInvoiceForm) {
  if (!form.donMuaId) throw new Error('Cần chọn đơn mua của hóa đơn.');
  if (!form.kyHieu.trim() || !form.so.trim()) throw new Error('Cần ghi ký hiệu và số hóa đơn.');
  if (!form.ngay) throw new Error('Cần nhập ngày hóa đơn.');
  if (form.hanThanhToan && form.hanThanhToan < form.ngay) throw new Error('Hạn thanh toán không được trước ngày hóa đơn.');
  const lines = orderLines
    .filter((l) => (form.dong[l.id]?.soLuong ?? '').trim() !== '')
    .map((l) => ({ dongDonMuaId: l.id, soLuong: requiredQuantity(form.dong[l.id].soLuong, `Số lượng trên hóa đơn của ${l.tenVatTu}`), donGia: requiredMoney(form.dong[l.id].donGia ?? '', `Đơn giá trên hóa đơn của ${l.tenVatTu}`) }));
  if (lines.length === 0) throw new Error('Cần ghi số lượng trên hóa đơn cho ít nhất một dòng.');
  return {
    donMuaId: form.donMuaId, so: form.so.trim(), kyHieu: form.kyHieu.trim(), ngay: form.ngay, hanThanhToan: form.hanThanhToan || null,
    thueSuatPhanVan: optionalRateBp(form.thueSuat, 'Thuế suất GTGT'), ...(form.tienThue.trim() === '' ? {} : { tienThue: requiredMoney(form.tienThue, 'Tiền thuế') }), dong: lines,
  };
}

export interface SupplierPayment {
  id: string;
  nhaCungCapId: string;
  nhaCungCap: string;
  donMuaId: string | null;
  ngay: string;
  soTien: string;
  chungTu: string;
  ghiChu: string | null;
  trangThai: 'HIEU_LUC' | 'DA_HUY';
  daPhanBo: string;
  traTruoc: string;
  phanBo: { hoaDonId: string; soHoaDon: string; kyHieu: string; soTien: string }[];
  lyDoHuy: string | null;
}

export interface SupplierPaymentForm {
  nhaCungCapId: string;
  ngay: string;
  soTien: string;
  chungTu: string;
  donMuaId: string;
  hoaDonId: string;
  soTienPhanBo: string;
}
export const EMPTY_SUPPLIER_PAYMENT_FORM: SupplierPaymentForm = { nhaCungCapId: '', ngay: '', soTien: '', chungTu: '', donMuaId: '', hoaDonId: '', soTienPhanBo: '' };

/**
 * Lần chi cho nhà cung cấp. Chọn hóa đơn thì phân bổ vào hóa đơn đó (để trống số phân bổ = phân bổ hết số tiền chi). Không
 * chọn hóa đơn là tiền trả trước: phải chọn đơn mua làm căn cứ (máy chủ cũng kiểm tra).
 */
export function toSupplierPaymentPayload(form: SupplierPaymentForm) {
  if (!form.nhaCungCapId) throw new Error('Cần chọn nhà cung cấp.');
  if (!form.ngay) throw new Error('Cần nhập ngày chi.');
  const amount = requiredMoney(form.soTien, 'Số tiền chi', false);
  if (!form.chungTu.trim()) throw new Error('Cần ghi số chứng từ chi.');
  if (!form.hoaDonId && !form.donMuaId) throw new Error('Chưa chọn hóa đơn để trả thì đây là tiền trả trước: cần chọn đơn mua làm căn cứ.');
  const allocated = form.hoaDonId ? (form.soTienPhanBo.trim() === '' ? amount : requiredMoney(form.soTienPhanBo, 'Số tiền phân bổ', false)) : null;
  if (allocated !== null && BigInt(allocated) > BigInt(amount)) throw new Error('Số tiền phân bổ không được lớn hơn số tiền chi.');
  if (allocated !== null && allocated !== amount && !form.donMuaId) throw new Error('Phần chưa phân bổ là tiền trả trước: cần chọn đơn mua làm căn cứ.');
  return {
    nhaCungCapId: form.nhaCungCapId, ngay: form.ngay, soTien: amount, chungTu: form.chungTu.trim(), donMuaId: form.donMuaId || null,
    ...(allocated === null ? {} : { phanBo: [{ hoaDonId: form.hoaDonId, soTien: allocated }] }),
  };
}

/** Thêm một khoản phân bổ vào các phân bổ đang có của một lần chi (cùng hóa đơn thì thay số), để gửi lại toàn bộ. */
export function mergeSupplierAllocation(payment: Pick<SupplierPayment, 'phanBo'>, invoiceId: string, amountText: string) {
  if (!invoiceId) throw new Error('Cần chọn hóa đơn để phân bổ.');
  const amount = requiredMoney(amountText, 'Số tiền phân bổ', false);
  return [...payment.phanBo.filter((a) => a.hoaDonId !== invoiceId).map((a) => ({ hoaDonId: a.hoaDonId, soTien: a.soTien })), { hoaDonId: invoiceId, soTien: amount }];
}

export type OtherVoucherKind = 'DIEU_CHUYEN' | 'KIEM_KE' | 'DIEU_CHINH';
export interface OtherVoucherForm {
  loai: '' | OtherVoucherKind;
  ngay: string;
  khoNhanId: string;
  lyDo: string;
  dong: { vatTuId: string; soLuong: string }[];
}
export const EMPTY_OTHER_VOUCHER_FORM: OtherVoucherForm = { loai: '', ngay: '', khoNhanId: '', lyDo: '', dong: [{ vatTuId: '', soLuong: '' }] };
export const OTHER_VOUCHER_HINTS: Record<OtherVoucherKind, string> = {
  DIEU_CHUYEN: 'Chuyển vật tư sang kho khác của công trình: ra khỏi kho này và vào kho nhận cùng lúc, cùng giá trị.',
  KIEM_KE: 'Ghi số ĐẾM ĐƯỢC của từng vật tư. Khi ghi sổ, phần mềm tự sinh chênh lệch so với sổ. Phải do người khác duyệt ghi sổ.',
  DIEU_CHINH: 'Số lượng có dấu: số âm là giảm tồn, số dương là tăng tồn. Phải ghi lý do và do người khác duyệt ghi sổ.',
};

/** Phiếu điều chuyển, kiểm kê, điều chỉnh. Điều chỉnh nhận số âm; kiểm kê nhận số 0 (đếm không còn). */
export function toOtherVoucherPayload(form: OtherVoucherForm) {
  if (!form.loai) throw new Error('Cần chọn loại phiếu.');
  if (!form.ngay) throw new Error('Cần nhập ngày phiếu.');
  if (form.loai === 'DIEU_CHUYEN' && !form.khoNhanId) throw new Error('Cần chọn kho nhận.');
  if (form.loai === 'DIEU_CHINH' && !form.lyDo.trim()) throw new Error('Phiếu điều chỉnh phải ghi lý do.');
  const kind = form.loai;
  const lines = form.dong.filter((d) => d.vatTuId || d.soLuong.trim() !== '').map((d, i) => {
    if (!d.vatTuId) throw new Error(`Dòng ${i + 1}: cần chọn vật tư.`);
    const text = d.soLuong.trim();
    const negative = kind === 'DIEU_CHINH' && text.startsWith('-');
    const value = parseQuantityInput(negative ? text.slice(1) : text, `Số lượng dòng ${i + 1}`);
    if (value === null) throw new Error(`Dòng ${i + 1}: cần nhập số lượng.`);
    if (kind !== 'KIEM_KE' && /^0+(\.0+)?$/.test(value)) throw new Error(`Số lượng dòng ${i + 1} phải khác 0.`);
    return { vatTuId: d.vatTuId, soLuong: negative ? `-${value}` : value };
  });
  if (lines.length === 0) throw new Error('Phiếu phải có ít nhất một dòng vật tư.');
  return { loai: kind, ngay: form.ngay, khoNhanId: kind === 'DIEU_CHUYEN' ? form.khoNhanId : null, lyDo: form.lyDo.trim() || null, dong: lines };
}

/** Phiếu hoàn theo phiếu xuất gốc: chỉ gửi dòng có ghi số lượng hoàn. Nhập lại kho theo đúng giá đã xuất (máy chủ tính). */
export function toReturnPayload(source: Pick<Voucher, 'id' | 'dong'>, date: string, quantities: Record<string, string>) {
  if (!date) throw new Error('Cần nhập ngày hoàn kho.');
  const lines = source.dong.filter((d) => (quantities[d.id] ?? '').trim() !== '').map((d) => ({ dongGocId: d.id, soLuong: requiredQuantity(quantities[d.id], `Số lượng hoàn ${d.tenVatTu}`) }));
  if (lines.length === 0) throw new Error('Cần ghi số lượng hoàn cho ít nhất một dòng.');
  return { loai: 'PHIEU_HOAN', ngay: date, phieuGocId: source.id, dong: lines };
}
