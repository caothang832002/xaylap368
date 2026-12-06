// M20-3 (docs/53 mục 6.1, 6.5, kiểm thử 15 phần việc): nhãn và quy tắc nút trên giao diện giao việc.
// Máy chủ vẫn là nơi quyết định quyền. Các hàm này chỉ để hiện đúng nút.

export const TASK_STATUS_LABELS: Record<string, string> = {
  CHO_NHAN: 'Chờ nhận',
  DA_NHAN: 'Đã nhận',
  DANG_LAM: 'Đang làm',
  CHO_DUYET_KET_QUA: 'Chờ duyệt kết quả',
  HOAN_THANH: 'Hoàn thành',
  TU_CHOI_NHAN: 'Từ chối nhận',
  TAM_DUNG: 'Tạm dừng',
  HUY: 'Hủy',
};

export const TASK_PRIORITY_LABELS: Record<string, string> = {
  THAP: 'Thấp',
  BINH_THUONG: 'Bình thường',
  CAO: 'Cao',
  KHAN: 'Khẩn',
};

export const TASK_SOURCE_LABELS: Record<string, string> = {
  TAY: 'Giao tay',
  DINH_KY: 'Định kỳ',
  BAO_CAO: 'Báo cáo',
  DOI_TUONG: 'Từ đối tượng',
  CUOC_HOP: 'Từ cuộc họp', // M30-9
};

export const PROGRESS_MODE_LABELS: Record<string, string> = {
  NHAP_TAY: 'Nhập tay',
  THEO_VIEC_CON: 'Theo việc con',
  THEO_DANH_MUC: 'Theo danh mục kiểm',
  TU_NHAP: 'Tự nhập',
  KHOI_LUONG: 'Theo khối lượng',
  DANH_MUC_KIEM: 'Theo danh mục kiểm',
  VIEC_CON_TY_TRONG: 'Theo tỷ trọng việc con',
  THOI_GIAN: 'Theo thời gian',
};

export const MEMBER_ROLE_LABELS: Record<string, string> = {
  PHOI_HOP: 'Phối hợp',
  THEO_DOI: 'Theo dõi',
};

export const EVENT_LABELS: Record<string, string> = {
  GIAO: 'Giao việc',
  NHAN: 'Nhận việc',
  TU_CHOI: 'Từ chối nhận',
  BAT_DAU: 'Bắt đầu làm',
  CAP_NHAT: 'Cập nhật',
  XIN_GIA_HAN: 'Xin gia hạn',
  DUYET_GIA_HAN: 'Duyệt gia hạn',
  KHONG_DUYET_GIA_HAN: 'Không duyệt gia hạn',
  BAO_XONG: 'Báo xong',
  DUYET_KET_QUA: 'Duyệt kết quả',
  TRA_LAI: 'Trả lại',
  CHUYEN_NGUOI: 'Chuyển người',
  TAM_DUNG: 'Tạm dừng',
  TIEP_TUC: 'Cho tiếp tục',
  HUY: 'Hủy',
  BINH_LUAN: 'Bình luận',
  SUA_THONG_TIN: 'Sửa thông tin',
  TU_HOAN_THANH: 'Tự hoàn thành',
};

export const EXTENSION_STATUS_LABELS: Record<string, string> = {
  CHO_DUYET: 'Chờ duyệt',
  DA_DUYET: 'Đã duyệt',
  KHONG_DUYET: 'Không duyệt',
};

export const RECURRING_RULE_LABELS: Record<string, string> = {
  HANG_NGAY_LAM_VIEC: 'Hằng ngày làm việc',
  HANG_TUAN: 'Hằng tuần',
  HANG_THANG: 'Hằng tháng',
  HANG_QUY: 'Hằng quý',
};

export const LINK_TYPE_LABELS: Record<string, string> = {
  HOP_DONG: 'Hợp đồng',
  PHU_LUC: 'Phụ lục',
  NHAT_KY: 'Nhật ký',
  BIEN_BAN_NGHIEM_THU: 'Biên bản nghiệm thu',
  KY_THANH_TOAN: 'Kỳ thanh toán',
  TON_TAI: 'Tồn tại',
  DE_TRINH: 'Đề trình',
  HOI_DAP: 'Hỏi đáp',
  DON_MUA: 'Đơn mua',
  THAY_DOI_HOP_DONG: 'Thay đổi hợp đồng',
  CONG_VIEC_TIEN_DO: 'Công việc tiến độ',
  MAY: 'Máy',
  NHAN_VIEN: 'Nhân viên',
  CO_HOI_DU_THAU: 'Cơ hội dự thầu',
  SU_CO_AN_TOAN: 'Sự cố an toàn', // M23-5
  GIAY_PHEP_LAM_VIEC: 'Giấy phép làm việc', // M23-5b
  CUOC_HOP: 'Cuộc họp', // M30-9
  VAN_BAN_DEN: 'Văn bản đến', // M28-4
  VAN_BAN_DI: 'Văn bản đi', // M28-4
  TAI_LIEU_KHO: 'Tài liệu kho hồ sơ', // M28-4
  NCR: 'NCR (lỗi không phù hợp)', // M31-3
  KHAC: 'Khác',
};

export const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Thứ hai',
  2: 'Thứ ba',
  3: 'Thứ tư',
  4: 'Thứ năm',
  5: 'Thứ sáu',
  6: 'Thứ bảy',
  7: 'Chủ nhật',
};

export const BOARD_STATUSES = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'CHO_DUYET_KET_QUA', 'TU_CHOI_NHAN', 'TAM_DUNG', 'HOAN_THANH', 'HUY'] as const;

export type CardAction = 'NHAN' | 'CAP_NHAT' | 'BAO_XONG';

export const CARD_ACTION_LABELS: Record<CardAction, string> = {
  NHAN: 'Nhận',
  CAP_NHAT: 'Cập nhật',
  BAO_XONG: 'Báo xong',
};

const OPEN_WORK = new Set(['DA_NHAN', 'DANG_LAM']);

/** Nút ngay trên thẻ ở Việc của tôi. Chỉ việc M20, đúng người thực hiện, và người đó có quyền giao việc. */
export function cardActions(input: {
  maNguon: string;
  trangThai: string | null;
  nguoiThucHienId: string | null;
  meId: string;
  coQuyenGiao: boolean;
}): CardAction[] {
  if (!input.coQuyenGiao || input.maNguon !== 'CONG_VIEC') return [];
  if (!input.trangThai || input.nguoiThucHienId !== input.meId) return [];
  if (input.trangThai === 'CHO_NHAN') return ['NHAN'];
  if (OPEN_WORK.has(input.trangThai)) return ['CAP_NHAT', 'BAO_XONG'];
  return [];
}

export type DetailAction =
  | 'NHAN'
  | 'TU_CHOI'
  | 'CAP_NHAT'
  | 'BAO_XONG'
  | 'GIA_HAN'
  | 'DUYET_KET_QUA'
  | 'TRA_LAI'
  | 'DUYET_GIA_HAN'
  | 'TAM_DUNG'
  | 'TIEP_TUC'
  | 'HUY'
  | 'CHUYEN_NGUOI'
  | 'VIEC_CON'
  | 'BINH_LUAN';

export const DETAIL_ACTION_LABELS: Record<DetailAction, string> = {
  NHAN: 'Nhận',
  TU_CHOI: 'Từ chối',
  CAP_NHAT: 'Cập nhật',
  BAO_XONG: 'Báo xong',
  GIA_HAN: 'Xin gia hạn',
  DUYET_KET_QUA: 'Duyệt kết quả',
  TRA_LAI: 'Trả lại',
  DUYET_GIA_HAN: 'Duyệt gia hạn',
  TAM_DUNG: 'Tạm dừng',
  TIEP_TUC: 'Cho tiếp tục',
  HUY: 'Hủy',
  CHUYEN_NGUOI: 'Chuyển người',
  VIEC_CON: 'Giao việc con',
  BINH_LUAN: 'Bình luận',
};

/** Nút ở chi tiết việc theo trạng thái và vai trò của người đang xem. */
export function detailActions(input: {
  trangThai: string;
  meId: string;
  nguoiGiaoId: string;
  nguoiThucHienId: string;
  nguoiDuyetId: string | null;
  coGiaHanCho: boolean;
  coQuyenGiao: boolean;
}): DetailAction[] {
  if (!input.coQuyenGiao) return [];
  const assignee = input.meId === input.nguoiThucHienId;
  const assigner = input.meId === input.nguoiGiaoId;
  const reviewerId = input.nguoiDuyetId ?? input.nguoiGiaoId;
  const reviewer = input.meId === reviewerId;
  const actions: DetailAction[] = [];
  if (assignee && input.trangThai === 'CHO_NHAN') actions.push('NHAN', 'TU_CHOI');
  if (assignee && OPEN_WORK.has(input.trangThai)) actions.push('CAP_NHAT', 'BAO_XONG', 'GIA_HAN');
  if (!assignee && reviewer && input.trangThai === 'CHO_DUYET_KET_QUA') actions.push('DUYET_KET_QUA', 'TRA_LAI');
  if (assigner && input.coGiaHanCho) actions.push('DUYET_GIA_HAN');
  if (assigner && (input.trangThai === 'CHO_NHAN' || OPEN_WORK.has(input.trangThai))) actions.push('TAM_DUNG');
  if (assigner && input.trangThai === 'TAM_DUNG') actions.push('TIEP_TUC');
  if (assigner && input.trangThai !== 'HOAN_THANH' && input.trangThai !== 'HUY') actions.push('HUY', 'CHUYEN_NGUOI');
  if (assignee && input.trangThai !== 'TAM_DUNG' && input.trangThai !== 'HOAN_THANH' && input.trangThai !== 'HUY') actions.push('VIEC_CON');
  actions.push('BINH_LUAN');
  return actions;
}

export type Punctuality = 'DUNG_HAN' | 'QUA_HAN' | 'KHONG_TINH';

/** Đúng hạn: đã xong hoặc còn hạn. Quá hạn: còn mở mà đã qua hạn hiệu lực. Việc hủy không tính. */
export function punctuality(task: { trangThai: string; hanHieuLuc: string }, today: string): Punctuality {
  if (task.trangThai === 'HUY') return 'KHONG_TINH';
  const due = task.hanHieuLuc.slice(0, 10);
  if (task.trangThai !== 'HOAN_THANH' && due < today) return 'QUA_HAN';
  return 'DUNG_HAN';
}

export interface PunctualRow {
  nguoiId: string;
  soViec: number;
  dungHan: number;
  quaHan: number;
}

export function onTimeByPerson(tasks: readonly { nguoiThucHienId: string; trangThai: string; hanHieuLuc: string }[], today: string): PunctualRow[] {
  const map = new Map<string, PunctualRow>();
  for (const task of tasks) {
    const kind = punctuality(task, today);
    if (kind === 'KHONG_TINH') continue;
    const row = map.get(task.nguoiThucHienId) ?? { nguoiId: task.nguoiThucHienId, soViec: 0, dungHan: 0, quaHan: 0 };
    row.soViec += 1;
    if (kind === 'QUA_HAN') row.quaHan += 1;
    else row.dungHan += 1;
    map.set(task.nguoiThucHienId, row);
  }
  return [...map.values()].sort((a, b) => b.quaHan - a.quaHan || b.soViec - a.soViec || a.nguoiId.localeCompare(b.nguoiId));
}

/** Ngày lịch theo giờ Việt Nam (UTC+7), cùng quy ước ngày của máy chủ. */
export function todayInVietnam(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function statusTone(status: string): 'dat' | 'cho' | 'loi' | 'nhap' | 'tin' {
  if (status === 'HOAN_THANH') return 'dat';
  if (status === 'CHO_NHAN' || status === 'CHO_DUYET_KET_QUA') return 'cho';
  if (status === 'TU_CHOI_NHAN') return 'loi';
  if (status === 'DA_NHAN' || status === 'DANG_LAM') return 'tin';
  return 'nhap';
}

export function priorityTone(priority: string): 'dat' | 'cho' | 'loi' | 'nhap' | 'tin' {
  if (priority === 'KHAN') return 'loi';
  if (priority === 'CAO') return 'cho';
  if (priority === 'BINH_THUONG') return 'tin';
  return 'nhap';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface AssignPreset {
  duAnId: string | null;
  viecChaId: string | null;
  lienKet: { loai: string; ma: string; nhan: string } | null;
  /** M22-1 (docs/55 mục 4.1): điền sẵn từ trung tâm điều hành — tiêu đề, hạn (YYYY-MM-DD), khóa việc cần xử lý. */
  tieuDe: string | null;
  han: string | null;
  dieuHanh: string | null;
}

/** Tham số trên địa chỉ `#/cong-viec/giao?...`. Loại lạ hoặc mã không phải UUID thì bỏ, không gửi lên máy chủ. */
export function assignPreset(hash: string): AssignPreset {
  const params = new URLSearchParams(hash.split('?')[1] ?? '');
  const duAnId = params.get('duAnId');
  const viecChaId = params.get('viecChaId');
  const loai = params.get('loai') ?? '';
  const ma = params.get('ma') ?? '';
  const nhan = (params.get('nhan') ?? '').trim();
  const known = loai in LINK_TYPE_LABELS && loai !== 'KHAC';
  return {
    duAnId: duAnId && UUID.test(duAnId) ? duAnId : null,
    viecChaId: viecChaId && UUID.test(viecChaId) ? viecChaId : null,
    lienKet: known && UUID.test(ma) && nhan ? { loai, ma, nhan } : null,
    tieuDe: (params.get('tieuDe') ?? '').trim().slice(0, 300) || null,
    han: /^\d{4}-\d{2}-\d{2}$/.test(params.get('han') ?? '') ? params.get('han') : null,
    dieuHanh: /^[A-Z_]+:[^\s]{1,190}$/.test(params.get('dieuHanh') ?? '') ? params.get('dieuHanh') : null,
  };
}

export interface WorkPerson {
  id: string;
  hoTen: string;
  donViId: string | null;
  tenDonVi: string | null;
  capDuoi: boolean;
  cungDuAn: boolean;
}

export interface WorkListItem {
  id: string;
  so: string;
  tieuDe: string;
  trangThai: string;
  uuTien: string;
  riengTu: boolean;
  duAnId: string | null;
  donViId: string | null;
  hanHieuLuc: string;
  phanTram: number;
  nguoiGiaoId: string;
  nguoiThucHienId: string;
}

export interface InboxItem {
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

export interface WorkInbox {
  so: number;
  kpi: { quaHan: number; denHanHomNay: number; choToiNhan: number; choToiDuyet: number };
  muc: InboxItem[];
  nhom: { TOI_LAM: InboxItem[]; TOI_DUYET: InboxItem[]; TOI_GIAO: InboxItem[]; TOI_THEO_DOI: InboxItem[] };
  loiNguon: { ma: string; ten: string; ghiChu: string }[];
}

export interface ProgressModeChoice {
  ma: string;
  lyDo: string | null;
}

export interface ProgressReportView {
  id: string;
  phanTramPhanVan: number;
  luc: string;
  ngayDuKienXong: string | null;
  ghiChu: string | null;
  khoiLuongDaLam: string | null;
  cachTinh?: string;
}

export interface ProgressAssessView {
  id: string;
  baoCaoId: string | null;
  phanTramPhanVan: number;
  luc: string;
  ngayDuKienXong: string | null;
  nhanXet: string | null;
}

/** Khối tiến độ trên chi tiết việc. Thiếu thì màn hình vẫn mở được với việc cách cũ. */
export interface TaskProgress {
  cachTinh: string;
  phanTramMayTinh: number | null;
  phanTramHieuLuc: number;
  nguon: string;
  duKienTre: boolean;
  ngayDuKienXong: string | null;
  cach?: ProgressModeChoice[];
  bao: Omit<ProgressReportView, 'cachTinh'> | null;
  cham: ProgressAssessView | null;
  lichSuBao: ProgressReportView[];
  lichSuCham: ProgressAssessView[];
}

export interface WorkDetail {
  id: string;
  so: string;
  tieuDe: string;
  moTa: string | null;
  trangThai: string;
  uuTien: string;
  nguoiGiao: { id: string; hoTen: string };
  nguoiThucHien: { id: string; hoTen: string };
  duAnId: string | null;
  donViId: string | null;
  viecChaId: string | null;
  hanGoc: string;
  hanHieuLuc: string;
  hanChiNgay: boolean;
  canDuyetKetQua: boolean;
  riengTu: boolean;
  phanTram: number;
  cheDoTienDo: string;
  khoiLuongPhaiLam?: string | null;
  donViKhoiLuong?: string | null;
  tyTrongViecCha?: number;
  ngayBatDau?: string | null;
  /** Số phút. Trống khi chưa nhập giờ ước tính. */
  gioUocTinhPhut?: number | null;
  tienDo?: TaskProgress;
  tuHoanThanh: boolean;
  soLanGiaHan: number;
  soLanTraLai: number;
  nguon: string;
  nguoiDuyetKetQuaId: string | null;
  ketQua: string | null;
  danhMuc: { id: string; thuTu: number; noiDung: string; xong: boolean; lyDoBoQua: string | null; tyTrong?: number; boQua?: boolean }[];
  viecCon: { id: string; so: string; tieuDe: string; trangThai: string; phanTram: number }[];
  lienKet: { loai: string; nhan: string; moDuoc: boolean; ma?: string; duongDan?: string }[];
  suKien: { id: string; loai: string; nguoiId: string | null; luc: string; noiDung: string | null }[];
  danhGia: { chatLuong: number; soNgayTre: number; soLanGiaHan: number; soLanTraLai: number; nhanXet: string | null; nguoiDanhGiaId: string } | null;
  giaHanCho: { id: string; hanMoi: string; lyDo: string } | null;
}

export interface RecurringBrief {
  id: string;
  tieuDe: string;
  moTa: string | null;
  nguoiGiaoId: string;
  nguoiThucHienId: string;
  duAnId: string | null;
  donViId: string | null;
  quyLuat: string;
  thu: number | null;
  ngay: number | null;
  hanSauNgay: number;
  danhMuc: string[];
  tuNgay: string;
  denNgay: string | null;
  dangBat: boolean;
  soViecDaSinh?: number;
  soKyBoQua?: number;
}

export interface RecurringDetail extends RecurringBrief {
  viecDaSinh: { id: string; so: string; tieuDe: string; trangThai: string; ngaySinh: string | null; han: string }[];
  kyBoQua: { ngay: string; lyDo: string }[];
}

export interface GiaoViecConfig {
  tuNhanKhiQuanLyGiao: boolean;
  gioChoNhan: number;
  ngayChoDuyetGiaHan: number;
  ngayChoDuyetKetQua: number;
  tuHoanThanh: boolean;
  mocNhacNgay: number;
  /** null = không nhắc khi chưa báo tiến độ. */
  nhacBaoTienDoSauNgay: number | null;
  ngayLamViec: number[];
  ngayNghi: string[];
}

export interface MeView {
  id: string;
  hoTen?: string;
  taiKhoanNgoai?: boolean;
  vaiTro?: { vaiTro: string; duAnId: string | null; quyen: string[] }[];
  quyenCapRieng?: { projectId: string; permission: string }[];
}
