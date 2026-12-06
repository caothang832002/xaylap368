// M32-6 (docs/67 mục 6.6, 6.7, 6.8; kiểm thử bắt buộc M32 số 9, 11 phần giao diện): Quản trị → Cấu hình mẫu (chọn phần, xem trước khác
// biệt, ghi đè, nạp, lịch sử), Quản trị → Mã công trình (ô thử mã, lưu, dự án chưa theo quy ước), cảnh báo mã ở form dự án.
// Giao diện không tự quyết: bài kiểm lời gọi gửi máy chủ và cách hiện kết quả máy chủ trả. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  compilePattern, conventionPayload, conventionProblem, countActions, groupByPart, projectCodeWarning, summaryText, togglePart, valueText, type PlanItem,
} from '../../app/web/src/admin/config-template-model';
import { ADMIN_MENU_PERMISSIONS, ADMIN_TABS, visibleAdminTabs } from '../../app/web/src/admin/model';
import { AdminPage } from '../../app/web/src/pages/AdminPage';
import { ProjectCreateForm } from '../../app/web/src/pages/CreateForms';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const ADMIN = { id: 'u-admin', hoTen: 'Quản trị giả lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DU_AN_XEM', 'DU_AN_SUA', 'CAU_HINH_MAU_NAP', 'HAN_MUC_CAU_HINH'] }] };
const VIEWER = { id: 'u-kt', hoTen: 'Kế toán giả lập', vaiTro: [{ vaiTro: 'KE_TOAN', duAnId: null, quyen: ['DU_AN_XEM'] }] };
const PARTS = [
  { ma: 'TO_CHUC', ten: 'Cây tổ chức mẫu' },
  { ma: 'HAN_MUC', ten: 'Bảng hạn mức duyệt (nạp thành bản nháp)' },
  { ma: 'MA_CONG_TRINH', ten: 'Quy ước mã công trình' },
];
const TEMPLATE = { ma: '368', ten: '368 — theo tài liệu gửi 03/12/2026 (giả lập)', phienBan: 1, nguon: 'Tóm tắt tài liệu giả lập — docs/66', ghiChu: null, phan: PARTS, napLanCuoi: null, loiNhac: 'Nạp xong là bản nháp — bảng hạn mức cần trình và duyệt mới có hiệu lực.' };
const CONV = { batBuoc: false, mauRegex: 'G[A-Z0-9]{1,19}', moTa: 'bắt đầu bằng G, chữ in hoa hoặc số, 2–20 ký tự (giả lập)', viDu: 'G368' };
const ITEMS: PlanItem[] = [
  { phan: 'TO_CHUC', ma: 'BDH-NAM', ten: 'BĐH miền Nam (KHU_VUC)', viec: 'TAO', lyDo: null },
  { phan: 'TO_CHUC', ma: 'PTH', ten: 'Phòng Tổng hợp (PHONG)', viec: 'BO_QUA_DA_CO', lyDo: 'Đã có đơn vị cùng mã.' },
  { phan: 'HAN_MUC', ma: 'DON_MUA', ten: 'Đơn mua — phiên bản 3, bản nháp', viec: 'TAO', lyDo: null, moi: { phienBan: 3, trangThai: 'NHAP', bac: [{}, {}, {}] } },
  { phan: 'MA_CONG_TRINH', ma: 'maCongTrinh', ten: 'Quy ước mã công trình', viec: 'CAN_GHI_DE', lyDo: 'Cấu hình đang có giá trị khác — chọn ghi đè nếu muốn thay.', cu: { batBuoc: false, mauRegex: '.*', moTa: 'mọi mã', viDu: '' }, moi: CONV },
];

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

const bodyOf = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => JSON.parse(String(calls.filter((c) => c.method === method && c.url === url).at(-1)!.body));

describe('M32-6: hàm thuần', () => {
  it('bài 11 (giao diện): cảnh báo mã giống máy chủ — so trọn cả mã, mã trống hoặc chưa có quy ước thì không cảnh báo', () => {
    expect(compilePattern('G[')).toBeNull();
    expect(projectCodeWarning(CONV, 'G368A')).toBeNull();
    expect(projectCodeWarning(CONV, 'XG368')).toBe('Mã không theo quy ước: bắt đầu bằng G, chữ in hoa hoặc số, 2–20 ký tự (giả lập), ví dụ G368.');
    // So trọn cả mã: phần đầu khớp chưa đủ.
    expect(projectCodeWarning(CONV, 'G368-01')).not.toBeNull();
    expect(projectCodeWarning(CONV, '  ')).toBeNull();
    expect(projectCodeWarning({ ...CONV, mauRegex: null }, 'bất kỳ')).toBeNull();
    expect(projectCodeWarning(null, 'bất kỳ')).toBeNull();
    expect(projectCodeWarning({ ...CONV, moTa: '', viDu: '' }, 'x')).toBe('Mã không theo quy ước: G[A-Z0-9]{1,19}.');
  });

  it('kiểm biểu mẫu Mã công trình trước khi gửi: biểu thức sai, quá dài, ví dụ không khớp, bắt buộc mà không có mẫu', () => {
    expect(conventionProblem({ ...CONV, mauRegex: 'G[' })).toBe('Biểu thức mẫu mã không hợp lệ.');
    expect(conventionProblem({ ...CONV, mauRegex: 'A'.repeat(201) })).toContain('tối đa 200');
    expect(conventionProblem({ ...CONV, viDu: 'X1' })).toBe('Mã ví dụ không khớp với mẫu.');
    expect(conventionProblem({ batBuoc: true, mauRegex: '', moTa: '', viDu: '' })).toContain('không đặt bắt buộc');
    expect(conventionProblem(CONV)).toBeNull();
    expect(conventionPayload({ batBuoc: true, mauRegex: '  ', moTa: ' a ', viDu: '' })).toEqual({ batBuoc: false, mauRegex: null, moTa: 'a', viDu: '' });
  });

  it('xem trước: nhóm theo phần đúng thứ tự mẫu, đếm việc, giá trị cũ → mới đọc được; chọn phần giữ thứ tự', () => {
    expect(groupByPart(ITEMS, PARTS).map((g) => [g.phan.ma, g.items.length])).toEqual([['TO_CHUC', 2], ['HAN_MUC', 1], ['MA_CONG_TRINH', 1]]);
    expect(countActions(ITEMS)).toEqual({ tao: 2, boQua: 1, canGhiDe: 1, loi: 0 });
    expect(summaryText(ITEMS)).toContain('1 cấu hình đang có giá trị khác');
    expect(valueText(CONV)).toBe('bắt đầu bằng G, chữ in hoa hoặc số, 2–20 ký tự (giả lập) · ví dụ G368 · chỉ cảnh báo');
    expect(valueText(ITEMS[2]!.moi)).toBe('Phiên bản 3, 3 bậc, trạng thái nháp');
    expect(valueText(['Thép', 'Xi măng'])).toBe('Thép, Xi măng');
    expect(togglePart(['MA_CONG_TRINH'], 'TO_CHUC', PARTS)).toEqual(['TO_CHUC', 'MA_CONG_TRINH']);
    expect(togglePart(['TO_CHUC', 'MA_CONG_TRINH'], 'TO_CHUC', PARTS)).toEqual(['MA_CONG_TRINH']);
  });

  it('hai thẻ mới: chỉ hiện với người có CAU_HINH_MAU_NAP toàn công ty; có trong quyền mở menu Quản trị; địa chỉ đúng', () => {
    expect(ADMIN_TABS).toEqual(expect.arrayContaining(['cau-hinh-mau', 'ma-cong-trinh']));
    expect(visibleAdminTabs(ADMIN)).toEqual(expect.arrayContaining(['cau-hinh-mau', 'ma-cong-trinh']));
    expect(visibleAdminTabs(VIEWER)).not.toContain('cau-hinh-mau');
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'X', duAnId: 'p1', quyen: ['CAU_HINH_MAU_NAP'] }] })).not.toContain('ma-cong-trinh');
    expect(ADMIN_MENU_PERMISSIONS).toContain('CAU_HINH_MAU_NAP');
    expect(parseRoute('#/quan-tri/cau-hinh-mau')).toEqual({ page: 'quan-tri', tab: 'cau-hinh-mau' });
    expect(parseRoute('#/quan-tri/ma-cong-trinh')).toEqual({ page: 'quan-tri', tab: 'ma-cong-trinh' });
  });
});

describe('M32-6: Quản trị → Cấu hình mẫu', () => {
  const history = [
    { id: 'h1', mau: '368', phienBanMau: 1, nguoiNap: { id: 'u-admin', hoTen: 'Quản trị giả lập' }, napLuc: '2026-12-05T03:00:00.000Z', phan: ['TO_CHUC'], ghiDe: false, ketQua: [{ phan: 'TO_CHUC', ma: 'A', ten: 'A', ketQua: 'DA_TAO', lyDo: null }, { phan: 'TO_CHUC', ma: 'B', ten: 'B', ketQua: 'BO_QUA_DA_CO', lyDo: null }], bangHanMucNhap: [] },
  ];

  it('bài 9 (giao diện): danh sách mẫu, lời nhắc bản nháp, chọn phần → Xem trước gửi đúng phần, hiện bảng khác biệt theo phần; Nạp chỉ hiện sau xem trước', async () => {
    const { calls } = mockServer({
      '/api/toi': ADMIN,
      '/api/cau-hinh-mau': [TEMPLATE],
      '/api/cau-hinh-mau-lich-su': history,
      'POST /api/cau-hinh-mau/368/xem-truoc': { mau: TEMPLATE, phan: ['TO_CHUC', 'HAN_MUC', 'MA_CONG_TRINH'], ghiDe: false, canhBao: null, viec: ITEMS },
    });
    render(<AdminPage tab="cau-hinh-mau" />);
    const card = await screen.findByLabelText(`Mẫu ${TEMPLATE.ten}`);
    expect(card).toHaveTextContent('Nạp xong là bản nháp');
    expect(card).toHaveTextContent('Tóm tắt tài liệu giả lập — docs/66');
    // Lịch sử nạp có tóm tắt kết quả.
    const hist = await screen.findByRole('table', { name: 'Lịch sử nạp cấu hình mẫu' });
    expect(within(hist).getByText('1 tạo, 1 bỏ qua')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nạp' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Bảng hạn mức duyệt (nạp thành bản nháp)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    await screen.findByLabelText('Kết quả xem trước');
    expect(bodyOf(calls, 'POST', '/api/cau-hinh-mau/368/xem-truoc')).toEqual({ phan: ['TO_CHUC', 'MA_CONG_TRINH'], ghiDe: false });
    const org = screen.getByRole('table', { name: 'Xem trước — Cây tổ chức mẫu' });
    expect(within(org).getByText('BDH-NAM').closest('tr')).toHaveTextContent('Tạo mới');
    expect(within(org).getByText('PTH').closest('tr')).toHaveTextContent('Đã có, bỏ qua');
    const code = screen.getByRole('table', { name: 'Xem trước — Quy ước mã công trình' });
    expect(code).toHaveTextContent('Đang có giá trị khác');
    expect(code).toHaveTextContent('Đang có: mọi mã · chỉ cảnh báo → Mẫu:');
    // Có mục đang có giá trị khác → hiện ô chọn ghi đè; xem trước không gọi nạp.
    expect(screen.getByRole('checkbox', { name: /Ghi đè cấu hình đang có/ })).not.toBeChecked();
    expect(calls.some((c) => c.url.endsWith('/nap'))).toBe(false);
    expect(screen.getByRole('button', { name: 'Nạp' })).toBeInTheDocument();
  });

  it('chọn ghi đè thì phải xem trước lại; Nạp gửi ghiDe, hiện kết quả theo phần và liên kết tới bảng hạn mức nháp', async () => {
    const { calls } = mockServer({
      '/api/toi': ADMIN,
      '/api/cau-hinh-mau': [TEMPLATE],
      '/api/cau-hinh-mau-lich-su': [],
      'POST /api/cau-hinh-mau/368/xem-truoc': (init: RequestInit | undefined) => {
        const ghiDe = JSON.parse(String(init?.body)).ghiDe as boolean;
        return { body: { mau: TEMPLATE, phan: ['TO_CHUC', 'HAN_MUC', 'MA_CONG_TRINH'], ghiDe, canhBao: 'Mẫu này đã nạp lúc 2026-12-05T03:00:00.000Z.', viec: ITEMS.map((i) => (i.viec === 'CAN_GHI_DE' && ghiDe ? { ...i, viec: 'GHI_DE' } : i)) } };
      },
      'POST /api/cau-hinh-mau/368/nap': {
        id: 'l1', napLuc: '2026-12-06T03:00:00.000Z', canhBao: null, phan: ['TO_CHUC', 'HAN_MUC', 'MA_CONG_TRINH'], bangHanMucNhap: ['pol-1'],
        loiNhac: 'Bảng hạn mức vừa tạo là bản nháp.',
        ketQua: [
          { phan: 'TO_CHUC', ma: 'BDH-NAM', ten: 'BĐH miền Nam (KHU_VUC)', ketQua: 'DA_TAO', lyDo: null },
          { phan: 'HAN_MUC', ma: 'DON_MUA', ten: 'Đơn mua — phiên bản 3, bản nháp', ketQua: 'DA_TAO', lyDo: null },
          { phan: 'MA_CONG_TRINH', ma: 'maCongTrinh', ten: 'Quy ước mã công trình', ketQua: 'GHI_DE', lyDo: 'Ghi đè giá trị đang có (đã chọn ghi đè).' },
        ],
      },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<AdminPage tab="cau-hinh-mau" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xem trước' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Ghi đè cấu hình đang có/ }));
    // Đổi lựa chọn → bỏ bản xem trước cũ, phải xem trước lại mới nạp được.
    expect(screen.queryByRole('button', { name: 'Nạp' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    await waitFor(() => expect(screen.getByRole('table', { name: 'Xem trước — Quy ước mã công trình' })).toHaveTextContent('Sẽ ghi đè'));
    expect(screen.getByText('Mẫu này đã nạp lúc 2026-12-05T03:00:00.000Z.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nạp' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/cau-hinh-mau/368/nap')).toBe(true));
    // Có cảnh báo "đã nạp lúc …" thì hỏi lại trước khi nạp.
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('đã nạp lúc'));
    expect(bodyOf(calls, 'POST', '/api/cau-hinh-mau/368/nap')).toEqual({ phan: ['TO_CHUC', 'HAN_MUC', 'MA_CONG_TRINH'], ghiDe: true });
    const result = await screen.findByRole('table', { name: 'Kết quả nạp — Quy ước mã công trình' });
    expect(result).toHaveTextContent('Đã ghi đè');
    expect(screen.getByText(/Đã tạo 1 bảng hạn mức nháp/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở Bảng hạn mức duyệt để trình' })).toHaveAttribute('href', '#/han-muc');
    // Nạp xong tải lại danh sách và lịch sử.
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/cau-hinh-mau-lich-su').length).toBeGreaterThan(1));
  });

  it('bỏ hết phần thì báo ngay, không gọi máy chủ; lỗi máy chủ hiện đúng lời', async () => {
    const { calls } = mockServer({
      '/api/toi': ADMIN,
      '/api/cau-hinh-mau': [{ ...TEMPLATE, phan: [PARTS[0]] }],
      '/api/cau-hinh-mau-lich-su': [],
    });
    render(<AdminPage tab="cau-hinh-mau" />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Cây tổ chức mẫu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Chọn ít nhất một phần để nạp.');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});

describe('M32-6: Quản trị → Mã công trình', () => {
  it('bài 11 (giao diện): ô thử mã theo mẫu đang nhập; biểu thức sai báo ngay, không gửi; lưu gửi đúng dữ liệu; liệt kê dự án chưa theo quy ước', async () => {
    const { calls } = mockServer({
      '/api/toi': ADMIN,
      '/api/cau-hinh/ma-cong-trinh': { ...CONV, duAnChuaTheoQuyUoc: [{ id: 'p9', ma: 'DA-CU-09', ten: 'Dự án cũ giả lập' }] },
      'PUT /api/cau-hinh/ma-cong-trinh': CONV,
    });
    render(<AdminPage tab="ma-cong-trinh" />);
    const table = await screen.findByRole('table', { name: 'Dự án chưa theo quy ước mã' });
    expect(within(table).getByRole('link', { name: 'DA-CU-09' })).toHaveAttribute('href', '#/du-an/p9');

    fireEvent.change(screen.getByLabelText('Mã cần thử'), { target: { value: 'X12' } });
    expect(screen.getByText(/Mã không theo quy ước: bắt đầu bằng G/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Mã cần thử'), { target: { value: 'G12' } });
    expect(screen.getByText('Mã theo đúng quy ước.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Mẫu mã (biểu thức chính quy)'), { target: { value: 'G[' } });
    expect(screen.getAllByText('Biểu thức mẫu mã không hợp lệ.').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu quy ước' }));
    await waitFor(() => expect(screen.getAllByRole('alert').some((a) => a.textContent?.includes('Biểu thức mẫu mã không hợp lệ.'))).toBe(true));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    fireEvent.change(screen.getByLabelText('Mẫu mã (biểu thức chính quy)'), { target: { value: 'G[0-9]+' } });
    fireEvent.change(screen.getByLabelText('Mã ví dụ'), { target: { value: 'G01' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Bắt buộc/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu quy ước' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(bodyOf(calls, 'PUT', '/api/cau-hinh/ma-cong-trinh')).toEqual({ batBuoc: true, mauRegex: 'G[0-9]+', moTa: CONV.moTa, viDu: 'G01' });
  });
});

describe('M32-6: cảnh báo mã ở form dự án', () => {
  it('gõ mã không theo quy ước → cảnh báo vàng ngay (chỉ cảnh báo: vẫn lập được); lập xong hiện cảnh báo máy chủ trả', async () => {
    const { calls } = mockServer({
      '/api/toi': ADMIN,
      '/api/doi-tac': [],
      '/api/cau-hinh/ma-cong-trinh/quy-uoc': CONV,
      'POST /api/du-an': { id: 'p-moi', canhBaoMa: 'Mã không theo quy ước: bắt đầu bằng G (giả lập).' },
    });
    render(<ProjectCreateForm />);
    await waitFor(() => expect(calls.some((c) => c.url === '/api/cau-hinh/ma-cong-trinh/quy-uoc')).toBe(true));
    fireEvent.change(screen.getByLabelText('Mã dự án'), { target: { value: 'DA-01' } });
    expect(await screen.findByText(/Mã không theo quy ước: bắt đầu bằng G, chữ in hoa hoặc số/)).toHaveTextContent('Vẫn lập được dự án.');
    fireEvent.change(screen.getByLabelText('Mã dự án'), { target: { value: 'G01' } });
    expect(screen.queryByText(/Mã không theo quy ước/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Mã dự án'), { target: { value: 'DA-01' } });
    fireEvent.change(screen.getByLabelText('Tên dự án'), { target: { value: 'Dự án giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập dự án' }));
    expect(await screen.findByText(/Đã lập dự án\. Mã không theo quy ước: bắt đầu bằng G \(giả lập\)\./)).toBeInTheDocument();
  });

  it('quy ước bắt buộc → câu nhắc phải sửa mã; không đọc được quy ước (không có quyền) thì không cảnh báo trước', async () => {
    mockServer({ '/api/toi': ADMIN, '/api/doi-tac': [], '/api/cau-hinh/ma-cong-trinh/quy-uoc': { ...CONV, batBuoc: true } });
    const { unmount } = render(<ProjectCreateForm />);
    await waitFor(() => expect(screen.getByLabelText('Mã dự án')).toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.change(screen.getByLabelText('Mã dự án'), { target: { value: 'DA-01' } });
    expect(await screen.findByText(/sửa mã thì mới lập được dự án/)).toBeInTheDocument();
    unmount();
    vi.unstubAllGlobals();
    mockServer({ '/api/toi': ADMIN, '/api/doi-tac': [], '/api/cau-hinh/ma-cong-trinh/quy-uoc': () => ({ status: 403, body: { message: 'Không có quyền' } }) });
    render(<ProjectCreateForm />);
    fireEvent.change(await screen.findByLabelText('Mã dự án'), { target: { value: 'DA-01' } });
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByText(/Mã không theo quy ước/)).not.toBeInTheDocument();
  });
});
