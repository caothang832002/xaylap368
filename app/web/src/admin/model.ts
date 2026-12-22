// M8-5 (docs/46 mục M8, ghi chú M8-2, M8-4, M8-6): kiểu dữ liệu và hàm thuần của màn hình Quản trị — người dùng, tài khoản ngoài,
// nhật ký truy cập. Giao diện không tự quyết quyền: ai làm được gì do máy chủ kiểm; ở đây chỉ hiển thị và dựng tham số.
import { canDo, type Me } from '../components/common';

// M8-9 (docs/46 mục M8, ghi chú M8-3; PL-17, PL-18): thêm hai thẻ "Dữ liệu cá nhân" và "AI".
// M12-7c (docs/48 mục 6.5): thêm thẻ "Chi phí, lịch" (khoản mục, cấu hình chi phí, lịch làm việc) cho người có CHI_PHI_CAU_HINH.
// GL-2b (docs/59 mục 2–3): thẻ "Ca làm việc" (MAY_CAU_HINH) và "Nguồn vốn chi tiết" (DU_AN_SUA).
// M22-5 (docs/55 mục 6.5): thẻ "Trợ lý AI" cho người có AI_QUAN_TRI.
// M24-8 (docs/57 mục 6.2): thẻ "Camera" cho người có CAMERA_CAU_HINH.
// M23-9 (docs/56 mục 6.3): thẻ "An toàn" cho người có AN_TOAN_CAU_HINH.
// M21-11b (docs/54 mục 6.5): thẻ "Sản lượng" (cấu hình sanLuong, hao hụt cho phép) cho người có SAN_LUONG_CAU_HINH.
export const ADMIN_TABS = ['nguoi-dung', 'tai-khoan-ngoai', 'nhat-ky-truy-cap', 'du-lieu-ca-nhan', 'ai', 'chi-phi', 'ca-lam-viec', 'nguon-von', 'ho-so-mau', 'san-luong', 'tro-ly', 'camera', 'lien-lac', 'an-toan', 'chat-luong', 'kho-ho-so', 'cong-viec-lich', 'danh-gia-thau-phu', 'to-chuc', 'cong-cu', 'bo-cuc-bao-cao', 'cau-hinh-mau', 'ma-cong-trinh', 'ban-giao-do-dang', 'ban-ve', 'bieu-mau-noi-bo', 'luu-tep', 'hai-lop'] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];
export const ADMIN_TAB_LABELS: Record<AdminTab, string> = { 'nguoi-dung': 'Người dùng', 'tai-khoan-ngoai': 'Tài khoản ngoài', 'nhat-ky-truy-cap': 'Nhật ký truy cập', 'du-lieu-ca-nhan': 'Dữ liệu cá nhân', ai: 'AI', 'chi-phi': 'Chi phí, lịch', 'ca-lam-viec': 'Ca làm việc', 'nguon-von': 'Nguồn vốn chi tiết', 'ho-so-mau': 'Hồ sơ mẫu', 'san-luong': 'Sản lượng', 'tro-ly': 'Trợ lý AI', camera: 'Camera', 'lien-lac': 'Liên lạc', 'an-toan': 'An toàn', 'chat-luong': 'Chất lượng', 'kho-ho-so': 'Kho hồ sơ', 'cong-viec-lich': 'Công việc và lịch', 'danh-gia-thau-phu': 'Đánh giá thầu phụ', 'to-chuc': 'Tổ chức', 'cong-cu': 'Công cụ dụng cụ', 'bo-cuc-bao-cao': 'Bố cục báo cáo', 'cau-hinh-mau': 'Cấu hình mẫu', 'ma-cong-trinh': 'Mã công trình', 'ban-giao-do-dang': 'Bàn giao dở dang', 'ban-ve': 'Bản vẽ', 'bieu-mau-noi-bo': 'Biểu mẫu nội bộ', 'luu-tep': 'Lưu tệp', 'hai-lop': 'Xác thực hai lớp' };
/** Quyền cần có (toàn công ty) để mở từng thẻ. */
export const ADMIN_TAB_PERMISSION: Record<AdminTab, string> = {
  'nguoi-dung': 'NGUOI_DUNG_QUAN_LY',
  'tai-khoan-ngoai': 'NGUOI_DUNG_QUAN_LY',
  'nhat-ky-truy-cap': 'NHAT_KY_TRUY_CAP_XEM',
  'du-lieu-ca-nhan': 'DU_LIEU_CA_NHAN_QUAN_LY',
  ai: 'AI_SO_DANG_KY_SUA',
  'chi-phi': 'CHI_PHI_CAU_HINH',
  'ca-lam-viec': 'MAY_CAU_HINH',
  'nguon-von': 'DU_AN_SUA',
  // M27-2 (docs/58 mục F.5, F.6 số 3): sửa cây mẫu hồ sơ dự án — mặc định chỉ quản trị (HO_SO_MAU_SUA).
  'ho-so-mau': 'HO_SO_MAU_SUA',
  'san-luong': 'SAN_LUONG_CAU_HINH',
  // M22-5 (docs/55 mục 5, 6.5): câu hỏi mẫu, thứ tự ưu tiên việc, cấu hình troLyAi, từ điển, vết hỏi đáp — AI_QUAN_TRI (mặc định quản trị).
  'tro-ly': 'AI_QUAN_TRI',
  // M24-8 (docs/57 mục 5, 6.2): máy phân tích, camera, vùng, lịch chụp, ngưỡng, pháp lý dự án, độ chính xác — CAMERA_CAU_HINH (mặc định quản trị).
  camera: 'CAMERA_CAU_HINH',
  // M29-10 (docs/62 mục 6 số 6): cấu hình liên lạc — toàn công ty.
  'lien-lac': 'LIEN_LAC_CAU_HINH',
  // M23-9 (docs/56 mục 5, 6.3): cấu hình an toàn — anToan, thư viện chủ đề, mối nguy, loại việc nguy hiểm, mẫu danh mục, nhóm đối tượng.
  'an-toan': 'AN_TOAN_CAU_HINH',
  // M31-5 (docs/64 mục 5, 6.7): mẫu kế hoạch, loại thí nghiệm, nhóm nguyên nhân, cấu hình chatLuong — CHAT_LUONG_MAU. Máy chủ nhận quyền này
  // ở bất kỳ dự án nào (giám đốc dự án lập mẫu dùng chung), nên thẻ hiện khi có quyền ở ít nhất một dự án (ADMIN_TAB_ANY_PROJECT).
  'chat-luong': 'CHAT_LUONG_MAU',
  // M28-12 (docs/61 mục 5, 6 số 5): cây mẫu, loại hồ sơ, thời hạn lưu, sổ văn thư, độ khẩn, từ điển tìm, trích chữ — KHO_HO_SO_CAU_HINH.
  'kho-ho-so': 'KHO_HO_SO_CAU_HINH',
  // M30-12 (docs/63 mục 6.9): cấu hình lịch, cuộc họp, khối lượng việc; đường dẫn lịch đang hiệu lực — LICH_CAU_HINH (mặc định quản trị).
  'cong-viec-lich': 'LICH_CAU_HINH',
  // M31-9 (docs/64 mục 5, 6.7): điểm đối tác và cấu hình đánh giá thầu phụ. Người xem điểm (THAU_PHU_DANH_GIA_XEM) mở được thẻ; chỉ người có
  // THAU_PHU_DANH_GIA_CAU_HINH mới lập phiên bản cấu hình mới (máy chủ kiểm). Quyền xem gán theo dự án nên thẻ hiện khi có ở ít nhất một dự án.
  'danh-gia-thau-phu': 'THAU_PHU_DANH_GIA_XEM',
  // M32-4 (docs/67 mục 5, 6.5): cây tổ chức, khu vực, đội, gắn dự án — quyền sửa danh mục toàn công ty (máy chủ dùng lại DANH_MUC_SUA).
  'to-chuc': 'DANH_MUC_SUA',
  // M31-12c (docs/64 mục 5, 6 số 7): cấu hình congCu, loại công cụ, nhập đầu kỳ từ Excel — CONG_CU_DANH_MUC. Máy chủ nhận quyền này ở bất kỳ dự án nào
  // cho danh mục và nhập đầu kỳ (phòng thiết bị, phòng vật tư), nên thẻ hiện khi có quyền ở ít nhất một dự án (ADMIN_TAB_ANY_PROJECT).
  'cong-cu': 'CONG_CU_DANH_MUC',
  'bo-cuc-bao-cao': 'BAO_CAO_MAU_SUA', // M32-8b (docs/67 mục 6.10): máy chủ cho thêm người quản lý người dùng
  // M32-6 (docs/67 mục 5, 6.7, 6.8): bộ cấu hình mẫu và quy ước mã công trình — CAU_HINH_MAU_NAP toàn công ty (mặc định quản trị).
  'cau-hinh-mau': 'CAU_HINH_MAU_NAP',
  'ma-cong-trinh': 'CAU_HINH_MAU_NAP',
  // SX-3b (docs/73 mục SX-3): mẫu biên bản bàn giao dở dang (tiêu đề, số ảnh tối thiểu, câu cuối) — ban giám đốc, quản trị.
  'ban-giao-do-dang': 'BAN_GIAO_DO_DANG_CAU_HINH',
  // VC-1b (docs/74): công tắc vòng đời thông tin bản vẽ — máy chủ chỉ cho người quản lý người dùng (quản trị) đổi.
  'ban-ve': 'NGUOI_DUNG_QUAN_LY',
  // SX-7c (docs/73 mục SX-7): thiết kế biểu mẫu, sổ theo dõi nội bộ — ban giám đốc, quản trị.
  'bieu-mau-noi-bo': 'BIEU_MAU_NOI_BO_CAU_HINH',
  // SX-12b (docs/73 mục SX-12): xem kho tệp đang dùng (thư mục hay kho S3 tại máy chủ công ty), thử kết nối — mặc định chỉ quản trị.
  'luu-tep': 'LUU_TEP_CAU_HINH',
  // VC-4b (docs/74): cấu hình bắt buộc hai lớp, danh sách ai đã bật, đặt lại — máy chủ chỉ cho người quản lý người dùng.
  'hai-lop': 'NGUOI_DUNG_QUAN_LY',
};
export const ADMIN_MENU_PERMISSIONS = ['NGUOI_DUNG_QUAN_LY', 'NHAT_KY_TRUY_CAP_XEM', 'DU_LIEU_CA_NHAN_QUAN_LY', 'AI_SO_DANG_KY_SUA', 'CHI_PHI_CAU_HINH', 'HO_SO_MAU_SUA', 'SAN_LUONG_CAU_HINH', 'AI_QUAN_TRI', 'CAMERA_CAU_HINH', 'LIEN_LAC_CAU_HINH', 'AN_TOAN_CAU_HINH', 'CHAT_LUONG_MAU', 'KHO_HO_SO_CAU_HINH', 'LICH_CAU_HINH', 'THAU_PHU_DANH_GIA_XEM', 'THAU_PHU_DANH_GIA_CAU_HINH', 'DANH_MUC_SUA', 'CONG_CU_DANH_MUC', 'BAO_CAO_MAU_SUA', 'CAU_HINH_MAU_NAP', 'BAN_GIAO_DO_DANG_CAU_HINH', 'BIEU_MAU_NOI_BO_CAU_HINH', 'LUU_TEP_CAU_HINH'];
/** Thẻ mở được khi có quyền ở ít nhất một dự án (không bắt buộc quyền toàn công ty). */
export const ADMIN_TAB_ANY_PROJECT: ReadonlySet<AdminTab> = new Set<AdminTab>(['chat-luong', 'danh-gia-thau-phu', 'cong-cu']);

export function isAdminTab(value: string | undefined): value is AdminTab {
  return (ADMIN_TABS as readonly string[]).includes(value ?? '');
}

/** Các thẻ người này mở được. Chưa tải được thông tin người dùng thì hiện đủ; máy chủ sẽ từ chối nếu thiếu quyền. */
export function visibleAdminTabs(me: Me | null): AdminTab[] {
  return ADMIN_TABS.filter((t) => me === null || canDo(me, ADMIN_TAB_PERMISSION[t], ADMIN_TAB_ANY_PROJECT.has(t) ? 'BAT_KY' : null));
}

/** Vai trò ngoài: chỉ gán qua "Mời tài khoản ngoài", không có trong ô chọn vai trò của người trong công ty. */
// M8-11: thêm nhà cung cấp (M8-10) — trước đây vai trò này lọt vào ô chọn vai trò của người trong công ty.
export const EXTERNAL_ROLE_CODES = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU', 'NHA_CUNG_CAP'];

export interface RoleRow {
  id: string;
  role: string;
  projectId: string | null;
  /** M32-3: vai trò gán theo khu vực hoặc đội thi công (không cùng có với projectId). Máy chủ cũ không gửi. */
  orgUnitId?: string | null;
}

export interface UserRow {
  id: string;
  username: string;
  fullName: string;
  active: boolean;
  external: boolean;
  partnerId: string | null;
  expiresAt: string | null;
  /** M8-9 (PL-17): thời điểm đã xử lý yêu cầu xóa dữ liệu cá nhân — tài khoản khóa vĩnh viễn, không mở lại, không gán quyền lại. */
  personalDataErasedAt?: string | null;
  roles: RoleRow[];
  grants: { id: string; projectId: string; permission: string }[];
}

/** M32-15c (docs/67 mục 11 điểm 3): quyền cấp riêng cho một người ở một dự án. */
export const ORDER_GRANT = 'DON_MUA_LAP';
export const GRANT_LABELS: Record<string, string> = {
  DON_MUA_LAP: 'Lập và xem đơn mua',
  KHO_XEM_GIA: 'Xem giá vật tư trong kho',
  XEM_DON_GIA_GIAO_THAU: 'Xem đơn giá giao thầu',
};

/** Quyền đi kèm (xem đơn mua) đã nằm trong nhãn của quyền lập nên không hiện thành dòng riêng. */
export const shownGrants = (user: UserRow) => (user.grants ?? []).filter((g) => g.permission !== 'DON_MUA_XEM');

export const isTeamLead = (user: UserRow) => user.roles.some((r) => r.role === 'DOI_TRUONG' && (r.projectId || r.orgUnitId));

/** Dự án cấp được: nơi người này làm đội trưởng và chưa được cấp. Đội trưởng gán theo khu vực thì liệt kê mọi dự án, máy chủ kiểm lại. */
export function grantableOrderProjects(user: UserRow, projects: readonly ProjectOption[]): ProjectOption[] {
  const lead = user.roles.filter((r) => r.role === 'DOI_TRUONG');
  const had = new Set((user.grants ?? []).filter((g) => g.permission === ORDER_GRANT).map((g) => g.projectId));
  return projects.filter((p) => !had.has(p.id) && lead.some((r) => r.orgUnitId || r.projectId === p.id));
}

export interface ExternalUserRow extends UserRow {
  tenDoiTac: string | null;
  daHetHan: boolean;
}

export interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

export interface ExternalRoleOption {
  ma: string;
  ten: string;
  canDoiTac: boolean;
}

/** GET du-an/:id/tai-khoan-ngoai/pham-vi (M8-6): năm cờ và danh mục để hiển thị. */
export interface ScopeSetting {
  danhMuc: { ma: string; ten: string; vaiTro: string; tenVaiTro: string; dangBat: boolean }[];
  [flag: string]: unknown;
}

export interface AccessLogRow {
  id: string;
  luc: string;
  loai: string;
  tenLoai: string;
  nguoiDungId: string | null;
  tenDangNhap: string;
  hoTen: string | null;
  taiKhoanNgoai: boolean;
  nhom: string | null;
  tenNhom: string | null;
  duAnId: string | null;
  phuongThuc: string | null;
  duongDan: string | null;
  chiTiet: Record<string, unknown> | null;
}

export interface AccessLogPage {
  tong: number;
  trang: number;
  soDong: number;
  loai: Record<string, string>;
  nhom: Record<string, string>;
  dong: AccessLogRow[];
}

export interface AccessLogFilters {
  tenDangNhap: string;
  loai: string;
  nhom: string;
  duAnId: string;
  tuNgay: string;
  denNgay: string;
}

export const EMPTY_LOG_FILTERS: AccessLogFilters = { tenDangNhap: '', loai: '', nhom: '', duAnId: '', tuNgay: '', denNgay: '' };

/** Tham số tra nhật ký truy cập: bỏ ô trống, máy chủ lọc và phân trang. */
export function accessLogQuery(filters: AccessLogFilters, page: number): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value.trim()) params.set(key, value.trim());
  if (page > 1) params.set('trang', String(page));
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** Phạm vi của một vai trò: mã dự án, hoặc "Toàn công ty". */
export function scopeText(projectId: string | null, projects: readonly ProjectOption[], unitName?: string | null): string {
  // M32-4: vai trò gán theo khu vực/đội hiện tên đơn vị.
  if (unitName) return `Theo ${unitName}`;
  if (projectId === null) return 'Toàn công ty';
  return projects.find((p) => p.id === projectId)?.code ?? 'Dự án khác';
}

/** Thời điểm ISO → "dd/mm/yyyy hh:mm" theo giờ Việt Nam. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  const vn = new Date(at.getTime() + 7 * 60 * 60 * 1000).toISOString();
  return `${vn.slice(8, 10)}/${vn.slice(5, 7)}/${vn.slice(0, 4)} ${vn.slice(11, 16)}`;
}

const DETAIL_LABELS: Record<string, string> = {
  thaoTac: 'Thao tác',
  lyDo: 'Lý do',
  vaiTro: 'Vai trò',
  quyen: 'Quyền',
  duongDan: 'Đường dẫn',
  duocXemDonGiaGiaoThau: 'Được xem đơn giá giao thầu',
  thauPhuXemDonGiaHopDongMinh: 'Thầu phụ xem đơn giá hợp đồng mình',
  taiKhoanNgoai: 'Tài khoản ngoài',
  hetHan: 'Hạn mời',
};

/** Tóm tắt phần chi tiết của một dòng nhật ký thành một câu ngắn (chỉ các trường đơn; đối tượng lồng ghi tên đăng nhập nếu có). */
export function detailText(detail: Record<string, unknown> | null): string {
  if (!detail) return '';
  const parts: string[] = [];
  for (const [key, value] of Object.entries(detail)) {
    if (value === null || value === undefined || key === 'thamSo') continue;
    if (key === 'doiTuong' && typeof value === 'object') {
      const name = (value as { tenDangNhap?: unknown }).tenDangNhap;
      if (typeof name === 'string') parts.push(`Tài khoản: ${name}`);
      continue;
    }
    if (typeof value === 'object') continue;
    const text = typeof value === 'boolean' ? (value ? 'có' : 'không') : String(value);
    parts.push(`${DETAIL_LABELS[key] ?? key}: ${text}`);
  }
  return parts.join(' · ');
}

/**
 * GD-25b (góp ý GY-0004): người mở thẳng một thẻ Quản trị mình không có quyền (ví dụ bước "Gán người theo vai trò dự án" ở khối Khởi tạo
 * dự án mở #/quan-tri/nguoi-dung) trước đây bị chuyển lặng lẽ sang thẻ đầu tiên mình có (thường là Nhật ký truy cập), dễ hiểu nhầm.
 * Trả về lời báo khi địa chỉ ghi rõ thẻ đó; mở mục Quản trị không ghi thẻ thì không báo. Chỉ để hiển thị; máy chủ vẫn quyết quyền.
 */
export function deniedAdminTabText(requested: AdminTab, tabs: readonly AdminTab[], hash: string): string | null {
  if (tabs.includes(requested) || tabs.length === 0) return null;
  const parts = hash.replace(/^#?\/?/, '').split(/[/?]/);
  if (parts[0] !== 'quan-tri' || parts[1] !== requested) return null;
  return `Bạn không có quyền dùng phần "${ADMIN_TAB_LABELS[requested]}" của Quản trị; phần này do người có quyền quản trị làm. Đang mở phần "${ADMIN_TAB_LABELS[tabs[0]!]}" mà bạn được xem.`;
}
