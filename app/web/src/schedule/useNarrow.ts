// M12-4 (docs/48 mục 6.1): dưới 900px (điện thoại, máy tính bảng dọc) màn hình Tiến độ chỉ hiện danh sách cây, không vẽ Gantt.
// Cùng ngưỡng với khung bố cục (layout.css). Nơi không có matchMedia (bài kiểm thử, trình duyệt rất cũ) thì coi là màn hình rộng.
import { useEffect, useState } from 'react';

const QUERY = '(max-width: 900px)';
const matches = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches;

export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(QUERY);
    const onChange = () => setNarrow(media.matches);
    onChange();
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);
  return narrow;
}
