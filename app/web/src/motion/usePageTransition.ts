// GD-23b: chuyển trang — khi đổi đường dẫn, vùng nội dung chính lướt vào từ phải (~40px) và mờ vào trong ~0,45 giây.
// Không gắn key (không remount, không mất trạng thái trang): chỉ chạy Web Animations API trên phần tử bọc nội dung.
// Hiệu ứng tắt thì không làm gì.
import { useEffect, useRef } from 'react';
import { motionOn } from './motion-env';

export const PAGE_TRANSITION_MS = 450;
/** Thuộc tính đánh dấu đang chuyển trang (CSS dùng để cắt phần tràn ngang trong lúc lướt vào). */
export const PAGE_TRANSITION_ATTR = 'data-mo-chuyen-trang';

/**
 * Khóa trang để biết lúc nào là "đổi trang": tên trang và các mã nhận diện (dự án, bản ghi, thẻ, chế độ xem).
 * Không gồm bộ lọc, để đổi bộ lọc không làm cả trang lướt lại.
 */
export function routeKeyOf(route: { page: string } & Record<string, unknown>): string {
  const parts = [route.page];
  for (const key of ['projectId', 'duAnId', 'id', 'tab', 'view']) {
    const v = route[key];
    if (typeof v === 'string' || typeof v === 'number') parts.push(`${key}=${v}`);
  }
  return parts.join('|');
}

export function usePageTransition<T extends HTMLElement>(routeKey: string) {
  const ref = useRef<T>(null);
  const first = useRef(true);
  useEffect(() => {
    // Lần vẽ đầu (vừa đăng nhập, tải lại trang) đã có thẻ hiện lần lượt; chỉ lướt khi thật sự đổi trang.
    if (first.current) {
      first.current = false;
      return;
    }
    const el = ref.current;
    if (!el || !motionOn() || typeof el.animate !== 'function') return;
    el.setAttribute(PAGE_TRANSITION_ATTR, '');
    const animation = el.animate(
      [
        { opacity: 0, transform: 'translateX(40px)' },
        { opacity: 1, transform: 'translateX(0)' },
      ],
      { duration: PAGE_TRANSITION_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
    const done = () => el.removeAttribute(PAGE_TRANSITION_ATTR);
    animation.onfinish = done;
    animation.oncancel = done;
    return () => animation.cancel();
  }, [routeKey]);
  return ref;
}
