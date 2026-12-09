// M20-5 (docs/53 mục 6.2; kiểm thử 15 phần báo cáo): kiểu dữ liệu, nhãn tiếng Việt và hàm thuần cho màn hình báo cáo định kỳ.
// Giao diện không tự tính số liệu báo cáo hay quyền: chỉ hiển thị đúng kết quả từ máy chủ và che tiền khi `daChe` = true.
import { canDo, type Me } from '../components/common';
import type { Tone } from '../components/ui';
import { formatMoney, formatQuantity, formatRateBp } from '../format';
import { WEEKDAY_LABELS } from './model';

export type PeriodicReportTab = 'cua-toi' | 'toi-nhan' | 'tat-ca' | 'mau';

export const REPORT_TABS: readonly PeriodicReportTab[] = ['cua-toi', 'toi-nhan', 'tat-ca', 'mau'];

export function isPeriodicReportTab(value: string | undefined): value is PeriodicReportTab {
  return value === 'cua-toi' || value === 'toi-nhan' || value === 'tat-ca' || value === 'mau';
}

export const REPORT_SUBJECT_LABELS: Record<string, string> = {
  CA_NHAN: 'Cá nhân',
  DON_VI: 'Đơn vị',
  DU_AN: 'Dự án',
};

export const REPORT_CYCLE_LABELS: Record<string, string> = {
  TUAN: 'Tuần',
  THANG: 'Tháng',
  QUY: 'Quý',
};

export const REPORT_SECTION_KIND_LABELS: Record<string, string> = {
  VIEC_TRONG_KY: 'Việc trong kỳ',
  CHI_TIEU: 'Chỉ tiêu',
  SO_LIEU_DU_AN: 'Số liệu dự án',
  BAO_CAO_DUNG_SAN: 'Báo cáo dựng sẵn',
  VIET_TAY: 'Viết tay',
  KE_HOACH_KY_SAU: 'Kế hoạch kỳ sau',
};

export const REPORT_STATUS_LABELS: Record<string, string> = {
  CHUA_LAP: 'Chưa lập',
  NHAP: 'Nháp',
  DA_NOP: 'Đã nộp',
  DA_XEM: 'Đã xem',
  TRA_LAI: 'Trả lại',
  DA_DUYET_GUI: 'Đã duyệt để gửi',
  DA_GUI: 'Đã gửi',
};

export const REPORT_COMMENT_KIND_LABELS: Record<string, string> = {
  NHAN_XET: 'Nhận xét',
  TRA_LAI: 'Trả lại',
};

export const RECIPIENT_RULE_LABELS: Record<string, string> = {
  QUAN_LY_TRUC_TIEP: 'Quản lý trực tiếp',
  TRUONG_DON_VI: 'Trưởng đơn vị',
  GIAM_DOC_DU_AN: 'Giám đốc dự án',
};

export const PROJECT_METRIC_CODES = [
  'NHAT_KY_XAC_NHAN',
  'NGHIEM_THU_DAT',
  'THANH_TOAN_CHOT',
  'THU_TIEN',
  'TIEN_DO',
  'TON_TAI_MO',
] as const;

export const PROJECT_METRIC_LABELS: Record<string, string> = {
  NHAT_KY_XAC_NHAN: 'Khối lượng nhật ký đã xác nhận',
  NGHIEM_THU_DAT: 'Nghiệm thu đạt trong kỳ (phần 368)',
  THANH_TOAN_CHOT: 'Kỳ thanh toán đã chốt trong kỳ (phần 368)',
  THU_TIEN: 'Tiền thực thu trong kỳ (phần 368)',
  TIEN_DO: 'Tiến độ thi công tại cuối kỳ',
  TON_TAI_MO: 'Tồn tại hiện trường đang mở',
};

export const ORG_UNIT_TYPE_LABELS: Record<string, string> = {
  PHAP_NHAN: 'Pháp nhân',
  CHI_NHANH: 'Chi nhánh',
  PHONG: 'Phòng',
  BAN_CHI_HUY: 'Ban chỉ huy',
  KHU_VUC: 'Khu vực', // M32-3 (docs/67 mục 3.2)
  DOI_THI_CONG: 'Đội thi công',
};

/** Các chỉ tiêu tự động về công việc và báo cáo (M20) dùng được trực tiếp trong phần CHI_TIEU. */
export const WORK_KPI_OPTIONS: readonly { ma: string; ten: string }[] = [
  { ma: 'VIEC_HOAN_THANH_KY', ten: 'Việc hoàn thành trong kỳ' },
  { ma: 'VIEC_DUNG_HAN', ten: 'Tỷ lệ việc hoàn thành đúng hạn' },
  { ma: 'VIEC_QUA_HAN_TON', ten: 'Việc quá hạn tồn cuối kỳ' },
  { ma: 'DIEM_CHAT_LUONG_VIEC', ten: 'Điểm chất lượng việc trung bình' },
  { ma: 'BAO_CAO_DUNG_HAN', ten: 'Báo cáo định kỳ đúng hạn' },
];

export const INTERNAL_ROLES: readonly string[] = [
  'QUAN_TRI',
  'BAN_GIAM_DOC',
  'GIAM_DOC_DU_AN',
  'CHI_HUY_TRUONG',
  'KY_THUAT_HIEN_TRUONG',
  'DOI_TRUONG',
  'PHONG_HOP_DONG',
  'KE_TOAN',
  'KE_TOAN_TRUONG',
  'PHAP_CHE',
  'PHONG_VAT_TU',
  'THU_KHO',
  'PHONG_THIET_BI',
  'TRAM_TRUONG',
  'PHONG_KE_HOACH',
  'PHONG_NHAN_SU',
  'CAN_BO_AN_TOAN', // M23-1
  'VAN_THU', // M28-1
  'CAN_BO_CHAT_LUONG', // M31-1
];

export const REPORT_TAB_LABELS: Record<PeriodicReportTab, string> = {
  'cua-toi': 'Báo cáo của tôi',
  'toi-nhan': 'Báo cáo tôi nhận',
  'tat-ca': 'Toàn công ty',
  mau: 'Mẫu báo cáo',
};

export function visibleReportTabs(me: Me | null): PeriodicReportTab[] {
  const tabs: PeriodicReportTab[] = ['cua-toi', 'toi-nhan'];
  if (me && canDo(me, 'BAO_CAO_XEM_TAT_CA', null)) tabs.push('tat-ca');
  if (me && (canDo(me, 'BAO_CAO_MAU_SUA', null) || canDo(me, 'BAO_CAO_XEM_TAT_CA', null))) tabs.push('mau');
  return tabs;
}

export function reportStatusTone(status: string): Tone {
  if (status === 'DA_XEM' || status === 'DA_DUYET_GUI' || status === 'DA_GUI') return 'dat';
  if (status === 'DA_NOP') return 'tin';
  if (status === 'TRA_LAI') return 'loi';
  if (status === 'NHAP') return 'cho';
  return 'nhap';
}

/** Định dạng thời điểm ISO sang giờ Việt Nam (UTC+7): dd/mm/yyyy HH:mm. */
export function formatDateTimeVn(value: string | null | undefined): string {
  if (!value) return '—';
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return value;
  const shifted = new Date(ms + 7 * 60 * 60 * 1000).toISOString();
  const [y, m, d] = shifted.slice(0, 10).split('-');
  const time = shifted.slice(11, 16);
  return `${d}/${m}/${y} ${time}`;
}

export function formatDueSchedule(chuKy: string, hanNgayTrongKy: number, hanGio: string): string {
  if (chuKy === 'TUAN') {
    const dayName = WEEKDAY_LABELS[hanNgayTrongKy] ?? `Ngày ${hanNgayTrongKy}`;
    return `${dayName} · ${hanGio}`;
  }
  if (chuKy === 'QUY') return `Ngày ${hanNgayTrongKy} tháng cuối quý · ${hanGio}`;
  return `Ngày ${hanNgayTrongKy} hằng tháng · ${hanGio}`;
}

/** Di chuyển một mục lên (-1) hoặc xuống (+1) trong danh sách phần của mẫu báo cáo. */
export function moveItem<T>(items: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return [...items];
  const next = [...items];
  const [picked] = next.splice(index, 1);
  next.splice(target, 0, picked);
  return next;
}

export function formatAutoKpiValue(item: { giaTri: string | null; donVi: string | null; daChe: boolean }): string {
  if (item.daChe) return 'Không có quyền xem';
  if (item.giaTri === null || item.giaTri === '') return '—';
  if (item.donVi === 'DONG') return `${formatMoney(item.giaTri)} đ`;
  if (item.donVi === 'PHAN_VAN') {
    const n = Number(item.giaTri);
    return Number.isFinite(n) ? formatRateBp(n) : item.giaTri;
  }
  if (item.donVi === 'SO_LUONG') return formatQuantity(item.giaTri);
  if (item.donVi === 'DIEM') return item.giaTri.replace('.', ',');
  return item.giaTri;
}

export function reportQueryString(filters: {
  trangThai?: string;
  mauId?: string;
  maKy?: string;
  doiTuong?: string;
  duAnId?: string;
  donViId?: string;
  chiChuaNop?: boolean;
  chiTre?: boolean;
}): string {
  const params = new URLSearchParams();
  if (filters.trangThai) params.set('trangThai', filters.trangThai);
  if (filters.mauId) params.set('mauId', filters.mauId);
  if (filters.maKy?.trim()) params.set('maKy', filters.maKy.trim());
  if (filters.doiTuong) params.set('doiTuong', filters.doiTuong);
  if (filters.duAnId) params.set('duAnId', filters.duAnId);
  if (filters.donViId) params.set('donViId', filters.donViId);
  if (filters.chiChuaNop) params.set('chiChuaNop', '1');
  if (filters.chiTre) params.set('chiTre', '1');
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

/** Danh sách tiêu đề các phần bắt buộc (VIET_TAY, KE_HOACH_KY_SAU) đang bị bỏ trống trước khi nộp. */
export function missingRequiredSections(
  sections: readonly { id: string; loai: string; tieuDe: string; batBuoc: boolean }[],
  manual: Record<string, string>,
  planItems: readonly { phanId: string; tieuDe: string; nguoiThucHienId: string; han: string }[],
): string[] {
  const missing: string[] = [];
  for (const sec of sections) {
    if (!sec.batBuoc) continue;
    if (sec.loai === 'VIET_TAY') {
      if (!(manual[sec.id] ?? '').trim()) missing.push(sec.tieuDe);
    } else if (sec.loai === 'KE_HOACH_KY_SAU') {
      const valid = planItems.filter((item) => item.phanId === sec.id && item.tieuDe.trim() && item.nguoiThucHienId && item.han);
      if (valid.length === 0) missing.push(sec.tieuDe);
    }
  }
  return missing;
}

// ---------------------------------------------------------------- Kiểu dữ liệu API

export interface ReportSummary {
  id: string;
  mauId: string;
  maMau: string;
  tenMau: string;
  chuKy: string;
  maKy: string;
  tuNgay: string;
  denNgay: string;
  doiTuong: string;
  doiTuongId: string;
  tenDoiTuong: string;
  duAnId: string | null;
  donViId: string | null;
  nguoiLapId: string;
  nguoiLap: string;
  hanNop: string;
  trangThai: string;
  nopLuc: string | null;
  nopLanDauLuc: string | null;
  nopTre: boolean;
  quaHanChuaNop: boolean;
  xemLuc: string | null;
  soLanTraLai: number;
  soNhanXet: number;
}

export interface MyReportsResponse {
  tongHop: {
    tong: number;
    chuaLap: number;
    nhap: number;
    traLai: number;
    daNop: number;
    daXem: number;
    quaHanChuaNop: number;
  };
  baoCao: ReportSummary[];
}

export interface ReceivedReportsResponse {
  tongHop: {
    tong: number;
    daNop: number;
    daXem?: number;
    chuaNop: number;
    traLai?: number;
    nopTre: number;
    quaHanChuaNop: number;
  };
  baoCao: ReportSummary[];
  danhSachChuaNop: ReportSummary[];
}

export interface AutoTaskItem {
  id: string;
  so: string;
  tieuDe: string;
  trangThai: string;
  nguoiThucHienId: string;
  nguoiThucHien: string;
  hanHieuLuc: string;
  lucHoanThanh: string | null;
  nguon: string;
  phanTram: number;
  duongDan: string;
}

export interface WorkSectionData {
  loai: 'VIEC_TRONG_KY';
  tongHop: {
    hoanThanh: number;
    dangLam: number;
    quaHan: number;
    riengTu: number;
    tuKeHoachKyTruoc: number;
  };
  hoanThanh: AutoTaskItem[];
  dangLam: AutoTaskItem[];
  quaHan: AutoTaskItem[];
  tuKeHoachKyTruoc: AutoTaskItem[];
}

export interface KpiSectionItem {
  ma: string;
  ten: string;
  donVi: string | null;
  giaTri: string | null;
  daChe: boolean;
  quyenXemTien: string | null;
  ghiChu: string | null;
  soBanGhi: number;
}

export interface KpiSectionData {
  loai: 'CHI_TIEU';
  chiTieu: KpiSectionItem[];
}

export interface ProjectMetricItem {
  ma: string;
  ten: string;
  daChe: boolean;
  quyenXemTien: string | null;
  soLuong?: number;
  giaTri?: string | null;
  soQuaHan?: number;
  coTienDo?: boolean;
  tyLeThucTePhanVan?: number | null;
  tyLeKeHoachPhanVan?: number | null;
  chenhLechPhanVan?: number | null;
  soViecCham?: number | null;
  khoiLuong?: { moTa: string; donVi: string | null; tongKhoiLuong: string }[];
  chiTiet?: { id: string; nhan: string; ngay: string | null; giaTri: string | null; trangThai?: string; duongDan: string | null }[];
  ghiChu?: string | null;
}

export interface ProjectDataSectionData {
  loai: 'SO_LIEU_DU_AN';
  ghiChu: string | null;
  muc: ProjectMetricItem[];
}

export type AutoSectionData = WorkSectionData | KpiSectionData | ProjectDataSectionData;

export interface PlanItemPayload {
  id?: string;
  phanId: string;
  tieuDe: string;
  moTa?: string;
  nguoiThucHienId: string;
  han: string;
  uuTien?: 'THAP' | 'BINH_THUONG' | 'CAO' | 'KHAN';
  duAnId?: string;
}

export interface PlanItemView extends PlanItemPayload {
  id: string;
  nguoiThucHien: string;
  viecDaTaoId?: string | null;
}

export interface ReportSectionView {
  id: string;
  thuTu: number;
  loai: string;
  tieuDe: string;
  goiY: string | null;
  batBuoc: boolean;
  duLieuTuDong: AutoSectionData | null;
  noiDungVietTay?: string;
  keHoachKySau?: PlanItemView[];
}

export interface UnitReferenceItem {
  baoCaoId: string;
  nguoiLapId: string;
  nguoiLap: string;
  maMau: string;
  tenMau: string;
  maKy: string;
  nopLuc: string | null;
  nopTre: boolean;
  phanVietTay: { phanId: string; tieuDe: string; noiDung: string }[];
}

export interface ReportDetail {
  id: string;
  mauId: string;
  maMau: string;
  tenMau: string;
  chuKy: string;
  maKy: string;
  tuNgay: string;
  denNgay: string;
  doiTuong: string;
  doiTuongId: string;
  tenDoiTuong: string;
  duAnId: string | null;
  donViId: string | null;
  tomTat?: { vanBan: string | null; nguon: string | null; suaLuc: string | null; daGui: boolean } | null;
  nguoiLap: { id: string; hoTen: string } | null;
  hanNop: string;
  trangThai: string;
  nopLuc: string | null;
  nopLanDauLuc: string | null;
  nopTre: boolean;
  tinhSoLieuLuc: string | null;
  daChupSoLieu: boolean;
  nguoiXem: { id: string; hoTen: string } | null;
  xemLuc: string | null;
  lyDoTraLai: string | null;
  nguoiTraLai: { id: string; hoTen: string } | null;
  traLaiLuc: string | null;
  soLanTraLai: number;
  phan: ReportSectionView[];
  nguoiNhan: { nguoiDungId: string; hoTen: string; xemLuc: string | null }[];
  nhanXet: { id: string; loai: string; nguoi: { id: string; hoTen: string } | null; noiDung: string; luc: string }[];
  tep: { id: string; tenTep: string; loaiTep: string; kichThuoc: number; sha256: string; taiLuc: string; duongDanTai: string }[];
  thamKhaoDonVi: UnitReferenceItem[];
  coTheSua: boolean;
  coTheNop: boolean;
  coTheXem: boolean;
  coTheTraLai: boolean;
}

export interface AppliesToConfig {
  chucDanhIds?: string[];
  donViIds?: string[];
  loaiDonVi?: string[];
  duAnIds?: string[];
  giaiDoanDuAn?: string[];
  vaiTroDuAn?: string[];
  vaiTroLap?: string;
  nguoiDungIds?: string[];
}

export interface RecipientsConfig {
  quyTac?: string[];
  vaiTroToanCongTy?: string[];
  nguoiDungIds?: string[];
}

export interface TemplateSection {
  id?: string;
  thuTu: number;
  loai: string;
  tieuDe: string;
  goiY: string | null;
  batBuoc: boolean;
  cauHinh: { maChiTieu?: string[]; muc?: string[] } | null;
}

export interface ReportTemplate {
  id: string;
  ma: string;
  ten: string;
  doiTuong: string;
  chuKy: string;
  hanNgayTrongKy: number;
  hanGio: string;
  ngayChoXem: number;
  apCho: AppliesToConfig;
  nguoiNhan: RecipientsConfig;
  dangBat: boolean;
  soKyDaTao: number;
  phan: TemplateSection[];
}

export interface TemplatePreview {
  mauId: string;
  maMau: string;
  tenMau: string;
  doiTuong: string;
  doiTuongId: string;
  tenDoiTuong: string;
  tuNgay: string;
  denNgay: string;
  tinhLuc: string;
  phan: ReportSectionView[];
}
