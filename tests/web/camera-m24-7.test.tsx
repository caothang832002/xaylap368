// M24-7 (docs/57 mục 6.1; kiểm thử M24 số 12 phần giao diện): thẻ Đối chiếu (ba thẻ con, chi tiết, giải thích, bỏ qua) và khung thẻ Cảnh báo an toàn.
// Giao diện không tự tính lệch hay trạng thái: máy chủ trả sẵn. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { countText, isCameraTab, isReconKind, percentText, reconReason, type ReconList, type ReconRow } from '../../app/web/src/camera/model';
import { CameraProjectPage } from '../../app/web/src/pages/CameraPage';
import { kindLabel, sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const CHIEF = role('u-cht', 'CHI_HUY_TRUONG', ['CAMERA_XEM', 'CAMERA_DOI_CHIEU_XU_LY']);
const VIEWER = role('u-xem', 'KY_THUAT_HIEN_TRUONG', ['CAMERA_XEM']);
const body = (b: unknown) => JSON.parse(String(b)) as Record<string, unknown>;

const row = (id: string, extra: Partial<ReconRow> = {}): ReconRow => ({
  id, duAnId: 'p1', ngay: '2026-12-01', loai: 'XE_KHO', doiTuong: 'TONG', tenDoiTuong: 'Xe vào công trường — phiếu nhập kho và vé giao', soCamera: 12, soHeThong: 7, chuaCoSoLieuHeThong: false, lech: 5, tyLeLechPhanVan: 4166,
  vuotNguong: true, trangThai: 'CHO_XEM', lyDoTuDong: null, lyDoGiaiThich: null, soDaDoiSauGiaiThich: false,
  nhan: 'Số camera — tham khảo. Xe vào công trường không chỉ là xe chở vật tư; lệch là việc cần kiểm, không phải kết luận.', tinhLuc: '2026-12-01T14:00:00.000Z',
  chiTiet: {
    theoGio: [{ gio: '2026-12-01T01:00:00.000Z', soLuot: 8 }, { gio: '2026-12-01T03:00:00.000Z', soLuot: 4 }],
    chungTuNguon: { phieuNhapKho: [{ id: 'v1', so: 'PN-GL-001' }], veGiao: [{ id: 't1', so: 'VG-GL-009' }], chuyenXe: [] },
    matTinHieu: [{ cameraId: 'c1', phutMat: 90, khoang: [{ tu: '2026-12-01T02:00:00.000Z', den: '2026-12-01T03:30:00.000Z' }] }],
  },
  ...extra,
});
const LIST = (rows: ReconRow[]): ReconList => ({
  duAnId: 'p1', nhan: 'Số camera — tham khảo.', doiChieu: rows,
  tongKet: { khop: rows.filter((r) => r.trangThai === 'KHOP').length, choXem: rows.filter((r) => r.trangThai === 'CHO_XEM').length, daGiaiThich: rows.filter((r) => r.trangThai === 'DA_GIAI_THICH').length, boQua: rows.filter((r) => r.trangThai === 'BO_QUA').length },
});
const ROWS = [row('r1'), row('r2', { ngay: '2026-11-30', soCamera: 10, soHeThong: 10, lech: 0, tyLeLechPhanVan: 0, vuotNguong: false, trangThai: 'KHOP' }), row('r3', { ngay: '2026-11-29', soHeThong: null, chuaCoSoLieuHeThong: true, lech: null, tyLeLechPhanVan: null, vuotNguong: false, trangThai: 'BO_QUA', lyDoTuDong: 'Chưa có số liệu hệ thống' })];
const REASONS = { lyDoGiaiThichDoiChieu: ['Xe không chở vật tư', 'Camera bị che', 'Khác'] };
const FILES = { '/api/camera/tong-quan': { kpi: { cameraHoatDong: 0, cameraTong: 0, matTinHieu: 0, canhBaoChoXacNhan: 4, doiChieuChoXem: 1 }, camera: [], demXeTheoGio: [], duAnId: 'p1', ngay: '2026-12-03' } };
const routes = (extra: Record<string, unknown> = {}) => ({ '/api/toi': CHIEF, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu vượt giả lập' }, '/api/camera/doi-chieu': LIST(ROWS), '/api/camera/cau-hinh': REASONS, ...extra });

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M24-7: hàm thuần, đường dẫn, loại nhắc', () => {
  it('đường dẫn du-an/<mã>/camera/doi-chieu/<loại>; loại lạ về Xe – Kho; thẻ Cảnh báo an toàn có đường dẫn riêng', () => {
    expect(parseRoute('#/du-an/p1/camera/doi-chieu')).toEqual({ page: 'camera-du-an', id: 'p1', tab: 'doi-chieu' });
    expect(parseRoute('#/du-an/p1/camera/doi-chieu/MAY_CA_MAY')).toEqual({ page: 'camera-du-an', id: 'p1', tab: 'doi-chieu', sub: 'MAY_CA_MAY' });
    expect(parseRoute('#/du-an/p1/camera/doi-chieu/LA')).toEqual({ page: 'camera-du-an', id: 'p1', tab: 'doi-chieu' });
    expect(parseRoute('#/du-an/p1/camera/canh-bao-an-toan')).toEqual({ page: 'camera-du-an', id: 'p1', tab: 'canh-bao-an-toan' });
    expect(isCameraTab('doi-chieu') && isCameraTab('canh-bao-an-toan') && !isCameraTab('khac')).toBe(true);
    expect(isReconKind('XE_KHO') && !isReconKind('XE')).toBe(true);
  });

  it('định dạng số: tỷ lệ phần vạn ra phần trăm, thiếu số liệu ra gạch ngang; lý do hiện theo trạng thái', () => {
    expect(percentText(4166)).toBe('41,7%');
    expect(percentText(0)).toBe('0%');
    expect(percentText(null)).toBe('—');
    expect(countText(1234)).toBe('1.234');
    expect(countText(null)).toBe('—');
    expect(reconReason({ trangThai: 'BO_QUA', lyDoTuDong: 'Chưa có số liệu hệ thống', lyDoGiaiThich: null })).toBe('Chưa có số liệu hệ thống');
    expect(reconReason({ trangThai: 'DA_GIAI_THICH', lyDoTuDong: null, lyDoGiaiThich: 'Camera bị che' })).toBe('Camera bị che');
  });

  it('loại nhắc Camera có tên hiển thị; bấm nhắc mở thẻ Tổng quan hoặc thẻ Đối chiếu của dự án; nhắc không thuộc dự án thì không có đường dẫn', () => {
    expect(kindLabel('CAMERA')).toBe('Camera');
    expect(sourcePath('CAMERA', 'c1', 'p1', 'CAMERA:camera:c1:QUA_HAN')).toBe('du-an/p1/camera/tong-quan');
    expect(sourcePath('CAMERA', 'p1', 'p1', 'CAMERA:doi-chieu:p1:QUA_HAN')).toBe('du-an/p1/camera/doi-chieu');
    expect(sourcePath('CAMERA', 'm1', null, 'CAMERA:may:m1:QUA_HAN')).toBeNull();
  });
});

describe('M24-7: thẻ Đối chiếu', () => {
  it('hiện bảng theo ngày (số camera ghi tham khảo, số hệ thống, lệch, trạng thái), nhãn cố định, tổng kết; dòng chưa có số liệu hệ thống ghi rõ', async () => {
    const server = mockServer(routes());
    render(<CameraProjectPage projectId="p1" tab="doi-chieu" />);
    const table = await screen.findByRole('table', { name: 'Đối chiếu Xe – Kho' });
    expect(screen.getAllByText(/Số camera — tham khảo/).length).toBeGreaterThan(0);
    const wait = within(table).getByText('01/12/2026').closest('tr')!;
    expect(wait).toHaveTextContent('Chờ xem');
    expect(wait).toHaveTextContent('5 (41,7%)');
    const none = within(table).getByText('29/11/2026').closest('tr')!;
    expect(none).toHaveTextContent('Chưa có');
    expect(none).toHaveTextContent('Chưa có số liệu hệ thống');
    expect(within(table).getByText('30/11/2026').closest('tr')).toHaveTextContent('Khớp');
    expect(screen.getByRole('status')).toHaveTextContent('chờ xem 1 · khớp 1 · đã giải thích 0 · bỏ qua 1');
    expect(server.calls.some((c) => c.url.includes('/api/camera/doi-chieu?duAnId=p1&loai=XE_KHO&tuNgay='))).toBe(true);
  });

  it('ba thẻ con Xe – Kho, Người – Chấm công, Máy – Ca máy; đổi thẻ con thì máy chủ được hỏi đúng loại', async () => {
    const server = mockServer(routes());
    render(<CameraProjectPage projectId="p1" tab="doi-chieu" sub="MAY_CA_MAY" />);
    await screen.findByRole('table', { name: 'Đối chiếu Máy – Ca máy' });
    expect(server.calls.some((c) => c.url.includes('loai=MAY_CA_MAY'))).toBe(true);
    const nav = screen.getByRole('navigation', { name: 'Loại đối chiếu' });
    expect(within(nav).getByText('Xe – Kho')).toBeInTheDocument();
    expect(within(nav).getByText('Người – Chấm công')).toBeInTheDocument();
    expect(within(nav).getByText('Máy – Ca máy')).toBeInTheDocument();
  });

  it('lọc theo trạng thái gửi đúng tham số cho máy chủ; chưa có dòng nào thì hiện ô trống có hướng dẫn', async () => {
    const server = mockServer(routes({ '/api/camera/doi-chieu': (_i: RequestInit | undefined, url: string) => ({ body: url.includes('trangThai=CHO_XEM') ? LIST([]) : LIST(ROWS) }) }));
    render(<CameraProjectPage projectId="p1" tab="doi-chieu" />);
    await screen.findByRole('table', { name: 'Đối chiếu Xe – Kho' });
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'CHO_XEM' } });
    expect(await screen.findByText('Chưa có dòng đối chiếu nào.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.url.includes('trangThai=CHO_XEM'))).toBe(true);
  });

  it('bấm Xem: chi tiết có số theo giờ, chứng từ nguồn, khoảng mất tín hiệu và nhãn "không phải kết luận"', async () => {
    mockServer(routes());
    render(<CameraProjectPage projectId="p1" tab="doi-chieu" />);
    const table = await screen.findByRole('table', { name: 'Đối chiếu Xe – Kho' });
    fireEvent.click(within(within(table).getByText('01/12/2026').closest('tr')!).getByRole('button', { name: /Xem chi tiết/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/không phải kết luận/)).toBeInTheDocument();
    expect(within(dialog).getByText('08:00: 8 lượt')).toBeInTheDocument();
    expect(within(dialog).getByText('Phiếu nhập kho đã ghi sổ: PN-GL-001')).toBeInTheDocument();
    expect(within(dialog).getByText('Vé giao đã nhận: VG-GL-009')).toBeInTheDocument();
    expect(within(dialog).getByText(/Camera mất tín hiệu từ .* đến /)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Chuyến xe đã xác nhận/)).toBeNull(); // nhóm rỗng không hiện
  });

  it('người có quyền xử lý: chọn lý do trong danh mục cấu hình rồi Giải thích gửi đúng nội dung; chưa chọn lý do thì báo lỗi, không gọi máy chủ', async () => {
    const server = mockServer(routes({ '/api/camera/doi-chieu/r1/giai-thich': row('r1', { trangThai: 'DA_GIAI_THICH', lyDoGiaiThich: 'Camera bị che: tấm bạt' }) }));
    render(<CameraProjectPage projectId="p1" tab="doi-chieu" />);
    const table = await screen.findByRole('table', { name: 'Đối chiếu Xe – Kho' });
    fireEvent.click(within(within(table).getByText('01/12/2026').closest('tr')!).getByRole('button', { name: /Xem chi tiết/ }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Camera bị che' })).toBeInTheDocument());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Giải thích' }));
    expect(await within(dialog).findByText('Hãy chọn lý do giải thích.')).toBeInTheDocument();
    expect(server.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText('Lý do'), { target: { value: 'Khác' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Giải thích' }));
    expect(await within(dialog).findByText(/cần ghi chữ giải thích/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Lý do'), { target: { value: 'Camera bị che' } });
    fireEvent.change(within(dialog).getByLabelText(/Ghi chú/), { target: { value: 'tấm bạt' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Giải thích' }));
    await waitFor(() => expect(server.calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    expect(body(server.calls.find((c) => c.method === 'POST')!.body)).toEqual({ lyDo: 'Camera bị che', ghiChu: 'tấm bạt' });
    expect(server.calls.find((c) => c.method === 'POST')!.url).toBe('/api/camera/doi-chieu/r1/giai-thich');
  });

  it('Bỏ qua cần xác nhận rồi gọi đường bỏ qua của đúng dòng', async () => {
    const server = mockServer(routes({ '/api/camera/doi-chieu/r1/bo-qua': row('r1', { trangThai: 'BO_QUA' }) }));
    vi.stubGlobal('confirm', vi.fn(() => true));
    render(<CameraProjectPage projectId="p1" tab="doi-chieu" />);
    const table = await screen.findByRole('table', { name: 'Đối chiếu Xe – Kho' });
    fireEvent.click(within(within(table).getByText('01/12/2026').closest('tr')!).getByRole('button', { name: /Xem chi tiết/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Bỏ qua' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/camera/doi-chieu/r1/bo-qua')).toBe(true));
  });

  it('người chỉ có quyền xem: không có nút Giải thích, Bỏ qua và không tải danh mục lý do; có câu nói rõ vì sao', async () => {
    const server = mockServer(routes({ '/api/toi': VIEWER }));
    render(<CameraProjectPage projectId="p1" tab="doi-chieu" />);
    const table = await screen.findByRole('table', { name: 'Đối chiếu Xe – Kho' });
    fireEvent.click(within(within(table).getByText('01/12/2026').closest('tr')!).getByRole('button', { name: /Xem chi tiết/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Giải thích' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Bỏ qua' })).toBeNull();
    expect(within(dialog).getByText(/cần quyền xử lý đối chiếu camera/)).toBeInTheDocument();
    expect(server.calls.some((c) => c.url === '/api/camera/cau-hinh')).toBe(false);
  });

  it('dòng đã đổi số sau khi giải thích được báo rõ; máy chủ từ chối thì hiện lỗi đỏ', async () => {
    mockServer(routes({ '/api/camera/doi-chieu': LIST([row('r9', { trangThai: 'DA_GIAI_THICH', lyDoGiaiThich: 'Camera bị che', soDaDoiSauGiaiThich: true })]) }));
    const { unmount } = render(<CameraProjectPage projectId="p1" tab="doi-chieu" />);
    expect(await screen.findByText('Số đã đổi sau khi giải thích')).toBeInTheDocument();
    expect(screen.getByText('Camera bị che')).toBeInTheDocument();
    unmount();
    mockServer(routes({ '/api/camera/doi-chieu': () => ({ status: 403, body: { message: 'Bạn không có quyền xem đối chiếu camera của dự án này (cần quyền CAMERA_XEM).' } }) }));
    render(<CameraProjectPage projectId="p1" tab="doi-chieu" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('cần quyền CAMERA_XEM');
  });
});

describe('M24-7: thẻ Cảnh báo an toàn (khung, chờ M24-5)', () => {
  it('nói rõ chưa dùng được, hiện số cảnh báo đang chờ do máy chủ đếm, không có nút xác nhận hay báo sai', async () => {
    mockServer({ ...routes(), ...FILES });
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    expect(await screen.findByText(/chưa dùng được/)).toBeInTheDocument();
    expect(await screen.findByText(/Số cảnh báo camera đang chờ xác nhận/)).toHaveTextContent('đang chờ xác nhận: 4');
    expect(screen.queryByRole('button', { name: /Xác nhận|Báo sai/ })).toBeNull();
  });
});
