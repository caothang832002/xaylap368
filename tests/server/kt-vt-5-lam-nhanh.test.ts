// Issue #53 (KT-VT-5): nút làm nhanh trên Hôm nay — mỗi nút một đích riêng đúng tên nút, quyền giữ nguyên. Hàm thuần, dữ liệu giả.
import { describe, expect, it } from 'vitest';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { defaultQuickConfig, QUICK_ACTIONS, quickActionsFor } from '../../app/server/src/today/quick-actions.js';

const user = (roles: UserContext['roles']): UserContext => ({ userId: 'u', username: 'u', fullName: 'Người giả lập', roles, grants: [] });

describe('KT-VT-5: đích của nút làm nhanh', () => {
  it('không có hai nút đang dùng chung một đích', () => {
    const live = QUICK_ACTIONS.filter((a) => a.available).map((a) => a.href('p1'));
    expect(new Set(live).size).toBe(live.length);
  });

  it('Yêu cầu nghiệm thu mở thẻ Yêu cầu; Phiếu nhập / Phiếu xuất, Ghi thu / Ghi chi mở đúng biểu mẫu, sổ', () => {
    const config = defaultQuickConfig();
    const path = (role: UserContext['roles'][number]['role']) => Object.fromEntries(quickActionsFor(config, user([{ role, projectId: 'p1' }]), 'p1').map((b) => [b.ma, b.duongDan]));
    // Chỉ huy trưởng không có NGHIEM_THU_LAP theo bảng quyền mặc định nên không hiện nút này; kiểm đích của chính nút.
    expect(QUICK_ACTIONS.find((a) => a.code === 'YEU_CAU_NGHIEM_THU')!.href('p1')).toBe('du-an/p1/nghiem-thu/yeu-cau');
    expect(path('THU_KHO')).toEqual({ PHIEU_NHAP: 'du-an/p1/kho/phieu/nhap', PHIEU_XUAT: 'du-an/p1/kho/phieu/xuat' });
    expect(path('KE_TOAN')).toEqual({ GHI_THU: 'du-an/p1/dong-tien/thu-chi/thu', GHI_CHI: 'du-an/p1/dong-tien/thu-chi/chi' });
  });

  it('quyền giữ nguyên: thủ kho ở dự án khác không có nút; kế toán không có nút kho', () => {
    const config = defaultQuickConfig();
    expect(quickActionsFor(config, user([{ role: 'THU_KHO', projectId: 'p2' }]), 'p1')).toEqual([]);
    expect(quickActionsFor(config, user([{ role: 'KE_TOAN', projectId: 'p1' }]), 'p1').map((b) => b.ma)).toEqual(['GHI_THU', 'GHI_CHI']);
  });
});
