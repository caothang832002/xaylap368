// M19-8 (docs/52 mục 6.1, 6.2, 6.8): kiểu dữ liệu, nhãn và hàm thuần của màn hình nhân sự (danh sách, chi tiết, hợp đồng lao động,
// cấu hình). Che dữ liệu riêng tư, lương làm ở máy chủ (mục 4.10); giao diện chỉ hiện ô "không được xem" khi máy chủ trả null.
import type { Me } from '../components/common';

export type EmployeeKind = 'VAN_PHONG' | 'GIAN_TIEP_CONG_TRUONG' | 'TRUC_TIEP';
export type EmployeeStatus = 'THU_VIEC' | 'CHINH_THUC' | 'TAM_NGHI' | 'DA_NGHI';
export type JobGroup = 'QUAN_LY' | 'KY_THUAT' | 'NGHIEP_VU' | 'CONG_NHAN';
export type ContractStatus = 'NHAP' | 'HIEU_LUC' | 'HET_HAN' | 'CHAM_DUT';
export type SalaryUnit = 'THANG' | 'NGAY' | 'GIO';

export const KIND_LABELS: Record<EmployeeKind, string> = { VAN_PHONG: 'Văn phòng', GIAN_TIEP_CONG_TRUONG: 'Gián tiếp công trường', TRUC_TIEP: 'Trực tiếp (công nhân)' };
export const STATUS_LABELS: Record<EmployeeStatus, string> = { THU_VIEC: 'Thử việc', CHINH_THUC: 'Chính thức', TAM_NGHI: 'Tạm nghỉ', DA_NGHI: 'Đã nghỉ' };
export const GROUP_LABELS: Record<JobGroup, string> = { QUAN_LY: 'Quản lý', KY_THUAT: 'Kỹ thuật', NGHIEP_VU: 'Nghiệp vụ', CONG_NHAN: 'Công nhân' };
export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = { NHAP: 'Nháp', HIEU_LUC: 'Hiệu lực', HET_HAN: 'Hết hạn', CHAM_DUT: 'Chấm dứt' };
export const SALARY_UNIT_LABELS: Record<SalaryUnit, string> = { THANG: 'đồng/tháng', NGAY: 'đồng/ngày', GIO: 'đồng/giờ' };
export const EDUCATION_LABELS: Record<string, string> = {
  PHO_THONG: 'Phổ thông', TRUNG_CAP: 'Trung cấp', CAO_DANG: 'Cao đẳng', DAI_HOC: 'Đại học', THAC_SI: 'Thạc sĩ', TIEN_SI: 'Tiến sĩ', KHAC: 'Khác',
};
export const GENDER_LABELS: Record<string, string> = { NAM: 'Nam', NU: 'Nữ', KHAC: 'Khác' };
export const TRAINING_RESULT_LABELS: Record<string, string> = { DAT: 'Đạt', KHONG_DAT: 'Không đạt', CHUA_CO: 'Chưa có kết quả' };

export const statusTone = (s: EmployeeStatus) => (s === 'CHINH_THUC' ? 'dat' : s === 'THU_VIEC' ? 'cho' : s === 'TAM_NGHI' ? 'cho' : 'nhap') as 'dat' | 'cho' | 'nhap';
export const contractTone = (s: ContractStatus) => (s === 'HIEU_LUC' ? 'dat' : s === 'CHAM_DUT' || s === 'HET_HAN' ? 'loi' : 'nhap') as 'dat' | 'loi' | 'nhap';

/** Chữ hiện thay cho ô bị che ở máy chủ (mục 4.10). */
export const HIDDEN_TEXT = 'Không được xem';

// ---------------------------------------------------------------- Kiểu dữ liệu từ máy chủ

export interface Ref { id: string; ma: string; ten: string }

export interface EmployeeListItem {
  id: string;
  ma: string;
  hoTen: string;
  donVi: Ref;
  chucDanh: (Ref & { nhom: JobGroup }) | null;
  loai: EmployeeKind;
  trangThai: EmployeeStatus;
  ngayVao: string | null;
  ngayNghi: string | null;
  dangODuAn: Ref[];
  coHopDongHieuLuc: boolean;
  hopDongDen: string | null;
  chungChiSapHet: number;
  chungChiHetHan: number;
}

export interface EmployeeDetail extends Omit<EmployeeListItem, 'dangODuAn' | 'coHopDongHieuLuc' | 'hopDongDen' | 'chungChiSapHet' | 'chungChiHetHan'> {
  gioiTinh: string | null;
  ngaySinh: string | null;
  quanLy: { id: string; ma: string; hoTen: string } | null;
  trinhDo: string | null;
  chuyenNganh: string | null;
  soThangKinhNghiemTruoc: number;
  tongKinhNghiemThang: number;
  lichSuTrangThai: { trangThai: EmployeeStatus; tuNgay: string | null; ghiLuc: string }[];
  lyDoNghi: string | null;
  ghiChu: string | null;
  taiKhoan: { id: string; tenDangNhap: string; hoatDong: boolean } | null;
  congNhan: { id: string; ma: string; hoTen: string } | null;
  canhBaoTrung?: { id: string; ma: string; hoTen: string; trangThai: EmployeeStatus }[];
  canhBao?: string[];
}

export const PRIVATE_FIELD_LABELS: [string, string][] = [
  ['soDinhDanh', 'Số định danh cá nhân'],
  ['ngayCap', 'Ngày cấp'],
  ['noiCap', 'Nơi cấp'],
  ['maSoThue', 'Mã số thuế cá nhân'],
  ['soSoBaoHiem', 'Số sổ bảo hiểm xã hội'],
  ['nganHang', 'Ngân hàng'],
  ['soTaiKhoan', 'Số tài khoản'],
  ['dienThoai', 'Điện thoại'],
  ['thuCaNhan', 'Thư điện tử cá nhân'],
  ['diaChiThuongTru', 'Địa chỉ thường trú'],
  ['choOHienTai', 'Chỗ ở hiện tại'],
  ['lienHeKhanCapTen', 'Người liên hệ khẩn cấp'],
  ['lienHeKhanCapQuanHe', 'Quan hệ'],
  ['lienHeKhanCapDienThoai', 'Điện thoại khẩn cấp'],
  ['soNguoiPhuThuoc', 'Số người phụ thuộc'],
  ['phuThuocTuThang', 'Phụ thuộc từ tháng'],
];

export type PrivateView = { duocXem: 'DAY_DU' | 'BON_SO_CUOI' | 'KHONG' } & Record<string, string | number | null>;

export interface RuleEvaluation {
  ma: string;
  coThamSo: boolean;
  thongBao: string | null;
  checks: { outcome: string; message: string }[];
}

export interface ContractTermsView {
  luong: string | null;
  donViLuong: SalaryUnit;
  phuCap: { thanhPhan: string; soTien: string | null }[] | null;
  chucDanhId: string | null;
  noiLamViec: string | null;
  duAnNoiLamViecId: string | null;
  denNgay: string | null;
  phuLucDaAp: string[];
}

export interface ContractSummary {
  id: string;
  so: string;
  loai: string;
  tenLoai: string;
  nhanVien: { id: string; ma: string; hoTen: string; trangThai: EmployeeStatus };
  ngayKy: string | null;
  hieuLucTu: string;
  hieuLucDen: string | null;
  denNgayThucTe: string | null;
  thuViec: boolean;
  thuViecTu: string | null;
  thuViecDen: string | null;
  trangThai: ContractStatus;
  ngayChamDut: string | null;
  soPhuLuc: number;
}

export interface ContractDetail extends ContractSummary {
  chucDanhId: string | null;
  donViId: string | null;
  noiLamViec: string | null;
  duAnNoiLamViecId: string | null;
  duocXemLuong: boolean;
  luong: string | null;
  donViLuong: SalaryUnit;
  phuCap: { thanhPhan: string; soTien: string | null }[] | null;
  luongDongBaoHiem: string | null;
  lyDoChamDut: string | null;
  ghiChu: string | null;
  phuLuc: { id: string; so: string; ngayKy: string | null; hieuLucTu: string; trangThai: 'NHAP' | 'HIEU_LUC'; ghiChu: string | null; thayDoi: Record<string, unknown> }[];
  tep: { id: string; tenTep: string; duongDan: string }[];
  hieuLucHomNay: ContractTermsView | null;
  phapLy: RuleEvaluation[];
}

export interface ContractType { ma: string; ten: string; coThoiHan: boolean; laHopDongLaoDong: boolean; tinhBaoHiemBatBuoc: boolean }

export interface NhanSuConfig {
  nhomTep: { ma: string; ten: string }[];
  lyDoNghi: { ma: string; ten: string }[];
  loaiHopDong: ContractType[];
  baoTruocHetHanNgay: number;
  baoTruocHetThuViecNgay: number;
  mauInHopDong: string | null;
  anhXaChucDanhVaiTro: { chucDanh: string; vaiTro: string }[];
  kyHieuCong: { ma: string; ten: string; congPhanVan: number; tinhLuong: boolean; truPhepNam: boolean; loai: string }[];
  loaiChungChi: { ma: string; ten: string; hanhNghe: boolean; vanHanhMay: boolean }[];
  baoTruocHetHanChungChiNgay: number;
  capCanThucChung: number;
  loaiKhoaDaoTao: { ma: string; ten: string }[];
}

export interface JobTitle { id: string; ma: string; ten: string; nhom: JobGroup; nghe: string | null; dangDung: boolean }

// ---------------------------------------------------------------- Quyền (chỉ để ẩn bớt nút; máy chủ quyết định)

export const HR_MENU_PERMISSIONS = ['NHAN_SU_HO_SO_XEM', 'NHAN_SU_HO_SO_SUA', 'HOP_DONG_LD_SUA'];

export function hrRights(me: Me | null) {
  const has = (p: string) => (me ? hasCompany(me, p) : false);
  return {
    xemTatCa: has('NHAN_SU_HO_SO_XEM') || has('NHAN_SU_HO_SO_SUA'),
    suaHoSo: has('NHAN_SU_HO_SO_SUA'),
    suaHopDong: has('HOP_DONG_LD_SUA'),
    xemHopDong: has('NHAN_SU_HO_SO_XEM') || has('NHAN_SU_HO_SO_SUA') || has('HOP_DONG_LD_SUA'),
    cauHinh: has('NHAN_SU_CAU_HINH'),
    // M19-9: chấm công văn phòng (gán theo dự án cũng tính — chỉ huy trưởng chấm ban chỉ huy dự án mình), đơn nghỉ.
    chamCong: me ? ['CHAM_CONG_VP_LAP', 'CHAM_CONG_VP_DUYET', 'NHAN_SU_HO_SO_XEM'].some((p) => (me.vaiTro ?? []).some((r) => r.quyen.includes(p))) : false,
    // M19-10: bảng lương (quyền toàn công ty).
    luong: has('LUONG_XEM') || has('LUONG_LAP') || has('LUONG_CHOT'),
    // M19-11: năng lực và đào tạo (đào tạo theo dự án cũng tính — chỉ huy trưởng lập buổi tại dự án mình).
    nangLuc: me ? !me.taiKhoanNgoai && ['DAO_TAO_SUA', 'NHAN_SU_CAU_HINH', 'NHAN_SU_HO_SO_XEM', 'NHAN_SU_HO_SO_SUA', 'NANG_LUC_DANH_GIA'].some((p) => (me.vaiTro ?? []).some((r) => r.quyen.includes(p))) : false,
    donNghi: me ? ['NGHI_PHEP_DUYET', 'CHAM_CONG_VP_LAP', 'CHAM_CONG_VP_DUYET', 'NHAN_SU_HO_SO_XEM'].some((p) => (me.vaiTro ?? []).some((r) => r.quyen.includes(p))) : false,
  };
}

function hasCompany(me: Me, permission: string): boolean {
  return (me.vaiTro ?? []).some((r) => r.duAnId === null && r.quyen.includes(permission));
}

// ---------------------------------------------------------------- Thẻ của chi tiết nhân viên

export const EMPLOYEE_TABS = [
  { id: 'thong-tin', label: 'Thông tin' },
  { id: 'hop-dong', label: 'Hợp đồng lao động' },
  { id: 'dieu-dong', label: 'Điều động – công trình' },
  { id: 'nang-luc', label: 'Năng lực – chứng chỉ' },
  { id: 'dao-tao', label: 'Đào tạo' },
  { id: 'cham-cong', label: 'Chấm công' },
  { id: 'luong', label: 'Lương' },
] as const;
export type EmployeeTab = (typeof EMPLOYEE_TABS)[number]['id'];
export const isEmployeeTab = (v: string | undefined): v is EmployeeTab => EMPLOYEE_TABS.some((t) => t.id === v);

// ---------------------------------------------------------------- Hàm thuần

const DAY_MS = 86_400_000;

/** Số ngày từ `from` đến `to` (ISO yyyy-mm-dd), âm khi `to` trước `from`. */
export function daysUntil(from: string, to: string): number {
  return Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / DAY_MS);
}

/** Hôm nay theo giờ Việt Nam (yyyy-mm-dd). */
export function todayVn(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

/** Người đang làm: chưa nghỉ việc (thử việc, chính thức, tạm nghỉ). */
export const isWorking = (e: { trangThai: EmployeeStatus }) => e.trangThai !== 'DA_NGHI';

/** Hợp đồng sắp hết: đang hiệu lực, có ngày kết thúc, còn từ 0 đến `days` ngày. */
export function contractEndingSoon(e: Pick<EmployeeListItem, 'coHopDongHieuLuc' | 'hopDongDen'>, today: string, days: number): boolean {
  if (!e.coHopDongHieuLuc || !e.hopDongDen) return false;
  const left = daysUntil(today, e.hopDongDen);
  return left >= 0 && left <= days;
}

/** Ô số liệu của danh sách nhân viên (docs/52 mục 6.1). Chỉ đếm từ dữ liệu máy chủ đã trả, không tính lại gì về lương. */
export function employeeKpis(rows: readonly EmployeeListItem[], today: string, warnDays: number) {
  const working = rows.filter(isWorking);
  return {
    dangLam: working.length,
    thuViec: working.filter((e) => e.trangThai === 'THU_VIEC').length,
    hopDongSapHet: working.filter((e) => contractEndingSoon(e, today, warnDays)).length,
    chungChiSapHet: working.filter((e) => e.chungChiSapHet > 0 || e.chungChiHetHan > 0).length,
    chuaCoHopDong: working.filter((e) => !e.coHopDongHieuLuc).length,
  };
}

/** Số tháng → "3 năm 2 tháng". */
export function monthsText(months: number): string {
  if (months <= 0) return '0 tháng';
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y ? `${y} năm` : '', m ? `${m} tháng` : ''].filter(Boolean).join(' ');
}

/** Giá trị chữ của ô riêng tư / lương: null thì "Không được xem" khi bị che, "—" khi được xem mà trống. */
export function maskedText(value: string | number | null | undefined, allowed: boolean): string {
  if (value === null || value === undefined || value === '') return allowed ? '—' : HIDDEN_TEXT;
  return String(value);
}

/**
 * "Lập hợp đồng tiếp" (docs/52 mục 6.2): điền sẵn từ hợp đồng cũ — loại, chức danh, đơn vị, nơi làm việc, lương, phụ cấp; hiệu lực từ
 * ngày sau ngày kết thúc của hợp đồng cũ. Số hợp đồng, ngày ký để trống cho người lập ghi. Lương bị che (null) thì để trống.
 */
export function nextContractDraft(old: ContractDetail): ContractDraft {
  const end = old.denNgayThucTe ?? old.hieuLucDen;
  const start = end ? new Date(Date.parse(`${end}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10) : '';
  return {
    so: '',
    loai: old.loai,
    ngayKy: '',
    hieuLucTu: start,
    hieuLucDen: '',
    thuViec: false,
    thuViecTu: '',
    thuViecDen: '',
    chucDanhId: old.hieuLucHomNay?.chucDanhId ?? old.chucDanhId ?? '',
    donViId: old.donViId ?? '',
    noiLamViec: old.hieuLucHomNay?.noiLamViec ?? old.noiLamViec ?? '',
    luong: old.hieuLucHomNay?.luong ?? old.luong ?? '',
    donViLuong: old.hieuLucHomNay?.donViLuong ?? old.donViLuong,
    phuCap: (old.hieuLucHomNay?.phuCap ?? old.phuCap ?? []).map((p) => ({ thanhPhan: p.thanhPhan, soTien: p.soTien ?? '' })),
    luongDongBaoHiem: old.luongDongBaoHiem ?? '',
    ghiChu: '',
  };
}

export interface ContractDraft {
  so: string;
  loai: string;
  ngayKy: string;
  hieuLucTu: string;
  hieuLucDen: string;
  thuViec: boolean;
  thuViecTu: string;
  thuViecDen: string;
  chucDanhId: string;
  donViId: string;
  noiLamViec: string;
  luong: string;
  donViLuong: SalaryUnit;
  phuCap: { thanhPhan: string; soTien: string }[];
  luongDongBaoHiem: string;
  ghiChu: string;
}

export const emptyContractDraft = (): ContractDraft => ({
  so: '', loai: '', ngayKy: '', hieuLucTu: '', hieuLucDen: '', thuViec: false, thuViecTu: '', thuViecDen: '', chucDanhId: '', donViId: '', noiLamViec: '',
  luong: '', donViLuong: 'THANG', phuCap: [], luongDongBaoHiem: '', ghiChu: '',
});

/** Kiểm trước khi gửi; trả danh sách lỗi tiếng Việt (máy chủ vẫn kiểm lại). Tiền là chuỗi số nguyên đồng. */
/** Issue #53: ngày kết thúc thử việc trước ngày bắt đầu (máy chủ cũng chặn với cùng câu báo). null khi hợp lệ hoặc chưa nhập đủ. */
export function probationDateProblem(d: Pick<ContractDraft, 'thuViec' | 'thuViecTu' | 'thuViecDen'>): string | null {
  if (!d.thuViec || !d.thuViecTu || !d.thuViecDen) return null;
  return d.thuViecDen < d.thuViecTu ? 'Ngày kết thúc thử việc phải sau ngày bắt đầu.' : null;
}

export function contractDraftProblems(d: ContractDraft, types: readonly ContractType[]): string[] {
  const out: string[] = [];
  if (!d.so.trim()) out.push('Cần số hợp đồng.');
  if (!d.loai) out.push('Cần chọn loại hợp đồng.');
  if (!d.hieuLucTu) out.push('Cần ngày hiệu lực từ.');
  const type = types.find((t) => t.ma === d.loai);
  if (type?.coThoiHan && !d.hieuLucDen) out.push('Hợp đồng có thời hạn cần ngày hiệu lực đến.');
  if (d.hieuLucDen && d.hieuLucTu && d.hieuLucDen < d.hieuLucTu) out.push('Ngày hiệu lực đến không được trước ngày hiệu lực từ.');
  if (d.thuViec && (!d.thuViecTu || !d.thuViecDen)) out.push('Có thử việc thì cần ngày thử việc từ – đến.');
  // Issue #53: cùng điều kiện với máy chủ (labor-contracts.controller.ts) — báo ngay trên giao diện, không đợi gửi đi mới biết.
  const probation = probationDateProblem(d);
  if (probation) out.push(probation);
  if (!/^\d+$/.test(d.luong)) out.push('Mức lương theo hợp đồng là số nguyên đồng.');
  if (d.luongDongBaoHiem && !/^\d+$/.test(d.luongDongBaoHiem)) out.push('Lương đóng bảo hiểm là số nguyên đồng.');
  d.phuCap.forEach((p, i) => {
    if (!p.thanhPhan.trim() || !/^\d+$/.test(p.soTien)) out.push(`Phụ cấp dòng ${i + 1}: cần tên và số tiền nguyên đồng.`);
  });
  return out;
}

/** Thân yêu cầu gửi máy chủ (POST nhan-vien/:id/hop-dong-lao-dong, PUT hop-dong-lao-dong/:id). */
export function contractBody(d: ContractDraft) {
  const nul = (v: string) => (v.trim() ? v.trim() : null);
  return {
    so: d.so.trim(),
    loai: d.loai,
    ngayKy: nul(d.ngayKy),
    hieuLucTu: d.hieuLucTu,
    hieuLucDen: nul(d.hieuLucDen),
    thuViec: d.thuViec,
    thuViecTu: d.thuViec ? nul(d.thuViecTu) : null,
    thuViecDen: d.thuViec ? nul(d.thuViecDen) : null,
    chucDanhId: nul(d.chucDanhId),
    donViId: nul(d.donViId),
    noiLamViec: nul(d.noiLamViec),
    luong: d.luong,
    donViLuong: d.donViLuong,
    phuCap: d.phuCap.map((p) => ({ thanhPhan: p.thanhPhan.trim(), soTien: p.soTien })),
    luongDongBaoHiem: nul(d.luongDongBaoHiem),
    ghiChu: nul(d.ghiChu),
  };
}
