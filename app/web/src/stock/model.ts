// M9-5 (docs/45 mục 5): kiểu dữ liệu và hàm thuần của màn hình vật tư – kho. Số lượng, tiền là chuỗi từ máy chủ; giao diện
// KHÔNG tự tính tồn, giá bình quân, định mức, công nợ, không tự đối chiếu ba chiều — chỉ kiểm dạng nhập rồi gửi đi.
// Che giá (docs/45 mục 4): máy chủ không trả đơn giá, giá trị cho thủ kho, chỉ huy trưởng; màn hình chỉ ẩn cột theo cờ `daCheGia`.
import type { PriceFlag, ReferencePrice } from './PriceFlag';
import type { Tone } from '../components/ui';
import { canDo, type Me } from '../components/common';
import { parseQuantityInput, quantityToInput } from '../diary/model';
import { formatQuantity } from '../format';

/** Các thẻ của màn hình kho kèm quyền để hiện thẻ (có một trong các quyền là thấy; máy chủ vẫn là nơi quyết định). */
export const STOCK_TABS = [
  ['ton-kho', 'Tồn kho', ['KHO_XEM']],
  ['phieu', 'Nhập, xuất', ['KHO_XEM']],
  ['de-xuat', 'Đề xuất', ['KHO_XEM', 'VAT_TU_DE_XUAT', 'VAT_TU_DE_XUAT_DUYET', 'DON_MUA_XEM']],
  ['dinh-muc', 'Định mức', ['KHO_XEM']],
  ['bao-gia', 'Báo giá', ['BAO_GIA_LAP', 'BAO_GIA_CHON', 'DON_MUA_XEM', 'KHO_XEM_GIA', 'KHO_XEM']],
  ['don-mua', 'Đơn mua', ['DON_MUA_XEM']],
  ['hoa-don', 'Đối chiếu ba chiều', ['CONG_NO_NCC_XEM']],
  ['cong-no', 'Công nợ nhà cung cấp', ['CONG_NO_NCC_XEM']],
  ['doc-phieu', 'Đọc phiếu', ['DOC_PHIEU']],
  // M32-15b (docs/67 mục 11 điểm 3): đề nghị hoàn ứng gom các khoản đội trưởng tự quyết.
  ['hoan-ung', 'Hoàn ứng đội', ['HOAN_UNG_LAP', 'DON_MUA_XEM', 'DONG_TIEN_XEM']],
  ['nha-cung-cap', 'Nhà cung cấp', ['NCC_DANH_GIA', 'BAO_GIA_LAP', 'BAO_GIA_CHON', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM', 'KHO_XEM_GIA', 'KHO_XEM', 'KIEM_NHAN_LAP']],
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
  /** M32-13 (docs/67 mục 3.6): đường kính (mm), đơn trọng (kg/m) của thép; không có thì không nhập theo mét dài. Không có giá trị mặc định. */
  duongKinhMm?: number | null;
  donTrongKgM?: string | null;
}

export type VoucherKind = 'PHIEU_NHAP' | 'PHIEU_XUAT' | 'PHIEU_HOAN' | 'DIEU_CHUYEN' | 'KIEM_KE' | 'DIEU_CHINH' | 'TRA_NCC';
export const VOUCHER_KIND_LABELS: Record<VoucherKind, string> = { PHIEU_NHAP: 'Phiếu nhập', PHIEU_XUAT: 'Phiếu xuất', PHIEU_HOAN: 'Phiếu hoàn', DIEU_CHUYEN: 'Điều chuyển', KIEM_KE: 'Kiểm kê', DIEU_CHINH: 'Điều chỉnh', TRA_NCC: 'Trả lại nhà cung cấp' };
export const ISSUE_TARGET_LABELS: Record<string, string> = { HANG_MUC: 'Hạng mục', TO_DOI: 'Tổ đội', THAU_PHU: 'Thầu phụ (cấp hộ)', MAY_THI_CONG: 'Máy thi công', CONG_CU: 'Công cụ dụng cụ của dự án' }; // M31-11b: CONG_CU — ghi sổ sinh công cụ (NHAP_TU_KHO)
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
  doiTuongXuat: 'HANG_MUC' | 'TO_DOI' | 'THAU_PHU' | 'MAY_THI_CONG' | 'CONG_CU' | null;
  hangMucId: string | null;
  toDoi: string | null;
  hopDongThauPhuId: string | null;
  lyDo: string | null;
  ghiChu: string | null;
  nguoiLapId: string | null;
  ghiSoLuc: string | null;
  nguoiDuyetVuotDinhMucId: string | null;
  /** Phiếu gốc của phiếu hoàn, phiếu điều chỉnh (M9-7: cần khi sửa phiếu nháp). */
  phieuGocId?: string | null;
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
  /** M9-7: các mối nối của dòng, gửi lại nguyên khi sửa phiếu nháp. */
  dongBoqKey?: string | null;
  dongGocId?: string | null;
  dongDonMuaId?: string | null;
  ghiChu?: string | null;
  /** M32-13: số mét dài đã nhập, đơn trọng đã chụp lúc lập phiếu, mét dài quy đổi ngược (chỉ để xem). */
  soMetDai?: string | null;
  donTrongDaDung?: string | null;
  metDaiQuyDoi?: string | null;
}

export interface Voucher extends VoucherHeader {
  daCheGia: boolean;
  tongGiaTri: string | null;
  dong: VoucherLine[];
  /** Chỉ có ở phiếu xuất còn nháp: đối chiếu định mức theo số liệu hiện tại. */
  dinhMuc?: { canhBao: { dongId: string; muc: number; noiDung: string | null }[]; canDuyet: boolean; daDuyet: boolean };
  /** M9-10: tóm tắt biên bản kiểm nhận gắn với phiếu nhập (null nếu chưa lập). */
  kiemNhan?: { id: string; so: string; ketQuaChung: 'DAT' | 'DAT_MOT_PHAN' | 'KHONG_DAT'; ngayGio: string } | null;
  /** M9-10 (PL-06): cảnh báo thiếu biên bản kiểm nhận hoặc chất lượng chờ thí nghiệm (CHUA_KIEM). */
  canhBaoKiemNhan?: string[];
  /** M9-10 (PL-06): cảnh báo khi phiếu xuất dùng vật tư đang ở trạng thái chờ thí nghiệm. */
  canhBaoChatLuong?: string[];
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
    hangMucId?: string | null; dongBoqKey?: string | null;
    daDatMua: string; daNhan: string; conDuocMua: string | null; donMua: { id: string; so: string; trangThai: string }[];
    dinhMuc: { vuot: boolean; noiDung: string } | null;
    /** AI-4b: giá tham khảo (chỉ người xem được giá mua). */
    giaThamKhao?: ReferencePrice | null;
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
  /** GY-0041b: có dấu hiệu chia nhỏ để né hạn mức duyệt. */
  coChiaNho?: boolean;
}

/** GY-0041b: máy chủ tính, chỉ cảnh báo. */
export interface SplitWarning {
  noiDung: string;
  dauHieu: { lyDo: 'CUNG_DE_XUAT' | 'CUNG_NHA_CUNG_CAP'; noiDung: string; donMua: { id: string; so: string; ngay: string; nhaCungCap: string; trangThai: PurchaseOrderHeader['trangThai']; giaTri: string }[] }[];
}

export interface PurchaseOrder extends PurchaseOrderHeader {
  canhBaoChiaNho?: SplitWarning | null;
  bacDuyet: { denGiaTri: string | null; vaiTro: string[] };
  dong: { id: string; maVatTu: string; tenVatTu: string; donVi: string; soLuong: string; donGia: string; thanhTien: string; daNhan: string; conNhan: string; soDeXuat: string | null; dongDeXuatId?: string; goiYGia: { noiDung: string } | null; canhBaoGia?: PriceFlag | null }[];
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
  /** GY-0042b: hóa đơn đang chờ đúng tôi duyệt trả theo luồng duyệt (máy chủ cũ không gửi thì theo quyền). */
  choToiDuyet?: boolean;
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
  doiTuong: '' | 'HANG_MUC' | 'TO_DOI' | 'THAU_PHU' | 'CONG_CU';
  hangMucId: string;
  toDoi: string;
  hopDongThauPhuId: string;
  lyDo: string;
  /** dongBoqKey (M9-8): dòng BOQ mà vật tư dùng cho — có thì máy chủ mới đối chiếu định mức khi ghi sổ; bỏ trống thì không đối chiếu. */
  dong: ({ vatTuId: string; soLuong: string; dongBoqKey?: string } & MeterFields)[];
}
export const EMPTY_ISSUE_FORM: IssueForm = { ngay: '', doiTuong: '', hangMucId: '', toDoi: '', hopDongThauPhuId: '', lyDo: '', dong: [{ vatTuId: '', soLuong: '', dongBoqKey: '' }] };

/** Phiếu xuất: phải ghi xuất cho ai (hạng mục, tổ đội hay thầu phụ) và ít nhất một dòng vật tư. Dòng có chọn dòng BOQ thì gửi `dongBoqKey` (M9-8). */
export function toIssuePayload(form: IssueForm) {
  if (!form.ngay) throw new Error('Cần nhập ngày xuất kho.');
  if (!form.doiTuong) throw new Error('Cần chọn xuất cho hạng mục, tổ đội hay thầu phụ.');
  if (form.doiTuong === 'HANG_MUC' && !form.hangMucId) throw new Error('Cần chọn hạng mục nhận vật tư.');
  if (form.doiTuong === 'TO_DOI' && !form.toDoi.trim()) throw new Error('Cần ghi tên tổ đội nhận vật tư.');
  if (form.doiTuong === 'THAU_PHU' && !form.hopDongThauPhuId) throw new Error('Cần chọn hợp đồng giao thầu của thầu phụ nhận vật tư.');
  const lines = form.dong.filter((d) => d.vatTuId || d.soLuong.trim() !== '').map((d, i) => {
    if (!d.vatTuId) throw new Error(`Dòng ${i + 1}: cần chọn vật tư.`);
    return { vatTuId: d.vatTuId, ...quantityPart(d, `dòng ${i + 1}`), ...(d.dongBoqKey ? { dongBoqKey: d.dongBoqKey } : {}) };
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
  /** hangMucId, dongBoqKey: hạng mục và dòng BOQ của dòng đề xuất (M9-8: chọn được trên màn hình; có dòng BOQ thì máy chủ mới so với nhu cầu theo định mức). ghiChu: chỉ có khi sửa đề xuất đã lưu. */
  dong: { vatTuId: string; soLuong: string; ngayCan: string; hangMucId?: string | null; dongBoqKey?: string | null; ghiChu?: string | null }[];
}
export const EMPTY_REQUISITION_FORM: RequisitionForm = { ngay: '', ghiChu: '', giaiTrinh: '', dong: [{ vatTuId: '', soLuong: '', ngayCan: '' }] };

export function toRequisitionPayload(form: RequisitionForm) {
  if (!form.ngay) throw new Error('Cần nhập ngày đề xuất.');
  const lines = form.dong.filter((d) => d.vatTuId || d.soLuong.trim() !== '').map((d, i) => {
    if (!d.vatTuId) throw new Error(`Dòng ${i + 1}: cần chọn vật tư.`);
    if (d.ngayCan && d.ngayCan < form.ngay) throw new Error(`Dòng ${i + 1}: ngày cần không được trước ngày đề xuất.`);
    const kept = { ...(d.hangMucId ? { hangMucId: d.hangMucId } : {}), ...(d.dongBoqKey ? { dongBoqKey: d.dongBoqKey } : {}), ...(d.ghiChu ? { ghiChu: d.ghiChu } : {}) };
    return { vatTuId: d.vatTuId, soLuong: requiredQuantity(d.soLuong, `Số lượng dòng ${i + 1}`), ngayCan: d.ngayCan || null, ...kept };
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
  dong: ({ vatTuId: string; soLuong: string } & MeterFields)[];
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
    if (d.theoMet) {
      if (kind === 'DIEU_CHINH') throw new Error(`Dòng ${i + 1}: phiếu điều chỉnh ghi số lượng có dấu, không nhập theo mét dài.`);
      return { vatTuId: d.vatTuId, soMetDai: requiredQuantity(d.soMetDai ?? '', `Số mét dài dòng ${i + 1}`) };
    }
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

// ---------------------------------------------------------------- M32-13: thép quy đổi (docs/67 mục 4.7, 6.12)
// Màn hình chỉ HIỂN THỊ trước kết quả quy đổi; số ghi vào phiếu do máy chủ tính (làm tròn một lần, nửa lên, 4 chữ số lẻ).
// Tính bằng số nguyên × 10.000 như máy chủ, không dùng số thực.

const SCALE = 10000n;
const MASS_UNIT_KG: Record<string, bigint> = { kg: 1n, 'tấn': 1000n };

const toScaled = (text: string): bigint | null => {
  const m = /^(\d+)(?:\.(\d{1,4}))?$/.exec(text.trim().replace(',', '.'));
  return m ? BigInt(m[1]) * SCALE + BigInt((m[2] ?? '').padEnd(4, '0') || '0') : null;
};
const fromScaled = (n: bigint) => `${n / SCALE}.${String(n % SCALE).padStart(4, '0')}`;

/** Đơn vị chính (kg hoặc tấn) của vật tư có đơn trọng; null nếu vật tư không nhập theo mét dài được. */
export function steelUnit(m: Pick<Material, 'donVi' | 'donTrongKgM'> | undefined | null): 'kg' | 'tấn' | null {
  if (!m?.donTrongKgM) return null;
  const unit = m.donVi.normalize('NFC').trim().toLowerCase();
  return unit === 'kg' || unit === 'tấn' ? unit : null;
}

const divHalfUp = (n: bigint, d: bigint) => (n % d * 2n >= d ? n / d + 1n : n / d);

/** Khối lượng quy đổi (chữ "1096.2360") theo đơn vị chính (kg hoặc tấn) từ số mét dài và đơn trọng; làm tròn một lần ở cuối, nửa lên. null nếu chưa đủ số liệu. */
export function steelQuantity(metText: string, material: Pick<Material, 'donVi' | 'donTrongKgM'> | undefined | null): string | null {
  const unit = steelUnit(material);
  const met = toScaled(metText);
  const weight = material?.donTrongKgM ? toScaled(material.donTrongKgM) : null;
  if (!unit || met === null || weight === null || weight <= 0n) return null;
  return fromScaled(divHalfUp(met * weight, SCALE * MASS_UNIT_KG[unit]));
}

/** Dòng xem trước dưới ô nhập mét: "= 1.096,236 kg (1,0962 tấn), đơn trọng 0,888 kg/m". Mỗi số làm tròn một lần từ tích mét × đơn trọng. */
export function steelPreviewText(metText: string, material: Pick<Material, 'donVi' | 'donTrongKgM'> | undefined | null): string {
  const met = toScaled(metText);
  const weight = material?.donTrongKgM ? toScaled(material.donTrongKgM) : null;
  if (met === null || weight === null || weight <= 0n) return metText.trim() === '' ? '' : 'Nhập số mét dài hợp lệ để xem số quy đổi.';
  const product = met * weight;
  return `= ${formatQuantity(fromScaled(divHalfUp(product, SCALE)))} kg (${formatQuantity(fromScaled(divHalfUp(product, SCALE * 1000n)))} tấn), đơn trọng ${formatQuantity(material!.donTrongKgM)} kg/m`;
}

/** Đường kính, đơn trọng từ ô nhập → phần gửi lên máy chủ (để trống thì không gửi). Máy chủ kiểm lại: 1–100 mm, đơn trọng > 0 và ≤ 100 kg/m, đơn vị kg/tấn. */
export function steelFieldsPayload(diameterText: string, weightText: string): { duongKinhMm?: number; donTrongKgM?: string } {
  const out: { duongKinhMm?: number; donTrongKgM?: string } = {};
  if (diameterText.trim() !== '') {
    if (!/^\d+$/.test(diameterText.trim()) || Number(diameterText) < 1 || Number(diameterText) > 100) throw new Error('Đường kính phải là số nguyên từ 1 đến 100 mm.');
    out.duongKinhMm = Number(diameterText.trim());
  }
  if (weightText.trim() !== '') {
    const w = toScaled(weightText);
    if (w === null || w <= 0n || w > 100n * SCALE) throw new Error('Đơn trọng phải lớn hơn 0 và không quá 100 kg/m (tối đa 4 chữ số lẻ).');
    out.donTrongKgM = weightText.trim().replace(',', '.');
  }
  return out;
}

/** Dòng phiếu: vật tư có đơn trọng thì được bật "nhập theo mét dài" — gửi soMetDai thay cho soLuong (máy chủ tính). */
export interface MeterFields { theoMet?: boolean; soMetDai?: string }

/** Phần số lượng của một dòng gửi lên: theo mét dài (máy chủ quy đổi) hoặc số lượng như thường. */
export function quantityPart(line: MeterFields & { soLuong: string }, label: string): { soLuong: string } | { soMetDai: string } {
  return line.theoMet ? { soMetDai: requiredQuantity(line.soMetDai ?? '', `Số mét dài của ${label}`) } : { soLuong: requiredQuantity(line.soLuong, `Số lượng ${label}`) };
}

// ---------------------------------------------------------------- M9-7: sửa nháp, nhập không theo đơn mua, ghi giá, duyệt từng dòng,
// định mức, sổ kho, truy vết, vật tư cấp hộ, cấu hình mua hàng. Vẫn theo nguyên tắc: chỉ kiểm dạng nhập rồi gửi đi, máy chủ tính.

const day = (iso: string | null | undefined) => (iso ?? '').slice(0, 10);
/** Phần vạn → chữ để đưa lại vào ô phần trăm: 1000 → "10", 850 → "8,5", 10500 → "105". */
export function bpToInput(bp: number | null | undefined): string {
  if (bp === null || bp === undefined) return '';
  const frac = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${Math.trunc(bp / 100)},${frac}` : String(Math.trunc(bp / 100));
}

/** Ô phần trăm (có thể trên 100%, ví dụ ngưỡng 105%) → phần vạn. Ô trống là lỗi. Chỉ thao tác trên chữ số, không qua số thực. */
export function requiredPercentBp(text: string, fieldName: string, maxBp = 100_000): number {
  const value = text.trim().replace(/%$/, '').trim();
  if (value === '') throw new Error(`Cần nhập ${lowerFirst(fieldName)}.`);
  const match = /^(\d{1,4})(?:[.,](\d{1,2}))?$/.exec(value);
  const bp = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : -1;
  if (bp < 0 || bp > maxBp) throw new Error(`${fieldName} phải là số phần trăm từ 0 đến ${bpToInput(maxBp)}, tối đa hai chữ số lẻ.`);
  return bp;
}

// ----- Sửa đơn mua nháp

/** Đơn mua đang có → nội dung form sửa (khóa dòng là mã dòng đơn mua). */
export function orderToEditForm(order: PurchaseOrder): OrderForm {
  return {
    nhaCungCapId: order.nhaCungCapId, ngay: day(order.ngay), thueSuat: bpToInput(order.thueSuatPhanVan), ngayGiaoDuKien: day(order.ngayGiaoDuKien), dieuKhoanThanhToan: order.dieuKhoanThanhToan ?? '',
    dong: Object.fromEntries(order.dong.map((d) => [d.id, { soLuong: quantityToInput(d.soLuong), donGia: d.donGia }])),
  };
}

/** Sửa đơn mua nháp: gửi lại toàn bộ đơn. Dòng xóa trống số lượng là bỏ khỏi đơn (phần đó trả về đề xuất). */
export function toOrderEditPayload(order: PurchaseOrder, form: OrderForm) {
  if (!form.nhaCungCapId) throw new Error('Cần chọn nhà cung cấp.');
  if (!form.ngay) throw new Error('Cần nhập ngày đơn mua.');
  const lines = order.dong
    .filter((d) => (form.dong[d.id]?.soLuong ?? '').trim() !== '')
    .map((d) => {
      if (!d.dongDeXuatId) throw new Error(`Dòng ${d.tenVatTu} không còn nối với đề xuất nào nên không sửa được ở đây.`);
      return { dongDeXuatId: d.dongDeXuatId, soLuong: requiredQuantity(form.dong[d.id].soLuong, `Số lượng mua ${d.tenVatTu}`), donGia: requiredMoney(form.dong[d.id].donGia ?? '', `Đơn giá ${d.tenVatTu}`) };
    });
  if (lines.length === 0) throw new Error('Đơn mua phải còn ít nhất một dòng. Không mua nữa thì hủy đơn.');
  return {
    ngay: form.ngay, nhaCungCapId: form.nhaCungCapId, thueSuatPhanVan: optionalRateBp(form.thueSuat, 'Thuế suất GTGT'),
    dieuKhoanThanhToan: form.dieuKhoanThanhToan.trim() || null, ngayGiaoDuKien: form.ngayGiaoDuKien || null, dong: lines,
  };
}

// ----- Sửa phiếu kho nháp

export interface VoucherEditForm {
  ngay: string;
  soChungTu: string;
  lyDo: string;
  /** Theo mã dòng phiếu. dongBoqKey (M9-8): chỉ phiếu xuất — dòng BOQ đang gắn, '' là không gắn. */
  dong: Record<string, { soLuong: string; soLo: string; dongBoqKey?: string }>;
}

/** Số lượng có dấu (phiếu điều chỉnh) → chữ trong ô nhập. */
const signedToInput = (value: string) => (value.startsWith('-') ? `-${quantityToInput(value.slice(1))}` : quantityToInput(value));

export function voucherToEditForm(v: Voucher): VoucherEditForm {
  return { ngay: day(v.ngay), soChungTu: v.soChungTu ?? '', lyDo: v.lyDo ?? '', dong: Object.fromEntries(v.dong.map((d) => [d.id, { soLuong: signedToInput(d.soLuong), soLo: d.soLo ?? '', ...(v.loai === 'PHIEU_XUAT' ? { dongBoqKey: d.dongBoqKey ?? '' } : {}) }])) };
}

/**
 * Sửa phiếu kho nháp: sửa ngày, số chứng từ, lý do, số lượng và số lô từng dòng; xóa trống số lượng là bỏ dòng. Xuất cho ai, kho
 * nhận, đơn mua, phiếu gốc giữ nguyên (muốn đổi thì xóa nháp, lập lại). Đơn giá: người được xem giá gửi lại đúng giá đang có
 * (không sửa giá ở đây); người không được xem giá không gửi — máy chủ tự giữ giá người khác đã ghi.
 */
export function toVoucherEditPayload(v: Voucher, form: VoucherEditForm) {
  if (!form.ngay) throw new Error('Cần nhập ngày phiếu.');
  if (v.loai === 'DIEU_CHINH' && !form.lyDo.trim()) throw new Error('Phiếu điều chỉnh phải ghi lý do.');
  const keepPrice = !v.daCheGia && !v.donMuaId && (v.loai === 'PHIEU_NHAP' || v.loai === 'KIEM_KE' || v.loai === 'DIEU_CHINH');
  const lines = v.dong
    .filter((d) => (form.dong[d.id]?.soLuong ?? '').trim() !== '')
    .map((d) => {
      const text = form.dong[d.id].soLuong.trim();
      const name = `Số lượng ${d.tenVatTu}`;
      const negative = v.loai === 'DIEU_CHINH' && text.startsWith('-');
      const value = parseQuantityInput(negative ? text.slice(1) : text, name);
      if (value === null) throw new Error(`Cần nhập ${lowerFirst(name)}.`);
      if (v.loai !== 'KIEM_KE' && /^0+(\.0+)?$/.test(value)) throw new Error(`${name} phải ${v.loai === 'DIEU_CHINH' ? 'khác' : 'lớn hơn'} 0.`);
      // M9-8: phiếu xuất nháp đổi được dòng BOQ của từng dòng; form không đụng tới thì giữ nguyên dòng đang gắn.
      const boqKey = v.loai === 'PHIEU_XUAT' ? (form.dong[d.id].dongBoqKey ?? d.dongBoqKey ?? '') : d.dongBoqKey;
      return {
        id: d.id, vatTuId: d.vatTuId, soLuong: negative ? `-${value}` : value, soLo: (form.dong[d.id].soLo ?? '').trim() || null,
        ...(d.soLuongChungTu ? { soLuongChungTu: d.soLuongChungTu } : {}), ...(boqKey ? { dongBoqKey: boqKey } : {}), ...(d.dongGocId ? { dongGocId: d.dongGocId } : {}),
        ...(d.dongDonMuaId ? { dongDonMuaId: d.dongDonMuaId } : {}), ...(d.ghiChu ? { ghiChu: d.ghiChu } : {}), ...(keepPrice && d.donGia !== null ? { donGia: d.donGia } : {}),
      };
    });
  if (lines.length === 0) throw new Error('Phiếu phải còn ít nhất một dòng. Không cần phiếu nữa thì xóa nháp.');
  return {
    ngay: form.ngay, khoNhanId: v.khoNhanId, nhaCungCapId: v.donMuaId ? null : v.nhaCungCapId, donMuaId: v.donMuaId, soChungTu: form.soChungTu.trim() || null, doiTuongXuat: v.doiTuongXuat, hangMucId: v.hangMucId,
    toDoi: v.toDoi, hopDongThauPhuId: v.hopDongThauPhuId, phieuGocId: v.phieuGocId ?? null, lyDo: form.lyDo.trim() || null, ghiChu: v.ghiChu, dong: lines,
  };
}

// ----- Phiếu nhập không theo đơn mua, ghi đơn giá

export interface FreeReceiptForm {
  ngay: string;
  nhaCungCapId: string;
  soChungTu: string;
  lyDo: string;
  dong: ({ vatTuId: string; soLuong: string; soLo: string; donGia: string } & MeterFields)[];
}
export const EMPTY_FREE_RECEIPT_FORM: FreeReceiptForm = { ngay: '', nhaCungCapId: '', soChungTu: '', lyDo: '', dong: [{ vatTuId: '', soLuong: '', soLo: '', donGia: '' }] };

/**
 * Phiếu nhập KHÔNG theo đơn mua (hàng chủ đầu tư cấp, hàng nhận lại, tồn đầu kỳ…): phải ghi lý do để người duyệt biết vì sao không
 * qua đơn mua. Đơn giá chỉ gửi khi người lập được ghi giá (`canPrice`); thủ kho lập không giá, người có quyền ghi giá sau.
 */
export function toFreeReceiptPayload(form: FreeReceiptForm, canPrice: boolean) {
  if (!form.ngay) throw new Error('Cần nhập ngày nhập kho.');
  if (!form.lyDo.trim()) throw new Error('Nhập kho không theo đơn mua phải ghi lý do (nguồn hàng).');
  const lines = form.dong.filter((d) => d.vatTuId || d.soLuong.trim() !== '').map((d, i) => {
    if (!d.vatTuId) throw new Error(`Dòng ${i + 1}: cần chọn vật tư.`);
    return {
      vatTuId: d.vatTuId, ...quantityPart(d, `dòng ${i + 1}`), soLo: d.soLo.trim() || null,
      ...(canPrice && d.donGia.trim() !== '' ? { donGia: requiredMoney(d.donGia, `Đơn giá dòng ${i + 1}`) } : {}),
    };
  });
  if (lines.length === 0) throw new Error('Phiếu nhập phải có ít nhất một dòng vật tư.');
  return { loai: 'PHIEU_NHAP', ngay: form.ngay, nhaCungCapId: form.nhaCungCapId || null, soChungTu: form.soChungTu.trim() || null, lyDo: form.lyDo.trim(), dong: lines };
}

/** Phiếu nháp nào ghi đơn giá riêng được: phiếu nhập không theo đơn mua, kiểm kê, điều chỉnh (các phiếu khác tính theo sổ hoặc đơn mua). */
export function canPriceVoucher(v: Pick<Voucher, 'loai' | 'trangThai' | 'donMuaId'>): boolean {
  return v.trangThai === 'NHAP' && !v.donMuaId && (v.loai === 'PHIEU_NHAP' || v.loai === 'KIEM_KE' || v.loai === 'DIEU_CHINH');
}

/** Ghi đơn giá cho các dòng có nhập giá; dòng để trống thì không đụng tới. */
export function toPricePayload(v: Pick<Voucher, 'dong'>, prices: Record<string, string>) {
  const lines = v.dong.filter((d) => (prices[d.id] ?? '').trim() !== '').map((d) => ({ id: d.id, donGia: requiredMoney(prices[d.id], `Đơn giá ${d.tenVatTu}`) }));
  if (lines.length === 0) throw new Error('Cần ghi đơn giá cho ít nhất một dòng.');
  return { dong: lines };
}

// ----- Đề xuất: duyệt ít hơn số đề xuất, sửa đề xuất nháp hoặc bị từ chối

/** Duyệt theo số ghi ở từng dòng: để trống là duyệt đủ số đề xuất, 0 là không duyệt dòng đó. Máy chủ kiểm tra không vượt số đề xuất. */
export function toApprovePayload(r: Pick<Requisition, 'dong'>, quantities: Record<string, string>, note: string) {
  const lines = r.dong.filter((d) => (quantities[d.id] ?? '').trim() !== '').map((d) => {
    const value = parseQuantityInput(quantities[d.id], `Số lượng duyệt ${d.tenVatTu}`);
    return { id: d.id, soLuongDuyet: value ?? '0' };
  });
  return { ghiChu: note.trim() || null, ...(lines.length ? { dong: lines } : {}) };
}

export function requisitionToForm(r: Requisition): RequisitionForm {
  return {
    ngay: day(r.ngay), ghiChu: r.ghiChu ?? '', giaiTrinh: r.giaiTrinh ?? '',
    dong: r.dong.map((d) => ({ vatTuId: d.vatTuId, soLuong: quantityToInput(d.soLuong), ngayCan: day(d.ngayCan), hangMucId: d.hangMucId ?? null, dongBoqKey: d.dongBoqKey ?? null, ghiChu: d.ghiChu })),
  };
}

// ----- Định mức

export interface NormList {
  phienBanId: string;
  dong: { dongBoqKey: string; ma: string | null; noiDung: string; donVi: string; khoiLuong: string; vatTu: { vatTuId: string; maVatTu: string; tenVatTu: string; donVi: string; dinhMuc: string; cuaPhienBanNay: boolean; nhuCau: string }[] }[];
}
export interface NormImportResult {
  trangTinh: string;
  soDongDoc: number;
  soCapDinhMuc: number;
  loi: string[];
  daGhi: boolean;
}
export interface NormSetting {
  mucCanhBaoPhanVan: number;
  mucCanDuyetPhanVan: number;
  coSo: 'NHAT_KY_XAC_NHAN' | 'KHOI_LUONG_HOP_DONG';
  laMacDinh: boolean;
}
export const NORM_BASIS_LABELS: Record<NormSetting['coSo'], string> = { NHAT_KY_XAC_NHAN: 'Khối lượng nhật ký đã xác nhận', KHOI_LUONG_HOP_DONG: 'Khối lượng hợp đồng' };

/** Định mức hao phí trên một đơn vị khối lượng: số không âm, tối đa 6 chữ số lẻ ("0,35" → "0.35"). Giữ nguyên dạng chữ, không qua số thực. */
export function requiredNormRate(text: string): string {
  const value = text.replace(/\s/g, '').replace(',', '.');
  if (value === '') throw new Error('Cần nhập định mức.');
  if (!/^\d+(\.\d{1,6})?$/.test(value)) throw new Error('Định mức phải là số không âm, tối đa 6 chữ số lẻ (ví dụ 0,35).');
  return value;
}

/** Ghi một định mức (một cặp dòng BOQ – vật tư) cho phiên bản hợp đồng. */
export function toNormPayload(form: { dongBoqKey: string; vatTuId: string; dinhMuc: string }) {
  if (!form.dongBoqKey) throw new Error('Cần chọn dòng BOQ.');
  if (!form.vatTuId) throw new Error('Cần chọn vật tư.');
  return { nguon: 'Nhập tay trên màn hình', dong: [{ dongBoqKey: form.dongBoqKey, vatTuId: form.vatTuId, dinhMuc: requiredNormRate(form.dinhMuc) }] };
}

/** Ngưỡng cảnh báo vượt định mức của dự án. Mức cần duyệt không thấp hơn mức cảnh báo. */
export function toNormSettingPayload(form: { canhBao: string; canDuyet: string; coSo: string }) {
  const warn = requiredPercentBp(form.canhBao, 'Mức cảnh báo');
  const approve = requiredPercentBp(form.canDuyet, 'Mức cần duyệt');
  if (warn < 1 || approve < 1) throw new Error('Ngưỡng phải lớn hơn 0%.');
  if (approve < warn) throw new Error('Mức cần duyệt không được thấp hơn mức cảnh báo.');
  if (form.coSo !== 'NHAT_KY_XAC_NHAN' && form.coSo !== 'KHOI_LUONG_HOP_DONG') throw new Error('Cần chọn cơ sở so sánh.');
  return { mucCanhBaoPhanVan: warn, mucCanDuyetPhanVan: approve, coSo: form.coSo };
}

// ----- Sổ kho, truy vết, vật tư cấp hộ

export interface LedgerReport {
  daCheGia: boolean;
  dong: {
    thuTu: number; ngay: string; phieuId: string; soPhieu: string; loaiPhieu: VoucherKind | null; phieuCuaKhoKhac: boolean; vatTuId: string; maVatTu: string; tenVatTu: string; donVi: string;
    soLuong: string; giaTri: string | null; tonSau: string; giaTriTonSau: string | null; giaBinhQuanSau: string | null;
  }[];
}

/** Đường dẫn sổ kho theo bộ lọc; ngày "đến" không được trước ngày "từ". */
export function ledgerPath(warehouseId: string, filter: { vatTuId: string; tu: string; den: string }): string {
  if (filter.tu && filter.den && filter.den < filter.tu) throw new Error('Ngày "đến" không được trước ngày "từ".');
  const query = [filter.vatTuId && `vatTuId=${filter.vatTuId}`, filter.tu && `tu=${filter.tu}`, filter.den && `den=${filter.den}`].filter(Boolean).join('&');
  return `/kho/${warehouseId}/so-kho${query ? `?${query}` : ''}`;
}

export type TraceSource =
  | { loai: 'PHIEU_NHAP'; phieuNhap: { id: string; soPhieu: string; ngay: string; soLuong: string; soLo: string | null; soChungTu: string | null; nhaCungCap: string | null }; donMua: { id: string; so: string; ngay: string; nhaCungCap: string | null } | null; deXuat: { id: string; so: string; ngay: string } | null }
  | { loai: 'DIEU_CHUYEN'; phieuDieuChuyen: { id: string; soPhieu: string; ngay: string; soLuong: string; tuKhoId: string | null }; nguon: TraceSource[]; /** GY-0043: chuyển từ kho người xem không được xem. */ ngoaiPhamVi?: boolean };
export interface TraceReport {
  phieuId: string;
  soPhieu: string;
  loai: VoucherKind;
  phieuXuatGoc: { id: string; soPhieu: string } | null;
  dong: { dongId: string; vatTuId: string; maVatTu: string; tenVatTu: string; soLuong: string; soLo: string | null; nguon: TraceSource[] }[];
}

export interface SuppliedReport {
  phieu: { phieuKhoId: string; soPhieu: string; ngay: string; giaTriXuat: string; giaTriHoan: string; giaTriCapHo: string; kyKhauTru: { id: string; ky: number; trangThai: string; soTien: string } | null; chuaKhauTru: string; chenhLechCanDieuChinh: string }[];
  tong: { giaTriCapHo: string; daKhauTru: string; chuaKhauTru: string; chenhLechCanDieuChinh: string };
}

// ----- Cấu hình mua hàng (toàn công ty, chỉ quản trị sửa)

export interface PurchasingConfig {
  bacDuyet: { denGiaTri: string | null; vaiTro: string[] }[];
  dungSaiNhanVuotPhanVan: number;
  nguongLechGiaPhanVan: number;
  dungSaiHoaDonSoLuongPhanVan: number;
  dungSaiHoaDonGiaPhanVan: number;
  canhBaoChiaNho: boolean;
  chiaNhoSoNgay: number;
  chiaNhoMucTien: string | null;
}
export interface PurchasingConfigForm {
  /** `denGiaTri` để trống = bậc cuối, không giới hạn. */
  bacDuyet: { denGiaTri: string; vaiTro: string[] }[];
  nhanVuot: string;
  lechGia: string;
  hoaDonSoLuong: string;
  hoaDonGia: string;
  canhBaoChiaNho: boolean;
  chiaNhoSoNgay: string;
  /** Để trống = theo bảng hạn mức duyệt. */
  chiaNhoMucTien: string;
}

export function purchasingConfigToForm(c: PurchasingConfig): PurchasingConfigForm {
  return {
    bacDuyet: c.bacDuyet.map((t) => ({ denGiaTri: t.denGiaTri ?? '', vaiTro: [...t.vaiTro] })),
    nhanVuot: bpToInput(c.dungSaiNhanVuotPhanVan), lechGia: bpToInput(c.nguongLechGiaPhanVan), hoaDonSoLuong: bpToInput(c.dungSaiHoaDonSoLuongPhanVan), hoaDonGia: bpToInput(c.dungSaiHoaDonGiaPhanVan),
    canhBaoChiaNho: c.canhBaoChiaNho, chiaNhoSoNgay: String(c.chiaNhoSoNgay), chiaNhoMucTien: c.chiaNhoMucTien ?? '',
  };
}

/** Hạn mức duyệt đơn mua và các dung sai. Phải có đúng một bậc cuối không giới hạn; mỗi bậc có ít nhất một vai trò duyệt; hạn mức không trùng. */
export function toPurchasingConfigPayload(form: PurchasingConfigForm) {
  const tiers = form.bacDuyet.map((t, i) => {
    if (t.vaiTro.length === 0) throw new Error(`Bậc duyệt ${i + 1}: cần chọn ít nhất một vai trò duyệt.`);
    return { denGiaTri: t.denGiaTri.trim() === '' ? null : requiredMoney(t.denGiaTri, `Hạn mức bậc ${i + 1}`, false), vaiTro: t.vaiTro };
  });
  if (tiers.filter((t) => t.denGiaTri === null).length !== 1) throw new Error('Phải có đúng một bậc cuối không giới hạn (để trống ô hạn mức), để đơn lớn đến đâu cũng có người duyệt.');
  if (new Set(tiers.map((t) => t.denGiaTri)).size !== tiers.length) throw new Error('Các hạn mức không được trùng nhau.');
  const days = form.chiaNhoSoNgay.trim();
  if (!/^\d+$/.test(days) || Number(days) < 1 || Number(days) > 366) throw new Error('Số ngày cộng dồn đơn mua phải là số nguyên từ 1 đến 366.');
  return {
    bacDuyet: tiers,
    dungSaiNhanVuotPhanVan: requiredPercentBp(form.nhanVuot, 'Dung sai nhận vượt số đặt', 10_000),
    nguongLechGiaPhanVan: requiredPercentBp(form.lechGia, 'Ngưỡng gợi ý lệch giá'),
    dungSaiHoaDonSoLuongPhanVan: requiredPercentBp(form.hoaDonSoLuong, 'Dung sai số lượng hóa đơn', 10_000),
    dungSaiHoaDonGiaPhanVan: requiredPercentBp(form.hoaDonGia, 'Dung sai đơn giá hóa đơn', 10_000),
    canhBaoChiaNho: form.canhBaoChiaNho,
    chiaNhoSoNgay: Number(days),
    chiaNhoMucTien: form.chiaNhoMucTien.trim() === '' ? null : requiredMoney(form.chiaNhoMucTien, 'Mức tiền cảnh báo chia nhỏ', false),
  };
}

// ----- M9-8: chọn dòng BOQ cho dòng đề xuất và dòng phiếu xuất (để máy chủ đối chiếu định mức)

/** Một dòng BOQ trong ô chọn — chỉ mã, nội dung, đơn vị, hạng mục; không có đơn giá. */
export interface BoqLineOption {
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  wbsNodeId?: string | null;
}

export const boqLineLabel = (l: Pick<BoqLineOption, 'code' | 'description' | 'unit'>) => `${l.code ? `${l.code} — ` : ''}${l.description}${l.unit ? ` (${l.unit})` : ''}`;

/** Một khóa dòng chỉ hiện một lần (phòng khi máy chủ trả trùng). */
export function uniqueBoqLines(lines: readonly BoqLineOption[]): BoqLineOption[] {
  const seen = new Map<string, BoqLineOption>();
  for (const l of lines) if (!seen.has(l.lineKey)) seen.set(l.lineKey, l);
  return [...seen.values()];
}

/** Hợp đồng mặc định để chọn dòng BOQ: hợp đồng nhận thầu đầu tiên (định mức ghi theo BOQ của hợp đồng với chủ đầu tư), không có thì hợp đồng đầu tiên. */
export function defaultBoqContract<T extends { id: string; direction: string }>(contracts: readonly T[]): T | null {
  return contracts.find((c) => c.direction === 'NHAN_THAU') ?? contracts[0] ?? null;
}

/**
 * Dòng nhắc dưới ô chọn dòng BOQ: đọc lại số của bảng đối chiếu định mức máy chủ trả về cho cặp dòng BOQ – vật tư đang chọn.
 * Giao diện KHÔNG tự tính: không cộng số đang gõ vào, không tự kết luận vượt hay không — việc đó máy chủ làm khi lưu, khi ghi sổ.
 */
export function normHint(comparison: Pick<NormComparison, 'dong'> | null | undefined, lineKey: string | null | undefined, materialId: string, purpose: 'XUAT' | 'DE_XUAT'): string {
  if (!lineKey) return 'Chọn dòng BOQ để được đối chiếu định mức; bỏ trống thì không đối chiếu.';
  if (!materialId) return 'Chọn vật tư để xem định mức của cặp dòng BOQ – vật tư.';
  if (!comparison) return 'Máy chủ sẽ đối chiếu định mức khi lưu.';
  const row = comparison.dong.find((r) => r.dongBoqKey === lineKey && r.vatTuId === materialId);
  if (!row || !row.coDinhMuc) return 'Cặp dòng BOQ – vật tư này chưa có định mức nên chưa đối chiếu được.';
  return purpose === 'XUAT'
    ? `Theo định mức: được phép dùng ${formatQuantity(row.duocPhep)} ${row.donVi}, đã xuất ${formatQuantity(row.daXuat)}, còn được dùng ${formatQuantity(row.conDuocDung)}.`
    : `Theo định mức: nhu cầu ${formatQuantity(row.nhuCau)} ${row.donVi}, đã đề xuất ${formatQuantity(row.daDeXuat)}${row.conDuocDeXuat === null ? '' : `, còn được đề xuất ${formatQuantity(row.conDuocDeXuat)}`}.`;
}
