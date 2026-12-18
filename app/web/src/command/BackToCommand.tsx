// GY-0004: lối "Về Điều hành" ở trang mở ra từ một việc cần xử lý. Còn hiện khi người dùng đi tiếp trong trang đó (đổi thẻ, trang tự
// chuyển tiếp); bấm một mục trên menu tức là chuyển sang việc khác thì lối này tự mất.
import { ArrowLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ButtonLink } from '../components/ui';
import { href, type Route } from '../router';
import { clearReturnPoint, readReturnPoint } from './return-point';

export function BackToCommand({ page }: { page: Route['page'] }) {
  const [left, setLeft] = useState(false);
  useEffect(() => {
    setLeft(false);
    const onClick = (event: MouseEvent) => {
      const node = event.target instanceof Element ? event.target : null;
      if (!node?.closest('.bo-cuc-menu a, .bo-cuc-thanh-duoi a, .bo-cuc-thanh-tren a')) return;
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      clearReturnPoint();
      setLeft(true);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [page]);
  if (left || page === 'dieu-hanh' || !readReturnPoint()) return null;
  return (
    <p className="ui-khong-in">
      <ButtonLink small variant="phu" href={href('dieu-hanh')} icon={<ArrowLeft />}>Về Điều hành</ButtonLink>
    </p>
  );
}
