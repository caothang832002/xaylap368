// M27-4 (docs/58 mục F.6 số 2): cột trạng thái các bên, dạng thẻ trên máy tính, lọc theo bên, khối lịch sử và nút cập nhật.
// Hỏi đáp không có màn hình này. Dữ liệu trong tệp này đều là giả lập. Không có trình duyệt nên kiểm bằng Testing Library.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { Issue, SubmittalHeader } from '../../app/web/src/fieldwork/model';
import { IssuesTab, SubmittalsTab } from '../../app/web/src/pages/FieldworkPage';
import { mockServer } from './helpers';

const due = { quaHan: false, soNgayQuaHan: 0 };
const engineer = { id: 'u-kt', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'TON_TAI_MO', 'TON_TAI_SUA', 'DE_TRINH_LAP'] }], quyenCapRieng: [] };
const director = { id: 'u-gd', hoTen: 'Giám đốc giả lập', vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['DU_AN_XEM', 'TON_TAI_DONG', 'DE_TRINH_TRA_LOI'] }], quyenCapRieng: [] };
const tvgs = { id: 'u-tv', hoTen: 'Tư vấn giả lập', taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'TU_VAN_GIAM_SAT', duAnId: 'p1', quyen: ['DU_AN_XEM', 'DE_TRINH_TRA_LOI'] }], quyenCapRieng: [] };

const issueRow = (id: string, so: string, tieuDe: string) => ({
  id, projectId: 'p1', so, loai: 'CHAT_LUONG', mucDo: 'TRUNG_BINH', tieuDe, viTri: 'Trụ T2', nguoiChiuTrachNhiem: 'Tổ bê tông giả lập', hanSua: '2026-12-05T00:00:00.000Z', trangThai: 'MO', ...due,
});
const party = (doiTuongId: string, hienTai: { ben: string; trangThai: string }[]) => ({ doiTuongId, hienTai });
const event = (id: string, trangThai: string, luc: string, thuTu: number, extra: Record<string, unknown> = {}) => ({
  id, ben: 'NHA_THAU', trangThai, ghiChu: null, tenNguoi: null, ghiNhanHo: false, tepId: null, nguoiCapNhat: 'Kỹ thuật giả lập', luc, thuTu, ...extra,
});

const ISSUE: Issue = {
  id: 't1', projectId: 'p1', so: 'TT-0001', loai: 'CHAT_LUONG', mucDo: 'NGHIEM_TRONG', tieuDe: 'Rỗ bề mặt bê tông thân trụ T2 (giả lập)', viTri: 'Trụ T2', hangMucId: null, nguoiChiuTrachNhiem: 'Tổ bê tông giả lập', hanSua: '2026-12-05T00:00:00.000Z',
  trangThai: 'MO', soLanTraLai: 0, nguoiMoId: 'u-cht', moLuc: '2026-11-20T02:00:00.000Z', ...due, moTa: 'Rỗ giả lập', nguoiMo: 'Chỉ huy trưởng giả lập', ghiChuSua: null, nguoiSua: null, suaLuc: null,
  lyDoTraLai: null, ghiChuDong: null, nguoiDong: null, dongLuc: null, lyDoHuy: null, soAnh: 0, soAnhSauSua: 0, nguoiMoKhongTuDong: false, lichSu: [],
};

function detail(hienTai: ReturnType<typeof event>[], coTaiKhoan: { TU_VAN_GIAM_SAT: boolean; CHU_DAU_TU: boolean } | null, lichSu = hienTai) {
  return { loai: 'TON_TAI', doiTuongId: 't1', coTaiKhoan, hienTai, lichSu };
}

const BOARD = {
  loai: 'TON_TAI',
  muc: [
    party('t1', [{ ben: 'NHA_THAU', trangThai: 'CHUA_XEM' }, { ben: 'TU_VAN_GIAM_SAT', trangThai: 'DONG_Y' }]),
    party('t2', [{ ben: 'NHA_THAU', trangThai: 'DANG_XEM' }, { ben: 'TU_VAN_GIAM_SAT', trangThai: 'CHUA_XEM' }]),
  ],
};

beforeEach(() => setToken('token-thu'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M27-4: màn hình trạng thái theo bên', () => {
  it('danh sách tồn tại có nhãn các bên; máy tính chuyển thẻ theo cột rồi lọc theo bên', async () => {
    mockServer({ '/api/toi': engineer, '/api/tep': [], '/api/du-an/p1/ton-tai': [issueRow('t1', 'TT-0001', 'Rỗ mặt trụ (giả lập)'), issueRow('t2', 'TT-0002', 'Nứt góc (giả lập)')], '/api/du-an/p1/trang-thai-ben': BOARD });
    render(<IssuesTab projectId="p1" itemId={null} />);
    const table = await screen.findByRole('table', { name: 'Tồn tại hiện trường của công trình' });
    expect(within(table).getByText('Nhà thầu: Chưa xem')).toBeInTheDocument();
    expect(within(table).getByText('Tư vấn giám sát: Đồng ý')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /tồn tại$/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Dạng thẻ theo cột' }));
    const column = screen.getByRole('region', { name: 'Chưa sửa: 2 tồn tại' });
    expect(screen.queryByRole('table', { name: 'Tồn tại hiện trường của công trình' })).toBeNull();
    expect(column.querySelector('[aria-label="Nhà thầu: Chưa xem, Tư vấn giám sát: Đồng ý, Chủ đầu tư: Không theo dõi"]')).not.toBeNull();
    expect(within(column).getAllByTitle('Chủ đầu tư: Không theo dõi')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Dạng danh sách' }));
    expect(screen.getByRole('table', { name: 'Tồn tại hiện trường của công trình' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Bên'), { target: { value: 'TU_VAN_GIAM_SAT' } });
    fireEvent.change(screen.getByLabelText('Trạng thái bên'), { target: { value: 'DONG_Y' } });
    expect(screen.getByRole('link', { name: 'TT-0001' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'TT-0002' })).toBeNull();

    fireEvent.change(screen.getByLabelText('Bên'), { target: { value: 'CHU_DAU_TU' } });
    expect(screen.getByRole('note')).toHaveTextContent('Không có tồn tại khớp bộ lọc trạng thái bên.');
    expect(screen.getByText('Chưa sửa')).toBeInTheDocument();
  });

  it('thẻ đề trình hiện chấm nhà thầu là không theo dõi', async () => {
    const header: SubmittalHeader = {
      id: 'dt1', projectId: 'p1', so: 'DT-0001', loai: 'BIEN_PHAP_THI_CONG', tieuDe: 'Biện pháp thân trụ (giả lập)', nguoiNhan: 'Tư vấn giám sát giả lập', hangMucId: null, trangThai: 'TRINH_LAI', soVong: 1, nguoiLapId: 'u-kt', lapLuc: '2026-11-20T02:00:00.000Z', hanTraLoi: '2026-12-01T00:00:00.000Z', ...due,
    };
    mockServer({
      '/api/toi': engineer, '/api/tep': [], '/api/du-an/p1/de-trinh': [header], '/api/du-an/p1/hang-muc': [],
      '/api/du-an/p1/trang-thai-ben': { loai: 'DE_TRINH', muc: [party('dt1', [{ ben: 'TU_VAN_GIAM_SAT', trangThai: 'CAN_BO_SUNG' }, { ben: 'CHU_DAU_TU', trangThai: 'CHUA_XEM' }])] },
    });
    render(<SubmittalsTab projectId="p1" itemId={null} />);
    expect(await screen.findByText('Tư vấn giám sát: Cần bổ sung')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dạng thẻ theo cột' }));
    const column = screen.getByRole('region', { name: 'Yêu cầu trình lại: 1 đề trình' });
    expect(column.querySelector('[aria-label="Nhà thầu: Không theo dõi, Tư vấn giám sát: Cần bổ sung, Chủ đầu tư: Chưa xem"]')).not.toBeNull();
  });

  it('điện thoại không có nút dạng thẻ, vẫn là bảng', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, media: '(max-width: 900px)', addEventListener: () => {}, removeEventListener: () => {} }));
    mockServer({ '/api/toi': engineer, '/api/tep': [], '/api/du-an/p1/ton-tai': [issueRow('t1', 'TT-0001', 'Rỗ mặt trụ (giả lập)')], '/api/du-an/p1/trang-thai-ben': { loai: 'TON_TAI', muc: [] } });
    render(<IssuesTab projectId="p1" itemId={null} />);
    expect(await screen.findByRole('table', { name: 'Tồn tại hiện trường của công trình' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dạng thẻ theo cột' })).toBeNull();
  });

  it('kỹ thuật cập nhật cột nhà thầu trực tiếp và ghi nhận hộ khi bên chưa có tài khoản', async () => {
    const hienTai = [
      event('e1', 'CHUA_XEM', '2026-11-01T02:00:00.000Z', 1),
      event('e2', 'DONG_Y', '2026-11-02T03:00:00.000Z', 2, { ben: 'TU_VAN_GIAM_SAT' }),
      event('e3', 'CHUA_XEM', '2026-11-01T02:00:00.000Z', 1, { ben: 'CHU_DAU_TU' }),
    ];
    const view = detail(hienTai, { TU_VAN_GIAM_SAT: true, CHU_DAU_TU: false }, [
      event('h1', 'CHUA_XEM', '2026-11-01T02:00:00.000Z', 1),
      event('h2', 'DONG_Y', '2026-11-03T04:00:00.000Z', 2, { ghiChu: 'Đã xem giả lập' }),
    ]);
    const server = mockServer({
      '/api/toi': engineer, '/api/tep': [], '/api/du-an/p1/ton-tai': [issueRow('t1', 'TT-0001', ISSUE.tieuDe)], '/api/du-an/p1/trang-thai-ben': { loai: 'TON_TAI', muc: [] },
      '/api/ton-tai/t1': ISSUE, '/api/ton-tai/t1/trang-thai-ben': view, 'POST /api/ton-tai/t1/trang-thai-ben': view, 'POST /api/tep': { id: 'tep-gl' },
    });
    render(<IssuesTab projectId="p1" itemId="t1" />);
    expect(await screen.findByRole('button', { name: 'Cập nhật cột nhà thầu' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ghi nhận hộ cột tư vấn giám sát' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Ghi nhận hộ cột chủ đầu tư' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật cột nhà thầu' }));
    fireEvent.change(screen.getByLabelText('Trạng thái của bên'), { target: { value: 'DONG_Y' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu trạng thái bên' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === '/api/ton-tai/t1/trang-thai-ben')).toBe(true));
    expect(JSON.parse(String(server.calls.find((call) => call.url === '/api/ton-tai/t1/trang-thai-ben' && call.method === 'POST')?.body))).toEqual({ ben: 'NHA_THAU', trangThai: 'DONG_Y', ghiChu: null });
    expect(server.calls.some((call) => call.url === '/api/tep' && call.method === 'POST')).toBe(false);

    fireEvent.click(await screen.findByRole('button', { name: 'Ghi nhận hộ cột chủ đầu tư' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu trạng thái bên' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần chọn trạng thái.');
    fireEvent.change(screen.getByLabelText('Trạng thái của bên'), { target: { value: 'DANG_XEM' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu trạng thái bên' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ghi nhận hộ phải ghi tên người của bên đó.');
    fireEvent.change(screen.getByLabelText('Tên người của bên đó'), { target: { value: 'Chủ đầu tư giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu trạng thái bên' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ghi nhận hộ phải đính kèm văn bản hoặc tệp.');
    expect(server.calls.filter((call) => call.method === 'POST' && call.url === '/api/tep')).toHaveLength(0);

    const file = new File(['văn bản giả lập'], 'bien-ban.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Văn bản hoặc tệp ghi nhận'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu trạng thái bên' }));
    await waitFor(() => expect(server.calls.filter((call) => call.method === 'POST' && call.url === '/api/ton-tai/t1/trang-thai-ben')).toHaveLength(2));
    const upload = server.calls.find((call) => call.method === 'POST' && call.url === '/api/tep');
    expect(upload?.body).toBeInstanceOf(FormData);
    const form = upload?.body as FormData;
    expect(form.get('doiTuong')).toBe('PartyStatusEvidence');
    expect(form.get('doiTuongId')).toBe('t1');
    const saved = JSON.parse(String(server.calls.filter((call) => call.method === 'POST' && call.url === '/api/ton-tai/t1/trang-thai-ben').at(-1)?.body));
    expect(saved).toEqual({ ben: 'CHU_DAU_TU', trangThai: 'DANG_XEM', ghiChu: null, tenNguoi: 'Chủ đầu tư giả lập', tepDinhKemId: 'tep-gl' });

    fireEvent.click(screen.getByText('Lịch sử trạng thái theo bên'));
    const history = screen.getByRole('list', { name: 'Lịch sử trạng thái theo bên' });
    const items = within(history).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Đồng ý');
    expect(items[0]).toHaveTextContent('Đã xem giả lập');
    expect(items[1]).toHaveTextContent('Chưa xem');
    expect(history).not.toHaveTextContent('NHA_THAU');
    expect(history).not.toHaveTextContent('DONG_Y');
  });

  it('mọi bên đồng ý chỉ là lời nhắc; giám đốc không có nút cập nhật cột tồn tại', async () => {
    const agreed = [
      event('a', 'DONG_Y', '2026-11-02T02:00:00.000Z', 2),
      event('b', 'DONG_Y', '2026-11-02T02:00:00.000Z', 2, { ben: 'TU_VAN_GIAM_SAT' }),
    ];
    const server = mockServer({
      '/api/toi': director, '/api/tep': [], '/api/du-an/p1/ton-tai': [issueRow('t1', 'TT-0001', ISSUE.tieuDe)], '/api/du-an/p1/trang-thai-ben': { loai: 'TON_TAI', muc: [] },
      '/api/ton-tai/t1': ISSUE, '/api/ton-tai/t1/trang-thai-ben': detail(agreed, { TU_VAN_GIAM_SAT: false, CHU_DAU_TU: false }),
    });
    render(<IssuesTab projectId="p1" itemId="t1" />);
    expect(await screen.findByText('Mọi bên đang theo dõi đã đồng ý')).toBeInTheDocument();
    await waitFor(() => expect(server.calls.some((call) => call.url === '/api/toi')).toBe(true));
    expect(screen.queryByRole('button', { name: /Cập nhật cột|Ghi nhận hộ cột/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Đóng tồn tại (sửa đạt)' })).toBeNull();
  });

  it('tư vấn giám sát chỉ thấy nút cột của bên mình', async () => {
    const hienTai = [event('a', 'CHUA_XEM', '2026-11-01T02:00:00.000Z', 1), event('b', 'CHUA_XEM', '2026-11-01T02:00:00.000Z', 1, { ben: 'TU_VAN_GIAM_SAT' })];
    mockServer({
      '/api/toi': tvgs, '/api/tep': [], '/api/du-an/p1/ton-tai': [issueRow('t1', 'TT-0001', ISSUE.tieuDe)], '/api/du-an/p1/trang-thai-ben': { loai: 'TON_TAI', muc: [] },
      '/api/ton-tai/t1': ISSUE, '/api/ton-tai/t1/trang-thai-ben': detail(hienTai, null),
    });
    render(<IssuesTab projectId="p1" itemId="t1" />);
    expect(await screen.findByRole('button', { name: 'Cập nhật cột tư vấn giám sát' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ghi nhận hộ|Cập nhật cột nhà thầu|Cập nhật cột chủ đầu tư/ })).toBeNull();
  });

  it('máy chủ không có đường dẫn hoặc từ chối thì danh sách tồn tại vẫn hiện, không báo đỏ', async () => {
    const missing = mockServer({ '/api/toi': engineer, '/api/tep': [], '/api/du-an/p1/ton-tai': [issueRow('t1', 'TT-0001', 'Rỗ mặt trụ (giả lập)')] });
    const first = render(<IssuesTab projectId="p1" itemId={null} />);
    expect(await screen.findByRole('link', { name: 'TT-0001' })).toBeInTheDocument();
    await waitFor(() => expect(missing.calls.some((call) => call.url.startsWith('/api/du-an/p1/trang-thai-ben'))).toBe(true));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('table', { name: 'Tồn tại hiện trường của công trình' })).toBeInTheDocument();
    first.unmount();

    mockServer({ '/api/toi': engineer, '/api/tep': [], '/api/du-an/p1/ton-tai': [issueRow('t1', 'TT-0001', 'Rỗ mặt trụ (giả lập)')], '/api/du-an/p1/trang-thai-ben': () => ({ status: 403, body: { message: 'Không mở.' } }) });
    render(<IssuesTab projectId="p1" itemId={null} />);
    expect(await screen.findByRole('note')).toHaveTextContent('Tài khoản này không xem trạng thái theo bên.');
    expect(screen.getByRole('link', { name: 'TT-0001' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
