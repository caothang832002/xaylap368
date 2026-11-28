// M14-3b (docs/51 mục M14.6): thanh thẻ chung của mục "Chờ tôi duyệt" — Chờ tôi duyệt, Ủy quyền, Hạn mức duyệt (thẻ cuối chỉ hiện với người
// cấu hình hoặc duyệt bảng hạn mức; chưa tải được thông tin người dùng thì cứ hiện, máy chủ sẽ từ chối nếu thiếu quyền).
import { api } from '../api';
import { canDo, useLoad, type Me } from '../components/common';
import { Tabs } from '../components/ui';
import { href } from '../router';

export type ApprovalTab = 'cho-toi-duyet' | 'uy-quyen' | 'han-muc';

export function canSeePolicies(me: Me | null | undefined): boolean {
  return !me || canDo(me, 'HAN_MUC_CAU_HINH', 'BAT_KY') || canDo(me, 'HAN_MUC_DUYET', 'BAT_KY');
}

export function ApprovalTabs({ active }: { active: ApprovalTab }) {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const items = [
    { id: 'cho-toi-duyet', label: 'Chờ tôi duyệt', href: href('cho-toi-duyet') },
    { id: 'uy-quyen', label: 'Ủy quyền', href: href('uy-quyen') },
    ...(canSeePolicies(me.data) ? [{ id: 'han-muc', label: 'Hạn mức duyệt', href: href('han-muc') }] : []),
  ];
  return <Tabs items={items} active={active} label="Luồng duyệt" />;
}
