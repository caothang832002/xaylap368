// M20-3 (docs/53 mục 6.1): nút "Giao việc" ở đầu trang chi tiết của phân hệ khác.
// Tự ẩn khi chưa biết người dùng, tài khoản ngoài, hoặc không có quyền giao việc — bài kiểm thử cũ không bị thêm nút.
import { api } from '../api';
import { canDo, useLoad } from '../components/common';
import { ButtonLink } from '../components/ui';
import { href } from '../router';
import type { MeView } from './model';

export function AssignWorkButton({ projectId, loai, ma, nhan }: { projectId: string | null; loai: string; ma: string; nhan: string }) {
  const me = useLoad(() => api.get<MeView>('/toi'), []);
  if (!me.data || me.data.taiKhoanNgoai || !canDo(me.data, 'GIAO_VIEC', 'BAT_KY')) return null;
  const params = new URLSearchParams();
  if (projectId) params.set('duAnId', projectId);
  params.set('loai', loai);
  params.set('ma', ma);
  params.set('nhan', nhan);
  return <ButtonLink variant="phu" href={href(`cong-viec/giao?${params.toString()}`)}>Giao việc</ButtonLink>;
}
