// M14-3 (docs/51 mục M14.6): kiểu dữ liệu và hàm thuần của màn hình "Chờ tôi duyệt" và khung "Luồng duyệt" dùng chung.
// - Máy chủ quyết định ai đang được chờ, cấp mấy, có duyệt thay được không, số tiền có được xem không (che như phân hệ gốc).
// - Giao diện chỉ hiện và dẫn sang trang chứng từ gốc — nút duyệt vẫn ở trang gốc (bộ chung không duyệt thay phân hệ).

export interface PersonRef {
  id: string;
  hoTen: string | null;
}

/** Một dòng của hộp "Chờ tôi duyệt" (GET /cho-toi-duyet). */
export interface InboxItem {
  id: string;
  loai: string;
  tenLoai: string;
  chungTuId: string;
  tieuDe: string | null;
  duAnId: string | null;
  maDuAn?: string | null;
  tenDuAn?: string | null;
  soTien: string | null;
  nguoiTrinh: PersonRef;
  trinhLuc: string;
  choTu: string;
  soGioCho: number;
  cap: number;
  tongCap: number;
  cuaToi: boolean;
  thayCho: PersonRef[];
}

export interface Inbox {
  tong: number;
  cacLoai: { loai: string; ten: string }[];
  muc: InboxItem[];
}

/** Một bước đã ghi trong khung Luồng duyệt. */
export interface FlowStep {
  quyetDinh: 'DUYET' | 'TRA_LAI';
  nguoi: PersonRef | null;
  thayCho: PersonRef | null;
  yKien: string | null;
  luc: string;
}

export interface FlowLevel {
  cap: number;
  vaiTro: string[];
  phamVi: 'THEO_DU_AN' | 'TOAN_CONG_TY';
  cach: 'MOT_NGUOI' | 'TAT_CA';
  soGioNhac: number;
  buoc: FlowStep[];
  dangCho: { nguoiDuyet: (PersonRef | null)[]; nguoiDuocUyQuyen: (PersonRef & { thayCho: PersonRef | null })[] } | null;
}

/** Một lần trình (GET /luong-duyet?loai=&chungTuId=). */
export interface FlowRound {
  id: string;
  loai: string;
  tenLoai: string;
  lan: number;
  trangThai: 'DANG_DUYET' | 'DA_DUYET' | 'TRA_LAI' | 'HUY';
  capDangCho: number | null;
  bangHanMuc: { id: string | null; phienBan: number; macDinh: boolean; bac: number };
  nguoiTrinh: PersonRef | null;
  trinhLuc: string;
  ketThucLuc: string | null;
  lyDoHuy: string | null;
  cap: FlowLevel[];
}

export const ROUND_STATUS: Record<FlowRound['trangThai'], { text: string; tone: 'cho' | 'dat' | 'loi' | 'nhap' }> = {
  DANG_DUYET: { text: 'Đang duyệt', tone: 'cho' },
  DA_DUYET: { text: 'Đã duyệt', tone: 'dat' },
  TRA_LAI: { text: 'Trả lại', tone: 'loi' },
  HUY: { text: 'Đã hủy', tone: 'nhap' },
};

/** Tên vai trò hiển thị trong khung Luồng duyệt (không có thì hiện mã). */
const ROLE_NAMES: Record<string, string> = {
  QUAN_TRI: 'Quản trị',
  BAN_GIAM_DOC: 'Ban giám đốc',
  GIAM_DOC_DU_AN: 'Giám đốc dự án',
  CHI_HUY_TRUONG: 'Chỉ huy trưởng',
  KE_TOAN_TRUONG: 'Kế toán trưởng',
  KE_TOAN: 'Kế toán',
  PHONG_HOP_DONG: 'Phòng hợp đồng',
  PHONG_VAT_TU: 'Phòng vật tư',
  PHONG_THIET_BI: 'Phòng thiết bị',
  TRAM_TRUONG: 'Trưởng trạm trộn',
  PHONG_KE_HOACH: 'Phòng kế hoạch – đấu thầu',
  PHONG_NHAN_SU: 'Phòng nhân sự', // M19-1 (docs/52 mục 5)
  CAN_BO_AN_TOAN: 'Cán bộ an toàn', // M23-1 (docs/56 mục 5)
  VAN_THU: 'Văn thư', // M28-1 (docs/61 mục 5)
  CAN_BO_CHAT_LUONG: 'Cán bộ chất lượng', // M31-1 (docs/64 mục 5)
};

export function roleNames(roles: readonly string[]): string {
  return roles.map((r) => ROLE_NAMES[r] ?? r).join(', ');
}

/** "chờ 5 giờ", "chờ 2 ngày 3 giờ" — số giờ do máy chủ tính. */
export function waitText(hours: number): string {
  if (hours < 1) return 'chưa đến 1 giờ';
  if (hours < 24) return `${hours} giờ`;
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? `${days} ngày ${rest} giờ` : `${days} ngày`;
}

/**
 * Đường dẫn trang chứng từ gốc (không gồm dấu #) để bấm sang duyệt. Loại chưa có trang riêng (tờ trình khác, loại dành sẵn) trả null.
 * Thẻ kho mở đúng mục bằng mã chứng từ; baseline mở trang tiến độ của dự án (trang tự hiện baseline).
 */
export function documentPath(loai: string, chungTuId: string, duAnId: string | null): string | null {
  switch (loai) {
    case 'THAY_DOI_HOP_DONG':
      return `thay-doi/${chungTuId}`;
    case 'KY_THANH_TOAN':
      return `thanh-toan/${chungTuId}`;
    case 'DON_MUA':
      return duAnId ? `du-an/${duAnId}/kho/don-mua/${chungTuId}` : null;
    case 'DE_XUAT_VAT_TU':
      return duAnId ? `du-an/${duAnId}/kho/de-xuat/${chungTuId}` : null;
    case 'HOA_DON_NCC_TRA':
      return duAnId ? `du-an/${duAnId}/kho/hoa-don/${chungTuId}` : null;
    case 'DU_TOAN_NOI_BO':
      return duAnId ? `du-an/${duAnId}/chi-phi/du-toan` : null;
    case 'BASELINE_TIEN_DO':
      return duAnId ? `du-an/${duAnId}/tien-do` : null;
    default:
      return null;
  }
}

/** Câu tóm tắt "đang chờ ai" của một cấp (gồm người được ủy quyền). */
export function waitingText(level: FlowLevel): string {
  if (!level.dangCho) return '';
  const direct = level.dangCho.nguoiDuyet.filter((p): p is PersonRef => p !== null).map((p) => p.hoTen ?? 'người dùng');
  const delegates = level.dangCho.nguoiDuocUyQuyen.map((d) => `${d.hoTen ?? 'người dùng'} (thay ${d.thayCho?.hoTen ?? 'người ủy quyền'})`);
  const all = [...direct, ...delegates];
  return all.length ? `Đang chờ: ${all.join(', ')}` : 'Chưa có ai duyệt được cấp này — cần gán vai trò hoặc ủy quyền.';
}
