// GY-0004 (phiếu góp ý 18/12/2026): mở một việc ở Điều hành rồi quay lại phải về đúng chỗ đang xem trong danh sách, không làm lại từ đầu.
// Ghi nhớ trong thẻ trình duyệt đang mở (sessionStorage): dự án đang lọc, đã mở hết danh sách chưa, việc vừa mở. Không ghi nội dung việc, số tiền.
export interface CommandReturnPoint {
  duAnId: string;
  /** Đang mở hết danh sách (bấm "Xem thêm"). */
  all: boolean;
  /** Khóa của việc vừa mở. */
  khoa: string;
}

const KEY = 'xaylap368.dieu-hanh-quay-lai';

export function saveReturnPoint(point: CommandReturnPoint): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(point));
  } catch {
    // Trình duyệt chặn lưu trữ: chỉ mất phần ghi nhớ chỗ đang xem.
  }
}

export function readReturnPoint(): CommandReturnPoint | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<CommandReturnPoint> | null;
    if (!raw || typeof raw.khoa !== 'string' || typeof raw.duAnId !== 'string') return null;
    return { duAnId: raw.duAnId, all: raw.all === true, khoa: raw.khoa };
  } catch {
    return null;
  }
}

export function clearReturnPoint(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Như trên.
  }
}

/** Mã phần tử của thẻ việc trên trang, để cuộn tới. */
export function attentionElementId(khoa: string): string {
  return `viec-dieu-hanh-${khoa}`;
}

const SETTLE_MS = 3000;

/**
 * Cuộn tới thẻ việc và giữ thẻ đó trong tầm nhìn khi các khối phía trên còn đang tải (làm trang dài thêm), tối đa 3 giây; người dùng
 * chạm, cuộn, gõ phím thì thôi ngay. Trả về hàm dừng.
 */
export function scrollToAttention(khoa: string): () => void {
  const target = document.getElementById(attentionElementId(khoa));
  if (!target) return () => undefined;
  const scroll = () => target.scrollIntoView?.({ block: 'center' });
  scroll();
  target.focus?.({ preventScroll: true });
  if (typeof ResizeObserver === 'undefined') return () => undefined;
  const observer = new ResizeObserver(scroll);
  observer.observe(document.body);
  const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
  const stop = () => {
    observer.disconnect();
    window.clearTimeout(timer);
    events.forEach((name) => window.removeEventListener(name, stop));
  };
  const timer = window.setTimeout(stop, SETTLE_MS);
  events.forEach((name) => window.addEventListener(name, stop, { passive: true }));
  return stop;
}
