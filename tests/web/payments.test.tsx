// M4-4 (docs/43 mục 5): màn hình thanh toán — danh sách kỳ theo hợp đồng và bảng theo dõi, lập kỳ, bảng khối lượng, tổng hợp,
// bộ hồ sơ, bản in và xuất Excel, các bước của luồng duyệt. Giao diện không tự tính tiền; quyền và ràng buộc do máy chủ quyết định.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { MENU } from '../../app/web/src/layout/menu';
import { PaymentPeriods, PaymentProjectPage } from '../../app/web/src/pages/PaymentListPage';
import { PaymentPeriodPage } from '../../app/web/src/pages/PaymentPeriodPage';
import { availableSteps, initialInputs, parseMoneyInput, toLinesPayload, type PeriodDetail, type PeriodLine, type PeriodSummary } from '../../app/web/src/payments/model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const EDITOR = role('PHONG_HOP_DONG', ['THANH_TOAN_LAP']);
const DIRECTOR = role('GIAM_DOC_DU_AN', ['THANH_TOAN_DUYET']);
const ACCOUNTANT = role('KE_TOAN', ['THANH_TOAN_CHOT']);
const CHIEF = role('CHI_HUY_TRUONG', []);

const line = (change: Partial<PeriodLine>): PeriodLine => ({
  lineKey: 'k1', phanId: 'part1', loaiGia: 'DON_GIA_CO_DINH', cachTinh: 'KHOI_LUONG', maHieu: 'AF.GL-01', noiDung: 'Bê tông thân trụ', donVi: 'm3', khoiLuongHopDong: '800.0000', luyKeNghiemThu: '150.0000',
  khoiLuongKyTruoc: '80.0000', khoiLuongKyNay: '70.0000', khoiLuongLuyKe: '150.0000', toiDaKyNay: '70.0000', phatSinhChoDuyet: '0.0000', tyLeKyTruoc: null, tyLeLuyKe: null,
  unitPrice: '2500000', lineValue: '2000000000', previousAmount: '200000000', amount: '175000000', cumulativeAmount: '375000000', coTrongKy: true, ...change,
});
const LUMP = line({ lineKey: 'k2', phanId: 'part2', loaiGia: 'TRON_GOI', cachTinh: 'TY_LE', maHieu: null, noiDung: 'Lán trại, đường công vụ', donVi: 'trọn gói', khoiLuongHopDong: '1.0000', luyKeNghiemThu: null, khoiLuongKyTruoc: null, khoiLuongKyNay: null, khoiLuongLuyKe: null, toiDaKyNay: null, phatSinhChoDuyet: null, tyLeKyTruoc: 3_333, tyLeLuyKe: 6_667, unitPrice: '1000000001', lineValue: '1000000001', previousAmount: '333300000', amount: '333400001', cumulativeAmount: '666700001' });
const EMPTY = line({ lineKey: 'k3', noiDung: 'Cốt thép thân trụ', donVi: 'tấn', khoiLuongKyTruoc: '0.0000', khoiLuongKyNay: '0.0000', khoiLuongLuyKe: '0.0000', toiDaKyNay: '20.5005', amount: '0', previousAmount: '0', cumulativeAmount: '0', coTrongKy: false });

const SUMMARY: PeriodSummary = {
  giaTriThucHien: '508400001', phatSinhDaDuyet: '0', canCuPhatSinh: null, dieuChinhGia: '0', canCuDieuChinhGia: null, giaTriKy: '508400001', congThueGtgt: false, thueSuatHopDongPhanVan: 800, thueGtgt: '0', giaTriSauThue: '508400001',
  tamUng: { soDuTruocKy: '900000000', thuHoiDuKien: '50840000', lyDoDuKien: [], thuHoi: '50840000', suaTay: false, lyDoSuaTay: null, soDuSauKy: '849160000' },
  giuLai: { daGiuLaiTruocKy: '26665000', duKien: '25420000', giuLai: '25420000', suaTay: false, lyDoSuaTay: null, tran: '250000000' },
  khauTruKhac: [], tongKhauTruKhac: '0', giaTriDeNghi: '432140001', giaTriDuocChapNhan: null,
  luyKe: { giaTriSauThueKyTruoc: '533300000', giaTriSauThueDenKyNay: '1041700001', deNghiDenKyNay: '885440001' }, tranThanhToan: '5000000000', vuotTran: false, loi: [], canhBao: [], canDieuChinh: [],
};
const period = (change: Partial<PeriodDetail> = {}): PeriodDetail => ({
  id: 'ky2', projectId: 'p1', contractId: 'c1', periodNo: 2, fromDate: '2026-10-01T00:00:00.000Z', toDate: '2026-10-31T00:00:00.000Z', status: 'NHAP', note: null, phienBan: { seq: 0, number: 'HĐ-GL-01' },
  dong: [line({}), LUMP, EMPTY], tong: { giaTriKyNay: '508400001', luyKeKyTruoc: '533300000', luyKeDenKyNay: '1041700001' }, tongHop: SUMMARY, ...change,
});
const CONTRACT = { id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' };
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M4-4: hàm thuần và đường dẫn', () => {
  it('PL-03 (TC-PL-009): ô nhập → dữ liệu gửi máy chủ — dòng trọn gói gửi tỷ lệ lũy kế, không gửi khối lượng; dòng trống hoặc 0 không vào kỳ', () => {
    const lines = [line({}), LUMP, EMPTY];
    expect(initialInputs(lines)).toEqual({ k1: '70', k2: '66,67', k3: '' });
    expect(toLinesPayload(lines, { k1: '65,5', k2: '80', k3: ' ' })).toEqual([{ dongBoqKey: 'k1', khoiLuong: '65.5' }, { dongBoqKey: 'k2', tyLeLuyKe: 8_000 }]);
    expect(toLinesPayload(lines, { k1: '0', k2: '33,33', k3: '20,5005' })).toEqual([{ dongBoqKey: 'k3', khoiLuong: '20.5005' }]); // tỷ lệ bằng kỳ trước: kỳ này không tính thêm
    expect(() => toLinesPayload(lines, { k2: '20' })).toThrow('Tỷ lệ hoàn thành lũy kế của dòng "Lán trại, đường công vụ" không được thấp hơn kỳ trước (33,33%).');
    expect(() => toLinesPayload(lines, { k1: '1.250' })).toThrow(/Khối lượng của dòng "Bê tông thân trụ".*dễ nhầm/);
    expect(() => toLinesPayload(lines, { k2: '101' })).toThrow(/Tỷ lệ hoàn thành của dòng "Lán trại, đường công vụ" phải là số phần trăm/);
  });

  it('tiền chỉ thao tác chuỗi số nguyên đồng; các bước của luồng theo trạng thái và quyền', () => {
    expect(parseMoneyInput('1.250.000', 'Số tiền')).toBe('1250000');
    expect(parseMoneyInput('', 'Số tiền')).toBe('0');
    expect(parseMoneyInput('-0012', 'Điều chỉnh giá', true)).toBe('-12');
    expect(parseMoneyInput('123456789012345678901', 'Số tiền')).toBe('123456789012345678901'); // không qua số thực
    expect(() => parseMoneyInput('-5', 'Phát sinh đã duyệt')).toThrow('Phát sinh đã duyệt phải là số nguyên đồng không âm');
    expect(() => parseMoneyInput('12,5', 'Số tiền')).toThrow(/số nguyên đồng/);
    const none = { lap: false, duyet: false, chot: false, huyChot: false };
    expect(availableSteps('NHAP', { ...none, lap: true })).toEqual(['TRINH_DUYET', 'XOA_NHAP', 'HUY']);
    expect(availableSteps('NHAP', { ...none, duyet: true })).toEqual([]);
    expect(availableSteps('CHO_DUYET', { ...none, lap: true })).toEqual([]); // người lập không tự duyệt
    expect(availableSteps('CHO_DUYET', { ...none, duyet: true })).toEqual(['DUYET', 'TRA_LAI', 'HUY']);
    // GY-0042b: kỳ đã vào luồng duyệt thì nút duyệt theo lượt, không theo quyền; hủy kỳ vẫn cần quyền duyệt kỳ.
    expect(availableSteps('CHO_DUYET', none, true)).toEqual(['DUYET', 'TRA_LAI']);
    expect(availableSteps('CHO_DUYET', { ...none, duyet: true }, false)).toEqual(['HUY']);
    expect(availableSteps('DA_DUYET', none, true)).toEqual([]);
    expect(availableSteps('DA_DUYET', { ...none, lap: true, duyet: true })).toEqual(['GUI', 'TRA_LAI']);
    expect(availableSteps('DA_GUI', { ...none, chot: true })).toEqual(['CHAP_NHAN']);
    expect(availableSteps('DUOC_CHAP_NHAN', { ...none, chot: true })).toEqual(['CHOT']);
    expect(availableSteps('DA_CHOT', { ...none, chot: true })).toEqual([]);
    expect(availableSteps('DA_CHOT', { ...none, huyChot: true })).toEqual(['HUY_CHOT']);
    expect(availableSteps('HUY', { lap: true, duyet: true, chot: true, huyChot: true })).toEqual([]);
  });

  it('đường dẫn màn hình thanh toán; mục Thanh toán của menu đã có màn hình', () => {
    expect(parseRoute('#/du-an/p1/thanh-toan')).toEqual({ page: 'thanh-toan-du-an', id: 'p1', contractId: null });
    expect(parseRoute('#/du-an/p1/thanh-toan/c1')).toEqual({ page: 'thanh-toan-du-an', id: 'p1', contractId: 'c1' });
    expect(parseRoute('#/thanh-toan/ky1')).toEqual({ page: 'ky-thanh-toan', id: 'ky1', tab: 'khoi-luong' });
    expect(parseRoute('#/thanh-toan/ky1/ho-so')).toEqual({ page: 'ky-thanh-toan', id: 'ky1', tab: 'ho-so' });
    expect(parseRoute('#/hop-dong/c1/thanh-toan')).toEqual({ page: 'hop-dong', id: 'c1', tab: 'thanh-toan' });
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'thanh-toan')!;
    expect(item.soon).toBeUndefined();
    expect(item.path('p1')).toBe('du-an/p1/thanh-toan');
    expect(item.pages).toEqual(['thanh-toan-du-an', 'ky-thanh-toan']);
  });
});

describe('M4-4: danh sách kỳ theo hợp đồng', () => {
  const rows = [
    { id: 'ky1', periodNo: 1, fromDate: '2026-09-01T00:00:00.000Z', toDate: '2026-09-30T00:00:00.000Z', status: 'DA_CHOT', soDong: 3, giaTriKyNay: '533300000', luyKeDenKyNay: '533300000', giaTriDeNghi: '453300000', giaTriDuocChapNhan: '453300000' },
    { id: 'ky2', periodNo: 2, fromDate: '2026-10-01T00:00:00.000Z', toDate: '2026-10-31T00:00:00.000Z', status: 'CHO_DUYET', soDong: 2, giaTriKyNay: '508400001', luyKeDenKyNay: '1041700001', giaTriDeNghi: '432140001', giaTriDuocChapNhan: null },
    { id: 'ky3', periodNo: 3, fromDate: '2026-11-01T00:00:00.000Z', toDate: '2026-11-30T00:00:00.000Z', status: 'HUY', soDong: 1, giaTriKyNay: '1000000', luyKeDenKyNay: null, giaTriDeNghi: null, giaTriDuocChapNhan: null },
  ];
  const routes = { '/api/toi': EDITOR, '/api/hop-dong/c1/thanh-toan/ky': rows, '/api/hop-dong/c1/tran': { tran: '5000000000' }, '/api/hop-dong/c1/tam-ung': [{ soDu: '849160000' }, { soDu: '1000000' }] };

  it('bảng kỳ: trạng thái theo màu, tiền căn phải dạng 1.234.567.890; bảng theo dõi lũy kế thanh toán và tạm ứng còn lại (không tính kỳ đã hủy)', async () => {
    mockServer(routes);
    render(<PaymentPeriods contractId="c1" projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Các kỳ thanh toán của hợp đồng' });
    expect(table).toHaveClass('ui-bang');
    const first = within(table).getByRole('link', { name: 'Kỳ 1' });
    expect(first).toHaveAttribute('href', '#/thanh-toan/ky1');
    expect(within(first.closest('tr')!).getByText('Đã chốt')).toHaveClass('ui-nhan-dat');
    expect(within(table).getByText('Chờ duyệt')).toHaveClass('ui-nhan-cho');
    expect(within(table).getByText('508.400.001')).toHaveClass('num');
    expect(within(table).getByText('01/10/2026 – 31/10/2026')).toBeInTheDocument();
    const kpi = (name: string) => screen.getByText(name, { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;
    expect(kpi('Lũy kế giá trị thực hiện')).toHaveTextContent('1.041.700.001 đ');
    expect(kpi('Lũy kế giá trị thực hiện')).toHaveTextContent('2 kỳ chưa hủy');
    expect(kpi('Lũy kế giá trị đề nghị')).toHaveTextContent('885.440.001 đ'); // 453.300.000 + 432.140.001, cộng bằng số nguyên
    await waitFor(() => expect(kpi('Tạm ứng còn lại')).toHaveTextContent('850.160.000 đ'));
    expect(kpi('Tạm ứng còn lại')).toHaveClass('ui-so-lieu-cho');
    await waitFor(() => expect(kpi('Trần thanh toán hôm nay')).toHaveTextContent('5.000.000.000 đ'));
    expect(screen.getByText(/được giữ lại để tra cứu, không tính vào lũy kế/)).toBeInTheDocument();
  });

  it('GY-0045: cột Chưa được chấp nhận kèm lý do, dòng lũy kế ghi rõ chỉ để theo dõi; không có phần chênh thì không hiện dòng lũy kế', async () => {
    const cut = [
      { ...rows[0], giaTriDuocChapNhan: '450000000', chuaDuocChapNhan: '3300000', lyDoKhongChapNhan: 'Thiếu biên bản giả lập' },
      { ...rows[1], status: 'DUOC_CHAP_NHAN', giaTriDuocChapNhan: '432000000', chuaDuocChapNhan: '140001', lyDoKhongChapNhan: null },
      { ...rows[2], chuaDuocChapNhan: null, lyDoKhongChapNhan: null },
    ];
    mockServer({ ...routes, '/api/hop-dong/c1/thanh-toan/ky': cut });
    const view = render(<PaymentPeriods contractId="c1" projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Các kỳ thanh toán của hợp đồng' });
    expect(within(table).getByRole('columnheader', { name: 'Chưa được chấp nhận (đồng)' })).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Kỳ 1' }).closest('tr')!).toHaveTextContent('3.300.000Thiếu biên bản giả lập');
    expect(within(table).getByRole('link', { name: 'Kỳ 2' }).closest('tr')!).toHaveTextContent('140.001Chưa ghi lý do');
    expect(screen.getByText('3.440.001 đồng')).toBeInTheDocument();
    expect(screen.getByText(/chưa trừ phần đã đưa vào đề nghị của kỳ sau.*không tính vào công nợ/)).toBeInTheDocument();
    view.unmount();
    mockServer(routes);
    render(<PaymentPeriods contractId="c1" projectId="p1" />);
    await screen.findByRole('table', { name: 'Các kỳ thanh toán của hợp đồng' });
    expect(screen.queryByText(/Lũy kế chưa được chấp nhận/)).toBeNull();
  });

  it('lập kỳ mới: kiểm ngày ngay tại ô, gửi khoảng ngày rồi mở kỳ vừa lập; người không có quyền lập không thấy form', async () => {
    const { calls } = mockServer({ ...routes, 'POST /api/hop-dong/c1/thanh-toan/ky': { id: 'ky4' } });
    const view = render(<PaymentPeriods contractId="c1" projectId="p1" />);
    fireEvent.click(await screen.findByText('Lập kỳ thanh toán mới'));
    expect(screen.getByText('Sau ngày cuối kỳ 2 (31/10/2026)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lập kỳ' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần nhập ngày đầu kỳ và ngày cuối kỳ.');
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-11-30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập kỳ' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Ngày cuối kỳ không được trước ngày đầu kỳ.'));
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-12-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập kỳ' }));
    await waitFor(() => expect(window.location.hash).toBe('#/thanh-toan/ky4'));
    expect(jsonOf(calls.find((c) => c.method === 'POST')!.body)).toEqual({ tuNgay: '2026-12-01', denNgay: '2026-12-31', ghiChu: null });
    view.unmount();
    mockServer({ ...routes, '/api/toi': CHIEF });
    render(<PaymentPeriods contractId="c1" projectId="p1" />);
    await screen.findByRole('table');
    await waitFor(() => expect(screen.queryByText('Lập kỳ thanh toán mới')).toBeNull());
  });

  it('M4 bài 9 (màn hình): hợp đồng giao thầu bị máy chủ che số tiền thì bảng và ô số liệu ghi "không có quyền xem"', async () => {
    mockServer({ ...routes, '/api/toi': CHIEF, '/api/hop-dong/c1/thanh-toan/ky': [{ id: 'kp1', periodNo: 1, fromDate: '2026-09-01T00:00:00.000Z', toDate: '2026-09-30T00:00:00.000Z', status: 'NHAP', soDong: 1, giaTriKyNay: null, luyKeDenKyNay: null, giaTriDeNghi: null, giaTriDuocChapNhan: null, daCheDonGia: true }] });
    render(<PaymentPeriods contractId="c1" projectId="p1" />);
    const table = await screen.findByRole('table');
    expect(within(table).getAllByText('(không có quyền xem)')).toHaveLength(3);
    expect(screen.getByText('Lũy kế giá trị thực hiện', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu')).toHaveTextContent('(không có quyền xem)');
  });

  it('trang thanh toán của dự án: chọn hợp đồng; dự án chưa có hợp đồng thì hiện ô trống có hướng dẫn', async () => {
    mockServer({ ...routes, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Dự án cầu giả lập' }, '/api/du-an/p1/hop-dong': [CONTRACT, { id: 'c2', number: 'HĐTP-GL-01', direction: 'GIAO_THAU' }] });
    const view = render(<PaymentProjectPage projectId="p1" contractId={null} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Thanh toán — Dự án cầu giả lập' })).toBeInTheDocument();
    const select = await screen.findByLabelText('Hợp đồng');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['HĐ-GL-01 (nhận thầu)', 'HĐTP-GL-01 (giao thầu)']);
    expect(await screen.findByRole('link', { name: 'Kỳ 1' })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'c2' } });
    expect(window.location.hash).toBe('#/du-an/p1/thanh-toan/c2');
    view.unmount();
    mockServer({ '/api/toi': EDITOR, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Dự án cầu giả lập' }, '/api/du-an/p1/hop-dong': [] });
    render(<PaymentProjectPage projectId="p1" contractId={null} />);
    expect((await screen.findByText('Dự án chưa có hợp đồng.')).closest('.ui-o-trong')).not.toBeNull();
  });
});

describe('M4-4: một kỳ thanh toán', () => {
  const base = (me: object, p: PeriodDetail, extra: Record<string, unknown> = {}) => mockServer({ '/api/toi': me, '/api/thanh-toan/ky/ky2': p, '/api/hop-dong/c1': CONTRACT, ...extra });

  it('bảng khối lượng: dòng theo khối lượng nhập khối lượng kỳ này, dòng trọn gói nhập tỷ lệ lũy kế; lưu gửi đúng dữ liệu, tiền do máy chủ tính', async () => {
    const saved = period({ tong: { giaTriKyNay: '497150001', luyKeKyTruoc: '533300000', luyKeDenKyNay: '1030450001' } });
    const { calls } = base(EDITOR, period(), { 'PUT /api/thanh-toan/ky/ky2': saved });
    render(<PaymentPeriodPage id="ky2" tab="khoi-luong" />);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Kỳ thanh toán 2 — hợp đồng');
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Kỳ thanh toán 2 — hợp đồng HĐ-GL-01 Nháp'));
    expect(screen.getByText('Giá trị đề nghị', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu')).toHaveTextContent('432.140.001 đ');
    const table = screen.getByRole('table', { name: 'Khối lượng kỳ thanh toán' });
    const quantity = within(table).getByLabelText('Khối lượng kỳ này của Bê tông thân trụ');
    expect(quantity).toHaveValue('70');
    expect(quantity).toHaveAttribute('placeholder', 'tối đa 70');
    const rate = within(table).getByLabelText('Tỷ lệ hoàn thành lũy kế (%) của Lán trại, đường công vụ');
    expect(rate).toHaveValue('66,67');
    expect(within(table).getByLabelText('Khối lượng kỳ này của Cốt thép thân trụ')).toHaveValue('');
    expect(within(table).getByText('175.000.000')).toHaveClass('num');
    expect(within(table).getByText('Tổng giá trị thực hiện kỳ này').closest('tr')).toHaveTextContent('508.400.001');
    // Sai dạng thì báo ngay, không gọi máy chủ.
    fireEvent.change(quantity, { target: { value: '1.250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu khối lượng' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('dễ nhầm');
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
    fireEvent.change(quantity, { target: { value: '65,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu khối lượng' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1));
    expect(jsonOf(calls.find((c) => c.method === 'PUT')!.body)).toEqual({ dong: [{ dongBoqKey: 'k1', khoiLuong: '65.5' }, { dongBoqKey: 'k2', tyLeLuyKe: 6_667 }] });
  });

  it('kỳ đã trình duyệt: không còn ô nhập; giám đốc dự án duyệt hoặc trả lại (phải ghi lý do); lỗi của máy chủ hiện ngay cạnh nút', async () => {
    const waiting = period({ status: 'CHO_DUYET' });
    const { calls } = base(DIRECTOR, waiting, {
      'POST /api/thanh-toan/ky/ky2/duyet': () => ({ status: 400, body: { message: 'Kỳ thanh toán vượt trần thanh toán của hợp đồng.' } }),
      'POST /api/thanh-toan/ky/ky2/tra-lai': { id: 'ky2' },
    });
    render(<PaymentPeriodPage id="ky2" tab="khoi-luong" />);
    const steps = await screen.findByRole('group', { name: 'Các bước của kỳ thanh toán' });
    expect(within(steps).getAllByRole('button').map((b) => b.textContent)).toEqual(['Duyệt', 'Trả lại', 'Hủy kỳ']);
    expect(screen.queryByLabelText('Khối lượng kỳ này của Bê tông thân trụ')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lưu khối lượng' })).toBeNull();
    fireEvent.click(within(steps).getByRole('button', { name: 'Duyệt' }));
    expect(await within(steps).findByRole('alert')).toHaveTextContent('Kỳ thanh toán vượt trần thanh toán của hợp đồng.');
    expect(jsonOf(calls.find((c) => c.url.endsWith('/duyet'))!.body)).toEqual({ dongY: true });
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('  ');
    fireEvent.click(within(steps).getByRole('button', { name: 'Trả lại' }));
    await waitFor(() => expect(within(steps).getAllByRole('alert').some((a) => a.textContent?.includes('Cần ghi lý do.'))).toBe(true));
    expect(calls.some((c) => c.url.endsWith('/tra-lai'))).toBe(false);
    prompt.mockReturnValue('Thiếu biên bản nghiệm thu');
    fireEvent.click(within(steps).getByRole('button', { name: 'Trả lại' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/tra-lai'))).toBe(true));
    expect(jsonOf(calls.find((c) => c.url.endsWith('/tra-lai'))!.body)).toEqual({ lyDo: 'Thiếu biên bản nghiệm thu' });
  });

  it('các bước theo vai trò: phòng hợp đồng trình duyệt kỳ nháp; kế toán ghi giá trị được chấp nhận rồi chốt; kỳ bị trả lại hiện lý do', async () => {
    const first = base(EDITOR, period({ returnReason: 'Thiếu biên bản nghiệm thu' }), { 'POST /api/thanh-toan/ky/ky2/trinh-duyet': { id: 'ky2' } });
    const view = render(<PaymentPeriodPage id="ky2" tab="khoi-luong" />);
    expect(await screen.findByText('Kỳ đã bị trả lại. Lý do: Thiếu biên bản nghiệm thu')).toBeInTheDocument();
    const steps = await screen.findByRole('group', { name: 'Các bước của kỳ thanh toán' });
    expect(within(steps).getAllByRole('button').map((b) => b.textContent)).toEqual(['Trình duyệt', 'Xóa nháp', 'Hủy kỳ']);
    fireEvent.click(within(steps).getByRole('button', { name: 'Trình duyệt' }));
    await waitFor(() => expect(first.calls.some((c) => c.method === 'POST' && c.url.endsWith('/trinh-duyet'))).toBe(true));
    view.unmount();

    const second = base(ACCOUNTANT, period({ status: 'DA_GUI' }), { 'POST /api/thanh-toan/ky/ky2/chap-nhan': { id: 'ky2' } });
    render(<PaymentPeriodPage id="ky2" tab="khoi-luong" />);
    const accepted = await screen.findByLabelText('Giá trị được chấp nhận (đồng)');
    expect(accepted).toHaveValue('432140001'); // điền sẵn giá trị đề nghị
    fireEvent.change(accepted, { target: { value: '430.000.000' } });
    expect(screen.getByText('430.000.000 đồng')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ghi giá trị được chấp nhận' }));
    await waitFor(() => expect(second.calls.some((c) => c.url.endsWith('/chap-nhan'))).toBe(true));
    expect(jsonOf(second.calls.find((c) => c.url.endsWith('/chap-nhan'))!.body)).toEqual({ giaTriDuocChapNhan: '430000000' });
    expect(screen.queryByRole('button', { name: 'Trình duyệt' })).toBeNull();
  });

  it('GY-0045: ghi số chấp nhận ít hơn đề nghị thì hiện phần chênh và ô lý do; kỳ đã chốt vẫn ghi được lý do, người khác chỉ xem', async () => {
    const first = base(ACCOUNTANT, period({ status: 'DA_GUI' }), { 'POST /api/thanh-toan/ky/ky2/chap-nhan': { id: 'ky2' } });
    const view = render(<PaymentPeriodPage id="ky2" tab="khoi-luong" />);
    const accepted = await screen.findByLabelText('Giá trị được chấp nhận (đồng)');
    expect(screen.queryByLabelText('Lý do phần không được chấp nhận')).toBeNull();
    fireEvent.change(accepted, { target: { value: '430000000' } });
    expect(screen.getByText('Chưa được chấp nhận 2.140.001 đồng')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lý do phần không được chấp nhận'), { target: { value: ' Thiếu hồ sơ giả lập ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi giá trị được chấp nhận' }));
    await waitFor(() => expect(first.calls.some((c) => c.url.endsWith('/chap-nhan'))).toBe(true));
    expect(jsonOf(first.calls.find((c) => c.url.endsWith('/chap-nhan'))!.body)).toEqual({ giaTriDuocChapNhan: '430000000', lyDoKhongChapNhan: 'Thiếu hồ sơ giả lập' });
    view.unmount();

    const p = period({ status: 'DA_CHOT' });
    const closed = { ...p, tongHop: { ...p.tongHop!, giaTriDuocChapNhan: '430000000', chuaDuocChapNhan: '2140001', lyDoKhongChapNhan: null } };
    const second = base(ACCOUNTANT, closed, { 'POST /api/thanh-toan/ky/ky2/ly-do-khong-chap-nhan': { id: 'ky2' } });
    const view2 = render(<PaymentPeriodPage id="ky2" tab="tong-hop" />);
    const table = await screen.findByRole('table', { name: 'Tổng hợp kỳ thanh toán' });
    expect(within(table).getByText('Chưa được chấp nhận').closest('tr')!).toHaveTextContent('Chưa ghi lý do2.140.001');
    fireEvent.change(await screen.findByLabelText('Lý do phần chưa được chấp nhận'), { target: { value: 'Cắt khối lượng giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu lý do' }));
    await waitFor(() => expect(second.calls.some((c) => c.url.endsWith('/ly-do-khong-chap-nhan'))).toBe(true));
    expect(jsonOf(second.calls.find((c) => c.url.endsWith('/ly-do-khong-chap-nhan'))!.body)).toEqual({ lyDoKhongChapNhan: 'Cắt khối lượng giả lập' });
    view2.unmount();

    base(EDITOR, closed);
    render(<PaymentPeriodPage id="ky2" tab="tong-hop" />);
    await screen.findByRole('table', { name: 'Tổng hợp kỳ thanh toán' });
    await waitFor(() => expect(screen.queryByLabelText('Lý do phần chưa được chấp nhận')).toBeNull());
  });

  it('tổng hợp kỳ: hiện các khoản do máy chủ tính; sửa số nhập tay khi còn nháp (thuế, khấu trừ khác theo danh mục cấu hình); không còn ô nhập tự do cho phát sinh, điều chỉnh giá', async () => {
    const { calls } = base(EDITOR, period(), { '/api/cau-hinh/thanh-toan/khau-tru': { danhMuc: [{ ma: 'PHAT', ten: 'Phạt theo hợp đồng' }, { ma: 'KHAC', ten: 'Khấu trừ khác' }] }, 'PUT /api/thanh-toan/ky/ky2/tong-hop': { id: 'ky2' } });
    render(<PaymentPeriodPage id="ky2" tab="tong-hop" />);
    const table = await screen.findByRole('table', { name: 'Tổng hợp kỳ thanh toán' });
    const rowOf = (name: string) => within(table).getByText(name).closest('tr')!;
    expect(rowOf('Giá trị đề nghị thanh toán kỳ này')).toHaveTextContent('432.140.001');
    expect(rowOf('Thu hồi tạm ứng')).toHaveTextContent('50.840.000');
    expect(rowOf('Thu hồi tạm ứng')).toHaveTextContent('Số dư tạm ứng trước kỳ 900.000.000, sau kỳ 849.160.000');
    expect(rowOf('Thuế GTGT')).toHaveTextContent('Không cộng: đơn giá coi như đã gồm thuế');
    expect(rowOf('Lũy kế giá trị sau thuế đến kỳ này')).toHaveTextContent('Trần thanh toán 5.000.000.000');
    const form = screen.getByRole('form', { name: 'Số nhập tay của kỳ' });
    // M11-6 (TC-PL-018): phát sinh, điều chỉnh giá không còn ô nhập tự do — chỉ vào kỳ từ thay đổi hợp đồng đã chấp thuận.
    expect(within(form).queryByLabelText(/Phát sinh đã duyệt/)).toBeNull();
    expect(within(form).queryByLabelText(/Điều chỉnh giá/)).toBeNull();
    fireEvent.click(within(form).getByLabelText(/Cộng thuế GTGT theo thuế suất của hợp đồng \(8%\)/));
    fireEvent.click(within(form).getByRole('button', { name: 'Thêm khoản khấu trừ' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Lưu tổng hợp' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Cần chọn loại cho khoản khấu trừ 1.');
    await waitFor(() => expect(within(form).getByLabelText('Loại khấu trừ 1').querySelectorAll('option')).toHaveLength(3));
    fireEvent.change(within(form).getByLabelText('Loại khấu trừ 1'), { target: { value: 'PHAT' } });
    fireEvent.change(within(form).getByLabelText('Diễn giải 1'), { target: { value: 'Chậm tiến độ giả lập' } });
    fireEvent.change(within(form).getByLabelText('Số tiền khấu trừ 1 (đồng)'), { target: { value: '2000000' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Lưu tổng hợp' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(jsonOf(calls.find((c) => c.method === 'PUT')!.body)).toEqual({
      congThueGtgt: true, thuHoiTamUng: null, giuLai: null,
      khauTruKhac: [{ loai: 'PHAT', dienGiai: 'Chậm tiến độ giả lập', soTien: '2000000' }],
    });
  });

  it('M4 bài 9 (màn hình): người không được xem đơn giá giao thầu — bảng khối lượng vẫn có khối lượng, tiền ghi "không có quyền xem"; không có tổng hợp', async () => {
    const hidden = period({ dong: [line({ unitPrice: null, lineValue: null, previousAmount: null, amount: null, cumulativeAmount: null, daCheDonGia: true })], tong: null, tongHop: null, daCheDonGia: true });
    base(CHIEF, hidden, { '/api/hop-dong/c1': { ...CONTRACT, direction: 'GIAO_THAU' } });
    const view = render(<PaymentPeriodPage id="ky2" tab="khoi-luong" />);
    const table = await screen.findByRole('table', { name: 'Khối lượng kỳ thanh toán' });
    const row = () => within(table).getByText('Bê tông thân trụ').closest('tr')!;
    expect(within(row()).getAllByText('(không có quyền xem)')).toHaveLength(2);
    // Khối lượng kỳ này vẫn thấy; khi đã biết người dùng không có quyền lập thì không còn ô nhập.
    await waitFor(() => expect(within(row()).getAllByText('70')).toHaveLength(1));
    expect(within(row()).queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Giá trị thực hiện kỳ này', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu')).toHaveTextContent('(không có quyền xem)');
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Các bước của kỳ thanh toán' })).toBeNull());
    view.unmount();
    base(CHIEF, hidden);
    render(<PaymentPeriodPage id="ky2" tab="tong-hop" />);
    expect((await screen.findByText('Bạn không có quyền xem số tiền của kỳ này.')).closest('.ui-o-trong')).not.toBeNull();
  });

  it('PL-03: bộ hồ sơ — tài liệu đủ, thiếu, không áp dụng; tải tệp lên cho kỳ rồi gắn; ghi không áp dụng phải có lý do; ghi rõ chưa đối chiếu', async () => {
    const dossier = {
      danhMuc: { phienBan: 0, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' }, du: false, thieu: ['Biên bản nghiệm thu khối lượng của kỳ (đã ký)'],
      ghiChuPhapLy: 'Danh mục hồ sơ là cấu hình, chưa đối chiếu với văn bản gốc (PL-03, CHUA-DOI-CHIEU). Thiếu tài liệu chỉ hiển thị, không chặn luồng duyệt.',
      taiLieu: [
        { ma: 'BANG_GIA_TRI_KHOI_LUONG', ten: 'Bảng xác định giá trị khối lượng hoàn thành', batBuoc: true, nguon: 'PHAN_MEM', trangThai: 'DU', ghiChu: null, tep: null },
        { ma: 'BIEN_BAN_NGHIEM_THU', ten: 'Biên bản nghiệm thu khối lượng của kỳ (đã ký)', batBuoc: true, nguon: 'TEP', trangThai: 'THIEU', ghiChu: null, tep: null },
        { ma: 'XAC_NHAN_TY_LE', ten: 'Biên bản xác nhận tỷ lệ hoặc mốc hoàn thành của phần trọn gói', batBuoc: true, nguon: 'TEP', trangThai: 'KHONG_AP_DUNG', ghiChu: 'Xác nhận ngay trên bảng giá trị (giả lập)', tep: null },
      ],
    };
    const { calls } = base(EDITOR, period(), { '/api/thanh-toan/ky/ky2/ho-so': dossier, 'POST /api/tep': { id: 'f1' }, 'PUT /api/thanh-toan/ky/ky2/ho-so/*': dossier });
    render(<PaymentPeriodPage id="ky2" tab="ho-so" />);
    const table = await screen.findByRole('table', { name: 'Bộ hồ sơ của kỳ' });
    expect(screen.getByText('Còn thiếu: Biên bản nghiệm thu khối lượng của kỳ (đã ký).').closest('[role="note"]')).toHaveClass('ui-thong-bao-cho');
    const rowOf = (name: string) => within(table).getByText(name).closest('tr')!;
    expect(within(rowOf('Bảng xác định giá trị khối lượng hoàn thành')).getByText('Đủ')).toHaveClass('ui-nhan-dat');
    expect(within(rowOf('Bảng xác định giá trị khối lượng hoàn thành')).queryByRole('button')).toBeNull(); // phần mềm xuất
    const missing = rowOf('Biên bản nghiệm thu khối lượng của kỳ (đã ký)');
    expect(within(missing).getByText('Thiếu')).toHaveClass('ui-nhan-loi');
    expect(within(rowOf('Biên bản xác nhận tỷ lệ hoặc mốc hoàn thành của phần trọn gói')).getByText('Không áp dụng')).toHaveClass('ui-nhan-nhap');
    expect(screen.getByText(/Danh mục phiên bản 0 \(chưa đối chiếu văn bản gốc\)\..*Thiếu tài liệu chỉ hiển thị, không chặn luồng duyệt\./)).toBeInTheDocument();

    fireEvent.click(within(missing).getByRole('button', { name: 'Tải lên và gắn' }));
    expect(await within(missing).findByRole('alert')).toHaveTextContent('Chưa chọn tệp.');
    const file = new File(['bien-ban-gia-lap'], 'bien-ban.pdf', { type: 'application/pdf' });
    fireEvent.change(within(missing).getByLabelText('Tệp của "Biên bản nghiệm thu khối lượng của kỳ (đã ký)"'), { target: { files: [file] } });
    fireEvent.click(within(missing).getByRole('button', { name: 'Tải lên và gắn' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const upload = calls.find((c) => c.method === 'POST' && c.url === '/api/tep')!.body as FormData;
    expect([upload.get('doiTuong'), upload.get('doiTuongId')]).toEqual(['PaymentPeriod', 'ky2']);
    expect(calls.find((c) => c.method === 'PUT')!.url).toBe('/api/thanh-toan/ky/ky2/ho-so/BIEN_BAN_NGHIEM_THU');
    expect(jsonOf(calls.find((c) => c.method === 'PUT')!.body)).toEqual({ tepId: 'f1', khongApDung: false });

    vi.spyOn(window, 'prompt').mockReturnValue('Kỳ này chưa có khối lượng theo đơn giá');
    fireEvent.click(within(rowOf('Biên bản nghiệm thu khối lượng của kỳ (đã ký)')).getByRole('button', { name: 'Không áp dụng' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2));
    expect(jsonOf(calls.filter((c) => c.method === 'PUT')[1].body)).toEqual({ khongApDung: true, ghiChu: 'Kỳ này chưa có khối lượng theo đơn giá' });
  });

  it('kỳ thầu phụ: bảng đối chiếu với khối lượng chủ đầu tư đã nghiệm thu, dòng vượt được tô và cảnh báo (không chặn)', async () => {
    const check = { apDung: true, dong: [{ dongChaLineKey: 'k1', noiDung: 'Bê tông thân trụ C30', thanhToanThauPhu: '110.0000', chuDauTuNghiemThu: '100.5000', vuot: true }], canhBao: ['Dòng "Bê tông thân trụ C30": lũy kế thanh toán cho thầu phụ 110.0000 vượt khối lượng chủ đầu tư đã nghiệm thu 100.5000.'] };
    base(CHIEF, period({ tong: null, tongHop: null, daCheDonGia: true }), { '/api/hop-dong/c1': { ...CONTRACT, direction: 'GIAO_THAU' }, '/api/thanh-toan/ky/ky2/ho-so': { danhMuc: { phienBan: 0, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' }, du: true, thieu: [], taiLieu: [], ghiChuPhapLy: '' }, '/api/thanh-toan/ky/ky2/doi-chieu-thau-phu': check });
    render(<PaymentPeriodPage id="ky2" tab="ho-so" />);
    const table = await screen.findByRole('table', { name: 'Đối chiếu thầu phụ' });
    const row = within(table).getByText(/Bê tông thân trụ C30/).closest('tr')!;
    expect(row).toHaveClass('ui-dong-loi');
    expect(within(row).getByText('110')).toHaveClass('num');
    expect(within(row).getByText('100,5')).toBeInTheDocument();
    expect(screen.getByText(/lũy kế thanh toán cho thầu phụ 110.0000 vượt khối lượng chủ đầu tư đã nghiệm thu 100.5000/)).toBeInTheDocument();
    expect(screen.getByText(/Vượt chỉ là cảnh báo, phần mềm không chặn/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tải lên và gắn' })).toBeNull(); // chỉ huy trưởng không sửa bộ hồ sơ
  });

  it('PL-04: bản in theo định nghĩa cột của cấu hình (cùng bảng với tệp Excel), ô bị che ghi "không có quyền xem", ghi rõ chưa đối chiếu mẫu nhà nước; nút xuất Excel', async () => {
    const model = {
      bieuMau: { phienBan: 2, trangThaiDoiChieu: 'CHUA-DOI-CHIEU', bangGiaTri: 'Bảng xác định giá trị khối lượng hoàn thành', giayDeNghi: 'Giấy đề nghị thanh toán' },
      ghiChuDoiChieu: 'Bố cục theo cấu hình của phần mềm (phiên bản 2), chưa đối chiếu với mẫu nhà nước (CHUA-DOI-CHIEU).',
      hopDong: { so: 'HĐ-GL-01', chieu: 'NHAN_THAU', benGiao: 'Ban QLDA giả lập', benNhan: 'Xây lắp 368 (giả lập)' }, ky: { so: 2, tuNgay: '2026-10-01', denNgay: '2026-10-31', trangThai: 'NHAP' },
      bang: {
        cot: [{ ma: 'viec', tieuDe: 'Công việc', so: false }, { ma: 'kl', tieuDe: 'Khối lượng kỳ này', so: true }, { ma: 'tt', tieuDe: 'Giá trị kỳ này (đồng)', so: true }],
        dong: [[{ loai: 'CHU', giaTri: 'Bê tông thân trụ' }, { loai: 'KHOI_LUONG', giaTri: '70.5000' }, { loai: 'TIEN', giaTri: '176250000' }], [{ loai: 'CHU', giaTri: 'Thầu phụ giả lập' }, { loai: 'TRONG' }, { loai: 'CHE' }]],
        tong: [{ loai: 'CHU', giaTri: 'Tổng cộng' }, { loai: 'TRONG' }, { loai: 'TIEN', giaTri: '176250000' }],
      },
      giayDeNghi: [{ ma: 'deNghi', nhan: 'Giá trị đề nghị thanh toán kỳ này', soTien: '432140001' }],
    };
    base(EDITOR, period(), { '/api/thanh-toan/ky/ky2/ban-in': model, '/api/thanh-toan/ky/ky2/xuat-excel': { ok: true } });
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    render(<PaymentPeriodPage id="ky2" tab="ban-in" />);
    const table = await screen.findByRole('table', { name: 'Bảng xác định giá trị khối lượng hoàn thành' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Công việc', 'Khối lượng kỳ này', 'Giá trị kỳ này (đồng)']);
    expect(within(table).getByRole('columnheader', { name: 'Giá trị kỳ này (đồng)' })).toHaveClass('num');
    expect(within(table).getByText('70,5')).toHaveClass('num');
    expect(within(table).getAllByText('176.250.000')).toHaveLength(2); // dòng và tổng cộng
    expect(within(table).getByText('(không có quyền xem)')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Giấy đề nghị thanh toán' })).getByText('432.140.001')).toHaveClass('num');
    expect(screen.getByText('Bố cục theo cấu hình của phần mềm (phiên bản 2), chưa đối chiếu với mẫu nhà nước (CHUA-DOI-CHIEU).')).toBeInTheDocument();
    expect(screen.getByText(/Bên giao: Ban QLDA giả lập · Bên nhận: Xây lắp 368 \(giả lập\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'In bản này' }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'In bản này' }).closest('.ui-khong-in')).not.toBeNull();
    expect(screen.getByRole('navigation', { name: 'Các phần của kỳ thanh toán' }).closest('.ui-khong-in')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toHaveClass('ui-nut', 'ui-nut-phu');
  });
});
