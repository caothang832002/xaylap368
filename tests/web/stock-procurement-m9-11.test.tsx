// M9-11 (docs/58 mục E.5, E.6 số 7; PL-06): kiểm thử màn hình mua sắm mở rộng —
// thẻ Báo giá (lập từ đề xuất đã duyệt, nhập báo giá, bảng so sánh tô xanh giá thấp nhất, điểm tổng hợp,
// chọn theo yêu cầu / dòng kèm lý do bắt buộc → tạo đơn mua nháp, che giá với thủ kho);
// khối Kiểm nhận trên phiếu nhập (từng dòng một thẻ trên điện thoại, chụp ảnh, chất lượng chờ thí nghiệm PL-06,
// lập phiếu trả lại nhà cung cấp TRA_NCC);
// thẻ Nhà cung cấp (5 chỉ số tự động, lịch sử báo giá và đơn mua, hộp thoại Đánh giá theo tiêu chí cấu hình).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { StockProjectPage, StockVoucherPage } from '../../app/web/src/pages/StockPage';
import { QuotationsTab } from '../../app/web/src/pages/StockQuotations';
import { SuppliersTab } from '../../app/web/src/pages/StockSuppliers';
import { parseRoute } from '../../app/web/src/router';
import type { OpenRequisitionLine, Voucher } from '../../app/web/src/stock/model';
import {
  awardNeedsReason,
  EMPTY_RFQ_FORM,
  emptyQuotationEntryForm,
  formatPriceDeviationBp,
  formatRatingThousandths,
  formatScore,
  initInspectionForm,
  initSupplierEvaluationForm,
  toAwardPayload,
  toInspectionPayload,
  toQuotationPayload,
  toQuotationRequestPayload,
  toSupplierEvaluationPayload,
  type QuotationComparison,
  type QuotationRequestDetail,
  type ReceiptInspectionDetail,
  type SupplierDetailReport,
  type SupplierSummaryReport,
} from '../../app/web/src/stock/procurement';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = 'p1') => ({
  id: 'u1',
  hoTen: 'Người dùng giả lập',
  vaiTro: [{ vaiTro, duAnId, quyen: ['DU_AN_XEM', ...quyen] }],
  quyenCapRieng: [],
});

const SUPPLY = role('PHONG_VAT_TU', ['KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_XEM', 'DON_MUA_LAP', 'BAO_GIA_LAP', 'BAO_GIA_CHON', 'NCC_DANH_GIA']);
const KEEPER = role('THU_KHO', ['KHO_XEM', 'KHO_NHAP_XUAT', 'KIEM_NHAN_LAP']);
const DIRECTOR = role('GIAM_DOC_DU_AN', ['KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_XEM', 'BAO_GIA_CHON', 'NCC_DANH_GIA']);

const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const kpi = (name: string) => screen.getByText(name, { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;

const OPEN_REQ_LINES: OpenRequisitionLine[] = [
  {
    dongDeXuatId: 'dx-l1',
    soDeXuat: 'DX-0001',
    vatTuId: 'xm',
    maVatTu: 'XM-PCB40',
    tenVatTu: 'Xi măng PCB40 giả lập',
    donVi: 'tấn',
    soLuongDuyet: '100.0000',
    daDatMua: '20.0000',
    conDuocMua: '80.0000',
    ngayCan: '2026-12-20T00:00:00.000Z',
  },
];

const SUPPLIERS = [
  { id: 'ncc1', ma: 'NCC-01', ten: 'Công ty Vật liệu A (giả lập)' },
  { id: 'ncc2', ma: 'NCC-02', ten: 'Công ty Vật liệu B (giả lập)' },
];

const RFQ_DETAIL: QuotationRequestDetail = {
  id: 'yc1',
  projectId: 'p1',
  muaChungCongTy: false,
  so: 'YCBG-0001',
  trangThai: 'DA_GUI',
  ngay: '2026-12-01T00:00:00.000Z',
  hanNhan: '2026-12-15T23:59:59.999Z',
  daQuaHan: false,
  noiGiao: 'Công trường cầu giả lập',
  dieuKienGiao: 'Giao tận chân công trình',
  ghiChu: 'Hỏi giá đợt 1',
  daCheGia: false,
  nguoiLapId: 'u1',
  lapLuc: '2026-12-01T08:00:00.000Z',
  guiLuc: '2026-12-01T09:00:00.000Z',
  dongNhanLuc: null,
  nguoiHuyId: null,
  huyLuc: null,
  lyDoHuy: null,
  dong: [
    {
      id: 'rl1',
      projectId: 'p1',
      dongDeXuatId: 'dx-l1',
      deXuatId: 'dx1',
      soDeXuat: 'DX-0001',
      vatTuId: 'xm',
      maVatTu: 'XM-PCB40',
      tenVatTu: 'Xi măng PCB40 giả lập',
      donVi: 'tấn',
      soLuong: '50.0000',
      ngayCan: '2026-12-20T00:00:00.000Z',
      donGiaUocTinh: '1500000',
      thanhTienUocTinh: '75000000',
      ghiChu: null,
    },
  ],
  nhaCungCapMoi: [
    { id: 'inv1', nhaCungCapId: 'ncc1', maNhaCungCap: 'NCC-01', tenNhaCungCap: 'Công ty Vật liệu A (giả lập)', kenh: 'NGOAI_PHAN_MEM', guiLuc: '2026-12-01T09:00:00.000Z', ghiChu: null, soPhienBanBaoGia: 1 },
    { id: 'inv2', nhaCungCapId: 'ncc2', maNhaCungCap: 'NCC-02', tenNhaCungCap: 'Công ty Vật liệu B (giả lập)', kenh: 'NGOAI_PHAN_MEM', guiLuc: '2026-12-01T09:00:00.000Z', ghiChu: null, soPhienBanBaoGia: 1 },
  ],
  baoGiaMoiNhat: [
    {
      id: 'bg1', yeuCauId: 'yc1', projectId: 'p1', nhaCungCapId: 'ncc1', maNhaCungCap: 'NCC-01', tenNhaCungCap: 'Công ty Vật liệu A (giả lập)',
      phienBan: 1, laBanMoiNhat: true, ngayNhan: '2026-12-02T00:00:00.000Z', hieuLucDen: '2026-12-30T00:00:00.000Z',
      thueSuatPhanVan: 1000, dieuKhoanThanhToan: 'Nợ 30 ngày', soNgayNo: 30, thoiGianGiaoNgay: 3,
      tongTruocThue: '70000000', tienThue: '7000000', tong: '77000000', ghiChu: null, trangThai: 'HOP_LE', lyDoLoai: null,
      nguoiNhapId: 'u1', taoLuc: '2026-12-02T08:00:00.000Z', daCheGia: false,
      dong: [{ id: 'bgl1', dongYeuCauId: 'rl1', projectId: 'p1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuongCungCap: '50.0000', donGia: '1400000', thanhTien: '70000000', vatTuThayThe: null, ghiChu: null }],
    },
    {
      id: 'bg2', yeuCauId: 'yc1', projectId: 'p1', nhaCungCapId: 'ncc2', maNhaCungCap: 'NCC-02', tenNhaCungCap: 'Công ty Vật liệu B (giả lập)',
      phienBan: 1, laBanMoiNhat: true, ngayNhan: '2026-12-02T00:00:00.000Z', hieuLucDen: '2026-12-30T00:00:00.000Z',
      thueSuatPhanVan: 1000, dieuKhoanThanhToan: 'Nợ 15 ngày', soNgayNo: 15, thoiGianGiaoNgay: 2,
      tongTruocThue: '75000000', tienThue: '7500000', tong: '82500000', ghiChu: null, trangThai: 'HOP_LE', lyDoLoai: null,
      nguoiNhapId: 'u1', taoLuc: '2026-12-02T09:00:00.000Z', daCheGia: false,
      dong: [{ id: 'bgl2', dongYeuCauId: 'rl1', projectId: 'p1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuongCungCap: '50.0000', donGia: '1500000', thanhTien: '75000000', vatTuThayThe: null, ghiChu: null }],
    },
  ],
  quyetDinhChon: null,
};

const COMPARISON: QuotationComparison = {
  yeuCauId: 'yc1',
  soYeuCau: 'YCBG-0001',
  projectId: 'p1',
  trangThai: 'DA_GUI',
  daCheGia: false,
  giaTriUocTinh: '75000000',
  soBaoGiaHopLe: 2,
  soBaoGiaToiThieu: 3,
  thieuBaoGiaToiThieu: true,
  canhBaoThieuBaoGia: 'Giá trị ước tính 75000000 đồng cần tối thiểu 3 báo giá hợp lệ, hiện mới có 2. Chỉ cảnh báo, khi chọn bắt buộc ghi lý do.',
  giaTongThapNhat: '70000000',
  trongSo: { giaPhanVan: 6000, thoiGianGiaoPhanVan: 1500, thanhToanPhanVan: 1000, danhGiaNccPhanVan: 1500 },
  congThuc: 'Điểm tổng hợp (thang 10.000) = Giá (60%) + Thời gian giao (15%) + Điều khoản thanh toán (10%) + Đánh giá nhà cung cấp (15%). Chỉ để tham khảo, quyết định là của người chọn.',
  baoGia: [
    {
      baoGiaId: 'bg1', nhaCungCapId: 'ncc1', maNhaCungCap: 'NCC-01', tenNhaCungCap: 'Công ty Vật liệu A (giả lập)', phienBan: 1, trangThai: 'HOP_LE', lyDoLoai: null,
      duTatCaDong: true, duSoLuongMoiDong: true, tongTruocThue: '70000000', tienThue: '7000000', tong: '77000000', tongSoSanh: '70000000',
      thoiGianGiaoNgay: 3, soNgayNo: 30, dieuKhoanThanhToan: 'Nợ 30 ngày', laGiaThapNhat: true,
      diemGia: 10000, diemThoiGianGiao: 6667, diemThanhToan: 10000, diemDanhGiaNcc: 8000, danhGiaNccTuTrungVi: false, ghiChuDanhGiaNcc: null, diemTongHop: 9200,
    },
    {
      baoGiaId: 'bg2', nhaCungCapId: 'ncc2', maNhaCungCap: 'NCC-02', tenNhaCungCap: 'Công ty Vật liệu B (giả lập)', phienBan: 1, trangThai: 'HOP_LE', lyDoLoai: null,
      duTatCaDong: true, duSoLuongMoiDong: true, tongTruocThue: '75000000', tienThue: '7500000', tong: '82500000', tongSoSanh: '75000000',
      thoiGianGiaoNgay: 2, soNgayNo: 15, dieuKhoanThanhToan: 'Nợ 15 ngày', laGiaThapNhat: false,
      diemGia: 9333, diemThoiGianGiao: 10000, diemThanhToan: 5000, diemDanhGiaNcc: 8000, danhGiaNccTuTrungVi: true, ghiChuDanhGiaNcc: 'Chưa có đánh giá nhà cung cấp — lấy trung vị.', diemTongHop: 8800,
    },
  ],
  dong: [
    {
      dongYeuCauId: 'rl1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuongYeuCau: '50.0000', giaThapNhat: '1400000',
      baoGia: [
        { baoGiaId: 'bg1', dongBaoGiaId: 'bgl1', nhaCungCapId: 'ncc1', tenNhaCungCap: 'Công ty Vật liệu A (giả lập)', soLuongCungCap: '50.0000', duSoLuongYeuCau: true, vatTuThayThe: null, donGia: '1400000', thanhTien: '70000000', laGiaThapNhat: true, diemGia: 10000, diemThoiGianGiao: 6667, diemThanhToan: 10000, diemDanhGiaNcc: 8000, diemTongHop: 9200 },
        { baoGiaId: 'bg2', dongBaoGiaId: 'bgl2', nhaCungCapId: 'ncc2', tenNhaCungCap: 'Công ty Vật liệu B (giả lập)', soLuongCungCap: '50.0000', duSoLuongYeuCau: true, vatTuThayThe: null, donGia: '1500000', thanhTien: '75000000', laGiaThapNhat: false, diemGia: 9333, diemThoiGianGiao: 10000, diemThanhToan: 5000, diemDanhGiaNcc: 8000, diemTongHop: 8800 },
      ],
    },
  ],
};

const RECEIPT_DRAFT: Voucher = {
  id: 'pn1',
  projectId: 'p1',
  khoId: 'k1',
  loai: 'PHIEU_NHAP',
  soPhieu: 'PN-KCT-01-0005',
  trangThai: 'NHAP',
  ngay: '2026-12-03T00:00:00.000Z',
  khoNhanId: null,
  nhaCungCapId: 'ncc1',
  donMuaId: 'dm1',
  soChungTu: 'PGH-01',
  doiTuongXuat: null,
  hangMucId: null,
  toDoi: null,
  hopDongThauPhuId: null,
  lyDo: null,
  ghiChu: null,
  nguoiLapId: 'u1',
  ghiSoLuc: null,
  nguoiDuyetVuotDinhMucId: null,
  daCheGia: true,
  tongGiaTri: null,
  dong: [
    { id: 'vl1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '50.0000', soLuongChungTu: '50.0000', chenhLechChungTu: '0.0000', donGia: null, giaTri: null, coDonGia: true, soLo: 'LO-01', mucVuotDinhMuc: null },
  ],
  kiemNhan: null,
  canhBaoKiemNhan: ['Vật tư "Xi măng PCB40 giả lập" (XM-PCB40) thuộc diện cần biên bản kiểm nhận (vật tư thuộc diện hợp quy (PL-06)) nhưng phiếu nhập chưa có biên bản kiểm nhận. Chỉ cảnh báo, không chặn ghi sổ.'],
};

const INSPECTION_DETAIL: ReceiptInspectionDetail = {
  id: 'kn1',
  projectId: 'p1',
  khoId: 'k1',
  so: 'BBKN-KCT-01-0001',
  phieuNhapId: 'pn1',
  phieuNhap: { id: 'pn1', so: 'PN-KCT-01-0005', trangThai: 'NHAP', ngay: '2026-12-03T00:00:00.000Z' },
  donMuaId: 'dm1',
  donMua: { id: 'dm1', so: 'DM-0001', trangThai: 'DA_DUYET' },
  nhaCungCapId: 'ncc1',
  tenNhaCungCap: 'Công ty Vật liệu A (giả lập)',
  ngayGio: '2026-12-03T08:00:00.000Z',
  diaDiem: 'Bãi tập kết cầu giả lập',
  thanhPhanNoiBo: [{ id: 'u1', hoTen: 'Thủ kho giả lập' }],
  daiDienNhaCungCap: 'Ông A (giả lập)',
  tuVanGiamSat: 'Ông B (giả lập)',
  ketQuaChung: 'DAT_MOT_PHAN',
  ghiChu: 'Có 5 tấn bao rách',
  nguoiLapId: 'u1',
  nguoiLap: 'Thủ kho giả lập',
  lapLuc: '2026-12-03T08:00:00.000Z',
  capNhatLuc: '2026-12-03T08:00:00.000Z',
  canhBao: ['Vật tư "Xi măng PCB40 giả lập" (XM-PCB40) đang ở trạng thái CHUA_KIEM (chờ thí nghiệm) theo biên bản kiểm nhận (BBKN-KCT-01-0001) — vẫn ghi sổ kèm cảnh báo và sẽ cảnh báo khi dùng cho nghiệm thu (PL-06).'],
  phieuTraNcc: [],
  dong: [
    {
      id: 'knl1', dongPhieuNhapId: 'vl1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn',
      soLuongGiao: '50.0000', soLuongDat: '45.0000', soLuongKhongDat: '5.0000', soLuongDaLapTra: '0.0000', soLuongConPhaiTra: '5.0000',
      lyDoKhongDat: 'HU_HONG', ghiChuKhongDat: 'Rách bao do mưa', tinhTrangBaoBi: 'Một số bao ẩm', chatLuong: 'CHUA_KIEM',
      hoSoVatLieuId: null, hoSoVatLieu: null, ghiChu: null,
    },
  ],
};

const SUPPLIER_SUMMARY: SupplierSummaryReport = {
  tieuChiCauHinh: [
    { ma: 'CHAT_LUONG', ten: 'Chất lượng hàng' },
    { ma: 'HO_SO_CHUNG_TU', ten: 'Hồ sơ chứng từ' },
    { ma: 'PHUC_VU', ten: 'Phục vụ' },
  ],
  daCheGia: false,
  nhaCungCap: [
    {
      id: 'ncc1', ma: 'NCC-01', ten: 'Công ty Vật liệu A (giả lập)', maSoThue: '0100000001',
      soLanDanhGia: 1, diemGanNhat: 4.333, diemGanNhatPhanNghin: 4333, danhGiaGanNhatLuc: '2026-12-01T00:00:00.000Z',
      chiSo: {
        giaoDungHan: { soDungHan: 3, tongSoLanGiao: 4, tyLePhanVan: 7500 },
        khongDatKiemNhan: { soLuongKhongDat: '5.0000', soLuongGiao: '50.0000', soBienBan: 1, tyLePhanVan: 1000 },
        hoaDonLechBaChieu: { soHoaDonLech: 0, tongHoaDon: 2, tyLePhanVan: 0 },
        baoGia: { soDaGui: 2, soDaTrung: 1, tyLeTrungPhanVan: 5000 },
        doLechGiaThapNhat: { doLechPhanVan: 250, soDongSoSanh: 4 },
      },
    },
  ],
};

const SUPPLIER_DETAIL: SupplierDetailReport = {
  nhaCungCap: { id: 'ncc1', ma: 'NCC-01', ten: 'Công ty Vật liệu A (giả lập)', maSoThue: '0100000001' },
  tieuChiCauHinh: SUPPLIER_SUMMARY.tieuChiCauHinh,
  daCheGia: false,
  diemGanNhat: 4.333,
  diemGanNhatPhanNghin: 4333,
  soLanDanhGia: 1,
  chiSo: SUPPLIER_SUMMARY.nhaCungCap[0]!.chiSo,
  danhGia: [
    {
      id: 'ev1', nhaCungCapId: 'ncc1', projectId: 'p1', phamVi: 'THEO_KY', ky: '2026-Q4', donMuaId: null, soDonMua: null,
      diem: [{ ma: 'CHAT_LUONG', ten: 'Chất lượng hàng', diem: 4 }, { ma: 'HO_SO_CHUNG_TU', ten: 'Hồ sơ chứng từ', diem: 5 }, { ma: 'PHUC_VU', ten: 'Phục vụ', diem: 4 }],
      diemTrungBinh: 4.333, diemTrungBinhPhanNghin: 4333, nhanXet: 'Giao hàng ổn định', nguoiDanhGiaId: 'u1', nguoiDanhGia: 'Giám đốc dự án giả lập', danhGiaLuc: '2026-12-01T00:00:00.000Z',
    },
  ],
  lichSuDonMua: [
    { id: 'dm1', projectId: 'p1', so: 'DM-0001', ngay: '2026-11-15T00:00:00.000Z', ngayGiaoDuKien: '2026-11-20T00:00:00.000Z', trangThai: 'DA_DONG', tongTien: '77000000' },
  ],
  lichSuBaoGia: [
    { id: 'bg1', yeuCauId: 'yc1', soYeuCau: 'YCBG-0001', ngayYeuCau: '2026-12-01T00:00:00.000Z', trangThaiYeuCau: 'DA_GUI', phienBan: 1, trangThai: 'HOP_LE', nhanLuc: '2026-12-02T00:00:00.000Z', thoiGianGiaoNgay: 3, soNgayNo: 30, tongTien: '77000000' },
  ],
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

describe('M9-11: hàm thuần cho báo giá, kiểm nhận và đánh giá nhà cung cấp', () => {
  it('lập yêu cầu báo giá, nhập báo giá và kiểm tra lý do bắt buộc khi chọn', () => {
    const rfq = {
      ...EMPTY_RFQ_FORM,
      ngay: '2026-12-01',
      hanNhan: '2026-12-10',
      noiGiao: 'Công trường giả lập',
      dong: { 'dx-l1': { soLuong: '50', ngayCan: '2026-12-20', donGiaUocTinh: '1.500.000' } },
      nhaCungCapIds: ['ncc1', 'ncc2'],
    };
    expect(toQuotationRequestPayload(OPEN_REQ_LINES, rfq, true)).toEqual({
      ngay: '2026-12-01',
      hanNhan: '2026-12-10',
      noiGiao: 'Công trường giả lập',
      dieuKienGiao: null,
      ghiChu: null,
      dong: [{ dongDeXuatId: 'dx-l1', soLuong: '50', ngayCan: '2026-12-20', donGiaUocTinh: '1500000' }],
      moiNhaCungCap: [
        { nhaCungCapId: 'ncc1', kenh: 'NGOAI_PHAN_MEM' },
        { nhaCungCapId: 'ncc2', kenh: 'NGOAI_PHAN_MEM' },
      ],
    });
    expect(() => toQuotationRequestPayload(OPEN_REQ_LINES, { ...rfq, hanNhan: '2026-11-30' }, false)).toThrow(/Hạn nhận báo giá không được trước/);

    const qForm = {
      ...emptyQuotationEntryForm(RFQ_DETAIL.dong),
      nhaCungCapId: 'ncc1',
      thoiGianGiaoNgay: '3',
      soNgayNo: '30',
      thueSuat: '10',
      dong: { rl1: { donGia: '1.400.000', soLuongCungCap: '50', vatTuThayThe: '' } },
    };
    expect(toQuotationPayload(RFQ_DETAIL.dong, qForm)).toMatchObject({
      nhaCungCapId: 'ncc1',
      thueSuatPhanVan: 1000,
      thoiGianGiaoNgay: 3,
      soNgayNo: 30,
      dong: [{ dongYeuCauId: 'rl1', donGia: '1400000', soLuongCungCap: '50', vatTuThayThe: null }],
    });

    // Thiếu số báo giá tối thiểu hoặc không chọn giá thấp nhất → bắt buộc ghi lý do.
    const check = awardNeedsReason(COMPARISON, 'CA_YEU_CAU', 'bg2', {});
    expect(check.required).toBe(true);
    expect(check.reasons).toHaveLength(2);
    expect(() => toAwardPayload({ comparison: COMPARISON, mode: 'CA_YEU_CAU', wholeQuotationId: 'bg2', byLine: {}, ngayDonMua: '', lyDo: '' })).toThrow(/Phải ghi lý do chọn/);
    expect(toAwardPayload({ comparison: COMPARISON, mode: 'THEO_DONG', wholeQuotationId: '', byLine: { rl1: 'bg1' }, ngayDonMua: '2026-12-03', lyDo: 'Cần gấp' })).toEqual({
      cachChon: 'THEO_DONG',
      ngayDonMua: '2026-12-03',
      lyDo: 'Cần gấp',
      dong: [{ dongYeuCauId: 'rl1', baoGiaId: 'bg1' }],
    });
  });

  it('biên bản kiểm nhận, đánh giá nhà cung cấp và định dạng điểm/tỷ lệ', () => {
    const insp = initInspectionForm(RECEIPT_DRAFT);
    insp.dong.vl1 = { ...insp.dong.vl1!, soLuongGiao: '50', soLuongDat: '45', soLuongKhongDat: '5', lyDoKhongDat: '', chatLuong: 'CHUA_KIEM' };
    expect(() => toInspectionPayload(RECEIPT_DRAFT, insp)).toThrow(/bắt buộc chọn lý do không đạt/);
    insp.dong.vl1.lyDoKhongDat = 'HU_HONG';
    expect(toInspectionPayload(RECEIPT_DRAFT, insp).dong[0]).toMatchObject({
      dongPhieuNhapId: 'vl1',
      soLuongGiao: '50',
      soLuongDat: '45',
      soLuongKhongDat: '5',
      lyDoKhongDat: 'HU_HONG',
      chatLuong: 'CHUA_KIEM',
    });

    const evalForm = initSupplierEvaluationForm(SUPPLIER_SUMMARY.tieuChiCauHinh, true);
    expect(() => toSupplierEvaluationPayload(SUPPLIER_SUMMARY.tieuChiCauHinh, 'p1', evalForm)).toThrow(/Cần chấm điểm/);
    evalForm.diem = { CHAT_LUONG: '4', HO_SO_CHUNG_TU: '5', PHUC_VU: '4' };
    evalForm.ky = '2026-Q4';
    expect(toSupplierEvaluationPayload(SUPPLIER_SUMMARY.tieuChiCauHinh, 'p1', evalForm)).toEqual({
      phamVi: 'THEO_KY',
      ky: '2026-Q4',
      projectId: 'p1',
      diem: [
        { ma: 'CHAT_LUONG', diem: 4 },
        { ma: 'HO_SO_CHUNG_TU', diem: 5 },
        { ma: 'PHUC_VU', diem: 4 },
      ],
      nhanXet: null,
    });

    expect(formatRatingThousandths(4333)).toBe('4,33 / 5');
    expect(formatRatingThousandths(null)).toBe('Chưa đánh giá');
    expect(formatScore(9200)).toBe('9.200');
    expect(formatPriceDeviationBp(250)).toBe('+2,5%');
    expect(formatPriceDeviationBp(0)).toBe('0%');
    expect(parseRoute('#/du-an/p1/kho/bao-gia/yc1')).toEqual({ page: 'kho-du-an', id: 'p1', tab: 'bao-gia', itemId: 'yc1' });
    expect(parseRoute('#/du-an/p1/kho/nha-cung-cap/ncc1')).toEqual({ page: 'kho-du-an', id: 'p1', tab: 'nha-cung-cap', itemId: 'ncc1' });
  });
});

describe('M9-11: thẻ Báo giá (lập, nhập, bảng so sánh, chọn tạo đơn mua nháp, che giá)', () => {
  it('phòng vật tư lập yêu cầu báo giá từ đề xuất đã duyệt và mời nhà cung cấp', async () => {
    const server = mockServer({
      '/api/toi': SUPPLY,
      '/api/du-an/p1/yeu-cau-bao-gia': [],
      '/api/du-an/p1/de-xuat-vat-tu/cho-mua': { dong: OPEN_REQ_LINES },
      '/api/nha-cung-cap': SUPPLIERS,
      'POST /api/du-an/p1/yeu-cau-bao-gia': () => ({ status: 201, body: { id: 'yc9' } }),
    });
    render(<QuotationsTab projectId="p1" requestId={null} />);
    fireEvent.click(await screen.findByText('Lập yêu cầu báo giá'));
    fireEvent.change(screen.getByLabelText('Ngày yêu cầu'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Hạn nhận báo giá'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Số lượng hỏi giá Xi măng PCB40 giả lập (DX-0001)'), { target: { value: '50' } });
    fireEvent.click(await screen.findByLabelText(/Công ty Vật liệu A/));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp yêu cầu báo giá' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/kho/bao-gia/yc9'));
    const post = server.calls.find((c) => c.method === 'POST' && c.url === '/api/du-an/p1/yeu-cau-bao-gia')!;
    expect(jsonOf(post.body)).toMatchObject({
      ngay: '2026-12-01',
      hanNhan: '2026-12-10',
      dong: [{ dongDeXuatId: 'dx-l1', soLuong: '50', ngayCan: '2026-12-20' }],
      moiNhaCungCap: [{ nhaCungCapId: 'ncc1', kenh: 'NGOAI_PHAN_MEM' }],
    });
  });

  it('bảng so sánh tô xanh ô giá thấp nhất, hiện điểm tổng hợp và công thức; chọn bắt buộc lý do rồi tạo đơn mua nháp', async () => {
    const server = mockServer({
      '/api/toi': DIRECTOR,
      '/api/du-an/p1/yeu-cau-bao-gia': [],
      '/api/yeu-cau-bao-gia/yc1': RFQ_DETAIL,
      '/api/yeu-cau-bao-gia/yc1/so-sanh': COMPARISON,
      'POST /api/yeu-cau-bao-gia/yc1/chon': () => ({ status: 201, body: { quyetDinhId: 'qd1', donMua: [{ id: 'dm9', so: 'DM-0009' }] } }),
    });
    render(<QuotationsTab projectId="p1" requestId="yc1" />);
    const table = await screen.findByRole('table', { name: 'Bảng so sánh báo giá theo dòng và nhà cung cấp' });
    // Ô giá thấp nhất tô xanh bằng lớp ui-o-gia-thap-nhat.
    const lowestBadge = within(table).getByText('Giá thấp nhất');
    expect(lowestBadge.closest('td')).toHaveClass('ui-o-gia-thap-nhat');
    expect(table).toHaveTextContent('9.200');
    expect(table).toHaveTextContent('8.800');
    expect(screen.getByText(/Chỉ để tham khảo, quyết định là của người chọn/)).toBeInTheDocument();
    expect(screen.getByText(/Thiếu số báo giá tối thiểu/)).toBeInTheDocument();

    // Chọn cả yêu cầu (Công ty B, không phải giá thấp nhất) mà để trống lý do → báo lỗi.
    fireEvent.change(screen.getByLabelText('Báo giá được chọn (cả yêu cầu)'), { target: { value: 'bg2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo đơn mua nháp' }));
    expect(await screen.findByText(/Phải ghi lý do chọn báo giá/)).toBeInTheDocument();

    // Ghi lý do rồi gửi → gọi POST /yeu-cau-bao-gia/yc1/chon.
    fireEvent.change(screen.getByLabelText(/Lý do chọn/), { target: { value: 'Giao nhanh hơn 1 ngày đáp ứng tiến độ đổ bê tông' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo đơn mua nháp' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/yeu-cau-bao-gia/yc1/chon')).toBe(true));
    const post = server.calls.find((c) => c.method === 'POST' && c.url === '/api/yeu-cau-bao-gia/yc1/chon')!;
    expect(jsonOf(post.body)).toMatchObject({
      cachChon: 'CA_YEU_CAU',
      baoGiaId: 'bg2',
      lyDo: 'Giao nhanh hơn 1 ngày đáp ứng tiến độ đổ bê tông',
    });
  });

  it('M9 E.6 số 7 (giao diện): thủ kho mở bảng so sánh báo giá không thấy bất kỳ đơn giá hay tổng tiền nào', async () => {
    const maskedDetail: QuotationRequestDetail = {
      ...RFQ_DETAIL,
      daCheGia: true,
      dong: RFQ_DETAIL.dong.map((d) => ({ ...d, donGiaUocTinh: null, thanhTienUocTinh: null })),
      baoGiaMoiNhat: RFQ_DETAIL.baoGiaMoiNhat.map((q) => ({ ...q, daCheGia: true, tongTruocThue: null, tienThue: null, tong: null })),
    };
    const maskedComp: QuotationComparison = {
      ...COMPARISON,
      daCheGia: true,
      giaTriUocTinh: null,
      giaTongThapNhat: null,
      baoGia: COMPARISON.baoGia.map((b) => ({ ...b, tongTruocThue: null, tienThue: null, tong: null, tongSoSanh: null, laGiaThapNhat: null, diemGia: null, diemTongHop: null })),
      dong: COMPARISON.dong.map((d) => ({ ...d, giaThapNhat: null, baoGia: d.baoGia.map((c) => ({ ...c, donGia: null, thanhTien: null, laGiaThapNhat: null, diemGia: null, diemTongHop: null })) })),
    };
    mockServer({
      '/api/toi': KEEPER,
      '/api/du-an/p1/yeu-cau-bao-gia': [],
      '/api/yeu-cau-bao-gia/yc1': maskedDetail,
      '/api/yeu-cau-bao-gia/yc1/so-sanh': maskedComp,
    });
    const { container } = render(<QuotationsTab projectId="p1" requestId="yc1" />);
    await screen.findByRole('table', { name: 'Bảng so sánh báo giá theo dòng và nhà cung cấp' });
    expect(container.textContent).toMatch(/không có quyền xem giá/);
    expect(container.textContent).not.toMatch(/1\.400\.000|70\.000\.000|77\.000\.000|9\.200/);
  });

  it('nhập báo giá mới cho nhà cung cấp được mời và loại báo giá qua hộp thoại có lý do', async () => {
    const server = mockServer({
      '/api/toi': SUPPLY,
      '/api/du-an/p1/yeu-cau-bao-gia': [],
      '/api/yeu-cau-bao-gia/yc1': RFQ_DETAIL,
      '/api/yeu-cau-bao-gia/yc1/so-sanh': COMPARISON,
      'POST /api/yeu-cau-bao-gia/yc1/bao-gia': () => ({ status: 201, body: { id: 'bg3' } }),
      'POST /api/bao-gia/bg2/loai': () => ({ status: 200, body: { id: 'bg2', trangThai: 'BI_LOAI' } }),
    });
    render(<QuotationsTab projectId="p1" requestId="yc1" />);
    fireEvent.click(await screen.findByText('Nhập báo giá của nhà cung cấp'));
    fireEvent.change(screen.getByLabelText('Nhà cung cấp báo giá'), { target: { value: 'ncc1' } });
    fireEvent.change(screen.getByLabelText('Thời gian giao (ngày)'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Số ngày được nợ'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('Đơn giá Xi măng PCB40 giả lập'), { target: { value: '1.380.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu báo giá' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/yeu-cau-bao-gia/yc1/bao-gia')).toBe(true));
    const quotePost = server.calls.find((c) => c.method === 'POST' && c.url === '/api/yeu-cau-bao-gia/yc1/bao-gia')!;
    expect(jsonOf(quotePost.body)).toMatchObject({
      nhaCungCapId: 'ncc1',
      thoiGianGiaoNgay: 2,
      soNgayNo: 30,
      dong: [{ dongYeuCauId: 'rl1', donGia: '1380000', soLuongCungCap: '50', vatTuThayThe: null }],
    });

    // Loại báo giá qua hộp thoại (không dùng window.prompt).
    const rows = within(screen.getByRole('table', { name: 'Báo giá đã nhận' })).getAllByRole('button', { name: 'Loại báo giá' });
    fireEvent.click(rows[1]!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Lý do loại báo giá/), { target: { value: 'Không đạt yêu cầu tiến độ giao hàng' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận loại' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/bao-gia/bg2/loai')).toBe(true));
  });
});

describe('M9-11: khối Kiểm nhận trên màn hình phiếu nhập (điện thoại, chụp ảnh, PL-06, TRA_NCC)', () => {
  it('phiếu nhập nháp chưa có kiểm nhận: hiện cảnh báo PL-06 (không chặn ghi sổ), lập biên bản từng dòng một thẻ kèm chụp ảnh', async () => {
    const server = mockServer({
      '/api/toi': KEEPER,
      '/api/phieu-kho/pn1': RECEIPT_DRAFT,
      '/api/tep*': [],
      '/api/du-an/p1/ho-so-vat-lieu': [],
      'POST /api/phieu-kho/pn1/kiem-nhan': () => ({ status: 201, body: { id: 'kn1' } }),
      'POST /api/tep': () => ({ status: 201, body: { id: 't9' } }),
    });
    render(<StockVoucherPage id="pn1" />);
    // Cảnh báo PL-06 hiện rõ nhưng nút Ghi sổ vẫn mở (không chặn).
    expect(await screen.findByText(/thuộc diện cần biên bản kiểm nhận/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ghi sổ' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Lập biên bản kiểm nhận' }));
    const lineCard = await screen.findByRole('group', { name: 'Kiểm nhận Xi măng PCB40 giả lập' });
    fireEvent.change(within(lineCard).getByLabelText('Số lượng đạt — Xi măng PCB40 giả lập'), { target: { value: '45' } });
    fireEvent.change(within(lineCard).getByLabelText('Số lượng không đạt — Xi măng PCB40 giả lập'), { target: { value: '5' } });
    fireEvent.change(within(lineCard).getByLabelText(/Lý do không đạt — Xi măng PCB40 giả lập/), { target: { value: 'HU_HONG' } });
    fireEvent.change(within(lineCard).getByLabelText('Chất lượng — Xi măng PCB40 giả lập'), { target: { value: 'CHUA_KIEM' } });

    const photoInput = screen.getByLabelText(/Chụp ảnh kiểm nhận ngay/);
    expect(photoInput).toHaveAttribute('capture', 'environment');
    fireEvent.change(photoInput, { target: { files: [new File(['img'], 'kiem-nhan.jpg', { type: 'image/jpeg' })] } });

    fireEvent.click(screen.getByRole('button', { name: 'Lưu biên bản kiểm nhận' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/phieu-kho/pn1/kiem-nhan')).toBe(true));
    const post = server.calls.find((c) => c.method === 'POST' && c.url === '/api/phieu-kho/pn1/kiem-nhan')!;
    expect(jsonOf(post.body).dong).toEqual([
      expect.objectContaining({ dongPhieuNhapId: 'vl1', soLuongGiao: '50', soLuongDat: '45', soLuongKhongDat: '5', lyDoKhongDat: 'HU_HONG', chatLuong: 'CHUA_KIEM' }),
    ]);
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/tep')).toBe(true));
    const upload = server.calls.find((c) => c.method === 'POST' && c.url === '/api/tep')!;
    expect((upload.body as FormData).get('doiTuong')).toBe('ReceiptInspection');
    expect((upload.body as FormData).get('doiTuongId')).toBe('kn1');
  });

  it('trên điện thoại (<900px) chi tiết biên bản kiểm nhận hiện từng dòng một thẻ, lập được phiếu trả nhà cung cấp TRA_NCC', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, media: '(max-width: 900px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const voucherWithInsp: Voucher = {
      ...RECEIPT_DRAFT,
      kiemNhan: { id: 'kn1', so: 'BBKN-KCT-01-0001', ketQuaChung: 'DAT_MOT_PHAN', ngayGio: '2026-12-03T08:00:00.000Z' },
      canhBaoKiemNhan: [],
    };
    const server = mockServer({
      '/api/toi': KEEPER,
      '/api/phieu-kho/pn1': voucherWithInsp,
      '/api/kiem-nhan/kn1': INSPECTION_DETAIL,
      '/api/tep*': [],
      '/api/du-an/p1/ho-so-vat-lieu': [],
      'POST /api/kiem-nhan/kn1/phieu-tra-ncc': () => ({ status: 201, body: { id: 'tra1', soPhieu: 'TNCC-KCT-01-0001' } }),
    });
    render(<StockVoucherPage id="pn1" />);
    expect(await screen.findByText(/Biên bản kiểm nhận BBKN-KCT-01-0001/)).toBeInTheDocument();
    // Điện thoại: dùng danh sách thẻ thay cho bảng kiểm nhận.
    const cardsList = screen.getByRole('list', { name: 'Chi tiết kiểm nhận từng dòng' });
    expect(cardsList).toHaveTextContent('Xi măng PCB40 giả lập');
    expect(cardsList).toHaveTextContent('Hư hỏng');
    expect(screen.queryByRole('table', { name: /Các dòng biên bản kiểm nhận/ })).toBeNull();

    // Lập phiếu trả lại nhà cung cấp (TRA_NCC) cho phần 5 tấn không đạt.
    fireEvent.click(screen.getByText('Lập phiếu trả lại nhà cung cấp (TRA_NCC)'));
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu trả nhà cung cấp' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/kiem-nhan/kn1/phieu-tra-ncc')).toBe(true));
  });

  it('cập nhật kết quả chất lượng sau thí nghiệm (CHUA_KIEM → DAT) trên biên bản kiểm nhận', async () => {
    const voucherWithInsp: Voucher = {
      ...RECEIPT_DRAFT,
      trangThai: 'DA_GHI_SO',
      kiemNhan: { id: 'kn1', so: 'BBKN-KCT-01-0001', ketQuaChung: 'DAT_MOT_PHAN', ngayGio: '2026-12-03T08:00:00.000Z' },
      canhBaoKiemNhan: [],
    };
    const server = mockServer({
      '/api/toi': KEEPER,
      '/api/phieu-kho/pn1': voucherWithInsp,
      '/api/kiem-nhan/kn1': INSPECTION_DETAIL,
      '/api/tep*': [],
      '/api/du-an/p1/ho-so-vat-lieu': [{ id: 'hs1', so: 'HSVL-01', soLo: 'LO-01', vatTuId: 'xm' }],
      'PUT /api/kiem-nhan/kn1/chat-luong': () => ({ status: 200, body: INSPECTION_DETAIL }),
    });
    render(<StockVoucherPage id="pn1" />);
    fireEvent.click(await screen.findByText('Cập nhật kết quả chất lượng / thí nghiệm'));
    fireEvent.change(screen.getByLabelText('Kết quả chất lượng — Xi măng PCB40 giả lập'), { target: { value: 'DAT' } });
    // Chờ danh sách hồ sơ vật liệu tải xong rồi mới chọn (trước đây chọn sớm thì ô chưa có lựa chọn, bài kiểm thử lúc đạt lúc không).
    const dossier = screen.getByLabelText('Gắn hồ sơ vật liệu — Xi măng PCB40 giả lập') as HTMLSelectElement;
    await waitFor(() => expect([...dossier.options].some((o) => o.value === 'hs1')).toBe(true));
    fireEvent.change(dossier, { target: { value: 'hs1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu kết quả chất lượng' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT' && c.url === '/api/kiem-nhan/kn1/chat-luong')).toBe(true));
    const put = server.calls.find((c) => c.method === 'PUT' && c.url === '/api/kiem-nhan/kn1/chat-luong')!;
    expect(jsonOf(put.body)).toEqual({ dong: [{ dongKiemNhanId: 'knl1', chatLuong: 'DAT', hoSoVatLieuId: 'hs1' }] });
  });
});

describe('M9-11: thẻ Nhà cung cấp (chỉ số tự động, lịch sử, đánh giá, che giá)', () => {
  it('hiện danh sách nhà cung cấp, chi tiết 5 chỉ số tự động, lịch sử báo giá và đơn mua; mở hộp thoại Đánh giá và gửi lên máy chủ', async () => {
    const server = mockServer({
      '/api/toi': SUPPLY,
      '/api/du-an/p1': { code: 'DA-GL-01', name: 'Dự án giả lập' },
      '/api/nha-cung-cap/danh-gia-tong-hop*': SUPPLIER_SUMMARY,
      '/api/nha-cung-cap/ncc1/chi-so*': SUPPLIER_DETAIL,
      'POST /api/nha-cung-cap/ncc1/danh-gia': () => ({ status: 201, body: { id: 'ev2' } }),
    });
    render(<StockProjectPage projectId="p1" tab="nha-cung-cap" itemId="ncc1" />);
    expect(await screen.findByRole('heading', { name: /NCC-01 — Công ty Vật liệu A/ })).toBeInTheDocument();
    expect(kpi('Điểm đánh giá gần nhất')).toHaveTextContent('4,33 / 5');
    expect(kpi('Giao đúng hạn')).toHaveTextContent('75%');
    expect(kpi('Độ lệch giá thấp nhất')).toHaveTextContent('+2,5%');
    expect(screen.getByRole('table', { name: 'Lịch sử báo giá của nhà cung cấp' })).toHaveTextContent('YCBG-0001');
    expect(screen.getByRole('table', { name: 'Lịch sử đơn mua của nhà cung cấp' })).toHaveTextContent('DM-0001');

    // Mở hộp thoại Đánh giá theo tiêu chí cấu hình.
    fireEvent.click(screen.getByRole('button', { name: 'Đánh giá' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Chất lượng hàng/), { target: { value: '5' } });
    fireEvent.change(within(dialog).getByLabelText(/Hồ sơ chứng từ/), { target: { value: '4' } });
    fireEvent.change(within(dialog).getByLabelText(/Phục vụ/), { target: { value: '5' } });
    fireEvent.change(within(dialog).getByLabelText('Nhận xét'), { target: { value: 'Đáp ứng tiến độ tốt' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu đánh giá' }));

    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/nha-cung-cap/ncc1/danh-gia')).toBe(true));
    const post = server.calls.find((c) => c.method === 'POST' && c.url === '/api/nha-cung-cap/ncc1/danh-gia')!;
    expect(jsonOf(post.body)).toMatchObject({
      phamVi: 'THEO_KY',
      projectId: 'p1',
      diem: [
        { ma: 'CHAT_LUONG', diem: 5 },
        { ma: 'HO_SO_CHUNG_TU', diem: 4 },
        { ma: 'PHUC_VU', diem: 5 },
      ],
      nhanXet: 'Đáp ứng tiến độ tốt',
    });
  });

  it('thủ kho xem thẻ Nhà cung cấp: ẩn cột độ lệch giá và tổng tiền đơn mua / báo giá, không có nút Đánh giá', async () => {
    const maskedSummary: SupplierSummaryReport = {
      ...SUPPLIER_SUMMARY,
      daCheGia: true,
      nhaCungCap: SUPPLIER_SUMMARY.nhaCungCap.map((s) => ({ ...s, chiSo: { ...s.chiSo, doLechGiaThapNhat: null } })),
    };
    const maskedDetail: SupplierDetailReport = {
      ...SUPPLIER_DETAIL,
      daCheGia: true,
      chiSo: { ...SUPPLIER_DETAIL.chiSo, doLechGiaThapNhat: null },
      lichSuDonMua: SUPPLIER_DETAIL.lichSuDonMua.map((o) => ({ ...o, tongTien: null })),
      lichSuBaoGia: SUPPLIER_DETAIL.lichSuBaoGia.map((q) => ({ ...q, tongTien: null })),
    };
    mockServer({
      '/api/toi': KEEPER,
      '/api/nha-cung-cap/danh-gia-tong-hop*': maskedSummary,
      '/api/nha-cung-cap/ncc1/chi-so*': maskedDetail,
    });
    const { container } = render(<SuppliersTab projectId="p1" supplierId="ncc1" />);
    await screen.findByRole('table', { name: 'Lịch sử đơn mua của nhà cung cấp' });
    expect(screen.queryByRole('button', { name: 'Đánh giá' })).toBeNull();
    expect(container.textContent).not.toMatch(/77\.000\.000|\+2,5%/);
    expect(container.textContent).toMatch(/không có quyền xem giá/);
  });
});
