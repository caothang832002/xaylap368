// GY-0039 (góp ý 23/12): mục người dùng tự ghim đứng đầu "Việc của bạn" ở menu bên trái, lưu theo từng tài khoản.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { shortMenuAt, withPins } from '../../app/web/src/ux/role-menu';

const meOf = (id: string, vaiTro: string) => ({ id, hoTen: 'Người giả lập', vaiTro: [{ vaiTro, duAnId: null, quyen: [...(ROLE_PERMISSIONS as Record<string, readonly string[]>)[vaiTro]!] }] });
const shell = (me: ReturnType<typeof meOf>) => <AppShell me={me as never} route={{ page: 'hom-nay' }} onLogout={() => undefined}><p>Nội dung</p></AppShell>;
const nav = () => screen.getByRole('navigation', { name: 'Chức năng chính' });
const labels = () => within(nav()).getAllByRole('link').map((a) => a.textContent);

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GY-0039: ghim mục lên đầu menu gọn', () => {
  it('ghim ở "Tất cả chức năng" thì về menu gọn thấy mục đó đứng đầu; bỏ ghim thì mất', () => {
    render(shell(meOf('u1', 'KY_THUAT_HIEN_TRUONG')));
    expect(labels()).not.toContain('Ảnh 360');
    fireEvent.click(screen.getByRole('button', { name: 'Tất cả chức năng' }));
    fireEvent.click(within(nav()).getByRole('button', { name: 'Ghim Ảnh 360' }));
    fireEvent.click(screen.getByRole('button', { name: 'Chỉ hiện việc của bạn' }));
    expect(labels()[0]).toBe('Ảnh 360');
    fireEvent.click(within(nav()).getByRole('button', { name: 'Bỏ ghim Ảnh 360' }));
    expect(labels()).not.toContain('Ảnh 360');
  });

  it('hai tài khoản dùng chung một máy: ghim của người này không sang người kia', () => {
    const first = render(shell(meOf('u1', 'KY_THUAT_HIEN_TRUONG')));
    fireEvent.click(screen.getByRole('button', { name: 'Tất cả chức năng' }));
    fireEvent.click(within(nav()).getByRole('button', { name: 'Ghim Ảnh 360' }));
    first.unmount();
    render(shell(meOf('u2', 'KY_THUAT_HIEN_TRUONG')));
    expect(labels()).not.toContain('Ảnh 360');
    cleanup();
    render(shell(meOf('u1', 'KY_THUAT_HIEN_TRUONG')));
    expect(labels()[0]).toBe('Ảnh 360');
  });

  it('bản ghim cũ chung cả máy: người đăng nhập đầu tiên nhận, người sau không thấy', () => {
    localStorage.setItem('xaylap368.ghim-thanh-duoi', JSON.stringify(['anh-360']));
    render(shell(meOf('u1', 'KY_THUAT_HIEN_TRUONG')));
    expect(labels()[0]).toBe('Ảnh 360');
    cleanup();
    render(shell(meOf('u2', 'KY_THUAT_HIEN_TRUONG')));
    expect(labels()).not.toContain('Ảnh 360');
  });

  it('không đổi quyền: mục ghim mà vai trò không thấy thì không hiện; mục đã có trong menu gọn không lặp', () => {
    const me = meOf('u3', 'THU_KHO');
    const visible = visibleMenu(me as never, 'p1').flatMap((g) => g.items);
    const primary = shortMenuAt(me as never, 'p1', visible)!;
    expect(visible.some((i) => i.id === 'bang-luong')).toBe(false);
    const items = withPins(primary, visible, ['bang-luong', 'vat-tu-kho']).map((i) => i.id);
    expect(items[0]).toBe('vat-tu-kho');
    expect(items).not.toContain('bang-luong');
    expect(items.filter((id) => id === 'vat-tu-kho')).toHaveLength(1);
    expect(items).toHaveLength(primary.length);
  });
});
