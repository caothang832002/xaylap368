// M6-3 (docs/46 mục M6): kiểu dữ liệu, nhãn và các hàm thuần của màn hình hồ sơ hoàn thành, hồ sơ vật liệu, bản vẽ.
// Giao diện KHÔNG tự tính: hồ sơ đủ hay chưa, tỷ lệ, trạng thái hiển thị, chứng từ nào bắt buộc, bản vẽ nào là bản hiện hành,
// "người lập không tự ghi nhận duyệt" đều do máy chủ trả về; ở đây chỉ kiểm tra người dùng đã điền đủ trước khi gửi.
import type { Tone } from '../components/ui';
import type { HistoryRow } from '../fieldwork/model';
import { formatDate } from '../format';

export const DOSSIER_TABS = [
  ['hoan-thanh', 'Hồ sơ hoàn thành'],
  ['vat-lieu', 'Hồ sơ vật liệu'],
  ['ban-ve', 'Bản vẽ'],
] as const;
export type DossierTab = (typeof DOSSIER_TABS)[number][0];
export const isDossierTab = (value: string | undefined): value is DossierTab => DOSSIER_TABS.some(([code]) => code === value);

export const DOSSIER_HISTORY_LABELS: Record<string, string> = {
  LAP: 'Lập', SUA: 'Sửa', TRANG_THAI: 'Ghi trạng thái', DINH_KEM_TEP: 'Đính kèm tệp', HUY: 'Hủy', XOA: 'Xóa',
  THEM_PHIEN_BAN: 'Thêm phiên bản', SUA_PHIEN_BAN: 'Sửa phiên bản', DUYET_PHIEN_BAN: 'Ghi nhận duyệt', HUY_PHIEN_BAN: 'Hủy phiên bản',
};

// ----- Hồ sơ hoàn thành

export const ITEM_STATUS_LABELS: Record<string, string> = { CHUA_CO: 'Chưa có', DANG_LAP: 'Đang lập', DU: 'Đủ', KHONG_AP_DUNG: 'Không áp dụng' };
export const ITEM_STATUS_TONE: Record<string, Tone> = { CHUA_CO: 'loi', DANG_LAP: 'cho', DU: 'dat', KHONG_AP_DUNG: 'nhap' };
export const PARTY_LABELS: Record<string, string> = { NHA_THAU: 'Nhà thầu', CHU_DAU_TU: 'Chủ đầu tư', TU_VAN_GIAM_SAT: 'Tư vấn giám sát', TU_VAN_THIET_KE: 'Tư vấn thiết kế', THAU_PHU: 'Thầu phụ', KHAC: 'Khác' };
export const SOURCE_LABELS: Record<string, string> = { HOP_DONG: 'Hợp đồng nhận thầu có hiệu lực', NHAT_KY: 'Nhật ký đã xác nhận', BIEN_BAN_NGHIEM_THU: 'Biên bản nghiệm thu đã ký', CHUNG_CHI_VAT_LIEU: 'Hồ sơ vật liệu', BAN_VE_HOAN_CONG: 'Bản vẽ hoàn công đã duyệt', HO_SO_CHAT_LUONG: 'Hồ sơ chất lượng của hạng mục' };

export interface Ratio {
  soMucBatBuoc: number;
  soMucDu: number;
  tyLePhanTram: number | null;
}
/** Chữ tỷ lệ theo số máy chủ trả: "2/6 mục (33%)"; không có mục bắt buộc nào áp dụng thì ghi rõ. */
export const ratioText = (r: Ratio) => (r.tyLePhanTram === null ? 'không có mục bắt buộc' : `${r.soMucDu}/${r.soMucBatBuoc} mục (${r.tyLePhanTram}%)`);

export interface DossierItem {
  id: string;
  projectId: string;
  ma: string;
  ten: string;
  mucChaId: string | null;
  cap: number;
  laNhom: boolean;
  benChiuTrachNhiem: string;
  ghiChuBenChiuTrachNhiem: string | null;
  batBuoc: boolean;
  trangThai: string | null;
  trangThaiDaGhi: string | null;
  lyDoKhongApDung: string | null;
  nguonTuGom: string | null;
  hangMucId: string | null;
  soTaiLieuTuGom: number;
  soTep: number;
  ghiChu: string | null;
  canhBao: string | null;
  tyLe?: Ratio;
}
export interface DossierTree {
  duAnId: string;
  daKhoiTao: boolean;
  trangThaiDoiChieu: string;
  du: boolean;
  thieu: { id: string; ma: string; ten: string; trangThai: string }[];
  tong: Ratio;
  theoHangMuc: (Ratio & { hangMucId: string | null; maHangMuc: string | null; tenHangMuc: string | null })[];
  muc: DossierItem[];
}
export interface DossierItemDetail extends Omit<DossierItem, 'cap' | 'tyLe'> {
  nguoiGhiTrangThai: string | null;
  ghiTrangThaiLuc: string | null;
  nguoiLap: string | null;
  taiLieuTuGom: { loai: string; id: string; ten: string; ngay: string | null }[];
  tep: { id: string; tenTep: string; kichThuoc: number; taiLenLuc: string }[];
  lichSu: HistoryRow[];
}

export interface ItemForm {
  ma: string;
  ten: string;
  mucChaId: string;
  laNhom: boolean;
  benChiuTrachNhiem: string;
  ghiChuBenChiuTrachNhiem: string;
  batBuoc: boolean;
  nguonTuGom: string;
  hangMucId: string;
  ghiChu: string;
}
export const EMPTY_ITEM_FORM: ItemForm = { ma: '', ten: '', mucChaId: '', laNhom: false, benChiuTrachNhiem: 'NHA_THAU', ghiChuBenChiuTrachNhiem: '', batBuoc: true, nguonTuGom: '', hangMucId: '', ghiChu: '' };
export const itemToForm = (i: DossierItemDetail): ItemForm => ({
  ma: i.ma, ten: i.ten, mucChaId: i.mucChaId ?? '', laNhom: i.laNhom, benChiuTrachNhiem: i.benChiuTrachNhiem, ghiChuBenChiuTrachNhiem: i.ghiChuBenChiuTrachNhiem ?? '', batBuoc: i.batBuoc,
  nguonTuGom: i.nguonTuGom ?? '', hangMucId: i.hangMucId ?? '', ghiChu: i.ghiChu ?? '',
});

function itemFields(form: ItemForm) {
  if (!form.ten.trim()) throw new Error('Cần ghi tên mục.');
  if (!form.benChiuTrachNhiem) throw new Error('Cần chọn bên chịu trách nhiệm.');
  return {
    ten: form.ten.trim(), benChiuTrachNhiem: form.benChiuTrachNhiem, ghiChuBenChiuTrachNhiem: form.ghiChuBenChiuTrachNhiem.trim() || null, batBuoc: form.batBuoc,
    nguonTuGom: form.laNhom ? null : form.nguonTuGom || null, hangMucId: form.laNhom ? null : form.hangMucId || null, ghiChu: form.ghiChu.trim() || null,
  };
}
/** Thêm mục: phải có mã (chữ, số, dấu chấm, gạch) và tên. */
export function toItemCreatePayload(form: ItemForm) {
  const ma = form.ma.trim();
  if (!ma) throw new Error('Cần ghi mã mục.');
  if (!/^[\p{L}\p{N}._-]+$/u.test(ma)) throw new Error('Mã mục chỉ gồm chữ, số, dấu chấm, gạch (không có khoảng trắng).');
  return { ma, mucChaId: form.mucChaId || null, laNhom: form.laNhom, ...itemFields(form) };
}
/** Sửa mục: mã không đổi. */
export const toItemUpdatePayload = (form: ItemForm) => itemFields(form);

export interface StatusForm {
  trangThai: string;
  lyDo: string;
  ghiChu: string;
}
/** Ghi trạng thái: "không áp dụng" phải có lý do. Có đủ tài liệu để ghi "đủ" hay chưa do máy chủ kiểm tra. */
export function toStatusPayload(form: StatusForm) {
  if (!form.trangThai) throw new Error('Cần chọn trạng thái.');
  if (form.trangThai === 'KHONG_AP_DUNG' && !form.lyDo.trim()) throw new Error('Ghi "không áp dụng" thì cần ghi lý do.');
  return { trangThai: form.trangThai, ...(form.trangThai === 'KHONG_AP_DUNG' ? { lyDo: form.lyDo.trim() } : {}), ...(form.ghiChu.trim() ? { ghiChu: form.ghiChu.trim() } : {}) };
}

// ----- Hồ sơ vật liệu

export const DOC_KIND_LABELS: Record<string, string> = { XUAT_XU: 'Chứng từ xuất xứ', CHAT_LUONG: 'Chứng chỉ chất lượng', THI_NGHIEM: 'Kết quả thí nghiệm', HOP_QUY: 'Chứng nhận hợp quy' };
export const DOC_KIND_ATTACHMENT: Record<string, string> = { XUAT_XU: 'MaterialDocOrigin', CHAT_LUONG: 'MaterialDocQuality', THI_NGHIEM: 'MaterialDocTest', HOP_QUY: 'MaterialDocConformity' };
export const TEST_RESULT_LABELS: Record<string, string> = { DAT: 'Đạt', KHONG_DAT: 'Không đạt' };

export interface Lot {
  id: string;
  projectId: string;
  so: string;
  vatTu: { id: string; ma: string; ten: string; donVi: string; thuocDienHopQuy: boolean } | null;
  soLo: string;
  nhaCungCapId: string | null;
  tenNhaCungCap: string | null;
  nhaSanXuat: string | null;
  soLuong: string | null;
  ngayNhap: string | null;
  phieuNhap: { id: string; so: string; ngay: string } | null;
  bienBanNghiemThu: { id: string; so: string; phienBan: number; trangThai: string }[];
  hangMucId: string | null;
  ketQuaThiNghiem: string | null;
  ghiChuThiNghiem: string | null;
  ghiChu: string | null;
  daHuy: boolean;
  lyDoHuy: string | null;
  trangThaiDoiChieu: string;
  taiLieu: { loai: string; batBuoc: boolean; soTep: number }[];
  du: boolean;
  thieu: string[];
  canhBao: string[];
}
export interface LotDetail extends Lot {
  nguoiLap: string | null;
  lichSu: HistoryRow[];
}

/** Chữ tóm tắt chứng từ của một lô theo kết quả máy chủ trả. */
export const lotDocText = (lot: Pick<Lot, 'du' | 'thieu'>) => (lot.du ? 'Đủ chứng từ bắt buộc' : `Thiếu: ${lot.thieu.map((k) => (DOC_KIND_LABELS[k] ?? k).toLowerCase()).join(', ')}`);

export interface LotForm {
  vatTuId: string;
  soLo: string;
  tenNhaCungCap: string;
  nhaSanXuat: string;
  soLuong: string;
  ngayNhap: string;
  phieuNhapId: string;
  bienBanNghiemThuIds: string[];
  hangMucId: string;
  ketQuaThiNghiem: string;
  ghiChuThiNghiem: string;
  ghiChu: string;
}
export const EMPTY_LOT_FORM: LotForm = { vatTuId: '', soLo: '', tenNhaCungCap: '', nhaSanXuat: '', soLuong: '', ngayNhap: '', phieuNhapId: '', bienBanNghiemThuIds: [], hangMucId: '', ketQuaThiNghiem: '', ghiChuThiNghiem: '', ghiChu: '' };
export const lotToForm = (l: Lot): LotForm => ({
  vatTuId: l.vatTu?.id ?? '', soLo: l.soLo, tenNhaCungCap: l.tenNhaCungCap ?? '', nhaSanXuat: l.nhaSanXuat ?? '', soLuong: l.soLuong ? String(Number(l.soLuong)) : '', ngayNhap: l.ngayNhap ? l.ngayNhap.slice(0, 10) : '',
  phieuNhapId: l.phieuNhap?.id ?? '', bienBanNghiemThuIds: l.bienBanNghiemThu.map((b) => b.id), hangMucId: l.hangMucId ?? '', ketQuaThiNghiem: l.ketQuaThiNghiem ?? '', ghiChuThiNghiem: l.ghiChuThiNghiem ?? '', ghiChu: l.ghiChu ?? '',
});

/** Hồ sơ lô: phải có vật tư và số lô; số lượng (nếu ghi) là số dương, tối đa 4 chữ số lẻ, nhận cả dấu phẩy thập phân. */
export function toLotPayload(form: LotForm, existingSupplierId: string | null = null) {
  if (!form.vatTuId) throw new Error('Cần chọn vật tư.');
  if (!form.soLo.trim()) throw new Error('Cần ghi số lô.');
  const quantity = form.soLuong.trim().replace(',', '.');
  if (quantity && (!/^\d+(\.\d{1,4})?$/.test(quantity) || Number(quantity) <= 0)) throw new Error('Số lượng phải là số dương, tối đa 4 chữ số lẻ.');
  return {
    vatTuId: form.vatTuId, soLo: form.soLo.trim(), nhaCungCapId: existingSupplierId, tenNhaCungCap: form.tenNhaCungCap.trim() || null, nhaSanXuat: form.nhaSanXuat.trim() || null, soLuong: quantity || null,
    ngayNhap: form.ngayNhap || null, phieuNhapId: form.phieuNhapId || null, bienBanNghiemThuIds: form.bienBanNghiemThuIds, hangMucId: form.hangMucId || null,
    ketQuaThiNghiem: form.ketQuaThiNghiem || null, ghiChuThiNghiem: form.ghiChuThiNghiem.trim() || null, ghiChu: form.ghiChu.trim() || null,
  };
}

// ----- Bản vẽ

export const DRAWING_KIND_LABELS: Record<string, string> = { THIET_KE: 'Thiết kế', DIEU_CHINH: 'Điều chỉnh', HOAN_CONG: 'Hoàn công' };
export const REVISION_STATUS_LABELS: Record<string, string> = { NHAP: 'Chờ ghi nhận duyệt', DA_DUYET: 'Đã duyệt', HUY: 'Đã hủy' };
export const REVISION_STATUS_TONE: Record<string, Tone> = { NHAP: 'cho', DA_DUYET: 'dat', HUY: 'nhap' };

// VC-1b (docs/74; PL-85 CHUA-DOI-CHIEU): vòng đời thông tin bốn trạng thái. Giao diện không tự suy trạng thái: chỉ hiện nhãn, cờ máy chủ trả.
export const CDE_STATES = ['DANG_SOAN', 'CHIA_SE', 'PHAT_HANH', 'LUU_TRU'] as const;
export type CdeState = (typeof CDE_STATES)[number];
export const CDE_STATE_LABELS: Record<CdeState, string> = { DANG_SOAN: 'Đang soạn', CHIA_SE: 'Chia sẻ', PHAT_HANH: 'Phát hành', LUU_TRU: 'Lưu trữ' };
export const CDE_STATE_TONE: Record<CdeState, Tone> = { DANG_SOAN: 'nhap', CHIA_SE: 'cho', PHAT_HANH: 'dat', LUU_TRU: 'nhap' };
/** Nhãn vòng đời: ưu tiên nhãn máy chủ gửi; máy chủ cũ không gửi trạng thái thì trả null (không hiện nhãn). */
export const cdeLabel = (rev: Pick<RevisionBrief, 'trangThaiVongDoi' | 'nhanTrangThaiVongDoi'>): string | null =>
  rev.trangThaiVongDoi ? (rev.nhanTrangThaiVongDoi ?? CDE_STATE_LABELS[rev.trangThaiVongDoi] ?? rev.trangThaiVongDoi) : null;
/** Phiên bản đang ở trạng thái Chia sẻ (đã gửi xem xét): khóa sửa, khóa tệp. */
export const isShared = (rev: Pick<RevisionBrief, 'trangThai' | 'trangThaiVongDoi' | 'chiaSeLuc'>) => rev.trangThai === 'NHAP' && (rev.trangThaiVongDoi === 'CHIA_SE' || !!rev.chiaSeLuc);
/** Cộng bộ đếm `soPhienBanTheoVongDoi` của cả danh sách bản vẽ; dòng thiếu bộ đếm (máy chủ cũ) tính 0. */
export function cdeTotals(rows: Pick<DrawingHeader, 'soPhienBanTheoVongDoi'>[]): Record<CdeState, number> {
  const total = { DANG_SOAN: 0, CHIA_SE: 0, PHAT_HANH: 0, LUU_TRU: 0 } as Record<CdeState, number>;
  for (const r of rows) for (const k of CDE_STATES) total[k] += r.soPhienBanTheoVongDoi?.[k] ?? 0;
  return total;
}
/** Chữ ngắn bộ đếm: "Đang soạn 1 · Chia sẻ 2 · Phát hành 3 · Lưu trữ 0". */
export const cdeCountText = (counts: Record<CdeState, number> | undefined) => (counts ? CDE_STATES.map((k) => `${CDE_STATE_LABELS[k]} ${counts[k] ?? 0}`).join(' · ') : '—');

/** VC-1: cấu hình `vongDoiThongTin` (Quản trị → Bản vẽ). */
export interface CdeConfig {
  batBuocChiaSeTruocPhatHanh: boolean;
  /** VC-1d: mã loại hồ sơ kho M28 đi theo vòng đời thông tin (máy chủ trả; VC-1f sửa ở Quản trị → Bản vẽ). */
  loaiHoSoThietKe?: string[];
}

export interface RevisionBrief {
  id: string;
  thuTu: number;
  kyHieu: string;
  loai: string;
  trangThai: string;
  noiDungThayDoi: string | null;
  nguoiDuyet: string | null;
  vanBanDuyet: string | null;
  ngayDuyet: string | null;
  lyDoHuy: string | null;
  nguoiLapId: string | null;
  lapLuc: string;
  /** VC-1/VC-1b: trạng thái vòng đời do máy chủ suy ra; máy chủ cũ không gửi. */
  trangThaiVongDoi?: CdeState;
  nhanTrangThaiVongDoi?: string;
  duocDungThiCong?: boolean;
  chiaSeLuc?: string | null;
  ghiChuChiaSe?: string | null;
}
export interface Revision extends RevisionBrief {
  nguoiLap: string | null;
  nguoiGhiNhanDuyet: string | null;
  ghiNhanLuc: string | null;
  soTep: number;
  laBanHienHanh: boolean;
  laBanHoanCongHienHanh: boolean;
  nguoiLapKhongTuDuyet: boolean;
  nguoiChiaSe?: string | null;
  /** M28-5: trạng thái sử dụng do máy chủ suy ra (NHAP, DANG_THI_CONG, BI_THAY_THE, HOAN_CONG, HUY) và bản thay thế; máy chủ cũ không gửi. */
  trangThaiSuDung?: string;
  thayBoi?: { id: string; kyHieu: string | null; ngayDuyet: string | null } | null;
}
/** GY-0051: chữ nhãn "Bị thay thế" của một phiên bản (theo máy chủ), kèm ký hiệu bản thay và ngày duyệt bản đó; không bị thay thì null. */
export function supersededText(rev: Pick<Revision, 'trangThaiSuDung' | 'thayBoi'>): string | null {
  if (rev.trangThaiSuDung !== 'BI_THAY_THE') return null;
  const by = rev.thayBoi?.kyHieu;
  if (!by) return 'Bị thay thế';
  return `Bị thay thế bởi ${by}${rev.thayBoi?.ngayDuyet ? ` (duyệt ${formatDate(rev.thayBoi.ngayDuyet)})` : ''}`;
}
export interface DrawingHeader {
  id: string;
  projectId: string;
  soHieu: string;
  ten: string;
  boMon: string | null;
  hangMucId: string | null;
  soPhienBan: number;
  banHienHanh: RevisionBrief | null;
  banHoanCong: RevisionBrief | null;
  soBanChoDuyet: number;
  /** VC-1: số phiên bản theo bốn trạng thái vòng đời (máy chủ đếm). */
  soPhienBanTheoVongDoi?: Record<CdeState, number>;
}
export interface Drawing extends DrawingHeader {
  nguoiLap: string | null;
  phienBan: Revision[];
  /** GY-0033: tên các bên của dự án, gợi ý cho ô người duyệt (chỉ người có quyền ghi nhận duyệt). */
  goiYNguoiDuyet?: string[];
  lichSu: HistoryRow[];
}

/** Chữ bản hiện hành: "B (điều chỉnh)"; chưa có bản nào được duyệt thì ghi rõ. */
export const currentText = (rev: RevisionBrief | null, none = 'Chưa có bản được duyệt') => (rev ? `${rev.kyHieu} (${(DRAWING_KIND_LABELS[rev.loai] ?? rev.loai).toLowerCase()})` : none);

export interface DrawingForm {
  soHieu: string;
  ten: string;
  boMon: string;
  hangMucId: string;
}
export const EMPTY_DRAWING_FORM: DrawingForm = { soHieu: '', ten: '', boMon: '', hangMucId: '' };
export const drawingToForm = (d: DrawingHeader): DrawingForm => ({ soHieu: d.soHieu, ten: d.ten, boMon: d.boMon ?? '', hangMucId: d.hangMucId ?? '' });
export function toDrawingPayload(form: DrawingForm) {
  if (!form.soHieu.trim()) throw new Error('Cần ghi số hiệu bản vẽ.');
  if (!form.ten.trim()) throw new Error('Cần ghi tên bản vẽ.');
  return { soHieu: form.soHieu.trim(), ten: form.ten.trim(), boMon: form.boMon.trim() || null, hangMucId: form.hangMucId || null };
}

export interface RevisionForm {
  kyHieu: string;
  loai: string;
  noiDungThayDoi: string;
}
export const EMPTY_REVISION_FORM: RevisionForm = { kyHieu: '', loai: '', noiDungThayDoi: '' };
export function toRevisionPayload(form: RevisionForm) {
  if (!form.kyHieu.trim()) throw new Error('Cần ghi ký hiệu phiên bản.');
  if (!form.loai) throw new Error('Cần chọn loại phiên bản.');
  if (form.loai === 'DIEU_CHINH' && !form.noiDungThayDoi.trim()) throw new Error('Bản điều chỉnh cần ghi nội dung thay đổi.');
  return { kyHieu: form.kyHieu.trim(), loai: form.loai, noiDungThayDoi: form.noiDungThayDoi.trim() || null };
}

export interface ApproveForm {
  nguoiDuyet: string;
  vanBanDuyet: string;
  ngayDuyet: string;
}
export const EMPTY_APPROVE_FORM: ApproveForm = { nguoiDuyet: '', vanBanDuyet: '', ngayDuyet: '' };
/** Ghi nhận duyệt: phải có người (đơn vị) duyệt, số văn bản duyệt và ngày duyệt. */
export function toApprovePayload(form: ApproveForm) {
  if (!form.nguoiDuyet.trim()) throw new Error('Cần ghi người hoặc đơn vị duyệt.');
  if (!form.vanBanDuyet.trim()) throw new Error('Cần ghi số, ký hiệu văn bản duyệt.');
  if (!form.ngayDuyet) throw new Error('Cần chọn ngày duyệt.');
  return { nguoiDuyet: form.nguoiDuyet.trim(), vanBanDuyet: form.vanBanDuyet.trim(), ngayDuyet: form.ngayDuyet };
}
