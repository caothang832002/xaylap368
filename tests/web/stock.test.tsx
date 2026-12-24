// M9-5 (docs/45 mục 5): màn hình vật tư – kho — tồn kho theo công trình, nhập theo đơn mua và xuất kho (điện thoại, ảnh phiếu
// cân), đề xuất và duyệt, bảng định mức – đã dùng – còn được dùng, đơn mua, đối chiếu ba chiều, công nợ nhà cung cấp.
// Giao diện không tự tính; quyền và che giá (bài kiểm thử 8 của đặc tả) do máy chủ quyết định, màn hình chỉ ẩn cột theo cờ.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { NormsTab, OrdersTab, RequisitionsTab, StockProjectPage, StockTabView, StockVoucherPage, SupplierDebtTab, SupplierInvoicesTab, VouchersTab } from '../../app/web/src/pages/StockPage';
import { parseRoute } from '../../app/web/src/router';
import { EMPTY_ISSUE_FORM, EMPTY_REQUISITION_FORM, normTone, requiredQuantity, supplierAgingLabel, toIssuePayload, toReceiptPayload, toRequisitionPayload, visibleStockTabs, type AwaitingOrder, type NormComparison, type ProjectStock, type PurchaseOrder, type Requisition, type SupplierDebtReport, type SupplierInvoice, type Voucher } from '../../app/web/src/stock/model';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const KEEPER = role('THU_KHO', ['KHO_XEM', 'KHO_NHAP_XUAT']);
const CHIEF = role('CHI_HUY_TRUONG', ['KHO_XEM', 'VAT_TU_DE_XUAT']);
const DIRECTOR = role('GIAM_DOC_DU_AN', ['KHO_XEM', 'KHO_XEM_GIA', 'KHO_DIEU_CHINH_DUYET', 'KHO_VUOT_DINH_MUC_DUYET', 'VAT_TU_DE_XUAT_DUYET', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM']);
const SUPPLY = role('PHONG_VAT_TU', ['KHO_XEM', 'KHO_DANH_MUC_SUA', 'KHO_XEM_GIA', 'DON_MUA_LAP', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM']);
const ACCOUNTANT = role('KE_TOAN', ['KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM', 'CONG_NO_NCC_SUA']);
const CHIEF_ACCOUNTANT = role('KE_TOAN_TRUONG', ['KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM', 'CONG_NO_NCC_SUA', 'HOA_DON_NCC_DUYET_TRA']);
const ENGINEER = role('KY_THUAT_HIEN_TRUONG', ['NHAT_KY_LAP']);
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const kpi = (name: string) => screen.getByText(name, { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;

const WAREHOUSE = { id: 'k1', projectId: 'p1', ma: 'KCT-01', ten: 'Kho công trình giả lập', loai: 'CONG_TRINH' as const, diaDiem: null, dangDung: true };
const STOCK: ProjectStock = {
  projectId: 'p1', daCheGia: false,
  kho: [{ kho: WAREHOUSE, dong: [
    { khoId: 'k1', vatTuId: 'xm', ma: 'XM-PCB40', ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: null, soLuong: '36.5000', giaTri: '54750000', giaBinhQuan: '1500000' },
    { khoId: 'k1', vatTuId: 'thep', ma: 'THEP-D16', ten: 'Thép D16 giả lập', donVi: 'kg', nhom: null, soLuong: '0.0000', giaTri: '0', giaBinhQuan: null },
  ] }],
};
const HIDDEN_STOCK: ProjectStock = { ...STOCK, daCheGia: true, kho: [{ kho: WAREHOUSE, dong: STOCK.kho[0].dong.map((r) => ({ ...r, giaTri: null, giaBinhQuan: null })) }] };
const AWAITING: AwaitingOrder[] = [{
  id: 'dm1', so: 'DM-0001', ngay: '2026-10-02T00:00:00.000Z', nhaCungCap: 'Nhà cung cấp giả lập', ngayGiaoDuKien: null,
  dong: [
    { dongDonMuaId: 'dl1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuongDat: '60.0000', daNhan: '30.0000', conNhan: '30.0000' },
    { dongDonMuaId: 'dl2', vatTuId: 'thep', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', donVi: 'kg', soLuongDat: '1000.0000', daNhan: '0.0000', conNhan: '1000.0000' },
  ],
}];
const header = { projectId: 'p1', khoId: 'k1', khoNhanId: null, nhaCungCapId: null, donMuaId: null, soChungTu: null, doiTuongXuat: null, hangMucId: null, toDoi: null, hopDongThauPhuId: null, lyDo: null, ghiChu: null, nguoiLapId: 'u9', ghiSoLuc: null, nguoiDuyetVuotDinhMucId: null };
const line = { soLuongChungTu: null, chenhLechChungTu: null, coDonGia: true, soLo: null, mucVuotDinhMuc: null };
const ISSUE_DRAFT: Voucher = {
  ...header, id: 'px1', loai: 'PHIEU_XUAT', soPhieu: 'PX-KCT-01-0003', trangThai: 'NHAP', ngay: '2026-10-12T00:00:00.000Z', doiTuongXuat: 'TO_DOI', toDoi: 'Tổ bê tông giả lập', lyDo: 'Đổ bù thân trụ (giả lập)',
  daCheGia: true, tongGiaTri: null,
  dong: [{ ...line, id: 'd1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '12.5000', donGia: null, giaTri: null }],
  dinhMuc: { canhBao: [{ dongId: 'd1', muc: 2, noiDung: 'Xi măng PCB40 giả lập: lũy kế xuất 52,5 vượt 105% mức được phép 48.' }], canDuyet: true, daDuyet: false },
};
const RECEIPT_POSTED: Voucher = {
  ...header, id: 'pn1', loai: 'PHIEU_NHAP', soPhieu: 'PN-KCT-01-0001', trangThai: 'DA_GHI_SO', ngay: '2026-10-05T00:00:00.000Z', donMuaId: 'dm1', soChungTu: 'BBGN giả lập 01', ghiSoLuc: '2026-10-05T08:00:00.000Z',
  daCheGia: false, tongGiaTri: '45000000',
  dong: [{ ...line, id: 'd1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '30.0000', donGia: '1500000', giaTri: '45000000', soLo: 'LÔ-GL-01' }],
};
const REQUISITION: Requisition = {
  id: 'dx1', so: 'DX-0001', trangThai: 'CHO_DUYET', ngay: '2026-10-01T00:00:00.000Z', ghiChu: 'Vật tư đổ trụ T2 (giả lập)', giaiTrinh: null, nguoiLapId: 'u9', ghiChuQuyetDinh: null, vuotNhuCau: true,
  dong: [{ id: 'l1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '100.0000', soLuongDuyet: null, ngayCan: '2026-10-10T00:00:00.000Z', ghiChu: null, daDatMua: '0.0000', daNhan: '0.0000', conDuocMua: null, donMua: [], dinhMuc: { vuot: true, noiDung: 'Xi măng PCB40 giả lập: lũy kế đề xuất 100 vượt nhu cầu 80 theo định mức.' } }],
};
const NORMS: NormComparison = {
  ngay: '2026-11-27T00:00:00.000Z', cauHinh: { mucCanhBaoPhanVan: 10000, mucCanDuyetPhanVan: 10500, coSo: 'NHAT_KY_DA_XAC_NHAN', laMacDinh: true },
  dong: [
    { dongBoqKey: 'k1', maDong: 'AF.11213', noiDung: 'Bê tông bệ trụ', donViDong: 'm3', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', coDinhMuc: true, dinhMuc: '0.400000', nhuCau: '320.0000', duocPhep: '48.0000', daXuat: '52.5000', conDuocDung: '-4.5000', tyLePhanVan: 10938, mucVuot: 2, daDeXuat: '100.0000', conDuocDeXuat: '220.0000' },
    { dongBoqKey: 'k2', maDong: null, noiDung: 'Cốt thép bệ trụ', donViDong: 'tấn', vatTuId: 'thep', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', donVi: 'kg', coDinhMuc: true, dinhMuc: '1020.000000', nhuCau: '98430.0000', duocPhep: '10200.0000', daXuat: '4000.0000', conDuocDung: '6200.0000', tyLePhanVan: 3922, mucVuot: 0, daDeXuat: '5000.0000', conDuocDeXuat: '93430.0000' },
  ],
  theoVatTu: [{ vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhuCau: '320.0000', duocPhep: '48.0000', daXuat: '52.5000', conDuocDung: '-4.5000', tonKhoDuAn: '36.5000' }],
};
const ORDER: PurchaseOrder = {
  id: 'dm1', so: 'DM-0001', trangThai: 'CHO_DUYET', ngay: '2026-10-02T00:00:00.000Z', nhaCungCapId: 'ncc1', nhaCungCap: 'Nhà cung cấp giả lập', thueSuatPhanVan: 1000, tongTruocThue: '105000000', tienThue: '10500000', tong: '115500000',
  dieuKhoanThanhToan: 'Thanh toán trong 30 ngày (giả lập)', ngayGiaoDuKien: '2026-10-08T00:00:00.000Z', nguoiLapId: 'u9', ghiChuQuyetDinh: null, lyDoDong: null,
  bacDuyet: { denGiaTri: '500000000', vaiTro: ['GIAM_DOC_DU_AN'] },
  dong: [{ id: 'dl1', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '60.0000', donGia: '1500000', thanhTien: '90000000', daNhan: '30.0000', conNhan: '30.0000', soDeXuat: 'DX-0001', goiYGia: { noiDung: 'Đơn giá cao hơn 13,33% so với lần mua gần nhất (đơn DM-0000). Gợi ý xem lại, không chặn.' } }],
  phieuNhap: [{ id: 'pn1', soPhieu: 'PN-KCT-01-0001', trangThai: 'DA_GHI_SO', ngay: '2026-10-05T00:00:00.000Z' }],
};
const INVOICE: SupplierInvoice = {
  id: 'hd1', donMuaId: 'dm1', soDonMua: 'DM-0001', nhaCungCapId: 'ncc1', nhaCungCap: 'Nhà cung cấp giả lập', so: '0001', kyHieu: 'GL/26E', ngay: '2026-10-10T00:00:00.000Z', hanThanhToan: null,
  truocThue: '60000000', tienThue: '6000000', tong: '66000000', trangThai: 'GIU_LAI', daTra: '0', conPhaiTra: '66000000', nguoiLapId: 'u9', lyDoHuy: null, canhBao: [],
  doiChieu: { khop: false, dungSai: { soLuongPhanVan: 0, giaPhanVan: 0 }, dong: [{ dongId: 'h1', soLuongHoaDon: '40.0000', luyKeHoaDon: '40.0000', soLuongDat: '60.0000', soLuongDaNhap: '30.0000', donGiaHoaDon: '1500000', donGiaDonMua: '1500000', khop: false, lech: [{ ma: 'VUOT_SO_LUONG_NHAP', noiDung: 'Xi măng PCB40 giả lập: lũy kế hóa đơn 40.0000 vượt số đã nhập kho 30.0000.' }] }] },
  dong: [{ id: 'h1', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '40.0000', donGia: '1500000', thanhTien: '60000000' }],
};
const INVOICE_OK: SupplierInvoice = { ...INVOICE, id: 'hd2', so: '0003', trangThai: 'CHO_DUYET', tong: '8250000', conPhaiTra: '8250000', doiChieu: { ...INVOICE.doiChieu!, khop: true, dong: [{ ...INVOICE.doiChieu!.dong[0], khop: true, lech: [] }] } };
const debtRow = { giaTriDonMua: '115500000', hangDaNhap: '75000000', hoaDonTong: '74250000', hoaDonGiuLai: '0', hoaDonChoDuyet: '0', hoaDonDuocDuyetTra: '74250000', hangVeChuaHoaDon: '7500000', daChi: '20000000', traTruoc: '0', conPhaiTra: '54250000', conPhaiTraSauTraTruoc: '54250000', tuoiNo: { CHUA_CO_HAN: '8250000', CHUA_DEN_HAN: '0', '0-30': '0', '31-60': '46000000', '61-90': '0', TREN_90: '0' } };
const DEBT: SupplierDebtReport = { ngayXet: '2026-11-27T00:00:00.000Z', mocTuoiNoNgay: [30, 60, 90], nhaCungCap: [{ ...debtRow, nhaCungCapId: 'ncc1', nhaCungCap: 'Nhà cung cấp giả lập' }], tong: debtRow };

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M9-5: hàm thuần của màn hình kho', () => {
  it('phiếu nhập theo đơn mua: chỉ gửi dòng có ghi số lượng, không gửi giá; số lượng theo cách gõ tiếng Việt', () => {
    const form = { ngay: '2026-10-05', soChungTu: ' BBGN giả lập 01 ', dong: { dl1: { soLuong: '12,5', soLo: ' LÔ-01 ' }, dl2: { soLuong: '', soLo: 'bỏ qua' } } };
    const payload = toReceiptPayload(AWAITING[0], form);
    expect(payload).toEqual({ loai: 'PHIEU_NHAP', ngay: '2026-10-05', donMuaId: 'dm1', soChungTu: 'BBGN giả lập 01', dong: [{ dongDonMuaId: 'dl1', soLuong: '12.5', soLo: 'LÔ-01' }] });
    expect(JSON.stringify(payload)).not.toMatch(/donGia|gia/i);
    expect(() => toReceiptPayload(AWAITING[0], { ...form, ngay: '' })).toThrow('Cần nhập ngày nhập kho.');
    expect(() => toReceiptPayload(AWAITING[0], { ...form, dong: {} })).toThrow('Cần ghi số lượng thực nhận cho ít nhất một dòng.');
    expect(() => toReceiptPayload(AWAITING[0], { ...form, dong: { dl1: { soLuong: '0', soLo: '' } } })).toThrow(/phải lớn hơn 0/);
    expect(() => toReceiptPayload(AWAITING[0], { ...form, dong: { dl1: { soLuong: '1.250', soLo: '' } } })).toThrow(/dễ nhầm/);
    expect(requiredQuantity('1.250,75', 'Số lượng')).toBe('1250.75');
    expect(() => requiredQuantity(' ', 'Số lượng')).toThrow('Cần nhập số lượng.');
  });

  it('phiếu xuất phải ghi xuất cho ai; đề xuất phải có vật tư, ngày cần không trước ngày đề xuất', () => {
    const issue = { ...EMPTY_ISSUE_FORM, ngay: '2026-10-12', dong: [{ vatTuId: 'xm', soLuong: '2' }, { vatTuId: '', soLuong: '' }] };
    expect(() => toIssuePayload(issue)).toThrow('Cần chọn xuất cho hạng mục, tổ đội hay thầu phụ.');
    expect(() => toIssuePayload({ ...issue, doiTuong: 'HANG_MUC' })).toThrow('Cần chọn hạng mục nhận vật tư.');
    expect(() => toIssuePayload({ ...issue, doiTuong: 'TO_DOI', toDoi: ' ' })).toThrow('Cần ghi tên tổ đội nhận vật tư.');
    expect(() => toIssuePayload({ ...issue, doiTuong: 'THAU_PHU' })).toThrow(/hợp đồng giao thầu/);
    expect(toIssuePayload({ ...issue, doiTuong: 'THAU_PHU', hopDongThauPhuId: 'c2', hangMucId: 'w1', toDoi: 'thừa' })).toEqual({ loai: 'PHIEU_XUAT', ngay: '2026-10-12', doiTuongXuat: 'THAU_PHU', hangMucId: null, toDoi: null, hopDongThauPhuId: 'c2', lyDo: null, dong: [{ vatTuId: 'xm', soLuong: '2' }] });
    expect(() => toIssuePayload({ ...issue, doiTuong: 'TO_DOI', toDoi: 'Tổ 1', dong: [{ vatTuId: '', soLuong: '3' }] })).toThrow('Dòng 1: cần chọn vật tư.');
    expect(() => toIssuePayload({ ...issue, doiTuong: 'TO_DOI', toDoi: 'Tổ 1', dong: [{ vatTuId: '', soLuong: '' }] })).toThrow('Phiếu xuất phải có ít nhất một dòng vật tư.');

    const req = { ...EMPTY_REQUISITION_FORM, ngay: '2026-10-01', ghiChu: ' Đổ trụ T2 ', dong: [{ vatTuId: 'xm', soLuong: '100', ngayCan: '2026-10-10' }] };
    expect(toRequisitionPayload(req)).toEqual({ ngay: '2026-10-01', ghiChu: 'Đổ trụ T2', giaiTrinh: null, dong: [{ vatTuId: 'xm', soLuong: '100', ngayCan: '2026-10-10' }] });
    expect(() => toRequisitionPayload({ ...req, dong: [{ vatTuId: 'xm', soLuong: '1', ngayCan: '2026-09-30' }] })).toThrow('Dòng 1: ngày cần không được trước ngày đề xuất.');
    expect(() => toRequisitionPayload({ ...req, dong: [{ vatTuId: '', soLuong: '', ngayCan: '' }] })).toThrow('Đề xuất phải có ít nhất một dòng vật tư.');
    expect(() => toRequisitionPayload({ ...req, ngay: '' })).toThrow('Cần nhập ngày đề xuất.');
  });

  it('thẻ theo quyền, mức vượt định mức, nhãn tuổi nợ, đường dẫn và mục menu Vật tư kho (có ở thanh dưới điện thoại)', () => {
    const tabs = (me: Parameters<typeof visibleStockTabs>[0]) => visibleStockTabs(me, 'p1').map(([code]) => code);
    expect(tabs(KEEPER)).toEqual(['ton-kho', 'phieu', 'de-xuat', 'dinh-muc', 'bao-gia', 'nha-cung-cap']);
    expect(tabs(ACCOUNTANT)).toEqual(['ton-kho', 'phieu', 'de-xuat', 'dinh-muc', 'bao-gia', 'don-mua', 'hoa-don', 'cong-no', 'hoan-ung', 'nha-cung-cap']); // M32-15b: thẻ Hoàn ứng đội cho người xem đơn mua
    expect(tabs(ENGINEER)).toEqual([]);
    expect(tabs(null)).toHaveLength(11); // M32-15b: thêm thẻ Hoàn ứng đội // chưa tải được thông tin người dùng: hiện đủ, máy chủ từ chối nếu thiếu quyền
    expect(visibleStockTabs(KEEPER, 'p2')).toEqual([]); // quyền ở dự án khác không tính
    expect([0, 1, 2, null].map(normTone)).toEqual(['dat', 'cho', 'loi', 'dat']);
    expect(['CHUA_CO_HAN', 'CHUA_DEN_HAN', '0-30', '16-45', 'TREN_90'].map(supplierAgingLabel)).toEqual(['Chưa có hạn', 'Chưa đến hạn', 'Quá hạn 0–30 ngày', 'Quá hạn 16–45 ngày', 'Quá hạn trên 90 ngày']);
    expect(parseRoute('#/du-an/p1/kho')).toEqual({ page: 'kho-du-an', id: 'p1', tab: 'ton-kho', itemId: null });
    expect(parseRoute('#/du-an/p1/kho/hoa-don/hd1')).toEqual({ page: 'kho-du-an', id: 'p1', tab: 'hoa-don', itemId: 'hd1' });
    expect(parseRoute('#/du-an/p1/kho/khong-co')).toMatchObject({ tab: 'ton-kho' });
    expect(parseRoute('#/phieu-kho/px1')).toEqual({ page: 'phieu-kho', id: 'px1' });
    expect(projectOfRoute(parseRoute('#/du-an/p1/kho/phieu'))).toBe('p1');
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'vat-tu-kho')!;
    expect(item).toMatchObject({ mobile: true, mobileLabel: 'Kho', needsProject: true });
    expect(item.soon).toBeUndefined();
    expect(item.path('p1')).toBe('du-an/p1/kho');
    const labels = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.label));
    expect(labels(KEEPER)).toContain('Vật tư kho');
    expect(labels(CHIEF)).toContain('Vật tư kho');
    expect(labels(ENGINEER)).not.toContain('Vật tư kho');
  });

  it('điện thoại: thủ kho có mục Kho ở thanh dưới, dẫn tới kho của dự án đang làm', async () => {
    mockServer({ '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' }], '/api/nhac-han': { muc: [] } });
    render(
      <AppShell me={KEEPER} route={{ page: 'kho-du-an', id: 'p1', tab: 'phieu', itemId: null }} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    const bottom = screen.getByRole('navigation', { name: 'Chức năng chính trên điện thoại' });
    expect(within(bottom).getAllByRole('link').map((a) => a.textContent)).toEqual(['Hôm nay', 'Nhật ký', 'Nghiệm thu', 'Kho', 'Nhắc hạn']); // M26-2: ô đầu là Hôm nay; tên ngắn "Kho" (docs/60 mục 3)
    const link = within(bottom).getByRole('link', { name: 'Kho' });
    expect(link).toHaveAttribute('aria-current', 'page');
    await waitFor(() => expect(link).toHaveAttribute('href', '#/du-an/p1/kho'));
  });
});

describe('M9-5: tồn kho và nhập, xuất', () => {
  it('trang kho của dự án chỉ hiện thẻ theo quyền; tồn kho theo công trình có giá với người được xem giá', async () => {
    mockServer({ '/api/toi': SUPPLY, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu giả lập' }, '/api/du-an/p1/ton-kho': STOCK });
    render(<StockProjectPage projectId="p1" tab="ton-kho" itemId={null} />);
    expect(await screen.findByRole('heading', { name: 'Vật tư, kho — Cầu giả lập' })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Các phần của vật tư, kho' });
    await waitFor(() => expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual(['Tồn kho', 'Nhập, xuất', 'Đề xuất', 'Định mức', 'Báo giá', 'Đơn mua', 'Đối chiếu ba chiều', 'Công nợ nhà cung cấp', 'Hoàn ứng đội', 'Nhà cung cấp']));
    expect(within(tabs).getByRole('link', { name: 'Đơn mua' })).toHaveAttribute('href', '#/du-an/p1/kho/don-mua');
    const table = await screen.findByRole('table', { name: 'Tồn kho Kho công trình giả lập' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mã vật tư', 'Tên vật tư', 'Đơn vị', 'Tồn', 'Giá bình quân (đồng)', 'Giá trị tồn (đồng)']);
    const row = within(table).getByText('Xi măng PCB40 giả lập').closest('tr')!;
    expect(row).toHaveTextContent('36,5');
    expect(row).toHaveTextContent('1.500.000');
    expect(row).toHaveTextContent('54.750.000');
    expect(kpi('Giá trị tồn kho')).toHaveTextContent('54.750.000 đ');
    expect(kpi('Vật tư đang có tồn')).toHaveTextContent('1'); // thép tồn 0 không tính
    // Phòng vật tư có form lập kho, thêm vật tư.
    expect(screen.getByText('Lập kho công trình')).toBeInTheDocument();
    expect(screen.getByText('Thêm vật tư vào danh mục')).toBeInTheDocument();
  });

  it('M9 bài 8 (giao diện): thủ kho thấy số lượng, không có cột giá và không có số tiền nào; không có form lập kho', async () => {
    mockServer({ '/api/toi': KEEPER, '/api/du-an/p1/ton-kho': HIDDEN_STOCK });
    const { container } = render(<StockTabView projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Tồn kho Kho công trình giả lập' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mã vật tư', 'Tên vật tư', 'Đơn vị', 'Tồn']);
    expect(within(table).getByText('Xi măng PCB40 giả lập').closest('tr')).toHaveTextContent('36,5');
    expect(kpi('Giá trị tồn kho')).toHaveTextContent('không có quyền xem giá');
    expect(screen.getByText(/Đơn giá và giá trị chỉ hiện với người được cấp quyền xem giá kho/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/1\.500\.000|54\.750\.000/);
    await waitFor(() => expect(screen.queryByText('Lập kho công trình')).toBeNull());
  });

  it('thủ kho nhập theo đơn mua: chọn đơn, ghi số thực nhận và số lô; không có ô giá; lập xong mở phiếu để chụp ảnh và ghi sổ', async () => {
    const server = mockServer({
      '/api/toi': KEEPER, '/api/kho?projectId=p1': [WAREHOUSE], '/api/kho/k1/phieu': [{ ...RECEIPT_POSTED, dong: undefined, soDong: 1 }], '/api/kho/k1/don-mua-cho-nhap': AWAITING,
      '/api/kho/k1/ton': { dong: [] }, '/api/du-an/p1/hang-muc': [], '/api/du-an/p1/hop-dong': [],
      'POST /api/kho/k1/phieu': () => ({ status: 201, body: { id: 'pn2' } }),
    });
    render(<VouchersTab projectId="p1" warehouseId={null} />);
    const list = await screen.findByRole('table', { name: 'Phiếu kho của Kho công trình giả lập' });
    expect(within(list).getByRole('link', { name: 'PN-KCT-01-0001' })).toHaveAttribute('href', '#/phieu-kho/pn1');
    expect(within(list).getByText('Đã ghi sổ')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Nhập kho theo đơn mua'));
    fireEvent.change(await screen.findByLabelText('Đơn mua'), { target: { value: 'dm1' } });
    // Mỗi dòng đơn mua một khối xếp dọc (dùng được trên điện thoại): số đặt, đã nhận, còn nhận và hai ô nhập; không có ô giá.
    const lines = screen.getByRole('group', { name: 'Các dòng còn nhận của đơn DM-0001' });
    expect(lines).toHaveTextContent('đặt 60 tấn · đã nhận 30 · còn nhận 30');
    expect(within(lines).getAllByRole('textbox')).toHaveLength(4);
    expect(lines.textContent).not.toMatch(/giá/i);
    // Chưa ghi ngày: báo lỗi ngay, không gọi máy chủ.
    fireEvent.change(screen.getByLabelText('Thực nhận Xi măng PCB40 giả lập'), { target: { value: '10,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu nhập' }));
    expect(await screen.findByText('Cần nhập ngày nhập kho.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(screen.getByLabelText('Ngày nhập kho'), { target: { value: '2026-10-08' } });
    fireEvent.change(screen.getByLabelText('Số lô Xi măng PCB40 giả lập'), { target: { value: 'LÔ-GL-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu nhập' }));
    await waitFor(() => expect(window.location.hash).toBe('#/phieu-kho/pn2'));
    const sent = server.calls.find((c) => c.method === 'POST' && c.url === '/api/kho/k1/phieu')!;
    expect(jsonOf(sent.body)).toEqual({ loai: 'PHIEU_NHAP', ngay: '2026-10-08', donMuaId: 'dm1', soChungTu: null, dong: [{ dongDonMuaId: 'dl1', soLuong: '10.5', soLo: 'LÔ-GL-02' }] });
  });

  it('xuất kho: chọn vật tư còn tồn, xuất cho thầu phụ thì chọn hợp đồng giao thầu (cấp hộ); người chỉ xem không có form', async () => {
    const routes = {
      '/api/kho?projectId=p1': [WAREHOUSE], '/api/kho/k1/phieu': [], '/api/kho/k1/don-mua-cho-nhap': [], '/api/kho/k1/ton': { dong: STOCK.kho[0].dong },
      '/api/du-an/p1/hang-muc': [{ id: 'w1', code: 'T1', name: 'Trụ T1', children: [] }], '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }, { id: 'c2', number: 'HĐTP-GL-01', direction: 'GIAO_THAU' }],
    };
    const server = mockServer({ ...routes, '/api/toi': KEEPER, 'POST /api/kho/k1/phieu': () => ({ status: 201, body: { id: 'px9' } }) });
    const { unmount } = render(<VouchersTab projectId="p1" warehouseId="k1" />);
    fireEvent.click(await screen.findByText('Xuất kho'));
    fireEvent.change(screen.getByLabelText('Ngày xuất kho'), { target: { value: '2026-10-12' } });
    fireEvent.change(screen.getByLabelText('Xuất cho'), { target: { value: 'THAU_PHU' } });
    const contract = await screen.findByLabelText('Hợp đồng giao thầu');
    await waitFor(() => expect(within(contract).getAllByRole('option').map((o) => o.textContent)).toEqual(['Chọn hợp đồng', 'HĐTP-GL-01'])); // chỉ hợp đồng giao thầu
    expect(screen.getByText(/thành khoản khấu trừ ở kỳ thanh toán của thầu phụ/)).toBeInTheDocument();
    fireEvent.change(contract, { target: { value: 'c2' } });
    const material = screen.getByLabelText('Vật tư 1');
    await waitFor(() => expect(within(material).getAllByRole('option').map((o) => o.textContent)).toEqual(['Chọn vật tư còn tồn', 'XM-PCB40 — Xi măng PCB40 giả lập (tồn 36,5 tấn)'])); // thép tồn 0 không chọn được
    fireEvent.change(material, { target: { value: 'xm' } });
    fireEvent.change(screen.getByLabelText('Số lượng 1'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu xuất' }));
    await waitFor(() => expect(window.location.hash).toBe('#/phieu-kho/px9'));
    expect(jsonOf(server.calls.find((c) => c.method === 'POST')!.body)).toMatchObject({ loai: 'PHIEU_XUAT', doiTuongXuat: 'THAU_PHU', hopDongThauPhuId: 'c2', dong: [{ vatTuId: 'xm', soLuong: '2' }] });
    unmount();

    // Chỉ huy trưởng chỉ xem được: không có form nhập, xuất.
    mockServer({ ...routes, '/api/toi': CHIEF });
    render(<VouchersTab projectId="p1" warehouseId="k1" />);
    expect(await screen.findByText('Kho chưa có phiếu nào.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Xuất kho')).toBeNull());
    expect(screen.queryByText('Nhập kho theo đơn mua')).toBeNull();
  });

  it('một phiếu xuất nháp vượt định mức: báo rõ, thủ kho không thấy giá; giám đốc dự án duyệt cho xuất vượt rồi mới ghi sổ', async () => {
    mockServer({ '/api/toi': KEEPER, '/api/phieu-kho/px1': ISSUE_DRAFT, '/api/tep*': [] });
    const { unmount, container } = render(<StockVoucherPage id="px1" />);
    expect(await screen.findByRole('heading', { name: /Phiếu xuất PX-KCT-01-0003/ })).toBeInTheDocument();
    expect(screen.getByText(/lũy kế xuất 52,5 vượt 105% mức được phép 48/)).toBeInTheDocument();
    expect(screen.getByText(/duyệt rồi mới ghi sổ được/)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Vật tư trên phiếu' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mã', 'Vật tư', 'Đơn vị', 'Số lượng', 'Định mức']);
    expect(within(table).getByText('Vượt — cần duyệt')).toBeInTheDocument();
    expect(container.textContent).toMatch(/không có quyền xem giá/);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Duyệt cho xuất vượt định mức' })).toBeNull()); // thủ kho không có quyền duyệt
    expect(screen.getByRole('button', { name: 'Ghi sổ' })).toBeInTheDocument();
    // Trên điện thoại nút "Chụp ảnh" mở máy ảnh để chụp phiếu cân (M22-6b).
    expect(await screen.findByLabelText('Chụp ảnh')).toHaveAttribute('capture', 'environment');
    unmount();

    const server = mockServer({ '/api/toi': DIRECTOR, '/api/phieu-kho/px1': ISSUE_DRAFT, '/api/tep*': [], 'POST /api/phieu-kho/px1/duyet-vuot-dinh-muc': { ...ISSUE_DRAFT, dinhMuc: { ...ISSUE_DRAFT.dinhMuc!, daDuyet: true } } });
    render(<StockVoucherPage id="px1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt cho xuất vượt định mức' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/phieu-kho/px1/duyet-vuot-dinh-muc')).toBe(true));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ghi sổ' })).toBeNull()); // giám đốc dự án không ghi sổ phiếu xuất (việc của thủ kho)
  });

  it('phiếu nhập đã ghi sổ: người được xem giá thấy đơn giá, giá trị; không còn nút ghi sổ, xóa; tải ảnh phiếu cân lên và thấy trong danh sách', async () => {
    const files: { id: string; fileName: string; createdAt: string }[] = [];
    const server = mockServer({
      '/api/toi': { ...SUPPLY, vaiTro: [{ ...SUPPLY.vaiTro[0], quyen: [...SUPPLY.vaiTro[0].quyen, 'KHO_NHAP_XUAT'] }] }, '/api/phieu-kho/pn1': RECEIPT_POSTED, '/api/tep*': () => ({ body: files }),
      'POST /api/tep': () => {
        files.push({ id: 't1', fileName: 'phieu-can.jpg', createdAt: '2026-10-05T08:10:00.000Z' });
        return { status: 201, body: { id: 't1' } };
      },
    });
    render(<StockVoucherPage id="pn1" />);
    const table = await screen.findByRole('table', { name: 'Vật tư trên phiếu' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mã', 'Vật tư', 'Đơn vị', 'Số lượng', 'Số lô', 'Đơn giá (đồng)', 'Giá trị (đồng)']);
    expect(within(table).getByText('Xi măng PCB40 giả lập').closest('tr')).toHaveTextContent('LÔ-GL-01');
    expect(screen.getByText('45.000.000 đ')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ghi sổ' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xóa nháp' })).toBeNull();
    expect(await screen.findByText('Chưa có ảnh, tệp nào.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Chọn ảnh có sẵn'), { target: { files: [new File(['x'], 'phieu-can.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByRole('button', { name: 'phieu-can.jpg' })).toBeInTheDocument();
    const upload = server.calls.find((c) => c.method === 'POST' && c.url === '/api/tep')!;
    expect((upload.body as FormData).get('doiTuong')).toBe('StockVoucher');
    expect((upload.body as FormData).get('doiTuongId')).toBe('pn1');
  });
});

describe('M9-5: đề xuất, định mức, đơn mua, đối chiếu ba chiều, công nợ', () => {
  it('đề xuất vật tư: chỉ huy trưởng lập nháp; giám đốc dự án thấy cảnh báo vượt nhu cầu, duyệt hoặc từ chối có lý do', async () => {
    const listRow = { ...REQUISITION, dong: undefined, soDong: 1 };
    const server = mockServer({ '/api/toi': CHIEF, '/api/du-an/p1/de-xuat-vat-tu': [listRow], '/api/vat-tu': [{ id: 'xm', ma: 'XM-PCB40', ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: null }], 'POST /api/du-an/p1/de-xuat-vat-tu': () => ({ status: 201, body: { id: 'dx2' } }) });
    const { unmount } = render(<RequisitionsTab projectId="p1" requisitionId={null} />);
    const list = await screen.findByRole('table', { name: 'Đề xuất vật tư của công trình' });
    expect(within(list).getByRole('link', { name: 'DX-0001' })).toHaveAttribute('href', '#/du-an/p1/kho/de-xuat/dx1');
    expect(within(list).getByText('Chờ duyệt')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Lập đề xuất vật tư'));
    fireEvent.change(screen.getByLabelText('Ngày đề xuất'), { target: { value: '2026-10-01' } });
    await waitFor(() => expect(within(screen.getByLabelText('Vật tư 1')).getAllByRole('option')).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('Vật tư 1'), { target: { value: 'xm' } });
    fireEvent.change(screen.getByLabelText('Số lượng 1'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp đề xuất' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/kho/de-xuat/dx2'));
    const sent = jsonOf(server.calls.find((c) => c.method === 'POST')!.body) as { khoaDongBo?: string };
    expect(sent.khoaDongBo).toMatch(/^nt-[0-9a-f]{18}$/);
    delete sent.khoaDongBo;
    expect(sent).toEqual({ ngay: '2026-10-01', ghiChu: null, giaiTrinh: null, dong: [{ vatTuId: 'xm', soLuong: '100', ngayCan: null }] });
    unmount();

    const approve = mockServer({ '/api/toi': DIRECTOR, '/api/du-an/p1/de-xuat-vat-tu': [listRow], '/api/de-xuat-vat-tu/dx1': REQUISITION, 'POST /api/de-xuat-vat-tu/dx1/tu-choi': { ...REQUISITION, trangThai: 'TU_CHOI' } });
    render(<RequisitionsTab projectId="p1" requisitionId="dx1" />);
    expect(await screen.findByText('Đề xuất vượt nhu cầu theo định mức')).toBeInTheDocument();
    expect(screen.getByText(/lũy kế đề xuất 100 vượt nhu cầu 80/)).toBeInTheDocument();
    expect(screen.getByText(/Chưa có giải trình/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Duyệt' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Hủy đề xuất' })).toBeNull()); // giám đốc dự án không phải người lập
    expect(screen.queryByText('Lập đề xuất vật tư')).toBeNull();
    // Từ chối phải ghi lý do.
    vi.spyOn(window, 'prompt').mockReturnValueOnce('');
    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    expect(await screen.findByText('Cần ghi lý do.')).toBeInTheDocument();
    vi.spyOn(window, 'prompt').mockReturnValueOnce('Chưa có giải trình (giả lập)');
    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    await waitFor(() => expect(approve.calls.find((c) => c.method === 'POST')).toBeDefined());
    expect(jsonOf(approve.calls.find((c) => c.method === 'POST')!.body)).toEqual({ lyDo: 'Chưa có giải trình (giả lập)' });
  });

  it('bảng định mức – đã dùng – còn được dùng: dòng vượt ngưỡng cần duyệt tô đỏ, ngưỡng lấy từ cấu hình của máy chủ, không có giá', async () => {
    mockServer({ '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }], '/api/hop-dong/c1/dinh-muc/doi-chieu': NORMS });
    const { container } = render(<NormsTab projectId="p1" contractId={null} />);
    const table = await screen.findByRole('table', { name: 'Định mức, đã dùng, còn được dùng theo dòng BOQ' });
    const over = within(table).getByText('AF.11213 — Bê tông bệ trụ').closest('tr')!;
    expect(over).toHaveClass('ui-dong-loi');
    expect(over).toHaveTextContent('0,400000');
    expect(over).toHaveTextContent('-4,5');
    expect(over).toHaveTextContent('109,38%');
    expect(within(over).getByText('Vượt — cần duyệt')).toBeInTheDocument();
    expect(within(table).getByText('Cốt thép bệ trụ').closest('tr')).toHaveTextContent('Trong định mức');
    expect(kpi('Đang vượt định mức')).toHaveTextContent('1');
    expect(kpi('Ngưỡng cảnh báo, cần duyệt')).toHaveTextContent('100% · 105%');
    expect(within(screen.getByRole('table', { name: 'Tổng theo vật tư' })).getByText('XM-PCB40').closest('tr')).toHaveTextContent('36,5');
    expect(container.textContent).not.toMatch(/đơn giá|\(đồng\)|\d đ\b/i);
  });

  it('đơn mua: xem dòng, gợi ý lệch giá, phiếu nhập; giám đốc dự án duyệt hoặc trả lại có lý do; phòng vật tư không thấy nút duyệt ở đơn nháp', async () => {
    const server = mockServer({ '/api/toi': DIRECTOR, '/api/du-an/p1/don-mua': [{ ...ORDER, dong: undefined, soDong: 1 }], '/api/don-mua/dm1': ORDER, 'POST /api/don-mua/dm1/duyet': { ...ORDER, trangThai: 'DA_DUYET' } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { unmount } = render(<OrdersTab projectId="p1" orderId="dm1" />);
    const lines = await screen.findByRole('table', { name: 'Vật tư của đơn mua DM-0001' });
    expect(within(lines).getByText(/cao hơn 13,33% so với lần mua gần nhất/)).toBeInTheDocument();
    expect(lines).toHaveTextContent('90.000.000');
    expect(kpi('Tổng sau thuế')).toHaveTextContent('115.500.000 đ');
    expect(kpi('Tổng sau thuế')).toHaveTextContent('Bậc duyệt: Giám đốc dự án');
    expect(screen.getByRole('link', { name: 'PN-KCT-01-0001' })).toHaveAttribute('href', '#/phieu-kho/pn1');
    fireEvent.click(screen.getByRole('button', { name: 'Duyệt đơn' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/don-mua/dm1/duyet')).toBe(true));
    unmount();

    mockServer({ '/api/toi': SUPPLY, '/api/du-an/p1/don-mua': [], '/api/don-mua/dm1': { ...ORDER, trangThai: 'NHAP' } });
    render(<OrdersTab projectId="p1" orderId="dm1" />);
    expect(await screen.findByRole('button', { name: 'Trình duyệt' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duyệt đơn' })).toBeNull();
    expect(await screen.findByText('Chưa có đơn mua nào.')).toBeInTheDocument();
  });

  it('M9 bài 3 (giao diện): hóa đơn lệch số lượng hiện "Giữ lại" kèm lý do lệch, không có nút duyệt trả; hóa đơn khớp thì kế toán trưởng duyệt trả', async () => {
    const list = [{ ...INVOICE, doiChieu: undefined, dong: undefined, canhBao: undefined }, { ...INVOICE_OK, doiChieu: undefined, dong: undefined, canhBao: undefined }];
    const held = mockServer({ '/api/toi': CHIEF_ACCOUNTANT, '/api/du-an/p1/hoa-don-nha-cung-cap': list, '/api/hoa-don-nha-cung-cap/hd1': INVOICE, 'POST /api/hoa-don-nha-cung-cap/hd1/doi-chieu-lai': INVOICE });
    const { unmount } = render(<SupplierInvoicesTab projectId="p1" invoiceId="hd1" />);
    const match = await screen.findByRole('table', { name: 'Đối chiếu ba chiều: hóa đơn, đơn mua, phiếu nhập' });
    const row = within(match).getByText('Xi măng PCB40 giả lập').closest('tr')!;
    expect(row).toHaveClass('ui-dong-loi');
    expect(row).toHaveTextContent('lũy kế hóa đơn 40.0000 vượt số đã nhập kho 30.0000');
    expect(within(match).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Vật tư', 'Hóa đơn', 'Lũy kế hóa đơn', 'Đã nhập kho', 'Đặt mua', 'Giá hóa đơn', 'Giá đơn mua', 'Kết quả']);
    expect(kpi('Hóa đơn bị giữ lại')).toHaveTextContent('1');
    expect(kpi('Khớp, chờ duyệt trả')).toHaveTextContent('1');
    const table = screen.getByRole('table', { name: 'Hóa đơn nhà cung cấp và kết quả đối chiếu ba chiều' });
    expect(within(table).getByRole('link', { name: 'GL/26E số 0001' }).closest('tr')).toHaveClass('ui-dong-loi');
    // Bị giữ: không có nút duyệt trả, dù là kế toán trưởng. Đối chiếu lại được.
    expect(await screen.findByRole('button', { name: 'Đối chiếu lại' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duyệt trả' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Đối chiếu lại' }));
    await waitFor(() => expect(held.calls.some((c) => c.method === 'POST' && c.url === '/api/hoa-don-nha-cung-cap/hd1/doi-chieu-lai')).toBe(true));
    unmount();

    const ok = mockServer({ '/api/toi': CHIEF_ACCOUNTANT, '/api/du-an/p1/hoa-don-nha-cung-cap': list, '/api/hoa-don-nha-cung-cap/hd2': INVOICE_OK, 'POST /api/hoa-don-nha-cung-cap/hd2/duyet-tra': { ...INVOICE_OK, trangThai: 'DA_DUYET' } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const second = render(<SupplierInvoicesTab projectId="p1" invoiceId="hd2" />);
    expect(await screen.findByText('Khớp', { selector: '.ui-nhan' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt trả' }));
    await waitFor(() => expect(ok.calls.some((c) => c.method === 'POST' && c.url === '/api/hoa-don-nha-cung-cap/hd2/duyet-tra')).toBe(true));
    second.unmount();

    // Kế toán (người nhập) không có quyền duyệt trả; phòng vật tư chỉ xem.
    mockServer({ '/api/toi': ACCOUNTANT, '/api/du-an/p1/hoa-don-nha-cung-cap': list, '/api/hoa-don-nha-cung-cap/hd2': INVOICE_OK });
    const third = render(<SupplierInvoicesTab projectId="p1" invoiceId="hd2" />);
    expect(await screen.findByRole('button', { name: 'Hủy hóa đơn' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Duyệt trả' })).toBeNull());
    third.unmount();
    mockServer({ '/api/toi': SUPPLY, '/api/du-an/p1/hoa-don-nha-cung-cap': list, '/api/hoa-don-nha-cung-cap/hd2': INVOICE_OK });
    render(<SupplierInvoicesTab projectId="p1" invoiceId="hd2" />);
    await screen.findByRole('table', { name: 'Đối chiếu ba chiều: hóa đơn, đơn mua, phiếu nhập' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Hủy hóa đơn' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Đối chiếu lại' })).toBeNull();
  });

  it('GY-0042b: chưa tới lượt thì kế toán trưởng không thấy nút duyệt trả; Ban điều hành khu vực đến lượt thì mở được đúng hóa đơn, duyệt xong quay về Chờ tôi duyệt', async () => {
    const list = [{ ...INVOICE_OK, doiChieu: undefined, dong: undefined, canhBao: undefined }];
    mockServer({ '/api/toi': CHIEF_ACCOUNTANT, '/api/du-an/p1/hoa-don-nha-cung-cap': list, '/api/hoa-don-nha-cung-cap/hd2': { ...INVOICE_OK, choToiDuyet: false } });
    const first = render(<SupplierInvoicesTab projectId="p1" invoiceId="hd2" />);
    expect(await screen.findByRole('button', { name: 'Hủy hóa đơn' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duyệt trả' })).toBeNull();
    first.unmount();

    const REGION = role('BAN_DIEU_HANH_KV', ['KHO_XEM', 'DON_MUA_XEM', 'VAT_TU_DE_XUAT_DUYET']);
    const server = mockServer({ '/api/toi': REGION, '/api/du-an/p1': { code: 'GLC-NA-01', name: 'Cầu giả lập' }, '/api/hoa-don-nha-cung-cap/hd2': { ...INVOICE_OK, choToiDuyet: true }, 'POST /api/hoa-don-nha-cung-cap/hd2/duyet-tra': { ...INVOICE_OK, choToiDuyet: false } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<StockProjectPage projectId="p1" tab="hoa-don" itemId="hd2" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt trả' }));
    await waitFor(() => expect(window.location.hash).toContain('cho-toi-duyet'));
    const urls = server.calls.map((c) => c.url);
    // Không gọi danh sách hóa đơn, công nợ, tệp đính kèm, tồn kho: người này không có quyền xem các phần đó.
    for (const part of ['/du-an/p1/hoa-don-nha-cung-cap', '/cong-no-nha-cung-cap', '/tep?', '/ton-kho']) expect(urls.filter((x) => x.includes(part))).toEqual([]);
    expect(screen.queryByRole('link', { name: 'Đối chiếu ba chiều' })).toBeNull();
  });

  it('công nợ nhà cung cấp: còn phải trả, quá hạn, trả trước, hàng về chưa có hóa đơn và bảng tuổi nợ — đều là số của máy chủ; máy chủ từ chối thì hiện đúng thông báo', async () => {
    mockServer({ '/api/du-an/p1/cong-no-nha-cung-cap': DEBT });
    const { unmount } = render(<SupplierDebtTab projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Công nợ theo nhà cung cấp (đồng)' });
    const row = within(table).getByText('Nhà cung cấp giả lập').closest('tr')!;
    expect(row).toHaveTextContent('115.500.000');
    expect(row).toHaveTextContent('54.250.000');
    expect(kpi('Còn phải trả nhà cung cấp')).toHaveTextContent('54.250.000 đ');
    expect(kpi('Trong đó đã quá hạn')).toHaveTextContent('46.000.000 đ');
    expect(kpi('Hàng về chưa có hóa đơn')).toHaveTextContent('7.500.000 đ');
    const aging = screen.getByRole('table', { name: 'Tuổi nợ nhà cung cấp' });
    expect(within(aging).getByText('Quá hạn 31–60 ngày').closest('tr')).toHaveTextContent('46.000.000');
    expect(within(aging).getByText('Chưa có hạn').closest('tr')).toHaveTextContent('8.250.000');
    unmount();

    mockServer({ '/api/du-an/p1/cong-no-nha-cung-cap': () => ({ status: 403, body: { message: 'Bạn không có quyền thực hiện thao tác này (cần quyền CONG_NO_NCC_XEM).' } }) });
    render(<SupplierDebtTab projectId="p1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('cần quyền CONG_NO_NCC_XEM');
  });
});
