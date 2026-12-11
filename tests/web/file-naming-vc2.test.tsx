// VC-2: màn hình quy ước đặt tên và gợi ý khi chọn tệp. Gợi ý không gửi POST.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { BimProjectPage } from '../../app/web/src/pages/BimPage';
import { FileNameConventionAdmin } from '../../app/web/src/pages/FileNameConventionAdmin';
import { mockServer } from './helpers';

const ENGINEER = {
  id: 'u-kt',
  hoTen: 'Kỹ thuật giả lập',
  vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'BAN_VE_SUA'] }],
  quyenCapRieng: [],
};
const EMPTY = { dauNgan: '-', thuTu: [], loai: [], boMon: [] };
const posts = (server: ReturnType<typeof mockServer>) => server.calls.filter((call) => call.method === 'POST');

beforeEach(() => setToken('token-thu'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('VC-2: quản trị quy ước', () => {
  it('mặc định tắt; lưu khi bấm; thử tên chỉ POST khi bấm nút', async () => {
    const server = mockServer({
      '/api/cau-hinh/quy-uoc-dat-ten-tep': EMPTY,
      'PUT /api/cau-hinh/quy-uoc-dat-ten-tep': () => ({ body: { ...EMPTY, thuTu: ['DU_AN'] } }),
      'POST /api/cau-hinh/quy-uoc-dat-ten-tep/kiem-tra': () => ({ body: { bat: false, khop: true, canhBao: null, tenGoiY: null, mau: '' } }),
    });
    render(<FileNameConventionAdmin />);
    expect(await screen.findByText(/Mặc định chưa đặt quy ước/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Dự án' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu quy ước' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'PUT')).toBe(true));
    const put = server.calls.find((call) => call.method === 'PUT')!;
    expect(JSON.parse(String(put.body)).thuTu).toEqual(['DU_AN']);
    fireEvent.change(screen.getByLabelText('Thử tên tệp'), { target: { value: 'a.pdf' } });
    expect(posts(server)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Thử một tên tệp' }));
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect(posts(server)[0]!.url).toBe('/api/cau-hinh/quy-uoc-dat-ten-tep/kiem-tra');
    expect(JSON.parse(String(posts(server)[0]!.body))).toEqual({ tenTep: 'a.pdf' });
    expect(await screen.findByText(/Quy ước đang tắt, mọi tên đều được/)).toBeInTheDocument();
  });
});

describe('VC-2: gợi ý khi chọn tệp', () => {
  it('hiện tên gợi ý, nút tải vẫn bấm được, không POST', async () => {
    const server = mockServer({
      '/api/toi': ENGINEER,
      '/api/du-an/p1/mo-hinh': [],
      '/api/cau-hinh/quy-uoc-dat-ten-tep': { dauNgan: '-', thuTu: ['DU_AN', 'SO'], loai: [], boMon: [] },
    });
    render(<BimProjectPage projectId="p1" />);
    fireEvent.change(await screen.findByLabelText('Tệp IFC'), { target: { files: [new File(['ISO-10303-21;'], 'c.ifc')] } });
    expect(await screen.findByText(/Tên gợi ý:/)).toHaveTextContent('DUAN-001.ifc');
    expect(screen.getByRole('button', { name: 'Tải lên' })).toBeEnabled();
    expect(posts(server)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Dùng tên gợi ý' }));
    await waitFor(() => expect(screen.queryByText(/Tên gợi ý:/)).toBeNull());
    expect(posts(server)).toHaveLength(0);
  });

  it('không tải được quy ước thì không hiện lỗi', async () => {
    const server = mockServer({ '/api/toi': ENGINEER, '/api/du-an/p1/mo-hinh': [] });
    render(<BimProjectPage projectId="p1" />);
    fireEvent.change(await screen.findByLabelText('Tệp IFC'), { target: { files: [new File(['ISO-10303-21;'], 'c.ifc')] } });
    await waitFor(() => expect(server.calls.some((call) => call.url.includes('quy-uoc-dat-ten-tep'))).toBe(true));
    expect(screen.queryByText(/Tên gợi ý:/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(posts(server)).toHaveLength(0);
  });
});
