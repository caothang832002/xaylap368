// M28-11 (docs/61 mục 4.6, 6 số 3; kiểm thử M28 số 12 phần giao diện; PL-07): màn hình Bản vẽ số — danh mục theo hạng mục, nhãn trạng thái,
// bản bị thay thế (băng đỏ, chữ ĐÃ BỊ THAY THẾ chỉ trên bản xem, tải cần xác nhận), người theo dõi, chưa xác nhận, thông báo "Đã xem".
// Giao diện không tự tính: mọi trạng thái, cờ do máy chủ giả lập trả. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { defaultComparePair, downloadPath, isFollowing, nodeDrawingCount, useStatusLabel, viewerKind, viewPath, type Catalog, type FileFlags, type Watchers } from '../../app/web/src/dossier/drawing-catalog';
import { DrawingsTab } from '../../app/web/src/pages/DossierPage';
import { mockServer } from './helpers';

const perms = (id: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'X', duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const ENGINEER = perms('u-kt', ['BAN_VE_SUA']);
const CHIEF = perms('u-cht', ['BAN_VE_SUA', 'BAN_VE_DUYET']);
const VIEWER = perms('u-xem', []);
const sent = (server: ReturnType<typeof mockServer>, method: string) => server.calls.filter((c) => c.method === method);

const drawing = (id: string, soHieu: string, trangThaiSuDung: string, extra: Record<string, unknown> = {}) => ({
  id, soHieu, ten: `Bản vẽ ${soHieu} (giả lập)`, trangThaiSuDung, nhanTrangThai: ({ DANG_THI_CONG: 'Đang thi công', BI_THAY_THE: 'Bị thay thế', HOAN_CONG: 'Hoàn công', NHAP: 'Nháp' } as Record<string, string>)[trangThaiSuDung],
  banDangThiCong: trangThaiSuDung === 'DANG_THI_CONG' ? { id: `${id}-b`, kyHieu: 'B', loai: 'DIEU_CHINH', ngayDuyet: '2026-09-10T00:00:00.000Z', vanBanDuyet: 'CV-22/2026 (giả lập)' } : null,
  banHoanCong: null, soBanBiThayThe: 1, soBanChoDuyet: 0, ...extra,
});
const CATALOG: Catalog = {
  soBanVe: 3,
  hangMuc: [
    { hangMucId: 'w1', ma: 'CAU', ten: 'Cầu chính', boMon: [{ ten: 'Kết cấu', banVe: [drawing('bv1', 'KC-T2-01', 'DANG_THI_CONG'), drawing('bv2', 'KC-T3-01', 'BI_THAY_THE', { soBanBiThayThe: 2 })] }] },
    { hangMucId: null, ma: null, ten: 'Chưa gắn hạng mục', boMon: [{ ten: 'Chưa ghi bộ môn', banVe: [drawing('bv3', 'KT-01', 'HOAN_CONG', { banHoanCong: { id: 'bv3-h', kyHieu: 'HC', ngayDuyet: '2026-10-01T00:00:00.000Z', vanBanDuyet: 'BB-HC-01 (giả lập)' }, soBanBiThayThe: 0, soBanChoDuyet: 1 })] }] },
  ],
};
const HEADERS = [{ id: 'bv1', projectId: 'p1', soHieu: 'KC-T2-01', ten: 'Bản vẽ KC-T2-01 (giả lập)', boMon: 'Kết cấu', hangMucId: 'w1', soPhienBan: 2, banHienHanh: null, banHoanCong: null, soBanChoDuyet: 0 }];
const WATCHERS: Watchers = {
  nguoiTheoDoi: [{ id: 'wt1', nguoiDung: 'Kỹ thuật giả lập', nguoiDungId: 'u-kt', phamVi: 'BAN_VE', banVeId: 'bv1', hangMucId: null, nguon: 'DA_TAI_BAN_CU', luc: '2026-10-02T02:00:00.000Z' }],
  macDinhTheoVaiTro: [{ nguoiDung: 'Chỉ huy giả lập', nguoiDungId: 'u-cht', vaiTro: 'CHI_HUY_TRUONG', nguon: 'MAC_DINH_VAI_TRO' }],
};

beforeEach(() => {
  setToken('token-thu');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M28-11: hàm thuần', () => {
  it('nhãn lấy theo máy chủ (không có thì nhãn dự phòng), số bản vẽ theo hạng mục, đường dẫn xem và tải, loại khung xem', () => {
    expect(useStatusLabel('BI_THAY_THE', 'Bị thay thế')).toBe('Bị thay thế');
    expect(useStatusLabel('HOAN_CONG')).toBe('Hoàn công');
    expect(nodeDrawingCount(CATALOG.hangMuc[0])).toBe(2);
    expect(viewPath('r1', 'f1')).toBe('/ban-ve/phien-ban/r1/tep/f1/xem');
    expect(downloadPath('r1', 'f1', false)).toBe('/ban-ve/phien-ban/r1/tep/f1/tai');
    expect(downloadPath('r1', 'f1', true)).toBe('/ban-ve/phien-ban/r1/tep/f1/tai?xacNhan=1');
    expect([viewerKind('application/pdf'), viewerKind('image/png'), viewerKind('application/acad')]).toEqual(['pdf', 'anh', null]);
  });

  it('theo dõi: chỉ tính dòng của chính mình đúng phạm vi; cặp so sánh mặc định là hai bản đã duyệt mới nhất', () => {
    expect(isFollowing(WATCHERS, 'u-kt', { phamVi: 'BAN_VE', banVeId: 'bv1' })).toBe(true);
    expect(isFollowing(WATCHERS, 'u-kt', { phamVi: 'BAN_VE', banVeId: 'bv2' })).toBe(false);
    expect(isFollowing(WATCHERS, 'u-cht', { phamVi: 'BAN_VE', banVeId: 'bv1' })).toBe(false);
    expect(isFollowing(null, 'u-kt', { phamVi: 'DU_AN' })).toBe(false);
    expect(defaultComparePair([{ id: 'a', thuTu: 1, trangThai: 'DA_DUYET' }, { id: 'b', thuTu: 2, trangThai: 'DA_DUYET' }, { id: 'c', thuTu: 3, trangThai: 'NHAP' }])).toEqual(['a', 'b']);
    expect(defaultComparePair([{ id: 'a', thuTu: 1, trangThai: 'DA_DUYET' }])).toEqual([null, 'a']);
  });
});

describe('M28-11: danh mục theo hạng mục', () => {
  const routes = (me: unknown, extra: Record<string, unknown> = {}) => ({ '/api/toi': me, '/api/du-an/p1/ban-ve': HEADERS, '/api/du-an/p1/ban-ve/danh-muc': CATALOG, '/api/du-an/p1/hang-muc': [], '/api/tep': [], ...extra });

  it('hạng mục → bộ môn → số hiệu; nhãn trạng thái theo máy chủ (bị thay thế gạch ngang), phiên bản đang thi công, ngày, văn bản duyệt, số bản bị thay thế', async () => {
    mockServer(routes(VIEWER));
    render(<DrawingsTab projectId="p1" itemId={null} />);
    expect(await screen.findByText('CAU — Cầu chính (2 bản vẽ)')).toBeInTheDocument();
    expect(screen.getByText('Chưa gắn hạng mục (1 bản vẽ)')).toBeInTheDocument();
    expect(screen.getByText('Bộ môn: Kết cấu')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Bản vẽ Cầu chính — Kết cấu' });
    const [, active, replaced] = within(table).getAllByRole('row');
    expect(active).toHaveTextContent('Đang thi công');
    expect(active).toHaveTextContent('B');
    expect(active).toHaveTextContent('CV-22/2026 (giả lập)');
    expect(within(active).getByRole('link', { name: 'KC-T2-01' })).toHaveAttribute('href', '#/du-an/p1/ho-so/ban-ve/bv1');
    expect(within(replaced).getByText('Bị thay thế')).toHaveClass('ui-gach-ngang');
    expect(replaced).toHaveTextContent('2');
    const asBuilt = within(screen.getByRole('table', { name: 'Bản vẽ Chưa gắn hạng mục — Chưa ghi bộ môn' })).getAllByRole('row')[1];
    expect(asBuilt).toHaveTextContent('Hoàn công');
    expect(asBuilt).toHaveTextContent('HC (hoàn công)');
    expect(asBuilt).toHaveTextContent('1 bản');
    // Người chỉ xem: không có danh sách người theo dõi, không có danh sách chưa xác nhận (máy chủ từ chối).
    expect(screen.queryByText(/Người theo dõi bản vẽ/)).toBeNull();
    expect(screen.queryByText(/Chưa xác nhận đã xem bản mới/)).toBeNull();
  });

  it('máy chủ không trả danh mục (tài khoản ngoài, lỗi) thì quay về bảng phẳng như cũ', async () => {
    mockServer({ '/api/toi': VIEWER, '/api/du-an/p1/ban-ve': HEADERS });
    render(<DrawingsTab projectId="p1" itemId={null} />);
    expect(await screen.findByRole('table', { name: 'Bản vẽ của công trình' })).toBeInTheDocument();
  });

  it('thông báo "Có bản vẽ mới": bấm "Đã xem" gửi đúng API rồi danh sách tải lại', async () => {
    let pending = [{ phienBanId: 'r9', banVeId: 'bv1', soHieu: 'KC-T2-01', ten: 'Bản vẽ KC-T2-01 (giả lập)', kyHieu: 'C', duAnId: 'p1', thongBaoLuc: '2026-10-05T02:00:00.000Z' }];
    const server = mockServer(routes(VIEWER, { '/api/ban-ve/can-xac-nhan': () => ({ body: pending }), 'POST /api/ban-ve/phien-ban/r9/da-xem': () => { pending = []; return { status: 201, body: { daXem: true } }; } }));
    render(<DrawingsTab projectId="p1" itemId={null} />);
    expect(await screen.findByText('Có 1 bản vẽ mới cần xem')).toBeInTheDocument();
    expect(screen.getByText(/phiên bản C đã được duyệt/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đã xem KC-T2-01 C' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(sent(server, 'POST')[0].url).toBe('/api/ban-ve/phien-ban/r9/da-xem');
    await waitFor(() => expect(screen.queryByText('Có 1 bản vẽ mới cần xem')).toBeNull());
    expect(server.calls.some((c) => c.url.startsWith('/api/ban-ve/can-xac-nhan?duAnId=p1'))).toBe(true);
  });

  it('giám đốc dự án: thấy người theo dõi và danh sách chưa xác nhận (quá hạn theo cờ máy chủ); theo dõi cả dự án gửi đúng API', async () => {
    const server = mockServer(routes(CHIEF, {
      '/api/du-an/p1/ban-ve/theo-doi': WATCHERS,
      '/api/du-an/p1/ban-ve/chua-xac-nhan': { soNgayNhac: 2, phienBan: [{ phienBanId: 'r9', banVeId: 'bv1', soHieu: 'KC-T2-01', ten: 'Bản vẽ KC-T2-01 (giả lập)', kyHieu: 'C', ngayDuyet: '2026-10-01T00:00:00.000Z', thongBaoLuc: '2026-10-01T02:00:00.000Z', quaHan: true, chuaXacNhan: [{ nguoiDungId: 'u-kt', nguoiDung: 'Kỹ thuật giả lập', thongBaoLuc: '2026-10-01T02:00:00.000Z' }] }] },
      'POST /api/du-an/p1/ban-ve/theo-doi': () => ({ status: 201, body: { theoDoi: true } }),
    }));
    render(<DrawingsTab projectId="p1" itemId={null} />);
    const unack = await screen.findByText('Chưa xác nhận đã xem bản mới (1)');
    expect(unack.closest('details')).toHaveTextContent('Quá 2 ngày chưa xác nhận');
    expect(unack.closest('details')).toHaveTextContent('Chưa xác nhận: Kỹ thuật giả lập');
    const watchers = screen.getByText('Người theo dõi bản vẽ (2)').closest('details')!;
    expect(watchers).toHaveTextContent('Chỉ huy giả lập — Mặc định theo vai trò');
    expect(watchers).toHaveTextContent('Kỹ thuật giả lập — Một bản vẽ — Đã mở hoặc tải bản cũ');
    fireEvent.click(await screen.findByRole('button', { name: 'Theo dõi cả dự án' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(sent(server, 'POST')[0].url).toBe('/api/du-an/p1/ban-ve/theo-doi');
    expect(JSON.parse(String(sent(server, 'POST')[0].body))).toEqual({ phamVi: 'DU_AN' });
  });
});

describe('M28-11: chi tiết, bản bị thay thế, so sánh', () => {
  const rev = (id: string, kyHieu: string, thuTu: number, extra: Record<string, unknown> = {}) => ({
    id, thuTu, kyHieu, loai: 'THIET_KE', trangThai: 'DA_DUYET', noiDungThayDoi: null, nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-01 (giả lập)', ngayDuyet: '2026-08-15T00:00:00.000Z', lyDoHuy: null, nguoiLapId: 'u-kt', lapLuc: '2026-08-10T02:00:00.000Z',
    nguoiLap: 'Kỹ thuật giả lập', nguoiGhiNhanDuyet: 'Chỉ huy giả lập', ghiNhanLuc: '2026-08-16T02:00:00.000Z', soTep: 1, laBanHienHanh: false, laBanHoanCongHienHanh: false, nguoiLapKhongTuDuyet: false, ...extra,
  });
  const DETAIL = { ...HEADERS[0], nguoiLap: 'Kỹ thuật giả lập', phienBan: [rev('r1', 'A', 1), rev('r2', 'B', 2, { laBanHienHanh: true })], lichSu: [] };
  const flags = (id: string, kyHieu: string, replaced: boolean, tep: FileFlags['tep'], canhBao: string[] = []): FileFlags => ({
    phienBanId: id, kyHieu, trangThaiSuDung: replaced ? 'BI_THAY_THE' : 'DANG_THI_CONG', nhanTrangThai: replaced ? 'Bị thay thế' : 'Đang thi công', daBiThayThe: replaced,
    thayBoi: replaced ? { id: 'r2', kyHieu: 'B', ngayDuyet: '2026-09-10T00:00:00.000Z' } : null,
    canhBaoThayThe: replaced ? 'Bản vẽ KC-T2-01 phiên bản A đã bị thay thế bởi phiên bản B ngày 10/09/2026.' : '', tep, canhBao,
  });
  const PDF = (id: string): FileFlags['tep'][number] => ({ id, tenTep: `ban-ve-${id}.pdf`, loaiTep: 'application/pdf', kichThuoc: 100, maBam: 'abc', xemTrucTuyen: true, lapLuc: '2026-08-10T02:00:00.000Z' });
  const DWG: FileFlags['tep'][number] = { id: 'f-dwg', tenTep: 'ban-ve.dwg', loaiTep: 'application/octet-stream', kichThuoc: 100, maBam: 'abc', xemTrucTuyen: false, lapLuc: '2026-08-10T02:00:00.000Z' };
  const base = (me: unknown, extra: Record<string, unknown> = {}) => ({
    '/api/toi': me, '/api/du-an/p1/ban-ve': HEADERS, '/api/ban-ve/bv1': DETAIL, '/api/du-an/p1/hang-muc': [], '/api/tep': [],
    '/api/ban-ve/phien-ban/r1/tep': flags('r1', 'A', true, [PDF('fa'), DWG]), '/api/ban-ve/phien-ban/r2/tep': flags('r2', 'B', false, [PDF('fb')]), ...extra,
  });

  it('phiên bản bị thay thế: băng đỏ nêu bản thay thế theo máy chủ; DWG chỉ tải về; bản đang thi công không có băng', async () => {
    mockServer(base(VIEWER));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    const cardA = (await screen.findByRole('heading', { name: 'Phiên bản A — thiết kế' })).closest('section')!;
    expect(await within(cardA).findByText(/đã bị thay thế bởi phiên bản B ngày 10\/09\/2026/)).toBeInTheDocument();
    expect(within(cardA).getByText('Bản vẽ đã bị thay thế.', { exact: false })).toBeInTheDocument();
    expect(within(cardA).getByRole('button', { name: 'Xem ban-ve-fa.pdf' })).toBeInTheDocument();
    expect(within(cardA).getByText('(chỉ tải về)')).toBeInTheDocument();
    expect(within(cardA).queryByRole('button', { name: 'Xem ban-ve.dwg' })).toBeNull();
    const cardB = screen.getByRole('heading', { name: 'Phiên bản B — thiết kế' }).closest('section')!;
    await within(cardB).findByRole('button', { name: 'Xem ban-ve-fb.pdf' });
    expect(within(cardB).queryByText(/Bản vẽ đã bị thay thế/)).toBeNull();
  });

  it('xem bản bị thay thế: chữ ĐÃ BỊ THAY THẾ chồng lên bản xem theo tiêu đề máy chủ; bản đang thi công không có chữ chồng', async () => {
    const created: string[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => { created.push('blob:x'); return 'blob:x'; }), revokeObjectURL: vi.fn() }));
    const server = mockServer(base(VIEWER, { '/api/ban-ve/phien-ban/r1/tep/fa/xem': () => ({ body: 'pdf-bytes' }), '/api/ban-ve/phien-ban/r2/tep/fb/xem': () => ({ body: 'pdf-bytes' }) }));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xem ban-ve-fa.pdf' }));
    expect(await screen.findByTitle('Bản xem ban-ve-fa.pdf')).toBeInTheDocument();
    expect(await screen.findByLabelText('Đã bị thay thế')).toHaveTextContent('ĐÃ BỊ THAY THẾ');
    expect(server.calls.some((c) => c.url === '/api/ban-ve/phien-ban/r1/tep/fa/xem')).toBe(true);
    // Bản B: header của giả lập không đặt cờ → dùng cờ của danh sách tệp (không bị thay thế).
    fireEvent.click(await screen.findByRole('button', { name: 'Xem ban-ve-fb.pdf' }));
    expect(await screen.findByTitle('Bản xem ban-ve-fb.pdf')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Đã bị thay thế')).toHaveLength(1);
  });

  it('tải tệp gốc của bản bị thay thế phải bấm xác nhận thêm; không xác nhận thì không gọi tải', async () => {
    const server = mockServer(base(VIEWER, { '/api/ban-ve/phien-ban/r1/tep/fa/tai?xacNhan=1': () => ({ body: 'x' }) }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tải ban-ve-fa.pdf' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toMatch(/đã bị thay thế bởi phiên bản B/);
    expect(server.calls.some((c) => c.url.includes('/tai'))).toBe(false);
    confirm.mockRestore();
  });

  it('bấm "Đã xem phiên bản" ở bản đã duyệt không bị thay thế gửi đúng API; bản bị thay thế không có nút', async () => {
    const server = mockServer(base(VIEWER, { 'POST /api/ban-ve/phien-ban/r2/da-xem': () => ({ status: 201, body: { daXem: true } }) }));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    await screen.findByRole('button', { name: 'Xem ban-ve-fb.pdf' });
    expect(screen.queryByRole('button', { name: 'Đã xem phiên bản A' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Đã xem phiên bản B' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(sent(server, 'POST')[0].url).toBe('/api/ban-ve/phien-ban/r2/da-xem');
  });

  it('hai phiên bản cạnh nhau: mặc định bản đã duyệt cũ bên trái, mới bên phải; chọn lại được; bản chỉ có DWG báo không xem được', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:y'), revokeObjectURL: vi.fn() }));
    mockServer(base(VIEWER, { '/api/ban-ve/phien-ban/r1/tep/fa/xem': () => ({ body: 'x' }), '/api/ban-ve/phien-ban/r2/tep/fb/xem': () => ({ body: 'x' }) }));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    const summary = await screen.findByText('So sánh hai phiên bản (đặt cạnh nhau)');
    const box = summary.closest('details')!;
    // Chưa mở khung so sánh thì chưa tải bản xem nào.
    expect(within(box).queryByTitle('Bản xem ban-ve-fa.pdf')).toBeNull();
    box.open = true;
    fireEvent(box, new Event('toggle'));
    expect(within(box).getByLabelText('Bên trái')).toHaveValue('r1');
    expect(within(box).getByLabelText('Bên phải')).toHaveValue('r2');
    expect(await within(box).findByTitle('Bản xem ban-ve-fa.pdf')).toBeInTheDocument();
    expect(await within(box).findByTitle('Bản xem ban-ve-fb.pdf')).toBeInTheDocument();
    expect(within(box).getByText('Phiên bản A — Bị thay thế')).toBeInTheDocument();
  });

  it('theo dõi bản vẽ: người có quyền thấy nút theo dõi theo trạng thái máy chủ; bấm gửi đúng phạm vi bản vẽ; người chỉ xem có hai nút khi chưa biết trạng thái', async () => {
    const server = mockServer(base(ENGINEER, { '/api/du-an/p1/ban-ve/theo-doi': WATCHERS, 'POST /api/du-an/p1/ban-ve/bo-theo-doi': () => ({ status: 201, body: { theoDoi: false } }) }));
    const { unmount } = render(<DrawingsTab projectId="p1" itemId="bv1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ theo dõi bản vẽ này' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(sent(server, 'POST')[0].url).toBe('/api/du-an/p1/ban-ve/bo-theo-doi');
    expect(JSON.parse(String(sent(server, 'POST')[0].body))).toEqual({ phamVi: 'BAN_VE', banVeId: 'bv1' });
    expect(screen.queryByRole('button', { name: 'Theo dõi bản vẽ này' })).toBeNull();
    unmount();
    mockServer(base(VIEWER));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    expect(await screen.findByRole('button', { name: 'Theo dõi bản vẽ này' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bỏ theo dõi bản vẽ này' })).toBeInTheDocument();
  });
});
