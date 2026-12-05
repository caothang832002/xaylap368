// M8-11 (docs/58 mục G.3): màn hình rút gọn cho nhà cung cấp (Báo giá, Đơn mua), nút "Báo đã sửa" cho thầu phụ, nút "Hồ sơ dự án"
// cho tài khoản ngoài khi dự án mở hồ sơ, vai trò nhà cung cấp trong form mời tài khoản ngoài.
// Các trang chỉ gọi đường dẫn `nha-cung-cap/...` máy chủ đã mở (M8-10); tiền do máy chủ tính. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/web/src/App';
import { setToken } from '../../app/web/src/api';
import { EXTERNAL_ROLE_CODES } from '../../app/web/src/admin/model';
import { externalPageAllowed } from '../../app/web/src/external/model';
import { buildDeliveryPlan, buildQuotePayload, compareDecimal, initialQuoteForm, isSupplierOnly, orderActions, quoteTabOf, type OrderDetail, type QuoteForm, type QuoteRequestDetail, type QuoteRequestRow } from '../../app/web/src/external/supplier';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { ExternalProjectPage } from '../../app/web/src/pages/ExternalPortalPage';
import { SupplierOrdersPage, SupplierQuotesPage } from '../../app/web/src/pages/SupplierPortalPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const external = (vaiTro: string) => ({ id: 'u-ngoai', tenDangNhap: 'ngoai.gl', hoTen: 'Người ngoài giả lập', taiKhoanNgoai: true, vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM'] }], quyenCapRieng: [] });
const NCC = external('NHA_CUNG_CAP');
const SUB = external('THAU_PHU');
const TVGS = external('TU_VAN_GIAM_SAT');
const INTERNAL = { id: 'u1', tenDangNhap: 'pvt.gl', hoTen: 'Phòng vật tư giả lập', taiKhoanNgoai: false, vaiTro: [{ vaiTro: 'PHONG_VAT_TU', duAnId: null, quyen: ['VAT_TU_XEM'] }], quyenCapRieng: [] };

const REQUESTS: QuoteRequestRow[] = [
  { id: 'q1', so: 'YCBG-GL-0001', ngay: '2026-12-01T00:00:00.000Z', hanNhan: '2026-12-20T16:59:59.000Z', duAnId: 'p1', tenDuAn: 'Cầu vượt sông giả lập', trangThai: 'CON_HAN', soDong: 2, soLanDaGui: 0 },
  { id: 'q2', so: 'YCBG-GL-0002', ngay: '2026-12-02T00:00:00.000Z', hanNhan: '2026-12-21T16:59:59.000Z', duAnId: null, tenDuAn: null, trangThai: 'CON_HAN', soDong: 1, soLanDaGui: 1 },
  { id: 'q3', so: 'YCBG-GL-0003', ngay: '2026-11-01T00:00:00.000Z', hanNhan: '2026-11-10T16:59:59.000Z', duAnId: 'p1', tenDuAn: 'Cầu vượt sông giả lập', trangThai: 'HET_HAN', soDong: 1, soLanDaGui: 1 },
];
const mat = (ma: string, ten: string, donVi: string) => ({ ma, ten, donVi });
const REQUEST: QuoteRequestDetail = {
  id: 'q1', so: 'YCBG-GL-0001', ngay: '2026-12-01T00:00:00.000Z', hanNhan: '2026-12-20T16:59:59.000Z', duAnId: 'p1', tenDuAn: 'Cầu vượt sông giả lập',
  noiGiao: 'Công trường cầu giả lập', dieuKienGiao: 'Giao tại chân công trình', trangThai: 'CON_HAN',
  dong: [
    { id: 'l1', vatTu: mat('XM40', 'Xi măng PCB40 giả lập', 'tấn'), soLuong: '20.0000', ngayCan: '2026-12-25T00:00:00.000Z', ghiChu: null },
    { id: 'l2', vatTu: mat('CAT', 'Cát vàng giả lập', 'm3'), soLuong: '50.5000', ngayCan: null, ghiChu: 'Cát sạch' },
  ],
  baoGiaCuaToi: [],
};
const ORDER: OrderDetail = {
  id: 'o1', so: 'DM-GL-0001', ngay: '2026-12-03T00:00:00.000Z', duAnId: 'p1', trangThai: 'DA_DUYET', ngayGiaoDuKien: '2026-12-15T00:00:00.000Z',
  dieuKhoanThanhToan: 'Trả sau 30 ngày', dieuKienGiao: 'Giao tại công trường', thueSuatPhanVan: 800, tienTruocThue: '30000000', tienThue: '2400000', tongTien: '32400000',
  daXacNhan: false, xacNhanLuc: null, ghiChuXacNhan: null,
  dong: [{ id: 'd1', vatTu: mat('XM40', 'Xi măng PCB40 giả lập', 'tấn'), soLuong: '20.0000', donGia: '1500000', thanhTien: '30000000', daNhan: '5.0000', giaoThang: false }],
  lichGiao: [{ id: 'g1', dot: 1, ngay: '2026-12-10T00:00:00.000Z', trangThai: 'DE_XUAT', ghiChu: null, deXuatLuc: '2026-12-04T00:00:00.000Z', xuLyLuc: null, ghiChuXuLy: null, dong: [{ dongDonMuaId: 'd1', soLuong: '10.0000' }] }],
  daGiao: [{ soPhieu: 'PN-GL-0001', ngay: '2026-12-05T00:00:00.000Z', dong: [{ dongDonMuaId: 'd1', vatTu: mat('XM40', 'Xi măng PCB40 giả lập', 'tấn'), soLuong: '5.0000' }] }],
  kiemNhan: [{ so: 'KN-GL-0001', luc: '2026-12-05T00:00:00.000Z', ketQua: 'DAT_MOT_PHAN', dong: [{ vatTu: mat('XM40', 'Xi măng PCB40 giả lập', 'tấn'), soLuongGiao: '6.0000', soLuongDat: '5.0000', soLuongKhongDat: '1.0000', lyDoKhongDat: 'HU_HONG', ghiChuKhongDat: 'Bao rách', chatLuong: null }] }],
  xemHoaDon: false,
};
const INVOICES = {
  donMuaId: 'o1',
  hoaDon: [{ id: 'h1', so: '0000123', kyHieu: 'C26TGL', ngay: '2026-12-06T00:00:00.000Z', hanThanhToan: null, tongTien: '8100000', doiChieu: 'BI_GIU', lyDoGiu: 'Số lượng trên hóa đơn vượt số đã nhận', daDuyetTra: false, daTra: '0', conPhaiTra: '8100000' }],
  tong: { tongTien: '8100000', daTra: '0', conPhaiTra: '8100000' },
};

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
  window.location.hash = '';
});

describe('M8-11: hàm thuần của trang nhà cung cấp', () => {
  it('nhóm yêu cầu báo giá; địa chỉ trang; trang và menu chỉ mở cho đúng vai trò', () => {
    expect(REQUESTS.map(quoteTabOf)).toEqual(['con-han', 'da-gui', 'da-dong']);
    expect(quoteTabOf({ trangThai: 'DA_HUY', soLanDaGui: 0 })).toBe('da-dong');
    expect(parseRoute('#/nha-cung-cap/bao-gia')).toEqual({ page: 'bao-gia-ncc', tab: 'con-han', id: null });
    expect(parseRoute('#/nha-cung-cap/bao-gia/da-gui')).toEqual({ page: 'bao-gia-ncc', tab: 'da-gui', id: null });
    expect(parseRoute('#/nha-cung-cap/bao-gia/yeu-cau/q1')).toEqual({ page: 'bao-gia-ncc', tab: 'con-han', id: 'q1' });
    expect(parseRoute('#/nha-cung-cap/don-mua')).toEqual({ page: 'don-mua-ncc', id: null });
    expect(parseRoute('#/nha-cung-cap/don-mua/o1')).toEqual({ page: 'don-mua-ncc', id: 'o1' });

    for (const page of ['bao-gia-ncc', 'don-mua-ncc']) {
      expect(externalPageAllowed(page, NCC), page).toBe(true);
      for (const me of [SUB, TVGS]) expect(externalPageAllowed(page, me), page).toBe(false);
    }
    // Nhà cung cấp không vào nhật ký, hồ sơ dự án, đề trình.
    for (const page of ['nhat-ky-du-an', 'kho-ho-so-du-an', 'hien-truong-du-an', 'kho-du-an']) expect(externalPageAllowed(page, NCC), page).toBe(false);

    const items = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.id));
    expect(items(NCC)).toEqual(['bao-gia-ncc', 'don-mua-ncc']);
    expect(items(SUB)).not.toContain('bao-gia-ncc');
    expect(items(INTERNAL)).not.toContain('bao-gia-ncc'); // người trong công ty dùng màn hình Vật tư kho
    expect(items(INTERNAL)).not.toContain('don-mua-ncc');
    expect(isSupplierOnly(NCC)).toBe(true);
    expect(isSupplierOnly(SUB)).toBe(false);
    expect(isSupplierOnly({ ...NCC, vaiTro: [...NCC.vaiTro, { vaiTro: 'THAU_PHU', duAnId: 'p2', quyen: [] }] })).toBe(false);
    // Vai trò nhà cung cấp chỉ gán qua "Mời tài khoản ngoài", không có trong ô vai trò người trong công ty.
    expect(EXTERNAL_ROLE_CODES).toContain('NHA_CUNG_CAP');
  });

  it('kiểm form báo giá: dòng để trống không gửi, đơn giá số nguyên đồng, số lượng > 0, thuế phần vạn, thời gian giao bắt buộc', () => {
    const form = initialQuoteForm(REQUEST);
    expect(form.dong.l2!.soLuong).toBe('50,5'); // mặc định số lượng yêu cầu
    expect(buildQuotePayload(REQUEST, form).problems).toEqual(['Cần nhập thời gian giao (ngày).', 'Cần nhập đơn giá cho ít nhất một dòng.']);

    const filled: QuoteForm = { ...form, thoiGianGiaoNgay: '7', thueSuat: '8', soNgayNo: '30', dong: { ...form.dong, l1: { ...form.dong.l1!, donGia: '1.500.000', soLuong: '18' } } };
    const { payload, problems } = buildQuotePayload(REQUEST, filled);
    expect(problems).toEqual([]);
    expect(payload).toEqual({ thoiGianGiaoNgay: 7, hieuLucDen: null, thueSuatPhanVan: 800, dieuKhoanThanhToan: null, soNgayNo: 30, ghiChu: null, dong: [{ dongYeuCauId: 'l1', donGia: '1500000', soLuongCungCap: '18', vatTuThayThe: null, ghiChu: null }] });

    const bad: QuoteForm = { ...filled, thueSuat: '150', dong: { l1: { ...filled.dong.l1!, donGia: '1,5' }, l2: { ...filled.dong.l2!, donGia: '200000', soLuong: '0' } } };
    expect(buildQuotePayload(REQUEST, bad).problems).toEqual([
      'Thuế suất phải là số phần trăm từ 0 đến 100, tối đa hai chữ số thập phân.',
      'Dòng 1: đơn giá phải là số nguyên đồng không âm (ví dụ 1.250.000).',
      'Dòng 2: số lượng cung cấp phải lớn hơn 0.',
    ]);
  });

  it('kiểm lịch giao: không vượt số đặt, không trước ngày đơn; nút đơn mua theo trạng thái', () => {
    expect(buildDeliveryPlan(ORDER, { ngay: '2026-12-10', ghiChu: '', soLuong: { d1: '12,5' } })).toEqual({ payload: { ngay: '2026-12-10', ghiChu: null, dong: [{ dongDonMuaId: 'd1', soLuong: '12.5' }] }, problems: [] });
    expect(buildDeliveryPlan(ORDER, { ngay: '2026-12-01', ghiChu: '', soLuong: { d1: '25' } }).problems).toEqual(['Ngày giao không được trước ngày đơn mua.', 'Dòng 1: số lượng giao vượt số đặt mua.']);
    expect(buildDeliveryPlan(ORDER, { ngay: '', ghiChu: '', soLuong: {} }).problems).toEqual(['Cần chọn ngày giao.', 'Cần nhập số lượng giao cho ít nhất một dòng.']);
    expect(compareDecimal('20', '20.0000')).toBe(0);
    expect(compareDecimal('20.0001', '20')).toBe(1);
    expect(orderActions({ trangThai: 'DA_DUYET', daXacNhan: false })).toEqual({ xacNhan: true, lichGiao: true });
    expect(orderActions({ trangThai: 'DA_DUYET', daXacNhan: true })).toEqual({ xacNhan: false, lichGiao: true });
    expect(orderActions({ trangThai: 'DA_DONG', daXacNhan: false })).toEqual({ xacNhan: false, lichGiao: false });
  });
});

describe('M8-11: trang Báo giá của nhà cung cấp', () => {
  it('danh sách theo nhóm, chỉ gọi đường dẫn nha-cung-cap', async () => {
    const { calls } = mockServer({ '/api/nha-cung-cap/yeu-cau-bao-gia': REQUESTS });
    render(<SupplierQuotesPage tab="con-han" id={null} />);
    const table = await screen.findByRole('table', { name: 'Yêu cầu báo giá – Còn hạn, chưa gửi' });
    expect(within(table).getByRole('link', { name: 'YCBG-GL-0001' })).toHaveAttribute('href', '#/nha-cung-cap/bao-gia/yeu-cau/q1');
    expect(table).not.toHaveTextContent('YCBG-GL-0002');
    expect(table).not.toHaveTextContent('YCBG-GL-0003');
    expect(screen.getByRole('link', { name: 'Đã gửi' })).toHaveAttribute('href', '#/nha-cung-cap/bao-gia/da-gui');
    expect(calls.map((c) => c.url)).toEqual(['/api/nha-cung-cap/yeu-cau-bao-gia']);
  });

  it('nhập giá theo dòng rồi gửi: thân gửi đúng dạng, lỗi hiện tiếng Việt trước khi gửi', async () => {
    const { calls } = mockServer({
      '/api/nha-cung-cap/yeu-cau-bao-gia/q1': REQUEST,
      'POST /api/nha-cung-cap/yeu-cau-bao-gia/q1/bao-gia': { ...REQUEST, baoGiaCuaToi: [] },
    });
    render(<SupplierQuotesPage tab="con-han" id="q1" />);
    expect(await screen.findByRole('heading', { name: /^Yêu cầu báo giá YCBG-GL-0001/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo giá' }));
    expect(await screen.findByText('Cần nhập thời gian giao (ngày).')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.change(screen.getByLabelText('Dòng 1: đơn giá (đồng)'), { target: { value: '1.500.000' } });
    fireEvent.change(screen.getByLabelText(/Thời gian giao/), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Thuế suất (%)'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo giá' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(JSON.parse(String(post.body))).toEqual({ thoiGianGiaoNgay: 7, hieuLucDen: null, thueSuatPhanVan: 800, dieuKhoanThanhToan: null, ghiChu: null, dong: [{ dongYeuCauId: 'l1', donGia: '1500000', soLuongCungCap: '20', vatTuThayThe: null, ghiChu: null }] });
  });

  it('đã gửi thì hiện các lần gửi của mình và nút gửi lại; hết hạn thì không còn form', async () => {
    const sent = {
      ...REQUEST,
      baoGiaCuaToi: [{ id: 'b1', phienBan: 1, banMoiNhat: true, guiLuc: '2026-12-02T00:00:00.000Z', hieuLucDen: null, thueSuatPhanVan: 800, dieuKhoanThanhToan: null, soNgayNo: null, thoiGianGiaoNgay: 7, ghiChu: null, trangThai: 'HOP_LE', lyDoLoai: null, tienTruocThue: '30000000', tienThue: '2400000', tongTien: '32400000', dong: [{ dongYeuCauId: 'l1', donGia: '1500000', soLuongCungCap: '20.0000', thanhTien: '30000000', vatTuThayThe: null, ghiChu: null }], tep: [{ id: 'f1', tenTep: 'bao-gia-gia-lap.pdf', loai: 'application/pdf', kichThuoc: 1200, taiLuc: '2026-12-02T00:00:00.000Z' }] }],
    };
    const server = mockServer({ '/api/nha-cung-cap/yeu-cau-bao-gia/q1': sent, 'POST /api/nha-cung-cap/bao-gia/b1/tep': { id: 'f2' } });
    const { unmount } = render(<SupplierQuotesPage tab="con-han" id="q1" />);
    expect(await screen.findByRole('button', { name: 'Gửi lại báo giá' })).toBeInTheDocument();
    expect((screen.getByLabelText('Dòng 1: đơn giá (đồng)') as HTMLInputElement).value).toBe('1500000');
    const round = screen.getByRole('table', { name: 'Lần gửi 1' });
    expect(round).toHaveTextContent('30.000.000');
    expect(screen.getByText(/Tổng/)).toHaveTextContent('32.400.000');
    // M8-10b: tệp đã gửi tải lại được; lần gửi mới nhất còn hạn thì đính kèm thêm tệp qua đường dẫn của nhà cung cấp.
    const files = screen.getByRole('group', { name: 'Tệp báo giá' });
    expect(within(files).getByRole('button', { name: 'bao-gia-gia-lap.pdf' })).toBeInTheDocument();
    const picker = within(files).getByLabelText('Chọn tệp báo giá') as HTMLInputElement;
    fireEvent.change(picker, { target: { files: [new File(['x'], 'ghi-chu.txt', { type: 'text/plain' })] } });
    fireEvent.click(within(files).getByRole('button', { name: 'Đính kèm tệp' }));
    expect(await within(files).findByText(/Chỉ nhận tệp \.pdf/)).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(picker, { target: { files: [new File(['%PDF'], 'bao-gia-2.pdf', { type: 'application/pdf' })] } });
    fireEvent.click(within(files).getByRole('button', { name: 'Đính kèm tệp' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/nha-cung-cap/bao-gia/b1/tep')).toBe(true));
    expect(server.calls.some((c) => c.url.startsWith('/api/tep'))).toBe(false); // không qua đường dẫn tệp chung
    unmount();

    mockServer({ '/api/nha-cung-cap/yeu-cau-bao-gia/q1': { ...sent, trangThai: 'HET_HAN' } });
    render(<SupplierQuotesPage tab="da-dong" id="q1" />);
    expect(await screen.findByText('Yêu cầu này không còn nhận báo giá.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Gửi/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Đính kèm tệp' })).toBeNull(); // hết hạn: chỉ tải lại
    expect(screen.getByRole('button', { name: 'bao-gia-gia-lap.pdf' })).toBeInTheDocument();
  });
});

describe('M8-11: trang Đơn mua của nhà cung cấp', () => {
  it('danh sách đơn đã duyệt, đơn chưa xác nhận tô màu chờ', async () => {
    const rows = [{ id: 'o1', so: 'DM-GL-0001', ngay: '2026-12-03T00:00:00.000Z', duAnId: 'p1', tenDuAn: 'Cầu vượt sông giả lập', trangThai: 'DA_DUYET', ngayGiaoDuKien: '2026-12-15T00:00:00.000Z', tongTien: '32400000', daXacNhan: false, xacNhanLuc: null }];
    mockServer({ '/api/nha-cung-cap/don-mua': rows });
    render(<SupplierOrdersPage id={null} />);
    const table = await screen.findByRole('table', { name: 'Đơn mua của đơn vị tôi' });
    const row = within(table).getByRole('link', { name: 'DM-GL-0001' }).closest('tr')!;
    expect(row).toHaveClass('ui-dong-cho');
    expect(row).toHaveTextContent('Chưa xác nhận');
    expect(row).toHaveTextContent('32.400.000');
  });

  it('chi tiết: đã giao, kiểm nhận đạt/không đạt; xác nhận đơn và đề xuất lịch giao gửi đúng đường dẫn; cờ tắt thì không gọi hóa đơn', async () => {
    const { calls } = mockServer({
      '/api/nha-cung-cap/don-mua/o1': ORDER,
      'POST /api/nha-cung-cap/don-mua/o1/xac-nhan': { ...ORDER, daXacNhan: true, xacNhanLuc: '2026-12-05T00:00:00.000Z' },
      'POST /api/nha-cung-cap/don-mua/o1/lich-giao': ORDER,
    });
    render(<SupplierOrdersPage id="o1" />);
    expect(await screen.findByRole('heading', { name: /^Đơn mua DM-GL-0001/ })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Phiếu nhập đã ghi sổ' })).toHaveTextContent('PN-GL-0001');
    const inspection = screen.getByRole('table', { name: 'Kiểm nhận KN-GL-0001' });
    expect(inspection).toHaveTextContent('Bao rách');
    expect(screen.getByText('Đạt một phần')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Lịch giao đã đề xuất' })).toHaveTextContent('Chờ phòng vật tư xem');
    expect(screen.queryByRole('heading', { name: 'Hóa đơn và thanh toán' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đơn' }));
    const confirm = await screen.findByRole('dialog', { name: 'Xác nhận đơn DM-GL-0001' });
    fireEvent.change(within(confirm).getByLabelText('Ghi chú (không bắt buộc)'), { target: { value: 'Giao đúng hẹn' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Xác nhận đơn' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/nha-cung-cap/don-mua/o1/xac-nhan')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/xac-nhan'))!.body))).toEqual({ ghiChu: 'Giao đúng hẹn' });

    fireEvent.click(await screen.findByRole('button', { name: 'Đề xuất lịch giao' }));
    const plan = await screen.findByRole('dialog', { name: 'Đề xuất lịch giao cho đơn DM-GL-0001' });
    fireEvent.change(within(plan).getByLabelText(/Dòng 1/), { target: { value: '25' } });
    fireEvent.change(within(plan).getByLabelText(/Ngày giao/), { target: { value: '2026-12-12' } });
    fireEvent.click(within(plan).getByRole('button', { name: 'Gửi đề xuất lịch giao' }));
    expect(await within(plan).findByText('Dòng 1: số lượng giao vượt số đặt mua.')).toBeInTheDocument();
    fireEvent.change(within(plan).getByLabelText(/Dòng 1/), { target: { value: '10' } });
    fireEvent.click(within(plan).getByRole('button', { name: 'Gửi đề xuất lịch giao' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/nha-cung-cap/don-mua/o1/lich-giao')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/lich-giao'))!.body))).toEqual({ ngay: '2026-12-12', ghiChu: null, dong: [{ dongDonMuaId: 'd1', soLuong: '10' }] });
    expect(calls.some((c) => c.url.includes('/hoa-don'))).toBe(false);
  });

  it('cờ hóa đơn bật: hiện hóa đơn bị giữ kèm lý do chung, đã trả, còn phải trả do máy chủ tính', async () => {
    mockServer({ '/api/nha-cung-cap/don-mua/o1': { ...ORDER, xemHoaDon: true, trangThai: 'DA_DONG' }, '/api/nha-cung-cap/don-mua/o1/hoa-don': INVOICES });
    render(<SupplierOrdersPage id="o1" />);
    const table = await screen.findByRole('table', { name: 'Hóa đơn của đơn mua' });
    expect(table).toHaveTextContent('Bị giữ');
    expect(table).toHaveTextContent('Số lượng trên hóa đơn vượt số đã nhận');
    expect(table).toHaveTextContent('8.100.000');
    // Đơn đã đóng: không còn nút xác nhận, lịch giao.
    expect(screen.queryByRole('button', { name: 'Xác nhận đơn' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Đề xuất lịch giao' })).toBeNull();
  });
});

describe('M8-11: thầu phụ báo đã sửa, nút Hồ sơ dự án, trang đầu của nhà cung cấp', () => {
  const ISSUES = [
    { id: 't1', so: 'TT-0001', mucDo: 'TRUNG_BINH', tieuDe: 'Rỗ bề mặt thân trụ T2 (giả lập)', viTri: 'Trụ T2', hanSua: '2026-12-05T00:00:00.000Z', trangThai: 'MO' },
    { id: 't2', so: 'TT-0002', mucDo: 'NHE', tieuDe: 'Vệ sinh mặt bằng (giả lập)', viTri: 'Bãi tập kết', hanSua: '2026-12-01T00:00:00.000Z', trangThai: 'DA_SUA' },
  ];

  it('thầu phụ: tồn tại đang mở có nút "Báo đã sửa" — hộp thoại có ảnh sau sửa, gửi đúng đường dẫn thầu phụ; tồn tại đã báo không có nút', async () => {
    const { calls } = mockServer({
      '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt sông giả lập' }],
      '/api/du-an/p1/hop-dong': [],
      '/api/du-an/p1/ton-tai': ISSUES,
      '/api/du-an/p1/ho-so/thu-muc': () => ({ status: 403, body: { message: 'Dự án chưa mở hồ sơ dự án cho tài khoản ngoài.' } }),
      '/api/tep': [],
      'POST /api/thau-phu/ton-tai/t1/bao-da-sua': { ...ISSUES[0], trangThai: 'DA_SUA' },
    });
    render(<ExternalProjectPage projectId="p1" me={SUB} />);
    const table = await screen.findByRole('table', { name: 'Tồn tại giao cho đơn vị tôi' });
    expect(within(table).queryByRole('button', { name: 'Báo đã sửa TT-0002' })).toBeNull();
    fireEvent.click(within(table).getByRole('button', { name: 'Báo đã sửa TT-0001' }));
    const dialog = await screen.findByRole('dialog', { name: 'Báo đã sửa TT-0001' });
    expect(await within(dialog).findByText(/Chưa có ảnh sau sửa/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Ghi chú (không bắt buộc)'), { target: { value: 'Đã trát vá' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Gửi báo đã sửa' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/thau-phu/ton-tai/t1/bao-da-sua')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/bao-da-sua'))!.body))).toEqual({ ghiChu: 'Đã trát vá' });
    expect(calls.some((c) => c.url.includes('/tep?doiTuong=SiteIssueFix&doiTuongId=t1'))).toBe(true);
    // Không gọi đường dẫn đóng, trả lại của người trong công ty; hồ sơ dự án chưa mở thì không có nút.
    expect(calls.some((c) => /\/ton-tai\/t1\/(dong|tra-lai|da-sua)$/.test(c.url))).toBe(false);
    expect(screen.queryByRole('link', { name: 'Hồ sơ dự án' })).toBeNull();
  });

  it('bên giám sát: dự án mở hồ sơ thì có nút "Hồ sơ dự án"; trang hồ sơ lấy tên dự án từ danh sách được mời', async () => {
    const { calls } = mockServer({
      '/api/toi': TVGS,
      '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt sông giả lập' }],
      '/api/du-an/p1/hop-dong': [],
      '/api/du-an/p1/tien-do/chia-se': () => ({ status: 403, body: { message: 'Chưa mở.' } }),
      '/api/du-an/p1/ho-so/thu-muc': [{ id: 'f1', ten: '01. Pháp lý dự án (giả lập)', chaId: null, cap: 1, thuTu: 1, tuGom: null }],
      '/api/lien-lac/chua-doc': { tong: 0 },
    });
    window.location.hash = '#/du-an/p1';
    render(<App />);
    const link = await screen.findByRole('link', { name: 'Hồ sơ dự án' });
    expect(link).toHaveAttribute('href', '#/du-an/p1/kho-ho-so');
    window.location.hash = '#/du-an/p1/kho-ho-so';
    expect(await screen.findByRole('heading', { name: 'Hồ sơ dự án — Cầu vượt sông giả lập' })).toBeInTheDocument();
    // Không gọi chi tiết dự án (không mở cho tài khoản ngoài).
    expect(calls.some((c) => c.url === '/api/du-an/p1')).toBe(false);
  });

  it('nhà cung cấp đăng nhập với địa chỉ trống vào thẳng trang Báo giá; menu chỉ có Báo giá, Đơn mua', async () => {
    mockServer({ '/api/toi': NCC, '/api/nha-cung-cap/yeu-cau-bao-gia': REQUESTS, '/api/lien-lac/chua-doc': { tong: 0 } });
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/nha-cung-cap/bao-gia'));
    expect(await screen.findByRole('table', { name: 'Yêu cầu báo giá – Còn hạn, chưa gửi' })).toBeInTheDocument();
    const nav = screen.getAllByRole('navigation')[0]!;
    expect(within(nav).getAllByRole('link', { name: /Báo giá/ }).length).toBeGreaterThan(0);
    expect(within(nav).queryByRole('link', { name: /Hôm nay/ })).toBeNull();
  });
});
