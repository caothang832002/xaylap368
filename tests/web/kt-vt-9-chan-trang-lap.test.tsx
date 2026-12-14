// KT-VT-9 (issue #53, anh Thắng chốt "Chặn" ngày 14/12/2026): trang lập (nhật ký, chấm công, biên bản nghiệm thu) mở thẳng bằng
// địa chỉ khi thiếu quyền lập ở dự án đó thì không vẽ biểu mẫu, chỉ báo không có quyền. Dữ liệu giả lập. Không đổi quyền máy chủ.
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/web/src/App';
import { setToken } from '../../app/web/src/api';
import { createPageDenial } from '../../app/web/src/access/create-page-gate';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const healthy = async () => ({ trangThai: 'ok' as const, coSoDuLieu: 'ok' as const, thoiDiem: '' });
const chiHuy = { hoTen: 'Chỉ huy giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_XAC_NHAN', 'CHAM_CONG_LAP'] }] };
const kiemNhiem = {
  hoTen: 'Người kiêm nhiệm giả lập',
  vaiTro: [
    { vaiTro: 'KE_TOAN', duAnId: 'p1', quyen: ['DU_AN_XEM', 'THANH_TOAN_XEM'] },
    { vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p2', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP', 'NGHIEM_THU_LAP'] },
  ],
};

beforeEach(() => {
  localStorage.clear();
  setToken(null);
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
  window.location.hash = '';
});

describe('KT-VT-9: quy tắc chặn trang lập', () => {
  it('thiếu quyền ở dự án trên địa chỉ thì chặn; có quyền thì mở; trang khác và chưa biết người dùng thì không chặn', () => {
    expect(createPageDenial(parseRoute('#/du-an/p1/nhat-ky/lap'), chiHuy)).toEqual({ projectId: 'p1', label: 'lập nhật ký' });
    expect(createPageDenial(parseRoute('#/du-an/p1/cham-cong/lap'), chiHuy)).toBeNull();
    expect(createPageDenial(parseRoute('#/du-an/p1/nghiem-thu/lap'), chiHuy)).toEqual({ projectId: 'p1', label: 'lập biên bản nghiệm thu' });
    // Người kiêm nhiệm: lập được ở p2, không ở p1.
    expect(createPageDenial(parseRoute('#/du-an/p2/nhat-ky/lap'), kiemNhiem)).toBeNull();
    expect(createPageDenial(parseRoute('#/du-an/p1/nhat-ky/lap'), kiemNhiem)).not.toBeNull();
    expect(createPageDenial(parseRoute('#/du-an/p2/nghiem-thu/lap'), kiemNhiem)).toBeNull();
    expect(createPageDenial(parseRoute('#/du-an/p1/nhat-ky'), chiHuy)).toBeNull();
    expect(createPageDenial(parseRoute('#/du-an/p1/nhat-ky/lap'), null)).toBeNull();
  });

  it('mở thẳng #/du-an/p1/nhat-ky/lap khi thiếu NHAT_KY_LAP: báo không có quyền, không vẽ biểu mẫu', async () => {
    setToken('token-gia-lap-kt-vt-9');
    window.location.hash = '#/du-an/p1/nhat-ky/lap';
    const server = mockServer({ '/api/toi': chiHuy, '/api/du-an': [{ id: 'p1', code: 'GL-01', name: 'Dự án cầu giả lập' }], '/api/nhac-han': { muc: [] } });
    render(<App loadHealth={healthy} />);
    expect(await screen.findByText('Bạn không có quyền ở trang này')).toBeInTheDocument();
    expect(screen.getByText(/Bạn không có quyền lập nhật ký ở dự án này/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang dự án' })).toHaveAttribute('href', '#/du-an/p1');
    // Biểu mẫu không được vẽ: không gọi dữ liệu riêng của trang lập nhật ký.
    expect(server.calls.some((c) => c.url.startsWith('/api/du-an/p1/nhat-ky'))).toBe(false);
  });
});
