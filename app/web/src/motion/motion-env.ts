// GD-23b: điều kiện bật hiệu ứng chuyển động (anh Thắng 17/12 duyệt bản mẫu giao diện có chuyển động).
// Một lớp duy nhất trên <html> quyết định: chỉ khi có lớp `co-hieu-ung` thì CSS và các thành phần mới chạy hiệu ứng.
// Không có lớp (kiểm thử tự động, trình đọc màn hình, người dùng tắt chuyển động) thì mọi thứ hiện ngay giá trị cuối.

/** Lớp trên <html> khi ĐƯỢC chạy hiệu ứng. */
export const MOTION_CLASS = 'co-hieu-ung';

/** Tham số địa chỉ ép bật (=1) hoặc ép tắt (=0) hiệu ứng, ví dụ để quay video demo khi đang chạy trình duyệt tự động. */
export const MOTION_PARAM = 'hieu-ung';

export interface MotionEnv {
  /** Phần `?...` của địa chỉ (location.search). */
  search?: string;
  /** Phần `#...` của địa chỉ — ứng dụng định tuyến bằng dấu #, tham số có thể nằm sau `?` trong phần này. */
  hash?: string;
  /** navigator.webdriver: true khi trình duyệt do Playwright/Selenium điều khiển. */
  webdriver?: boolean;
  /** navigator.userAgent (jsdom tự ghi "jsdom"). */
  userAgent?: string;
  /** window.matchMedia; không có (jsdom) thì coi như không chạy hiệu ứng. */
  matchMedia?: ((query: string) => { matches: boolean }) | null;
}

function paramOf(env: MotionEnv): string | null {
  const fromSearch = new URLSearchParams(env.search ?? '').get(MOTION_PARAM);
  if (fromSearch !== null) return fromSearch;
  const hash = env.hash ?? '';
  const q = hash.indexOf('?');
  return q >= 0 ? new URLSearchParams(hash.slice(q + 1)).get(MOTION_PARAM) : null;
}

/**
 * Có được chạy hiệu ứng không. Thứ tự: tham số địa chỉ (?hieu-ung=1 bật, =0 tắt) thắng mọi điều kiện;
 * sau đó tắt khi trình duyệt tự động (webdriver), khi chạy trong jsdom / không có matchMedia, khi người dùng chọn giảm chuyển động.
 */
export function motionAllowed(env: MotionEnv): boolean {
  const param = paramOf(env);
  if (param === '1') return true;
  if (param === '0') return false;
  if (env.webdriver === true) return false;
  if (/jsdom/i.test(env.userAgent ?? '')) return false;
  if (typeof env.matchMedia !== 'function') return false;
  try {
    return !env.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** Đọc môi trường của trình duyệt hiện tại. */
export function currentMotionEnv(): MotionEnv {
  if (typeof window === 'undefined') return {};
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  return {
    search: window.location?.search ?? '',
    hash: window.location?.hash ?? '',
    webdriver: nav?.webdriver === true,
    userAgent: nav?.userAgent ?? '',
    matchMedia: typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null,
  };
}

/** Gọi một lần trong main.tsx trước khi vẽ: thêm hoặc bỏ lớp `co-hieu-ung` trên <html>. */
export function applyMotionClass(env: MotionEnv = currentMotionEnv()): boolean {
  const on = motionAllowed(env);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.toggle(MOTION_CLASS, on);
    // Ép bật bằng ?hieu-ung=1 (quay video demo): giữ hiệu ứng cả khi máy đặt giảm chuyển động (xem motion.css).
    root.toggleAttribute('data-hieu-ung-ep', on && paramOf(env) === '1');
  }
  return on;
}

/** Hiệu ứng có đang bật không (đọc lớp trên <html>; bài kiểm thử không chạy main.tsx nên luôn tắt). */
export function motionOn(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains(MOTION_CLASS);
}
