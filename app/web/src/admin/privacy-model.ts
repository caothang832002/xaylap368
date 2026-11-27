// M8-9 (docs/46 mục M8, ghi chú M8-3; PL-17, PL-18 — CHUA-DOI-CHIEU): kiểu dữ liệu và hàm thuần của hai thẻ "Dữ liệu cá nhân" và
// "AI" trong màn hình Quản trị. Giao diện không tự quyết quyền, không tự đặt thời hạn lưu hay mức rủi ro: chỉ hiện điều máy chủ
// trả và gửi điều người dùng nhập.
import { label } from '../format';
import { formatDateTime } from './model';

// ------------------------------------------------------------ Dữ liệu cá nhân (PL-17)

export type SubjectKind = 'NGUOI_DUNG' | 'NHAN_SU_CHU_CHOT';
export const SUBJECT_KIND_OPTIONS: { ma: SubjectKind; ten: string }[] = [
  { ma: 'NGUOI_DUNG', ten: 'Người dùng phần mềm (kể cả tài khoản ngoài)' },
  { ma: 'NHAN_SU_CHU_CHOT', ten: 'Nhân sự chủ chốt của dự án' },
];

/** GET du-lieu-ca-nhan/bang-ke */
export interface Inventory {
  trangThaiDoiChieu: string;
  ghiChu: string;
  nhom: { ma: string; ten: string; tenChuThe: string; truong: string[]; mucDich: string; thoiHanLuu: string; tenKhiXoa: string; ghiChu: string }[];
}

/** GET du-lieu-ca-nhan/chu-the */
export interface SubjectList {
  nguoiDung: { id: string; tenDangNhap: string; hoTen: string; dangHoatDong: boolean; taiKhoanNgoai: boolean; daXuLyXoaLuc: string | null }[];
  nhanSuChuChot: { id: string; hoTen: string; viTri: string; duAnId: string; maDuAn: string | null; daXuLyXoaLuc: string | null }[];
}

export interface SubjectOption {
  id: string;
  nhan: string;
  daXuLyXoa: boolean;
}

/** Các chủ thể chọn được của một loại, kèm nhãn đủ để nhận ra đúng người (hai người trùng tên vẫn phân biệt được). */
export function subjectOptions(list: SubjectList | null, kind: SubjectKind): SubjectOption[] {
  if (!list) return [];
  const erased = (at: string | null) => (at ? ' — đã xử lý xóa' : '');
  if (kind === 'NGUOI_DUNG') {
    return list.nguoiDung.map((u) => ({ id: u.id, nhan: `${u.hoTen} (${u.tenDangNhap})${u.taiKhoanNgoai ? ' — tài khoản ngoài' : ''}${erased(u.daXuLyXoaLuc)}`, daXuLyXoa: u.daXuLyXoaLuc !== null }));
  }
  return list.nhanSuChuChot.map((p) => ({ id: p.id, nhan: `${p.hoTen} — ${label(p.viTri)}, ${p.maDuAn ?? 'dự án khác'}${erased(p.daXuLyXoaLuc)}`, daXuLyXoa: p.daXuLyXoaLuc !== null }));
}

/** Căn cứ xử lý: máy chủ đòi tối thiểu 5 ký tự; kiểm tại chỗ để báo ngay ở ô nhập. */
export function requestError(subjectId: string, basis: string): { chuThe: string | null; canCu: string | null } {
  return {
    chuThe: subjectId ? null : 'Cần chọn chủ thể dữ liệu.',
    canCu: basis.trim().length >= 5 ? null : 'Cần ghi căn cứ: văn bản hoặc thư yêu cầu của chủ thể dữ liệu (số, ngày).',
  };
}

/** POST du-lieu-ca-nhan/xuat */
export interface ExportResult {
  yeuCauId: string;
  loaiChuThe: SubjectKind;
  chuTheId: string;
  xuatLuc: string;
  duLieu: { nhom: string; noiDung: Record<string, unknown> }[];
}

export interface RetainedRow {
  bang: string;
  truong: string;
  soDong: number;
  lyDo: string;
}

/** POST du-lieu-ca-nhan/xoa */
export interface EraseResult {
  yeuCauId: string;
  chuThe: string;
  xuLyLuc: string;
  daXoa: { nhom: string; noiDung: string }[];
  daAnDanhHoTen: boolean;
  giuLai: RetainedRow[];
}

/** GET du-lieu-ca-nhan/yeu-cau */
export interface RequestRow {
  id: string;
  loai: 'XUAT' | 'XOA';
  loaiChuThe: SubjectKind;
  chuTheId: string;
  chuThe: string;
  canCu: string;
  ketQua: { soNhom?: number; daXoa?: unknown[]; giuLai?: unknown[]; daAnDanhHoTen?: boolean } | null;
  nguoiXuLy: string | null;
  luc: string;
}

export const REQUEST_KIND_LABELS: Record<string, string> = { XUAT: 'Xuất dữ liệu', XOA: 'Xóa dữ liệu' };

/** Một câu tóm tắt kết quả của một dòng trong sổ yêu cầu. */
export function requestSummary(row: RequestRow): string {
  const r = row.ketQua ?? {};
  if (row.loai === 'XUAT') return `Đã xuất ${r.soNhom ?? 0} nhóm dữ liệu`;
  const parts = [`Đã xóa ${r.daXoa?.length ?? 0} nhóm`, `giữ lại ${r.giuLai?.length ?? 0} mục (có lý do)`];
  if (r.daAnDanhHoTen) parts.push('đã ẩn danh họ tên');
  return parts.join(' · ');
}

const DATA_LABELS: Record<string, string> = {
  tenDangNhap: 'Tên đăng nhập',
  hoTen: 'Họ tên',
  dangHoatDong: 'Tài khoản đang dùng',
  taiKhoanNgoai: 'Tài khoản ngoài',
  doiTac: 'Đối tác',
  taoLuc: 'Tạo lúc',
  hetHanMoi: 'Hạn mời',
  daXuLyXoaLuc: 'Đã xử lý xóa lúc',
  vaiTro: 'Vai trò',
  quyenCapRieng: 'Quyền cấp riêng',
  soDong: 'Số dòng',
  gan200DongMoiNhat: 'Các dòng mới nhất',
  thamChieu: 'Số chứng từ, vết theo bảng',
  duAnId: 'Mã dự án',
  hoTenTrongHoSoDuThau: 'Họ tên trong hồ sơ dự thầu',
  viTri: 'Vị trí',
  quyetDinhGiao: 'Quyết định giao',
  linhVucChungChi: 'Lĩnh vực chứng chỉ',
  hangChungChi: 'Hạng chứng chỉ',
  soChungChi: 'Số chứng chỉ',
  hanChungChi: 'Hạn chứng chỉ',
  ketLuanDanhGia: 'Kết luận đánh giá',
  canCuDanhGia: 'Căn cứ đánh giá',
  trinhDo: 'Trình độ',
  chuyenNganh: 'Chuyên ngành',
  soThangKinhNghiem: 'Số tháng kinh nghiệm',
  congTrinhDaLam: 'Công trình đã làm',
  tep: 'Tệp đính kèm',
  quyen: 'Quyền',
  bang: 'Bảng',
  truong: 'Cột',
  ten: 'Tên',
  loai: 'Loại',
  nhom: 'Nhóm',
  luc: 'Lúc',
  duongDan: 'Đường dẫn',
  taiLenLuc: 'Tải lên lúc',
  cap: 'Cấp',
};

export const dataLabel = (key: string) => DATA_LABELS[key] ?? key;

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
/** Danh sách dài hơn mức này chỉ ghi số dòng trên màn hình; đủ nội dung nằm trong tệp tải về. */
export const LONG_LIST = 10;

/** Một giá trị trong dữ liệu xuất → chữ đọc được (có/không, giờ Việt Nam, danh sách ngắn); không để lộ dạng JSON thô. */
export function valueText(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'có' : 'không';
  if (typeof value === 'string') return ISO_TIME.test(value) ? formatDateTime(value) : value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return 'không có';
    if (value.length > LONG_LIST) return `${value.length} dòng (xem đủ trong tệp tải về)`;
    return value.map((v) => valueText(v)).join('; ');
  }
  return Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${dataLabel(k)}: ${valueText(v)}`)
    .join(', ');
}

/** Tên tệp tải về của một lượt xuất: không chứa họ tên chủ thể. */
export function exportFileName(result: Pick<ExportResult, 'loaiChuThe' | 'chuTheId' | 'xuatLuc'>): string {
  return `du-lieu-ca-nhan-${result.loaiChuThe === 'NGUOI_DUNG' ? 'nguoi-dung' : 'nhan-su'}-${result.chuTheId.slice(0, 8)}-${result.xuatLuc.slice(0, 10)}.json`;
}

// ------------------------------------------------------------ AI (PL-18, PL-17)

export interface AiFunctionRow {
  ma: string;
  ten: string;
  phanHe: string;
  mucDich: string;
  duLieuDauVao: string;
  nguoiQuyetDinh: string;
  luuVet: string;
  mucRuiRo: string;
  tenMucRuiRo: string;
  ghiChuRuiRo: string | null;
  nguoiGiamSat: { id: string; hoTen: string; dangHoatDong: boolean } | null;
  capNhatLuc: string | null;
  canhBao: string[];
}

/** GET ai/so-dang-ky */
export interface AiRegistry {
  trangThaiDoiChieu: string;
  ghiChu: string;
  mucRuiRo: { ma: string; ten: string }[];
  duocSua: boolean;
  ungVienGiamSat?: { id: string; hoTen: string }[];
  nhaCungCapNgoaiDaDangKy: { ma: string; ten: string }[];
  chucNang: AiFunctionRow[];
}

/** Màu nhãn mức rủi ro TỰ ĐÁNH GIÁ (thang nội bộ của 368, không phải phân loại theo luật). */
export function riskTone(level: string): 'nhap' | 'dat' | 'cho' | 'loi' {
  if (level === 'THAP') return 'dat';
  if (level === 'TRUNG_BINH') return 'cho';
  if (level === 'CAO') return 'loi';
  return 'nhap';
}

/** GET du-an/:projectId/ai/cau-hinh */
export interface AiSetting {
  choPhepGuiRaNgoai: boolean;
  nhaCungCapDangDung: { ma: string; ten: string; goiRaNgoai: boolean };
  nhaCungCapNgoaiDaDangKy: { ma: string; ten: string }[];
}

export interface AiLogRow {
  deXuatId: string;
  chucNang: string;
  tenChucNang: string;
  nhaCungCap: string;
  goiRaNgoai: boolean;
  luc: string;
  nguoiYeuCau: string | null;
  vanBanDauVao: string;
  daDuyet: boolean;
  nguoiDuyet: string | null;
  duyetLuc: string | null;
}

/** GET du-an/:projectId/ai/nhat-ky */
export interface AiLogPage {
  tong: number;
  trang: number;
  soDongMoiTrang: number;
  dong: AiLogRow[];
}

/** Rút gọn văn bản đầu vào để bảng không quá dài; đủ nội dung xem ở vết AI của nhật ký. */
export function shorten(text: string, max = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean;
}
