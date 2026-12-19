// docs/73 SX-4: màn hình tem vị trí và trang mở khi quét. Ảnh không tải lúc vừa mở.
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QrCode, scanUrl } from '../../app/web/src/components/ui';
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

describe('GY-0022, GY-0023: quét, in và gắn mục vào tem vị trí', () => {
  const routes = {
    '/api/toi': me(['BAN_VE_SUA']),
    '/api/du-an/p1/tem-vi-tri': [{ id: 't1', ten: 'Trụ T12', tenLoai: 'Trụ', lyTrinh: 'Km12+350', tenHangMuc: 'Trụ T12', dangDung: true, duongDan: 'nhan-qr/abc' }],
    '/api/du-an/p1/hang-muc': [],
    '/api/tem-vi-tri/t1': { ...scan, id: 't1', maQr: 'abc', duongDan: 'nhan-qr/abc', dangDung: true, gan: [] },
    '/api/du-an/p1/ban-ve': [{ id: 'bv1', soHieu: 'MB-01', ten: 'Mặt bằng trụ' }],
    '/api/anh-hien-truong': { ngay: [{ ngay: '2026-12-10', anh: [{ id: 'a1', tenTep: 'nut-tru.png', chungTu: { nhan: 'Tồn tại TT-1' } }] }] },
    '/api/du-an/p1/nghiem-thu/bien-ban': [
      { id: 'nt1', number: 'NT-01', date: '2026-12-18T00:00:00.000Z', location: 'Trụ T12', status: 'DA_KY', version: 2 },
      { id: 'nt2', number: 'NT-02', date: '2026-12-18T00:00:00.000Z', location: null, status: 'HUY', version: 1 },
    ],
    '/api/kho-ho-so/tim': { ketQua: [{ taiLieuId: 'hs1', ten: 'Biên bản giả lập', soVanBan: 'BB-01' }, { taiLieuId: 'hs1', ten: 'Biên bản giả lập', soVanBan: 'BB-01' }] },
    'POST /api/tem-vi-tri/t1/gan': { status: 201, body: { daGan: true } },
  };
  const openTag = async () => {
    const server = mockServer(routes);
    render(<LocationTagsPage projectId="p1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Trụ T12' }));
    await screen.findByRole('heading', { name: 'Gắn mục' });
    return server;
  };

  it('mã QR trên màn hình và trên bản in là đường dẫn đầy đủ để camera thường mở được', async () => {
    await openTag();
    const full = render(<QrCode value={`${window.location.origin}/#/nhan-qr/abc`} label="mẫu" />);
    const expected = full.container.querySelector('path')?.getAttribute('d');
    expect(screen.getByRole('img', { name: 'Tem Trụ T12' }).querySelector('path')).toHaveAttribute('d', expected);
    const printed = document.querySelector('body > .ui-tem-in');
    expect(printed?.querySelector('path')).toHaveAttribute('d', expected);
    expect(printed).toHaveTextContent('Trụ T12');
    expect(printed).toHaveTextContent('Km12+350');
    expect(tokenFromScan(scanUrl('nhan-qr/abc', 'https://368.example.test'))).toBe('abc');
  });

  it('gắn bản vẽ, ảnh, hồ sơ bằng cách chọn trong danh sách, không phải gõ mã', async () => {
    const server = await openTag();
    const posted = () => server.calls.filter((call) => call.method === 'POST' && call.url.endsWith('/gan')).map((call) => JSON.parse(String(call.body)));
    const pick = async (option: string, id: string) => {
      await screen.findByRole('option', { name: option });
      fireEvent.change(screen.getByLabelText('Chọn mục cần gắn'), { target: { value: id } });
      const before = posted().length;
      fireEvent.click(screen.getByRole('button', { name: 'Gắn' }));
      await waitFor(() => expect(posted()).toHaveLength(before + 1));
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Gắn' })).toBeNull());
      await screen.findByLabelText('Loại mục');
    };
    expect(screen.queryByLabelText('Mã đối tượng')).toBeNull();
    await pick('MB-01 — Mặt bằng trụ', 'bv1');
    fireEvent.change(screen.getByLabelText('Loại mục'), { target: { value: 'ANH' } });
    await pick('10/12/2026 — Tồn tại TT-1 — nut-tru.png', 'a1');
    fireEvent.change(screen.getByLabelText('Loại mục'), { target: { value: 'HO_SO' } });
    fireEvent.change(screen.getByLabelText('Tìm hồ sơ của dự án'), { target: { value: 'bien ban' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm hồ sơ' }));
    await pick('Biên bản giả lập · BB-01', 'hs1');
    expect(posted()).toEqual([{ loai: 'BAN_VE', doiTuongId: 'bv1' }, { loai: 'ANH', doiTuongId: 'a1' }, { loai: 'HO_SO', doiTuongId: 'hs1' }]);
  });

  it('GY-0023b: gắn biên bản nghiệm thu bằng cách chọn trong danh sách, bỏ biên bản đã hủy', async () => {
    const server = await openTag();
    fireEvent.change(screen.getByLabelText('Loại mục'), { target: { value: 'NGHIEM_THU' } });
    await screen.findByRole('option', { name: 'NT-01 (phiên bản 2) — 18/12/2026 — Trụ T12 — Đã ký' });
    expect(screen.queryByRole('option', { name: /NT-02/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Chọn mục cần gắn'), { target: { value: 'nt1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gắn' }));
    await waitFor(() => {
      const post = server.calls.find((call) => call.method === 'POST' && call.url.endsWith('/gan'));
      expect(JSON.parse(String(post?.body))).toEqual({ loai: 'NGHIEM_THU', doiTuongId: 'nt1' });
    });
  });

  it('GY-0023b: quét tem thấy biên bản nghiệm thu, bấm mở được; bản đã bị thay thì ghi rõ', async () => {
    mockServer({
      '/api/nhan-qr/tok-nt': {
        ...scan,
        nghiemThu: [
          { id: 'nt1', so: 'NT-01', ngay: '2026-12-18', viTri: null, tenTrangThai: 'Đã ký', tenKetLuan: 'Đạt', daThayThe: true, duongDan: 'nghiem-thu/nt1' },
        ],
      },
    });
    render(<QrLabelPage token="tok-nt" />);
    const link = await screen.findByRole('link', { name: 'NT-01' });
    expect(link).toHaveAttribute('href', '#/nghiem-thu/nt1');
    expect(link.closest('li')).toHaveTextContent('NT-01 · 18/12/2026 · Đã ký · Đạt · đã có phiên bản mới thay thế');
  });

  it('in ở trang khác không bị ẩn trắng: kiểu in tem công cụ chỉ áp khi đang mở hộp in tem đó', () => {
    const css = readFileSync('app/web/src/tools/tools.css', 'utf8');
    expect(css).toContain('body:has(.cc-in) * { visibility: hidden; }');
    expect(css).not.toMatch(/(^|[\s{}])body \* \{/);
  });
});
