// GY-0025b (phiếu góp ý GY-0025 mở lại 22/12): menu gọn "Chỉ hiện việc của bạn" chỉ có ở tài khoản giám đốc → mọi vai trò trong công ty
// đều có. Dùng đúng bảng quyền của máy chủ để biết mỗi vai trò thật sự thấy mục nào.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { PRIMARY_OF_ROLE, roleFamily, shortMenuAt } from '../../app/web/src/ux/role-menu';

const EXTERNAL = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU', 'NHA_CUNG_CAP'];
const roles = Object.keys(ROLE_PERMISSIONS).filter((role) => !EXTERNAL.includes(role));
const meOf = (vaiTro: string, duAnId: string | null = null) => ({ vaiTro: [{ vaiTro, duAnId, quyen: [...(ROLE_PERMISSIONS as Record<string, readonly string[]>)[vaiTro]!] }] });
const flat = (me: ReturnType<typeof meOf>, projectId: string | null) => visibleMenu(me as never, projectId).flatMap((g) => g.items);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GY-0025b: menu gọn cho mọi vai trò', () => {
  it('vai trò nào trong công ty cũng có bộ mục riêng, mã mục đều có thật', () => {
    const ids = new Set(MENU.flatMap((g) => g.items.map((i) => i.id)));
    for (const role of roles) expect(roleFamily(meOf(role) as never) !== null || role in PRIMARY_OF_ROLE, role).toBe(true);
    for (const [role, list] of Object.entries(PRIMARY_OF_ROLE)) for (const id of list) expect(ids.has(id), `${role}: ${id}`).toBe(true);
  });

  it.each(roles)('%s: 6 đến 8 mục, có Hôm nay và Hồ sơ, chỉ gồm mục người đó được thấy', (role) => {
    const visible = flat(meOf(role), 'p1');
    const items = shortMenuAt(meOf(role) as never, 'p1', visible)!;
    expect(items.length).toBeGreaterThanOrEqual(6);
    expect(items.length).toBeLessThanOrEqual(8);
    const labels = items.map((i) => i.label);
    expect(labels).toContain('Hôm nay');
    expect(labels).toContain('Hồ sơ');
    for (const item of items.filter((i) => i.id !== 'ho-so-chung')) expect(visible.map((i) => i.id)).toContain(item.id);
  });

  it('tài khoản ngoài giữ menu của mình; vai trò lạ vẫn có menu gọn chung', () => {
    expect(shortMenuAt({ taiKhoanNgoai: true, ...meOf('TU_VAN_GIAM_SAT', 'p1') } as never, 'p1', [])).toBeNull();
    const odd = shortMenuAt({ vaiTro: [{ vaiTro: 'VAI_TRO_MOI', duAnId: null, quyen: ['DU_AN_XEM'] }] } as never, null, visibleMenu({ vaiTro: [{ vaiTro: 'VAI_TRO_MOI', duAnId: null, quyen: ['DU_AN_XEM'] }] } as never).flatMap((g) => g.items));
    expect(odd!.map((i) => i.id)).toContain('hom-nay');
  });

  it('kỹ thuật hiện trường: mở ra là menu gọn, bấm "Tất cả chức năng" ra đủ, bấm lại về gọn', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })));
    render(<AppShell me={{ hoTen: 'Kỹ thuật giả lập', ...meOf('KY_THUAT_HIEN_TRUONG', 'p1') } as never} route={{ page: 'hom-nay' }} onLogout={() => undefined}><p>Nội dung</p></AppShell>);
    const nav = screen.getByRole('navigation', { name: 'Chức năng chính' });
    expect(within(nav).getAllByRole('link').length).toBeLessThanOrEqual(8);
    expect(within(nav).queryByRole('link', { name: 'Ảnh 360' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tất cả chức năng' }));
    expect(within(nav).getByRole('link', { name: 'Ảnh 360' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Chỉ hiện việc của bạn' }));
    expect(within(nav).queryByRole('link', { name: 'Ảnh 360' })).toBeNull();
  });
});
