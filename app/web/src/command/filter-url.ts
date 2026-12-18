// GD-25c (góp ý GY-0004, 18/12/2026): mở một việc trong "Việc cần xử lý" rồi bấm Quay lại thì Điều hành phải còn nguyên như lúc rời đi.
// Bộ lọc dự án và trạng thái "Xem thêm" nằm trên địa chỉ trang (#/dieu-hanh?duAn=…&xemHet=1), ghi bằng replaceState nên không thêm
// bước Quay lại. Vị trí cuộn nhớ trong sessionStorage khi bấm một đường dẫn trong danh sách, khôi phục một lần khi danh sách tải xong.

export interface CommandFilters {
  duAnId: string;
  all: boolean;
}

const ID = /^[0-9A-Za-z_-]{1,64}$/;
const SCROLL_KEY = 'xaylap368.dieu-hanh.vi-tri-cuon';

/** Đọc bộ lọc từ phần `?…` của địa chỉ (giá trị lạ thì bỏ qua). */
export function readCommandFilters(hash: string): CommandFilters {
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  const params = new URLSearchParams(query);
  const duAnId = params.get('duAn') ?? '';
  return { duAnId: ID.test(duAnId) ? duAnId : '', all: params.get('xemHet') === '1' };
}

/** Chuỗi `#/dieu-hanh[?…]` của bộ lọc. */
export function commandHash(f: CommandFilters): string {
  const params = new URLSearchParams([...(f.duAnId ? [['duAn', f.duAnId]] : []), ...(f.all ? [['xemHet', '1']] : [])]);
  const text = params.toString();
  return `#/dieu-hanh${text ? `?${text}` : ''}`;
}

/** Ghi bộ lọc lên địa chỉ mà không thêm bước Quay lại. Chỉ ghi khi đang ở trang Điều hành. */
export function syncCommandFilters(f: CommandFilters): void {
  if (typeof window === 'undefined') return;
  const hash = window.location.hash;
  if (hash.replace(/^#\/?/, '').split(/[/?]/)[0] !== 'dieu-hanh') return;
  const next = commandHash(f);
  if (next !== hash) window.history.replaceState(window.history.state, '', next);
}

/** Nhớ vị trí cuộn lúc rời Điều hành qua một đường dẫn trong danh sách việc. */
export function rememberCommandScroll(): void {
  try {
    sessionStorage.setItem(SCROLL_KEY, String(Math.round(window.scrollY || 0)));
  } catch {
    // Trình duyệt chặn lưu trữ: chỉ mất phần nhớ vị trí cuộn.
  }
}

/** Lấy (và xóa) vị trí cuộn đã nhớ; không có thì null. */
export function takeCommandScroll(): number | null {
  try {
    const raw = sessionStorage.getItem(SCROLL_KEY);
    sessionStorage.removeItem(SCROLL_KEY);
    const y = raw === null ? NaN : Number(raw);
    return Number.isFinite(y) && y > 0 ? y : null;
  } catch {
    return null;
  }
}
