// M24-8 (docs/57 mục 3.1, 4.9, 6.2; PL-17, PL-18, PL-44, PL-70 — CHUA-DOI-CHIEU): kiểu dữ liệu và hàm thuần của Quản trị → Camera.
// Tọa độ vùng chuẩn hóa 0–1 trên ảnh mẫu (máy chủ kiểm lại). Tỷ lệ, độ tin cậy lưu phần vạn số nguyên (10000 = 100%).
// Giao diện không tự quyết quyền hay số liệu: máy chủ kiểm và tính; ở đây chỉ dựng tham số, định dạng, vẽ.
import type { NeedsCheck } from './model';

export const CAMERA_ADMIN_SECTIONS = [
  ['may-phan-tich', 'Máy phân tích'],
  ['camera', 'Camera'],
  ['vung', 'Vùng'],
  ['lich-chup', 'Lịch chụp'],
  ['nguong', 'Ngưỡng và thời hạn lưu'],
  ['phap-ly', 'Pháp lý dự án'],
  ['do-chinh-xac', 'Độ chính xác'],
] as const;
export type CameraAdminSection = (typeof CAMERA_ADMIN_SECTIONS)[number][0];

export const ANALYZER_STATUS_LABELS: Record<string, string> = { HOAT_DONG: 'Hoạt động', MAT_KET_NOI: 'Mất kết nối', TAM_TAT: 'Tạm tắt', THU_HOI: 'Đã thu hồi' };
export const ANALYZER_STATUS_TONE: Record<string, 'dat' | 'loi' | 'nhap' | 'cho'> = { HOAT_DONG: 'dat', MAT_KET_NOI: 'loi', TAM_TAT: 'nhap', THU_HOI: 'nhap' };

export const ZONE_KIND_LABELS: Record<ZoneKind, string> = {
  VUNG_CAM: 'Vùng cấm',
  VUNG_LAM_VIEC: 'Vùng làm việc (đếm người)',
  VUNG_MAY: 'Chỗ máy đứng',
  VACH_CONG: 'Vạch cổng (đếm xe vào/ra)',
  VUNG_BO_QUA: 'Vùng bỏ qua (đường công cộng, nhà dân)',
};
export const ZONE_KIND_CLASS: Record<ZoneKind, string> = {
  VUNG_CAM: 'camz-cam', VUNG_LAM_VIEC: 'camz-lam-viec', VUNG_MAY: 'camz-may', VACH_CONG: 'camz-vach', VUNG_BO_QUA: 'camz-bo-qua',
};
export type ZoneKind = 'VUNG_CAM' | 'VUNG_LAM_VIEC' | 'VUNG_MAY' | 'VACH_CONG' | 'VUNG_BO_QUA';
export const ZONE_KINDS = Object.keys(ZONE_KIND_LABELS) as ZoneKind[];
export const ZONE_STATUS_LABELS: Record<string, string> = { HIEN_HANH: 'Hiện hành', DA_THAY: 'Đã thay bằng bản mới', NGUNG: 'Đã ngừng' };

export const VEHICLE_LABELS: Record<string, string> = { XE_TAI_BEN: 'Xe tải – xe ben', XE_BON_BE_TONG: 'Xe bồn bê tông', XE_CON: 'Xe con', XE_MAY: 'Xe máy', KHAC: 'Khác' };
export const VEHICLE_TYPES = Object.keys(VEHICLE_LABELS);
export const SAFETY_KIND_LABELS: Record<string, string> = { KHONG_MU: 'Thiếu mũ bảo hộ', KHONG_AO_PHAN_QUANG: 'Thiếu áo phản quang', VAO_VUNG_CAM: 'Vào vùng cấm', NGUOI_NGOAI_GIO: 'Người ngoài giờ', KHOI_LUA: 'Khói, lửa' };
/** Thứ trong tuần theo máy chủ: 1 = thứ hai … 7 = chủ nhật. */
export const WEEKDAY_LABELS: [number, string][] = [[1, 'Thứ hai'], [2, 'Thứ ba'], [3, 'Thứ tư'], [4, 'Thứ năm'], [5, 'Thứ sáu'], [6, 'Thứ bảy'], [7, 'Chủ nhật']];

export interface AnalyzerView {
  id: string;
  ma: string;
  ten: string;
  noiDat: string;
  trangThai: string;
  khoaBatDau: string;
  doiKhoaLuc: string;
  nhipGanNhat: string | null;
  phienBanGoi: string | null;
  ghiChu: string | null;
}
export interface AnalyzerSecret extends AnalyzerView {
  biMat: string;
  luuY: string;
}
export interface PeriodView {
  id: string;
  cameraId: string;
  duAnId: string;
  tuNgay: string;
  denNgay: string | null;
}
export interface AdminCamera {
  id: string;
  ma: string;
  ten: string;
  mayPhanTichId: string;
  soKenh: number;
  viTri: string | null;
  mucDich: string[];
  anhMauId: string | null;
  phuToanBoKhuLamViec: boolean;
  trangThai: string;
  coTinHieuGanNhat: string | null;
  duAnHienTaiId: string | null;
  thoiKy: PeriodView[];
  /** CAM-3: camera bị che, lệch, mờ đang cần kiểm tra; null = bình thường. */
  canKiemTra?: NeedsCheck | null;
}
export interface Point {
  x: number;
  y: number;
}
export interface ZoneView {
  id: string;
  vungKhoa: string;
  phienBan: number;
  cameraId: string;
  ten: string;
  loai: ZoneKind;
  hinhHoc: { diem: Point[]; chieuVao?: 'TRAI' | 'PHAI' };
  mayId: string | null;
  loaiMay: string | null;
  loaiXe: string[];
  khungGio: string[];
  trangThai: string;
}
export interface ScheduleView {
  cameraId: string;
  gio: string[];
  thu: number[];
  goiYNhatKy: boolean;
  macDinh: boolean;
}
export interface LegalWarning {
  ma: string;
  muc: string;
  noiDung: string;
}
export interface ProjectLegal {
  duAn: { id: string; ma: string; ten: string };
  soCameraDangDung: number;
  hoSoId: string | null;
  ngayDanhGiaTacDong: string | null;
  soTepDanhGia: number;
  ngayThongBao: string | null;
  quyChe: string | null;
  soTepQuyChe: number;
  daCoBienBao: boolean;
  xacNhanBienBaoLuc: string | null;
  ghiChu: string | null;
  canhBao: LegalWarning[];
}
export interface AccuracyRow {
  cameraId: string;
  cameraMa: string | null;
  cameraTen: string | null;
  loai: string;
  moHinh: string;
  soCanhBao: number;
  soLanPhatHien: number;
  doTinCayTrungBinhBp: number | null;
  daChuyenM23: number;
  soBaoSai: number | null;
  tyLeBaoSaiBp: number | null;
}
export interface AccuracyReport {
  tuNgay: string | null;
  denNgay: string | null;
  dong: AccuracyRow[];
  ghiChu: string[];
}

// ---------------------------------------------------------------- Vẽ vùng

const round4 = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 10_000) / 10_000;

/** Điểm bấm trên khung ảnh (tọa độ màn hình) → tọa độ chuẩn hóa 0–1, làm tròn 4 chữ số, kẹp trong khung. */
export function normalizePoint(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }): Point | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  return { x: round4((clientX - rect.left) / rect.width), y: round4((clientY - rect.top) / rect.height) };
}

/** Thêm điểm khi vẽ: vạch cổng tối đa 2 điểm (điểm thứ ba thay điểm thứ hai); đa giác tối đa 100 điểm. */
export function addPoint(points: readonly Point[], p: Point, kind: ZoneKind): Point[] {
  if (kind === 'VACH_CONG') return points.length < 2 ? [...points, p] : [points[0]!, p];
  return points.length >= 100 ? [...points] : [...points, p];
}

/** Chuỗi điểm cho thuộc tính `points` của SVG trên khung 1000 × 1000. */
export const svgPoints = (points: readonly Point[]): string => points.map((p) => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`).join(' ');

/**
 * Mũi tên chiều "vào" của vạch cổng: vuông góc với vạch, từ trung điểm, về phía TRAI hoặc PHAI khi nhìn theo hướng vẽ từ điểm 1 sang điểm 2
 * (trục y của ảnh hướng xuống). Trả tọa độ khung 1000 × 1000; vạch suy biến (hai điểm trùng) thì null.
 */
export function gateArrow(a: Point, b: Point, side: 'TRAI' | 'PHAI', length = 80): { x1: number; y1: number; x2: number; y2: number } | null {
  const dx = (b.x - a.x) * 1000;
  const dy = (b.y - a.y) * 1000;
  const len = Math.hypot(dx, dy);
  if (len < 1) return null;
  // Bên trái của hướng (dx, dy) trên màn hình (y xuống) là (dy, −dx).
  const sign = side === 'TRAI' ? 1 : -1;
  const nx = (sign * dy) / len;
  const ny = (sign * -dx) / len;
  const mx = ((a.x + b.x) / 2) * 1000;
  const my = ((a.y + b.y) / 2) * 1000;
  return { x1: Math.round(mx), y1: Math.round(my), x2: Math.round(mx + nx * length), y2: Math.round(my + ny * length) };
}

/** Kiểm hình vẽ trước khi gửi (máy chủ kiểm lại). */
export function zoneErrors(kind: ZoneKind, name: string, points: readonly Point[], side: 'TRAI' | 'PHAI' | ''): string[] {
  const errors: string[] = [];
  if (!name.trim()) errors.push('Cần đặt tên vùng.');
  if (kind === 'VACH_CONG') {
    if (points.length !== 2) errors.push('Vạch cổng là đoạn thẳng: bấm đúng 2 điểm.');
    if (!side) errors.push('Chọn phía "vào" của vạch cổng.');
  } else if (points.length < 3) {
    errors.push('Vùng là đa giác: bấm ít nhất 3 điểm.');
  }
  return errors;
}

/** Khung giờ áp dụng "06:00-18:00, 19:00-22:00" → danh sách; trả lỗi khi sai dạng. */
export function parseWindows(text: string): { value: string[]; error: string | null } {
  const list = text.split(/[,;\n]/).map((s) => s.trim().replace(/\s*[–-]\s*/, '-')).filter(Boolean);
  const bad = list.find((w) => !/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(w));
  return bad ? { value: [], error: `Khung giờ "${bad}" phải có dạng HH:MM-HH:MM.` } : { value: [...new Set(list)], error: null };
}

/** Giờ chụp "7:00, 11:00, 16:00" → ["07:00", "11:00", "16:00"] (sắp tăng, bỏ trùng); sai dạng trả lỗi. */
export function parseClockList(text: string): { value: string[]; error: string | null } {
  const out: string[] = [];
  for (const raw of text.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(raw);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return { value: [], error: `Giờ "${raw}" phải có dạng HH:MM.` };
    out.push(`${m[1]!.padStart(2, '0')}:${m[2]}`);
  }
  if (!out.length) return { value: [], error: 'Cần ít nhất một giờ chụp.' };
  return { value: [...new Set(out)].sort(), error: null };
}

// ---------------------------------------------------------------- Ngưỡng (cấu hình `camera`)

export type FieldKind = 'so' | 'phanTram' | 'gio';
/** Các ô ngưỡng hiện trên màn hình: đường dẫn trong cấu hình, nhãn, kiểu. Ô khác của cấu hình giữ nguyên khi lưu. */
export const THRESHOLD_FIELDS: { path: string; label: string; kind: FieldKind; nhom: string }[] = [
  { path: 'doTinCayToiThieuBp.KHONG_MU', label: 'Độ tin cậy tối thiểu — thiếu mũ (%)', kind: 'phanTram', nhom: 'Cảnh báo an toàn' },
  { path: 'doTinCayToiThieuBp.KHONG_AO_PHAN_QUANG', label: 'Độ tin cậy tối thiểu — thiếu áo phản quang (%)', kind: 'phanTram', nhom: 'Cảnh báo an toàn' },
  { path: 'doTinCayToiThieuBp.VAO_VUNG_CAM', label: 'Độ tin cậy tối thiểu — vào vùng cấm (%)', kind: 'phanTram', nhom: 'Cảnh báo an toàn' },
  { path: 'doTinCayToiThieuBp.NGUOI_NGOAI_GIO', label: 'Độ tin cậy tối thiểu — người ngoài giờ (%)', kind: 'phanTram', nhom: 'Cảnh báo an toàn' },
  { path: 'cuaSoGopPhut', label: 'Gộp cảnh báo trùng trong (phút)', kind: 'so', nhom: 'Cảnh báo an toàn' },
  { path: 'gioLamViec.tu', label: 'Giờ làm việc từ', kind: 'gio', nhom: 'Giờ làm việc' },
  { path: 'gioLamViec.den', label: 'Giờ làm việc đến', kind: 'gio', nhom: 'Giờ làm việc' },
  { path: 'nguongLechXe.luot', label: 'Lệch xe từ (lượt)', kind: 'so', nhom: 'Ngưỡng đối chiếu (phải vượt cả hai)' },
  { path: 'nguongLechXe.tyLeBp', label: 'và lệch xe từ (%)', kind: 'phanTram', nhom: 'Ngưỡng đối chiếu (phải vượt cả hai)' },
  { path: 'nguongLechNguoi.nguoi', label: 'Lệch người từ (người)', kind: 'so', nhom: 'Ngưỡng đối chiếu (phải vượt cả hai)' },
  { path: 'nguongLechNguoi.tyLeBp', label: 'và lệch người từ (%)', kind: 'phanTram', nhom: 'Ngưỡng đối chiếu (phải vượt cả hai)' },
  { path: 'nguongLechGioMay.phut', label: 'Lệch giờ máy từ (phút)', kind: 'so', nhom: 'Ngưỡng đối chiếu (phải vượt cả hai)' },
  { path: 'nguongLechGioMay.tyLeBp', label: 'và lệch giờ máy từ (%)', kind: 'phanTram', nhom: 'Ngưỡng đối chiếu (phải vượt cả hai)' },
  { path: 'matNhipPhut', label: 'Máy phân tích mất nhịp quá (phút) thì coi là mất kết nối', kind: 'so', nhom: 'Nhịp và tín hiệu' },
  { path: 'matTinHieuGio', label: 'Camera không có sự kiện, ảnh quá (giờ) trong giờ làm việc thì nhắc', kind: 'so', nhom: 'Nhịp và tín hiệu' },
  { path: 'thoiHanLuu.suKienThoNgay', label: 'Giữ sự kiện thô (ngày)', kind: 'so', nhom: 'Thời hạn lưu' },
  { path: 'thoiHanLuu.anhCanhBaoChuaXacNhanNgay', label: 'Giữ ảnh cảnh báo chưa xác nhận hoặc báo sai (ngày)', kind: 'so', nhom: 'Thời hạn lưu' },
  { path: 'thoiHanLuu.anhTienDoThang', label: 'Giữ ảnh tiến độ không vào nhật ký (tháng)', kind: 'so', nhom: 'Thời hạn lưu' },
  { path: 'anhMinhChungCanhDaiToiDa', label: 'Cạnh dài tối đa của ảnh minh chứng (px)', kind: 'so', nhom: 'Thời hạn lưu' },
];

export function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj);
}

/** Gán giá trị theo đường dẫn, trả bản sao mới (không sửa đối tượng cũ). */
export function setPath<T>(obj: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split('.');
  const base = (obj && typeof obj === 'object' ? obj : {}) as Record<string, unknown>;
  return { ...base, [head!]: rest.length ? setPath(base[head!], rest.join('.'), value) : value } as T;
}

/** Phần vạn → chữ phần trăm ("60", "62,5"). */
export function bpToPercentText(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = String(Math.abs(bp % 100)).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${whole},${frac}` : String(whole);
}

/** Chữ phần trăm → phần vạn số nguyên; sai dạng hoặc quá 100% thì null. */
export function percentTextToBp(text: string): number | null {
  const m = /^\s*(\d{1,3})(?:[.,](\d{1,2}))?\s*%?\s*$/.exec(text);
  if (!m) return null;
  const v = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
  return v > 10_000 ? null : v;
}

/** Chữ trên ô → giá trị theo kiểu; sai dạng thì lỗi tiếng Việt. */
export function parseField(kind: FieldKind, text: string, label: string): { value: number | string | null; error: string | null } {
  if (kind === 'phanTram') {
    const v = percentTextToBp(text);
    return v === null ? { value: null, error: `${label}: nhập phần trăm từ 0 đến 100.` } : { value: v, error: null };
  }
  if (kind === 'gio') return /^([01]\d|2[0-3]):[0-5]\d$/.test(text.trim()) ? { value: text.trim(), error: null } : { value: null, error: `${label}: giờ phải có dạng HH:MM.` };
  return /^\s*\d+\s*$/.test(text) ? { value: Number(text.trim()), error: null } : { value: null, error: `${label}: nhập số nguyên không âm.` };
}

export const fieldText = (kind: FieldKind, value: unknown): string => (kind === 'phanTram' ? bpToPercentText(Number(value ?? 0)) : String(value ?? ''));

/** Thời điểm nhịp gần nhất → "hh:mm dd/mm/yyyy (… phút trước)" theo giờ Việt Nam. */
export function heartbeatText(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'Chưa có nhịp';
  const at = new Date(iso);
  const minutes = Math.max(0, Math.floor((now.getTime() - at.getTime()) / 60_000));
  const local = new Date(at.getTime() + 7 * 3600_000).toISOString();
  const text = `${local.slice(11, 16)} ${local.slice(8, 10)}/${local.slice(5, 7)}/${local.slice(0, 4)}`;
  const ago = minutes < 60 ? `${minutes} phút trước` : minutes < 2880 ? `${Math.floor(minutes / 60)} giờ trước` : `${Math.floor(minutes / 1440)} ngày trước`;
  return `${text} (${ago})`;
}
