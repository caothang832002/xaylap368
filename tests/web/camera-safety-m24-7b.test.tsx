// M24-7b (docs/57 mục 4.5, 4.8, 6.1; kiểm thử M24 số 10, 12 phần giao diện; PL-17, PL-44 — CHUA-DOI-CHIEU): thẻ Cảnh báo an toàn của màn
// hình Camera — hàng chờ xác nhận, ảnh minh chứng chỉ người được xem ảnh, ba nút xác nhận/báo sai, điện thoại 390px.
// Dữ liệu trong tệp này đều là giả lập; không có ảnh thật, không có danh tính người.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { alertPlace, confidenceText, suggestedIssueTitle, type SafetyAlert, type SafetyAlertList, type SafetyAlertStats } from '../../app/web/src/camera/model';
import { CameraProjectPage } from '../../app/web/src/pages/CameraPage';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const OFFICER = role('u-at', 'CAN_BO_AN_TOAN', ['CAMERA_XEM', 'CAMERA_ANH_XEM', 'SU_CO_XU_LY']);
const VIEWER = role('u-xem', 'KY_THUAT_HIEN_TRUONG', ['CAMERA_XEM']);
const body = (b: unknown) => JSON.parse(String(b)) as Record<string, unknown>;

const alert = (id: string, extra: Partial<SafetyAlert> = {}): SafetyAlert => ({
  id, loai: 'VAO_VUNG_CAM', tenLoai: 'Vào vùng cấm', thoiDiem: '2026-12-03T02:15:00.000Z', trangThai: 'CHO_XAC_NHAN', ketQua: null, tonTaiId: null, suCoId: null,
  doTinCayPhanVan: 8750, camera: { id: 'c1', ma: 'CAM-GIA-LAP-01', ten: 'Camera hố móng (giả lập)' }, vung: { ten: 'Mép hố móng', loai: 'VUNG_CAM' },
  soLanPhatHien: 2, soNguoi: 1, moHinh: 'mo-hinh-gia-lap 1.0', coAnh: true, anh: [{ id: 'a1', tenTep: 'minh-chung-1.png' }, { id: 'a2', tenTep: 'minh-chung-2.png' }],
  xacNhanLuc: null, ghiChu: null, laDeXuatCuaMay: true, ...extra,
});
const LIST = (rows: SafetyAlert[], over: Partial<SafetyAlertList> = {}): SafetyAlertList => ({
  duAnId: 'p1', duocXemAnh: true, duocXacNhan: true,
  ghiChu: ['Cảnh báo của máy chỉ là đề xuất: chưa xác nhận thì không vào chỉ số an toàn, không sinh tồn tại. Không nhận diện khuôn mặt, không gắn danh tính.'],
  dong: rows, ...over,
});
const STATS: SafetyAlertStats = {
  soNgay: 30,
  theoLoai: [
    { loai: 'KHONG_MU', tenLoai: 'Không đội mũ bảo hộ', choXacNhan: 0, xacNhan: 3, baoSai: 1, tyLeBaoSaiBp: 2500 },
    { loai: 'VAO_VUNG_CAM', tenLoai: 'Vào vùng cấm', choXacNhan: 1, xacNhan: 0, baoSai: 0, tyLeBaoSaiBp: null },
  ],
};
const routes = (me: unknown, list: unknown, extra: Record<string, unknown> = {}) => ({
  '/api/toi': me, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu vượt giả lập' }, '/api/camera/canh-bao-an-toan': list, '/api/camera/canh-bao-an-toan/thong-ke': STATS, ...extra,
});
const photoCalls = (calls: { url: string }[]) => calls.filter((c) => c.url.startsWith('/api/tep/')).map((c) => c.url);

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M24-7b: hàm thuần', () => {
  it('độ tin cậy phần vạn ra phần trăm làm tròn xuống; nơi phát hiện có camera và vùng; tiêu đề tồn tại gợi ý không có danh tính', () => {
    expect(confidenceText(8750)).toBe('87%');
    expect(confidenceText(null)).toBe('—');
    expect(alertPlace(alert('x'))).toBe('Camera hố móng (giả lập) (CAM-GIA-LAP-01) · Vùng cấm Mép hố móng');
    expect(alertPlace(alert('x', { camera: null, vung: null }))).toBe('Camera không rõ');
    expect(suggestedIssueTitle(alert('x'))).toBe('Khắc phục: Vào vùng cấm tại Mép hố móng');
  });
});

describe('M24-7b: thẻ Cảnh báo an toàn (máy tính)', () => {
  it('số 10: hàng chờ mặc định lọc chờ xác nhận, hiện loại, camera, vùng, giờ, độ tin cậy; ghi rõ cảnh báo chỉ là đề xuất; thống kê báo sai', async () => {
    const { calls } = mockServer(routes(OFFICER, LIST([alert('o1')])));
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    const table = await screen.findByRole('table', { name: 'Cảnh báo an toàn từ camera' });
    expect(within(table).getByText('Vào vùng cấm')).toBeInTheDocument();
    expect(within(table).getByText(/Mép hố móng/)).toBeInTheDocument();
    expect(within(table).getByText('87%')).toBeInTheDocument();
    expect(screen.getByText(/chỉ là đề xuất/)).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/camera/canh-bao-an-toan?duAnId=p1&trangThai=CHO_XAC_NHAN')).toBe(true);
    const stats = await screen.findByRole('table', { name: 'Độ chính xác theo loại cảnh báo' });
    expect(within(stats).getByText('25%')).toBeInTheDocument();
    expect(within(stats).getByText('Chưa có')).toBeInTheDocument();
    // Không tự tải ảnh có người khi mở bảng.
    expect(photoCalls(calls)).toEqual([]);
    expect(screen.queryByText('Không có cảnh báo nào chờ xác nhận.')).toBeNull();
  });

  it('số 12, PL-17: người được xem ảnh bấm "Xem ảnh" mới tải ảnh qua /api/tep (máy chủ ghi nhật ký truy cập mỗi lần mở)', async () => {
    const { calls } = mockServer(routes(OFFICER, LIST([alert('o1')])));
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    expect(await screen.findByText(/Mỗi lần mở ảnh minh chứng đều được ghi nhật ký truy cập/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /Xem ảnh minh chứng Vào vùng cấm/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Lần mở này được ghi nhật ký truy cập/)).toBeInTheDocument();
    await waitFor(() => expect(photoCalls(calls)).toEqual(['/api/tep/a1', '/api/tep/a2']));
  });

  it('số 12: người thiếu quyền xem ảnh và quyền xử lý chỉ thấy "có ảnh", không có nút xem ảnh, không có ba nút xác nhận', async () => {
    const { calls } = mockServer(routes(VIEWER, LIST([alert('o1', { anh: [] })], { duocXemAnh: false, duocXacNhan: false })));
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    expect(await screen.findByText('Có ảnh (không đủ quyền xem)')).toBeInTheDocument();
    expect(screen.getByText(/Bạn không xem được ảnh minh chứng/)).toBeInTheDocument();
    expect(screen.getByText(/Bạn chỉ xem được; xác nhận hoặc báo sai/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Xem ảnh|Xác nhận|Báo sai/ })).toBeNull();
    expect(photoCalls(calls)).toEqual([]);
    await waitFor(() => expect(screen.queryByRole('link', { name: /quản trị/ })).toBeNull());
  });

  it('lỗi quyền của máy chủ (dự án khác, tài khoản ngoài) hiện thành thông báo lỗi', async () => {
    mockServer(routes(VIEWER, () => ({ status: 403, body: { message: 'Bạn không có quyền xem camera của dự án này (cần quyền CAMERA_XEM).' } })));
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent('cần quyền CAMERA_XEM');
  });

  it('số 10: Xác nhận – tạo tồn tại gửi tồn tại loại AN_TOAN có hạn, người chịu trách nhiệm, vị trí là vùng; thiếu người chịu trách nhiệm thì báo lỗi, không gửi', async () => {
    const { calls } = mockServer(
      routes(OFFICER, LIST([alert('o1')]), { 'POST /api/an-toan/quan-sat/o1/xac-nhan': { id: 'o1', trangThai: 'XAC_NHAN' } }),
    );
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận – tạo tồn tại' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Việc khắc phục')).toHaveValue('Khắc phục: Vào vùng cấm tại Mép hố móng');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    expect(await within(dialog).findByText('Cần ghi người hoặc đơn vị chịu trách nhiệm.')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText('Người hoặc đơn vị chịu trách nhiệm'), { target: { value: 'Tổ cốt thép 2 (giả lập)' } });
    fireEvent.change(within(dialog).getByLabelText('Hạn sửa'), { target: { value: '2099-01-10' } });
    fireEvent.change(within(dialog).getByLabelText('Mức độ'), { target: { value: 'NGHIEM_TRONG' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/an-toan/quan-sat/o1/xac-nhan');
    expect(body(post.body)).toEqual({
      ketQua: 'TAO_TON_TAI',
      tonTai: { tieuDe: 'Khắc phục: Vào vùng cấm tại Mép hố móng', loai: 'AN_TOAN', mucDo: 'NGHIEM_TRONG', hanSua: '2099-01-10', nguoiChiuTrachNhiem: 'Tổ cốt thép 2 (giả lập)', viTri: 'Mép hố móng' },
    });
    // Xong thì đóng hộp thoại và tải lại hàng chờ.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.filter((c) => c.method === 'GET' && c.url.startsWith('/api/camera/canh-bao-an-toan?')).length).toBeGreaterThanOrEqual(2);
  });

  it('số 10: Xác nhận – ghi suýt xảy ra và Báo sai (có ghi chú) gọi đúng đường của M23', async () => {
    const { calls } = mockServer(
      routes(OFFICER, LIST([alert('o1'), alert('o2', { loai: 'KHONG_MU', tenLoai: 'Không đội mũ bảo hộ', thoiDiem: '2026-12-03T03:00:00.000Z' })]), {
        'POST /api/an-toan/quan-sat/o1/xac-nhan': { id: 'o1' },
        'POST /api/an-toan/quan-sat/o2/bao-sai': { id: 'o2' },
      }),
    );
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    const rows = (await screen.findAllByRole('row')).filter((r) => within(r).queryByRole('button', { name: 'Báo sai' }));
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Xác nhận – ghi suýt xảy ra' }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/sự cố "suýt xảy ra" mức nhẹ/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const rows2 = (await screen.findAllByRole('row')).filter((r) => within(r).queryByRole('button', { name: 'Báo sai' }));
    fireEvent.click(within(rows2[1]).getByRole('button', { name: 'Báo sai' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Ghi chú/), { target: { value: 'Bóng cọc tiêu (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi báo sai' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    const [a, b] = calls.filter((c) => c.method === 'POST');
    expect(a.url).toBe('/api/an-toan/quan-sat/o1/xac-nhan');
    expect(body(a.body)).toEqual({ ketQua: 'SU_CO_SUYT_XAY_RA' });
    expect(b.url).toBe('/api/an-toan/quan-sat/o2/bao-sai');
    expect(body(b.body)).toEqual({ ghiChu: 'Bóng cọc tiêu (giả lập)' });
  });

  it('cảnh báo đã xác nhận hiện kết quả, liên kết tồn tại; không còn nút xử lý; đổi bộ lọc gọi lại máy chủ', async () => {
    const done = alert('o3', { trangThai: 'XAC_NHAN', ketQua: 'TAO_TON_TAI', tonTaiId: 't9', xacNhanLuc: '2026-12-03T04:00:00.000Z', laDeXuatCuaMay: false });
    const { calls } = mockServer(routes(OFFICER, LIST([done])));
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    fireEvent.change(await screen.findByLabelText('Trạng thái'), { target: { value: 'XAC_NHAN' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/camera/canh-bao-an-toan?duAnId=p1&trangThai=XAC_NHAN')).toBe(true));
    expect(await screen.findByText('Đã tạo tồn tại an toàn')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở tồn tại' })).toHaveAttribute('href', '#/du-an/p1/hien-truong/ton-tai/t9');
    expect(screen.queryByRole('button', { name: 'Báo sai' })).toBeNull();
  });

  it('hàng chờ trống thì báo không có cảnh báo chờ xác nhận', async () => {
    mockServer(routes(OFFICER, LIST([])));
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    expect(await screen.findByText('Không có cảnh báo nào chờ xác nhận.')).toBeInTheDocument();
  });
});

describe('M24-7b: điện thoại 390px', () => {
  it('thẻ ảnh lớn cho cảnh báo chờ xác nhận, ba nút lớn (lớp cam-nut-lon ≥ 44px), không có bảng', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { calls } = mockServer(routes(OFFICER, LIST([alert('o1')])));
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    const card = await screen.findByRole('article', { name: /Vào vùng cấm lúc/ });
    expect(screen.queryByRole('table', { name: 'Cảnh báo an toàn từ camera' })).toBeNull();
    for (const name of ['Xác nhận – tạo tồn tại', 'Xác nhận – ghi suýt xảy ra', 'Báo sai']) {
      expect(within(card).getByRole('button', { name })).toHaveClass('cam-nut-lon');
    }
    // Thẻ chờ xác nhận tải ảnh đầu tiên để xử lý tại chỗ (máy chủ ghi nhật ký truy cập).
    await waitFor(() => expect(photoCalls(calls)).toEqual(['/api/tep/a1']));
  });

  it('người thiếu quyền xem ảnh: thẻ không tải ảnh', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { calls } = mockServer(routes(VIEWER, LIST([alert('o1', { anh: [] })], { duocXemAnh: false, duocXacNhan: false })));
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    const card = await screen.findByRole('article', { name: /Vào vùng cấm lúc/ });
    expect(within(card).getByText('Có ảnh (không đủ quyền xem)')).toBeInTheDocument();
    expect(within(card).queryByRole('button')).toBeNull();
    expect(photoCalls(calls)).toEqual([]);
  });
});
