// M9-6 (docs/45 mục 5): các biểu mẫu của màn hình vật tư – kho — lập đơn mua theo đề xuất đã duyệt, nhập hóa đơn nhà cung cấp,
// ghi chi và phân bổ tiền trả trước, phiếu điều chuyển – kiểm kê – điều chỉnh, phiếu hoàn. Giao diện không tự tính tiền và không
// tự đối chiếu; quyền do máy chủ quyết định.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { OrderCreateForm, OtherVoucherFormCard, ReturnFormCard, SupplierInvoiceCreateForm, SupplierPayments } from '../../app/web/src/pages/StockForms';
import { OrdersTab, StockVoucherPage, SupplierInvoicesTab } from '../../app/web/src/pages/StockPage';
import {
  EMPTY_ORDER_FORM, EMPTY_OTHER_VOUCHER_FORM, EMPTY_SUPPLIER_INVOICE_FORM, EMPTY_SUPPLIER_PAYMENT_FORM, mergeSupplierAllocation, optionalRateBp, requiredMoney, toOrderPayload, toOtherVoucherPayload, toReturnPayload,
  toSupplierInvoicePayload, toSupplierPaymentPayload, type OpenRequisitionLine, type PurchaseOrder, type SupplierInvoiceHeader, type SupplierPayment, type Voucher,
} from '../../app/web/src/stock/model';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const KEEPER = role('THU_KHO', ['KHO_XEM', 'KHO_NHAP_XUAT']);
const SUPPLY = role('PHONG_VAT_TU', ['KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_LAP', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM']);
const ACCOUNTANT = role('KE_TOAN', ['KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM', 'CONG_NO_NCC_SUA']);
const DIRECTOR = role('GIAM_DOC_DU_AN', ['KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM']);
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const posted = (server: ReturnType<typeof mockServer>, method = 'POST') => server.calls.filter((c) => c.method === method);

const SUPPLIERS = [{ id: 'ncc1', ma: 'NCC-01', ten: 'Nhà cung cấp giả lập' }, { id: 'ncc2', ma: 'NCC-02', ten: 'Công ty thép giả lập' }];
const OPEN: OpenRequisitionLine[] = [
  { dongDeXuatId: 'l1', soDeXuat: 'DX-0001', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuongDuyet: '100.0000', daDatMua: '60.0000', conDuocMua: '40.0000', ngayCan: '2026-10-10T00:00:00.000Z' },
  { dongDeXuatId: 'l2', soDeXuat: 'DX-0001', vatTuId: 'thep', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', donVi: 'kg', soLuongDuyet: '4000.0000', daDatMua: '0.0000', conDuocMua: '4000.0000', ngayCan: null },
];
const ORDER: PurchaseOrder = {
  id: 'dm1', so: 'DM-0001', trangThai: 'DA_DUYET', ngay: '2026-10-02T00:00:00.000Z', nhaCungCapId: 'ncc1', nhaCungCap: 'Nhà cung cấp giả lập', thueSuatPhanVan: 1000, tongTruocThue: '105000000', tienThue: '10500000', tong: '115500000',
  dieuKhoanThanhToan: null, ngayGiaoDuKien: null, nguoiLapId: 'u9', ghiChuQuyetDinh: null, lyDoDong: null, bacDuyet: { denGiaTri: '500000000', vaiTro: ['GIAM_DOC_DU_AN'] },
  dong: [
    { id: 'dl1', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '60.0000', donGia: '1500000', thanhTien: '90000000', daNhan: '40.0000', conNhan: '20.0000', soDeXuat: 'DX-0001', goiYGia: null },
    { id: 'dl2', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', donVi: 'kg', soLuong: '1000.0000', donGia: '15000', thanhTien: '15000000', daNhan: '1000.0000', conNhan: '0.0000', soDeXuat: 'DX-0001', goiYGia: null },
  ],
  phieuNhap: [],
};
const ORDER_ROWS = [{ ...ORDER, dong: undefined, phieuNhap: undefined }, { ...ORDER, id: 'dm9', so: 'DM-0009', trangThai: 'NHAP', dong: undefined, phieuNhap: undefined }, { ...ORDER, id: 'dm5', so: 'DM-0005', nhaCungCapId: 'ncc2', nhaCungCap: 'Công ty thép giả lập', dong: undefined, phieuNhap: undefined }];
const INVOICE: SupplierInvoiceHeader = { id: 'hd1', donMuaId: 'dm1', soDonMua: 'DM-0001', nhaCungCapId: 'ncc1', nhaCungCap: 'Nhà cung cấp giả lập', so: '0001', kyHieu: 'GL/26E', ngay: '2026-10-10T00:00:00.000Z', hanThanhToan: null, truocThue: '60000000', tienThue: '6000000', tong: '66000000', trangThai: 'DA_DUYET', daTra: '20000000', conPhaiTra: '46000000', nguoiLapId: 'u9', lyDoHuy: null };
const OTHER_INVOICE: SupplierInvoiceHeader = { ...INVOICE, id: 'hd7', so: '0777', nhaCungCapId: 'ncc2', nhaCungCap: 'Công ty thép giả lập', conPhaiTra: '5000000' };
const PAYMENTS: SupplierPayment[] = [
  { id: 'c1', nhaCungCapId: 'ncc1', nhaCungCap: 'Nhà cung cấp giả lập', donMuaId: 'dm1', ngay: '2026-10-15T00:00:00.000Z', soTien: '20000000', chungTu: 'UNC giả lập 02', ghiChu: null, trangThai: 'HIEU_LUC', daPhanBo: '20000000', traTruoc: '0', phanBo: [{ hoaDonId: 'hd1', soHoaDon: '0001', kyHieu: 'GL/26E', soTien: '20000000' }], lyDoHuy: null },
  { id: 'c2', nhaCungCapId: 'ncc1', nhaCungCap: 'Nhà cung cấp giả lập', donMuaId: 'dm1', ngay: '2026-10-18T00:00:00.000Z', soTien: '30000000', chungTu: 'UNC giả lập 03', ghiChu: null, trangThai: 'HIEU_LUC', daPhanBo: '10000000', traTruoc: '20000000', phanBo: [{ hoaDonId: 'hd0', soHoaDon: '0000', kyHieu: 'GL/26E', soTien: '10000000' }], lyDoHuy: null },
  { id: 'c3', nhaCungCapId: 'ncc1', nhaCungCap: 'Nhà cung cấp giả lập', donMuaId: 'dm1', ngay: '2026-10-19T00:00:00.000Z', soTien: '1000', chungTu: 'UNC giả lập 04', ghiChu: null, trangThai: 'DA_HUY', daPhanBo: '0', traTruoc: '0', phanBo: [], lyDoHuy: 'Nhập nhầm' },
];
const WAREHOUSE = { id: 'k1', projectId: 'p1', ma: 'KCT-01', ten: 'Kho công trình giả lập', loai: 'CONG_TRINH' as const, diaDiem: null, dangDung: true };
const WAREHOUSE2 = { ...WAREHOUSE, id: 'k2', ma: 'KCT-02', ten: 'Kho bãi đúc giả lập' };
const MATERIALS = [{ id: 'xm', ma: 'XM-PCB40', ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: null }];
const ISSUE_POSTED: Voucher = {
  id: 'px2', projectId: 'p1', khoId: 'k1', loai: 'PHIEU_XUAT', soPhieu: 'PX-KCT-01-0002', trangThai: 'DA_GHI_SO', ngay: '2026-10-12T00:00:00.000Z', khoNhanId: null, nhaCungCapId: null, donMuaId: null, soChungTu: null,
  doiTuongXuat: 'THAU_PHU', hangMucId: null, toDoi: null, hopDongThauPhuId: 'c2', lyDo: null, ghiChu: null, nguoiLapId: 'u9', ghiSoLuc: '2026-10-12T09:00:00.000Z', nguoiDuyetVuotDinhMucId: null, daCheGia: true, tongGiaTri: null,
  dong: [{ id: 'd1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '2.0000', soLuongChungTu: null, chenhLechChungTu: null, donGia: null, giaTri: null, coDonGia: true, soLo: null, mucVuotDinhMuc: null }],
};

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M9-6: hàm thuần của các biểu mẫu kho', () => {
  it('tiền và thuế suất người dùng gõ: chỉ thao tác chuỗi và số nguyên, không qua số thực', () => {
    expect(requiredMoney('1.500.000', 'Đơn giá')).toBe('1500000');
    expect(requiredMoney(' 0015 000 ', 'Đơn giá')).toBe('15000');
    expect(requiredMoney('0', 'Đơn giá')).toBe('0');
    expect(requiredMoney('900000000000000000001', 'Số tiền')).toBe('900000000000000000001'); // số rất lớn không mất chữ số
    expect(() => requiredMoney('0', 'Số tiền chi', false)).toThrow('Số tiền chi phải lớn hơn 0.');
    expect(() => requiredMoney('', 'Đơn giá')).toThrow('Cần nhập đơn giá.');
    expect(() => requiredMoney('1500,5', 'Đơn giá')).toThrow(/số nguyên đồng/);
    expect(() => requiredMoney('-5', 'Đơn giá')).toThrow(/không âm/);
    expect([optionalRateBp(''), optionalRateBp('10'), optionalRateBp('8,5'), optionalRateBp('0')]).toEqual([null, 1000, 850, 0]);
    expect(() => optionalRateBp('101')).toThrow(/từ 0 đến 100/);
    expect(() => optionalRateBp('mười')).toThrow(/từ 0 đến 100/);
  });

  it('đơn mua: chỉ gửi dòng đề xuất có ghi số lượng, dòng đã ghi số lượng phải có đơn giá; không gửi thành tiền', () => {
    const form = { ...EMPTY_ORDER_FORM, nhaCungCapId: 'ncc1', ngay: '2026-10-02', thueSuat: '10', dieuKhoanThanhToan: ' 30 ngày ', dong: { l1: { soLuong: '40', donGia: '1.500.000' }, l2: { soLuong: '', donGia: '15000' } } };
    const payload = toOrderPayload(OPEN, form);
    expect(payload).toEqual({ ngay: '2026-10-02', nhaCungCapId: 'ncc1', thueSuatPhanVan: 1000, dieuKhoanThanhToan: '30 ngày', ngayGiaoDuKien: null, dong: [{ dongDeXuatId: 'l1', soLuong: '40', donGia: '1500000' }] });
    expect(JSON.stringify(payload)).not.toMatch(/thanhTien|tong/);
    expect(() => toOrderPayload(OPEN, { ...form, nhaCungCapId: '' })).toThrow('Cần chọn nhà cung cấp.');
    expect(() => toOrderPayload(OPEN, { ...form, ngay: '' })).toThrow('Cần nhập ngày đơn mua.');
    expect(() => toOrderPayload(OPEN, { ...form, dong: {} })).toThrow('Cần ghi số lượng mua cho ít nhất một dòng đề xuất.');
    expect(() => toOrderPayload(OPEN, { ...form, dong: { l1: { soLuong: '40', donGia: '' } } })).toThrow('Cần nhập đơn giá Xi măng PCB40 giả lập.');
  });

  it('hóa đơn nhà cung cấp: số lượng và đơn giá trên hóa đơn là bắt buộc ở dòng có nhập; tiền thuế để trống thì không gửi', () => {
    const form = { ...EMPTY_SUPPLIER_INVOICE_FORM, donMuaId: 'dm1', kyHieu: ' GL/26E ', so: ' 0001 ', ngay: '2026-10-10', hanThanhToan: '2026-11-09', thueSuat: '10', dong: { dl1: { soLuong: '40', donGia: '1.500.000' } } };
    expect(toSupplierInvoicePayload(ORDER.dong, form)).toEqual({ donMuaId: 'dm1', so: '0001', kyHieu: 'GL/26E', ngay: '2026-10-10', hanThanhToan: '2026-11-09', thueSuatPhanVan: 1000, dong: [{ dongDonMuaId: 'dl1', soLuong: '40', donGia: '1500000' }] });
    expect(toSupplierInvoicePayload(ORDER.dong, { ...form, tienThue: '6.000.001' })).toMatchObject({ tienThue: '6000001' });
    expect(() => toSupplierInvoicePayload(ORDER.dong, { ...form, donMuaId: '' })).toThrow('Cần chọn đơn mua của hóa đơn.');
    expect(() => toSupplierInvoicePayload(ORDER.dong, { ...form, so: ' ' })).toThrow('Cần ghi ký hiệu và số hóa đơn.');
    expect(() => toSupplierInvoicePayload(ORDER.dong, { ...form, hanThanhToan: '2026-10-09' })).toThrow('Hạn thanh toán không được trước ngày hóa đơn.');
    expect(() => toSupplierInvoicePayload(ORDER.dong, { ...form, dong: {} })).toThrow('Cần ghi số lượng trên hóa đơn cho ít nhất một dòng.');
    expect(() => toSupplierInvoicePayload(ORDER.dong, { ...form, dong: { dl1: { soLuong: '40', donGia: '' } } })).toThrow(/Cần nhập đơn giá trên hóa đơn/);
  });

  it('chi tiền: trả vào hóa đơn hoặc trả trước theo đơn mua; phần chưa phân bổ phải có đơn mua làm căn cứ; gộp phân bổ tiền trả trước', () => {
    const form = { ...EMPTY_SUPPLIER_PAYMENT_FORM, nhaCungCapId: 'ncc1', ngay: '2026-10-15', soTien: '50.000.000', chungTu: ' UNC 03 ' };
    expect(() => toSupplierPaymentPayload(form)).toThrow(/tiền trả trước: cần chọn đơn mua làm căn cứ/);
    expect(toSupplierPaymentPayload({ ...form, donMuaId: 'dm1' })).toEqual({ nhaCungCapId: 'ncc1', ngay: '2026-10-15', soTien: '50000000', chungTu: 'UNC 03', donMuaId: 'dm1' });
    expect(toSupplierPaymentPayload({ ...form, hoaDonId: 'hd1' })).toEqual({ nhaCungCapId: 'ncc1', ngay: '2026-10-15', soTien: '50000000', chungTu: 'UNC 03', donMuaId: null, phanBo: [{ hoaDonId: 'hd1', soTien: '50000000' }] });
    expect(() => toSupplierPaymentPayload({ ...form, hoaDonId: 'hd1', soTienPhanBo: '46.000.000' })).toThrow('Phần chưa phân bổ là tiền trả trước: cần chọn đơn mua làm căn cứ.');
    expect(toSupplierPaymentPayload({ ...form, hoaDonId: 'hd1', soTienPhanBo: '46.000.000', donMuaId: 'dm1' }).phanBo).toEqual([{ hoaDonId: 'hd1', soTien: '46000000' }]);
    expect(() => toSupplierPaymentPayload({ ...form, hoaDonId: 'hd1', soTienPhanBo: '50000001' })).toThrow('Số tiền phân bổ không được lớn hơn số tiền chi.');
    expect(() => toSupplierPaymentPayload({ ...form, soTien: '0', donMuaId: 'dm1' })).toThrow('Số tiền chi phải lớn hơn 0.');
    expect(() => toSupplierPaymentPayload({ ...form, chungTu: ' ', donMuaId: 'dm1' })).toThrow('Cần ghi số chứng từ chi.');
    expect(mergeSupplierAllocation(PAYMENTS[1], 'hd1', '20.000.000')).toEqual([{ hoaDonId: 'hd0', soTien: '10000000' }, { hoaDonId: 'hd1', soTien: '20000000' }]);
    expect(mergeSupplierAllocation(PAYMENTS[0], 'hd1', '5000000')).toEqual([{ hoaDonId: 'hd1', soTien: '5000000' }]); // cùng hóa đơn: thay số
    expect(() => mergeSupplierAllocation(PAYMENTS[1], '', '1')).toThrow('Cần chọn hóa đơn để phân bổ.');
  });

  it('phiếu điều chuyển, kiểm kê, điều chỉnh và phiếu hoàn: điều chỉnh nhận số âm và phải có lý do; kiểm kê nhận số 0', () => {
    const base = { ...EMPTY_OTHER_VOUCHER_FORM, ngay: '2026-10-20', dong: [{ vatTuId: 'xm', soLuong: '2,5' }] };
    expect(() => toOtherVoucherPayload(base)).toThrow('Cần chọn loại phiếu.');
    expect(() => toOtherVoucherPayload({ ...base, loai: 'DIEU_CHUYEN' })).toThrow('Cần chọn kho nhận.');
    expect(toOtherVoucherPayload({ ...base, loai: 'DIEU_CHUYEN', khoNhanId: 'k2' })).toEqual({ loai: 'DIEU_CHUYEN', ngay: '2026-10-20', khoNhanId: 'k2', lyDo: null, dong: [{ vatTuId: 'xm', soLuong: '2.5' }] });
    expect(() => toOtherVoucherPayload({ ...base, loai: 'DIEU_CHINH' })).toThrow('Phiếu điều chỉnh phải ghi lý do.');
    expect(toOtherVoucherPayload({ ...base, loai: 'DIEU_CHINH', lyDo: 'Hao hụt bốc dỡ', khoNhanId: 'k2', dong: [{ vatTuId: 'xm', soLuong: '-0,25' }] })).toEqual({ loai: 'DIEU_CHINH', ngay: '2026-10-20', khoNhanId: null, lyDo: 'Hao hụt bốc dỡ', dong: [{ vatTuId: 'xm', soLuong: '-0.25' }] });
    expect(() => toOtherVoucherPayload({ ...base, loai: 'DIEU_CHUYEN', khoNhanId: 'k2', dong: [{ vatTuId: 'xm', soLuong: '-1' }] })).toThrow(/số không âm/);
    expect(() => toOtherVoucherPayload({ ...base, loai: 'DIEU_CHUYEN', khoNhanId: 'k2', dong: [{ vatTuId: 'xm', soLuong: '0' }] })).toThrow('Số lượng dòng 1 phải khác 0.');
    expect(toOtherVoucherPayload({ ...base, loai: 'KIEM_KE', dong: [{ vatTuId: 'xm', soLuong: '0' }] }).dong).toEqual([{ vatTuId: 'xm', soLuong: '0' }]);
    expect(() => toOtherVoucherPayload({ ...base, loai: 'KIEM_KE', dong: [{ vatTuId: '', soLuong: '' }] })).toThrow('Phiếu phải có ít nhất một dòng vật tư.');
    expect(toReturnPayload(ISSUE_POSTED, '2026-10-20', { d1: '0,5' })).toEqual({ loai: 'PHIEU_HOAN', ngay: '2026-10-20', phieuGocId: 'px2', dong: [{ dongGocId: 'd1', soLuong: '0.5' }] });
    expect(() => toReturnPayload(ISSUE_POSTED, '', { d1: '1' })).toThrow('Cần nhập ngày hoàn kho.');
    expect(() => toReturnPayload(ISSUE_POSTED, '2026-10-20', {})).toThrow('Cần ghi số lượng hoàn cho ít nhất một dòng.');
  });
});

describe('M9-6: biểu mẫu trên màn hình', () => {
  it('phòng vật tư lập đơn mua theo dòng đề xuất đã duyệt: chọn nhà cung cấp, ghi số lượng và đơn giá; lưu xong mở đơn nháp', async () => {
    const server = mockServer({ '/api/toi': SUPPLY, '/api/du-an/p1/don-mua': [], '/api/du-an/p1/de-xuat-vat-tu/cho-mua': { dong: OPEN, goiYGop: [] }, '/api/nha-cung-cap': SUPPLIERS, 'POST /api/du-an/p1/don-mua': () => ({ status: 201, body: { id: 'dm2' } }) });
    const { unmount } = render(<OrdersTab projectId="p1" orderId={null} />);
    fireEvent.click(await screen.findByText('Lập đơn mua'));
    const lines = await screen.findByRole('group', { name: 'Các dòng đề xuất đã duyệt còn được mua' });
    expect(lines).toHaveTextContent('đề xuất DX-0001 · được duyệt 100 tấn · còn được mua 40 · cần ngày 10/10/2026');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp đơn mua' }));
    expect(await screen.findByText('Cần chọn nhà cung cấp.')).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByLabelText('Nhà cung cấp')).getAllByRole('option')).toHaveLength(3));
    fireEvent.change(screen.getByLabelText('Nhà cung cấp'), { target: { value: 'ncc1' } });
    fireEvent.change(screen.getByLabelText('Ngày đơn mua'), { target: { value: '2026-10-06' } });
    fireEvent.change(screen.getByLabelText(/Thuế suất GTGT/), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText(/Số lượng mua Xi măng PCB40 giả lập \(DX-0001\)/), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText(/Đơn giá Xi măng PCB40 giả lập \(DX-0001\)/), { target: { value: '1.700.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp đơn mua' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/kho/don-mua/dm2'));
    expect(jsonOf(posted(server)[0].body)).toEqual({ ngay: '2026-10-06', nhaCungCapId: 'ncc1', thueSuatPhanVan: 1000, dieuKhoanThanhToan: null, ngayGiaoDuKien: null, dong: [{ dongDeXuatId: 'l1', soLuong: '40', donGia: '1700000' }] });
    unmount();

    // Hết dòng đề xuất để mua: nói rõ vì sao chưa lập được. Người chỉ xem đơn mua (giám đốc dự án) không có form.
    mockServer({ '/api/du-an/p1/de-xuat-vat-tu/cho-mua': { dong: [], goiYGop: [] }, '/api/nha-cung-cap': SUPPLIERS });
    const empty = render(<OrderCreateForm projectId="p1" />);
    fireEvent.click(screen.getByText('Lập đơn mua'));
    expect(await screen.findByText(/Đơn mua phải lập theo đề xuất vật tư đã được duyệt/)).toBeInTheDocument();
    empty.unmount();
    mockServer({ '/api/toi': DIRECTOR, '/api/du-an/p1/don-mua': [] });
    render(<OrdersTab projectId="p1" orderId={null} />);
    expect(await screen.findByText('Chưa có đơn mua nào.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Lập đơn mua')).toBeNull());
  });

  it('kế toán nhập hóa đơn nhà cung cấp: chỉ chọn được đơn đã duyệt; ô đơn giá để trống (không chép từ đơn mua); lưu xong mở kết quả đối chiếu', async () => {
    const server = mockServer({ '/api/toi': ACCOUNTANT, '/api/du-an/p1/hoa-don-nha-cung-cap': [], '/api/du-an/p1/don-mua': ORDER_ROWS, '/api/don-mua/dm1': ORDER, 'POST /api/du-an/p1/hoa-don-nha-cung-cap': () => ({ status: 201, body: { id: 'hd9', trangThai: 'GIU_LAI' } }) });
    const { unmount } = render(<SupplierInvoicesTab projectId="p1" invoiceId={null} />);
    fireEvent.click(await screen.findByText('Nhập hóa đơn nhà cung cấp'));
    const order = screen.getByLabelText('Đơn mua của hóa đơn');
    await waitFor(() => expect(within(order).getAllByRole('option').map((o) => o.textContent)).toEqual(['Chọn đơn mua đã duyệt', 'DM-0001 — Nhà cung cấp giả lập', 'DM-0005 — Công ty thép giả lập'])); // đơn nháp DM-0009 không có
    fireEvent.change(order, { target: { value: 'dm1' } });
    const lines = await screen.findByRole('group', { name: 'Các dòng của đơn mua DM-0001' });
    expect(lines).toHaveTextContent('đặt 60 tấn · đã nhập kho 40');
    const price = screen.getByLabelText(/Đơn giá trên hóa đơn — Xi măng PCB40 giả lập/) as HTMLInputElement;
    expect(price.value).toBe(''); // không điền sẵn giá đơn mua: người nhập phải ghi số trên hóa đơn
    expect(lines.textContent).not.toMatch(/1\.500\.000/);
    fireEvent.change(screen.getByLabelText('Ký hiệu hóa đơn'), { target: { value: 'GL/26E' } });
    fireEvent.change(screen.getByLabelText('Số hóa đơn'), { target: { value: '0009' } });
    fireEvent.change(screen.getByLabelText('Ngày hóa đơn'), { target: { value: '2026-10-10' } });
    fireEvent.change(screen.getByLabelText(/Thuế suất GTGT trên hóa đơn/), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText(/Số lượng trên hóa đơn — Xi măng PCB40 giả lập/), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hóa đơn và đối chiếu' }));
    expect(await screen.findByText(/Cần nhập đơn giá trên hóa đơn/)).toBeInTheDocument();
    fireEvent.change(price, { target: { value: '1.500.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hóa đơn và đối chiếu' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/kho/hoa-don/hd9'));
    expect(jsonOf(posted(server)[0].body)).toEqual({ donMuaId: 'dm1', so: '0009', kyHieu: 'GL/26E', ngay: '2026-10-10', hanThanhToan: null, thueSuatPhanVan: 1000, dong: [{ dongDonMuaId: 'dl1', soLuong: '50', donGia: '1500000' }] });
    unmount();

    // Phòng vật tư chỉ xem đối chiếu: không có form nhập hóa đơn.
    mockServer({ '/api/toi': SUPPLY, '/api/du-an/p1/hoa-don-nha-cung-cap': [] });
    render(<SupplierInvoicesTab projectId="p1" invoiceId={null} />);
    expect(await screen.findByText('Chưa có hóa đơn nhà cung cấp nào.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Nhập hóa đơn nhà cung cấp')).toBeNull());
    expect(SupplierInvoiceCreateForm).toBeTypeOf('function');
  });

  it('kế toán ghi chi: chỉ thấy hóa đơn đã duyệt và đơn mua của đúng nhà cung cấp; trả trước phải có đơn mua; đưa tiền trả trước vào hóa đơn; hủy có lý do', async () => {
    const onChange = vi.fn();
    const server = mockServer({
      '/api/toi': ACCOUNTANT, '/api/du-an/p1/chi-nha-cung-cap': PAYMENTS, '/api/du-an/p1/hoa-don-nha-cung-cap': [INVOICE, OTHER_INVOICE], '/api/nha-cung-cap': SUPPLIERS, '/api/du-an/p1/don-mua': ORDER_ROWS,
      'POST /api/du-an/p1/chi-nha-cung-cap': () => ({ status: 201, body: { id: 'c9' } }), 'PUT /api/chi-nha-cung-cap/c2/phan-bo': { ...PAYMENTS[1], traTruoc: '0' }, 'POST /api/chi-nha-cung-cap/c1/huy': { ...PAYMENTS[0], trangThai: 'DA_HUY' },
    });
    const { unmount } = render(<SupplierPayments projectId="p1" onChange={onChange} />);
    const table = await screen.findByRole('table', { name: 'Các lần chi cho nhà cung cấp' });
    expect(within(table).getByText('UNC giả lập 02').closest('tr')).toHaveTextContent('GL/26E số 0001: 20.000.000');
    expect(within(table).getByText('UNC giả lập 03').closest('tr')).toHaveTextContent('20.000.000'); // còn trả trước
    expect(within(table).getByText('UNC giả lập 04').closest('tr')).toHaveTextContent('Đã hủy: Nhập nhầm');
    expect(within(table).getAllByRole('button', { name: 'Hủy' })).toHaveLength(2); // lần chi đã hủy không có nút

    fireEvent.click(await screen.findByText('Ghi chi tiền cho nhà cung cấp'));
    const supplier = screen.getByLabelText('Nhà cung cấp nhận tiền');
    await waitFor(() => expect(within(supplier).getAllByRole('option')).toHaveLength(3));
    fireEvent.change(supplier, { target: { value: 'ncc1' } });
    await waitFor(() => expect(within(screen.getByLabelText(/^Trả vào hóa đơn/)).getAllByRole('option').map((o) => o.textContent)).toEqual(['Không — đây là tiền trả trước', 'GL/26E số 0001 — còn 46.000.000 đ']));
    expect(within(screen.getByLabelText(/^Đơn mua làm căn cứ/)).getAllByRole('option').map((o) => o.textContent)).toEqual(['Không chọn', 'DM-0001 — 115.500.000 đ']);
    fireEvent.change(screen.getByLabelText('Ngày chi'), { target: { value: '2026-10-25' } });
    fireEvent.change(screen.getByLabelText('Số tiền chi'), { target: { value: '46.000.000' } });
    fireEvent.change(screen.getByLabelText(/^Số chứng từ chi/), { target: { value: 'UNC giả lập 05' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi chi' }));
    expect(await screen.findByText(/tiền trả trước: cần chọn đơn mua làm căn cứ/)).toBeInTheDocument();
    expect(posted(server)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/^Trả vào hóa đơn/), { target: { value: 'hd1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi chi' }));
    await waitFor(() => expect(posted(server)).toHaveLength(1));
    expect(jsonOf(posted(server)[0].body)).toEqual({ nhaCungCapId: 'ncc1', ngay: '2026-10-25', soTien: '46000000', chungTu: 'UNC giả lập 05', donMuaId: null, phanBo: [{ hoaDonId: 'hd1', soTien: '46000000' }] });
    await waitFor(() => expect(onChange).toHaveBeenCalled()); // bảng công nợ tải lại

    // Đưa 20 triệu trả trước của lần chi UNC 03 vào hóa đơn 0001: gửi lại toàn bộ phân bổ (giữ khoản cũ).
    fireEvent.click(screen.getByText('Đưa tiền trả trước vào hóa đơn'));
    expect(screen.getByText('Có 1 lần chi còn tiền trả trước chưa gắn hóa đơn.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lần chi còn tiền trả trước'), { target: { value: 'c2' } });
    fireEvent.change(screen.getByLabelText('Hóa đơn nhận tiền'), { target: { value: 'hd1' } });
    fireEvent.change(screen.getByLabelText('Số tiền đưa vào hóa đơn'), { target: { value: '20.000.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Phân bổ' }));
    await waitFor(() => expect(posted(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(posted(server, 'PUT')[0].body)).toEqual({ phanBo: [{ hoaDonId: 'hd0', soTien: '10000000' }, { hoaDonId: 'hd1', soTien: '20000000' }] });

    vi.spyOn(window, 'prompt').mockReturnValueOnce('Nhập nhầm số tiền (giả lập)');
    fireEvent.click(within(screen.getByRole('table', { name: 'Các lần chi cho nhà cung cấp' })).getAllByRole('button', { name: 'Hủy' })[0]);
    await waitFor(() => expect(posted(server).some((c) => c.url === '/api/chi-nha-cung-cap/c1/huy')).toBe(true));
    expect(jsonOf(posted(server).find((c) => c.url === '/api/chi-nha-cung-cap/c1/huy')!.body)).toEqual({ lyDo: 'Nhập nhầm số tiền (giả lập)' });
    unmount();

    // Giám đốc dự án chỉ xem: không có form ghi chi, không có nút hủy.
    mockServer({ '/api/toi': DIRECTOR, '/api/du-an/p1/chi-nha-cung-cap': PAYMENTS, '/api/du-an/p1/hoa-don-nha-cung-cap': [INVOICE] });
    render(<SupplierPayments projectId="p1" onChange={() => undefined} />);
    await screen.findByRole('table', { name: 'Các lần chi cho nhà cung cấp' });
    await waitFor(() => expect(screen.queryByText('Ghi chi tiền cho nhà cung cấp')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Hủy' })).toBeNull();
  });

  it('thủ kho lập phiếu điều chuyển sang kho khác của công trình; chọn điều chỉnh thì có nhắc phải ghi lý do và người khác duyệt', async () => {
    const server = mockServer({ '/api/vat-tu': MATERIALS, '/api/kho?projectId=p1': [WAREHOUSE, WAREHOUSE2], 'POST /api/kho/k1/phieu': () => ({ status: 201, body: { id: 'dc1' } }) });
    render(<OtherVoucherFormCard projectId="p1" warehouse={WAREHOUSE} />);
    fireEvent.click(screen.getByText('Điều chuyển, kiểm kê, điều chỉnh'));
    fireEvent.change(screen.getByLabelText('Loại phiếu'), { target: { value: 'DIEU_CHINH' } });
    expect(screen.getByText(/số âm là giảm tồn.*Phải ghi lý do và do người khác duyệt ghi sổ/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Kho nhận')).toBeNull();
    fireEvent.change(screen.getByLabelText('Loại phiếu'), { target: { value: 'DIEU_CHUYEN' } });
    const target = screen.getByLabelText('Kho nhận');
    await waitFor(() => expect(within(target).getAllByRole('option').map((o) => o.textContent)).toEqual(['Chọn kho nhận', 'KCT-02 — Kho bãi đúc giả lập'])); // không có chính kho này
    fireEvent.change(target, { target: { value: 'k2' } });
    fireEvent.change(screen.getByLabelText('Ngày phiếu'), { target: { value: '2026-10-20' } });
    await waitFor(() => expect(within(screen.getByLabelText('Vật tư trên phiếu 1')).getAllByRole('option')).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('Vật tư trên phiếu 1'), { target: { value: 'xm' } });
    fireEvent.change(screen.getByLabelText('Số lượng trên phiếu 1'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu' }));
    await waitFor(() => expect(window.location.hash).toBe('#/phieu-kho/dc1'));
    expect(jsonOf(posted(server)[0].body)).toEqual({ loai: 'DIEU_CHUYEN', ngay: '2026-10-20', khoNhanId: 'k2', lyDo: null, dong: [{ vatTuId: 'xm', soLuong: '5' }] });
  });

  it('phiếu xuất đã ghi sổ có form lập phiếu hoàn (không quá số đã xuất do máy chủ kiểm); phiếu cấp hộ có nhắc giảm khấu trừ; phiếu nháp thì chưa có', async () => {
    const server = mockServer({ '/api/toi': KEEPER, '/api/phieu-kho/px2': ISSUE_POSTED, '/api/tep*': [], 'POST /api/kho/k1/phieu': () => ({ status: 201, body: { id: 'ph1' } }) });
    const { unmount } = render(<StockVoucherPage id="px2" />);
    fireEvent.click(await screen.findByText('Lập phiếu hoàn kho theo phiếu xuất này'));
    expect(screen.getByText(/giảm khoản khấu trừ ở kỳ thanh toán còn nháp/)).toBeInTheDocument();
    expect(screen.getByText(/Đã xuất 2 tấn/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ngày hoàn kho'), { target: { value: '2026-10-20' } });
    fireEvent.change(screen.getByLabelText(/Số lượng hoàn — Xi măng PCB40 giả lập/), { target: { value: '0,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu hoàn' }));
    await waitFor(() => expect(window.location.hash).toBe('#/phieu-kho/ph1'));
    expect(jsonOf(posted(server)[0].body)).toEqual({ loai: 'PHIEU_HOAN', ngay: '2026-10-20', phieuGocId: 'px2', dong: [{ dongGocId: 'd1', soLuong: '0.5' }] });
    unmount();

    mockServer({ '/api/toi': KEEPER, '/api/phieu-kho/px2': { ...ISSUE_POSTED, trangThai: 'NHAP', ghiSoLuc: null }, '/api/tep*': [] });
    render(<StockVoucherPage id="px2" />);
    expect(await screen.findByRole('button', { name: 'Ghi sổ' })).toBeInTheDocument();
    expect(screen.queryByText('Lập phiếu hoàn kho theo phiếu xuất này')).toBeNull();
    expect(ReturnFormCard).toBeTypeOf('function');
  });
});
