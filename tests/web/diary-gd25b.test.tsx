// GD-25b (góp ý GY-0003, GY-0004 ngày 18/12): chỗ giao diện chỉ dẫn sai cho người không có quyền.
// - Thẻ "Của tôi" của nhật ký: người không lập nhật ký (kế toán trưởng…) không thấy nút "Lập nhật ký hôm nay" nên lời nhắc không bảo bấm nút
//   đó, mà chỉ sang thẻ Lịch. Thẻ "Lệnh dừng" trống: nút "Lập nhật ký hôm nay" chỉ hiện với người được lập nhật ký.
// - Quản trị: mở thẳng thẻ mình không có quyền (bước "Gán người theo vai trò dự án") thì báo rõ, không lặng lẽ mở thẻ Nhật ký truy cập.
// Không đổi quyền: máy chủ vẫn quyết. Dữ liệu đều là giả lập.
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deniedAdminTabText } from '../../app/web/src/admin/model';
import { setToken } from '../../app/web/src/api';
import { DiaryQueue, memoryPhotoStore, type KeyValueStore } from '../../app/web/src/diary/queue';
import { AdminPage } from '../../app/web/src/pages/AdminPage';
import { DiaryProjectPage, StopOrders } from '../../app/web/src/pages/DiaryProjectPage';
import { mockServer } from './helpers';

const ENGINEER = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }], quyenCapRieng: [] };
const CHIEF_ACCOUNTANT = { id: 'u3', hoTen: 'Kế toán trưởng giả lập', vaiTro: [{ vaiTro: 'KE_TOAN_TRUONG', duAnId: null, quyen: ['DU_AN_XEM', 'THANH_TOAN_CHOT'] }], quyenCapRieng: [] };
const SITE_CHIEF = { id: 'u2', hoTen: 'Chỉ huy trưởng giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_XAC_NHAN', 'LENH_DUNG_SUA'] }], quyenCapRieng: [] };
const BOARD = { id: 'u-bgd', hoTen: 'Ban giám đốc giả lập', vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: ['DU_AN_XEM', 'NHAT_KY_TRUY_CAP_XEM'] }], quyenCapRieng: [] };

const PROJECT = { '/api/du-an/p1': { id: 'p1', code: 'GLC-NA-01', name: 'Cầu giả lập' }, '/api/du-an/p1/nhat-ky': [] };
const STOP_ROUTES = {
  '/api/du-an/p1/lenh-dung': [],
  '/api/du-an/p1/hang-muc/trang-thai-thi-cong': { dungToanDuAn: false, hangMuc: [] },
  '/api/du-an/p1/hang-muc': [],
};

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}
const newQueue = () => new DiaryQueue(memoryStore(), memoryPhotoStore());

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GD-25b: nhật ký — chỉ dẫn theo quyền lập nhật ký', () => {
  it('kế toán trưởng: thẻ Của tôi trống không bảo bấm "Lập nhật ký hôm nay", chỉ sang thẻ Lịch; không có nút lập', async () => {
    mockServer({ '/api/toi': CHIEF_ACCOUNTANT, ...PROJECT });
    render(<DiaryProjectPage projectId="p1" tab="cua-toi" queue={newQueue()} />);
    // Gộp với GY-0003 (luồng G, cùng ngày): giữ lời của bản đã lên main, cùng hành vi.
    expect(await screen.findByText('Tài khoản của bạn chỉ xem nhật ký ở dự án này.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xem lịch nhật ký' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lich');
    expect(screen.queryByText(/Bấm “Lập nhật ký hôm nay”/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Lập nhật ký hôm nay/ })).not.toBeInTheDocument();
  });

  it('kỹ thuật hiện trường: vẫn có nút lập và lời nhắc bấm nút như trước', async () => {
    mockServer({ '/api/toi': ENGINEER, ...PROJECT });
    render(<DiaryProjectPage projectId="p1" tab="cua-toi" queue={newQueue()} />);
    expect(await screen.findByText(/Bấm “Lập nhật ký hôm nay” để bắt đầu/)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Lập nhật ký hôm nay/ })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lap');
  });

  it('thẻ Lệnh dừng trống: người không lập nhật ký không thấy nút "Lập nhật ký hôm nay" (trước đây bấm vào báo không có quyền)', async () => {
    mockServer({ '/api/toi': CHIEF_ACCOUNTANT, ...STOP_ROUTES });
    render(<StopOrders projectId="p1" />);
    expect(await screen.findByText('Chưa có lệnh dừng thi công nào.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Lập nhật ký hôm nay' })).not.toBeInTheDocument());
    expect(screen.getByText(/khi người có quyền lập lệnh dừng/)).toBeInTheDocument();
  });

  it('thẻ Lệnh dừng trống: chỉ huy trưởng có form lập lệnh dừng; kỹ thuật hiện trường có nút lập nhật ký', async () => {
    mockServer({ '/api/toi': SITE_CHIEF, ...STOP_ROUTES });
    const first = render(<StopOrders projectId="p1" />);
    expect(await screen.findByText(/khi bạn lập lệnh ở form phía trên/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Lập nhật ký hôm nay' })).not.toBeInTheDocument());
    first.unmount();
    vi.unstubAllGlobals();
    mockServer({ '/api/toi': ENGINEER, ...STOP_ROUTES });
    render(<StopOrders projectId="p1" />);
    expect(await screen.findByRole('link', { name: 'Lập nhật ký hôm nay' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lap');
  });
});

describe('GD-25b: Quản trị — mở thẳng thẻ không có quyền thì báo rõ', () => {
  it('hàm thuần: chỉ báo khi địa chỉ ghi rõ thẻ đó và người dùng không có thẻ đó', () => {
    expect(deniedAdminTabText('nguoi-dung', ['nhat-ky-truy-cap'], '#/quan-tri/nguoi-dung')).toBe(
      'Bạn không có quyền dùng phần "Người dùng" của Quản trị; phần này do người có quyền quản trị làm. Đang mở phần "Nhật ký truy cập" mà bạn được xem.',
    );
    expect(deniedAdminTabText('nguoi-dung', ['nhat-ky-truy-cap'], '#/quan-tri')).toBeNull(); // mở mục Quản trị không ghi thẻ
    expect(deniedAdminTabText('nguoi-dung', ['nguoi-dung', 'nhat-ky-truy-cap'], '#/quan-tri/nguoi-dung')).toBeNull();
    expect(deniedAdminTabText('nguoi-dung', [], '#/quan-tri/nguoi-dung')).toBeNull(); // không có thẻ nào: trang đã báo riêng
  });

  it('ban giám đốc bấm bước "Gán người theo vai trò dự án" (#/quan-tri/nguoi-dung): thấy lời báo, đang mở Nhật ký truy cập', async () => {
    window.location.hash = '#/quan-tri/nguoi-dung';
    const { calls } = mockServer({ '/api/toi': BOARD, '/api/nhat-ky-truy-cap': { tong: 0, trang: 1, soDong: 50, loai: {}, nhom: {}, dong: [] } });
    render(<AdminPage tab="nguoi-dung" />);
    expect(await screen.findByText(/Bạn không có quyền dùng phần "Người dùng" của Quản trị/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith('/api/nguoi-dung'))).toBe(false);
  });
});
