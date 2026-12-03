// M24-6 (docs/57 mục 6.1, 6.3): kiểu dữ liệu, nhãn và các hàm thuần của màn hình Camera (Tổng quan, Ảnh tiến độ).
// Giao diện KHÔNG tự tính số liệu: KPI, đếm xe theo giờ, ảnh nào đúng mốc giờ đều do máy chủ trả về; ở đây chỉ định dạng,
// dựng điểm vẽ biểu đồ và chạy vòng trình chiếu. Camera không nhận diện khuôn mặt; ảnh chỉ là tham khảo.
import type { Tone } from '../components/ui';

export const CAMERA_TABS = [
  ['tong-quan', 'Tổng quan'],
  ['anh-tien-do', 'Ảnh tiến độ'],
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
}
export interface HourCount {
  gio: number;
  vao: number;
  ra: number;
}
export interface CameraOverview {
  duAnId: string;
  ngay: string;
  kpi: { cameraHoatDong: number; cameraTong: number; matTinHieu: number; canhBaoChoXacNhan: number; doiChieuChoXem: number };
  camera: CameraRow[];
  demXeTheoGio: HourCount[];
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
