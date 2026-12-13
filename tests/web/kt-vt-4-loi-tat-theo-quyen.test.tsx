// KT-VT-4 (issue #53, góp ý của GPT lúc 22:18 ngày 13/12/2026): lối tắt ở Hôm nay và mục Quản trị phải khớp quyền thật.
// 1) Chỉ huy trưởng (ma trận không có NHAT_KY_LAP, chỉ NHAT_KY_XAC_NHAN) không thấy "Lập nhật ký hôm nay".
// 2) Đội trưởng (không có NHAT_KY_LAP) không thấy nút "Nhật ký" dẫn tới trang lập.
// 3) Ban điều hành khu vực (không có DONG_TIEN_XEM) không thấy "Mở dòng tiền", không gọi dự báo dòng tiền.
// 4) Pháp chế, cán bộ an toàn gán theo dự án không thấy mục "Quản trị" (không có thẻ nào mở được); gán toàn công ty vẫn thấy.
// Quyền lấy thẳng từ app/server/src/access/permissions.ts, dữ liệu giả lập.
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions';
import { setToken } from '../../app/web/src/api';
import type { Me } from '../../app/web/src/components/common';
import { visibleAdminTabs } from '../../app/web/src/admin/model';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { RoleToday } from '../../app/web/src/ux/RoleToday';
import { mockServer } from './helpers';

const quyenOf = (role: string) => [...(ROLE_PERMISSIONS as Record<string, readonly string[]>)[role]];
const atProject = (role: string, duAnId: string | null = 'pA'): Me & { hoTen: string } => ({
  hoTen: `${role} giả lập`,
  vaiTro: [{ vaiTro: role, duAnId, quyen: quyenOf(role) }],
  quyenCapRieng: [],
});
const menuIds = (me: Me) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.id));

let session = 0;
beforeEach(() => {
  localStorage.clear();
  session += 1;
  setToken(`token-gia-lap-kt-vt-4-${session}`);
});
afterEach(() => {
  localStorage.clear();
  setToken(null);
});

describe('KT-VT-4: lối tắt ở Hôm nay theo quyền ở dự án đang chọn', () => {
  it('KT-VT-4: ma trận quyền đúng như góp ý (điều kiện của bài)', () => {
    expect(quyenOf('CHI_HUY_TRUONG')).not.toContain('NHAT_KY_LAP');
    expect(quyenOf('CHI_HUY_TRUONG')).toContain('NHAT_KY_XAC_NHAN');
    expect(quyenOf('DOI_TRUONG')).not.toContain('NHAT_KY_LAP');
    expect(quyenOf('BAN_DIEU_HANH_KV')).not.toContain('DONG_TIEN_XEM');
  });

  it('KT-VT-4: chỉ huy trưởng ở A không có "Lập nhật ký hôm nay", có lối xem, xác nhận nhật ký', async () => {
    mockServer({ '/api/toi': atProject('CHI_HUY_TRUONG'), '/api/du-an/pA/nhat-ky': [] });
    render(<RoleToday projectId="pA" tasks={[]} />);
    expect(await screen.findByText('Việc của chỉ huy trưởng')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Lập nhật ký hôm nay' })).toBeNull();
    expect(document.querySelector('a[href="#/du-an/pA/nhat-ky/lap"]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Xem, xác nhận nhật ký' })).toHaveAttribute('href', '#/du-an/pA/nhat-ky');
    expect(screen.getByRole('link', { name: 'Nhân lực, chấm công' })).toHaveAttribute('href', '#/du-an/pA/cham-cong');
  });

  it('KT-VT-4: người có NHAT_KY_LAP vẫn thấy "Lập nhật ký hôm nay"', async () => {
    const me = atProject('CHI_HUY_TRUONG');
    me.vaiTro![0].quyen.push('NHAT_KY_LAP');
    mockServer({ '/api/toi': me, '/api/du-an/pA/nhat-ky': [] });
    render(<RoleToday projectId="pA" tasks={[]} />);
    expect(await screen.findByRole('link', { name: 'Lập nhật ký hôm nay' })).toHaveAttribute('href', '#/du-an/pA/nhat-ky/lap');
  });

  it('KT-VT-4: đội trưởng ở A không có nút "Nhật ký" dẫn tới trang lập', async () => {
    mockServer({ '/api/toi': atProject('DOI_TRUONG') });
    render(<RoleToday projectId="pA" tasks={[]} />);
    expect(await screen.findByText('Việc của đội trưởng')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Nhật ký' })).toBeNull();
    expect(document.querySelector('a[href="#/du-an/pA/nhat-ky/lap"]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Chấm công hôm nay' })).toHaveAttribute('href', '#/du-an/pA/cham-cong/lap');
  });

  it('KT-VT-4: ban điều hành khu vực không thấy "Mở dòng tiền", không gọi dự báo dòng tiền', async () => {
    const { calls } = mockServer({ '/api/toi': atProject('BAN_DIEU_HANH_KV'), '/api/tong-quan/den-suc-khoe': { duAn: [] } });
    render(<RoleToday projectId="pA" tasks={[]} />);
    expect(await screen.findByText('Việc của giám đốc')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Mở dòng tiền' })).toBeNull();
    expect(screen.queryByText(/Tuần này dự kiến thu/)).toBeNull();
    expect(calls.some((c) => c.url.includes('/dong-tien/du-bao'))).toBe(false);
  });

  it('KT-VT-4: giám đốc dự án (có DONG_TIEN_XEM) vẫn thấy dòng tiền', async () => {
    mockServer({
      '/api/toi': atProject('GIAM_DOC_DU_AN'),
      '/api/tong-quan/den-suc-khoe': { duAn: [] },
      '/api/dong-tien/du-bao': { khoang: [{ thu: 1000000, chi: 500000 }] },
    });
    render(<RoleToday projectId="pA" tasks={[]} />);
    expect(await screen.findByRole('link', { name: 'Mở dòng tiền' })).toHaveAttribute('href', '#/du-an/pA/dong-tien');
    expect(await screen.findByText(/Tuần này dự kiến thu/)).toBeInTheDocument();
  });
});

describe('KT-VT-4: mục Quản trị chỉ hiện khi còn ít nhất một thẻ mở được', () => {
  for (const role of ['PHAP_CHE', 'CAN_BO_AN_TOAN']) {
    it(`KT-VT-4: ${role} gán theo dự án không thấy Quản trị; gán toàn công ty vẫn thấy`, () => {
      const project = atProject(role, 'pA');
      expect(visibleAdminTabs(project)).toEqual([]);
      expect(menuIds(project)).not.toContain('quan-tri');
      const company = atProject(role, null);
      expect(visibleAdminTabs(company).length).toBeGreaterThan(0);
      expect(menuIds(company)).toContain('quan-tri');
    });
  }

  it('KT-VT-4: vai trò nào thấy Quản trị thì có ít nhất một thẻ, gán theo dự án hay toàn công ty', () => {
    for (const role of Object.keys(ROLE_PERMISSIONS)) {
      for (const duAnId of [null, 'pA']) {
        const me = atProject(role, duAnId);
        if (menuIds(me).includes('quan-tri')) expect(visibleAdminTabs(me).length, `${role} ${duAnId}`).toBeGreaterThan(0);
      }
    }
  });
});
