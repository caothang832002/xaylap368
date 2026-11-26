// Định tuyến tối giản theo dấu # (không cần cấu hình máy chủ web, chạy được sau nginx).
import { useEffect, useState } from 'react';

export type Route =
  | { page: 'du-an' }
  | { page: 'chi-tiet-du-an'; id: string }
  | { page: 'hop-dong'; id: string; tab: string }
  | { page: 'nhap-boq'; id: string }
  | { page: 'bao-lanh' }
  | { page: 'nhac-han' };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'du-an' && parts[1]) return { page: 'chi-tiet-du-an', id: parts[1] };
  if (parts[0] === 'hop-dong' && parts[1] && parts[2] === 'nhap-boq') return { page: 'nhap-boq', id: parts[1] };
  if (parts[0] === 'hop-dong' && parts[1]) return { page: 'hop-dong', id: parts[1], tab: parts[2] ?? 'thong-tin' };
  if (parts[0] === 'bao-lanh') return { page: 'bao-lanh' };
  if (parts[0] === 'nhac-han') return { page: 'nhac-han' };
  return { page: 'du-an' };
}

export function href(path: string): string {
  return `#/${path.replace(/^\//, '')}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
