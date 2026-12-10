// docs/73 SX-4: màn hình tem vị trí và trang mở khi quét. Ảnh không tải lúc vừa mở.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { LocationTagsPage } from '../../app/web/src/pages/LocationTagsPage';
import { QrLabelPage } from '../../app/web/src/pages/QrLabelPage';
import { tokenFromScan } from '../../app/web/src/pages/location-scan';
import { mockServer } from './helpers';

const me = (quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });

const scan = {
  loai: 'VI_TRI',
  ten: 'Trụ T12',
  tenLoai: 'Trụ',
  lyTrinh: 'Km12+350',
  tenHangMuc: 'Trụ T12',
  ghiChu: 'Mép trụ',
  anh: [{ id: 'a1', nguon: 'HIEN_TRUONG', ten: 'nut-tru.png', ngay: '2026-12-10', duongAnh: '/anh-hien-truong/a1/anh' }],
  banVe: [{ id: 'bv1', soHieu: 'MB-01', ten: 'Mặt bằng trụ', duongDan: 'du-an/p1/ho-so/ban-ve/bv1' }],
  hoSo: [{ id: 'hs1', ten: 'Biên bản giả lập', soHieu: 'BB-01', duongDan: 'du-an/p1/kho-ho-so/tai-lieu/hs1' }],
  loiDangMo: [{ id: 'i1', so: 'TT-1', tieuDe: 'Nứt bê tông', viTri: 'Trụ T12', tenTrangThai: 'Đang mở', hanSua: '2026-12-20', duongDan: 'du-an/p1/hien-truong/ton-tai/i1' }],
};

beforeEach(() => {
  setToken('tok');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('SX-4: tem vị trí', () => {
  it('đọc mã tem từ đường dẫn QR, không nhận mã công cụ ngắn', () => {
    expect(tokenFromScan('nhan-qr/abcDEF12_-34567890')).toBe('abcDEF12_-34567890');
    expect(tokenFromScan('https://congtruong.example/#/nhan-qr/abcDEF12_-34567890')).toBe('abcDEF12_-34567890');
    expect(tokenFromScan('MAY-01')).toBeNull();
    expect(tokenFromScan('')).toBeNull();
  });

  it('quét tem vị trí mở ảnh, bản vẽ, hồ sơ và lỗi đang mở; tem máy giữ nguyên', async () => {
    mockServer({ '/api/nhan-qr/tok-vi-tri': scan });
    const { unmount } = render(<QrLabelPage token="tok-vi-tri" />);
    expect(await screen.findByRole('heading', { name: 'Ảnh' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bản vẽ' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hồ sơ' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Lỗi đang mở' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'MB-01 — Mặt bằng trụ' })).toHaveAttribute('href', '#/du-an/p1/ho-so/ban-ve/bv1');
    expect(screen.getByText('nut-tru.png')).toBeInTheDocument();
    expect(screen.getByText(/Đang mở/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
    unmount();

    mockServer({ '/api/nhan-qr/tok-may': { loai: 'MAY', ma: 'C01', ten: 'Cẩu giả lập', lichSu: [] } });
    render(<QrLabelPage token="tok-may" />);
    expect(await screen.findByText(/Máy thi công/)).toBeInTheDocument();
  });

  it('lập tem gửi đúng nội dung; người không có quyền không thấy ô lập', async () => {
    const server = mockServer({
      '/api/toi': me(['BAN_VE_SUA']),
      '/api/du-an/p1/tem-vi-tri': [{ id: 't1', ten: 'Trụ T12', tenLoai: 'Trụ', lyTrinh: 'Km12+350', tenHangMuc: 'Trụ T12', dangDung: true, duongDan: 'nhan-qr/abc' }],
      '/api/du-an/p1/hang-muc': [{ id: 'w1', code: 'T12', name: 'Trụ T12', children: [] }],
      '/api/tem-vi-tri/t1': { ...scan, id: 't1', maQr: 'abc', duongDan: 'nhan-qr/abc', lyTrinhTu: 'Km12+350', lyTrinhDen: null, hangMucId: 'w1', dangDung: true, gan: [] },
      'POST /api/du-an/p1/tem-vi-tri': { status: 201, body: { ten: 'Trụ mới' } },
    });
    render(<LocationTagsPage projectId="p1" />);
    expect(await screen.findByRole('heading', { name: 'Tem vị trí' })).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'T12 Trụ T12' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tên vị trí'), { target: { value: 'Trụ mới' } });
    fireEvent.change(screen.getByLabelText('Lý trình từ'), { target: { value: 'Km12+350' } });
    fireEvent.change(screen.getByLabelText('Hạng mục'), { target: { value: 'w1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập tem' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === '/api/du-an/p1/tem-vi-tri')).toBe(true));
    const posted = server.calls.find((call) => call.method === 'POST');
    expect(JSON.parse(String(posted?.body))).toEqual({
      loai: 'TRU', ten: 'Trụ mới', hangMucId: 'w1', lyTrinhTu: 'Km12+350', lyTrinhDen: null, ghiChu: null,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Trụ T12' }));
    expect(await screen.findByRole('link', { name: 'MB-01 — Mặt bằng trụ' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Tem Trụ T12' })).toBeInTheDocument();
  });

  it('người không có quyền sửa bản vẽ hay mở lỗi không thấy ô lập tem', async () => {
    mockServer({
      '/api/toi': me([]),
      '/api/du-an/p1/tem-vi-tri': [],
      '/api/du-an/p1/hang-muc': [],
    });
    render(<LocationTagsPage projectId="p1" />);
    expect(await screen.findByText('Chưa có tem vị trí')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Lập tem' })).toBeNull());
  });
});
