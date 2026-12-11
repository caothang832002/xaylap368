// M8-7 (docs/46 mục M8, ghi chú M8-2, M8-4, M8-6): các trang rút gọn cho tài khoản ngoài — trang dự án, trang hợp đồng (BOQ,
// kỳ thanh toán, vật tư cấp hộ của thầu phụ), trang tài khoản tự đổi mật khẩu; chuông nhắc hạn ẩn với tài khoản ngoài.
// Các trang chỉ gọi đường dẫn máy chủ đã mở cho tài khoản ngoài; phần dự án chưa mở (403) hiện lời báo, không phải lỗi.
// Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/web/src/App';
import { setToken } from '../../app/web/src/api';
import { contractTabsFor, delayLabel, externalRolesOf, indentedName, passwordProblem } from '../../app/web/src/external/model';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { AccountPage, ExternalContractPage, ExternalProjectPage } from '../../app/web/src/pages/ExternalPortalPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const PROJECTS = [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt sông giả lập' }];
const external = (vaiTro: string) => ({ id: 'u-ngoai', tenDangNhap: 'ngoai.gl', hoTen: 'Người ngoài giả lập', taiKhoanNgoai: true, vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM'] }], quyenCapRieng: [] });
const SUB = external('THAU_PHU');
const TVGS = external('TU_VAN_GIAM_SAT');
const CONTRACT = { id: 'c2', number: 'HĐTP-GL-01', title: 'Thi công thân trụ (giả lập)', direction: 'GIAO_THAU', signedDate: '2026-08-15T00:00:00.000Z', projectId: 'p1', partyA: { name: 'Xây lắp 368 (giả lập)' }, partyB: { name: 'Công ty thầu phụ giả lập' } };
const MAIN = { ...CONTRACT, id: 'c1', number: 'HĐ-GL-01', title: null, direction: 'NHAN_THAU', partyA: { name: 'Ban quản lý dự án giả lập' }, partyB: { name: 'Xây lắp 368 (giả lập)' } };
const boqLine = (masked: boolean) => ({ id: 'b1', code: 'BT.01', description: 'Bê tông thân trụ C30 (giao thầu)', unit: 'm3', quantity: '100.0000', unitPrice: masked ? null : '2000000', amount: masked ? null : '200000000', ...(masked ? { daCheDonGia: true } : {}) });
const BOQ_MASKED = { phienBan: { id: 'v1', number: 'HĐTP-GL-01', seq: 0 }, dong: [boqLine(true)], tong: null };
const BOQ_OPEN = { phienBan: { id: 'v1', number: 'HĐTP-GL-01', seq: 0 }, dong: [boqLine(false)], tong: '200000000' };
const PERIODS = [{ id: 'k1', ky: 1, tuNgay: '2026-10-01T00:00:00.000Z', denNgay: '2026-10-31T00:00:00.000Z', trangThai: 'DA_DUYET', soDong: 1, giaTriKyNay: '120000000', giaTriDeNghi: '117000000', giaTriDuocChapNhan: null }];
const PERIOD = {
  id: 'k1', ky: 1, tuNgay: '2026-10-01T00:00:00.000Z', denNgay: '2026-10-31T00:00:00.000Z', trangThai: 'DA_DUYET',
  dong: [{ dongBoqKey: 'lk1', maHieu: 'BT.01', noiDung: 'Bê tông thân trụ C30 (giao thầu)', donVi: 'm3', cachTinh: 'KHOI_LUONG', khoiLuongKyNay: '60.0000', tyLeLuyKe: null, unitPrice: '2000000', amount: '120000000' }],
  khauTru: [{ loai: 'VAT_TU_CAP_HO', dienGiai: 'Vật tư cấp hộ theo phiếu xuất PX-GL-0001 ngày 2026-10-12', tuPhieuKho: true, soTien: '3000000' }],
  tongHop: { giaTriKy: '120000000', thue: '0', thuHoiTamUng: '0', giuLai: '0', khauTruKhac: '3000000', deNghi: '117000000', duocChapNhan: null },
};
const SUPPLIED = { contractId: 'c2', phieu: [{ soPhieu: 'PX-GL-0001', ngay: '2026-10-12T00:00:00.000Z', vatTu: [{ ma: 'XM', ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '2.0000' }], coHoanLai: false, giaTriCapHo: null, kyKhauTru: null }], tong: null, daCheDonGia: true };
const ISSUES = [{ id: 't1', so: 'TT-0001', mucDo: 'TRUNG_BINH', tieuDe: 'Rỗ bề mặt thân trụ T2 (giả lập)', viTri: 'Trụ T2', hanSua: '2026-12-05T00:00:00.000Z', trangThai: 'MO' }];
const closed = (message: string) => () => ({ status: 403, body: { message } });

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
  window.location.hash = '';
});

describe('M8-7: hàm thuần của các trang cho tài khoản ngoài', () => {
  it('thẻ hợp đồng theo vai trò ở đúng dự án; kiểm mật khẩu trước khi gửi; địa chỉ trang tài khoản', () => {
    expect(externalRolesOf(SUB, 'p1')).toEqual(['THAU_PHU']);
    expect(externalRolesOf(SUB, 'p2')).toEqual([]); // vai trò ở dự án khác không tính
    expect(externalRolesOf(null)).toEqual([]);
    expect(contractTabsFor(['THAU_PHU'])).toEqual(['thong-tin', 'thanh-toan', 'cap-ho']);
    expect(contractTabsFor(['TU_VAN_GIAM_SAT'])).toEqual(['thong-tin']);
    expect(contractTabsFor([])).toEqual(['thong-tin']);
    const form = { matKhauCu: 'mat-khau-cu-gl', matKhauMoi: 'mat-khau-moi-gl', nhapLai: 'mat-khau-moi-gl' };
    expect(passwordProblem(form)).toBeNull();
    expect(passwordProblem({ ...form, matKhauCu: '' })).toBe('Cần nhập mật khẩu đang dùng.');
    expect(passwordProblem({ ...form, matKhauMoi: 'ngan', nhapLai: 'ngan' })).toBe('Mật khẩu mới tối thiểu 8 ký tự.');
    expect(passwordProblem({ ...form, nhapLai: 'mat-khau-khac-gl' })).toBe('Hai lần nhập mật khẩu mới không giống nhau.');
    expect(passwordProblem({ matKhauCu: 'mat-khau-moi-gl', matKhauMoi: 'mat-khau-moi-gl', nhapLai: 'mat-khau-moi-gl' })).toBe('Mật khẩu mới phải khác mật khẩu đang dùng.');
    expect(parseRoute('#/tai-khoan')).toEqual({ page: 'tai-khoan' });
  });
});

describe('M8-7: trang dự án rút gọn', () => {
  it('thầu phụ: thấy hợp đồng của mình và tồn tại giao cho đơn vị mình; chỉ gọi các đường dẫn đã mở cho tài khoản ngoài', async () => {
    const { calls } = mockServer({ '/api/du-an': PROJECTS, '/api/du-an/p1/hop-dong': [CONTRACT], '/api/du-an/p1/ton-tai': ISSUES });
    render(<ExternalProjectPage projectId="p1" me={SUB} />);
    expect(await screen.findByRole('heading', { name: 'DA-GL-01 – Cầu vượt sông giả lập' })).toBeInTheDocument();
    const contracts = await screen.findByRole('table', { name: 'Hợp đồng được xem' });
    expect(within(contracts).getByRole('link', { name: 'HĐTP-GL-01' })).toHaveAttribute('href', '#/hop-dong/c2');
    expect(contracts).toHaveTextContent('Giao thầu');
    expect(contracts).toHaveTextContent('15/08/2026');
    const issues = await screen.findByRole('table', { name: 'Tồn tại giao cho đơn vị tôi' });
    const row = within(issues).getByText('Rỗ bề mặt thân trụ T2 (giả lập)').closest('tr')!;
    expect(row).toHaveTextContent('Chưa sửa');
    expect(row).toHaveTextContent('05/12/2026');
    expect(row).toHaveClass('ui-dong-cho');
    // M8-11: tồn tại đang mở có nút "Báo đã sửa" (bài riêng ở supplier-portal.test.tsx).
    expect(within(issues).getByRole('button', { name: 'Báo đã sửa TT-0001' })).toBeInTheDocument();
    // Thầu phụ không có lối sang nhật ký, nghiệm thu, đề trình.
    expect(screen.queryByRole('link', { name: 'Nhật ký thi công' })).toBeNull();
    expect(calls.map((c) => c.url).sort()).toEqual(['/api/du-an', '/api/du-an/p1/ho-so/thu-muc', '/api/du-an/p1/hop-dong', '/api/du-an/p1/ton-tai']);
  });

  it('dự án chưa mở phần nào thì hiện lời báo của máy chủ dạng ghi chú, không báo lỗi đỏ', async () => {
    mockServer({ '/api/du-an': PROJECTS, '/api/du-an/p1/hop-dong': [CONTRACT], '/api/du-an/p1/ton-tai': closed('Dự án chưa mở phần tồn tại hiện trường cho tài khoản của bạn.') });
    render(<ExternalProjectPage projectId="p1" me={SUB} />);
    const note = await screen.findByText('Dự án chưa mở phần tồn tại hiện trường cho tài khoản của bạn.');
    expect(note.closest('[role="note"]')).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(await screen.findByRole('table', { name: 'Hợp đồng được xem' })).toBeInTheDocument();
  });

  it('tư vấn giám sát: có lối sang nhật ký, nghiệm thu, đề trình; hợp đồng chưa mở thì báo; không gọi danh sách tồn tại của thầu phụ', async () => {
    const { calls } = mockServer({ '/api/du-an': PROJECTS, '/api/du-an/p1/hop-dong': closed('Dự án chưa mở phần hợp đồng cho tài khoản của bạn.') });
    render(<ExternalProjectPage projectId="p1" me={TVGS} />);
    expect(await screen.findByText('Dự án chưa mở phần hợp đồng cho tài khoản của bạn.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Nhật ký thi công' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky');
    expect(screen.getByRole('link', { name: 'Nghiệm thu' })).toHaveAttribute('href', '#/du-an/p1/nghiem-thu');
    expect(screen.getByRole('link', { name: 'Đề trình, hỏi đáp, tồn tại' })).toHaveAttribute('href', '#/du-an/p1/hien-truong');
    expect(screen.queryByText('Tồn tại hiện trường giao cho đơn vị tôi')).toBeNull();
    expect(calls.some((c) => c.url.includes('ton-tai'))).toBe(false);
  });
});

describe('M8-7: trang hợp đồng rút gọn', () => {
  it('thầu phụ, dự án chưa mở đơn giá: BOQ có khối lượng, đơn giá và thành tiền ghi "Không hiển thị", không có tổng; có ba thẻ', async () => {
    const { calls } = mockServer({ '/api/hop-dong/c2': CONTRACT, '/api/hop-dong/c2/boq': BOQ_MASKED });
    render(<ExternalContractPage id="c2" tab="thong-tin" me={SUB} />);
    expect(await screen.findByRole('heading', { name: /Hợp đồng HĐTP-GL-01/ })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Các phần của hợp đồng' });
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual(['Hợp đồng và BOQ', 'Kỳ thanh toán', 'Vật tư cấp hộ']);
    expect(within(tabs).getByRole('link', { name: 'Kỳ thanh toán' })).toHaveAttribute('href', '#/hop-dong/c2/thanh-toan');
    const table = await screen.findByRole('table', { name: 'Bảng khối lượng hợp đồng' });
    const row = within(table).getByText('Bê tông thân trụ C30 (giao thầu)').closest('tr')!;
    expect(row).toHaveTextContent('100');
    expect(within(row).getAllByText('Không hiển thị')).toHaveLength(2);
    expect(screen.getByText(/Đơn giá và số tiền chưa được mở cho tài khoản của bạn/)).toBeInTheDocument();
    expect(screen.queryByText(/Tổng thành tiền/)).toBeNull();
    expect(screen.getByText('Công ty thầu phụ giả lập')).toBeInTheDocument();
    // Không gọi các đường dẫn nội bộ của trang hợp đồng đầy đủ (ràng buộc, bảo lãnh, lịch sử, trần, tệp).
    // M8-8: thêm đúng một lời gọi lấy danh sách tệp của chính hợp đồng này (đường dẫn mở cho thầu phụ từ M8-4).
    expect(calls.map((c) => c.url).sort()).toEqual(['/api/hop-dong/c2', '/api/hop-dong/c2/boq', '/api/tep?doiTuong=Contract&doiTuongId=c2']);
  });

  it('thầu phụ, dự án đã mở đơn giá: hiện đơn giá, thành tiền và tổng đúng số máy chủ trả', async () => {
    mockServer({ '/api/hop-dong/c2': CONTRACT, '/api/hop-dong/c2/boq': BOQ_OPEN });
    render(<ExternalContractPage id="c2" tab="thong-tin" me={SUB} />);
    const table = await screen.findByRole('table', { name: 'Bảng khối lượng hợp đồng' });
    const row = within(table).getByText('Bê tông thân trụ C30 (giao thầu)').closest('tr')!;
    expect(row).toHaveTextContent('2.000.000');
    expect(row).toHaveTextContent('200.000.000');
    expect(screen.getByText(/Tổng thành tiền/)).toHaveTextContent('200.000.000');
    expect(screen.queryByText('Không hiển thị')).toBeNull();
  });

  it('kỳ thanh toán: danh sách kỳ đã duyệt, bấm "Xem" ra dòng khối lượng, khấu trừ cấp hộ và số đề nghị — không tự tính', async () => {
    const { calls } = mockServer({ '/api/hop-dong/c2': CONTRACT, '/api/hop-dong/c2/thau-phu/thanh-toan': PERIODS, '/api/thau-phu/thanh-toan/k1': PERIOD });
    render(<ExternalContractPage id="c2" tab="thanh-toan" me={SUB} />);
    const table = await screen.findByRole('table', { name: 'Kỳ thanh toán của hợp đồng' });
    expect(table).toHaveTextContent('01/10/2026 – 31/10/2026');
    expect(table).toHaveTextContent('Đã duyệt');
    expect(table).toHaveTextContent('117.000.000');
    expect(screen.getByText(/Chỉ hiện các kỳ đã được duyệt/)).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/thau-phu/thanh-toan/k1')).toBe(false); // chưa bấm thì chưa tải chi tiết
    fireEvent.click(within(table).getByRole('button', { name: 'Xem kỳ 1' }));
    const lines = await screen.findByRole('table', { name: 'Khối lượng kỳ 1' });
    expect(lines).toHaveTextContent('60');
    expect(lines).toHaveTextContent('120.000.000');
    const deductions = screen.getByRole('table', { name: 'Khấu trừ kỳ 1' });
    expect(deductions).toHaveTextContent('Vật tư cấp hộ');
    expect(deductions).toHaveTextContent('3.000.000');
    const proposed = screen.getByText('Giá trị đề nghị thanh toán').nextElementSibling!;
    expect(proposed).toHaveTextContent('117.000.000');
    expect(screen.queryByText('Giá trị được chấp nhận')).toBeNull(); // chưa có thì không hiện
  });

  it('vật tư cấp hộ: phiếu, vật tư, số lượng; giá trị chưa mở thì "Không hiển thị"; dự án chưa mở phần này thì hiện lời báo', async () => {
    mockServer({ '/api/hop-dong/c2': CONTRACT, '/api/hop-dong/c2/thau-phu/cap-ho': SUPPLIED });
    const first = render(<ExternalContractPage id="c2" tab="cap-ho" me={SUB} />);
    const table = await screen.findByRole('table', { name: 'Vật tư cấp hộ' });
    const row = within(table).getByText('PX-GL-0001').closest('tr')!;
    expect(row).toHaveTextContent('Xi măng PCB40 giả lập: 2 tấn');
    expect(row).toHaveTextContent('12/10/2026');
    expect(row).toHaveTextContent('Không hiển thị');
    expect(row).toHaveTextContent('Chưa có kỳ đã duyệt');
    expect(screen.queryByText(/Tổng giá trị cấp hộ/)).toBeNull();
    first.unmount();
    vi.unstubAllGlobals();
    mockServer({ '/api/hop-dong/c2': CONTRACT, '/api/hop-dong/c2/thau-phu/cap-ho': closed('Dự án chưa mở phần này cho tài khoản thầu phụ.') });
    render(<ExternalContractPage id="c2" tab="cap-ho" me={SUB} />);
    expect(await screen.findByText('Dự án chưa mở phần này cho tài khoản thầu phụ.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('tư vấn giám sát: chỉ có phần hợp đồng và BOQ, không có thẻ kỳ thanh toán, cấp hộ dù gõ thẳng địa chỉ', async () => {
    const { calls } = mockServer({ '/api/hop-dong/c1': MAIN, '/api/hop-dong/c1/boq': { ...BOQ_OPEN, dong: [{ ...boqLine(false), description: 'Bê tông thân trụ C30' }] } });
    render(<ExternalContractPage id="c1" tab="thanh-toan" me={TVGS} />);
    expect(await screen.findByRole('table', { name: 'Bảng khối lượng hợp đồng' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Các phần của hợp đồng' })).toBeNull();
    expect(calls.some((c) => c.url.includes('thau-phu'))).toBe(false);
  });
});

describe('M8-7: khung ứng dụng và trang tài khoản', () => {
  it('ứng dụng nhận ra tài khoản ngoài: mở trang dự án rút gọn, không gọi đường dẫn nội bộ, không có chuông nhắc hạn, menu chỉ còn phần của mình', async () => {
    window.location.hash = '#/du-an/p1';
    const { calls } = mockServer({ '/api/toi': SUB, '/api/du-an': PROJECTS, '/api/du-an/p1/hop-dong': [CONTRACT], '/api/du-an/p1/ton-tai': ISSUES });
    render(<App loadHealth={async () => ({ trangThai: 'ok' as const, coSoDuLieu: 'ok' as const, thoiDiem: '' })} />);
    expect(await screen.findByRole('table', { name: 'Hợp đồng được xem' })).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'Chức năng chính' });
    await waitFor(() => expect(within(menu).queryByText('Tổng quan')).toBeNull());
    expect(within(menu).getAllByRole('link').map((a) => a.textContent)).toEqual(['Dự án', 'Phiếu chuyển giao đến', 'Hợp đồng']);
    expect(screen.queryByRole('link', { name: /Nhắc hạn/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Người ngoài giả lập' })).toHaveAttribute('href', '#/tai-khoan');
    const urls = calls.map((c) => c.url);
    expect(urls).not.toContain('/api/nhac-han');
    expect(urls).not.toContain('/api/du-an/p1'); // chi tiết dự án, nhân sự, giá trị: chỉ của người trong công ty
    expect(urls.some((u) => u.includes('nhan-su') || u.includes('bao-cao'))).toBe(false);
  });

  it('người trong công ty: chuông nhắc hạn vẫn có và chỉ gọi sau khi biết người dùng là ai', async () => {
    const { calls } = mockServer({ '/api/du-an': PROJECTS, '/api/nhac-han': { muc: [{}, {}] } });
    const internal = { hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] };
    const { rerender } = render(<AppShell me={null} route={{ page: 'du-an' }} onLogout={() => undefined}><p>Nội dung</p></AppShell>);
    await waitFor(() => expect(calls.some((c) => c.url === '/api/du-an')).toBe(true));
    expect(calls.some((c) => c.url === '/api/nhac-han')).toBe(false);
    rerender(<AppShell me={internal} route={{ page: 'du-an' }} onLogout={() => undefined}><p>Nội dung</p></AppShell>);
    expect(await screen.findByRole('link', { name: 'Nhắc hạn: 2 mục cần xem' })).toBeInTheDocument();
  });

  it('tự đổi mật khẩu: kiểm tại chỗ trước, máy chủ từ chối thì hiện lỗi, đổi xong xóa ô và báo; không gửi ô "nhập lại"', async () => {
    let attempts = 0;
    const { calls } = mockServer({ 'POST /api/toi/doi-mat-khau': () => (++attempts === 1 ? { status: 400, body: { message: 'Mật khẩu cũ không đúng.' } } : { body: { daDoi: true } }) });
    render(<AccountPage me={SUB} />);
    expect(screen.getByText('ngoai.gl')).toBeInTheDocument();
    const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
    fireEvent.change(field('Mật khẩu đang dùng'), { target: { value: 'mat-khau-sai-gl' } });
    fireEvent.change(field('Mật khẩu mới'), { target: { value: 'mat-khau-moi-gl' } });
    fireEvent.change(field('Nhập lại mật khẩu mới'), { target: { value: 'mat-khau-khac-gl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect(await screen.findByText('Hai lần nhập mật khẩu mới không giống nhau.')).toBeInTheDocument();
    // VC-4b: thẻ Xác thực hai lớp tự đọc trạng thái (GET /toi/hai-lop); ngoài lệnh đó, sai tại chỗ thì chưa gọi máy chủ.
    expect(calls.filter((c) => c.url !== '/api/toi/hai-lop')).toHaveLength(0);
    fireEvent.change(field('Nhập lại mật khẩu mới'), { target: { value: 'mat-khau-moi-gl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect(await screen.findByText('Mật khẩu cũ không đúng.')).toBeInTheDocument();
    expect(screen.queryByText(/Đã đổi mật khẩu/)).toBeNull();
    fireEvent.change(field('Mật khẩu đang dùng'), { target: { value: 'mat-khau-cu-gl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect(await screen.findByText(/Đã đổi mật khẩu/)).toBeInTheDocument();
    expect(JSON.parse(String(calls.filter((c) => c.url === '/api/toi/doi-mat-khau').at(-1)!.body))).toEqual({ matKhauCu: 'mat-khau-cu-gl', matKhauMoi: 'mat-khau-moi-gl' });
    expect(field('Mật khẩu mới').value).toBe('');
  });
});

// ------------------------------------------------------------ M12-12 (docs/58 mục A.4.4, A.6 số 4): tiến độ chỉ đọc
const SHARED_TASK = (over: object) => ({
  id: 'cv1', ma: '1', ten: 'Kết cấu phần dưới', chaId: null, cap: 1, loai: 'TOM_TAT', batDau: '2026-11-02T00:00:00.000Z', ketThuc: '2026-11-28T00:00:00.000Z', thoiLuongNgay: 23,
  baselineBatDau: '2026-11-02T00:00:00.000Z', baselineKetThuc: '2026-11-28T00:00:00.000Z', lechBatDauNgay: 0, lechKetThucNgay: 0, tyLeThucTePhanVan: 3000, tyLeKeHoachPhanVan: 2000, chenhLechPhanVan: 1000,
  mucCham: null, quaHan: false, batDauThucTe: null, ketThucThucTe: null, ...over,
});
const SHARED = {
  duAnId: 'p1', ngay: '2026-11-07T00:00:00.000Z', chiDoc: true,
  banTienDo: [{
    id: 's1', ten: 'Tiến độ thi công giả lập', soHopDong: 'HĐ-GL-01', ngay: '2026-11-07T00:00:00.000Z', moTaKieuSo: 'Baseline so với thực tế (Baseline 0)', baseline: { so: 0, ten: 'Baseline 0', ngayChup: '2026-10-30T00:00:00.000Z' },
    tongHop: { tyLeThucTePhanVan: 3000, tyLeKeHoachPhanVan: 2000, chenhLechPhanVan: 1000, soViecCham: 1 },
    congViec: [SHARED_TASK({}), SHARED_TASK({ id: 'cv2', ma: '1.1', ten: 'Bê tông mố M1', chaId: 'cv1', cap: 2, loai: 'CONG_VIEC', lechKetThucNgay: 2, tyLeThucTePhanVan: 2000, tyLeKeHoachPhanVan: 4545, chenhLechPhanVan: -2545, mucCham: 'DO' }), SHARED_TASK({ id: 'cv3', ma: '2', ten: 'Xong mố M1', loai: 'MOC', ketThuc: '2026-11-14T00:00:00.000Z' })],
    moc: [{ id: 'cv3', ten: 'Xong mố M1', ngay: '2026-11-14T00:00:00.000Z', daDat: false }],
    ghiChu: '% kế hoạch tính tuyến tính theo ngày làm việc.',
  }],
};

describe('M12-12: tiến độ chỉ đọc trên trang dự án rút gọn', () => {
  it('hàm thuần: tên thụt theo cấp; lời chậm theo mức máy chủ đã tính', () => {
    expect(indentedName({ cap: 1, ten: 'A' })).toBe('A');
    expect(indentedName({ cap: 3, ten: 'B' })).toBe(`${'\u00a0'.repeat(6)}B`);
    expect(delayLabel({ mucCham: null, quaHan: false })).toBeNull();
    expect(delayLabel({ mucCham: 'VANG', quaHan: false })).toBe('Chậm');
    expect(delayLabel({ mucCham: 'DO', quaHan: true })).toBe('Quá hạn');
  });

  it('dự án bật cờ: tư vấn giám sát có nút "Tiến độ", bấm ra bảng cây chỉ xem, không có cột tiền, khối lượng', async () => {
    const { calls } = mockServer({ '/api/du-an': PROJECTS, '/api/du-an/p1/hop-dong': [MAIN], '/api/du-an/p1/tien-do/chia-se': SHARED });
    render(<ExternalProjectPage projectId="p1" me={TVGS} />);
    const button = await screen.findByRole('button', { name: 'Tiến độ' });
    expect(screen.queryByRole('table', { name: 'Tiến độ chỉ xem' })).toBeNull();
    fireEvent.click(button);
    const table = await screen.findByRole('table', { name: 'Tiến độ chỉ xem' });
    const row = within(table).getByText(/Bê tông mố M1/).closest('tr')!;
    expect(row).toHaveTextContent('45,45%');
    expect(row).toHaveTextContent('20%');
    expect(row).toHaveTextContent('Chậm nhiều');
    expect(table).not.toHaveTextContent(/Thành tiền|Khối lượng|Đơn giá/);
    expect(within(table).queryByRole('button')).toBeNull();
    expect(screen.getByText(/Mốc: Xong mố M1 \(14\/11\/2026\)/)).toBeInTheDocument();
    expect(screen.getByText(/Baseline so với thực tế/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn tiến độ' }));
    expect(screen.queryByRole('table', { name: 'Tiến độ chỉ xem' })).toBeNull();
    expect(calls.map((c) => c.url).sort()).toEqual(['/api/du-an', '/api/du-an/p1/ho-so/thu-muc', '/api/du-an/p1/hop-dong', '/api/du-an/p1/tien-do/chia-se']);
  });

  it('dự án chưa bật cờ (máy chủ 403): không có nút "Tiến độ"; thầu phụ không gọi đường dẫn tiến độ', async () => {
    mockServer({ '/api/du-an': PROJECTS, '/api/du-an/p1/hop-dong': [MAIN], '/api/du-an/p1/tien-do/chia-se': closed('Dự án chưa mở tiến độ cho tài khoản của bạn.') });
    render(<ExternalProjectPage projectId="p1" me={TVGS} />);
    expect(await screen.findByRole('table', { name: 'Hợp đồng được xem' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('link', { name: 'Nhật ký thi công' })).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Tiến độ' })).toBeNull();
    expect(screen.queryByText('Dự án chưa mở tiến độ cho tài khoản của bạn.')).toBeNull();
    const sub = mockServer({ '/api/du-an': PROJECTS, '/api/du-an/p1/hop-dong': [CONTRACT], '/api/du-an/p1/ton-tai': ISSUES });
    render(<ExternalProjectPage projectId="p1" me={SUB} />);
    await screen.findByRole('table', { name: 'Tồn tại giao cho đơn vị tôi' });
    expect(sub.calls.some((c) => c.url.includes('tien-do'))).toBe(false);
  });
});
