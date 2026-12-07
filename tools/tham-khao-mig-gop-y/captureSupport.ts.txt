/** Phát hiện chụp/quay màn hình và loại tệp đính kèm — không phụ thuộc Firebase. */

export interface CaptureEnvironment {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  hasGetDisplayMedia: boolean;
}

export const MOBILE_CAPTURE_HINT =
  "Trên điện thoại: dùng chức năng chụp hoặc quay màn hình của máy, rồi bấm 'Chọn tệp' để đính kèm.";

export const FILE_INPUT_ACCEPT =
  'image/*,video/*,.png,.jpg,.jpeg,.webp,.heic,.heif,.mp4,.webm,.mov';

const ALLOWED_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/mov',
]);

const ALLOWED_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif', 'mp4', 'webm', 'mov']);

const EXTENSION_CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};

export function attachmentExtension(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(name || '');
  return match ? match[1].toLowerCase() : '';
}

/** iPhone, iPad, iPod, và iPadOS giả dạng Mac. */
export function isIosOrIpadOs(env: CaptureEnvironment): boolean {
  const ua = env.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  return env.platform === 'MacIntel' && env.maxTouchPoints > 1;
}

function isUnsupportedMobileBrowser(env: CaptureEnvironment): boolean {
  const ua = env.userAgent || '';
  if (/Android/i.test(ua) && /Firefox|OPR\/|Opera Mini|UCBrowser|SamsungBrowser/i.test(ua)) return true;
  if (/webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return true;
  return false;
}

export function canOfferDisplayCapture(env: CaptureEnvironment): boolean {
  if (!env.hasGetDisplayMedia) return false;
  if (isIosOrIpadOs(env)) return false;
  if (isUnsupportedMobileBrowser(env)) return false;
  return true;
}

export function currentCaptureEnvironment(): CaptureEnvironment {
  if (typeof navigator === 'undefined') {
    return { userAgent: '', platform: '', maxTouchPoints: 0, hasGetDisplayMedia: false };
  }
  const media = navigator.mediaDevices;
  return {
    userAgent: navigator.userAgent || '',
    platform: navigator.platform || '',
    maxTouchPoints: navigator.maxTouchPoints || 0,
    hasGetDisplayMedia: typeof media?.getDisplayMedia === 'function',
  };
}

function errorName(error: unknown): string {
  if (!error || typeof error !== 'object' || !('name' in error)) return '';
  return String((error as { name?: unknown }).name || '');
}

/**
 * null = người dùng hủy, không hiện lỗi.
 * Không bao giờ trả nguyên câu tiếng Anh của trình duyệt.
 */
export function mapCaptureError(error: unknown): string | null {
  const name = errorName(error);
  if (name === 'AbortError') return null;
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Bạn đã từ chối hoặc trình duyệt không cho phép chụp/quay màn hình.';
  }
  if (name === 'NotSupportedError' || name === 'NotFoundError' || name === 'SecurityError') {
    return 'Trình duyệt này không hỗ trợ chụp hoặc quay màn hình. Hãy dùng chức năng của máy rồi đính kèm tệp.';
  }
  return 'Không chụp hoặc quay được màn hình. Hãy thử lại hoặc đính kèm tệp từ máy.';
}

export function isAllowedSupportFile(file: { name?: string; type?: string }): boolean {
  const type = (file.type || '').toLowerCase().split(';')[0].trim();
  if (ALLOWED_TYPES.has(type)) return true;
  return ALLOWED_EXTENSIONS.has(attachmentExtension(file.name || ''));
}

/** Content-Type gửi lên Storage. HEIC giữ nguyên nếu trình duyệt không giải mã được. */
export function contentTypeForUpload(file: { name?: string; type?: string }): string {
  const type = (file.type || '').toLowerCase().split(';')[0].trim();
  if (type === 'image/jpg' || type === 'image/pjpeg') return 'image/jpeg';
  if (type === 'video/mov') return 'video/quicktime';
  if (type && type !== 'application/octet-stream') return type;
  return EXTENSION_CONTENT_TYPES[attachmentExtension(file.name || '')] || 'application/octet-stream';
}
