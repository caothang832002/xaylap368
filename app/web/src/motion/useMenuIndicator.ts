// GD-23b: khung chọn trên menu trái trượt theo mục đang chọn. Một khối chỉ báo định vị tuyệt đối trong danh sách menu,
// đo vị trí mục đang chọn (aria-current="page") rồi đặt top/left/width/height; CSS chuyển top/height ~0,4 giây.
// Không đổi thứ tự hay đường dẫn menu. Nền của mục đang chọn chỉ trong suốt khi khối chỉ báo đang hiện
// (thuộc tính data-mo-chi-bao trên danh sách) — tắt hiệu ứng thì mục chọn vẫn có nền như cũ.
import { useCallback, useLayoutEffect, useRef } from 'react';
import { motionOn } from './motion-env';

export const INDICATOR_CLASS = 'mo-chi-bao';
export const INDICATOR_ATTR = 'data-mo-chi-bao';
const ACTIVE_SELECTOR = 'a.bo-cuc-menu-muc[aria-current="page"]';

function place(nav: HTMLElement): void {
  let box = nav.querySelector<HTMLElement>(`:scope > .${INDICATOR_CLASS}`);
  const active = nav.querySelector<HTMLElement>(ACTIVE_SELECTOR);
  if (!active || active.offsetParent === null) {
    nav.removeAttribute(INDICATOR_ATTR);
    if (box) box.style.opacity = '0';
    return;
  }
  if (!box) {
    box = document.createElement('span');
    box.className = INDICATOR_CLASS;
    box.setAttribute('aria-hidden', 'true');
    nav.prepend(box);
  }
  const navRect = nav.getBoundingClientRect();
  const r = active.getBoundingClientRect();
  const top = r.top - navRect.top + nav.scrollTop;
  const left = r.left - navRect.left + nav.scrollLeft;
  const s = box.style;
  const next = { top: `${top}px`, left: `${left}px`, width: `${r.width}px`, height: `${r.height}px` };
  if (s.top === next.top && s.left === next.left && s.width === next.width && s.height === next.height && s.opacity === '1') return;
  Object.assign(s, next, { opacity: '1' });
  nav.setAttribute(INDICATOR_ATTR, '');
  // Lần đặt đầu không trượt từ góc trên; từ lần sau mới có chuyển động (CSS theo thuộc tính data-san).
  if (!box.hasAttribute('data-san')) requestAnimationFrame(() => box?.setAttribute('data-san', ''));
}

/** Trả ref gắn vào <nav> của menu. Đo lại sau mỗi lần khung vẽ lại và khi kích thước thay đổi (thu gọn menu, đổi cỡ chữ). */
export function useMenuIndicator() {
  const navRef = useRef<HTMLElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);

  const ref = useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    navRef.current = el;
    if (!el || !motionOn() || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => place(el));
    ro.observe(el);
    // Các mục con đổi bề rộng khi menu thu gọn / mở rộng.
    el.querySelectorAll('ul').forEach((ul) => ro.observe(ul));
    observer.current = ro;
  }, []);

  // Không truyền mảng phụ thuộc: đo lại sau mọi lần vẽ (một lần getBoundingClientRect, rất nhẹ) để bám theo trang đang chọn.
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (nav && motionOn()) place(nav);
  });

  useLayoutEffect(() => () => observer.current?.disconnect(), []);
  return ref;
}
