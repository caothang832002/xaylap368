// Việc 9: khung ứng dụng web — đăng nhập, điều hướng, trạng thái máy chủ.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, ServerStatus } from '../../app/web/src/App';
import { setToken } from '../../app/web/src/api';
import { mockServer } from './helpers';

const healthy = async () => ({ trangThai: 'ok' as const, coSoDuLieu: 'ok' as const, thoiDiem: '' });

beforeEach(() => {
  setToken(null);
  window.location.hash = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Khung web', () => {
  it('báo trạng thái máy chủ bằng tiếng Việt khi kết nối được và khi lỗi', async () => {
    render(<ServerStatus loadHealth={healthy} />);
    expect(await screen.findByText('Máy chủ và cơ sở dữ liệu: hoạt động bình thường.')).toBeInTheDocument();
    render(
      <ServerStatus
        loadHealth={async () => {
          throw new Error('Máy chủ trả lỗi 503.');
        }}
      />,
    );
    expect(await screen.findByText('Không kết nối được máy chủ: Máy chủ trả lỗi 503.')).toBeInTheDocument();
  });

  it('chưa đăng nhập thì hiện màn hình đăng nhập; đăng nhập đúng thì người nội bộ vào trang Hôm nay', async () => {
    const server = mockServer({
      'POST /api/dang-nhap': (init: RequestInit | undefined) => {
        const body = JSON.parse(String(init?.body));
        return body.matKhau === 'dung' ? { body: { token: 'tok', nguoiDung: { hoTen: 'Kế toán giả lập' } } } : { status: 401, body: { message: 'Tên đăng nhập hoặc mật khẩu không đúng.' } };
      },
      '/api/toi': { hoTen: 'Kế toán giả lập' },
      '/api/trang-dau': { trang: 'HOM_NAY', macDinh: true, doiDuoc: true, luaChon: ['HOM_NAY', 'TONG_QUAN', 'DU_AN'] },
      '/api/hom-nay': { kpi: { quaHan: 0, denHanHomNay: 0, choToiXuLy: 0, nhacHanChuaDoc: 0 }, muc: [], nhom: { TOI_LAM: [], TOI_DUYET: [], TOI_GIAO: [], TOI_THEO_DOI: [] }, loiNguon: [], keHoachTuan: { coPhanHe: false, ghiChu: 'Phân hệ kế hoạch kỳ chưa có.', tu: '2026-11-23', den: '2026-11-29', keHoach: [] }, banTinSang: { coPhanHe: false, ghiChu: 'Phân hệ bản tin sáng chưa có.' }, duAnGanDay: [], lamNhanh: [], duAnDangChon: null, ghiChuLamNhanh: 'Chọn dự án để hiện nút làm nhanh.', nhacHan: { chuaDoc: 0, muc: [] } },
      '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập', location: null, fundingSource: 'DAU_TU_CONG', workGrade: 'II', investor: { name: 'Ban QLDA giả lập' } }],
    });
    render(<App loadHealth={healthy} />);
    expect(screen.getByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'ketoan' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'sai' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tên đăng nhập hoặc mật khẩu không đúng.');

    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'dung' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect(await screen.findByRole('heading', { name: 'Hôm nay' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/hom-nay');
    // Mọi lệnh gọi sau đăng nhập đều gửi mã thông báo.
    await waitFor(() => expect(server.fetchMock).toHaveBeenCalledWith('/api/du-an', expect.objectContaining({ headers: { Authorization: 'Bearer tok' } })));
  });

  it('máy chủ báo hết phiên (401) thì quay về màn hình đăng nhập', async () => {
    setToken('het-han');
    mockServer({
      '/api/toi': () => ({ status: 401, body: { message: 'Chưa đăng nhập hoặc phiên đăng nhập đã hết hạn.' } }),
      '/api/du-an': () => ({ status: 401, body: { message: 'Chưa đăng nhập hoặc phiên đăng nhập đã hết hạn.' } }),
    });
    render(<App loadHealth={healthy} />);
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
  });
});
