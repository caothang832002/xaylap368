// docs/73 SX-2: màn hình điểm chụp cố định, xem theo ngày, so hai ngày cạnh nhau. Bộ xem three không chạy ở đây.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { Photo360Page } from '../../app/web/src/pages/Photo360Page';
import { mockServer, type Handler } from './helpers';

vi.mock('../../app/web/src/photos/Photo360View', () => ({
  Photo360View: ({ label }: { label: string }) => <div>Bộ xem {label}</div>,
}));

const me = (quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });

const point = {
  id: 'd1',
  ten: 'Mố M1',
  phienBanId: 'rev-1',
  xPhanVan: 1000,
  yPhanVan: 2000,
  ghiChu: null,
  anh: [
    { id: 'a1', ngay: '2026-12-01T00:00:00.000Z', canhBaoTyLe: null },
    { id: 'a2', ngay: '2026-12-08T00:00:00.000Z', canhBaoTyLe: 'Tỷ lệ lệch' },
  ],
};

beforeEach(() => {
  setToken('tok');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('SX-2: điểm chụp cố định', () => {
  it('ghim điểm trên mặt bằng, xem một ngày và mở hai ngày cạnh nhau', async () => {
    const server = mockServer({
      '/api/toi': me(['BAN_VE_SUA']),
      '/api/du-an/p1/anh-360': { anh: [], diem: [] },
      '/api/du-an/p1/ban-ve': [{ id: 'bv1', soHieu: 'MB-01', ten: 'Mặt bằng tầng 1', banHienHanh: { id: 'rev-1', kyHieu: 'A' } }],
      '/api/ban-ve/bv1': {
        phienBan: [
          { id: 'rev-0', thuTu: 1, kyHieu: '0', loai: 'THIET_KE', trangThai: 'HUY' },
          { id: 'rev-1', thuTu: 2, kyHieu: 'A', loai: 'THIET_KE', trangThai: 'DA_DUYET', laBanHienHanh: true },
          { id: 'rev-2', thuTu: 3, kyHieu: 'B', loai: 'DIEU_CHINH', trangThai: 'NHAP' },
        ],
      },
      '/api/du-an/p1/diem-chup-360': { diem: [point] },
      '/api/du-an/p1/diem-chup-360/theo-ngay': ((...args: Parameters<Handler>) => {
        const ngay = new URL(args[1], 'http://x').searchParams.get('ngay');
        return {
          body: {
            ngay,
            diem: [
              { id: 'd1', ten: 'Mố M1', phienBanId: 'rev-1', xPhanVan: 1000, yPhanVan: 2000, anh: ngay === '2026-12-01' ? point.anh[0] : null },
              { id: 'd2', ten: 'Trụ T2', phienBanId: 'rev-1', xPhanVan: 4000, yPhanVan: 4000, anh: null },
            ],
          },
        };
      }) satisfies Handler,
      '/api/diem-chup-360/d1/so': {
        diem: { ten: 'Mố M1' },
        trai: point.anh[0],
        phai: point.anh[1],
      },
      'POST /api/du-an/p1/diem-chup-360': { status: 201, body: { id: 'd3', ten: 'Trụ T3', anh: [] } },
    });
    render(<Photo360Page projectId="p1" />);
    fireEvent.click(screen.getByRole('tab', { name: 'Điểm chụp cố định' }));
    expect(await screen.findByRole('cell', { name: 'Mố M1' })).toBeInTheDocument();
    expect(screen.getByText('2026-12-01, 2026-12-08')).toBeInTheDocument();

    // Chọn bản vẽ thì phiên bản đang dùng được chọn sẵn; bản đã hủy không hiện; bản chưa duyệt ghi rõ.
    fireEvent.change(screen.getAllByLabelText('Mặt bằng')[0], { target: { value: 'bv1' } });
    const revision = (await screen.findAllByLabelText('Phiên bản')).at(-1) as HTMLSelectElement;
    await waitFor(() => expect(revision.value).toBe('rev-1'));
    expect([...revision.options].map((o) => o.textContent)).toEqual(['Phiên bản B (điều chỉnh, chưa duyệt)', 'Phiên bản A (thiết kế, đang dùng)']);
    const frame = screen.getByRole('application', { name: 'Mặt bằng' });
    frame.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100, toJSON: () => ({}) });
    fireEvent.click(frame, { clientX: 50, clientY: 25 });
    expect(screen.getByText(/2500 \/ 2500 phần vạn/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tên điểm'), { target: { value: 'Trụ T3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghim điểm' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === '/api/du-an/p1/diem-chup-360')).toBe(true));
    const posted = server.calls.find((call) => call.method === 'POST');
    expect(JSON.parse(String(posted?.body))).toMatchObject({ phienBanId: 'rev-1', ten: 'Trụ T3', xPhanVan: 2500, yPhanVan: 2500 });

    fireEvent.click(screen.getByRole('button', { name: 'Chọn' }));
    fireEvent.change(screen.getByLabelText('Ngày trước'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Ngày sau'), { target: { value: '2026-12-08' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mở so hai ngày' }));
    expect(await screen.findByText('Bộ xem Ngày trước 2026-12-01')).toBeInTheDocument();
    expect(screen.getByText('Bộ xem Ngày sau 2026-12-08')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Ngày muốn xem'), { target: { value: '2026-12-01' } });
    expect(await screen.findByText(/Mố M1: có ảnh/)).toBeInTheDocument();
    expect(screen.getByText(/Trụ T2: chưa chụp/)).toBeInTheDocument();
  });

  it('người không có quyền sửa bản vẽ không thấy ô ghim điểm', async () => {
    mockServer({
      '/api/toi': me([]),
      '/api/du-an/p1/anh-360': { anh: [], diem: [] },
      '/api/du-an/p1/ban-ve': [],
      '/api/du-an/p1/diem-chup-360': { diem: [] },
    });
    render(<Photo360Page projectId="p1" />);
    fireEvent.click(screen.getByRole('tab', { name: 'Điểm chụp cố định' }));
    expect(await screen.findByText('Chưa có điểm chụp')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ghim điểm' })).toBeNull());
  });
});
