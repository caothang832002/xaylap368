// KT-VT-6 (bộ kiểm thử vai trò tìm ra ngày 14/12/2026 ở 13 vai trò): thẻ "Vốn nhà nước" của Hồ sơ thông minh đọc số tiền, máy chủ đòi
// DONG_TIEN_XEM ở dự án. Người không có quyền đó không thấy thẻ; người có quyền vẫn thấy. Không đổi quyền. Dữ liệu giả lập.
import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { UniquePage, visibleUniqueTabs } from '../../app/web/src/pages/UniquePage';
import { mockServer } from './helpers';

const kyThuat = { hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }] };
const keToan = { hoTen: 'Kế toán giả lập', vaiTro: [{ vaiTro: 'KE_TOAN', duAnId: 'p1', quyen: ['DU_AN_XEM', 'DONG_TIEN_XEM'] }] };

beforeEach(() => setToken('token-gia-lap-kt-vt-6'));
afterEach(() => setToken(null));

describe('KT-VT-6: thẻ Vốn nhà nước theo quyền xem dòng tiền ở dự án', () => {
  it('chỉ người có DONG_TIEN_XEM ở dự án đang mở thấy thẻ; chưa biết người dùng thì hiện đủ', () => {
    expect(visibleUniqueTabs(kyThuat, 'p1')).not.toContain('von');
    expect(visibleUniqueTabs(keToan, 'p1')).toContain('von');
    expect(visibleUniqueTabs(keToan, 'p2')).not.toContain('von');
    expect(visibleUniqueTabs(null, 'p1')).toContain('von');
  });

  it('trang Hồ sơ thông minh của kỹ thuật hiện trường không có thẻ Vốn nhà nước', async () => {
    mockServer({ '/api/toi': kyThuat, '/api/du-an/p1/san-sang-kiem-tra': { muc: [] } });
    render(<UniquePage projectId="p1" tab="san-sang" />);
    const tabs = screen.getByRole('navigation', { name: 'Việc của hồ sơ thông minh' });
    // Trước khi biết người dùng thì hiện đủ; tải xong /toi thì thẻ Vốn nhà nước ẩn.
    await waitFor(() => expect(within(tabs).queryByRole('link', { name: 'Vốn nhà nước' })).toBeNull());
    expect(within(tabs).getByRole('link', { name: 'Sẵn sàng kiểm tra' })).toBeInTheDocument();
  });
});
