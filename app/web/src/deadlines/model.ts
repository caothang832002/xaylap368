// M7-3 (docs/46 mục M7; PL-11, PL-12, PL-19): kiểu dữ liệu, nhãn và hàm thuần của màn hình bảo hiểm, thiết bị – kiểm định, bảo hành.
// Giao diện KHÔNG tự tính và không tự quyết: hợp đồng bảo hiểm còn hiệu lực hay hết hạn, loại bắt buộc còn thiếu, thiết bị có đủ
// điều kiện sử dụng không, bảo hành hết hạn chưa xác nhận, đủ điều kiện hoàn trả tiền giữ lại hay chưa đều do máy chủ trả về;
// ở đây chỉ kiểm tra người dùng đã điền đủ trước khi gửi.
import type { Tone } from '../components/ui';
import type { HistoryRow } from '../fieldwork/model';

export const DEADLINE_TABS = [
  ['bao-hiem', 'Bảo hiểm'],
  ['thiet-bi', 'Thiết bị, kiểm định'],
  ['bao-hanh', 'Bảo hành'],
] as const;
export type DeadlineTab = (typeof DEADLINE_TABS)[number][0];
export const isDeadlineTab = (value: string | undefined): value is DeadlineTab => DEADLINE_TABS.some(([code]) => code === value);

export const DEADLINE_HISTORY_LABELS: Record<string, string> = {
  LAP: 'Lập', SUA: 'Sửa', KET_THUC: 'Kết thúc theo dõi', HUY: 'Hủy', KIEM_DINH: 'Ghi kiểm định', NGUNG_DUNG: 'Ngừng dùng', DANG_DUNG: 'Dùng lại',
  YEU_CAU_SUA_CHUA: 'Yêu cầu sửa chữa', DA_SUA: 'Đã sửa xong', HUY_YEU_CAU: 'Hủy yêu cầu sửa chữa', XAC_NHAN_HOAN_THANH: 'Xác nhận hoàn thành bảo hành',
};

const text = (value: string) => value.trim();
const need = (value: string, message: string) => {
  if (!value.trim()) throw new Error(message);
  return value.trim();
};
const needDate = (value: string, message: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(message);
  return value;
};
const day = (value: string | null | undefined) => (value ? value.slice(0, 10) : '');

// ----- Bảo hiểm (PL-12)

export const OBLIGOR_LABELS: Record<string, string> = { CHU_DAU_TU: 'Chủ đầu tư', NHA_THAU: 'Nhà thầu', NHA_THAU_PHU: 'Nhà thầu phụ', TU_VAN: 'Tư vấn', KHAC: 'Khác' };
export const POLICY_STATUS_LABELS: Record<string, string> = { HIEU_LUC: 'Còn hiệu lực', HET_HAN: 'Hết hạn', CHUA_HIEU_LUC: 'Chưa đến ngày hiệu lực', DA_KET_THUC: 'Đã kết thúc', HUY: 'Đã hủy' };
export const POLICY_STATUS_TONE: Record<string, Tone> = { HIEU_LUC: 'dat', HET_HAN: 'loi', CHUA_HIEU_LUC: 'tin', DA_KET_THUC: 'nhap', HUY: 'nhap' };

export interface InsuranceKind {
  ma: string;
  ten: string;
  benCoNghiaVuMacDinh: string;
  batBuoc: boolean;
}
export interface Policy {
  id: string;
  projectId: string;
  hopDongId: string | null;
  loai: string;
  tenLoai: string;
  benCoNghiaVu: string;
  tenBenMua: string;
  doanhNghiepBaoHiem: string;
  soHopDong: string;
  soTienBaoHiem: string | null;
  hieuLucTu: string;
  hieuLucDen: string;
  trangThai: string;
  trangThaiThucTe: string;
  soNgayConLai: number;
  lyDoDong: string | null;
  ghiChu: string | null;
  lichSu?: HistoryRow[];
}
export interface Coverage {
  trangThaiPhapLy: string;
  ghiChu: string;
  theoLoai: (InsuranceKind & { soHopDongHieuLuc: number; thieu: boolean })[];
  canhBao: string[];
}

export interface PolicyForm {
  loai: string;
  hopDongId: string;
  benCoNghiaVu: string;
  tenBenMua: string;
  doanhNghiepBaoHiem: string;
  soHopDong: string;
  soTienBaoHiem: string;
  hieuLucTu: string;
  hieuLucDen: string;
  ghiChu: string;
}
export const EMPTY_POLICY_FORM: PolicyForm = { loai: '', hopDongId: '', benCoNghiaVu: '', tenBenMua: '', doanhNghiepBaoHiem: '', soHopDong: '', soTienBaoHiem: '', hieuLucTu: '', hieuLucDen: '', ghiChu: '' };
export const policyToForm = (p: Policy): PolicyForm => ({
  loai: p.loai, hopDongId: p.hopDongId ?? '', benCoNghiaVu: p.benCoNghiaVu, tenBenMua: p.tenBenMua, doanhNghiepBaoHiem: p.doanhNghiepBaoHiem, soHopDong: p.soHopDong,
  soTienBaoHiem: p.soTienBaoHiem ?? '', hieuLucTu: day(p.hieuLucTu), hieuLucDen: day(p.hieuLucDen), ghiChu: p.ghiChu ?? '',
});
export function toPolicyPayload(form: PolicyForm) {
  const amount = form.soTienBaoHiem.replace(/[.\s]/g, '');
  if (amount && !/^\d+$/.test(amount)) throw new Error('Số tiền bảo hiểm phải là số nguyên đồng.');
  const from = needDate(form.hieuLucTu, 'Cần chọn ngày bắt đầu hiệu lực.');
  const to = needDate(form.hieuLucDen, 'Cần chọn ngày hết hiệu lực.');
  if (to < from) throw new Error('Ngày hết hiệu lực phải từ ngày bắt đầu hiệu lực trở đi.');
  return {
    loai: need(form.loai, 'Cần chọn loại bảo hiểm.'), hopDongId: form.hopDongId || null, benCoNghiaVu: need(form.benCoNghiaVu, 'Cần chọn bên có nghĩa vụ mua.'), tenBenMua: need(form.tenBenMua, 'Cần ghi tên bên mua bảo hiểm.'),
    doanhNghiepBaoHiem: need(form.doanhNghiepBaoHiem, 'Cần ghi doanh nghiệp bảo hiểm.'), soHopDong: need(form.soHopDong, 'Cần ghi số hợp đồng bảo hiểm.'), soTienBaoHiem: amount || null, hieuLucTu: from, hieuLucDen: to, ghiChu: text(form.ghiChu) || null,
  };
}
/** Câu thời hạn theo số ngày máy chủ trả. */
export const daysText = (days: number) => (days < 0 ? `quá ${-days} ngày` : days === 0 ? 'hết hạn hôm nay' : `còn ${days} ngày`);

// ----- Thiết bị, kiểm định (PL-11)

export const ELIGIBILITY_TONE: Record<string, Tone> = { DU_DIEU_KIEN: 'dat', KHONG_DU_DIEU_KIEN: 'loi', KHONG_CAN_KIEM_DINH: 'nhap' };
export const INSPECTION_RESULT_LABELS: Record<string, string> = { DAT: 'Đạt', KHONG_DAT: 'Không đạt' };

export interface Inspection {
  id: string;
  loaiKiemDinh: string;
  soGiayChungNhan: string;
  toChucKiemDinh: string;
  ngayKiemDinh: string;
  hanKiemDinh: string;
  ketQua: string;
  ghiChu: string | null;
  dangTinh: boolean;
  hetHan: boolean;
  soNgayConLai: number;
}
export interface EquipmentRow {
  id: string;
  projectId: string;
  ma: string;
  ten: string;
  loai: string | null;
  chuSoHuu: string | null;
  canKiemDinh: boolean;
  trangThai: string;
  ghiChu: string | null;
  tinhTrang: string;
  duDieuKienSuDung: boolean;
  nhan: string;
  lyDo: string[];
  kiemDinh: Inspection[];
  lichSu?: HistoryRow[];
}
export interface EquipmentForm {
  ma: string;
  ten: string;
  loai: string;
  chuSoHuu: string;
  canKiemDinh: boolean;
  ghiChu: string;
}
export const EMPTY_EQUIPMENT_FORM: EquipmentForm = { ma: '', ten: '', loai: '', chuSoHuu: '', canKiemDinh: true, ghiChu: '' };
export const equipmentToForm = (e: EquipmentRow): EquipmentForm => ({ ma: e.ma, ten: e.ten, loai: e.loai ?? '', chuSoHuu: e.chuSoHuu ?? '', canKiemDinh: e.canKiemDinh, ghiChu: e.ghiChu ?? '' });
export function toEquipmentPayload(form: EquipmentForm) {
  return { ma: need(form.ma, 'Cần ghi mã thiết bị.'), ten: need(form.ten, 'Cần ghi tên thiết bị.'), loai: text(form.loai) || null, chuSoHuu: text(form.chuSoHuu) || null, canKiemDinh: form.canKiemDinh, ghiChu: text(form.ghiChu) || null };
}
export interface InspectionForm {
  loaiKiemDinh: string;
  soGiayChungNhan: string;
  toChucKiemDinh: string;
  ngayKiemDinh: string;
  hanKiemDinh: string;
  ketQua: string;
  ghiChu: string;
}
export const EMPTY_INSPECTION_FORM: InspectionForm = { loaiKiemDinh: '', soGiayChungNhan: '', toChucKiemDinh: '', ngayKiemDinh: '', hanKiemDinh: '', ketQua: 'DAT', ghiChu: '' };
export function toInspectionPayload(form: InspectionForm) {
  const on = needDate(form.ngayKiemDinh, 'Cần chọn ngày kiểm định.');
  const due = needDate(form.hanKiemDinh, 'Cần chọn hạn kiểm định.');
  if (due < on) throw new Error('Hạn kiểm định phải từ ngày kiểm định trở đi.');
  return {
    loaiKiemDinh: need(form.loaiKiemDinh, 'Cần ghi loại kiểm định.'), soGiayChungNhan: need(form.soGiayChungNhan, 'Cần ghi số giấy chứng nhận hoặc biên bản kiểm định.'), toChucKiemDinh: need(form.toChucKiemDinh, 'Cần ghi tổ chức kiểm định.'),
    ngayKiemDinh: on, hanKiemDinh: due, ketQua: form.ketQua === 'KHONG_DAT' ? 'KHONG_DAT' : 'DAT', ghiChu: text(form.ghiChu) || null,
  };
}

// ----- Bảo hành (PL-19)

export const WARRANTY_STATUS_LABELS: Record<string, string> = { DANG_BAO_HANH: 'Đang bảo hành', DA_XAC_NHAN_HOAN_THANH: 'Đã xác nhận hoàn thành', HUY: 'Đã hủy' };
export const CLAIM_STATUS_LABELS: Record<string, string> = { MO: 'Chưa sửa', DA_SUA: 'Đã sửa xong', HUY: 'Đã hủy' };
export const CLAIM_STATUS_TONE: Record<string, Tone> = { MO: 'cho', DA_SUA: 'dat', HUY: 'nhap' };

export interface Claim {
  id: string;
  so: number;
  noiDung: string;
  viTri: string | null;
  ngayYeuCau: string;
  hanSua: string;
  trangThai: string;
  quaHan: boolean;
  ngaySuaXong: string | null;
  ghiChuSua: string | null;
  lyDoHuy: string | null;
}
export interface Warranty {
  id: string;
  projectId: string;
  hopDongId: string;
  phamVi: string;
  batDau: string;
  ketThuc: string;
  trangThai: string;
  ghiChu: string | null;
  soNgayConLai: number;
  hetHanChuaXacNhan: boolean;
  vanBanXacNhan: string | null;
  ngayXacNhan: string | null;
  lyDoHuy: string | null;
  nguoiLapId: string | null;
  soYeuCauDangMo: number;
  yeuCauSuaChua: Claim[];
  nguoiLap?: string | null;
  nguoiXacNhan?: string | null;
  lichSu?: HistoryRow[];
}
/** Nhãn trạng thái của một đợt bảo hành theo cờ máy chủ trả: hết hạn mà chưa xác nhận thì nói rõ, không coi là xong. */
export function warrantyBadge(w: Pick<Warranty, 'trangThai' | 'hetHanChuaXacNhan'>): { tone: Tone; text: string } {
  if (w.hetHanChuaXacNhan) return { tone: 'loi', text: 'Hết hạn, chưa có xác nhận hoàn thành' };
  if (w.trangThai === 'DA_XAC_NHAN_HOAN_THANH') return { tone: 'dat', text: WARRANTY_STATUS_LABELS.DA_XAC_NHAN_HOAN_THANH };
  if (w.trangThai === 'HUY') return { tone: 'nhap', text: WARRANTY_STATUS_LABELS.HUY };
  return { tone: 'tin', text: WARRANTY_STATUS_LABELS.DANG_BAO_HANH };
}
export interface WarrantyForm {
  hopDongId: string;
  phamVi: string;
  batDau: string;
  ketThuc: string;
  ghiChu: string;
}
export const EMPTY_WARRANTY_FORM: WarrantyForm = { hopDongId: '', phamVi: '', batDau: '', ketThuc: '', ghiChu: '' };
export const warrantyToForm = (w: Warranty): WarrantyForm => ({ hopDongId: w.hopDongId, phamVi: w.phamVi, batDau: day(w.batDau), ketThuc: day(w.ketThuc), ghiChu: w.ghiChu ?? '' });
export function toWarrantyPayload(form: WarrantyForm) {
  const from = needDate(form.batDau, 'Cần chọn ngày bắt đầu bảo hành.');
  const to = needDate(form.ketThuc, 'Cần chọn ngày hết thời hạn bảo hành.');
  if (to < from) throw new Error('Ngày hết thời hạn bảo hành phải từ ngày bắt đầu trở đi.');
  return { hopDongId: need(form.hopDongId, 'Cần chọn hợp đồng.'), phamVi: need(form.phamVi, 'Cần ghi phạm vi bảo hành.'), batDau: from, ketThuc: to, ghiChu: text(form.ghiChu) || null };
}
export interface ClaimForm {
  noiDung: string;
  viTri: string;
  ngayYeuCau: string;
  hanSua: string;
}
export const EMPTY_CLAIM_FORM: ClaimForm = { noiDung: '', viTri: '', ngayYeuCau: '', hanSua: '' };
export function toClaimPayload(form: ClaimForm) {
  const on = needDate(form.ngayYeuCau, 'Cần chọn ngày yêu cầu.');
  const due = needDate(form.hanSua, 'Cần chọn hạn sửa.');
  if (due < on) throw new Error('Hạn sửa phải từ ngày yêu cầu trở đi.');
  return { noiDung: need(form.noiDung, 'Cần ghi nội dung cần sửa chữa.'), viTri: text(form.viTri) || null, ngayYeuCau: on, hanSua: due };
}
export function toClaimFixedPayload(form: { ngaySuaXong: string; ghiChu: string }) {
  return { ngaySuaXong: needDate(form.ngaySuaXong, 'Cần chọn ngày sửa xong.'), ghiChu: text(form.ghiChu) || null };
}
export function toCompletePayload(form: { vanBan: string; ngay: string }) {
  return { vanBan: need(form.vanBan, 'Cần ghi văn bản xác nhận hoàn thành bảo hành.'), ngay: needDate(form.ngay, 'Cần chọn ngày xác nhận.') };
}

/** Kết quả kiểm tra quy tắc pháp lý máy chủ trả kèm (PL-19). */
export interface RuleCheckView {
  ruleCode: string;
  outcome: string;
  message: string;
  rule: { legalStatus: string } | null;
}
export interface ReleaseCondition {
  coBaoHanh: boolean;
  daXacNhanHet: boolean;
  duDieuKien: boolean;
  soChuaXacNhan: number;
  soHetHanChuaXacNhan: number;
  thongDiep: string;
  kiemTraPhapLy: RuleCheckView[];
}
/**
 * Có phải ghi lý do khi xác nhận hoàn trả, giải tỏa không: chỉ khi máy chủ báo hợp đồng có bảo hành mà chưa đủ điều kiện. Máy chủ
 * báo CHAN (quy tắc đã được pháp chế xác nhận) thì không làm được dù có lý do.
 */
export function releaseMode(cond: ReleaseCondition): 'DUOC' | 'CAN_LY_DO' | 'CHAN' {
  if (!cond.coBaoHanh || cond.duDieuKien) return 'DUOC';
  return cond.kiemTraPhapLy.some((c) => c.outcome === 'CHAN') ? 'CHAN' : 'CAN_LY_DO';
}
export function toRetentionReleasePayload(form: { chungCu: string; lyDo: string }, mode: 'DUOC' | 'CAN_LY_DO' | 'CHAN') {
  const chungCu = need(form.chungCu, 'Cần ghi chứng cứ (ví dụ số biên bản xác nhận hoàn thành bảo hành).');
  if (mode !== 'CAN_LY_DO') return { chungCu };
  return { chungCu, lyDoChuaXacNhanBaoHanh: need(form.lyDo, 'Hợp đồng chưa có xác nhận hoàn thành bảo hành: cần ghi rõ lý do vẫn xác nhận hoàn trả.') };
}
export function toRevokePayload(form: { ngay: string; vanBan: string; lyDo: string }, mode: 'DUOC' | 'CAN_LY_DO' | 'CHAN') {
  const base = { ngay: needDate(form.ngay, 'Cần chọn ngày giải tỏa.'), vanBan: need(form.vanBan, 'Cần ghi văn bản giải tỏa bảo lãnh.') };
  if (mode !== 'CAN_LY_DO') return base;
  return { ...base, lyDoChuaXacNhanBaoHanh: need(form.lyDo, 'Hợp đồng chưa có xác nhận hoàn thành bảo hành: cần ghi rõ lý do vẫn giải tỏa bảo lãnh bảo hành.') };
}
