// KT-VT-7 (issue #53, kiểm tra độc lập của GPT 14/12/2026 trên 366188ba):
// 1) Ô tìm chung: gõ lệnh lập (nhật ký, chấm công, nghiệm thu, đề xuất vật tư) khi thiếu quyền ở dự án đang chọn thì không chuyển tới
//    trang lập, báo rõ. Có quyền thì vẫn chuyển như cũ.
// 2) Thanh dưới và menu "Việc của bạn" theo nhóm vai trò ở dự án đang chọn (người kiêm nhiệm kế toán ở A, đội trưởng ở B).
// Dữ liệu giả lập. Không đổi quyền.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { GlobalSearch } from '../../app/web/src/ux/GlobalSearch';
import { commandHit, deniedCommand } from '../../app/web/src/ux/search';
import { mockServer } from './helpers';

const chiHuy = { hoTen: 'Chỉ huy giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_XAC_NHAN', 'CHAM_CONG_LAP', 'VAT_TU_DE_XUAT'] }] };
const kyThuat = { hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }] };
const kiemNhiem = {
  hoTen: 'Người kiêm nhiệm giả lập',
  vaiTro: [
    { vaiTro: 'KE_TOAN', duAnId: 'p1', quyen: ['DU_AN_XEM', 'THANH_TOAN_XEM', 'DONG_TIEN_XEM'] },
    { vaiTro: 'DOI_TRUONG', duAnId: 'p2', quyen: ['DU_AN_XEM', 'CHAM_CONG_LAP', 'CHAM_CONG_XEM', 'SAN_LUONG_XEM'] },
  ],
};
const projects = [
  { id: 'p1', code: 'GL-01', name: 'Dự án cầu giả lập', status: 'DANG_THI_CONG' },
  { id: 'p2', code: 'GL-02', name: 'Dự án đường giả lập', status: 'DANG_THI_CONG' },
];

beforeEach(() => {
  localStorage.clear();
  setToken('token-gia-lap-kt-vt-7');
});
afterEach(() => {
  localStorage.clear();
  setToken(null);
});

describe('KT-VT-7: ô tìm chung theo quyền ở dự án đang chọn', () => {
  it('lệnh lập thiếu quyền thì không trả đích, có tên lệnh bị chặn; có quyền thì như cũ; chưa biết người dùng thì như cũ', () => {
    expect(commandHit('lập nhật ký', 'p1', chiHuy)).toBeNull();
    expect(deniedCommand('lập nhật ký', 'p1', chiHuy)).toBe('Lập nhật ký');
    expect(commandHit('lập nhật ký', 'p1', kyThuat)?.path).toBe('du-an/p1/nhat-ky/lap');
    expect(commandHit('chấm công', 'p1', kyThuat)).toBeNull();
    expect(commandHit('chấm công', 'p1', chiHuy)?.path).toBe('du-an/p1/cham-cong/lap');
    expect(commandHit('yêu cầu nghiệm thu', 'p1', chiHuy)).toBeNull();
    expect(commandHit('đề xuất vật tư', 'p1', chiHuy)?.path).toBe('du-an/p1/kho/de-xuat');
    // Người kiêm nhiệm: chấm công được ở p2 (đội trưởng), không được ở p1 (kế toán).
    expect(commandHit('chấm công', 'p2', kiemNhiem)?.path).toBe('du-an/p2/cham-cong/lap');
    expect(commandHit('chấm công', 'p1', kiemNhiem)).toBeNull();
    expect(commandHit('lập nhật ký', 'p1')?.path).toBe('du-an/p1/nhat-ky/lap');
    expect(deniedCommand('chụp ảnh', 'p1', chiHuy)).toBeNull();
  });

  it('gõ "Lập nhật ký" rồi Enter khi thiếu quyền: không chuyển trang, báo không có quyền', async () => {
    mockServer({ '/api/nhan-vien': [], '/api/vat-tu': [], '/api/du-an/p1/hop-dong': [], '/api/du-an/p1/nghiem-thu/bien-ban': [] });
    const go = vi.fn();
    render(<GlobalSearch projects={projects} projectId="p1" items={[]} go={go} me={chiHuy} />);
    const box = screen.getByLabelText('Tìm dự án');
    fireEvent.change(box, { target: { value: 'Lập nhật ký' } });
    fireEvent.submit(box.closest('form')!);
    expect(go).not.toHaveBeenCalled();
    expect(await screen.findByText('Bạn không có quyền "Lập nhật ký" ở dự án đang chọn.')).toBeInTheDocument();
  });
});

describe('KT-VT-7: thanh dưới theo vai trò ở dự án đang chọn', () => {
  it('người kiêm nhiệm đứng ở dự án làm đội trưởng thì thanh dưới có Chấm công, không có Dòng tiền của dự án làm kế toán', async () => {
    mockServer({ '/api/du-an': projects, '/api/nhac-han': { muc: [] } });
    const { unmount } = render(
      <AppShell me={kiemNhiem} route={{ page: 'nhat-ky-du-an', id: 'p2', tab: 'cua-toi' }} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    const bottom = screen.getByRole('navigation', { name: 'Chức năng chính trên điện thoại' });
    await waitFor(() => expect(within(bottom).getAllByRole('link').map((a) => a.textContent)).toContain('Chấm công'));
    expect(within(bottom).getAllByRole('link').map((a) => a.textContent)).not.toContain('Dòng tiền');
    unmount();
    render(
      <AppShell me={kiemNhiem} route={{ page: 'nhat-ky-du-an', id: 'p1', tab: 'cua-toi' }} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    const bottom1 = screen.getByRole('navigation', { name: 'Chức năng chính trên điện thoại' });
    await waitFor(() => expect(within(bottom1).getAllByRole('link').map((a) => a.textContent)).toContain('Dòng tiền'));
    expect(within(bottom1).getAllByRole('link').map((a) => a.textContent)).not.toContain('Chấm công');
  });
});
