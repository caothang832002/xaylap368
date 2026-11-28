// M12-7 (docs/48 mục 6.4): màn hình Chi phí dự án — thẻ Dự toán – thực tế (ô số liệu, ô vượt tô màu, ngoài dự toán, bấm ô ra bút
// toán gốc), thẻ Sổ chi phí (lọc, ghi tay, đảo), thẻ Dự toán (trình duyệt, duyệt; người lập không thấy nút duyệt); phần giao diện của
// bài 11 và bài 12 (số tiền người không được xem là null → "không được xem"). Giao diện không tự tính tiền. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { cellLedgerQuery, ledgerQuery, levelLabel, levelTone, toEntryPayload, type CostReport, type Figures, type Ledger } from '../../app/web/src/cost/model';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { CostProjectPage } from '../../app/web/src/pages/CostPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const ACCOUNTANT = role('u-kt', 'KE_TOAN', ['CHI_PHI_XEM', 'CHI_PHI_GHI']);
const DIRECTOR = role('u-gd', 'GIAM_DOC_DU_AN', ['CHI_PHI_XEM', 'CHI_PHI_DU_TOAN_SUA', 'CHI_PHI_DU_TOAN_DUYET']);
const CHIEF = role('u-cht', 'CHI_HUY_TRUONG', []);

const fig = (extra: Partial<Figures> = {}): Figures => ({ duToan: '0', camKet: '0', thucTe: '0', daTra: '0', conLai: '0', duBaoCuoi: '0', tyLeThucHienPhanVan: null, ngoaiDuToan: false, muc: null, ...extra });
const REPORT: CostReport = {
  ngay: '2026-11-28T00:00:00.000Z', duocXemSoTien: true, duToan: { id: 'b0', phienBan: 0, ngayHieuLuc: '2026-10-01T00:00:00.000Z' }, nguong: { sapVuotPhanVan: 9000, vuotPhanVan: 10_000 },
  tongHop: fig({ duToan: '35000000', thucTe: '29500000', camKet: '80000000', duBaoCuoi: '109500000', tyLeThucHienPhanVan: 8429, muc: 'DO' }),
  hangMuc: [{ id: 'w1', ma: 'T1', ten: 'Trụ T1 (giả lập)', chaId: null, cap: 1, ...fig() }, { id: null, ma: null, ten: 'Chung toàn dự án', chaId: null, cap: 1, ...fig() }],
  khoanMuc: [{ id: 'k-tp', ma: 'TP', ten: 'Thầu phụ', chaId: null, cap: 1, ...fig() }, { id: 'k-cpc', ma: 'CPC', ten: 'Chi phí chung công trường', chaId: null, cap: 1, ...fig() }, { id: 'k-k', ma: 'K', ten: 'Khác', chaId: null, cap: 1, ...fig() }],
  o: [
    { hangMucId: 'w1', khoanMucId: 'k-tp', ...fig({ duToan: '25000000', thucTe: '20000000', camKet: '80000000', duBaoCuoi: '100000000', conLai: '5000000', tyLeThucHienPhanVan: 8000, muc: 'DO' }) },
    { hangMucId: null, khoanMucId: 'k-cpc', ...fig({ duToan: '10000000', thucTe: '9000000', conLai: '1000000', duBaoCuoi: '9000000', tyLeThucHienPhanVan: 9000, muc: 'VANG' }) },
    { hangMucId: null, khoanMucId: 'k-k', ...fig({ thucTe: '500000', conLai: '-500000', duBaoCuoi: '500000', ngoaiDuToan: true }) },
  ],
  ghiChu: 'Cam kết = phần đơn mua đã duyệt chưa nhận + phần hợp đồng giao thầu chưa chốt.',
};
const LEDGER: Ledger = {
  duocXemSoTien: true, soButToan: 2, tongSoTien: '29000000', conNua: false,
  dong: [
    { id: 'e1', ngay: '2026-10-31T00:00:00.000Z', hangMucId: 'w1', maHangMuc: 'T1', tenHangMuc: 'Trụ T1 (giả lập)', khoanMucId: 'k-tp', maKhoanMuc: 'TP', tenKhoanMuc: 'Thầu phụ', soTien: '20000000', nguon: 'THAU_PHU', maNguon: 'x/y', chungTu: 'Kỳ 1 HĐ HĐTP-GL', moTa: 'Thầu phụ kỳ 1 (giả lập)', daoButToanId: null, biDaoBoiId: null, nguoiGhi: null },
    { id: 'e2', ngay: '2026-11-10T00:00:00.000Z', hangMucId: null, maHangMuc: null, tenHangMuc: 'Chung toàn dự án', khoanMucId: 'k-cpc', maKhoanMuc: 'CPC', tenKhoanMuc: 'Chi phí chung công trường', soTien: '9000000', nguon: 'NHAP_TAY', maNguon: null, chungTu: 'PC giả lập', moTa: 'Điện nước lán trại (giả lập)', daoButToanId: null, biDaoBoiId: null, nguoiGhi: 'Kế toán giả lập' },
  ],
};
const CODES = [{ id: 'k-tp', ma: 'TP', ten: 'Thầu phụ', chaId: null, cap: 1, dangDung: true }, { id: 'k-cpc', ma: 'CPC', ten: 'Chi phí chung công trường', chaId: null, cap: 1, dangDung: true }];
const server = (me: unknown, extra: Record<string, unknown> = {}) => mockServer({
  '/api/toi': me, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu giả lập' }, '/api/du-an/p1/chi-phi/bao-cao': REPORT, '/api/du-an/p1/chi-phi/so': LEDGER, '/api/khoan-muc-chi-phi': CODES,
  '/api/du-an/p1/hang-muc': [{ id: 'w1', ma: 'T1', ten: 'Trụ T1 (giả lập)' }], ...extra,
});
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M12-7: hàm thuần, đường dẫn, menu của màn hình Chi phí', () => {
  it('mức cảnh báo lấy từ máy chủ; tham số lọc ô và sổ; kiểm tra bút toán ghi tay', () => {
    expect([levelTone(fig({ muc: 'DO' })), levelTone(fig({ muc: 'VANG' })), levelTone(fig({ ngoaiDuToan: true })), levelTone(fig())]).toEqual(['loi', 'cho', 'tin', null]);
    expect([levelLabel(fig({ muc: 'DO' })), levelLabel(fig({ muc: 'VANG' })), levelLabel(fig({ ngoaiDuToan: true }))]).toEqual(['Vượt', 'Sắp vượt', 'Ngoài dự toán']);
    expect(cellLedgerQuery({ hangMucId: 'w1', khoanMucId: 'k' }, '2026-11-28T00:00:00.000Z')).toBe('?khoanMucId=k&denNgay=2026-11-28&hangMucId=w1');
    expect(cellLedgerQuery({ hangMucId: null, khoanMucId: 'k' }, '2026-11-28')).toBe('?khoanMucId=k&denNgay=2026-11-28&chung=1');
    expect(ledgerQuery({ nguon: 'NHAP_TAY', khoanMucId: '', tuNgay: '', denNgay: '2026-11-30' })).toBe('?nguon=NHAP_TAY&denNgay=2026-11-30');
    expect(ledgerQuery({ nguon: '', khoanMucId: '', tuNgay: '', denNgay: '' })).toBe('');
    const form = { ngay: '2026-11-10', khoanMucId: 'k', hangMucId: '', soTien: '9.000.000', chungTu: ' PC 01 ', moTa: 'Điện nước' };
    expect(toEntryPayload(form)).toEqual({ payload: { ngay: '2026-11-10', khoanMucId: 'k', hangMucId: null, soTien: '9000000', chungTu: 'PC 01', moTa: 'Điện nước' }, error: null });
    expect(toEntryPayload({ ...form, soTien: '1,5' }).error).toBe('Số tiền phải là số nguyên đồng lớn hơn 0.');
    expect(toEntryPayload({ ...form, soTien: '0' }).error).toBe('Số tiền phải là số nguyên đồng lớn hơn 0.');
    expect(toEntryPayload({ ...form, chungTu: ' ' }).error).toBe('Phải ghi chứng từ tham chiếu.');
  });

  it('đường dẫn du-an/<mã>/chi-phi[/<thẻ>]; mục menu Chi phí chỉ hiện với người xem được chi phí (chỉ huy trưởng không)', () => {
    expect(parseRoute('#/du-an/p1/chi-phi')).toEqual({ page: 'chi-phi-du-an', id: 'p1', tab: 'du-toan-thuc-te' });
    expect(parseRoute('#/du-an/p1/chi-phi/so')).toEqual({ page: 'chi-phi-du-an', id: 'p1', tab: 'so' });
    expect(parseRoute('#/du-an/p1/chi-phi/khong-co')).toEqual({ page: 'chi-phi-du-an', id: 'p1', tab: 'du-toan-thuc-te' });
    expect(projectOfRoute({ page: 'chi-phi-du-an', id: 'p1', tab: 'so' })).toBe('p1');
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'chi-phi')!;
    expect(item.path('p1')).toBe('du-an/p1/chi-phi');
    const has = (me: unknown) => visibleMenu(me as never).some((g) => g.items.some((i) => i.id === 'chi-phi'));
    expect(has(ACCOUNTANT)).toBe(true);
    expect(has(CHIEF)).toBe(false);
  });
});

describe('M12-7: màn hình Chi phí dự án', () => {
  it('M12 bài 11 (giao diện): ô số liệu, ô vượt tô đỏ, sắp vượt tô vàng, ngoài dự toán; bấm ô ra bút toán gốc đến ngày xem', async () => {
    const s = server(ACCOUNTANT, { '/api/du-an/p1/chi-phi/so?khoanMucId=k-tp': { ...LEDGER, soButToan: 1, tongSoTien: '20000000', dong: [LEDGER.dong[0]] } });
    render(<CostProjectPage projectId="p1" tab="du-toan-thuc-te" />);
    expect(await screen.findByText('So với dự toán phiên bản 0 (hiệu lực từ 01/10/2026).', { exact: false })).toBeTruthy();
    const kpi = (label: string) => screen.getAllByText(label).find((el) => el.closest('.ui-so-lieu'))!.closest('.ui-so-lieu') as HTMLElement;
    expect(within(kpi('Dự toán')).getByText('35.000.000')).toBeTruthy();
    expect(within(kpi('Dự báo cuối')).getByText('109.500.000')).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Dự toán – thực tế theo hạng mục và khoản mục' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0].className).toMatch(/loi/);
    expect(within(rows[0]).getByText('Vượt')).toBeTruthy();
    expect(rows[1].className).toMatch(/cho/);
    expect(within(rows[1]).getByText('Sắp vượt')).toBeTruthy();
    expect(within(rows[2]).getByText('Ngoài dự toán')).toBeTruthy();
    expect(within(rows[2]).getByText('Chung toàn dự án')).toBeTruthy();
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Bút toán' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Thầu phụ kỳ 1 (giả lập)')).toBeTruthy();
    expect(s.calls.some((c) => c.url.includes('/chi-phi/so?khoanMucId=k-tp') && c.url.includes('hangMucId=w1') && c.url.includes('denNgay='))).toBe(true);
    expect(within(dialog).queryByRole('button', { name: /Đảo/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Xuất Excel/ })).toBeTruthy();
  });

  it('M12 bài 12 (giao diện): người không được xem số tiền thấy "không được xem", không có nút xuất Excel', async () => {
    const hidden = (f: Figures) => ({ ...f, duToan: null, camKet: null, thucTe: null, daTra: null, conLai: null, duBaoCuoi: null, tyLeThucHienPhanVan: null, muc: null });
    server(CHIEF, { '/api/du-an/p1/chi-phi/bao-cao': { ...REPORT, duocXemSoTien: false, tongHop: hidden(REPORT.tongHop), o: REPORT.o.map((c) => ({ ...c, ...hidden(c) })) } });
    render(<CostProjectPage projectId="p1" tab="du-toan-thuc-te" />);
    expect(await screen.findByText('Bạn không được xem số tiền chi phí của dự án này.')).toBeTruthy();
    expect(screen.getAllByText('không được xem').length).toBeGreaterThan(5);
    expect(screen.queryByRole('button', { name: /Xuất Excel/ })).toBeNull();
    expect(screen.queryByText('Vượt')).toBeNull();
  });

  it('Sổ chi phí: lọc theo nguồn; kế toán ghi tay (gửi số nguyên đồng) và đảo bút toán ghi tay; bút toán tự gom không có nút đảo', async () => {
    const s = server(ACCOUNTANT, {
      'POST /api/du-an/p1/chi-phi/so': { status: 201, body: { id: 'e3' } },
      'POST /api/but-toan-chi-phi/e2/dao': { status: 201, body: { id: 'e4' } },
    });
    render(<CostProjectPage projectId="p1" tab="so" />);
    const table = await screen.findByRole('table', { name: 'Bút toán chi phí' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(within(rows[0]).queryByRole('button', { name: /Đảo/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Nguồn'), { target: { value: 'NHAP_TAY' } });
    await waitFor(() => expect(s.calls.some((c) => c.url.endsWith('/chi-phi/so?nguon=NHAP_TAY'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: /Ghi tay/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Khoản mục/), { target: { value: 'k-cpc' } });
    fireEvent.change(within(dialog).getByLabelText(/Số tiền/), { target: { value: '1.200.000' } });
    fireEvent.change(within(dialog).getByLabelText(/Chứng từ/), { target: { value: 'PC giả lập 02' } });
    fireEvent.change(within(dialog).getByLabelText(/Mô tả/), { target: { value: 'Thuê lán trại (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi sổ' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/du-an/p1/chi-phi/so')).toBe(true));
    expect(jsonOf(s.calls.find((c) => c.method === 'POST')!.body)).toMatchObject({ khoanMucId: 'k-cpc', hangMucId: null, soTien: '1200000', chungTu: 'PC giả lập 02' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const fresh = within(await screen.findByRole('table', { name: 'Bút toán chi phí' })).getAllByRole('row').slice(1);
    fireEvent.click(within(fresh[1]).getByRole('button', { name: /Đảo/ }));
    const reverse = await screen.findByRole('dialog');
    fireEvent.change(within(reverse).getByLabelText(/Lý do đảo/), { target: { value: 'Ghi nhầm (giả lập)' } });
    fireEvent.click(within(reverse).getByRole('button', { name: 'Đảo bút toán' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/but-toan-chi-phi/e2/dao')).toBe(true));
  });

  it('Dự toán: người lập trình duyệt; người lập không thấy nút duyệt, người khác có quyền thì duyệt được', async () => {
    const budgets = { duocXemSoTien: true, phienBanHieuLucId: 'b0', phienBan: [
      { id: 'b1', phienBan: 1, trangThai: 'CHO_DUYET', ngayHieuLuc: '2026-12-01T00:00:00.000Z', lyDo: 'Gia hạn GH-001 (giả lập)', nguoiLapId: 'u-gd', nguoiLap: 'Giám đốc dự án giả lập', nguoiDuyet: null, duyetLuc: null, lyDoTraLai: null, soDong: 3, tongSoTien: '40000000', dangHieuLuc: false },
      { id: 'b0', phienBan: 0, trangThai: 'DA_DUYET', ngayHieuLuc: '2026-10-01T00:00:00.000Z', lyDo: null, nguoiLapId: 'u-kt', nguoiLap: 'Phòng hợp đồng giả lập', nguoiDuyet: 'Giám đốc dự án giả lập', duyetLuc: '2026-10-01T03:00:00.000Z', lyDoTraLai: null, soDong: 5, tongSoTien: '35000000', dangHieuLuc: true },
    ] };
    server(DIRECTOR, { '/api/du-an/p1/chi-phi/du-toan': budgets });
    const view = render(<CostProjectPage projectId="p1" tab="du-toan" />);
    const table = await screen.findByRole('table', { name: 'Các phiên bản dự toán' });
    expect(within(table).getByText('Đang áp dụng')).toBeTruthy();
    expect(within(table).getByText('40.000.000')).toBeTruthy();
    await waitFor(() => expect(within(table).queryByRole('button', { name: 'Duyệt' })).toBeNull()); // giám đốc dự án là người lập bản 1
    view.unmount();
    vi.unstubAllGlobals();
    const other = role('u-bgd', 'BAN_GIAM_DOC', ['CHI_PHI_XEM', 'CHI_PHI_DU_TOAN_DUYET']);
    const s = server(other, { '/api/du-an/p1/chi-phi/du-toan': budgets, 'POST /api/du-toan-chi-phi/b1/duyet': { status: 201, body: {} } });
    render(<CostProjectPage projectId="p1" tab="du-toan" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/du-toan-chi-phi/b1/duyet')).toBe(true));
  });
});
