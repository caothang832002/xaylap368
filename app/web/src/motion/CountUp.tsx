// GD-23b: con số chạy lên trong thẻ chỉ số (Kpi, HeadlineStat, số lớn trang Điều hành).
// Chạy từ 0 (hoặc từ giá trị cũ khi số đổi) tới giá trị thật trong ~1,2 giây, easeOutCubic. Chạy xong hiện NGUYÊN chuỗi gốc.
// Hiệu ứng tắt (kiểm thử tự động, giảm chuyển động, jsdom) thì hiện ngay chuỗi gốc, không bọc thêm phần tử nào.
// Trình đọc màn hình luôn đọc giá trị thật: phần chạy số aria-hidden, giá trị cuối nằm trong phần ẩn `ui-an`.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { easeOutCubic, formatFigureAt, parseFigure, signedValue } from './count-up';
import { motionOn } from './motion-env';

export const COUNT_UP_MS = 1200;

export function CountUp({ value, duration = COUNT_UP_MS }: { value: string | number; duration?: number }) {
  const text = String(value);
  const figure = parseFigure(text);
  const animate = figure !== null && motionOn();
  // Giá trị số đang hiện trên màn hình (để đổi số thì chạy từ số cũ sang số mới).
  const currentRef = useRef(0);
  const [shown, setShown] = useState<string | null>(() => (animate && figure ? formatFigureAt(figure, 0) : null));

  useEffect(() => {
    if (!animate || !figure) {
      if (figure) currentRef.current = signedValue(figure);
      setShown(null);
      return;
    }
    const from = currentRef.current;
    const to = signedValue(figure);
    if (from === to) {
      setShown(null);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const current = from + (to - from) * easeOutCubic(t);
      currentRef.current = current;
      if (t >= 1) {
        setShown(null);
        return;
      }
      setShown(formatFigureAt(figure, current));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
    // Chỉ chạy lại khi chuỗi đích đổi (figure tính lại mỗi lần vẽ nhưng cùng nội dung với `text`).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, animate, duration]);

  if (shown === null || shown === text) return <>{text}</>;
  return (
    <span className="mo-dem">
      <span className="ui-an">{text}</span>
      <span aria-hidden="true">{shown}</span>
    </span>
  );
}

/** Bọc giá trị của thẻ chỉ số: chỉ chuỗi hoặc số mới chạy; phần tử React khác để nguyên. */
export function countUpNode<T>(value: T): T | ReactElement {
  return typeof value === 'string' || typeof value === 'number' ? <CountUp value={value} /> : value;
}
