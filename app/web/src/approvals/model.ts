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
  /** M32-2 (docs/67 mục 6.4): cấp song song — nhánh đang chờ tôi, còn x/y nhánh, câu mô tả cấp do máy chủ ghép. Máy chủ cũ không gửi. */
  songSong?: boolean;
  nhanh?: { ma: string; ten: string; cuaToi: boolean; viecKiem: ChecklistItem[] }[];
  conNhanh?: number | null;
  tongNhanh?: number | null;
  moTaCap?: string;
}

export interface Inbox {
  tong: number;
  cacLoai: { loai: string; ten: string }[];
  muc: InboxItem[];
}

/** M32-1/M32-2 (docs/67 mục 3.1): một mục việc kiểm của nhánh song song. `lienKet` là mã số liệu đọc sẵn (khối số liệu làm ở M32-2b). */
export interface ChecklistItem {
  ma: string;
  noiDung: string;
  batBuoc: boolean;
  lienKet?: string;
}

export type CheckResult = 'DAT' | 'KHONG_DAT' | 'KHONG_AP_DUNG';

export interface ChecklistResult {
  ma: string;
  ketQua: CheckResult;
  ghiChu?: string | null;
}

export const CHECK_RESULT_TEXT: Record<CheckResult, string> = { DAT: 'Đạt', KHONG_DAT: 'Không đạt', KHONG_AP_DUNG: 'Không áp dụng' };

/** Một bước đã ghi trong khung Luồng duyệt. */
export interface FlowStep {
  quyetDinh: 'DUYET' | 'TRA_LAI';
  nguoi: PersonRef | null;
  thayCho: PersonRef | null;
  yKien: string | null;
  luc: string;
  /** M32-1: mã nhánh (bước của cấp song song) và kết quả việc kiểm. */
  nhanh?: string | null;
  ketQuaKiem?: ChecklistResult[] | null;
}

type Waiting = { nguoiDuyet: (PersonRef | null)[]; nguoiDuocUyQuyen: (PersonRef & { thayCho: PersonRef | null })[] };

/** M32-1 (docs/67 mục 4.1 điểm 9): một nhánh của cấp song song trong truy vết. */
export interface FlowBranch {
  ma: string;
  ten: string;
  vaiTro: string[];
  phamVi: 'THEO_DU_AN' | 'TOAN_CONG_TY';
  cach: 'MOT_NGUOI' | 'TAT_CA';
  soGioNhac: number;
  viecKiem: ChecklistItem[];
  trangThai: 'CHO' | 'DA_DUYET' | 'TRA_LAI' | 'CHUA_DEN';
  buoc: FlowStep[];
  dangCho: Waiting | null;
}

export const BRANCH_STATUS: Record<FlowBranch['trangThai'], { text: string; tone: 'cho' | 'dat' | 'loi' | 'nhap' }> = {
  CHO: { text: 'Đang chờ', tone: 'cho' },
  DA_DUYET: { text: 'Đã duyệt', tone: 'dat' },
  TRA_LAI: { text: 'Trả lại', tone: 'loi' },
  CHUA_DEN: { text: 'Chưa tới', tone: 'nhap' },
};

export interface FlowLevel {
  cap: number;
  vaiTro: string[];
  phamVi: 'THEO_DU_AN' | 'TOAN_CONG_TY';
  cach: 'MOT_NGUOI' | 'TAT_CA';
  soGioNhac: number;
  buoc: FlowStep[];
  dangCho: Waiting | null;
  /** M32-1: cấp song song thì `vaiTro` rỗng, các nhánh ở `nhanh`. Máy chủ cũ không gửi. */
  songSong?: boolean;
  nhanh?: FlowBranch[] | null;
}

/** Một lần trình (GET /luong-duyet?loai=&chungTuId=). */
export interface FlowRound {
  /** M32-15: phiên ghi nhận ngay theo bậc "đội tự quyết". */
  tuQuyet?: { nguoiLap: { id: string; hoTen: string | null } | null; luc: string; ghiChu: string | null } | null;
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
  // M32-3 (docs/67 mục 3.2): bốn vai trò mới.
  PHO_GIAM_DOC_KHU_VUC: 'Phó giám đốc khu vực',
  PHO_GIAM_DOC_THUONG_TRUC: 'Phó giám đốc thường trực',
  BAN_DIEU_HANH_KV: 'Ban điều hành khu vực',
  PHONG_TONG_HOP: 'Phòng tổng hợp',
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
    case 'DE_NGHI_HOAN_UNG': // M32-15b (docs/67 mục 11 điểm 3)
      return duAnId ? `du-an/${duAnId}/kho/hoan-ung/${chungTuId}` : null;
    case 'BIEU_MAU_NOI_BO': // SX-7d (docs/73 mục SX-7)
      return duAnId ? `du-an/${duAnId}/so-noi-bo/ban-ghi/${chungTuId}` : null;
    default:
      return null;
  }
}

/** Câu tóm tắt "đang chờ ai" của một cấp hoặc một nhánh (gồm người được ủy quyền). */
export function waitingText(level: Pick<FlowLevel, 'dangCho'>): string {
  if (!level.dangCho) return '';
  const direct = level.dangCho.nguoiDuyet.filter((p): p is PersonRef => p !== null).map((p) => p.hoTen ?? 'người dùng');
  const delegates = level.dangCho.nguoiDuocUyQuyen.map((d) => `${d.hoTen ?? 'người dùng'} (thay ${d.thayCho?.hoTen ?? 'người ủy quyền'})`);
  const all = [...direct, ...delegates];
  return all.length ? `Đang chờ: ${all.join(', ')}` : 'Chưa có ai duyệt được cấp này — cần gán vai trò hoặc ủy quyền.';
}

/** M32-2 (docs/67 mục 6.4): cột Cấp ở Chờ tôi duyệt — cấp song song ghi nhánh và "còn x/y nhánh". */
export function inboxLevelText(m: InboxItem): string {
  if (!m.songSong) return `${m.cap}/${m.tongCap}`;
  const mine = (m.nhanh ?? []).map((b) => b.ten).join(', ');
  return `${m.cap}/${m.tongCap} — nhánh ${mine} (song song, còn ${m.conNhanh ?? '?'}/${m.tongNhanh ?? '?'} nhánh)`;
}

/**
 * M32-2 (docs/67 mục 4.1 điểm 3, mục 6.2): kiểm việc kiểm ngay trên màn hình, cùng quy tắc với máy chủ (`checklistProblem`; máy chủ vẫn kiểm lại).
 * Trả câu lỗi, hoặc null khi gửi được. Mục bỏ trống không gửi lên.
 * - Duyệt: mọi mục bắt buộc phải có kết quả; có mục "Không đạt" thì chỉ trả lại được.
 * - "Không áp dụng" phải kèm ghi chú (cả khi trả lại).
 * - Trả lại: bắt buộc ý kiến; không bắt buộc ghi đủ việc kiểm.
 */
export function branchDecisionProblem(items: readonly ChecklistItem[], results: readonly ChecklistResult[], decision: 'DUYET' | 'TRA_LAI', comment: string): string | null {
  for (const r of results) {
    if (r.ketQua === 'KHONG_AP_DUNG' && !r.ghiChu?.trim()) return `Mục "${items.find((i) => i.ma === r.ma)?.noiDung ?? r.ma}" ghi "Không áp dụng" phải kèm ghi chú.`;
  }
  if (decision === 'TRA_LAI') return comment.trim() ? null : 'Trả lại phải ghi ý kiến.';
  if (results.some((r) => r.ketQua === 'KHONG_DAT')) return 'Có mục "Không đạt" nên chỉ trả lại được, không duyệt được.';
  const missing = items.filter((i) => i.batBuoc && !results.some((r) => r.ma === i.ma));
  return missing.length ? `Chưa ghi kết quả mục bắt buộc: ${missing.map((i) => i.noiDung).join('; ')}.` : null;
}
