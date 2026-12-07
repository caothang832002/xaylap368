// M33-1 (docs/68 mục 6): phần thuần của màn Góp ý — nhãn, kiểu dữ liệu, phát hiện máy chụp/quay màn hình được, kiểm tệp trước khi gửi.
// Lấy từ phần mềm MIG (src/support/model.ts, captureSupport.ts; cùng chủ dự án). Máy chủ vẫn kiểm lại tệp (feedback-rules.ts).

export type FeedbackKind = 'LOI' | 'HOI' | 'DE_XUAT' | 'DU_LIEU';
export type FeedbackStatus = 'MOI' | 'DA_TIEP_NHAN' | 'DANG_XU_LY' | 'CHO_XAC_NHAN' | 'DA_DONG' | 'MO_LAI';
export type Impact = 'MINH_TOI' | 'CA_BO_PHAN' | 'NHIEU_BO_PHAN';

export const KIND_OPTIONS: { value: FeedbackKind; label: string; hint: string }[] = [
  { value: 'LOI', label: 'Báo lỗi', hint: 'Phần mềm chạy sai, báo lỗi, không lưu được' },
  { value: 'HOI', label: 'Hỏi cách dùng', hint: 'Không biết làm việc này ở đâu, bấm gì' },
  { value: 'DE_XUAT', label: 'Đề xuất', hint: 'Muốn thêm hoặc đổi cách làm cho tiện hơn' },
  { value: 'DU_LIEU', label: 'Dữ liệu sai', hint: 'Số liệu, tên, ngày bị sai cần chỉnh' },
];

export const KIND_LABELS: Record<FeedbackKind, string> = {
  LOI: 'Báo lỗi',
  HOI: 'Hỏi cách dùng',
  DE_XUAT: 'Đề xuất',
  DU_LIEU: 'Dữ liệu sai',
};

export const STATUS_LABELS: Record<FeedbackStatus, string> = {
  MOI: 'Mới',
  DA_TIEP_NHAN: 'Đã tiếp nhận',
  DANG_XU_LY: 'Đang xử lý',
  CHO_XAC_NHAN: 'Chờ bạn xác nhận',
  DA_DONG: 'Đã đóng',
  MO_LAI: 'Mở lại',
};

/** Nhãn trạng thái phía đội hỗ trợ: "Chờ người gửi xác nhận" thay cho "Chờ bạn xác nhận". */
export function statusLabel(status: FeedbackStatus, handler: boolean): string {
  if (handler && status === 'CHO_XAC_NHAN') return 'Chờ người gửi xác nhận';
  return STATUS_LABELS[status] ?? status;
}

export function statusTone(status: FeedbackStatus): 'tin' | 'cho' | 'dat' | 'loi' | 'nhap' {
  if (status === 'MOI' || status === 'MO_LAI') return 'loi';
  if (status === 'CHO_XAC_NHAN') return 'cho';
  if (status === 'DA_DONG') return 'dat';
  return 'tin';
}

export const IMPACT_OPTIONS: { value: Impact; label: string }[] = [
  { value: 'MINH_TOI', label: 'Chỉ mình tôi' },
  { value: 'CA_BO_PHAN', label: 'Cả bộ phận, cả đội' },
  { value: 'NHIEU_BO_PHAN', label: 'Nhiều bộ phận hoặc cả công ty' },
];

export const HANDLER_STATUSES: FeedbackStatus[] = ['DA_TIEP_NHAN', 'DANG_XU_LY', 'CHO_XAC_NHAN', 'DA_DONG', 'MO_LAI'];

export interface FeedbackSummary {
  id: string;
  ma: string;
  loai: FeedbackKind;
  tieuDe: string;
  trangThai: FeedbackStatus;
  mucUuTien: 'P1' | 'P2' | 'P3' | 'P4';
  anhHuong: Impact | null;
  coCachKhac: boolean | null;
  phienBanSua: string | null;
  soLanMoLai: number;
  haiLong: number | null;
  chuaDoc: boolean;
  hanTraLoi: string | null;
  hanSua: string | null;
  traLoiDauLuc: string | null;
  tinCuoiLuc: string;
  taoLuc: string;
  nguoiGui?: string;
}

export interface FeedbackFile {
  id: string;
  ten: string;
  loai: string;
  kichThuoc: number;
}

export interface FeedbackMessage {
  id: string;
  noiDung: string;
  tuDoiHoTro: boolean;
  noiBo: boolean;
  nguoiViet: string;
  luc: string;
  tep: FeedbackFile[];
}

export interface FeedbackDetail extends FeedbackSummary {
  noiDung: string;
  nguoiGui: string;
  laNguoiGui: boolean;
  xuLy: boolean;
  tep: FeedbackFile[];
  tin: FeedbackMessage[];
  trang?: string | null;
  duongDan?: string | null;
  trinhDuyet?: string | null;
  manHinh?: string | null;
  phienBan?: string | null;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Chụp, quay màn hình (MIG captureSupport.ts).

export interface CaptureEnvironment {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  hasGetDisplayMedia: boolean;
}

export const MOBILE_CAPTURE_HINT = 'Trên điện thoại: chụp hoặc quay màn hình bằng chức năng của máy, rồi bấm "Chọn ảnh, tệp" để đính kèm.';

export const FILE_INPUT_ACCEPT = 'image/*,video/*,.png,.jpg,.jpeg,.webp,.heic,.heif,.mp4,.webm,.mov,.pdf,.docx,.xlsx,.txt,.csv';

export const MAX_FILES = 5;
export const MAX_FILE_MB = 30;

const ALLOWED_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif', 'mp4', 'webm', 'mov', 'pdf', 'docx', 'xlsx', 'txt', 'csv']);

export function extensionOf(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(name || '');
  return match ? match[1].toLowerCase() : '';
}

/** iPhone, iPad, iPod và iPadOS giả làm Mac: trình duyệt không cho chụp màn hình từ trang web. */
export function isIosOrIpadOs(env: CaptureEnvironment): boolean {
  if (/iPad|iPhone|iPod/i.test(env.userAgent || '')) return true;
  return env.platform === 'MacIntel' && env.maxTouchPoints > 1;
}

function isUnsupportedMobileBrowser(env: CaptureEnvironment): boolean {
  const ua = env.userAgent || '';
  if (/Android/i.test(ua)) return true;
  return /webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua);
}

/** Chỉ hiện nút Chụp, Quay màn hình khi trình duyệt máy tính hỗ trợ; điện thoại thì hướng dẫn dùng chức năng của máy. */
export function canOfferDisplayCapture(env: CaptureEnvironment): boolean {
  if (!env.hasGetDisplayMedia) return false;
  if (isIosOrIpadOs(env)) return false;
  if (isUnsupportedMobileBrowser(env)) return false;
  return true;
}

export function currentCaptureEnvironment(): CaptureEnvironment {
  if (typeof navigator === 'undefined') return { userAgent: '', platform: '', maxTouchPoints: 0, hasGetDisplayMedia: false };
  return {
    userAgent: navigator.userAgent || '',
    platform: navigator.platform || '',
    maxTouchPoints: navigator.maxTouchPoints || 0,
    hasGetDisplayMedia: typeof navigator.mediaDevices?.getDisplayMedia === 'function',
  };
}

/** null = người dùng tự hủy, không báo lỗi. Không bao giờ hiện nguyên câu tiếng Anh của trình duyệt. */
export function mapCaptureError(error: unknown): string | null {
  const name = error && typeof error === 'object' && 'name' in error ? String((error as { name?: unknown }).name ?? '') : '';
  if (name === 'AbortError') return null;
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return 'Bạn đã từ chối hoặc trình duyệt không cho phép chụp, quay màn hình.';
  if (name === 'NotSupportedError' || name === 'NotFoundError' || name === 'SecurityError') {
    return 'Trình duyệt này không chụp, quay màn hình được. Hãy chụp bằng chức năng của máy rồi đính kèm tệp.';
  }
  return 'Không chụp hoặc quay được màn hình. Hãy thử lại hoặc đính kèm tệp từ máy.';
}

/** Lỗi của tệp chọn từ máy (null = nhận). Máy chủ kiểm lại chữ ký đầu tệp. */
export function fileProblem(file: { name: string; size: number }): string | null {
  if (!ALLOWED_EXTENSIONS.has(extensionOf(file.name))) return `${file.name}: chỉ nhận ảnh, video, PDF, Word, Excel hoặc tệp chữ.`;
  if (file.size > MAX_FILE_MB * 1024 * 1024) return `${file.name}: mỗi tệp tối đa ${MAX_FILE_MB} MB.`;
  if (file.size === 0) return `${file.name}: tệp rỗng.`;
  return null;
}

/** Ngữ cảnh máy tự ghi khi gửi (người dùng không phải nhập): trang đang mở, địa chỉ, trình duyệt, cỡ màn hình. */
export function captureContext(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const hash = window.location.hash.replace(/^#\/?/, '');
  return {
    trang: hash.split('?')[0].slice(0, 300),
    duongDan: window.location.href.slice(0, 1000),
    trinhDuyet: (navigator.userAgent || '').slice(0, 500),
    manHinh: `${window.innerWidth}x${window.innerHeight}`,
  };
}

/** Nhãn hạn trả lời cho người gửi: "trước 10:30 thứ Hai 07/12". */
export function dueText(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const fmt = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', weekday: 'long', day: '2-digit', month: '2-digit' });
  return fmt.format(d);
}

export function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}
