// M12-7 (docs/48 mục 6.4): màn hình Chi phí dự án — thẻ Dự toán – thực tế (ô số liệu, ô vượt tô màu, ngoài dự toán, bấm ô ra bút
// toán gốc), thẻ Sổ chi phí (lọc, ghi tay, đảo), thẻ Dự toán (trình duyệt, duyệt; người lập không thấy nút duyệt); phần giao diện của
// bài 11 và bài 12 (số tiền người không được xem là null → "không được xem"). Giao diện không tự tính tiền. Dữ liệu đều là giả lập.
// M12-7b: bút toán ra chứng từ gốc, dựng lại sổ, thẻ Dự toán lập / sửa dòng / nhập Excel / khởi tạo từ BOQ (docs/48 mục 4.7, 6.4).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { cellLedgerQuery, draftTotal, ledgerQuery, levelLabel, levelTone, percentToBp, sourceHref, toBudgetLinesPayload, toEntryPayload, type BudgetLineRow, type CostReport, type Figures, type Ledger } from '../../app/web/src/cost/model';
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
  '/api/du-an/p1/hang-muc': [{ id: 'w1', code: 'T1', name: 'Trụ T1 (giả lập)', children: [{ id: 'w2', code: 'T1.1', name: 'Bệ trụ (giả lập)', children: [] }] }], ...extra,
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

const BUDGETS_EMPTY = { duocXemSoTien: true, phienBanHieuLucId: null, phienBan: [] };
const line = (extra: Partial<BudgetLineRow> = {}): BudgetLineRow => ({ id: 'l1', hangMucId: 'w1', maHangMuc: 'T1', tenHangMuc: 'Trụ T1 (giả lập)', khoanMucId: 'k-tp', maKhoanMuc: 'TP', tenKhoanMuc: 'Thầu phụ', soTien: '25000000', ghiChu: null, dongBoqKey: null, maDongBoq: null, khoiLuong: null, donGiaNoiBo: null, ...extra });
const DRAFT = {
  id: 'b2', phienBan: 0, trangThai: 'NHAP', ngayHieuLuc: '2026-11-01T00:00:00.000Z', lyDo: null, nguoiLapId: 'u-gd', nguoiLap: 'Giám đốc dự án giả lập', nguoiDuyet: null, duyetLuc: null, lyDoTraLai: null, soDong: 2, tongSoTien: '35000000', dangHieuLuc: false,
  duocXemSoTien: true, ghiChu: null, lyDoHuy: null, thayDoiCanCu: null, theoKhoanMuc: [],
  dong: [line(), line({ id: 'l2', hangMucId: null, maHangMuc: null, tenHangMuc: 'Chung toàn dự án', khoanMucId: 'k-cpc', maKhoanMuc: 'CPC', soTien: '10000000', dongBoqKey: 'bk1', maDongBoq: '1.1', khoiLuong: '100.0000', donGiaNoiBo: '100000' })],
};
const header = (d: typeof DRAFT) => ({ ...d, dong: undefined });

describe('M12-7b: hàm thuần — chứng từ gốc, dòng dự toán, tỷ lệ', () => {
  it('bút toán tự gom ra đúng trang chứng từ gốc ở M9, M4; ghi tay không có trang gốc', () => {
    expect(sourceHref({ nguon: 'KHO_XUAT', maNguon: 'v1/l1' }, 'p1')).toBe('phieu-kho/v1');
    expect(sourceHref({ nguon: 'THAU_PHU', maNguon: 'k1/PHAT_SINH' }, 'p1')).toBe('thanh-toan/k1');
    expect(sourceHref({ nguon: 'HOA_DON_NCC', maNguon: 'i1/l9' }, 'p1')).toBe('du-an/p1/kho/hoa-don/i1');
    expect(sourceHref({ nguon: 'NHAP_TAY', maNguon: null }, 'p1')).toBeNull();
  });

  it('dòng dự toán gửi số nguyên đồng; giữ khối lượng, dòng BOQ; sửa số tiền thì bỏ đơn giá nội bộ; lỗi theo dòng bằng tiếng Việt', () => {
    const goc = line({ dongBoqKey: 'bk1', khoiLuong: '100.0000', donGiaNoiBo: '100000', soTien: '10000000' });
    const same = toBudgetLinesPayload([{ key: 'a', hangMucId: 'w1', khoanMucId: 'k-tp', soTien: '10.000.000', ghiChu: ' ', goc }]);
    expect(same.payload!.dong[0]).toEqual({ hangMucId: 'w1', khoanMucId: 'k-tp', soTien: '10000000', ghiChu: null, dongBoqKey: 'bk1', khoiLuong: '100.0000', donGiaNoiBo: '100000' });
    const changed = toBudgetLinesPayload([{ key: 'a', hangMucId: '', khoanMucId: 'k-tp', soTien: '12000000', ghiChu: 'Điều chỉnh', goc }]);
    expect(changed.payload!.dong[0]).toMatchObject({ hangMucId: null, soTien: '12000000', khoiLuong: '100.0000', donGiaNoiBo: null, ghiChu: 'Điều chỉnh' });
    const bad = toBudgetLinesPayload([{ key: 'a', hangMucId: '', khoanMucId: '', soTien: '1,5', ghiChu: '', goc: null }]);
    expect(bad.payload).toBeNull();
    expect(bad.errors).toEqual(['Dòng 1: chưa chọn khoản mục.', 'Dòng 1: số tiền phải là số nguyên đồng không âm.']);
    expect(draftTotal([{ key: 'a', hangMucId: '', khoanMucId: 'k', soTien: '1.000', ghiChu: '', goc: null }, { key: 'b', hangMucId: '', khoanMucId: 'k', soTien: 'x', ghiChu: '', goc: null }])).toBe(1000n);
  });

  it('tỷ lệ chi phí mục tiêu: % → phần vạn, từ 0,01% đến 100%, tối đa hai chữ số lẻ', () => {
    expect([percentToBp('70'), percentToBp('70,5'), percentToBp('0.01'), percentToBp('100')]).toEqual([7000, 7050, 1, 10_000]);
    expect([percentToBp('0'), percentToBp('100,01'), percentToBp('70,123'), percentToBp('abc'), percentToBp('')]).toEqual([null, null, null, null, null]);
  });
});

describe('M12-7b: màn hình Chi phí — chứng từ gốc, dựng lại sổ, dự toán', () => {
  it('bút toán thầu phụ có liên kết sang kỳ thanh toán gốc; hạng mục khi ghi tay hiện đủ cây', async () => {
    server(ACCOUNTANT);
    render(<CostProjectPage projectId="p1" tab="so" />);
    const table = await screen.findByRole('table', { name: 'Bút toán chi phí' });
    const link = within(table).getByRole('link', { name: 'Kỳ 1 HĐ HĐTP-GL' });
    expect(link.getAttribute('href')).toBe('#/thanh-toan/x');
    expect(within(table).queryByRole('link', { name: 'PC giả lập' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Ghi tay/ }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('option', { name: /T1\.1 Bệ trụ/ })).toBeTruthy());
  });

  it('M12 bài 10 (giao diện): dựng lại sổ báo chênh lệch; kế toán bấm Ghi bù gửi ?ghi=1', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    let written = false;
    const s = server(ACCOUNTANT, {
      'POST /api/du-an/p1/chi-phi/so/dung-lai': (_i: unknown, url: string) => {
        if (url.endsWith('?ghi=1')) { written = true; return { status: 201, body: { khop: false, soChungTu: 1, soButToanTuGom: 1, tongSoTuGom: '0', tongDungLai: '500000', soButToanGhiBu: 1, khoanMucThieu: [], chenhLech: [] } }; }
        return written
          ? { status: 201, body: { khop: true, soChungTu: 1, soButToanTuGom: 2, tongSoTuGom: '500000', tongDungLai: '500000', soButToanGhiBu: 0, khoanMucThieu: [], chenhLech: [] } }
          : { status: 201, body: { khop: false, soChungTu: 1, soButToanTuGom: 1, tongSoTuGom: '0', tongDungLai: '500000', soButToanGhiBu: 0, khoanMucThieu: [], chenhLech: [{ nguon: 'KHO_XUAT', maNguon: 'v1/l1', hangMucId: 'w1', khoanMucId: 'k-tp', trenSo: '0', dungLai: '500000' }] } };
      },
    });
    render(<CostProjectPage projectId="p1" tab="so" />);
    fireEvent.click(await screen.findByRole('button', { name: /Dựng lại sổ/ }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/Có 1 chỗ chênh lệch/)).toBeTruthy();
    const diff = within(dialog).getByRole('table', { name: 'Chênh lệch khi dựng lại sổ' });
    expect(within(diff).getByRole('link', { name: 'Mở chứng từ' }).getAttribute('href')).toBe('#/phieu-kho/v1');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi bù' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url.endsWith('/dung-lai?ghi=1'))).toBe(true));
    expect(await within(dialog).findByText('Đã ghi bù 1 bút toán.')).toBeTruthy();
    expect(await within(dialog).findByText(/khớp với chứng từ nguồn/)).toBeTruthy();
  });

  it('người chỉ xem (không CHI_PHI_GHI) dựng lại sổ thấy kết quả nhưng không có nút Ghi bù', async () => {
    const viewer = role('u-bgd', 'BAN_GIAM_DOC', ['CHI_PHI_XEM']);
    server(viewer, { 'POST /api/du-an/p1/chi-phi/so/dung-lai': { khop: false, soChungTu: 1, soButToanTuGom: 0, tongSoTuGom: null, tongDungLai: null, soButToanGhiBu: 0, khoanMucThieu: ['VL'], chenhLech: [{ nguon: 'THAU_PHU', maNguon: 'k1/x', hangMucId: null, khoanMucId: 'k-tp', trenSo: null, dungLai: null }] } });
    render(<CostProjectPage projectId="p1" tab="so" />);
    fireEvent.click(await screen.findByRole('button', { name: /Dựng lại sổ/ }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/Thiếu khoản mục trong cấu hình: VL/)).toBeTruthy();
    expect(within(dialog).getAllByText('không được xem').length).toBe(2);
    expect(within(dialog).queryByRole('button', { name: 'Ghi bù' })).toBeNull();
  });

  it('lập dự toán đầu tiên rồi mở ngay phiên bản vừa lập; bản điều chỉnh bắt buộc lý do và chép dòng của bản đã duyệt', async () => {
    const s = server(DIRECTOR, { '/api/du-an/p1/chi-phi/du-toan': BUDGETS_EMPTY, 'POST /api/du-an/p1/chi-phi/du-toan': { id: 'b2' }, '/api/du-toan-chi-phi/b2': { ...DRAFT, dong: [] } });
    const view = render(<CostProjectPage projectId="p1" tab="du-toan" />);
    fireEvent.click(await screen.findByRole('button', { name: /Lập dự toán/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Hiệu lực từ ngày/), { target: { value: '2026-11-01' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lập phiên bản' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/du-an/p1/chi-phi/du-toan')).toBe(true));
    expect(jsonOf(s.calls.find((c) => c.method === 'POST')!.body)).toMatchObject({ ngayHieuLuc: '2026-11-01', lyDo: null });
    expect(await screen.findByRole('dialog', { name: 'Dự toán phiên bản 0' })).toBeTruthy();
    view.unmount();
    vi.unstubAllGlobals();
    const approved = { ...header(DRAFT), id: 'b0', trangThai: 'DA_DUYET', dangHieuLuc: true };
    const s2 = server(DIRECTOR, { '/api/du-an/p1/chi-phi/du-toan': { ...BUDGETS_EMPTY, phienBan: [approved] }, 'POST /api/du-an/p1/chi-phi/du-toan': { id: 'b2' }, '/api/du-toan-chi-phi/b2': DRAFT });
    render(<CostProjectPage projectId="p1" tab="du-toan" />);
    fireEvent.click(await screen.findByRole('button', { name: /Lập phiên bản điều chỉnh/ }));
    const adj = await screen.findByRole('dialog');
    fireEvent.click(within(adj).getByRole('button', { name: 'Lập phiên bản' }));
    expect(await within(adj).findByText(/phiên bản điều chỉnh phải ghi lý do/)).toBeTruthy();
    expect(s2.calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(within(adj).getByLabelText(/Lý do điều chỉnh/), { target: { value: 'Gia hạn GH-001 (giả lập)' } });
    fireEvent.click(within(adj).getByRole('button', { name: 'Lập phiên bản' }));
    await waitFor(() => expect(s2.calls.some((c) => c.method === 'POST')).toBe(true));
    expect(jsonOf(s2.calls.find((c) => c.method === 'POST')!.body)).toMatchObject({ lyDo: 'Gia hạn GH-001 (giả lập)', saoTuPhienBanDaDuyet: true });
  });

  it('đang có bản nháp thì không lập thêm; sửa dòng bản nháp: thêm, xóa dòng, lưu ghi lại cả bảng', async () => {
    const s = server(DIRECTOR, {
      '/api/du-an/p1/chi-phi/du-toan': { ...BUDGETS_EMPTY, phienBan: [header(DRAFT)] }, '/api/du-toan-chi-phi/b2': DRAFT,
      'PUT /api/du-toan-chi-phi/b2/dong': DRAFT,
    });
    render(<CostProjectPage projectId="p1" tab="du-toan" />);
    expect((await screen.findByRole('button', { name: /Lập dự toán/ })).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Mở' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dự toán phiên bản 0' });
    expect(within(within(dialog).getByRole('table', { name: 'Dòng dự toán' })).getByText('1.1')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sửa dòng' }));
    const editor = within(dialog).getByRole('table', { name: 'Sửa dòng dự toán' });
    fireEvent.click(within(editor).getByRole('button', { name: 'Xóa dòng 1' }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Thêm dòng/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu dòng' }));
    expect(await within(dialog).findByText(/Dòng 2: chưa chọn khoản mục/)).toBeTruthy();
    expect(s.calls.some((c) => c.method === 'PUT')).toBe(false);
    await waitFor(() => expect(within(dialog).getAllByRole('option', { name: 'TP Thầu phụ' }).length).toBe(2));
    fireEvent.change(within(dialog).getByLabelText('Khoản mục dòng 2'), { target: { value: 'k-tp' } });
    fireEvent.change(within(dialog).getByLabelText('Hạng mục dòng 2'), { target: { value: 'w2' } });
    fireEvent.change(within(dialog).getByLabelText('Số tiền dòng 2'), { target: { value: '5.000.000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu dòng' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'PUT' && c.url === '/api/du-toan-chi-phi/b2/dong')).toBe(true));
    const body = jsonOf(s.calls.find((c) => c.method === 'PUT')!.body) as { dong: Record<string, unknown>[] };
    expect(body.dong).toEqual([
      { hangMucId: null, khoanMucId: 'k-cpc', soTien: '10000000', ghiChu: null, dongBoqKey: 'bk1', khoiLuong: '100.0000', donGiaNoiBo: '100000' },
      { hangMucId: 'w2', khoanMucId: 'k-tp', soTien: '5000000', ghiChu: null, dongBoqKey: null, khoiLuong: null, donGiaNoiBo: null },
    ]);
  });

  it('nhập Excel: đọc thử báo lỗi theo dòng thì không cho ghi; tệp hợp lệ thì ghi với ?ghi=1 (thêm vào gửi ?them=1)', async () => {
    let attempt = 0;
    const s = server(DIRECTOR, {
      '/api/du-an/p1/chi-phi/du-toan': { ...BUDGETS_EMPTY, phienBan: [header(DRAFT)] }, '/api/du-toan-chi-phi/b2': DRAFT,
      'POST /api/du-toan-chi-phi/b2/nhap-excel': (_i: unknown, url: string) => {
        attempt += 1;
        if (attempt === 1) return { status: 201, body: { trangTinh: 'Dự toán', soDongDoc: 2, soDongHopLe: 1, tongSoTien: '1000', loi: ['Dòng 3: không có khoản mục đang dùng mang mã "XX".'], daGhi: false } };
        return { status: 201, body: { trangTinh: 'Dự toán', soDongDoc: 2, soDongHopLe: 2, tongSoTien: '3000', loi: [], daGhi: url.includes('ghi=1') } };
      },
    });
    render(<CostProjectPage projectId="p1" tab="du-toan" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dự toán phiên bản 0' });
    fireEvent.click(within(dialog).getByRole('button', { name: /Nhập Excel/ }));
    const file = new File(['gia-lap'], 'du-toan-gia-lap.xlsx');
    fireEvent.change(within(dialog).getByLabelText('Tệp Excel dự toán'), { target: { files: [file] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đọc thử' }));
    expect(await within(dialog).findByText(/mang mã "XX"/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Ghi vào dự toán' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Thêm vào/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đọc thử' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Ghi vào dự toán' }).hasAttribute('disabled')).toBe(false));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi vào dự toán' }));
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/du-toan-chi-phi/b2/nhap-excel?ghi=1&them=1')).toBe(true));
    expect(s.calls.filter((c) => c.url.includes('nhap-excel'))[0].url).toBe('/api/du-toan-chi-phi/b2/nhap-excel');
  });

  it('khởi tạo từ BOQ: chỉ liệt kê hợp đồng nhận thầu; tỷ lệ % gửi phần vạn; bản đã có dòng thì chọn thay hay thêm', async () => {
    const s = server(DIRECTOR, {
      '/api/du-an/p1/chi-phi/du-toan': { ...BUDGETS_EMPTY, phienBan: [header(DRAFT)] }, '/api/du-toan-chi-phi/b2': DRAFT,
      '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01', title: 'Thi công cầu (giả lập)', direction: 'NHAN_THAU' }, { id: 'c2', number: 'HĐTP-GL', title: null, direction: 'GIAO_THAU' }],
      'POST /api/du-toan-chi-phi/b2/khoi-tao-tu-boq': DRAFT,
    });
    render(<CostProjectPage projectId="p1" tab="du-toan" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dự toán phiên bản 0' });
    fireEvent.click(within(dialog).getByRole('button', { name: /Khởi tạo từ BOQ/ }));
    await waitFor(() => expect(within(dialog).getByRole('option', { name: /HĐ-GL-01/ })).toBeTruthy());
    expect(within(dialog).queryByRole('option', { name: /HĐTP-GL/ })).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/Hợp đồng nhận thầu/), { target: { value: 'c1' } });
    fireEvent.change(within(dialog).getByLabelText(/Tỷ lệ chi phí/), { target: { value: '150' } });
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'TP Thầu phụ' })).toBeTruthy());
    fireEvent.change(within(dialog).getByLabelText(/Khoản mục cho các dòng/), { target: { value: 'k-tp' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Khởi tạo' }));
    expect(await within(dialog).findByText(/Tỷ lệ phải từ 0,01% đến 100%/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/Tỷ lệ chi phí/), { target: { value: '72,5' } });
    fireEvent.change(within(dialog).getByLabelText(/Các dòng đang có/), { target: { value: 'THEM' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Khởi tạo' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url.endsWith('/khoi-tao-tu-boq'))).toBe(true));
    expect(jsonOf(s.calls.find((c) => c.url.endsWith('/khoi-tao-tu-boq'))!.body)).toEqual({ hopDongId: 'c1', tyLePhanVan: 7250, khoanMucId: 'k-tp', cheDo: 'THEM' });
  });

  it('bản đã duyệt mở ra chỉ xem dòng, không có nút sửa, nhập, khởi tạo, hủy', async () => {
    const approved = { ...DRAFT, trangThai: 'DA_DUYET', dangHieuLuc: true };
    server(DIRECTOR, { '/api/du-an/p1/chi-phi/du-toan': { ...BUDGETS_EMPTY, phienBan: [header(approved)] }, '/api/du-toan-chi-phi/b2': approved });
    render(<CostProjectPage projectId="p1" tab="du-toan" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dự toán phiên bản 0' });
    expect(within(dialog).getByRole('table', { name: 'Dòng dự toán' })).toBeTruthy();
    for (const name of ['Sửa dòng', /Nhập Excel/, /Khởi tạo từ BOQ/, 'Hủy phiên bản']) expect(within(dialog).queryByRole('button', { name })).toBeNull();
  });
});

describe('M12-7d: so tiến độ – chi phí theo hạng mục (giao diện)', () => {
  const COMPARE = {
    ngay: '2026-11-28T00:00:00.000Z', duocXemSoTien: true, banTienDo: { id: 's1', ten: 'Tiến độ giả lập', soVoi: 'BASELINE' },
    toanDuAn: { tienDoThucTePhanVan: 3000, tienDoKeHoachPhanVan: 10_000, chiPhiThucHienPhanVan: 8429, muc: 'DO' },
    hangMuc: [
      { hangMucId: 'w0', ma: 'C', ten: 'Cầu (giả lập)', cap: 1, soCongViec: 2, tienDoThucTePhanVan: 3000, tienDoKeHoachPhanVan: 10_000, chiPhiThucHienPhanVan: 8000, ngoaiDuToan: false, muc: 'DO' },
      { hangMucId: 'w1', ma: 'T1', ten: 'Trụ T1 (giả lập)', cap: 2, soCongViec: 1, tienDoThucTePhanVan: 4000, tienDoKeHoachPhanVan: 10_000, chiPhiThucHienPhanVan: null, ngoaiDuToan: false, muc: null },
    ],
    ghiChu: 'Chỉ để so cạnh nhau, phần mềm không kết luận.',
  };

  it('hiện % tiến độ cạnh % chi phí theo cây hạng mục, liên kết sang bản tiến độ; người không được xem chi phí thấy "không được xem"', async () => {
    const s = server(ACCOUNTANT, { '/api/du-an/p1/chi-phi/so-tien-do': COMPARE });
    const view = render(<CostProjectPage projectId="p1" tab="du-toan-thuc-te" />);
    const table = await screen.findByRole('table', { name: 'So tiến độ – chi phí theo hạng mục' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(within(rows[0]).getByText('C Cầu (giả lập)')).toBeTruthy();
    expect(within(rows[0]).getByText('30%')).toBeTruthy();
    expect(within(rows[0]).getByText('80%')).toBeTruthy();
    expect(within(rows[0]).getByText('Vượt')).toBeTruthy();
    expect(within(rows[1]).getByText('· T1 Trụ T1 (giả lập)')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Tiến độ giả lập' }).getAttribute('href')).toBe('#/du-an/p1/tien-do/s1');
    expect(s.calls.some((c) => c.url.startsWith('/api/du-an/p1/chi-phi/so-tien-do?ngay='))).toBe(true);
    view.unmount();
    vi.unstubAllGlobals();
    server(CHIEF, { '/api/du-an/p1/chi-phi/so-tien-do': { ...COMPARE, duocXemSoTien: false, toanDuAn: { ...COMPARE.toanDuAn, chiPhiThucHienPhanVan: null, muc: null }, hangMuc: COMPARE.hangMuc.map((h) => ({ ...h, chiPhiThucHienPhanVan: null, muc: null })) } });
    render(<CostProjectPage projectId="p1" tab="du-toan-thuc-te" />);
    const hidden = await screen.findByRole('table', { name: 'So tiến độ – chi phí theo hạng mục' });
    expect(within(hidden).getAllByText('không được xem')).toHaveLength(2);
    expect(within(hidden).getByText('40%')).toBeTruthy();
  });
});
