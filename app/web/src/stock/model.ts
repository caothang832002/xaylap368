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

/** Số lượng bắt buộc lớn hơn 0 từ ô nhập ("12,5" → "12.5"). */
export function requiredQuantity(text: string, fieldName: string): string {
  const value = parseQuantityInput(text, fieldName);
  if (value === null) throw new Error(`Cần nhập ${fieldName.toLowerCase()}.`);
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
