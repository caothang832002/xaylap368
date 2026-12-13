// M26-2 (docs/58 mục C.1, C.5 số 1): kiểu dữ liệu trang Hôm nay và quyết định trang đầu sau đăng nhập.
// Máy chủ đã lọc quyền, sắp việc và nút làm nhanh. Giao diện chỉ hiển thị.

export interface TodayTask {
  maNguon: string;
  tenNguon: string;
  loai: string;
  tieuDe: string;
  duAnId: string | null;
  tenDuAn: string | null;
  han: string | null;
  mucGap: string;
  duongDan: string;
  nhom: string;
  doiTuongId: string;
}

export interface TodayView {
  kpi: { quaHan: number; denHanHomNay: number; choToiXuLy: number; nhacHanChuaDoc: number };
  muc: TodayTask[];
  nhom: { TOI_LAM: TodayTask[]; TOI_DUYET: TodayTask[]; TOI_GIAO: TodayTask[]; TOI_THEO_DOI: TodayTask[] };
  loiNguon: { ma: string; ten: string; ghiChu: string }[];
  keHoachTuan: { coPhanHe: boolean; ghiChu: string | null; tu: string; den: string; keHoach: { duAnId: string; hopDongId: string; tieuDe: string }[] };
  banTinSang: { coPhanHe: boolean; ghiChu: string | null };
  duAnGanDay: { id: string; ma: string; ten: string }[];
  lamNhanh: { ma: string; ten: string; duongDan: string }[];
  duAnDangChon: string | null;
  ghiChuLamNhanh: string | null;
  nhacHan: { chuaDoc: number; muc: { id: string; loai: string; noiDung: string; duAnId: string | null; tenDuAn: string | null; hetHan: string | null; mucNhac: string }[] };
}

export interface HomePageView {
  trang: string;
  macDinh: boolean;
  doiDuoc: boolean;
  luaChon: string[];
}

export const HOME_PAGE_LABELS: Record<string, string> = {
  HOM_NAY: 'Hôm nay',
  TONG_QUAN: 'Tổng quan',
  DU_AN: 'Dự án',
};

export const GROUP_LABELS: Record<string, string> = {
  TOI_LAM: 'Tôi làm',
  TOI_DUYET: 'Tôi duyệt',
  TOI_GIAO: 'Tôi giao',
  TOI_THEO_DOI: 'Tôi theo dõi',
};

export const URGENCY_LABELS: Record<string, string> = {
  QUA_HAN: 'Quá hạn',
  DEN_HAN: 'Đến hạn hôm nay',
  KHAN: 'Khẩn',
  BINH_THUONG: 'Trong hạn',
};

export type TaskGroupFilter = 'TAT_CA' | 'TOI_LAM' | 'TOI_DUYET' | 'TOI_GIAO' | 'TOI_THEO_DOI';
/** KT-VT-3: lọc theo mức gấp khi bấm ô chỉ số Quá hạn / Đến hạn hôm nay. */
export type UrgencyFilter = 'QUA_HAN' | 'DEN_HAN';

export function urgencyTone(code: string): 'loi' | 'cho' | 'nhap' {
  if (code === 'QUA_HAN') return 'loi';
  if (code === 'DEN_HAN' || code === 'KHAN') return 'cho';
  return 'nhap';
}

/** Địa chỉ trống (vào ứng dụng, chưa chọn trang). `#/du-an` là trang Dự án, không tính là trống. */
export function isBareLanding(hash: string): boolean {
  return hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean).length === 0;
}

/**
 * Trang mở sau đăng nhập khi địa chỉ đang trống.
 * Người nội bộ: Hôm nay (mặc định), Tổng quan, hoặc ở lại Dự án nếu đã chọn.
 * Tài khoản ngoài: không đổi (trang dự án rút gọn). Địa chỉ đã có thì giữ nguyên.
 * Trả null khi không điều hướng.
 */
export function landingPath(external: boolean, hash: string, homePage: string | null): string | null {
  if (external || !isBareLanding(hash)) return null;
  if (homePage === 'TONG_QUAN') return 'tong-quan';
  if (homePage === 'DU_AN' || homePage === 'DU_AN_RUT_GON') return null;
  return 'hom-nay';
}
