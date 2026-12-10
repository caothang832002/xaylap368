// M8-7 (docs/46 mục M8, ghi chú M8-2, M8-4, M8-6): kiểu dữ liệu và hàm thuần của các trang rút gọn cho TÀI KHOẢN NGOÀI.
// Các trang này chỉ gọi đúng những đường dẫn máy chủ đã mở cho tài khoản ngoài; phần nào dự án chưa mở (máy chủ trả 403) thì
// hiện lời báo, không coi là lỗi. Giao diện không tự tính tiền, không tự quyết quyền.
import { api, ApiError } from '../api';
import type { Me } from '../components/common';

export const EXTERNAL_CONTRACT_TABS = ['thong-tin', 'thanh-toan', 'cap-ho'] as const;
export type ExternalContractTab = (typeof EXTERNAL_CONTRACT_TABS)[number];
export const EXTERNAL_CONTRACT_TAB_LABELS: Record<ExternalContractTab, string> = { 'thong-tin': 'Hợp đồng và BOQ', 'thanh-toan': 'Kỳ thanh toán', 'cap-ho': 'Vật tư cấp hộ' };

/** Vai trò ngoài của người này ở một dự án (hoặc ở bất kỳ dự án nào khi không nêu dự án). */
export function externalRolesOf(me: Me | null, projectId?: string | null): string[] {
  return [...new Set((me?.vaiTro ?? []).filter((r) => !projectId || r.duAnId === projectId).map((r) => r.vaiTro))];
}

/** Thẻ của trang hợp đồng theo vai trò: kỳ thanh toán và vật tư cấp hộ chỉ có với thầu phụ. */
export function contractTabsFor(roles: readonly string[]): ExternalContractTab[] {
  return roles.includes('THAU_PHU') ? [...EXTERNAL_CONTRACT_TABS] : ['thong-tin'];
}

/** Kết quả tải một phần: có dữ liệu, hoặc phần đó dự án chưa mở cho tài khoản này (máy chủ trả 403 kèm lời giải thích). */
export type Gated<T> = { data: T; closed?: undefined } | { data?: undefined; closed: string };

export async function loadGated<T>(path: string): Promise<Gated<T>> {
  try {
    return { data: await api.get<T>(path) };
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return { closed: e.message };
    throw e;
  }
}

export interface ContractRow {
  id: string;
  number: string;
  title?: string | null;
  direction: string;
  signedDate: string;
  projectId: string;
  partyA: { name: string } | null;
  partyB: { name: string } | null;
}

export interface BoqView {
  phienBan: { id: string; number: string | null; seq: number } | null;
  dong: { id: string; code: string | null; description: string; unit: string | null; quantity: string | null; unitPrice: string | null; amount: string | null; daCheDonGia?: boolean }[];
  tong: string | null;
}

export interface SubPeriodRow {
  id: string;
  ky: number;
  tuNgay: string;
  denNgay: string;
  trangThai: string;
  soDong: number;
  giaTriKyNay: string | null;
  giaTriDeNghi: string | null;
  giaTriDuocChapNhan: string | null;
  daCheDonGia?: boolean;
}

export interface SubPeriodDetail {
  id: string;
  ky: number;
  tuNgay: string;
  denNgay: string;
  trangThai: string;
  dong: { dongBoqKey: string; maHieu: string | null; noiDung: string | null; donVi: string | null; cachTinh: string; khoiLuongKyNay: string | null; tyLeLuyKe: number | null; unitPrice: string | null; amount: string | null; daCheDonGia?: boolean }[];
  khauTru: { loai: string; dienGiai: string; tuPhieuKho: boolean; soTien: string | null }[];
  tongHop: { giaTriKy: string | null; thue: string | null; thuHoiTamUng: string | null; giuLai: string | null; khauTruKhac: string | null; deNghi: string | null; duocChapNhan: string | null } | null;
  daCheDonGia?: boolean;
}

export interface SuppliedView {
  phieu: { soPhieu: string; ngay: string; vatTu: { ma: string | null; ten: string | null; donVi: string | null; soLuong: string }[]; coHoanLai: boolean; giaTriCapHo: string | null; kyKhauTru: { id: string; ky: number; trangThai: string; soTien: string | null } | null }[];
  tong: { giaTriCapHo: string; daKhauTru: string } | null;
  daCheDonGia?: boolean;
}

export interface IssueRow {
  id: string;
  so: string;
  mucDo: string;
  tieuDe: string;
  viTri: string;
  hanSua: string;
  trangThai: string;
  /** M31-7: có khi tồn tại đã là NCR. Nút báo đã sửa đi theo đường phân tích NCR. */
  ncr?: { id: string; so: string } | null;
}

export const ISSUE_STATUS_LABELS: Record<string, string> = { MO: 'Chưa sửa', DA_SUA: 'Đã báo sửa, chờ kiểm tra', DONG: 'Đã đóng', HUY: 'Đã hủy' };
export const DEDUCTION_LABELS: Record<string, string> = { VAT_TU_CAP_HO: 'Vật tư cấp hộ' };

/** Kiểm trước khi gửi đổi mật khẩu; trả lời báo lỗi tiếng Việt hoặc null. Máy chủ vẫn kiểm lại. */
export function passwordProblem(form: { matKhauCu: string; matKhauMoi: string; nhapLai: string }): string | null {
  if (!form.matKhauCu) return 'Cần nhập mật khẩu đang dùng.';
  if (form.matKhauMoi.length < 8) return 'Mật khẩu mới tối thiểu 8 ký tự.';
  if (form.matKhauMoi !== form.nhapLai) return 'Hai lần nhập mật khẩu mới không giống nhau.';
  if (form.matKhauMoi === form.matKhauCu) return 'Mật khẩu mới phải khác mật khẩu đang dùng.';
  return null;
}

// ------------------------------------------------------------ M8-8: bên giám sát dùng các trang nhật ký, nghiệm thu, đề trình

export const SUPERVISION_ROLES = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'] as const;

/** Tài khoản ngoài này có là bên giám sát (tư vấn giám sát, chủ đầu tư) ở dự án này không. */
export function isSupervisor(me: Me | null, projectId?: string | null): boolean {
  return externalRolesOf(me, projectId).some((r) => (SUPERVISION_ROLES as readonly string[]).includes(r));
}

// Trang mở cho tài khoản ngoài — ĐÓNG THEO MẶC ĐỊNH giống máy chủ: trang thêm sau này tự đóng với tài khoản ngoài cho đến
// khi có người chủ động khai báo ở đây. Chỉ để khỏi gọi đường dẫn máy chủ sẽ từ chối; máy chủ vẫn là nơi quyết định.
const EXTERNAL_PAGES_ALL = ['du-an', 'chi-tiet-du-an', 'hop-dong', 'tai-khoan'];
// SX-5b (docs/73 mục SX-5): album ảnh được chia sẻ có hạn cho chính chủ đầu tư, tư vấn giám sát đó.
const EXTERNAL_PAGES_SUPERVISION = ['nhat-ky-du-an', 'nhat-ky', 'nghiem-thu-du-an', 'nghiem-thu', 'hien-truong-du-an', 'album-duoc-chia-se'];

// M8-11 (docs/58 mục G.3): hồ sơ dự án — máy chủ mở cho bên giám sát và thầu phụ khi dự án bật cờ `externalFolders` (thư mục
// theo vai trò); nhà cung cấp chỉ có hai trang của mình.
// VC-3b (docs/74): phiếu chuyển giao đến — máy chủ mở cho ba bên thi công (BEN_THI_CONG_NGOAI), không cho nhà cung cấp.
const EXTERNAL_PAGES_FIELD = ['kho-ho-so-du-an', 'phieu-chuyen-giao-den'];
const FIELD_ROLES = [...SUPERVISION_ROLES, 'THAU_PHU'];
const EXTERNAL_PAGES_SUPPLIER = ['bao-gia-ncc', 'don-mua-ncc'];

export function externalPageAllowed(page: string, me: Me | null): boolean {
  if (EXTERNAL_PAGES_ALL.includes(page)) return true;
  const roles = externalRolesOf(me);
  if (EXTERNAL_PAGES_FIELD.includes(page)) return roles.some((r) => FIELD_ROLES.includes(r));
  if (EXTERNAL_PAGES_SUPPLIER.includes(page)) return roles.includes('NHA_CUNG_CAP');
  return EXTERNAL_PAGES_SUPERVISION.includes(page) && isSupervisor(me);
}

export interface ProjectHeader {
  code: string;
  name: string;
}

/**
 * Mã và tên dự án cho đầu trang. Người trong công ty: `GET /du-an/:id`. Tài khoản ngoài: đường dẫn đó không mở cho họ, nên
 * lấy từ danh sách dự án được mời (`GET /du-an`).
 */
export async function loadProjectHeader(projectId: string, external: boolean, get: <T>(path: string) => Promise<T> = api.get): Promise<ProjectHeader> {
  if (!external) return get<ProjectHeader>(`/du-an/${projectId}`);
  const list = await get<(ProjectHeader & { id: string })[]>('/du-an');
  const found = (Array.isArray(list) ? list : []).find((p) => p.id === projectId);
  if (!found) throw new ApiError(404, 'Không tìm thấy dự án.', null);
  return { code: found.code, name: found.name };
}

/** Phần phụ của trang (số hợp đồng, mã BOQ…): máy chủ chưa mở cho tài khoản này (403) thì coi như không có, không báo lỗi. */
export async function optionalPart<T>(load: Promise<T>, fallback: T): Promise<T> {
  try {
    return await load;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 403 || e.status === 404)) return fallback;
    throw e;
  }
}

/** Vai trò ký, xác nhận của tài khoản ngoài này còn thiếu ở danh sách `missing` (máy chủ trả) — null nếu không còn phần của mình. */
export function myPendingRole(me: Me | null, projectId: string, missing: readonly string[] | undefined): string | null {
  return externalRolesOf(me, projectId).find((r) => (missing ?? []).includes(r)) ?? null;
}

/** Kiểm trước khi tài khoản ngoài ký biên bản nghiệm thu (PL-16, CHUA-DOI-CHIEU): bắt buộc kèm tệp đã ký. Máy chủ vẫn kiểm lại. */
export function externalSignProblem(form: { hinhThuc: string; coTep: boolean }): string | null {
  if (!['KY_DIEN_TU', 'BAN_GIAY_QUET'].includes(form.hinhThuc)) return 'Cần chọn hình thức ký: ký điện tử hoặc bản giấy quét.';
  if (!form.coTep) return 'Cần đính kèm tệp biên bản đã ký (bản ký điện tử hoặc bản giấy quét).';
  return null;
}

// ------------------------------------------------------------ M12-12: tiến độ chỉ đọc cho bên giám sát

/** GET du-an/:id/tien-do/chia-se (docs/58 mục A.4.4): không tiền, không dòng BOQ, không lịch sử chỉnh. */
export interface SharedScheduleTask {
  id: string;
  ma: string;
  ten: string;
  chaId: string | null;
  cap: number;
  loai: 'TOM_TAT' | 'CONG_VIEC' | 'MOC';
  batDau: string;
  ketThuc: string;
  thoiLuongNgay: number;
  baselineBatDau: string | null;
  baselineKetThuc: string | null;
  lechBatDauNgay: number | null;
  lechKetThucNgay: number | null;
  tyLeThucTePhanVan: number;
  tyLeKeHoachPhanVan: number;
  chenhLechPhanVan: number;
  mucCham: 'VANG' | 'DO' | null;
  quaHan: boolean;
  batDauThucTe: string | null;
  ketThucThucTe: string | null;
}

export interface SharedSchedule {
  id: string;
  ten: string;
  soHopDong: string | null;
  ngay: string;
  moTaKieuSo: string;
  baseline: { so: number; ten: string; ngayChup: string } | null;
  tongHop: { tyLeThucTePhanVan: number; tyLeKeHoachPhanVan: number; chenhLechPhanVan: number; soViecCham: number };
  congViec: SharedScheduleTask[];
  moc: { id: string; ten: string; ngay: string; daDat: boolean }[];
  ghiChu: string;
}

export interface SharedSchedules {
  duAnId: string;
  ngay: string;
  banTienDo: SharedSchedule[];
  chiDoc: true;
}

/** Tên công việc thụt theo cấp của cây (cấp 1 không thụt). */
export function indentedName(task: Pick<SharedScheduleTask, 'cap' | 'ten'>): string {
  return `${'   '.repeat(Math.max(0, task.cap - 1))}${task.ten}`;
}

/** Lời ngắn cho mức chậm, cùng ngưỡng máy chủ đã tính. */
export function delayLabel(task: Pick<SharedScheduleTask, 'mucCham' | 'quaHan'>): string | null {
  if (task.mucCham === 'DO') return task.quaHan ? 'Quá hạn' : 'Chậm nhiều';
  if (task.mucCham === 'VANG') return 'Chậm';
  return null;
}
