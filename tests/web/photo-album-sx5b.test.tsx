// SX-5b (docs/73 mục SX-5): màn hình album ảnh chia sẻ cho chủ đầu tư, tư vấn giám sát — hàm thuần, đường dẫn, menu, trang trong công ty
// (lập album, chọn ảnh theo đợt, chia sẻ có hạn, thu hồi, lượt xem) và trang của tài khoản ngoài (chỉ xem / cho tải). Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { externalPageAllowed } from '../../app/web/src/external/model';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { candidateThumb, PhotoAlbumDetailPage, PhotoAlbumProjectPage, SharedAlbumPage } from '../../app/web/src/pages/PhotoAlbumPage';
import { expiryFromDay, freshCandidates, periodText, shareStateText, vnDateTime, vnDayPlus, type AlbumDetail } from '../../app/web/src/photos/album-model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const detail: AlbumDetail = {
  id: 'a1',
  duAnId: 'p1',
  ten: 'Giao ban tuần 49',
  tuNgay: '2026-12-01T00:00:00.000Z',
  denNgay: '2026-12-07T00:00:00.000Z',
  ghiChu: null,
  duocQuanLy: true,
  anh: [
    { id: 'i1', loai: 'ANH_360', nguonId: 's1', chuThich: 'Trụ T3 sau tháo ván khuôn', thuTu: 1, conTep: true, tenTep: 'tru-t3.png', ngayChup: '2026-12-03T00:00:00.000Z', moTa: 'Điểm Trụ T3' },
    { id: 'i2', loai: 'ANH_HIEN_TRUONG', nguonId: 'f1', chuThich: null, thuTu: 2, conTep: false, tenTep: null, ngayChup: null, moTa: null },
  ],
  chiaSe: [
    { id: 'c1', albumId: 'a1', nguoiDungId: 'u1', nguoiDung: 'Chủ đầu tư giả lập', choTai: false, lyDo: 'Họp giao ban', hetHan: '2026-12-17T16:59:59.000Z', thuHoiLuc: null, soLanMo: 2, moLanCuoi: '2026-12-10T03:05:00.000Z', luc: '2026-12-10T02:00:00.000Z', conHieuLuc: true },
    { id: 'c2', albumId: 'a1', nguoiDungId: 'u2', nguoiDung: 'Tư vấn giám sát giả lập', choTai: true, lyDo: 'Xác nhận khối lượng', hetHan: '2026-12-12T16:59:59.000Z', thuHoiLuc: '2026-12-10T04:00:00.000Z', soLanMo: 0, moLanCuoi: null, luc: '2026-12-10T02:00:00.000Z', conHieuLuc: false },
  ],
};

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('SX-5b: hàm thuần, đường dẫn, menu', () => {
  it('SX-5b: giờ Việt Nam, hạn chia sẻ hết ngày theo giờ Việt Nam, đợt, trạng thái chia sẻ có chữ', () => {
    expect(vnDateTime('2026-12-10T03:05:00.000Z')).toBe('10/12/2026 10:05');
    expect(vnDateTime(null)).toBe('—');
    expect(vnDayPlus(new Date('2026-12-10T18:00:00.000Z'), 7)).toBe('2026-12-18'); // 01:00 ngày 11/12 giờ Việt Nam + 7 ngày
    expect(expiryFromDay('2026-12-17')).toBe('2026-12-17T16:59:59.000Z');
    expect(expiryFromDay('')).toBeNull();
    const f = (v: string) => v.slice(0, 10);
    expect(periodText('2026-12-01', '2026-12-07', f)).toBe('2026-12-01 – 2026-12-07');
    expect(periodText(null, null, f)).toBe('');
    expect(shareStateText({ thuHoiLuc: '2026-12-10', conHieuLuc: false })).toEqual({ text: 'Đã thu hồi', tone: 'nhap' });
    expect(shareStateText({ thuHoiLuc: null, conHieuLuc: false })).toEqual({ text: 'Hết hạn', tone: 'loi' });
    expect(shareStateText({ thuHoiLuc: null, conHieuLuc: true }).text).toBe('Còn hiệu lực');
  });

  it('SX-5b: ảnh ứng viên đã có trong album thì không hiện lại; ảnh thu nhỏ theo loại', () => {
    const fresh = freshCandidates(
      [
        { loai: 'ANH_360', id: 's1', tenTep: 'a', ngayChup: null },
        { loai: 'ANH_HIEN_TRUONG', id: 's1', tenTep: 'b', ngayChup: null },
        { loai: 'ANH_HIEN_TRUONG', id: 'f9', tenTep: 'c', ngayChup: null },
      ],
      detail.anh,
    );
    expect(fresh.map((c) => c.tenTep)).toEqual(['b', 'c']);
    expect(candidateThumb({ loai: 'ANH_360', id: 's1' })).toBe('/anh-360/s1/tep');
    expect(candidateThumb({ loai: 'ANH_HIEN_TRUONG', id: 'f1' })).toBe('/anh-hien-truong/f1/thu-nho');
  });

  it('SX-5b: đường dẫn; mục menu trong công ty và mục riêng của chủ đầu tư, tư vấn giám sát (thầu phụ không có)', () => {
    expect(parseRoute('#/du-an/p1/album-anh')).toEqual({ page: 'album-anh-du-an', id: 'p1' });
    expect(parseRoute('#/album-anh/a1')).toEqual({ page: 'album-anh', id: 'a1' });
    expect(parseRoute('#/album-duoc-chia-se')).toEqual({ page: 'album-duoc-chia-se', shareId: null });
    expect(parseRoute('#/album-duoc-chia-se/c1')).toEqual({ page: 'album-duoc-chia-se', shareId: 'c1' });
    const ids = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.id));
    const inside = ids({ vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] });
    expect(inside).toContain('album-anh');
    expect(inside).not.toContain('album-duoc-chia-se');
    for (const vaiTro of ['CHU_DAU_TU', 'TU_VAN_GIAM_SAT']) {
      const me = { taiKhoanNgoai: true, vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM'] }] };
      expect(ids(me)).toContain('album-duoc-chia-se');
      expect(ids(me)).not.toContain('album-anh');
      expect(externalPageAllowed('album-duoc-chia-se', me)).toBe(true);
      expect(externalPageAllowed('album-anh', me)).toBe(false);
      expect(externalPageAllowed('album-anh-du-an', me)).toBe(false);
    }
    const sub = { taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] };
    expect(ids(sub)).not.toContain('album-duoc-chia-se');
    expect(externalPageAllowed('album-duoc-chia-se', sub)).toBe(false);
  });
});

describe('SX-5b: trang trong công ty', () => {
  it('SX-5b: danh sách album; người được quản lý lập album mới theo đợt rồi mở album', async () => {
    const server = mockServer({
      '/api/du-an/p1/album-anh': { duocQuanLy: true, album: [{ id: 'a1', duAnId: 'p1', ten: 'Giao ban tuần 49', tuNgay: '2026-12-01', denNgay: '2026-12-07', ghiChu: null, luc: '2026-12-10T02:00:00.000Z', soAnh: 2, soChiaSeConHieuLuc: 1 }] },
      'POST /api/du-an/p1/album-anh': { id: 'a2', ten: 'Xác nhận khối lượng đợt 3' },
    });
    render(<PhotoAlbumProjectPage projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Album ảnh của dự án' });
    const row = within(table).getAllByRole('row')[1]!;
    expect(within(row).getByRole('link', { name: 'Giao ban tuần 49' })).toHaveAttribute('href', '#/album-anh/a1');
    expect(row).toHaveTextContent('01/12/2026 – 07/12/2026');

    fireEvent.change(screen.getByLabelText(/^Tên album/), { target: { value: 'Xác nhận khối lượng đợt 3' } });
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-12-08' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập album' }));
    await waitFor(() => expect(window.location.hash).toBe('#/album-anh/a2'));
    const post = server.calls.find((c) => c.method === 'POST');
    expect(JSON.parse(String(post!.body))).toEqual({ ten: 'Xác nhận khối lượng đợt 3', tuNgay: '2026-12-08' });
  });

  it('SX-5b: người không được quản lý chỉ xem danh sách, không có form lập', async () => {
    mockServer({ '/api/du-an/p1/album-anh': { duocQuanLy: false, album: [] } });
    render(<PhotoAlbumProjectPage projectId="p1" />);
    expect(await screen.findByText('Chưa có album nào.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lập album' })).toBeNull();
  });

  it('SX-5b: album — ảnh, ảnh gốc đã xóa có chữ báo; bảng chia sẻ có trạng thái bằng chữ, thu hồi; bảng lượt xem', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const server = mockServer({
      '/api/album-anh/a1': detail,
      '/api/album-anh/a1/luot-xem': [{ luc: '2026-12-10T03:05:00.000Z', nguoiDungId: 'u1', nguoiDung: 'Chủ đầu tư giả lập', thaoTac: 'XEM_ANH', anhId: 'i1', chiaSeId: 'c1' }],
      'POST /api/album-anh/chia-se/c1/thu-hoi': { body: { id: 'c1' } },
    });
    render(<PhotoAlbumDetailPage albumId="a1" />);
    expect(await screen.findByRole('heading', { name: /Giao ban tuần 49/ })).toBeInTheDocument();
    expect(screen.getByText('Trụ T3 sau tháo ván khuôn')).toBeInTheDocument();
    expect(screen.getByText(/Ảnh gốc đã bị xóa/)).toBeInTheDocument();

    const shares = screen.getByRole('table', { name: 'Chia sẻ album' });
    const [, first, second] = within(shares).getAllByRole('row');
    expect(first).toHaveTextContent('Còn hiệu lực');
    expect(first).toHaveTextContent('Chỉ xem');
    expect(first).toHaveTextContent('17/12/2026 23:59');
    expect(second).toHaveTextContent('Đã thu hồi');
    expect(within(second!).queryByRole('button', { name: 'Thu hồi' })).toBeNull();
    fireEvent.click(within(first!).getByRole('button', { name: 'Thu hồi' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/album-anh/chia-se/c1/thu-hoi')).toBe(true));

    const views = await screen.findByRole('table', { name: 'Lượt xem album' });
    expect(views).toHaveTextContent('Chủ đầu tư giả lập');
    expect(views).toHaveTextContent('Xem ảnh');
    expect(views).toHaveTextContent('10/12/2026 10:05');
  });

  it('SX-5b: chọn ảnh theo đợt — mặc định khoảng ngày của album, ẩn ảnh đã có, gửi ảnh đã chọn kèm chú thích', async () => {
    const server = mockServer({
      '/api/album-anh/a1': detail,
      '/api/album-anh/a1/luot-xem': [],
      '/api/du-an/p1/album-anh/anh-ung-vien': {
        anh: [
          { loai: 'ANH_360', id: 's1', tenTep: 'tru-t3.png', ngayChup: '2026-12-03T00:00:00.000Z', moTa: 'Điểm Trụ T3' },
          { loai: 'ANH_HIEN_TRUONG', id: 'f7', tenTep: 'be-tong-mo-m2.png', ngayChup: '2026-12-05T02:00:00.000Z', nguon: 'SiteDiary' },
        ],
        gioiHan: 300,
      },
      'POST /api/album-anh/a1/anh': { status: 201, body: { daThem: 1, boQuaTrung: 0 } },
    });
    render(<PhotoAlbumDetailPage albumId="a1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm ảnh' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Chọn be-tong-mo-m2.png');
    expect(server.calls.some((c) => c.url === '/api/du-an/p1/album-anh/anh-ung-vien?tu=2026-12-01&den=2026-12-07')).toBe(true);
    expect(within(dialog).queryByText('Chọn tru-t3.png')).toBeNull(); // đã có trong album
    expect(within(dialog).getByText(/Nhật ký thi công/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByLabelText('Chọn be-tong-mo-m2.png'));
    fireEvent.change(within(dialog).getByLabelText('Chú thích cho be-tong-mo-m2.png'), { target: { value: 'Đổ bê tông mố M2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm 1 ảnh vào album' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/album-anh/a1/anh')).toBe(true));
    const post = server.calls.find((c) => c.method === 'POST' && c.url === '/api/album-anh/a1/anh')!;
    expect(JSON.parse(String(post.body))).toEqual({ anh: [{ loai: 'ANH_HIEN_TRUONG', id: 'f7', chuThich: 'Đổ bê tông mố M2' }] });
  });

  it('SX-5b: chia sẻ — chọn chủ đầu tư, tư vấn giám sát máy chủ trả; hạn gửi hết ngày giờ Việt Nam; lỗi của máy chủ hiện nguyên văn', async () => {
    const server = mockServer({
      '/api/album-anh/a1': detail,
      '/api/album-anh/a1/luot-xem': [],
      '/api/album-anh/a1/nguoi-nhan': [{ id: 'u1', hoTen: 'Chủ đầu tư giả lập', vaiTro: ['CHU_DAU_TU'] }],
      'POST /api/album-anh/a1/chia-se': (init: RequestInit | undefined) => {
        const body = JSON.parse(String(init?.body));
        return body.lyDo ? { status: 201, body: { id: 'c9' } } : { status: 400, body: { message: 'Phải ghi lý do chia sẻ.' } };
      },
    });
    render(<PhotoAlbumDetailPage albumId="a1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Chia sẻ' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(await within(dialog).findByLabelText(/^Người nhận/), { target: { value: 'u1' } });
    fireEvent.change(within(dialog).getByLabelText(/^Hạn đến hết ngày/), { target: { value: '2026-12-17' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chia sẻ' }));
    expect(await within(dialog).findByText(/Phải ghi lý do chia sẻ/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/^Lý do chia sẻ/), { target: { value: 'Họp giao ban tuần 49' } });
    fireEvent.click(within(dialog).getByLabelText(/Cho tải ảnh về/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chia sẻ' }));
    await waitFor(() => expect(server.calls.filter((c) => c.method === 'POST').length).toBe(2));
    const last = server.calls.filter((c) => c.method === 'POST')[1]!;
    expect(JSON.parse(String(last.body))).toEqual({ nguoiDungId: 'u1', hetHan: '2026-12-17T16:59:59.000Z', lyDo: 'Họp giao ban tuần 49', choTai: true });
  });
});

describe('SX-5b: trang của tài khoản ngoài', () => {
  it('SX-5b: danh sách album được chia sẻ, bấm mở', async () => {
    mockServer({ '/api/album-anh/duoc-chia-se': [{ id: 'c1', ten: 'Giao ban tuần 49', tuNgay: null, denNgay: null, soAnh: 2, choTai: false, hetHan: '2026-12-17T16:59:59.000Z' }] });
    render(<SharedAlbumPage shareId={null} />);
    const link = await screen.findByRole('link', { name: 'Giao ban tuần 49' });
    expect(link).toHaveAttribute('href', '#/album-duoc-chia-se/c1');
    expect(screen.getByRole('table')).toHaveTextContent('Chỉ xem');
  });

  it('SX-5b: chỉ xem thì không có nút tải; cho tải thì có; không hiện mã ảnh gốc', async () => {
    const album = {
      id: 'c1', ten: 'Giao ban tuần 49', tuNgay: null, denNgay: null, ghiChu: null, choTai: false, hetHan: '2026-12-17T16:59:59.000Z',
      anh: [{ id: 'i1', loai: 'ANH_360', tenTep: 'tru-t3.png', ngayChup: '2026-12-03T00:00:00.000Z', chuThich: 'Trụ T3', moTa: null }],
    };
    mockServer({ '/api/album-anh/duoc-chia-se/c1': album });
    const { unmount } = render(<SharedAlbumPage shareId="c1" />);
    expect(await screen.findByText('Trụ T3')).toBeInTheDocument();
    expect(screen.getByText(/chỉ cho xem, không cho tải/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tải ảnh' })).toBeNull();
    unmount();

    const server = mockServer({ '/api/album-anh/duoc-chia-se/c1': { ...album, choTai: true } });
    render(<SharedAlbumPage shareId="c1" />);
    expect(await screen.findByRole('button', { name: 'Tải ảnh' })).toBeInTheDocument();
    expect(server.calls.some((c) => c.url === '/api/album-anh/duoc-chia-se/c1/anh/i1/tep?xem=1')).toBe(true);
  });

  it('SX-5b: chia sẻ hết hạn hoặc thu hồi — hiện lời báo của máy chủ', async () => {
    mockServer({ '/api/album-anh/duoc-chia-se/c1': () => ({ status: 403, body: { message: 'Chia sẻ album không còn hiệu lực (đã hết hạn, đã thu hồi) hoặc không dành cho bạn.' } }) });
    render(<SharedAlbumPage shareId="c1" />);
    expect(await screen.findByText(/không còn hiệu lực/)).toBeInTheDocument();
  });
});
