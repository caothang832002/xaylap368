// SX-13: liên kết sang màn dấu vết của đúng hồ sơ. Thẻ liên kết, không phải nút.
import { href } from '../router';
import { trailPath } from './trail';

export function TrailLink({ loai, id }: { loai: string; id: string }) {
  return <a href={href(trailPath(loai, id))}>Dấu vết</a>;
}
