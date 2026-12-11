// M24-6 (docs/57 mục 6.1, 6.3): kiểu dữ liệu, nhãn và các hàm thuần của màn hình Camera (Tổng quan, Ảnh tiến độ).
// Giao diện KHÔNG tự tính số liệu: KPI, đếm xe theo giờ, ảnh nào đúng mốc giờ đều do máy chủ trả về; ở đây chỉ định dạng,
// dựng điểm vẽ biểu đồ và chạy vòng trình chiếu. Camera không nhận diện khuôn mặt; ảnh chỉ là tham khảo.
import type { Tone } from '../components/ui';

export const CAMERA_TABS = [
  ['tong-quan', 'Tổng quan'],
  ['anh-tien-do', 'Ảnh tiến độ'],
  // M24-7 (docs/57 mục 6.1): thẻ Đối chiếu; M24-7b: thẻ Cảnh báo an toàn (hàng chờ xác nhận, camera/SafetyAlertsTab.tsx).
  ['doi-chieu', 'Đối chiếu'],
  ['canh-bao-an-toan', 'Cảnh báo an toàn'],
] as const;
export type CameraTab = (typeof CAMERA_TABS)[number][0];
export const isCameraTab = (value: string | undefined): value is CameraTab => CAMERA_TABS.some(([code]) => code === value);

/** Quyền xem mục Camera trên thanh menu (máy chủ vẫn là nơi quyết định). */
export const CAMERA_MENU_PERMISSIONS = ['CAMERA_XEM'];

export const CAMERA_STATUS_LABELS: Record<string, string> = { HOAT_DONG: 'Đang hoạt động', MAT_TIN_HIEU: 'Mất tín hiệu', TAM_TAT: 'Tạm tắt' };
export const CAMERA_STATUS_TONE: Record<string, Tone> = { HOAT_DONG: 'dat', MAT_TIN_HIEU: 'loi', TAM_TAT: 'nhap' };
export const CAMERA_PURPOSE_LABELS: Record<string, string> = {
  ANH_TIEN_DO: 'Ảnh tiến độ',
  CONG_RA_VAO: 'Cổng ra vào',
  DEM_NGUOI: 'Đếm người',
  MAY_THI_CONG: 'Máy thi công',
  AN_TOAN: 'An toàn',
  KHOI_LUA: 'Khói, lửa',
};
export const purposeText = (purposes: string[]): string => (purposes.length ? purposes.map((p) => CAMERA_PURPOSE_LABELS[p] ?? p).join(', ') : '—');

export interface CameraPhotoRef {
  anhId: string;
  tenTep: string;
  luc: string;
}
export interface CameraRow {
  id: string;
  ma: string;
  ten: string;
  viTri: string | null;
  mucDich: string[];
  trangThai: string;
  coTinHieuGanNhat: string | null;
  anhGanNhat: CameraPhotoRef | null;
  /** CAM-3: camera bị che, lệch, mờ đang cần kiểm tra; null = bình thường. */
  canKiemTra?: NeedsCheck | null;
}
/** CAM-3 (docs/75): trạng thái phụ "cần kiểm tra" do máy chủ trả. */
export interface NeedsCheck {
  loai: 'CAMERA_BI_CHE' | 'CAMERA_LECH_GOC' | 'CAMERA_MO_HINH';
  nhan: string;
  tuLuc: string;
  ghiChu: string;
}
/** CAM-4 (docs/75): số người theo giờ của một camera đếm người (máy chủ đã tổng hợp). */
export interface PeopleHour {
  gio: number;
  trungVi: number | null;
  lonNhat: number | null;
}
export interface PeopleCamera {
  cameraId: string;
  ma: string;
  ten: string;
  coSoLieu: boolean;
  canKiemTra: boolean;
  gio: PeopleHour[];
}
export interface HourCount {
  gio: number;
  vao: number;
  ra: number;
}
export interface CameraOverview {
  duAnId: string;
  ngay: string;
  kpi: { cameraHoatDong: number; cameraTong: number; matTinHieu: number; canhBaoChoXacNhan: number; doiChieuChoXem: number; canKiemTra?: number };
  camera: CameraRow[];
  demXeTheoGio: HourCount[];
  /** CAM-4. */
  demNguoiTheoGio?: PeopleCamera[];
  ghiChuDemNguoi?: string;
  /** CAM-3. */
  ghiChuCanKiemTra?: string;
}

export interface ProgressPhoto {
  suKienId: string;
  ngay: string;
  luc: string;
  cameraId: string;
  maCamera: string | null;
  tenCamera: string | null;
  anhId: string;
  tenTep: string;
}
export interface ProgressRange {
  duAnId: string;
  tuNgay: string;
  denNgay: string;
  moc: string | null;
  catBot: boolean;
  soAnh: number;
  anhTienDo: ProgressPhoto[];
}

/** Ảnh gợi ý của một ngày cho khối "Ảnh camera hôm nay" của màn hình lập nhật ký (đường dẫn /camera/anh-tien-do). */
export interface DiarySuggestion {
  suKienId: string;
  maCamera: string | null;
  tenCamera: string | null;
  luc: string;
  theoLich: boolean;
  goiYVaoNhatKy: boolean;
  nhan: string;
  anh: { id: string; sha256: string; tenTep: string; loaiTep: string; kichThuoc: number }[];
}
export interface DiarySuggestionList {
  duAnId: string;
  ngay: string;
  loc: string;
  anhTienDo: DiarySuggestion[];
}

// ----- Ngày giờ (giờ Việt Nam)

/** Ngày dương lịch giờ Việt Nam, dạng YYYY-MM-DD. */
export function vnDate(at: Date = new Date()): string {
  return new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}
export function addDays(day: string, delta: number): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
/** Số ngày của khoảng [from, to] gồm cả hai đầu. */
export function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00.000Z`).getTime() - new Date(`${from}T00:00:00.000Z`).getTime()) / 86_400_000) + 1;
}
/** 6 tháng = 184 ngày (cùng giới hạn với máy chủ). */
export const MAX_RANGE_DAYS = 184;

/** Giờ:phút (giờ Việt Nam) của một thời điểm ISO. */
export function clockText(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 7 * 3_600_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
export function dateClockText(iso: string | null): string {
  if (!iso) return 'Chưa có';
  const d = new Date(new Date(iso).getTime() + 7 * 3_600_000);
  const day = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  return `${day} ${clockText(iso)}`;
}
export function dayText(day: string): string {
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
}

// ----- Biểu đồ đếm xe theo giờ (cột SVG)

export interface Bar {
  gio: number;
  vao: number;
  ra: number;
  /** Chiều cao cột (0–100, theo giá trị lớn nhất trong ngày). */
  caoVao: number;
  caoRa: number;
}
export function hourBars(counts: HourCount[]): { bars: Bar[]; max: number; tongVao: number; tongRa: number } {
  const max = counts.reduce((m, c) => Math.max(m, c.vao, c.ra), 0);
  const scale = (v: number) => (max === 0 ? 0 : Math.round((v / max) * 100));
  return {
    bars: counts.map((c) => ({ ...c, caoVao: scale(c.vao), caoRa: scale(c.ra) })),
    max,
    tongVao: counts.reduce((s, c) => s + c.vao, 0),
    tongRa: counts.reduce((s, c) => s + c.ra, 0),
  };
}

/** CAM-4: chiều cao cột trung vị và vạch lớn nhất (phần trăm của số lớn nhất trong ngày); giờ không có số liệu giữ null. */
export function peopleBars(hours: PeopleHour[]): { bars: (PeopleHour & { caoTrungVi: number; caoLonNhat: number })[]; max: number; gioDongNhat: number | null } {
  const max = hours.reduce((m, h) => Math.max(m, h.lonNhat ?? 0, h.trungVi ?? 0), 0);
  const scale = (v: number | null) => (max === 0 || v === null ? 0 : Math.round((v / max) * 100));
  let gioDongNhat: number | null = null;
  for (const h of hours) if (h.lonNhat !== null && h.lonNhat > 0 && (gioDongNhat === null || h.lonNhat > (hours[gioDongNhat]?.lonNhat ?? 0))) gioDongNhat = h.gio;
  return { bars: hours.map((h) => ({ ...h, caoTrungVi: scale(h.trungVi), caoLonNhat: scale(h.lonNhat) })), max, gioDongNhat };
}

// ----- Ảnh tiến độ: gom theo ngày × camera

export interface DayGroup {
  ngay: string;
  anh: ProgressPhoto[];
}
/** Gom ảnh theo ngày, ngày mới trước; trong ngày xếp theo giờ rồi theo mã camera. */
export function groupByDay(photos: ProgressPhoto[]): DayGroup[] {
  const map = new Map<string, ProgressPhoto[]>();
  for (const p of photos) map.set(p.ngay, [...(map.get(p.ngay) ?? []), p]);
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([ngay, anh]) => ({ ngay, anh: [...anh].sort((a, b) => a.luc.localeCompare(b.luc) || (a.maCamera ?? '').localeCompare(b.maCamera ?? '')) }));
}

// ----- Trình chiếu tua nhanh

export const SPEEDS = [1, 2, 3, 5, 10] as const;
/** Khung trình chiếu: thứ tự ngày tăng dần (cũ → mới). */
export function slideFrames(photos: ProgressPhoto[]): ProgressPhoto[] {
  return [...photos].sort((a, b) => a.luc.localeCompare(b.luc) || (a.maCamera ?? '').localeCompare(b.maCamera ?? ''));
}
/** Chỉ số khung kế tiếp khi đang phát; hết khung thì dừng (trả null). */
export function nextFrame(index: number, total: number): number | null {
  return index + 1 < total ? index + 1 : null;
}
/** Khoảng chờ giữa hai khung (ms) theo tốc độ ảnh/giây, giới hạn 1–10. */
export function frameDelayMs(speed: number): number {
  const s = Math.min(10, Math.max(1, Math.round(speed)));
  return Math.round(1000 / s);
}

// ----- M24-7: Đối chiếu (docs/57 mục 4.4, 6.1). Giao diện không tự tính lệch hay trạng thái: máy chủ trả sẵn.

export type ReconKind = 'XE_KHO' | 'NGUOI_CHAM_CONG' | 'MAY_CA_MAY';
export type ReconStatus = 'KHOP' | 'CHO_XEM' | 'DA_GIAI_THICH' | 'BO_QUA';
export const RECON_KINDS: [ReconKind, string][] = [
  ['XE_KHO', 'Xe – Kho'],
  ['NGUOI_CHAM_CONG', 'Người – Chấm công'],
  ['MAY_CA_MAY', 'Máy – Ca máy'],
];
export const isReconKind = (value: string | undefined): value is ReconKind => RECON_KINDS.some(([code]) => code === value);
export const RECON_STATUS_LABELS: Record<string, string> = { KHOP: 'Khớp', CHO_XEM: 'Chờ xem', DA_GIAI_THICH: 'Đã giải thích', BO_QUA: 'Bỏ qua' };
export const RECON_STATUS_TONE: Record<string, Tone> = { KHOP: 'dat', CHO_XEM: 'cho', DA_GIAI_THICH: 'nhap', BO_QUA: 'nhap' };
/** Đơn vị của số đối chiếu: xe và người đếm theo lượt/người, máy tính theo phút (máy chủ ghi `donVi` trong chi tiết). */
export const RECON_UNIT: Record<ReconKind, string> = { XE_KHO: 'lượt xe', NGUOI_CHAM_CONG: 'người', MAY_CA_MAY: 'phút' };

export interface ReconRow {
  id: string;
  duAnId: string;
  ngay: string;
  loai: ReconKind;
  doiTuong: string;
  tenDoiTuong: string | null;
  soCamera: number;
  soHeThong: number | null;
  chuaCoSoLieuHeThong: boolean;
  lech: number | null;
  tyLeLechPhanVan: number | null;
  vuotNguong: boolean;
  trangThai: ReconStatus;
  lyDoTuDong: string | null;
  lyDoGiaiThich: string | null;
  soDaDoiSauGiaiThich: boolean;
  nhan: string;
  chiTiet: Record<string, unknown> | null;
  tinhLuc: string;
  /** CAM-3: ngày từ lúc có camera của dự án cần kiểm tra. */
  canKiemTra?: boolean;
}
export interface ReconList {
  duAnId: string;
  nhan: string;
  /** CAM-3: camera của dự án đang cần kiểm tra (bị che, lệch, mờ). */
  cameraCanKiemTra?: ({ id: string; ma: string; ten: string } & NeedsCheck)[];
  ghiChuCanKiemTra?: string | null;
  doiChieu: ReconRow[];
  tongKet: { khop: number; choXem: number; daGiaiThich: number; boQua: number };
}

/** Tỷ lệ lệch (phần vạn) thành chữ phần trăm có một chữ số thập phân; không có thì gạch ngang. */
export function percentText(bp: number | null): string {
  if (bp === null || bp === undefined) return '—';
  return `${(bp / 100).toLocaleString('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: 1 })}%`;
}
/** Số nguyên có dấu cách nghìn kiểu Việt Nam; null (chưa có số liệu hệ thống) hiện gạch ngang. */
export function countText(value: number | null): string {
  return value === null || value === undefined ? '—' : value.toLocaleString('vi-VN');
}
export const reconStatusText = (status: string): string => RECON_STATUS_LABELS[status] ?? status;

/** Chữ giải thích trạng thái một dòng: lý do tự động (chưa có số liệu, camera không phủ hết...) hoặc lý do người kiểm đã ghi. */
export function reconReason(row: Pick<ReconRow, 'trangThai' | 'lyDoTuDong' | 'lyDoGiaiThich'>): string | null {
  if (row.trangThai === 'DA_GIAI_THICH') return row.lyDoGiaiThich;
  return row.lyDoTuDong;
}

/** Khoảng mất tín hiệu và giờ trong chi tiết đối chiếu (máy chủ ghi dưới `matTinHieu`, `theoGio`): đọc an toàn, thiếu thì rỗng. */
export function reconHours(details: Record<string, unknown> | null): { gio: string; soLuot: number }[] {
  const raw = details?.theoGio;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => {
    const o = x as { gio?: unknown; soLuot?: unknown };
    return typeof o.gio === 'string' && typeof o.soLuot === 'number' ? [{ gio: o.gio, soLuot: o.soLuot }] : [];
  });
}

// ----- Cảnh báo an toàn (M24-7b, docs/57 mục 4.5, 6.1; kiểm thử M24 số 10, 12)
// Máy chủ quyết định ai thấy mã ảnh (CAMERA_ANH_XEM) và ai được xác nhận (SU_CO_XU_LY); giao diện chỉ hiện theo cờ máy chủ trả.

export const SAFETY_STATUS_LABELS: Record<string, string> = { CHO_XAC_NHAN: 'Chờ xác nhận', XAC_NHAN: 'Đã xác nhận', BAO_SAI: 'Báo sai' };
export const SAFETY_STATUS_TONE: Record<string, Tone> = { CHO_XAC_NHAN: 'cho', XAC_NHAN: 'dat', BAO_SAI: 'nhap' };
export const SAFETY_OUTCOME_LABELS: Record<string, string> = {
  TAO_TON_TAI: 'Đã tạo tồn tại an toàn',
  SU_CO_SUYT_XAY_RA: 'Đã ghi sự cố suýt xảy ra',
  CHI_GHI_NHAN: 'Chỉ ghi nhận',
  CO_CHAY: 'Đã kiểm tra – có cháy',
};
/** CAM-1 (docs/75): chữ cố định trên màn hình và trong thông báo khói, lửa. */
export const FIRE_DISCLAIMER = 'Cảnh báo sớm bằng hình ảnh, không thay hệ thống báo cháy và phương án PCCC bắt buộc.';
export const FIRE_SEVERITY_LABELS: Record<string, string> = { THAP: 'Thấp', TRUNG_BINH: 'Trung bình', CAO: 'Cao' };
export const FIRE_SEVERITY_TONE: Record<string, Tone> = { THAP: 'tin', TRUNG_BINH: 'cho', CAO: 'loi' };
export const SAFETY_ALERT_KIND_OPTIONS: readonly [string, string][] = [
  ['KHOI_LUA', 'Khói, lửa'],
  ['VAO_VUNG_CAM', 'Vào vùng cấm'],
  ['NGUOI_NGOAI_GIO', 'Người ngoài giờ'],
  ['KHONG_MU', 'Thiếu mũ bảo hộ'],
  ['KHONG_AO_PHAN_QUANG', 'Thiếu áo phản quang'],
];
/** Nhãn ngắn của loại vùng cho dòng cảnh báo (nhãn đầy đủ ở admin-model.ts dùng cho Quản trị). */
const ZONE_SHORT: Record<string, string> = { VUNG_CAM: 'Vùng cấm', VUNG_LAM_VIEC: 'Vùng làm việc', VUNG_BO_QUA: 'Vùng bỏ qua', VACH_CONG: 'Vạch cổng', VUNG_MAY: 'Chỗ máy đứng' };

export interface SafetyAlert {
  id: string;
  loai: string;
  tenLoai: string;
  thoiDiem: string;
  trangThai: string;
  ketQua: string | null;
  tonTaiId: string | null;
  suCoId: string | null;
  doTinCayPhanVan: number | null;
  /** CAM-1: mức độ khói, lửa (THAP, TRUNG_BINH, CAO) và thời gian duy trì (giây). */
  mucDo?: string | null;
  tenMucDo?: string | null;
  soGiayDuyTri?: number | null;
  camera: { id: string; ma: string; ten: string } | null;
  vung: { ten: string; loai: string } | null;
  soLanPhatHien: number;
  soNguoi: number | null;
  moHinh: string | null;
  coAnh: boolean;
  anh: { id: string; tenTep: string }[];
  nguoiXacNhanId?: string | null;
  nguoiXacNhan?: string | null;
  xacNhanLuc: string | null;
  ghiChu: string | null;
  laDeXuatCuaMay: boolean;
}
export interface SafetyAlertList {
  duAnId: string;
  duocXemAnh: boolean;
  duocXacNhan: boolean;
  ghiChuKhoiLua?: string;
  ghiChu: string[];
  dong: SafetyAlert[];
}
export interface FireFalseAlarmCameraRow {
  cameraId: string | null;
  cameraMa: string;
  cameraTen: string;
  choXacNhan: number;
  xacNhan: number;
  baoSai: number;
  tyLeBaoSaiBp: number | null;
}
export interface SafetyAlertStats {
  soNgay: number;
  theoLoai: { loai: string; tenLoai: string; choXacNhan: number; xacNhan: number; baoSai: number; tyLeBaoSaiBp: number | null }[];
  baoNhamTheoCamera?: FireFalseAlarmCameraRow[];
}

/** CAM-1 (docs/75): đưa dòng khói, lửa lên đầu, giữ nguyên thứ tự tương đối của các dòng còn lại. */
export function sortSafetyAlerts(rows: readonly SafetyAlert[]): SafetyAlert[] {
  return [...rows].sort((a, b) => Number(b.loai === 'KHOI_LUA') - Number(a.loai === 'KHOI_LUA'));
}

/** Nhãn mức độ có chữ (không chỉ màu) cho cảnh báo khói, lửa. */
export function fireSeverityText(a: Pick<SafetyAlert, 'mucDo' | 'tenMucDo'>): string | null {
  if (!a.mucDo && !a.tenMucDo) return null;
  const label = a.tenMucDo ?? (a.mucDo ? (FIRE_SEVERITY_LABELS[a.mucDo] ?? a.mucDo) : '');
  return label ? `Mức ${label}` : null;
}

/** Độ tin cậy phần vạn → "87%" (làm tròn xuống cho khỏi nói quá); không có thì "—". */
export function confidenceText(bp: number | null): string {
  return bp === null ? '—' : `${Math.floor(bp / 100)}%`;
}
/** Dòng mô tả nơi phát hiện: "Camera X · Vùng cấm Mép hố móng". */
export function alertPlace(a: Pick<SafetyAlert, 'camera' | 'vung'>): string {
  const cam = a.camera ? `${a.camera.ten} (${a.camera.ma})` : 'Camera không rõ';
  const zone = a.vung ? ` · ${ZONE_SHORT[a.vung.loai] ?? a.vung.loai} ${a.vung.ten}` : '';
  return `${cam}${zone}`;
}
/** Tiêu đề tồn tại gợi ý khi xác nhận (người xác nhận sửa được). Không có danh tính người. */
export function suggestedIssueTitle(a: Pick<SafetyAlert, 'tenLoai' | 'camera' | 'vung'>): string {
  return `Khắc phục: ${a.tenLoai}${a.vung ? ` tại ${a.vung.ten}` : a.camera ? ` (${a.camera.ten})` : ''}`.slice(0, 300);
}
