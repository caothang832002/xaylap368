// M9-7 (docs/45 mục 5, 14): phần còn lại của màn hình vật tư – kho — sửa đơn mua nháp và phiếu kho nháp, nhập không theo đơn mua
// và ghi giá, duyệt ít hơn số đề xuất, sửa đề xuất, nhập định mức (tay, Excel) và ngưỡng, sổ kho, truy vết (bài kiểm thử 7), vật
// tư cấp hộ (bài 6), cấu hình mua hàng, công nợ toàn công ty, bản quét hóa đơn. Giao diện không tự tính; thủ kho không thấy giá (bài 8).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { CompanySupplierDebt, FreeReceiptFormCard, InvoiceAttachments, NormEditor, PurchasingConfigCard, StockLedger, SuppliedMaterials, VoucherTrace } from '../../app/web/src/pages/StockMore';
import { NormsTab, OrdersTab, RequisitionsTab, StockVoucherPage, VouchersTab } from '../../app/web/src/pages/StockPage';
import {
  bpToInput, canPriceVoucher, EMPTY_FREE_RECEIPT_FORM, ledgerPath, orderToEditForm, purchasingConfigToForm, requiredNormRate, requiredPercentBp, requisitionToForm, toApprovePayload, toFreeReceiptPayload, toNormPayload,
  toNormSettingPayload, toOrderEditPayload, toPricePayload, toPurchasingConfigPayload, toRequisitionPayload, toVoucherEditPayload, voucherToEditForm,
  type LedgerReport, type NormComparison, type NormList, type PurchaseOrder, type PurchasingConfig, type Requisition, type SuppliedReport, type SupplierDebtReport, type TraceReport, type Voucher,
} from '../../app/web/src/stock/model';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = 'p1') => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId, quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const KEEPER = role('THU_KHO', ['KHO_XEM', 'KHO_NHAP_XUAT']);
const SUPPLY = role('PHONG_VAT_TU', ['KHO_XEM', 'KHO_XEM_GIA', 'KHO_NHAP_XUAT', 'KHO_DINH_MUC_SUA', 'DON_MUA_LAP', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM']);
const ACCOUNTANT = role('KE_TOAN', ['KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM', 'CONG_NO_NCC_SUA']);
const DIRECTOR = role('GIAM_DOC_DU_AN', ['KHO_XEM', 'KHO_XEM_GIA', 'KHO_VUOT_DINH_MUC_DUYET', 'VAT_TU_DE_XUAT_DUYET', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM']);
const SITE_MANAGER = role('CHI_HUY_TRUONG', ['KHO_XEM', 'VAT_TU_DE_XUAT']);
const ADMIN = role('QUAN_TRI', ['NGUOI_DUNG_QUAN_LY', 'DON_MUA_XEM'], null);
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const sent = (server: ReturnType<typeof mockServer>, method: string) => server.calls.filter((c) => c.method === method);

const SUPPLIERS = [{ id: 'ncc1', ma: 'NCC-01', ten: 'Nhà cung cấp giả lập' }, { id: 'ncc2', ma: 'NCC-02', ten: 'Công ty thép giả lập' }];
const MATERIALS = [{ id: 'xm', ma: 'XM-PCB40', ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: null }, { id: 'thep', ma: 'THEP-D16', ten: 'Thép D16 giả lập', donVi: 'kg', nhom: null }];
const WAREHOUSE = { id: 'k1', projectId: 'p1', ma: 'KCT-01', ten: 'Kho công trình giả lập', loai: 'CONG_TRINH' as const, diaDiem: null, dangDung: true };
const ORDER_DRAFT: PurchaseOrder = {
  id: 'dm9', so: 'DM-0009', trangThai: 'NHAP', ngay: '2026-10-02T00:00:00.000Z', nhaCungCapId: 'ncc1', nhaCungCap: 'Nhà cung cấp giả lập', thueSuatPhanVan: 850, tongTruocThue: '105000000', tienThue: '8925000', tong: '113925000',
  dieuKhoanThanhToan: '30 ngày (giả lập)', ngayGiaoDuKien: '2026-10-08T00:00:00.000Z', nguoiLapId: 'u1', ghiChuQuyetDinh: 'Xem lại giá thép (giả lập)', lyDoDong: null, bacDuyet: { denGiaTri: '500000000', vaiTro: ['GIAM_DOC_DU_AN'] },
  dong: [
    { id: 'dl1', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '60.0000', donGia: '1500000', thanhTien: '90000000', daNhan: '0.0000', conNhan: '60.0000', soDeXuat: 'DX-0001', dongDeXuatId: 'l1', goiYGia: null },
    { id: 'dl2', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', donVi: 'kg', soLuong: '1000.5000', donGia: '15000', thanhTien: '15007500', daNhan: '0.0000', conNhan: '1000.5000', soDeXuat: 'DX-0001', dongDeXuatId: 'l2', goiYGia: null },
  ],
  phieuNhap: [],
};
const header = { projectId: 'p1', khoId: 'k1', khoNhanId: null, nhaCungCapId: null, donMuaId: null, soChungTu: null, doiTuongXuat: null, hangMucId: null, toDoi: null, hopDongThauPhuId: null, lyDo: null, ghiChu: null, nguoiLapId: 'u9', ghiSoLuc: null, nguoiDuyetVuotDinhMucId: null };
const line = { soLuongChungTu: null, chenhLechChungTu: null, coDonGia: true, soLo: null, mucVuotDinhMuc: null };
const ISSUE_DRAFT: Voucher = {
  ...header, id: 'px1', loai: 'PHIEU_XUAT', soPhieu: 'PX-KCT-01-0003', trangThai: 'NHAP', ngay: '2026-10-12T00:00:00.000Z', doiTuongXuat: 'HANG_MUC', hangMucId: 'hm1', lyDo: 'Đổ bù thân trụ (giả lập)', daCheGia: true, tongGiaTri: null,
  dong: [
    { ...line, id: 'd1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '12.5000', donGia: null, giaTri: null, dongBoqKey: 'boq1' },
    { ...line, id: 'd2', vatTuId: 'thep', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', donVi: 'kg', soLuong: '200.0000', donGia: null, giaTri: null },
  ],
};
const FREE_RECEIPT_DRAFT: Voucher = {
  ...header, id: 'pn5', loai: 'PHIEU_NHAP', soPhieu: 'PN-KCT-01-0005', trangThai: 'NHAP', ngay: '2026-10-20T00:00:00.000Z', soChungTu: 'BBGN giả lập 05', lyDo: 'Chủ đầu tư cấp (giả lập)', daCheGia: false, tongGiaTri: null,
  dong: [
    { ...line, id: 'd1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '10.0000', donGia: null, giaTri: null, coDonGia: false, soLo: 'LÔ-GL-05' },
    { ...line, id: 'd2', vatTuId: 'thep', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', donVi: 'kg', soLuong: '500.0000', donGia: '15000', giaTri: null },
  ],
};
const ISSUE_POSTED: Voucher = { ...ISSUE_DRAFT, id: 'px2', soPhieu: 'PX-KCT-01-0002', trangThai: 'DA_GHI_SO', ghiSoLuc: '2026-10-12T09:00:00.000Z' };
const REQUISITION: Requisition = {
  id: 'dx1', so: 'DX-0001', trangThai: 'CHO_DUYET', ngay: '2026-10-01T00:00:00.000Z', ghiChu: 'Vật tư đổ trụ T2 (giả lập)', giaiTrinh: null, nguoiLapId: 'u9', ghiChuQuyetDinh: null, vuotNhuCau: false,
  dong: [
    { id: 'l1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '100.0000', soLuongDuyet: null, ngayCan: '2026-10-10T00:00:00.000Z', ghiChu: 'Giao buổi sáng', hangMucId: 'hm1', dongBoqKey: 'boq1', daDatMua: '0.0000', daNhan: '0.0000', conDuocMua: null, donMua: [], dinhMuc: null },
    { id: 'l2', vatTuId: 'thep', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', donVi: 'kg', soLuong: '4000.0000', soLuongDuyet: null, ngayCan: null, ghiChu: null, daDatMua: '0.0000', daNhan: '0.0000', conDuocMua: null, donMua: [], dinhMuc: null },
  ],
};
const NORM_LIST: NormList = {
  phienBanId: 'v2',
  dong: [
    { dongBoqKey: 'boq1', ma: 'AF.11213', noiDung: 'Bê tông bệ trụ', donVi: 'm3', khoiLuong: '800.0000', vatTu: [{ vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', dinhMuc: '0.400000', cuaPhienBanNay: false, nhuCau: '320.0000' }] },
    { dongBoqKey: 'boq2', ma: null, noiDung: 'Cốt thép bệ trụ', donVi: 'tấn', khoiLuong: '96.5000', vatTu: [{ vatTuId: 'thep', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', donVi: 'kg', dinhMuc: '1020.000000', cuaPhienBanNay: true, nhuCau: '98430.0000' }] },
  ],
};
const CONTRACT = { id: 'c1', versions: [{ id: 'v1', seq: 1, kind: 'GOC', number: null, status: 'HIEU_LUC' }, { id: 'v2', seq: 2, kind: 'PHU_LUC', number: 'PL01', status: 'HIEU_LUC' }, { id: 'v3', seq: 3, kind: 'PHU_LUC', number: 'PL02', status: 'NHAP' }, { id: 'v4', seq: 4, kind: 'PHU_LUC', number: 'PL03', status: 'HUY' }] };
const COMPARISON: NormComparison = { ngay: '2026-11-27T00:00:00.000Z', cauHinh: { mucCanhBaoPhanVan: 10000, mucCanDuyetPhanVan: 10500, coSo: 'NHAT_KY_XAC_NHAN', laMacDinh: true }, dong: [], theoVatTu: [] };
const CONFIG: PurchasingConfig = { bacDuyet: [{ denGiaTri: '500000000', vaiTro: ['GIAM_DOC_DU_AN'] }, { denGiaTri: null, vaiTro: ['BAN_GIAM_DOC'] }], dungSaiNhanVuotPhanVan: 0, nguongLechGiaPhanVan: 1000, dungSaiHoaDonSoLuongPhanVan: 0, dungSaiHoaDonGiaPhanVan: 50, canhBaoChiaNho: true, chiaNhoSoNgay: 30, chiaNhoMucTien: null };

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M9-7: hàm thuần', () => {
  it('phần trăm và định mức người dùng gõ: chỉ thao tác chữ số, không qua số thực', () => {
    expect([bpToInput(1000), bpToInput(850), bpToInput(10500), bpToInput(0), bpToInput(5), bpToInput(null)]).toEqual(['10', '8,5', '105', '0', '0,05', '']);
    expect([requiredPercentBp('105', 'Mức cần duyệt'), requiredPercentBp(' 102,5 % ', 'Mức'), requiredPercentBp('0', 'Dung sai')]).toEqual([10500, 10250, 0]);
    expect(() => requiredPercentBp('', 'Mức cảnh báo')).toThrow('Cần nhập mức cảnh báo.');
    expect(() => requiredPercentBp('2', 'Dung sai', 100)).toThrow(/từ 0 đến 1,/);
    expect(() => requiredPercentBp('một trăm', 'Mức cảnh báo')).toThrow(/số phần trăm/);
    expect([requiredNormRate('0,35'), requiredNormRate(' 1020 '), requiredNormRate('0.000001'), requiredNormRate('0')]).toEqual(['0.35', '1020', '0.000001', '0']);
    expect(() => requiredNormRate('')).toThrow('Cần nhập định mức.');
    expect(() => requiredNormRate('0,1234567')).toThrow(/tối đa 6 chữ số lẻ/);
    expect(() => requiredNormRate('-1')).toThrow(/không âm/);
    expect(toNormPayload({ dongBoqKey: 'boq1', vatTuId: 'xm', dinhMuc: '0,4' })).toEqual({ nguon: 'Nhập tay trên màn hình', dong: [{ dongBoqKey: 'boq1', vatTuId: 'xm', dinhMuc: '0.4' }] });
    expect(() => toNormPayload({ dongBoqKey: '', vatTuId: 'xm', dinhMuc: '1' })).toThrow('Cần chọn dòng BOQ.');
    expect(() => toNormPayload({ dongBoqKey: 'boq1', vatTuId: '', dinhMuc: '1' })).toThrow('Cần chọn vật tư.');
  });

  it('ngưỡng vượt định mức: mức cần duyệt không thấp hơn mức cảnh báo, không nhận 0%', () => {
    expect(toNormSettingPayload({ canhBao: '100', canDuyet: '110', coSo: 'KHOI_LUONG_HOP_DONG' })).toEqual({ mucCanhBaoPhanVan: 10000, mucCanDuyetPhanVan: 11000, coSo: 'KHOI_LUONG_HOP_DONG' });
    expect(() => toNormSettingPayload({ canhBao: '105', canDuyet: '100', coSo: 'NHAT_KY_XAC_NHAN' })).toThrow('Mức cần duyệt không được thấp hơn mức cảnh báo.');
    expect(() => toNormSettingPayload({ canhBao: '0', canDuyet: '100', coSo: 'NHAT_KY_XAC_NHAN' })).toThrow('Ngưỡng phải lớn hơn 0%.');
    expect(() => toNormSettingPayload({ canhBao: '100', canDuyet: '105', coSo: '' })).toThrow('Cần chọn cơ sở so sánh.');
  });

  it('sửa đơn mua nháp: điền sẵn theo đơn, gửi lại cả đơn theo dòng đề xuất; xóa trống số lượng là bỏ dòng; không gửi thành tiền', () => {
    const form = orderToEditForm(ORDER_DRAFT);
    expect(form).toEqual({ nhaCungCapId: 'ncc1', ngay: '2026-10-02', thueSuat: '8,5', ngayGiaoDuKien: '2026-10-08', dieuKhoanThanhToan: '30 ngày (giả lập)', dong: { dl1: { soLuong: '60', donGia: '1500000' }, dl2: { soLuong: '1000,5', donGia: '15000' } } });
    const payload = toOrderEditPayload(ORDER_DRAFT, { ...form, dong: { dl1: { soLuong: '50', donGia: '1.450.000' }, dl2: { soLuong: '', donGia: '15000' } } });
    expect(payload).toEqual({ ngay: '2026-10-02', nhaCungCapId: 'ncc1', thueSuatPhanVan: 850, dieuKhoanThanhToan: '30 ngày (giả lập)', ngayGiaoDuKien: '2026-10-08', dong: [{ dongDeXuatId: 'l1', soLuong: '50', donGia: '1450000' }] });
    expect(JSON.stringify(payload)).not.toMatch(/thanhTien|tong/);
    expect(() => toOrderEditPayload(ORDER_DRAFT, { ...form, dong: {} })).toThrow(/Đơn mua phải còn ít nhất một dòng/);
    expect(() => toOrderEditPayload(ORDER_DRAFT, { ...form, dong: { dl1: { soLuong: '50', donGia: '' } } })).toThrow('Cần nhập đơn giá Xi măng PCB40 giả lập.');
    expect(() => toOrderEditPayload({ ...ORDER_DRAFT, dong: [{ ...ORDER_DRAFT.dong[0], dongDeXuatId: undefined }] }, form)).toThrow(/không còn nối với đề xuất/);
  });

  it('sửa phiếu kho nháp: giữ nguyên người nhận, dòng BOQ; người không xem giá không gửi giá; người xem giá gửi lại đúng giá đang có', () => {
    const form = voucherToEditForm(ISSUE_DRAFT);
    expect(form).toEqual({ ngay: '2026-10-12', soChungTu: '', lyDo: 'Đổ bù thân trụ (giả lập)', dong: { d1: { soLuong: '12,5', soLo: '', dongBoqKey: 'boq1' }, d2: { soLuong: '200', soLo: '', dongBoqKey: '' } } }); // M9-8: phiếu xuất mang theo dòng BOQ đang gắn
    const payload = toVoucherEditPayload(ISSUE_DRAFT, { ...form, ngay: '2026-10-13', dong: { d1: { soLuong: '10', soLo: '' }, d2: { soLuong: ' ', soLo: '' } } });
    expect(payload).toMatchObject({ ngay: '2026-10-13', doiTuongXuat: 'HANG_MUC', hangMucId: 'hm1', lyDo: 'Đổ bù thân trụ (giả lập)', donMuaId: null, phieuGocId: null });
    expect(payload.dong).toEqual([{ id: 'd1', vatTuId: 'xm', soLuong: '10', soLo: null, dongBoqKey: 'boq1' }]);
    expect(JSON.stringify(payload)).not.toMatch(/donGia/); // phiếu xuất tính theo giá trên sổ; thủ kho không gửi giá (bài kiểm thử 8)
    expect(() => toVoucherEditPayload(ISSUE_DRAFT, { ...form, dong: {} })).toThrow(/Phiếu phải còn ít nhất một dòng/);
    expect(() => toVoucherEditPayload(ISSUE_DRAFT, { ...form, dong: { d1: { soLuong: '0', soLo: '' } } })).toThrow('Số lượng Xi măng PCB40 giả lập phải lớn hơn 0.');
    expect(() => toVoucherEditPayload(ISSUE_DRAFT, { ...form, ngay: '' })).toThrow('Cần nhập ngày phiếu.');

    // Phiếu nhập không theo đơn mua, người sửa xem được giá: gửi lại đúng đơn giá đang có để máy chủ không xóa giá.
    const receipt = toVoucherEditPayload(FREE_RECEIPT_DRAFT, voucherToEditForm(FREE_RECEIPT_DRAFT));
    expect(receipt.dong).toEqual([{ id: 'd1', vatTuId: 'xm', soLuong: '10', soLo: 'LÔ-GL-05' }, { id: 'd2', vatTuId: 'thep', soLuong: '500', soLo: null, donGia: '15000' }]);
    // Phiếu nhập theo đơn mua: giá của đơn mua, không gửi giá và giữ mối nối dòng đơn mua.
    const byOrder: Voucher = { ...FREE_RECEIPT_DRAFT, donMuaId: 'dm1', nhaCungCapId: 'ncc1', dong: [{ ...FREE_RECEIPT_DRAFT.dong[1], dongDonMuaId: 'dl2' }] };
    expect(toVoucherEditPayload(byOrder, voucherToEditForm(byOrder))).toMatchObject({ donMuaId: 'dm1', nhaCungCapId: null, dong: [{ id: 'd2', vatTuId: 'thep', soLuong: '500', soLo: null, dongDonMuaId: 'dl2' }] });
    // Phiếu điều chỉnh: số âm giữ dấu, phải có lý do; kiểm kê nhận số 0.
    const adjust: Voucher = { ...FREE_RECEIPT_DRAFT, loai: 'DIEU_CHINH', daCheGia: true, dong: [{ ...FREE_RECEIPT_DRAFT.dong[0], soLuong: '-2.5000' }] };
    expect(voucherToEditForm(adjust).dong.d1.soLuong).toBe('-2,5');
    expect(toVoucherEditPayload(adjust, voucherToEditForm(adjust)).dong[0]).toMatchObject({ soLuong: '-2.5' });
    expect(() => toVoucherEditPayload(adjust, { ...voucherToEditForm(adjust), lyDo: ' ' })).toThrow('Phiếu điều chỉnh phải ghi lý do.');
    expect(toVoucherEditPayload({ ...adjust, loai: 'KIEM_KE' }, { ...voucherToEditForm(adjust), dong: { d1: { soLuong: '0', soLo: '' } } }).dong[0]).toMatchObject({ soLuong: '0' });
  });

  it('phiếu nhập không theo đơn mua: phải ghi lý do; đơn giá chỉ gửi khi người lập được ghi giá (bài kiểm thử 8)', () => {
    const form = { ...EMPTY_FREE_RECEIPT_FORM, ngay: '2026-10-20', lyDo: ' Chủ đầu tư cấp ', soChungTu: ' BBGN 05 ', dong: [{ vatTuId: 'xm', soLuong: '10,5', soLo: ' LÔ-05 ', donGia: '1.500.000' }, { vatTuId: '', soLuong: '', soLo: '', donGia: '' }] };
    expect(toFreeReceiptPayload(form, true)).toEqual({ loai: 'PHIEU_NHAP', ngay: '2026-10-20', nhaCungCapId: null, soChungTu: 'BBGN 05', lyDo: 'Chủ đầu tư cấp', dong: [{ vatTuId: 'xm', soLuong: '10.5', soLo: 'LÔ-05', donGia: '1500000' }] });
    expect(JSON.stringify(toFreeReceiptPayload(form, false))).not.toMatch(/donGia/);
    expect(toFreeReceiptPayload(form, true)).not.toHaveProperty('donMuaId');
    expect(() => toFreeReceiptPayload({ ...form, lyDo: '' }, true)).toThrow(/phải ghi lý do/);
    expect(() => toFreeReceiptPayload({ ...form, ngay: '' }, true)).toThrow('Cần nhập ngày nhập kho.');
    expect(() => toFreeReceiptPayload({ ...form, dong: [] }, true)).toThrow('Phiếu nhập phải có ít nhất một dòng vật tư.');
    expect(() => toFreeReceiptPayload({ ...form, dong: [{ vatTuId: '', soLuong: '5', soLo: '', donGia: '' }] }, true)).toThrow('Dòng 1: cần chọn vật tư.');

    expect([canPriceVoucher(FREE_RECEIPT_DRAFT), canPriceVoucher({ ...FREE_RECEIPT_DRAFT, donMuaId: 'dm1' }), canPriceVoucher({ ...FREE_RECEIPT_DRAFT, trangThai: 'DA_GHI_SO' }), canPriceVoucher(ISSUE_DRAFT), canPriceVoucher({ ...FREE_RECEIPT_DRAFT, loai: 'KIEM_KE' })]).toEqual([true, false, false, false, true]);
    expect(toPricePayload(FREE_RECEIPT_DRAFT, { d1: '1.500.000', d2: '' })).toEqual({ dong: [{ id: 'd1', donGia: '1500000' }] });
    expect(() => toPricePayload(FREE_RECEIPT_DRAFT, {})).toThrow('Cần ghi đơn giá cho ít nhất một dòng.');
    expect(() => toPricePayload(FREE_RECEIPT_DRAFT, { d1: '1500,5' })).toThrow(/số nguyên đồng/);
  });

  it('duyệt đề xuất từng dòng và sửa đề xuất: để trống là duyệt đủ, 0 là không duyệt; sửa giữ hạng mục, dòng BOQ, ghi chú của dòng', () => {
    expect(toApprovePayload(REQUISITION, {}, '')).toEqual({ ghiChu: null });
    expect(toApprovePayload(REQUISITION, { l1: '80,5', l2: '0' }, ' Thép chờ đợt sau ')).toEqual({ ghiChu: 'Thép chờ đợt sau', dong: [{ id: 'l1', soLuongDuyet: '80.5' }, { id: 'l2', soLuongDuyet: '0' }] });
    expect(() => toApprovePayload(REQUISITION, { l1: 'nhiều' }, '')).toThrow(/Số lượng duyệt Xi măng PCB40 giả lập phải là số/);
    const form = requisitionToForm(REQUISITION);
    expect(form.dong[0]).toEqual({ vatTuId: 'xm', soLuong: '100', ngayCan: '2026-10-10', hangMucId: 'hm1', dongBoqKey: 'boq1', ghiChu: 'Giao buổi sáng' });
    expect(toRequisitionPayload({ ...form, dong: [{ ...form.dong[0], soLuong: '90' }, { ...form.dong[1], vatTuId: '', soLuong: '' }] })).toEqual({
      ngay: '2026-10-01', ghiChu: 'Vật tư đổ trụ T2 (giả lập)', giaiTrinh: null, dong: [{ vatTuId: 'xm', soLuong: '90', ngayCan: '2026-10-10', hangMucId: 'hm1', dongBoqKey: 'boq1', ghiChu: 'Giao buổi sáng' }],
    });
  });

  it('cấu hình mua hàng: đúng một bậc cuối không giới hạn, mỗi bậc có người duyệt, hạn mức không trùng; đường dẫn sổ kho theo bộ lọc', () => {
    const form = purchasingConfigToForm(CONFIG);
    expect(form).toEqual({ bacDuyet: [{ denGiaTri: '500000000', vaiTro: ['GIAM_DOC_DU_AN'] }, { denGiaTri: '', vaiTro: ['BAN_GIAM_DOC'] }], nhanVuot: '0', lechGia: '10', hoaDonSoLuong: '0', hoaDonGia: '0,5', canhBaoChiaNho: true, chiaNhoSoNgay: '30', chiaNhoMucTien: '' });
    expect(toPurchasingConfigPayload({ ...form, bacDuyet: [{ denGiaTri: '200.000.000', vaiTro: ['GIAM_DOC_DU_AN'] }, form.bacDuyet[1]], nhanVuot: '2' })).toEqual({
      bacDuyet: [{ denGiaTri: '200000000', vaiTro: ['GIAM_DOC_DU_AN'] }, { denGiaTri: null, vaiTro: ['BAN_GIAM_DOC'] }], dungSaiNhanVuotPhanVan: 200, nguongLechGiaPhanVan: 1000, dungSaiHoaDonSoLuongPhanVan: 0, dungSaiHoaDonGiaPhanVan: 50, canhBaoChiaNho: true, chiaNhoSoNgay: 30, chiaNhoMucTien: null,
    });
    // GY-0041b: cảnh báo chia nhỏ đơn mua.
    expect(toPurchasingConfigPayload({ ...form, canhBaoChiaNho: false, chiaNhoSoNgay: '7', chiaNhoMucTien: '20.000.000' })).toMatchObject({ canhBaoChiaNho: false, chiaNhoSoNgay: 7, chiaNhoMucTien: '20000000' });
    expect(() => toPurchasingConfigPayload({ ...form, chiaNhoSoNgay: '0' })).toThrow('Số ngày cộng dồn đơn mua phải là số nguyên từ 1 đến 366.');
    expect(() => toPurchasingConfigPayload({ ...form, bacDuyet: [form.bacDuyet[0]] })).toThrow(/đúng một bậc cuối không giới hạn/);
    expect(() => toPurchasingConfigPayload({ ...form, bacDuyet: [...form.bacDuyet, { denGiaTri: '', vaiTro: ['KE_TOAN_TRUONG'] }] })).toThrow(/đúng một bậc cuối không giới hạn/);
    expect(() => toPurchasingConfigPayload({ ...form, bacDuyet: [form.bacDuyet[0], { denGiaTri: '500.000.000', vaiTro: ['KE_TOAN_TRUONG'] }, form.bacDuyet[1]] })).toThrow('Các hạn mức không được trùng nhau.');
    expect(() => toPurchasingConfigPayload({ ...form, bacDuyet: [{ denGiaTri: '1000', vaiTro: [] }, form.bacDuyet[1]] })).toThrow('Bậc duyệt 1: cần chọn ít nhất một vai trò duyệt.');
    expect(() => toPurchasingConfigPayload({ ...form, hoaDonGia: '101' })).toThrow(/Dung sai đơn giá hóa đơn phải là số phần trăm từ 0 đến 100/);

    expect(ledgerPath('k1', { vatTuId: '', tu: '', den: '' })).toBe('/kho/k1/so-kho');
    expect(ledgerPath('k1', { vatTuId: 'xm', tu: '2026-10-01', den: '2026-10-31' })).toBe('/kho/k1/so-kho?vatTuId=xm&tu=2026-10-01&den=2026-10-31');
    expect(() => ledgerPath('k1', { vatTuId: '', tu: '2026-10-31', den: '2026-10-01' })).toThrow(/không được trước/);
  });
});

describe('M9-7: màn hình', () => {
  it('phòng vật tư sửa đơn mua nháp ngay trên trang đơn; đơn không còn nháp thì không có form sửa', async () => {
    const server = mockServer({ '/api/toi': SUPPLY, '/api/du-an/p1/don-mua': [], '/api/don-mua/dm9': ORDER_DRAFT, '/api/nha-cung-cap': SUPPLIERS, '/api/cau-hinh/mua-hang': CONFIG, 'PUT /api/don-mua/dm9': { ...ORDER_DRAFT, tong: '1' } });
    const { unmount } = render(<OrdersTab projectId="p1" orderId="dm9" />);
    fireEvent.click(await screen.findByText('Sửa đơn mua nháp'));
    const quantity = screen.getByLabelText('Sửa số lượng mua Xi măng PCB40 giả lập') as HTMLInputElement;
    expect(quantity.value).toBe('60');
    expect((screen.getByLabelText('Sửa đơn giá Thép D16 giả lập') as HTMLInputElement).value).toBe('15000');
    expect((screen.getByLabelText(/Thuế suất GTGT của đơn/) as HTMLInputElement).value).toBe('8,5');
    fireEvent.change(quantity, { target: { value: '55' } });
    fireEvent.change(screen.getByLabelText('Sửa số lượng mua Thép D16 giả lập'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu đơn mua đã sửa' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(sent(server, 'PUT')[0].url).toBe('/api/don-mua/dm9');
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({ ngay: '2026-10-02', nhaCungCapId: 'ncc1', thueSuatPhanVan: 850, dieuKhoanThanhToan: '30 ngày (giả lập)', ngayGiaoDuKien: '2026-10-08', dong: [{ dongDeXuatId: 'l1', soLuong: '55', donGia: '1500000' }] });
    unmount();

    mockServer({ '/api/toi': SUPPLY, '/api/du-an/p1/don-mua': [], '/api/don-mua/dm9': { ...ORDER_DRAFT, trangThai: 'CHO_DUYET' } });
    render(<OrdersTab projectId="p1" orderId="dm9" />);
    expect(await screen.findByText(/Đơn mua DM-0009/)).toBeInTheDocument();
    expect(screen.queryByText('Sửa đơn mua nháp')).toBeNull();
  });

  it('thủ kho sửa phiếu xuất nháp: không có ô giá nào, gửi lại đủ người nhận; phiếu đã ghi sổ không có form sửa (bài kiểm thử 8)', async () => {
    const server = mockServer({ '/api/toi': KEEPER, '/api/phieu-kho/px1': ISSUE_DRAFT, '/api/tep': [], 'PUT /api/phieu-kho/px1': ISSUE_DRAFT });
    const { unmount } = render(<StockVoucherPage id="px1" />);
    fireEvent.click(await screen.findByText('Sửa phiếu nháp'));
    expect((screen.getByLabelText('Sửa số lượng Xi măng PCB40 giả lập') as HTMLInputElement).value).toBe('12,5');
    expect(screen.queryByText('Ghi đơn giá cho phiếu')).toBeNull();
    expect(screen.queryByLabelText(/Đơn giá/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Sửa số lượng Xi măng PCB40 giả lập'), { target: { value: '11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu phiếu đã sửa' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    const body = jsonOf(sent(server, 'PUT')[0].body);
    expect(body).toMatchObject({ ngay: '2026-10-12', doiTuongXuat: 'HANG_MUC', hangMucId: 'hm1' });
    expect(body.dong).toEqual([{ id: 'd1', vatTuId: 'xm', soLuong: '11', soLo: null, dongBoqKey: 'boq1' }, { id: 'd2', vatTuId: 'thep', soLuong: '200', soLo: null }]);
    expect(String(sent(server, 'PUT')[0].body)).not.toMatch(/donGia/);
    unmount();

    mockServer({ '/api/toi': KEEPER, '/api/phieu-kho/px2': ISSUE_POSTED, '/api/tep': [] });
    render(<StockVoucherPage id="px2" />);
    expect(await screen.findByText('Truy vết nguồn gốc vật tư')).toBeInTheDocument();
    expect(screen.queryByText('Sửa phiếu nháp')).toBeNull();
  });

  it('nhập kho không theo đơn mua: thủ kho không có ô đơn giá và không gọi danh sách nhà cung cấp; phòng vật tư ghi được giá (bài kiểm thử 8)', async () => {
    const server = mockServer({ '/api/toi': KEEPER, '/api/vat-tu': MATERIALS, 'POST /api/kho/k1/phieu': () => ({ status: 201, body: { id: 'pn9' } }) });
    const { unmount } = render(<FreeReceiptFormCard projectId="p1" warehouse={WAREHOUSE} />);
    fireEvent.click(screen.getByText('Nhập kho không theo đơn mua'));
    await waitFor(() => expect(within(screen.getByLabelText('Vật tư nhập 1')).getAllByRole('option')).toHaveLength(3));
    expect(screen.queryByLabelText(/Đơn giá nhập/)).toBeNull();
    expect(screen.queryByLabelText(/Bên giao hàng/)).toBeNull();
    expect(screen.getByText(/Bạn lập phiếu không có giá/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ngày nhập (không theo đơn)'), { target: { value: '2026-10-20' } });
    fireEvent.change(screen.getByLabelText('Vật tư nhập 1'), { target: { value: 'xm' } });
    fireEvent.change(screen.getByLabelText('Số lượng nhập 1'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu nhập không theo đơn' }));
    expect(await screen.findByText(/phải ghi lý do \(nguồn hàng\)/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lý do, nguồn hàng'), { target: { value: 'Chủ đầu tư cấp (giả lập)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu nhập không theo đơn' }));
    await waitFor(() => expect(window.location.hash).toBe('#/phieu-kho/pn9'));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ loai: 'PHIEU_NHAP', ngay: '2026-10-20', nhaCungCapId: null, soChungTu: null, lyDo: 'Chủ đầu tư cấp (giả lập)', dong: [{ vatTuId: 'xm', soLuong: '10', soLo: null }] });
    expect(server.calls.some((c) => c.url.includes('/nha-cung-cap'))).toBe(false);
    unmount();

    mockServer({ '/api/toi': SUPPLY, '/api/vat-tu': MATERIALS, '/api/nha-cung-cap': SUPPLIERS });
    render(<FreeReceiptFormCard projectId="p1" warehouse={WAREHOUSE} />);
    expect(await screen.findByLabelText('Đơn giá nhập 1')).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByLabelText('Bên giao hàng (nếu có)')).getAllByRole('option')).toHaveLength(3));
  });

  it('người được xem giá ghi đơn giá cho phiếu nhập nháp không theo đơn mua; có nhắc dòng chưa có giá', async () => {
    const server = mockServer({ '/api/toi': SUPPLY, '/api/phieu-kho/pn5': FREE_RECEIPT_DRAFT, '/api/tep': [], 'PUT /api/phieu-kho/pn5/gia': FREE_RECEIPT_DRAFT });
    render(<StockVoucherPage id="pn5" />);
    fireEvent.click(await screen.findByText('Ghi đơn giá cho phiếu'));
    expect(screen.getByText(/còn dòng chưa có đơn giá/)).toBeInTheDocument();
    const price = screen.getByLabelText('Đơn giá nhập Xi măng PCB40 giả lập') as HTMLInputElement;
    expect(price.value).toBe('');
    expect((screen.getByLabelText('Đơn giá nhập Thép D16 giả lập') as HTMLInputElement).value).toBe('15000');
    fireEvent.change(price, { target: { value: '1.500.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi đơn giá' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(sent(server, 'PUT')[0].url).toBe('/api/phieu-kho/pn5/gia');
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({ dong: [{ id: 'd1', donGia: '1500000' }, { id: 'd2', donGia: '15000' }] });
  });

  it('giám đốc dự án duyệt ít hơn số đề xuất ở từng dòng; chỉ huy trưởng sửa đề xuất bị từ chối để gửi lại', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const server = mockServer({ '/api/toi': DIRECTOR, '/api/du-an/p1/de-xuat-vat-tu': [], '/api/de-xuat-vat-tu/dx1': REQUISITION, 'POST /api/de-xuat-vat-tu/dx1/duyet': { ...REQUISITION, trangThai: 'DA_DUYET' } });
    const { unmount } = render(<RequisitionsTab projectId="p1" requisitionId="dx1" />);
    fireEvent.click(await screen.findByText('Duyệt theo số lượng từng dòng'));
    expect(screen.queryByText(/Sửa đề xuất/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Số lượng duyệt Xi măng PCB40 giả lập'), { target: { value: '80' } });
    fireEvent.change(screen.getByLabelText('Ý kiến người duyệt'), { target: { value: 'Duyệt đợt 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Duyệt theo số đã ghi' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ ghiChu: 'Duyệt đợt 1', dong: [{ id: 'l1', soLuongDuyet: '80' }] });
    unmount();

    const rejected = { ...REQUISITION, trangThai: 'TU_CHOI' as const, ghiChuQuyetDinh: 'Giảm xi măng (giả lập)' };
    const second = mockServer({ '/api/toi': SITE_MANAGER, '/api/du-an/p1/de-xuat-vat-tu': [], '/api/de-xuat-vat-tu/dx1': rejected, '/api/vat-tu': MATERIALS, 'PUT /api/de-xuat-vat-tu/dx1': { ...REQUISITION, trangThai: 'NHAP' } });
    render(<RequisitionsTab projectId="p1" requisitionId="dx1" />);
    fireEvent.click(await screen.findByText('Sửa đề xuất bị từ chối để gửi lại'));
    expect(screen.queryByText('Duyệt theo số lượng từng dòng')).toBeNull();
    const quantity = screen.getByLabelText('Sửa số lượng 1') as HTMLInputElement;
    expect(quantity.value).toBe('100');
    fireEvent.change(quantity, { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu đề xuất đã sửa' }));
    await waitFor(() => expect(sent(second, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(second, 'PUT')[0].body).dong).toEqual([{ vatTuId: 'xm', soLuong: '80', ngayCan: '2026-10-10', hangMucId: 'hm1', dongBoqKey: 'boq1', ghiChu: 'Giao buổi sáng' }, { vatTuId: 'thep', soLuong: '4000', ngayCan: null }]);
  });

  it('nhập định mức tay theo phiên bản hợp đồng: mặc định phiên bản hiệu lực mới nhất, sửa và bỏ định mức riêng; bảng không có giá', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const server = mockServer({ '/api/hop-dong/c1': CONTRACT, '/api/phien-ban/v2/dinh-muc': NORM_LIST, '/api/phien-ban/v3/dinh-muc': { phienBanId: 'v3', dong: [] }, '/api/vat-tu': MATERIALS, 'PUT /api/phien-ban/v2/dinh-muc': NORM_LIST });
    const onChange = vi.fn();
    render(<NormEditor contractId="c1" onChange={onChange} />);
    const version = (await screen.findByLabelText('Ghi định mức cho phiên bản')) as HTMLSelectElement;
    expect(version.value).toBe('v2');
    expect(within(version).getAllByRole('option').map((o) => o.textContent)).toEqual(['Bản gốc — Hiệu lực', 'Phụ lục PL01 — Hiệu lực', 'Phụ lục PL02 — Nháp']); // phụ lục đã hủy không có
    const table = await screen.findByRole('table', { name: 'Định mức của phiên bản đang chọn' });
    expect(within(table).getByText('AF.11213 — Bê tông bệ trụ').closest('tr')).toHaveTextContent('0,400000');
    expect(within(table).getByText('AF.11213 — Bê tông bệ trụ').closest('tr')).toHaveTextContent('Kế thừa');
    expect(within(table).getAllByRole('button', { name: 'Bỏ' })).toHaveLength(1); // chỉ định mức ghi riêng ở phiên bản này mới bỏ được
    expect(table.textContent).not.toMatch(/đồng|giá/i);

    fireEvent.click(within(table).getAllByRole('button', { name: 'Sửa' })[0]);
    expect((screen.getByLabelText('Dòng BOQ ghi định mức') as HTMLSelectElement).value).toBe('boq1');
    const rate = screen.getByLabelText('Định mức trên một đơn vị khối lượng') as HTMLInputElement;
    expect(rate.value).toBe('0,400000');
    fireEvent.change(rate, { target: { value: '0,42' } });
    await waitFor(() => expect(within(screen.getByLabelText('Vật tư của định mức')).getAllByRole('option')).toHaveLength(3));
    fireEvent.change(screen.getByLabelText('Vật tư của định mức'), { target: { value: 'xm' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi định mức' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({ nguon: 'Nhập tay trên màn hình', dong: [{ dongBoqKey: 'boq1', vatTuId: 'xm', dinhMuc: '0.42' }] });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));

    fireEvent.click(within(await screen.findByRole('table', { name: 'Định mức của phiên bản đang chọn' })).getByRole('button', { name: 'Bỏ' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(2));
    expect(jsonOf(sent(server, 'PUT')[1].body).dong).toEqual([{ dongBoqKey: 'boq2', vatTuId: 'thep', dinhMuc: null }]);

    fireEvent.change(screen.getByLabelText('Ghi định mức cho phiên bản'), { target: { value: 'v3' } });
    expect(await screen.findByText('Phiên bản này chưa có định mức nào.')).toBeInTheDocument();
  });

  it('nhập định mức từ Excel: luôn đọc thử trước; tệp còn lỗi thì không có nút ghi; hết lỗi mới ghi được', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    let hasErrors = true;
    const server = mockServer({
      '/api/hop-dong/c1': CONTRACT, '/api/phien-ban/v2/dinh-muc': NORM_LIST, '/api/vat-tu': MATERIALS,
      'POST /api/phien-ban/v2/dinh-muc/nhap-excel': (_init: RequestInit | undefined, url: string) => ({ status: 201, body: { trangTinh: 'Định mức', soDongDoc: 3, soCapDinhMuc: hasErrors ? 2 : 3, loi: hasErrors ? ['Dòng 4: không có vật tư mã "CAT-VANG" trong danh mục.'] : [], daGhi: url.includes('ghi=1') } }),
    });
    render(<NormEditor contractId="c1" onChange={vi.fn()} />);
    const input = (await screen.findByLabelText('Tệp Excel định mức')) as HTMLInputElement;
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử tệp' }));
    expect(await screen.findByText('Chưa chọn tệp Excel.')).toBeInTheDocument();
    fireEvent.change(input, { target: { files: [new File(['giả lập'], 'dinh-muc-gia-lap.xlsx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử tệp' }));
    expect(await screen.findByText('Tệp còn lỗi, chưa ghi được')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Lỗi của tệp định mức' })).getByText(/CAT-VANG/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ghi định mức từ tệp' })).toBeNull();
    expect(sent(server, 'POST')[0].url).toBe('/api/phien-ban/v2/dinh-muc/nhap-excel'); // đọc thử: không có ?ghi=1

    hasErrors = false;
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử tệp' }));
    expect(await screen.findByText('Đọc thử xong, chưa ghi')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ghi định mức từ tệp' }));
    expect(await screen.findByText('Đã ghi định mức từ tệp')).toBeInTheDocument();
    expect(sent(server, 'POST').at(-1)!.url).toBe('/api/phien-ban/v2/dinh-muc/nhap-excel?ghi=1');
    expect(screen.queryByRole('button', { name: 'Ghi định mức từ tệp' })).toBeNull();
  });

  it('ngưỡng vượt định mức là cấu hình theo dự án: giám đốc dự án sửa được; thủ kho không thấy form định mức và form ngưỡng', async () => {
    const routes = { '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }], '/api/hop-dong/c1/dinh-muc/doi-chieu': COMPARISON, '/api/hop-dong/c1': CONTRACT };
    const server = mockServer({ ...routes, '/api/toi': DIRECTOR, 'PUT /api/du-an/p1/kho/cau-hinh-dinh-muc': { mucCanhBaoPhanVan: 10000, mucCanDuyetPhanVan: 11000, coSo: 'NHAT_KY_XAC_NHAN', laMacDinh: false } });
    const { unmount } = render(<NormsTab projectId="p1" contractId={null} />);
    fireEvent.click(await screen.findByText('Ngưỡng cảnh báo vượt định mức của dự án'));
    expect(screen.queryByText('Nhập, sửa định mức vật tư')).toBeNull(); // giám đốc dự án không nhập định mức
    const approve = screen.getByLabelText('Mức cần duyệt (%)') as HTMLInputElement;
    expect([(screen.getByLabelText('Mức cảnh báo (%)') as HTMLInputElement).value, approve.value]).toEqual(['100', '105']);
    fireEvent.change(approve, { target: { value: '95' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ngưỡng' }));
    expect(await screen.findByText('Mức cần duyệt không được thấp hơn mức cảnh báo.')).toBeInTheDocument();
    fireEvent.change(approve, { target: { value: '110' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ngưỡng' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({ mucCanhBaoPhanVan: 10000, mucCanDuyetPhanVan: 11000, coSo: 'NHAT_KY_XAC_NHAN' });
    unmount();

    mockServer({ ...routes, '/api/toi': KEEPER });
    render(<NormsTab projectId="p1" contractId={null} />);
    expect(await screen.findByText('Hợp đồng chưa có định mức vật tư.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Ngưỡng cảnh báo vượt định mức của dự án')).toBeNull());
    expect(screen.queryByText('Nhập, sửa định mức vật tư')).toBeNull();
  });

  it('sổ kho theo vật tư: lọc theo vật tư và ngày, nhập xuất có dấu, tồn sau từng bút toán; thủ kho không có cột giá (bài kiểm thử 8)', async () => {
    const rows: LedgerReport['dong'] = [
      { thuTu: 1, ngay: '2026-10-05T00:00:00.000Z', phieuId: 'pn1', soPhieu: 'PN-KCT-01-0001', loaiPhieu: 'PHIEU_NHAP', phieuCuaKhoKhac: false, vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '30.0000', giaTri: null, tonSau: '30.0000', giaTriTonSau: null, giaBinhQuanSau: null },
      { thuTu: 2, ngay: '2026-10-12T00:00:00.000Z', phieuId: 'px2', soPhieu: 'PX-KCT-01-0002', loaiPhieu: 'PHIEU_XUAT', phieuCuaKhoKhac: false, vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '-12.5000', giaTri: null, tonSau: '17.5000', giaTriTonSau: null, giaBinhQuanSau: null },
    ];
    const server = mockServer({ '/api/vat-tu': MATERIALS, '/api/kho/k1/so-kho': { daCheGia: true, dong: rows } });
    const { unmount } = render(<StockLedger warehouse={WAREHOUSE} />);
    fireEvent.click(screen.getByText('Sổ kho theo vật tư'));
    await waitFor(() => expect(within(screen.getByLabelText('Vật tư xem sổ')).getAllByRole('option')).toHaveLength(3));
    fireEvent.change(screen.getByLabelText('Vật tư xem sổ'), { target: { value: 'xm' } });
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-10-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem sổ kho' }));
    const table = await screen.findByRole('table', { name: 'Sổ kho Kho công trình giả lập' });
    expect(server.calls.at(-1)!.url).toBe('/api/kho/k1/so-kho?vatTuId=xm&tu=2026-10-01');
    expect(within(table).getByText('PN-KCT-01-0001').closest('tr')).toHaveTextContent('+30');
    const issue = within(table).getByText('PX-KCT-01-0002').closest('tr')!;
    expect(issue).toHaveTextContent('−12,5');
    expect(issue).toHaveTextContent('17,5 tấn');
    expect(within(table).getByText('PX-KCT-01-0002')).toHaveAttribute('href', '#/phieu-kho/px2');
    expect(within(table).queryByText(/Giá trị|Giá bình quân/)).toBeNull();
    expect(screen.getByText(/Giá trị chỉ hiện với người được cấp quyền xem giá kho/)).toBeInTheDocument();
    unmount();

    mockServer({ '/api/vat-tu': MATERIALS, '/api/kho/k1/so-kho': { daCheGia: false, dong: [{ ...rows[0], giaTri: '45000000', giaTriTonSau: '45000000', giaBinhQuanSau: '1500000' }] } });
    render(<StockLedger warehouse={WAREHOUSE} />);
    fireEvent.click(screen.getByRole('button', { name: 'Xem sổ kho' }));
    const priced = await screen.findByRole('table', { name: 'Sổ kho Kho công trình giả lập' });
    expect(within(priced).getByText('Giá bình quân sau (đồng)')).toBeInTheDocument();
    expect(within(priced).getByText('1.500.000')).toBeInTheDocument();
  });

  it('bài kiểm thử 7 — truy vết: từ phiếu xuất ra phiếu nhập, đơn mua và đề xuất gốc, kể cả hàng đến bằng điều chuyển; không có giá', async () => {
    const trace: TraceReport = {
      phieuId: 'px2', soPhieu: 'PX-KCT-01-0002', loai: 'PHIEU_XUAT', phieuXuatGoc: null,
      dong: [
        {
          dongId: 'd1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', soLuong: '12.5000', soLo: 'LÔ-GL-01',
          nguon: [
            { loai: 'PHIEU_NHAP', phieuNhap: { id: 'pn1', soPhieu: 'PN-KCT-01-0001', ngay: '2026-10-05T00:00:00.000Z', soLuong: '30.0000', soLo: 'LÔ-GL-01', soChungTu: 'BBGN giả lập 01', nhaCungCap: 'Nhà cung cấp giả lập' }, donMua: { id: 'dm1', so: 'DM-0001', ngay: '2026-10-02T00:00:00.000Z', nhaCungCap: 'Nhà cung cấp giả lập' }, deXuat: { id: 'dx1', so: 'DX-0001', ngay: '2026-10-01T00:00:00.000Z' } },
            { loai: 'DIEU_CHUYEN', phieuDieuChuyen: { id: 'dc1', soPhieu: 'DC-KCT-02-0001', ngay: '2026-10-09T00:00:00.000Z', soLuong: '5.0000', tuKhoId: 'k2' }, nguon: [{ loai: 'PHIEU_NHAP', phieuNhap: { id: 'pn7', soPhieu: 'PN-KCT-02-0007', ngay: '2026-10-03T00:00:00.000Z', soLuong: '5.0000', soLo: null, soChungTu: null, nhaCungCap: null }, donMua: null, deXuat: null }] },
          ],
        },
        { dongId: 'd2', vatTuId: 'thep', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', soLuong: '200.0000', soLo: null, nguon: [] },
      ],
    };
    mockServer({ '/api/toi': DIRECTOR, '/api/phieu-kho/px2/truy-vet': trace });
    const { unmount } = render(<VoucherTrace v={ISSUE_POSTED} />);
    fireEvent.click(screen.getByRole('button', { name: 'Truy vết về đơn mua, đề xuất' }));
    const cement = await screen.findByRole('group', { name: 'Nguồn của Xi măng PCB40 giả lập' });
    expect(cement).toHaveTextContent('Xi măng PCB40 giả lập — 12,5 (lô LÔ-GL-01)');
    expect(within(cement).getByText('PN-KCT-01-0001')).toHaveAttribute('href', '#/phieu-kho/pn1');
    expect(within(cement).getByText('DM-0001')).toHaveAttribute('href', '#/du-an/p1/kho/don-mua/dm1');
    expect(within(cement).getByText('DX-0001')).toHaveAttribute('href', '#/du-an/p1/kho/de-xuat/dx1');
    expect(within(cement).getByText('DC-KCT-02-0001')).toHaveAttribute('href', '#/phieu-kho/dc1');
    expect(within(cement).getByText('PN-KCT-02-0007').closest('li')).toHaveTextContent('không theo đơn mua');
    expect(screen.getByRole('group', { name: 'Nguồn của Thép D16 giả lập' })).toHaveTextContent('Không tìm thấy phiếu nhập nguồn');
    expect(screen.getByText(/các nguồn CÓ THỂ của vật tư/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/đơn giá|\d đ\b/i);
    unmount();

    // Thủ kho truy vết được nhưng số đơn mua không là đường dẫn (thủ kho không xem được đơn mua vì đơn có giá).
    mockServer({ '/api/toi': KEEPER, '/api/phieu-kho/px2/truy-vet': trace });
    render(<VoucherTrace v={ISSUE_POSTED} />);
    fireEvent.click(screen.getByRole('button', { name: 'Truy vết về đơn mua, đề xuất' }));
    const again = await screen.findByRole('group', { name: 'Nguồn của Xi măng PCB40 giả lập' });
    await waitFor(() => expect(within(again).getByText(/đơn mua DM-0001/)).toBeInTheDocument());
    expect(within(again).queryByRole('link', { name: 'DM-0001' })).toBeNull();
  });

  it('GY-0043 — truy vết: vật tư chuyển từ kho công ty (ngoài phạm vi xem) hiện số phiếu điều chuyển, không có đường dẫn, nói rõ vì sao không truy tiếp', async () => {
    const trace: TraceReport = {
      phieuId: 'px2', soPhieu: 'PX-KCT-01-0002', loai: 'PHIEU_XUAT', phieuXuatGoc: null,
      dong: [
        {
          dongId: 'd1', vatTuId: 'thep', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', soLuong: '19.6440', soLo: null,
          nguon: [{ loai: 'DIEU_CHUYEN', ngoaiPhamVi: true, phieuDieuChuyen: { id: 'dc9', soPhieu: 'DC-KTY-01-0003', ngay: '2026-12-05T00:00:00.000Z', soLuong: '30.0000', tuKhoId: null }, nguon: [] }],
        },
      ],
    };
    mockServer({ '/api/toi': KEEPER, '/api/phieu-kho/px2/truy-vet': trace });
    render(<VoucherTrace v={ISSUE_POSTED} />);
    fireEvent.click(screen.getByRole('button', { name: 'Truy vết về đơn mua, đề xuất' }));
    const steel = await screen.findByRole('group', { name: 'Nguồn của Thép D16 giả lập' });
    expect(steel).toHaveTextContent('Điều chuyển DC-KTY-01-0003');
    expect(steel).toHaveTextContent('từ kho khác (kho công ty hoặc kho của dự án khác)');
    expect(steel).not.toHaveTextContent('Không tìm thấy phiếu nhập nguồn');
    expect(within(steel).queryByRole('link')).toBeNull();
  });

  it('bài kiểm thử 6 — bảng vật tư cấp hộ của hợp đồng giao thầu: đã khấu trừ ở kỳ nào, còn chưa khấu trừ; thủ kho không thấy mục này', async () => {
    const supplied: SuppliedReport = {
      phieu: [
        { phieuKhoId: 'px2', soPhieu: 'PX-KCT-01-0002', ngay: '2026-10-12T00:00:00.000Z', giaTriXuat: '18750000', giaTriHoan: '3000000', giaTriCapHo: '15750000', kyKhauTru: { id: 'ky3', ky: 3, trangThai: 'NHAP', soTien: '15750000' }, chuaKhauTru: '0', chenhLechCanDieuChinh: '0' },
        { phieuKhoId: 'px4', soPhieu: 'PX-KCT-01-0004', ngay: '2026-10-25T00:00:00.000Z', giaTriXuat: '6000000', giaTriHoan: '0', giaTriCapHo: '6000000', kyKhauTru: null, chuaKhauTru: '6000000', chenhLechCanDieuChinh: '0' },
      ],
      tong: { giaTriCapHo: '21750000', daKhauTru: '15750000', chuaKhauTru: '6000000', chenhLechCanDieuChinh: '1500000' },
    };
    const contracts = [{ id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }, { id: 'c2', number: 'HĐTP-GL-02', direction: 'GIAO_THAU' }];
    const server = mockServer({ '/api/du-an/p1/hop-dong': contracts, '/api/hop-dong/c2/cap-ho': supplied });
    const { unmount } = render(<SuppliedMaterials projectId="p1" />);
    fireEvent.click(screen.getByText('Vật tư cấp hộ thầu phụ'));
    const select = await screen.findByLabelText('Hợp đồng giao thầu xem cấp hộ');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Chọn hợp đồng', 'HĐTP-GL-02']); // chỉ hợp đồng giao thầu
    expect(server.calls.some((c) => c.url.includes('cap-ho'))).toBe(false);
    fireEvent.change(select, { target: { value: 'c2' } });
    const table = await screen.findByRole('table', { name: 'Vật tư cấp hộ theo phiếu xuất (đồng)' });
    const deducted = within(table).getByText('PX-KCT-01-0002').closest('tr')!;
    expect(deducted).toHaveTextContent('18.750.000');
    expect(deducted).toHaveTextContent('15.750.000');
    expect(within(deducted).getByText('Kỳ 3 (Nháp): 15.750.000')).toHaveAttribute('href', '#/thanh-toan/ky3');
    expect(within(table).getByText('PX-KCT-01-0004').closest('tr')).toHaveTextContent('Chưa khấu trừ');
    expect(screen.getByText(/Tổng giá trị cấp hộ/).closest('p')).toHaveTextContent('21.750.000 đ · đã khấu trừ 15.750.000 đ · còn chưa khấu trừ 6.000.000 đ');
    expect(screen.getByText(/1\.500\.000 đ đã khấu trừ nhiều hơn giá trị cấp hộ thực/)).toBeInTheDocument();
    unmount();

    // Bài kiểm thử 8: thủ kho mở thẻ Nhập, xuất không thấy bảng cấp hộ (có giá trị xuất kho) và không gọi API cấp hộ.
    const keeper = mockServer({ '/api/toi': KEEPER, '/api/kho': [WAREHOUSE], '/api/kho/k1/phieu': [], '/api/kho/k1/don-mua-cho-nhap': [], '/api/kho/k1/ton': { dong: [] }, '/api/du-an/p1/hang-muc': [], '/api/du-an/p1/hop-dong': contracts, '/api/vat-tu': MATERIALS });
    render(<VouchersTab projectId="p1" warehouseId={null} />);
    expect(await screen.findByText('Kho chưa có phiếu nào.')).toBeInTheDocument();
    expect(screen.getByText('Sổ kho theo vật tư')).toBeInTheDocument();
    expect(screen.getByText('Nhập kho không theo đơn mua')).toBeInTheDocument();
    await waitFor(() => expect(keeper.calls.some((c) => c.url === '/api/toi')).toBe(true));
    expect(screen.queryByText('Vật tư cấp hộ thầu phụ')).toBeNull();
    expect(keeper.calls.some((c) => c.url.includes('cap-ho'))).toBe(false);
  });

  it('cấu hình mua hàng là cấu hình, không viết cứng: ai xem đơn mua cũng xem được; chỉ quản trị có form sửa hạn mức và dung sai', async () => {
    mockServer({ '/api/toi': SUPPLY, '/api/cau-hinh/mua-hang': CONFIG });
    const { unmount } = render(<PurchasingConfigCard />);
    const table = await screen.findByRole('table', { name: 'Hạn mức duyệt đơn mua' });
    expect(within(table).getByText('Đến 500.000.000 đ').closest('tr')).toHaveTextContent('Giám đốc dự án');
    expect(within(table).getByText(/không giới hạn/).closest('tr')).toHaveTextContent('Ban giám đốc');
    expect(screen.getByText(/dung sai đối chiếu hóa đơn: số lượng 0%, đơn giá/)).toHaveTextContent('0,5%');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Lưu cấu hình mua hàng' })).toBeNull());
    unmount();

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const server = mockServer({ '/api/toi': ADMIN, '/api/cau-hinh/mua-hang': CONFIG, 'PUT /api/cau-hinh/mua-hang': CONFIG });
    render(<PurchasingConfigCard />);
    const limit = (await screen.findByLabelText('Hạn mức bậc 1 (đồng)')) as HTMLInputElement;
    expect(limit.value).toBe('500000000');
    expect((within(screen.getByRole('group', { name: 'Bậc duyệt 2' })).getByLabelText('Ban giám đốc duyệt bậc 2') as HTMLInputElement).checked).toBe(true);
    fireEvent.change(limit, { target: { value: '300.000.000' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Bậc duyệt 1' })).getByLabelText('Kế toán trưởng duyệt bậc 1'));
    fireEvent.change(screen.getByLabelText('Dung sai số lượng hóa đơn (%)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình mua hàng' }));
    expect(await screen.findByText('Cần nhập dung sai số lượng hóa đơn.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Dung sai số lượng hóa đơn (%)'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình mua hàng' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({
      bacDuyet: [{ denGiaTri: '300000000', vaiTro: ['GIAM_DOC_DU_AN', 'KE_TOAN_TRUONG'] }, { denGiaTri: null, vaiTro: ['BAN_GIAM_DOC'] }],
      dungSaiNhanVuotPhanVan: 0, nguongLechGiaPhanVan: 1000, dungSaiHoaDonSoLuongPhanVan: 100, dungSaiHoaDonGiaPhanVan: 50, canhBaoChiaNho: true, chiaNhoSoNgay: 30, chiaNhoMucTien: null,
    });
  });

  it('GY-0041b: đơn có dấu hiệu chia nhỏ hiện cờ đỏ ở danh sách và ngay trên nút duyệt; người duyệt vẫn duyệt được', async () => {
    const other = { id: 'dm8', so: 'DM-0008', ngay: '2026-10-01T00:00:00.000Z', nhaCungCap: 'Nhà cung cấp giả lập', trangThai: 'DA_DUYET' as const, giaTri: '15000000' };
    const order: PurchaseOrder = {
      ...ORDER_DRAFT, trangThai: 'CHO_DUYET',
      canhBaoChiaNho: { noiDung: 'Cờ đỏ: có dấu hiệu chia nhỏ. Không chặn.', dauHieu: [{ lyDo: 'CUNG_DE_XUAT', noiDung: 'Cộng với 1 đơn khác (giả lập).', donMua: [other] }] },
    };
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const server = mockServer({ '/api/toi': DIRECTOR, '/api/du-an/p1/don-mua': [{ ...order, coChiaNho: true }, { ...ORDER_DRAFT, id: 'dm7', so: 'DM-0007', coChiaNho: false }], '/api/don-mua/dm9': order, 'POST /api/don-mua/dm9/duyet': order });
    render(<OrdersTab projectId="p1" orderId="dm9" />);
    const notice = (await screen.findByText('Dấu hiệu chia nhỏ đơn mua')).closest('[role="note"]') as HTMLElement;
    expect(notice).toHaveTextContent('Cộng với 1 đơn khác (giả lập).');
    expect(within(notice).getByRole('link', { name: 'DM-0008', hidden: true })).toHaveAttribute('href', expect.stringContaining('du-an/p1/kho/don-mua/dm8'));
    expect(within(notice).getByText(/15\.000\.000 đ/)).toHaveTextContent('Đã duyệt');
    expect((await screen.findByRole('link', { name: 'DM-0009' })).closest('tr')).toHaveTextContent('Cờ đỏ: chia nhỏ đơn');
    expect(screen.getByRole('link', { name: 'DM-0007' }).closest('tr')).not.toHaveTextContent('Cờ đỏ');
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt đơn' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(confirm).toHaveBeenCalledWith('Duyệt đơn mua DM-0009? Đơn đang có cờ đỏ chia nhỏ.');
  });

  it('công nợ nhà cung cấp toàn công ty chỉ tải khi bấm; kế toán đính kèm bản quét hóa đơn, người chỉ xem thì không có ô chọn tệp', async () => {
    const row = { giaTriDonMua: '300000000', hangDaNhap: '200000000', hoaDonTong: '150000000', hoaDonGiuLai: '0', hoaDonChoDuyet: '0', hoaDonDuocDuyetTra: '150000000', hangVeChuaHoaDon: '50000000', daChi: '70000000', traTruoc: '10000000', conPhaiTra: '90000000', conPhaiTraSauTraTruoc: '80000000', tuoiNo: { CHUA_DEN_HAN: '60000000', '0-30': '30000000' } };
    const report: SupplierDebtReport = { ngayXet: '2026-11-27T00:00:00.000Z', mocTuoiNoNgay: [30], nhaCungCap: [{ ...row, nhaCungCapId: 'ncc1', nhaCungCap: 'Nhà cung cấp giả lập' }], tong: row };
    const server = mockServer({ '/api/cong-no-nha-cung-cap': report });
    const { unmount } = render(<CompanySupplierDebt />);
    expect(server.calls).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Xem công nợ toàn công ty' }));
    const table = await screen.findByRole('table', { name: 'Công nợ nhà cung cấp toàn công ty (đồng)' });
    expect(within(table).getByText('Nhà cung cấp giả lập').closest('tr')).toHaveTextContent('90.000.000');
    expect(within(screen.getByRole('table', { name: 'Tuổi nợ nhà cung cấp toàn công ty' })).getByText('Quá hạn 0–30 ngày').closest('tr')).toHaveTextContent('30.000.000');
    unmount();

    const upload = mockServer({ '/api/tep': [{ id: 't1', fileName: 'hoa-don-gia-lap-0001.pdf', createdAt: '2026-10-10T08:00:00.000Z' }], 'POST /api/tep': () => ({ status: 201, body: { id: 't2' } }) });
    const first = render(<InvoiceAttachments invoiceId="hd1" canEdit />);
    expect(await screen.findByRole('button', { name: 'hoa-don-gia-lap-0001.pdf' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đính kèm hóa đơn' }));
    expect(await screen.findByText('Chưa chọn tệp.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Chọn bản quét hoặc tệp hóa đơn'), { target: { files: [new File(['giả lập'], 'ban-quet-gia-lap.pdf', { type: 'application/pdf' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Đính kèm hóa đơn' }));
    await waitFor(() => expect(sent(upload, 'POST')).toHaveLength(1));
    const body = sent(upload, 'POST')[0].body as FormData;
    expect([body.get('doiTuong'), body.get('doiTuongId'), (body.get('tep') as File).name]).toEqual(['SupplierInvoice', 'hd1', 'ban-quet-gia-lap.pdf']);
    first.unmount();

    mockServer({ '/api/tep': [] });
    render(<InvoiceAttachments invoiceId="hd1" canEdit={false} />);
    expect(await screen.findByText('Chưa đính kèm bản quét hóa đơn.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Chọn bản quét hoặc tệp hóa đơn')).toBeNull();
  });
});
