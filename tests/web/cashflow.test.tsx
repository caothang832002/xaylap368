// M5-3 (docs/44 mục 5): màn hình dòng tiền — bảng ba mốc, nghĩa vụ lập hóa đơn và sổ hóa đơn, sổ thu chi và phân bổ, công nợ và
// tuổi nợ, phân bổ thu hộ liên danh, dự báo dòng tiền, xuất nhập Excel. Giao diện không tự tính tiền; quyền do máy chủ quyết định.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { agingLabel, agingTone, EMPTY_CASH_FORM, EMPTY_INVOICE_FORM, mergeAllocation, toCashPayload, toInvoicePayload, type CashEntry, type Debt, type Forecast, type Invoice, type JvOverview, type Obligation, type Summary } from '../../app/web/src/cashflow/model';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { CashflowProjectPage, CashTab, DebtTab, ForecastTab, InvoicesTab, JvTab, SummaryTab } from '../../app/web/src/pages/CashflowPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const ACCOUNTANT = role('KE_TOAN', ['DONG_TIEN_XEM', 'DONG_TIEN_SUA']);
const CHIEF_ACCOUNTANT = role('KE_TOAN_TRUONG', ['DONG_TIEN_XEM', 'DONG_TIEN_SUA', 'NGHIA_VU_HOA_DON_MIEN', 'LIEN_DANH_PHAN_BO_DUYET']);
const DIRECTOR = role('GIAM_DOC_DU_AN', ['DONG_TIEN_XEM']);
const CHIEF = role('CHI_HUY_TRUONG', []);
const CONTRACT = { id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' as const };
const SUB = { id: 'c2', number: 'HĐTP-GL-01', direction: 'GIAO_THAU' as const };
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const kpi = (name: string) => screen.getByText(name, { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;

const SUMMARY: Summary = {
  chieu: 'THU', daNghiemThu: '260000000',
  nghiaVuHoaDon: { soChoLap: 1, giaTriChoLap: '60000000', soQuaHan: 1, soMien: 0 },
  hoaDon: { soHoaDon: 1, truocThue: '163636364', thue: '16363636', tong: '180000000' },
  thuChi: { soLan: 2, tong: '135000000', daPhanBo: '130000000', chuaPhanBo: '5000000' },
  kyThanhToan: [
    { id: 'ky1', periodNo: 1, status: 'DA_GUI', giaTri: '200000000', daThuChi: '130000000', conLai: '70000000' },
    { id: 'ky2', periodNo: 2, status: 'NHAP', giaTri: null, daThuChi: '0', conLai: null },
  ],
};
const OBLIGATIONS: Obligation[] = [
  { id: 'nv1', amount: '200000000', arisenDate: '2026-09-20T00:00:00.000Z', dueDate: '2026-09-20T00:00:00.000Z', ruleCode: 'PL-10-HAN-LAP-HOA-DON', ruleVersion: 1, trangThai: 'DA_LAP', exemptReason: null, soHoaDon: 1, daLapSauThue: '180000000', quaHan: false, soNgayQuaHan: null, bienBan: { id: 'bb1', so: 'BB-GL-01', phienBan: 1 }, canhBao: [] },
  { id: 'nv2', amount: '60000000', arisenDate: '2026-10-12T00:00:00.000Z', dueDate: '2026-10-12T00:00:00.000Z', ruleCode: 'PL-10-HAN-LAP-HOA-DON', ruleVersion: 1, trangThai: 'CHO_LAP', exemptReason: null, soHoaDon: 0, daLapSauThue: '0', quaHan: true, soNgayQuaHan: 46, bienBan: { id: 'bb2', so: 'BB-GL-02', phienBan: 2 }, canhBao: ['Đã quá hạn lập hóa đơn 46 ngày'] },
  { id: 'nv3', amount: '5000000', arisenDate: '2026-10-20T00:00:00.000Z', dueDate: null, ruleCode: null, ruleVersion: null, trangThai: 'MIEN', exemptReason: 'Gộp hóa đơn đợt sau (giả lập)', soHoaDon: 0, daLapSauThue: '0', quaHan: false, soNgayQuaHan: null, bienBan: null, canhBao: [] },
];
const INVOICES: Invoice[] = [
  { id: 'hd1', kind: 'GOC', number: '0000001', series: '1C26TGL', date: '2026-09-25T00:00:00.000Z', amountBeforeTax: '181818182', vatRateBp: 1000, vatAmount: '18181818', totalAmount: '200000000', paymentPeriodId: 'ky1', obligationId: 'nv1', originalInvoiceId: null, note: null, cancelReason: null, trangThai: 'HIEU_LUC', giaTriHieuLuc: { truocThue: '163636364', thue: '16363636', tong: '180000000' }, daPhanBo: '80000000', conLai: '100000000' },
  { id: 'hd2', kind: 'DIEU_CHINH', number: '0000003', series: '1C26TGL', date: '2026-10-02T00:00:00.000Z', amountBeforeTax: '-18181818', vatRateBp: 1000, vatAmount: '-1818182', totalAmount: '-20000000', paymentPeriodId: 'ky1', obligationId: 'nv1', originalInvoiceId: 'hd1', note: null, cancelReason: null, trangThai: 'HIEU_LUC' },
  { id: 'hd3', kind: 'GOC', number: '0000002', series: '1C26TGL', date: '2026-09-20T00:00:00.000Z', amountBeforeTax: '1000000', vatRateBp: null, vatAmount: '0', totalAmount: '1000000', paymentPeriodId: null, obligationId: null, originalInvoiceId: null, note: null, cancelReason: 'Nhập nhầm', trangThai: 'DA_HUY', giaTriHieuLuc: { truocThue: '0', thue: '0', tong: '0' }, daPhanBo: '0', conLai: '0' },
];
const ENTRIES: CashEntry[] = [
  { id: 't1', direction: 'THU', date: '2026-10-05T00:00:00.000Z', amount: '80000000', documentRef: 'BC giả lập 01', note: null, cancelReason: null, trangThai: 'HIEU_LUC', daPhanBo: '80000000', chuaPhanBo: '0', allocations: [{ id: 'a1', invoiceId: 'hd1', paymentPeriodId: null, amount: '80000000' }] },
  { id: 't2', direction: 'THU', date: '2026-10-20T00:00:00.000Z', amount: '55000000', documentRef: 'BC giả lập 02', note: 'Đợt 2', cancelReason: null, trangThai: 'HIEU_LUC', daPhanBo: '50000000', chuaPhanBo: '5000000', allocations: [{ id: 'a2', invoiceId: null, paymentPeriodId: 'ky1', amount: '50000000' }] },
  { id: 't3', direction: 'THU', date: '2026-10-21T00:00:00.000Z', amount: '1000', documentRef: 'BC giả lập 03', note: null, cancelReason: 'Ghi nhầm', trangThai: 'DA_HUY', daPhanBo: '0', chuaPhanBo: '0', allocations: [] },
];
const DEBT: Debt = {
  loaiCongNo: 'PHAI_THU', doiTac: 'Ban quản lý dự án giả lập', laLienDanh: true, soNgayThanhToan: 30, nguonSoNgayThanhToan: 'MAC_DINH',
  khoan: [
    { loai: 'KY', id: 'ky1', nhan: 'Kỳ thanh toán 1 (gửi hồ sơ 05/10/2026)', giaTri: '300000000', dieuChinhHoaDon: '-20000000', daThuChi: '100000001', conLai: '179999999', conLai368: '59999999', hanThanhToan: '2026-11-04T00:00:00.000Z', nguonHan: 'MAC_DINH', nhomTuoi: '31-60', soNgayQuaHan: 41 },
    { loai: 'HOA_DON', id: 'hd9', nhan: 'Hóa đơn 1C26TGL số 0000013 ngày 01/11/2026 (chưa gắn kỳ)', giaTri: '9900000', dieuChinhHoaDon: '-1100000', daThuChi: '9900000', conLai: '0', conLai368: '0', hanThanhToan: '2026-12-01T00:00:00.000Z', nguonHan: 'MAC_DINH', nhomTuoi: 'DA_TRA_DU', soNgayQuaHan: null },
  ],
  tong: { giaTri: '289900000', daThuChi: '109900001', conLai: '179999999', quaHan: '179999999', thuTruocChuaPhanBo: '5000000', congNoRong: '174999999' },
  phan368: { conLai: '59999999', quaHan: '59999999', thuTruocChuaPhanBo: '2000000', congNoRong: '57999999' },
  tuoiNo: [
    { nhom: 'CHUA_CO_HAN', soKhoan: 0, conLai: '0', conLai368: '0' },
    { nhom: 'CHUA_DEN_HAN', soKhoan: 0, conLai: '0', conLai368: '0' },
    { nhom: '0-30', soKhoan: 0, conLai: '0', conLai368: '0' },
    { nhom: '31-60', soKhoan: 1, conLai: '179999999', conLai368: '59999999' },
    { nhom: '61-90', soKhoan: 0, conLai: '0', conLai368: '0' },
    { nhom: 'TREN_90', soKhoan: 0, conLai: '0', conLai368: '0' },
  ],
  canhBao: ['Có hóa đơn chưa gắn kỳ thanh toán: đang tính là khoản nợ riêng.'],
};
const JV: JvOverview = {
  phanBo: [
    { id: 'pb1', cashEntryId: 't1', amount: '100000001', status: 'DA_DUYET', cachChia: 'theo phần việc của kỳ', note: null, decisionNote: null, createdAt: '2026-10-21T00:00:00.000Z', tongPhanBo: '100000001',
      dong: [{ id: 'd1', thanhVienId: 'tv1', thanhVien: 'Công ty đứng đầu giả lập', la368: false, soTien: '66666668', daChuyenNgay: null, chungTuChuyen: null }, { id: 'd2', thanhVienId: 'tv2', thanhVien: 'Xây lắp 368', la368: true, soTien: '33333333', daChuyenNgay: null, chungTuChuyen: null }] },
    { id: 'pb2', cashEntryId: 't2', amount: '55000000', status: 'CHO_DUYET', cachChia: 'theo giá trị phần việc của thành viên trong hợp đồng', note: 'Đợt 2 (giả lập)', decisionNote: null, createdAt: '2026-10-22T00:00:00.000Z', tongPhanBo: '55000000',
      dong: [{ id: 'd3', thanhVienId: 'tv1', thanhVien: 'Công ty đứng đầu giả lập', la368: false, soTien: '33000000', daChuyenNgay: null, chungTuChuyen: null }, { id: 'd4', thanhVienId: 'tv2', thanhVien: 'Xây lắp 368', la368: true, soTien: '22000000', daChuyenNgay: null, chungTuChuyen: null }] },
  ],
  theoThanhVien: [
    { thanhVienId: 'tv1', thanhVien: 'Công ty đứng đầu giả lập', vaiTro: 'DUNG_DAU', la368: false, duocChia: '66666668', daChuyen: '0', conPhaiChuyen: '66666668' },
    { thanhVienId: 'tv2', thanhVien: 'Xây lắp 368', vaiTro: 'THANH_VIEN', la368: true, duocChia: '33333333', daChuyen: '0', conPhaiChuyen: '0' },
  ],
  tong: { daDuyet: '100000001', phan368: '33333333', conPhaiChuyenThanhVienKhac: '66666668', choDuyet: '55000000' },
};
const FORECAST: Forecast = {
  tuNgay: '2026-11-27T00:00:00.000Z', soNgay: 90, quaHan: { thu: '120000000', chi: '0' },
  khoang: [
    { tuNgay: '2026-11-27T00:00:00.000Z', denNgay: '2026-12-03T00:00:00.000Z', thu: '13000000', chi: '0', rong: '13000000', luyKe: '13000000' },
    { tuNgay: '2026-12-04T00:00:00.000Z', denNgay: '2026-12-10T00:00:00.000Z', thu: '0', chi: '54000000', rong: '-54000000', luyKe: '-41000000' },
    { tuNgay: '2026-12-11T00:00:00.000Z', denNgay: '2026-12-17T00:00:00.000Z', thu: '0', chi: '0', rong: '0', luyKe: '-41000000' },
  ],
  trongKy: { thu: '13000000', chi: '54000000', rong: '-41000000' }, sauKy: { thu: '7000000', chi: '0' }, chuaCoHan: { thu: '3000000', chi: '0' },
  khoanLon: [{ loai: 'CHI', hanThanhToan: '2026-12-09T00:00:00.000Z', soTien: '54000000', hopDong: 'HĐTP-GL-01', khoan: 'Hóa đơn 1C26TTP số 0000777 (chưa gắn kỳ)' }],
  ghiChu: 'Dự báo theo hạn thanh toán; khoản phải thu chỉ tính phần của 368.',
};

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M5-3: hàm thuần, đường dẫn, menu', () => {
  it('form hóa đơn → dữ liệu gửi máy chủ: tiền là chuỗi số nguyên đồng; tiền thuế bỏ trống thì không gửi để máy chủ tính; hóa đơn điều chỉnh cho số âm', () => {
    const form = { ...EMPTY_INVOICE_FORM, kyHieu: ' 1C26TGL ', so: '0000001', ngay: '2026-09-25', truocThue: '181.818.182', thueSuat: '10', nghiaVuId: 'nv1', kyThanhToanId: 'ky1' };
    expect(toInvoicePayload(form)).toEqual({ loai: 'GOC', kyHieu: '1C26TGL', so: '0000001', ngay: '2026-09-25', giaTriTruocThue: '181818182', thueSuatPhanVan: 1000, ghiChu: null, nghiaVuId: 'nv1', kyThanhToanId: 'ky1' });
    expect(toInvoicePayload({ ...form, thueSuat: '', thue: '18.181.818', nghiaVuId: '', kyThanhToanId: '' })).toEqual({ loai: 'GOC', kyHieu: '1C26TGL', so: '0000001', ngay: '2026-09-25', giaTriTruocThue: '181818182', thueSuatPhanVan: null, thue: '18181818', ghiChu: null });
    // Hóa đơn điều chỉnh: nhận số âm, phải chọn hóa đơn gốc, không gửi nghĩa vụ và kỳ (theo hóa đơn gốc).
    expect(toInvoicePayload({ ...form, loai: 'DIEU_CHINH', truocThue: '-18.181.818', thueSuat: '7,5', hoaDonGocId: 'hd1', ghiChu: 'Giảm khối lượng' })).toEqual({ loai: 'DIEU_CHINH', kyHieu: '1C26TGL', so: '0000001', ngay: '2026-09-25', giaTriTruocThue: '-18181818', thueSuatPhanVan: 750, ghiChu: 'Giảm khối lượng', hoaDonGocId: 'hd1' });
    expect(toInvoicePayload({ ...form, truocThue: '123456789012345678901' }).giaTriTruocThue).toBe('123456789012345678901'); // không qua số thực
    expect(() => toInvoicePayload({ ...form, so: ' ' })).toThrow('Cần ghi ký hiệu và số hóa đơn.');
    expect(() => toInvoicePayload({ ...form, ngay: '' })).toThrow('Cần chọn ngày hóa đơn.');
    expect(() => toInvoicePayload({ ...form, truocThue: '-5' })).toThrow(/Giá trị trước thuế phải là số nguyên đồng không âm/);
    expect(() => toInvoicePayload({ ...form, truocThue: '1,5' })).toThrow(/số nguyên đồng/);
    expect(() => toInvoicePayload({ ...form, truocThue: '0' })).toThrow('Giá trị trước thuế phải lớn hơn 0.');
    expect(() => toInvoicePayload({ ...form, loai: 'DIEU_CHINH', truocThue: '', hoaDonGocId: 'hd1' })).toThrow(/phải khác 0/);
    expect(() => toInvoicePayload({ ...form, loai: 'THAY_THE' })).toThrow('Hóa đơn điều chỉnh, thay thế phải chọn hóa đơn gốc.');
    expect(() => toInvoicePayload({ ...form, thueSuat: '120' })).toThrow(/Thuế suất phải là số phần trăm/);
  });

  it('form thu chi và phân bổ: chọn đích mà bỏ trống số phân bổ thì phân bổ cả số tiền; phân bổ thêm giữ các phân bổ đang có', () => {
    const form = { ...EMPTY_CASH_FORM, ngay: '2026-10-05', soTien: '80.000.000', chungTu: ' BC giả lập 01 ' };
    expect(toCashPayload(form)).toEqual({ ngay: '2026-10-05', soTien: '80000000', chungTu: 'BC giả lập 01', ghiChu: null });
    expect(toCashPayload({ ...form, dich: 'hd:hd1' }).phanBo).toEqual([{ hoaDonId: 'hd1', soTien: '80000000' }]);
    expect(toCashPayload({ ...form, dich: 'ky:ky1', soTienPhanBo: '50.000.000', ghiChu: 'Đợt 1' })).toEqual({ ngay: '2026-10-05', soTien: '80000000', chungTu: 'BC giả lập 01', ghiChu: 'Đợt 1', phanBo: [{ kyThanhToanId: 'ky1', soTien: '50000000' }] });
    expect(() => toCashPayload({ ...form, soTien: '' })).toThrow('Số tiền phải lớn hơn 0.');
    expect(() => toCashPayload({ ...form, soTien: '80000000,5' })).toThrow(/số nguyên đồng/);
    expect(() => toCashPayload({ ...form, chungTu: '' })).toThrow('Cần ghi số chứng từ.');
    expect(() => toCashPayload({ ...form, ngay: '' })).toThrow('Cần chọn ngày thu chi.');
    expect(() => toCashPayload({ ...form, dich: 'ky:ky1', soTienPhanBo: '0' })).toThrow('Số tiền phân bổ phải lớn hơn 0.');
    expect(mergeAllocation(ENTRIES[1], 'hd:hd1', '5.000.000')).toEqual([{ kyThanhToanId: 'ky1', soTien: '50000000' }, { hoaDonId: 'hd1', soTien: '5000000' }]);
    expect(mergeAllocation(ENTRIES[1], 'ky:ky1', '55000000')).toEqual([{ kyThanhToanId: 'ky1', soTien: '55000000' }]); // cùng đích: thay số
    expect(() => mergeAllocation(ENTRIES[1], '', '1')).toThrow('Cần chọn hóa đơn hoặc kỳ thanh toán để phân bổ.');
  });

  it('nhãn tuổi nợ theo mã của máy chủ (mốc là cấu hình); đường dẫn và mục menu Dòng tiền', () => {
    expect(['CHUA_CO_HAN', 'CHUA_DEN_HAN', '0-30', '31-60', '16-45', 'TREN_90', 'DA_TRA_DU'].map(agingLabel)).toEqual(['Chưa có hạn', 'Chưa đến hạn', 'Quá hạn 0–30 ngày', 'Quá hạn 31–60 ngày', 'Quá hạn 16–45 ngày', 'Quá hạn trên 90 ngày', 'Đã đủ']);
    expect(['CHUA_DEN_HAN', '0-30', '31-60', 'TREN_90', 'CHUA_CO_HAN'].map(agingTone)).toEqual(['dat', 'cho', 'loi', 'loi', 'nhap']);
    expect(parseRoute('#/du-an/p1/dong-tien')).toEqual({ page: 'dong-tien-du-an', id: 'p1', tab: 'tong-hop', contractId: null });
    expect(parseRoute('#/du-an/p1/dong-tien/cong-no/c1')).toEqual({ page: 'dong-tien-du-an', id: 'p1', tab: 'cong-no', contractId: 'c1' });
    expect(parseRoute('#/du-an/p1/dong-tien/khong-co')).toMatchObject({ tab: 'tong-hop' });
    expect(projectOfRoute(parseRoute('#/du-an/p1/dong-tien/du-bao'))).toBe('p1');
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'dong-tien')!;
    expect(item.soon).toBeUndefined();
    expect(item.path('p1')).toBe('du-an/p1/dong-tien');
    const labels = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.label));
    expect(labels(DIRECTOR)).toContain('Dòng tiền');
    expect(labels(CHIEF)).not.toContain('Dòng tiền'); // docs/44 mục 4: chỉ huy trưởng không thấy công nợ
  });
});

describe('M5-3: trang dòng tiền của dự án', () => {
  it('chọn hợp đồng và thẻ theo đường dẫn; đổi hợp đồng giữ nguyên thẻ; thẻ Dự báo là của cả dự án', async () => {
    mockServer({ '/api/toi': DIRECTOR, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu giả lập' }, '/api/du-an/p1/hop-dong': [CONTRACT, SUB], '/api/hop-dong/c1/dong-tien/tong-hop': SUMMARY, '/api/hop-dong/c2/cong-no': { ...DEBT, loaiCongNo: 'PHAI_TRA', laLienDanh: false }, '/api/du-an/p1/dong-tien/du-bao': FORECAST });
    const view = render(<CashflowProjectPage projectId="p1" tab="tong-hop" contractId={null} />);
    expect(await screen.findByRole('heading', { name: 'Dòng tiền — Cầu giả lập' })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Các phần của dòng tiền' });
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual(['Ba mốc', 'Hóa đơn', 'Thu chi', 'Công nợ', 'Liên danh', 'Dự báo']);
    await screen.findByText('Đã nghiệm thu', { selector: '.ui-so-lieu-nhan' });
    expect(within(tabs).getByRole('link', { name: 'Công nợ' })).toHaveAttribute('href', '#/du-an/p1/dong-tien/cong-no/c1');
    fireEvent.change(screen.getByLabelText('Hợp đồng'), { target: { value: 'c2' } });
    expect(window.location.hash).toBe('#/du-an/p1/dong-tien/tong-hop/c2');
    view.rerender(<CashflowProjectPage projectId="p1" tab="cong-no" contractId="c2" />);
    expect(await screen.findByText('Còn phải trả', { selector: '.ui-so-lieu-nhan' })).toBeInTheDocument();
    view.rerender(<CashflowProjectPage projectId="p1" tab="du-bao" contractId="c2" />);
    expect(await screen.findByRole('table', { name: 'Dự báo dòng tiền theo tuần' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Hợp đồng')).toBeNull();
  });

  it('bảng ba mốc: đã nghiệm thu – đã xuất hóa đơn – đã thu tiền; nhắc giá trị nghiệm thu chưa lập hóa đơn; từng kỳ còn lại bao nhiêu', async () => {
    mockServer({ '/api/toi': DIRECTOR, '/api/hop-dong/c1/dong-tien/tong-hop': SUMMARY });
    render(<SummaryTab contract={CONTRACT} projectId="p1" />);
    await screen.findByRole('table', { name: 'Các kỳ thanh toán: giá trị, đã thu chi, còn lại' });
    expect(kpi('Đã nghiệm thu')).toHaveTextContent('260.000.000 đ');
    expect(kpi('Đã xuất hóa đơn')).toHaveTextContent('180.000.000 đ');
    expect(kpi('Đã xuất hóa đơn')).toHaveTextContent('1 hóa đơn còn hiệu lực, gồm thuế 16.363.636 đ');
    expect(kpi('Đã thu tiền')).toHaveTextContent('135.000.000 đ');
    expect(kpi('Thu trước chưa phân bổ')).toHaveTextContent('5.000.000 đ');
    expect(kpi('Thu trước chưa phân bổ')).toHaveClass('ui-so-lieu-cho');
    const notice = screen.getByText(/Còn 1 giá trị nghiệm thu chưa lập hóa đơn/);
    expect(notice).toHaveTextContent('60.000.000 đ');
    expect(notice).toHaveTextContent('trong đó 1 đã quá hạn lập');
    expect(notice).toHaveTextContent('không chờ thu tiền');
    expect(within(notice).getByRole('link', { name: 'Xem nghĩa vụ lập hóa đơn' })).toHaveAttribute('href', '#/du-an/p1/dong-tien/hoa-don/c1');
    const table = screen.getByRole('table', { name: 'Các kỳ thanh toán: giá trị, đã thu chi, còn lại' });
    expect(within(table).getByText('70.000.000')).toHaveClass('num');
    expect(within(table).getByText('chưa trình duyệt')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Kỳ 1' })).toHaveAttribute('href', '#/thanh-toan/ky1');
    // Giám đốc dự án chỉ xem: được xuất Excel, không có phần nhập.
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeInTheDocument();
    expect(screen.getByText(/không gửi ra ngoài/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Nhập hóa đơn, thu chi từ Excel')).toBeNull());
  });

  it('nhập Excel: đọc thử trước, có lỗi thì không cho ghi; đọc thử sạch mới hiện nút ghi vào sổ', async () => {
    const preview = { tep: 'so-gia-lap.xlsx', loi: [], daGhi: false, tom: { hoaDonMoi: 2, hoaDonDaCo: 1, thuChiMoi: 1, thuChiDaCo: 0 } };
    let broken = true;
    const { calls } = mockServer({
      '/api/toi': ACCOUNTANT, '/api/hop-dong/c1/dong-tien/tong-hop': SUMMARY,
      'POST /api/hop-dong/c1/dong-tien/nhap-excel?ghi=1': { ...preview, daGhi: true, daGhiHoaDon: 2, daGhiThuChi: 1, canhBao: [] },
      'POST /api/hop-dong/c1/dong-tien/nhap-excel': () => ({ body: broken ? { ...preview, loi: ['Trang "Hoa don" dòng 5: thiếu số hóa đơn.'] } : preview }),
    });
    render(<SummaryTab contract={CONTRACT} projectId="p1" />);
    fireEvent.click(await screen.findByText('Nhập hóa đơn, thu chi từ Excel'));
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa chọn tệp Excel.');
    fireEvent.change(screen.getByLabelText('Tệp Excel (.xlsx)'), { target: { files: [new File(['x'], 'so-gia-lap.xlsx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử' }));
    expect(await screen.findByText('Trang "Hoa don" dòng 5: thiếu số hóa đơn.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ghi vào sổ' })).toBeNull();
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử' }));
    expect(await screen.findByText(/2 hóa đơn mới, 1 lần thu chi mới; bỏ qua 1 hóa đơn và 0 lần thu chi đã có trên sổ/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ghi vào sổ' }));
    expect(await screen.findByText('Đã ghi 2 hóa đơn và 1 lần thu chi từ tệp so-gia-lap.xlsx.')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/hop-dong/c1/dong-tien/nhap-excel', '/api/hop-dong/c1/dong-tien/nhap-excel', '/api/hop-dong/c1/dong-tien/nhap-excel?ghi=1']);
    expect(calls.find((c) => c.method === 'POST')!.body).toBeInstanceOf(FormData);
  });
});

describe('M5-3: hóa đơn và thu chi', () => {
  const routes = { '/api/hop-dong/c1/nghia-vu-hoa-don': OBLIGATIONS, '/api/hop-dong/c1/hoa-don': INVOICES, '/api/hop-dong/c1/thu-chi': ENTRIES, '/api/hop-dong/c1/dong-tien/tong-hop': SUMMARY };

  it('PL-10 (TC-PL-008, màn hình): nghĩa vụ lập hóa đơn hiện dù chưa thu tiền; quá hạn tô đỏ và chỉ là cảnh báo; chỉ kế toán trưởng thấy nút miễn', async () => {
    const { calls } = mockServer({ ...routes, '/api/toi': CHIEF_ACCOUNTANT, 'POST /api/nghia-vu-hoa-don/nv2/mien': { ...OBLIGATIONS[1], trangThai: 'MIEN' }, 'POST /api/nghia-vu-hoa-don/nv3/bo-mien': OBLIGATIONS[2] });
    const view = render(<InvoicesTab contract={CONTRACT} projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Nghĩa vụ lập hóa đơn' });
    expect(screen.getByText(/dù chưa thu tiền. Quá hạn chỉ cảnh báo/)).toBeInTheDocument();
    const overdue = within(table).getByText('Quá hạn 46 ngày');
    expect(overdue).toHaveClass('ui-nhan-loi');
    expect(overdue.closest('tr')).toHaveClass('ui-dong-loi');
    expect(within(overdue.closest('tr')!).getByRole('link', { name: 'BB-GL-02 (phiên bản 2)' })).toHaveAttribute('href', '#/nghiem-thu/bb2');
    expect(within(table).getByText('Đã lập')).toHaveClass('ui-nhan-dat');
    expect(within(table).getByText('180.000.000')).toHaveClass('num');
    expect(within(table).getByText('chưa có quy tắc')).toBeInTheDocument();
    expect(within(table).getByText('Gộp hóa đơn đợt sau (giả lập)')).toBeInTheDocument();
    // Miễn phải ghi lý do; bỏ trống thì không gửi.
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('');
    fireEvent.click(await within(table).findByRole('button', { name: 'Ghi miễn' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần ghi lý do.');
    prompt.mockReturnValue('Chủ đầu tư đề nghị gộp (giả lập)');
    fireEvent.click(within(table).getByRole('button', { name: 'Ghi miễn' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/nghia-vu-hoa-don/nv2/mien')).toBe(true));
    expect(jsonOf(calls.find((c) => c.url === '/api/nghia-vu-hoa-don/nv2/mien')!.body)).toEqual({ lyDo: 'Chủ đầu tư đề nghị gộp (giả lập)' });
    expect(within(table).getByRole('button', { name: 'Bỏ miễn' })).toBeInTheDocument();
    view.unmount();
    mockServer({ ...routes, '/api/toi': ACCOUNTANT });
    render(<InvoicesTab contract={CONTRACT} projectId="p1" />);
    const again = await screen.findByRole('table', { name: 'Nghĩa vụ lập hóa đơn' });
    await waitFor(() => expect(within(again).queryByRole('button', { name: 'Ghi miễn' })).toBeNull());
  });

  it('sổ hóa đơn và lập hóa đơn: hiện giá trị còn hiệu lực sau điều chỉnh; gửi đúng dữ liệu; cảnh báo của máy chủ (lập sau hạn) hiện lại; hủy phải có lý do', async () => {
    const { calls } = mockServer({ ...routes, '/api/toi': ACCOUNTANT, 'POST /api/hop-dong/c1/hoa-don': { id: 'hd9', canhBao: ['Hóa đơn lập ngày 2026-10-20, sau hạn lập 2026-10-12 (chỉ cảnh báo)'] }, 'POST /api/hoa-don/hd1/huy': () => ({ status: 409, body: { message: 'Hóa đơn đang có tiền phân bổ; hãy gỡ phân bổ trước khi hủy.' } }) });
    render(<InvoicesTab contract={CONTRACT} projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Sổ hóa đơn' });
    const first = within(table).getByText('1C26TGL – 0000001').closest('tr')!;
    expect(first).toHaveTextContent('Gốc');
    expect(first).toHaveTextContent('18.181.818 (10%)');
    expect(first).toHaveTextContent('200.000.000');
    expect(within(first).getByText('180.000.000')).toHaveClass('num'); // còn hiệu lực sau hóa đơn điều chỉnh giảm
    expect(within(first).getByText('100.000.000')).toHaveClass('num'); // còn phải thu
    expect(within(table).getByText('Điều chỉnh của số 0000001').closest('tr')).toHaveTextContent('-20.000.000');
    expect(within(table).getByText('Đã hủy')).toHaveClass('ui-nhan-nhap');
    expect(within(table).getAllByRole('button', { name: 'Hủy' })).toHaveLength(2); // hóa đơn đã hủy không còn nút

    fireEvent.click(screen.getByText('Lập hóa đơn'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hóa đơn' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần ghi ký hiệu và số hóa đơn.');
    fireEvent.change(screen.getByLabelText(/^Ký hiệu/), { target: { value: '1C26TGL' } });
    fireEvent.change(screen.getByLabelText(/^Số hóa đơn/), { target: { value: '0000009' } });
    fireEvent.change(screen.getByLabelText(/^Ngày hóa đơn/), { target: { value: '2026-10-20' } });
    fireEvent.change(screen.getByLabelText(/^Giá trị trước thuế/), { target: { value: '54.545.455' } });
    fireEvent.change(screen.getByLabelText('Thuế suất (%)'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Cho giá trị nghiệm thu'), { target: { value: 'nv2' } });
    fireEvent.change(screen.getByLabelText('Thuộc kỳ thanh toán'), { target: { value: 'ky1' } });
    expect(within(screen.getByLabelText('Cho giá trị nghiệm thu')).getAllByRole('option').map((o) => o.textContent)).toEqual(['— không gắn —', 'BB-GL-01 ngày 20/09/2026 (200.000.000 đ)', 'BB-GL-02 ngày 12/10/2026 (60.000.000 đ)']); // nghĩa vụ đang miễn không chọn được
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hóa đơn' }));
    expect(await screen.findByText(/Đã lưu hóa đơn. Hóa đơn lập ngày 2026-10-20, sau hạn lập 2026-10-12/)).toBeInTheDocument();
    expect(jsonOf(calls.find((c) => c.method === 'POST' && c.url === '/api/hop-dong/c1/hoa-don')!.body)).toEqual({ loai: 'GOC', kyHieu: '1C26TGL', so: '0000009', ngay: '2026-10-20', giaTriTruocThue: '54545455', thueSuatPhanVan: 1000, ghiChu: null, nghiaVuId: 'nv2', kyThanhToanId: 'ky1' });
    // Chọn hóa đơn điều chỉnh: hiện ô hóa đơn gốc (chỉ hóa đơn còn hiệu lực), ẩn ô nghĩa vụ và kỳ.
    fireEvent.change(screen.getByLabelText('Loại hóa đơn'), { target: { value: 'DIEU_CHINH' } });
    expect(within(screen.getByLabelText(/^Hóa đơn gốc/)).getAllByRole('option').map((o) => o.textContent)).toEqual(['— chọn hóa đơn —', '1C26TGL – 0000001 (180.000.000 đ)']);
    expect(screen.queryByLabelText('Cho giá trị nghiệm thu')).toBeNull();

    vi.spyOn(window, 'prompt').mockReturnValue('Nhập sai số (giả lập)');
    fireEvent.click(within(first).getByRole('button', { name: 'Hủy' }));
    expect(await within(first).findByRole('alert')).toHaveTextContent('Hóa đơn đang có tiền phân bổ; hãy gỡ phân bổ trước khi hủy.');
    expect(jsonOf(calls.find((c) => c.url === '/api/hoa-don/hd1/huy')!.body)).toEqual({ lyDo: 'Nhập sai số (giả lập)' });
  });

  it('hợp đồng giao thầu: không có nghĩa vụ lập hóa đơn của 368, form là ghi hóa đơn mua vào; người chỉ xem không thấy form', async () => {
    const { calls } = mockServer({ '/api/toi': ACCOUNTANT, '/api/hop-dong/c2/hoa-don': [], '/api/hop-dong/c2/dong-tien/tong-hop': { ...SUMMARY, chieu: 'CHI', kyThanhToan: [] } });
    const view = render(<InvoicesTab contract={SUB} projectId="p1" />);
    expect(await screen.findByText('Chưa có hóa đơn nào.')).toBeInTheDocument();
    expect(screen.getByText(/hóa đơn do thầu phụ lập/)).toBeInTheDocument();
    expect(screen.queryByText('Nghĩa vụ lập hóa đơn')).toBeNull();
    expect(await screen.findByText('Ghi hóa đơn mua vào')).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('nghia-vu-hoa-don'))).toBe(false);
    view.unmount();
    mockServer({ '/api/toi': DIRECTOR, '/api/hop-dong/c2/hoa-don': [], '/api/hop-dong/c2/dong-tien/tong-hop': { ...SUMMARY, chieu: 'CHI', kyThanhToan: [] } });
    render(<InvoicesTab contract={SUB} projectId="p1" />);
    await screen.findByText('Chưa có hóa đơn nào.');
    await waitFor(() => expect(screen.queryByText('Ghi hóa đơn mua vào')).toBeNull());
  });

  it('M5 bài 3 (màn hình): sổ thu chi — thu nhiều lần, phần chưa phân bổ nổi bật; ghi lần thu kèm phân bổ; phân bổ tiếp phần còn lại', async () => {
    const { calls } = mockServer({ ...routes, '/api/toi': ACCOUNTANT, 'POST /api/hop-dong/c1/thu-chi': { id: 't9' }, 'PUT /api/thu-chi/t2/phan-bo': () => ({ status: 400, body: { message: 'Phân bổ chưa hợp lệ.', chiTiet: ['Tổng tiền tính cho kỳ 1 (kể cả qua hóa đơn gắn với kỳ) là 200.000.001 đồng, vượt giá trị của kỳ 200.000.000 đồng.'] } }) });
    render(<CashTab contract={CONTRACT} projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Sổ thu chi' });
    await waitFor(() => expect(within(table).getByText('80.000.000 đ vào hóa đơn số 0000001')).toBeInTheDocument());
    const second = within(table).getByText('BC giả lập 02 — Đợt 2').closest('tr')!;
    expect(second).toHaveClass('ui-dong-cho');
    expect(second).toHaveTextContent('50.000.000 đ vào kỳ 1');
    expect(within(second).getByText('5.000.000')).toHaveClass('num');
    expect(within(table).getByText('Đã hủy')).toBeInTheDocument();
    expect(within(table).getAllByRole('button', { name: 'Hủy' })).toHaveLength(2);

    fireEvent.click(screen.getByText('Ghi một lần thu tiền'));
    fireEvent.change(screen.getByLabelText(/^Ngày tiền về/), { target: { value: '2026-11-25' } });
    fireEvent.change(screen.getByLabelText(/^Số tiền \(đồng\)/), { target: { value: '50.000.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu lần thu' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần ghi số chứng từ.');
    fireEvent.change(screen.getByLabelText(/^Số chứng từ/), { target: { value: 'BC giả lập 04' } });
    const target = screen.getAllByLabelText('Phân bổ vào')[0];
    expect(within(target).getAllByRole('option').map((o) => o.textContent)).toEqual(['— chưa phân bổ —', 'Hóa đơn 1C26TGL – 0000001 (còn 100.000.000 đ)', 'Kỳ thanh toán 1 (còn 70.000.000 đ)']); // hóa đơn hủy, kỳ nháp không chọn được
    fireEvent.change(target, { target: { value: 'ky:ky1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu lần thu' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/hop-dong/c1/thu-chi')).toBe(true));
    expect(jsonOf(calls.find((c) => c.method === 'POST' && c.url === '/api/hop-dong/c1/thu-chi')!.body)).toEqual({ ngay: '2026-11-25', soTien: '50000000', chungTu: 'BC giả lập 04', ghiChu: null, phanBo: [{ kyThanhToanId: 'ky1', soTien: '50000000' }] });

    // Phân bổ tiếp 5 triệu chưa phân bổ của lần thu thứ hai: giữ phân bổ đang có; lỗi vượt giá trị của máy chủ hiện nguyên văn.
    fireEvent.click(screen.getByText('Phân bổ tiền chưa phân bổ'));
    const pick = screen.getByLabelText('Lần thu chi');
    expect(within(pick).getAllByRole('option').map((o) => o.textContent)).toEqual(['— chọn —', '20/10/2026 · BC giả lập 02 (chưa phân bổ 5.000.000 đ)']);
    fireEvent.change(pick, { target: { value: 't2' } });
    fireEvent.change(screen.getAllByLabelText('Phân bổ vào')[1], { target: { value: 'hd:hd1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Phân bổ' }));
    expect(await screen.findByText(/vượt giá trị của kỳ 200.000.000 đồng/)).toBeInTheDocument();
    expect(jsonOf(calls.find((c) => c.method === 'PUT')!.body)).toEqual({ phanBo: [{ kyThanhToanId: 'ky1', soTien: '50000000' }, { hoaDonId: 'hd1', soTien: '5000000' }] });
  });
});

describe('M5-3: công nợ, liên danh, dự báo', () => {
  it('M5 bài 3, 5, 6 (màn hình): công nợ theo khoản, tuổi nợ theo hạn thanh toán, phần của 368 trong liên danh tách riêng', async () => {
    const { calls } = mockServer({ '/api/toi': ACCOUNTANT, '/api/hop-dong/c1/cong-no': DEBT, 'PUT /api/hop-dong/c1/dong-tien/so-ngay-thanh-toan': DEBT, 'PUT /api/thanh-toan/ky/ky1/han-thanh-toan': DEBT });
    render(<DebtTab contract={CONTRACT} projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Các khoản công nợ của hợp đồng' });
    expect(kpi('Còn phải thu')).toHaveTextContent('179.999.999 đ');
    expect(kpi('Còn phải thu')).toHaveTextContent('Ban quản lý dự án giả lập');
    expect(kpi('Trong đó quá hạn')).toHaveClass('ui-so-lieu-loi');
    expect(kpi('Phần của 368')).toHaveTextContent('59.999.999 đ');
    expect(kpi('Phần của 368')).toHaveTextContent('không cộng phần thành viên khác');
    expect(kpi('Thu trước chưa phân bổ')).toHaveTextContent('công nợ ròng 174.999.999 đ');
    expect(screen.getByText(/Có hóa đơn chưa gắn kỳ thanh toán/)).toBeInTheDocument();
    const period = within(table).getByRole('link', { name: 'Kỳ thanh toán 1 (gửi hồ sơ 05/10/2026)' }).closest('tr')!;
    expect(period).toHaveClass('ui-dong-loi');
    expect(period).toHaveTextContent('-20.000.000'); // hóa đơn điều chỉnh giảm làm công nợ giảm
    expect(within(period).getByText('179.999.999')).toHaveClass('num');
    expect(within(period).getByText('59.999.999')).toHaveClass('num');
    expect(within(period).getByText('Quá hạn 41 ngày')).toHaveClass('ui-nhan-loi');
    expect(within(period).getByText('04/11/2026')).toHaveAttribute('title', 'theo số ngày mặc định');
    expect(within(table).getByText('Đã đủ')).toHaveClass('ui-nhan-dat');
    const aging = screen.getByRole('table', { name: 'Bảng tuổi nợ' });
    expect(within(aging).getAllByRole('row').slice(1).map((r) => (r as HTMLTableRowElement).cells[0].textContent)).toEqual(['Chưa có hạn', 'Chưa đến hạn', 'Quá hạn 0–30 ngày', 'Quá hạn 31–60 ngày', 'Quá hạn 61–90 ngày', 'Quá hạn trên 90 ngày']);
    const bucket = within(aging).getByText('Quá hạn 31–60 ngày').closest('tr')!;
    expect(bucket).toHaveTextContent('179.999.999');
    expect(bucket).toHaveTextContent('59.999.999');
    expect(screen.getByText(/Hạn thanh toán = ngày gửi hồ sơ kỳ \+ 30 ngày \(theo số ngày mặc định\)/)).toBeInTheDocument();

    // Sửa hạn: số ngày của hợp đồng và hạn ghi tay của kỳ.
    fireEvent.click(await screen.findByText('Sửa hạn thanh toán'));
    fireEvent.change(screen.getByLabelText('Số ngày thanh toán của hợp đồng'), { target: { value: 'ba mươi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu số ngày' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Số ngày thanh toán phải là số nguyên không âm.');
    fireEvent.change(screen.getByLabelText('Số ngày thanh toán của hợp đồng'), { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu số ngày' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/hop-dong/c1/dong-tien/so-ngay-thanh-toan')).toBe(true));
    expect(jsonOf(calls.find((c) => c.url === '/api/hop-dong/c1/dong-tien/so-ngay-thanh-toan')!.body)).toEqual({ soNgay: 45 });
    expect(within(screen.getByLabelText('Kỳ thanh toán')).getAllByRole('option')).toHaveLength(2); // chỉ khoản là kỳ
    fireEvent.change(screen.getByLabelText('Kỳ thanh toán'), { target: { value: 'ky1' } });
    fireEvent.change(screen.getByLabelText('Hạn thanh toán ghi tay'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('Căn cứ'), { target: { value: 'Văn bản gia hạn giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hạn của kỳ' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/thanh-toan/ky/ky1/han-thanh-toan')).toBe(true));
    expect(jsonOf(calls.find((c) => c.url === '/api/thanh-toan/ky/ky1/han-thanh-toan')!.body)).toEqual({ hanThanhToan: '2026-12-20', ghiChu: 'Văn bản gia hạn giả lập' });
  });

  it('M5 bài 7 (màn hình): máy chủ từ chối chỉ huy trưởng thì trang hiện đúng thông báo, không hiện số nào; hợp đồng không liên danh không có cột phần của 368', async () => {
    mockServer({ '/api/toi': CHIEF, '/api/hop-dong/c1/cong-no': () => ({ status: 403, body: { message: 'Bạn không có quyền thực hiện thao tác này (cần quyền DONG_TIEN_XEM).' } }) });
    const view = render(<DebtTab contract={CONTRACT} projectId="p1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Bạn không có quyền thực hiện thao tác này (cần quyền DONG_TIEN_XEM).');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('Sửa hạn thanh toán')).toBeNull();
    view.unmount();
    mockServer({ '/api/toi': DIRECTOR, '/api/hop-dong/c2/cong-no': { ...DEBT, loaiCongNo: 'PHAI_TRA', laLienDanh: false, canhBao: [], doiTac: 'Thầu phụ giả lập' } });
    render(<DebtTab contract={SUB} projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Các khoản công nợ của hợp đồng' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Khoản', 'Giá trị (đồng)', 'Điều chỉnh hóa đơn (đồng)', 'Đã trả (đồng)', 'Còn phải trả (đồng)', 'Hạn thanh toán', 'Tuổi nợ']);
    expect(screen.queryByText('Phần của 368', { selector: '.ui-so-lieu-nhan' })).toBeNull();
    expect(kpi('Còn phải trả')).toHaveTextContent('Thầu phụ giả lập');
    await waitFor(() => expect(screen.queryByText('Sửa hạn thanh toán')).toBeNull()); // giám đốc dự án chỉ xem
  });

  it('M5 bài 4 (màn hình): phân bổ thu hộ liên danh — tổng các phần bằng số thu; kế toán lập, chỉ kế toán trưởng thấy nút duyệt; ghi đã chuyển cho thành viên khác', async () => {
    const routes = { '/api/hop-dong/c1/lien-danh/phan-bo': JV, '/api/hop-dong/c1/thu-chi': [...ENTRIES, { ...ENTRIES[0], id: 't4', documentRef: 'BC giả lập 05', amount: '7000000' }] };
    const { calls } = mockServer({ ...routes, '/api/toi': ACCOUNTANT, 'POST /api/thu-chi/t4/lien-danh/phan-bo': { id: 'pb3' }, 'POST /api/phan-bo-lien-danh/pb1/chuyen': { id: 'pb1' } });
    const view = render(<JvTab contract={CONTRACT} projectId="p1" />);
    const members = await screen.findByRole('table', { name: 'Phân bổ theo thành viên liên danh' });
    expect(kpi('Phần của 368')).toHaveTextContent('33.333.333 đ');
    expect(kpi('Còn phải chuyển thành viên khác')).toHaveTextContent('66.666.668 đ');
    expect(kpi('Đang chờ duyệt')).toHaveTextContent('55.000.000 đ');
    expect(within(members).getByText('Công ty đứng đầu giả lập').closest('tr')).toHaveTextContent('Đứng đầu');
    expect(within(members).getByText('Xây lắp 368 (368)').closest('tr')).toHaveTextContent('33.333.333');
    const approved = screen.getByRole('table', { name: 'Các phần của phân bổ 100.000.001 đ' });
    expect(within(approved).getByText('66.666.668')).toHaveClass('num');
    expect(within(approved).getByText('33.333.333')).toHaveClass('num');
    expect(screen.getByText(/Chia theo phần việc của kỳ; tổng các phần 100.000.001 đ/)).toBeInTheDocument();
    // Kế toán: lập phân bổ cho lần thu chưa có phân bổ (lần đã hủy, lần đã có phân bổ không chọn được); không có nút duyệt.
    fireEvent.click(await screen.findByText('Lập phân bổ cho một lần thu'));
    await waitFor(() => expect(within(screen.getByLabelText('Lần thu')).getAllByRole('option').map((o) => o.textContent)).toEqual(['— chọn —', '05/10/2026 · BC giả lập 05 (7.000.000 đ)']));
    fireEvent.click(screen.getByRole('button', { name: 'Lập phân bổ' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần chọn lần thu.');
    fireEvent.change(screen.getByLabelText('Lần thu'), { target: { value: 't4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập phân bổ' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/thu-chi/t4/lien-danh/phan-bo')).toBe(true));
    expect(screen.queryByRole('button', { name: 'Duyệt phân bổ' })).toBeNull();
    // Ghi đã chuyển: chỉ phần của thành viên khác trong phân bổ đã duyệt.
    expect(screen.getAllByRole('button', { name: 'Ghi đã chuyển' })).toHaveLength(1);
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('hôm qua');
    fireEvent.click(screen.getByRole('button', { name: 'Ghi đã chuyển' }));
    expect(await within(approved).findByRole('alert')).toHaveTextContent('Cần ghi dạng: 22/10/2026, UNC 77.');
    prompt.mockReturnValue('22/10/2026, UNC giả lập 77');
    fireEvent.click(screen.getByRole('button', { name: 'Ghi đã chuyển' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/phan-bo-lien-danh/pb1/chuyen')).toBe(true));
    expect(jsonOf(calls.find((c) => c.url === '/api/phan-bo-lien-danh/pb1/chuyen')!.body)).toEqual({ thanhVienId: 'tv1', ngay: '2026-10-22', chungTu: 'UNC giả lập 77' });
    view.unmount();

    // Kế toán trưởng: duyệt hoặc từ chối (từ chối phải có lý do) phân bổ đang chờ.
    const second = mockServer({ ...routes, '/api/toi': CHIEF_ACCOUNTANT, 'POST /api/phan-bo-lien-danh/pb2/quyet-dinh': () => ({ status: 403, body: { message: 'Người lập không được tự duyệt (IAM-02).' } }) });
    render(<JvTab contract={CONTRACT} projectId="p1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt phân bổ' }));
    expect(await screen.findByText('Người lập không được tự duyệt (IAM-02).')).toBeInTheDocument();
    expect(jsonOf(second.calls.find((c) => c.method === 'POST')!.body)).toEqual({ dongY: true });
    prompt.mockReturnValue('Sai kỳ (giả lập)');
    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    await waitFor(() => expect(second.calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    expect(jsonOf(second.calls.filter((c) => c.method === 'POST')[1].body)).toEqual({ dongY: false, lyDo: 'Sai kỳ (giả lập)' });
    expect(screen.getAllByRole('button', { name: 'Duyệt phân bổ' })).toHaveLength(1); // phân bổ đã duyệt không còn nút
  });

  it('liên danh: hợp đồng giao thầu hoặc không có thành viên thì chỉ hiện hướng dẫn', async () => {
    const { calls } = mockServer({ '/api/toi': ACCOUNTANT, '/api/hop-dong/c1/lien-danh/phan-bo': { phanBo: [], theoThanhVien: [], tong: { daDuyet: '0', phan368: '0', conPhaiChuyenThanhVienKhac: '0', choDuyet: '0' } }, '/api/hop-dong/c1/thu-chi': [] });
    const view = render(<JvTab contract={SUB} projectId="p1" />);
    expect(screen.getByText('Phân bổ liên danh chỉ áp cho hợp đồng nhận thầu.')).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('lien-danh'))).toBe(false);
    view.unmount();
    render(<JvTab contract={CONTRACT} projectId="p1" />);
    expect(await screen.findByText('Hợp đồng này không có thành viên liên danh.')).toBeInTheDocument();
  });

  it('dự báo dòng tiền 90 ngày theo tuần: thu, chi, cộng dồn; khoản quá hạn, sau kỳ, chưa có hạn để riêng', async () => {
    mockServer({ '/api/toi': DIRECTOR, '/api/du-an/p1/dong-tien/du-bao': FORECAST });
    render(<ForecastTab projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Dự báo dòng tiền theo tuần' });
    expect(kpi('Dự kiến thu trong 90 ngày')).toHaveTextContent('13.000.000 đ');
    expect(kpi('Dự kiến chi trong 90 ngày')).toHaveTextContent('54.000.000 đ');
    expect(kpi('Phải thu đã quá hạn')).toHaveTextContent('120.000.000 đ');
    expect(kpi('Phải thu đã quá hạn')).toHaveClass('ui-so-lieu-loi');
    expect(kpi('Phải trả đã quá hạn')).toHaveClass('ui-so-lieu-dat');
    const week2 = within(table).getByText('04/12/2026 – 10/12/2026').closest('tr')!;
    expect(week2).toHaveClass('ui-dong-cho'); // cộng dồn âm: tuần cần chú ý
    expect(within(week2).getByText('-54.000.000')).toHaveClass('num');
    expect(within(week2).getAllByText('-41.000.000')[0]).toHaveClass('num');
    expect(within(table).getByText('11/12/2026 – 17/12/2026').closest('tr')).toHaveTextContent('———-41.000.000');
    expect(screen.getByText(/đến hạn sau 90 ngày — thu 7.000.000 đ, chi 0 đ; chưa có hạn \(kỳ chưa gửi hồ sơ\) — thu 3.000.000 đ/)).toHaveTextContent('chỉ tính phần của 368');
    const big = screen.getByRole('table', { name: 'Các khoản lớn nhất trong dự báo' });
    expect(within(big).getByText('Hợp đồng HĐTP-GL-01 — Hóa đơn 1C26TTP số 0000777 (chưa gắn kỳ)').closest('tr')).toHaveTextContent('Chi');
  });
});
