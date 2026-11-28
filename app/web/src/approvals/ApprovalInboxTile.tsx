// M14-3b (docs/51 mục M14.6 màn hình 1, phần điện thoại): ô "Chờ tôi duyệt" trên trang chủ của điện thoại — số chứng từ đang chờ tôi (kể cả
// duyệt thay theo ủy quyền), bấm mở danh sách. Chỉ hiện trên màn hình hẹp (trên máy tính đã có số đếm ở menu). Máy chủ từ chối hoặc lỗi
// (ví dụ tài khoản ngoài) thì không hiện gì.
import { ListChecks } from 'lucide-react';
import { api } from '../api';
import { useLoad } from '../components/common';
import { Kpi } from '../components/ui';
import { href } from '../router';

export function ApprovalInboxTile() {
  const state = useLoad(() => api.get<{ tong?: number }>('/cho-toi-duyet'), []);
  const total = typeof state.data?.tong === 'number' ? state.data.tong : null;
  if (total === null) return null;
  return (
    <a className="bo-cuc-chi-dien-thoai o-cho-toi-duyet" href={href('cho-toi-duyet')} aria-label={`Chờ tôi duyệt: ${total} chứng từ`}>
      <Kpi label="Chờ tôi duyệt" value={total} tone={total ? 'cho' : 'dat'} note={total ? 'Bấm để mở danh sách' : 'Không có chứng từ nào chờ bạn'} icon={<ListChecks />} />
    </a>
  );
}
