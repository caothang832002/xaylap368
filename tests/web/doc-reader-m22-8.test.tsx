// M22-8 (docs/55 mục 4.6, 6.3, 7 số 11, 12, 13, 14, 15 — phần giao diện; PL-10, PL-16, PL-17): màn hình Đọc phiếu trong Vật tư kho.
// Chụp nhiều trang / tải ảnh-PDF, danh sách lần đọc, màn hình kiểm (khoanh vùng, ô tô màu theo độ tin cậy, chọn vật tư, đơn mua, cảnh báo),
// tạo phiếu nhập nháp cần thủ kho xác nhận, bỏ qua; điện thoại xếp dọc. Giao diện không tự tính: màu, số, cảnh báo do máy chủ trả.
// Dữ liệu trong tệp này đều là giả lập.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { StockProjectPage } from '../../app/web/src/pages/StockPage';
import { parseRoute } from '../../app/web/src/router';
import {
  boxStyle, confidencePercent, emptyDocEdits, needsAttention, toReviewPayload, type DocDetail, type DocListRow,
} from '../../app/web/src/stock/doc-reader';
import { visibleStockTabs } from '../../app/web/src/stock/model';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = 'p1') => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId, quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const KEEPER = role('THU_KHO', ['KHO_XEM', 'KHO_NHAP_XUAT', 'DOC_PHIEU']);
const SUPPLY = role('PHONG_VAT_TU', ['KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_XEM', 'DOC_PHIEU']);
const NO_AI = role('KE_TOAN', ['KHO_XEM']);
const body = (b: unknown) => JSON.parse(String(b)) as Record<string, unknown>;

const AVAILABLE = { khaDung: true, lyDo: [], soTrangToiDa: 5, kichThuocToiDaMB: 10, ghiChu: ['Chưa tra cứu hóa đơn với cơ quan thuế (chức năng này chưa làm ở bản này).'] };
const ROWS: DocListRow[] = [
  { id: 'dp1', loai: 'PHIEU_GIAO', trangThai: 'CHO_KIEM', soTrang: 2, soDong: 2, nhaCungCapId: 'ncc1', nhaCungCap: 'Công ty Vật liệu A (giả lập)', soChungTu: 'PG-0001', soCanhBao: 1, loi: null, taoLuc: '2026-12-04T02:30:00.000Z', nguoiTaoId: 'u1' },
  { id: 'dp2', loai: 'HOA_DON', trangThai: 'LOI', soTrang: 1, soDong: 0, nhaCungCapId: null, nhaCungCap: null, soChungTu: null, soCanhBao: 0, loi: 'Không đọc được phiếu: hết thời gian', taoLuc: '2026-12-03T02:30:00.000Z', nguoiTaoId: 'u1' },
];
const cell = (mau: 'XANH' | 'VANG' | 'DO', doTinCay: number) => ({ doTinCay, mau });
const DETAIL: DocDetail = {
  id: 'dp1', duAnId: 'p1', loai: 'PHIEU_GIAO', trangThai: 'CHO_KIEM', nhaCungCapDoc: { ma: 'gia-lap', goiRaNgoai: false }, soTrang: 2,
  tep: [
    { id: 'f1', tenTep: 'trang1.jpg', loaiTep: 'image/jpeg', kichThuoc: 1000, maBam: 'a'.repeat(64), trang: 1 },
    { id: 'f2', tenTep: 'trang2.pdf', loaiTep: 'application/pdf', kichThuoc: 2000, maBam: 'b'.repeat(64), trang: 2 },
  ],
  truong: {
    soChungTu: { giaTri: 'PG-0001', doTinCay: 9500, mau: 'XANH', khoi: 0, daSua: false },
    ngay: { giaTri: '2026-12-01', doTinCay: 7000, mau: 'VANG', khoi: 1, daSua: false },
    bienSo: { giaTri: '29C-123.45', doTinCay: 3000, mau: 'DO', khoi: 2, daSua: false },
  },
  cacMaSoThue: [],
  dong: [
    {
      id: 'l1', thuTu: 1, tenHang: 'Xi mang PCB40', donVi: 'tan', soLuong: '10.0000', donGia: null, thanhTien: null,
      doTinCay: { ten: cell('VANG', 7500), donVi: cell('XANH', 9500), soLuong: cell('DO', 3500), donGia: null, thanhTien: null },
      khoi: 3, vatTuId: null, cachGhep: null, dongDonMuaId: null, heSoQuyDoi: null, soLuongThucNhan: '10.0000',
    },
  ],
  nhaCungCapId: 'ncc1', nhaCungCap: 'Công ty Vật liệu A (giả lập)', donMuaId: null, donMua: null, khoId: 'k1',
  canhBao: [{ ma: 'TRUNG_SO_PHIEU', noiDung: 'Số phiếu PG-0001 đã có ở cùng nhà cung cấp.', dong: null }],
  luuY: [], nguong: { vang: 8000, do: 5000 },
  khoiChu: [
    { khoi: 0, trang: 1, chu: 'PG-0001', doTinCay: 9500, mau: 'XANH', khung: { x: 0.1, y: 0.1, w: 0.5, h: 0.05 } },
    { khoi: 1, trang: 1, chu: '01/12/2026', doTinCay: 7000, mau: 'VANG', khung: { x: 0.1, y: 0.2, w: 0.4, h: 0.05 } },
    { khoi: 2, trang: 1, chu: '29C-123.45', doTinCay: 3000, mau: 'DO', khung: { x: 0.1, y: 0.3, w: 0.4, h: 0.05 } },
    { khoi: 3, trang: 1, chu: 'Xi mang PCB40 10 tan', doTinCay: 3500, mau: 'DO', khung: null },
  ],
  vanBanTho: null, loi: null, phieuNhapId: null, hoaDonId: null, taoLuc: '2026-12-04T02:30:00.000Z',
};
const PRICED: DocDetail = {
  ...DETAIL,
  truong: { ...DETAIL.truong, tongTien: { giaTri: '15000000', doTinCay: 9000, mau: 'XANH', khoi: null, daSua: false } },
  dong: [{ ...DETAIL.dong[0]!, donGia: '1500000', thanhTien: '15000000', doTinCay: { ...DETAIL.dong[0]!.doTinCay, donGia: cell('XANH', 9000), thanhTien: cell('XANH', 9000) } }],
};
const MATERIALS = [{ id: 'm1', ma: 'XM-PCB40', ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: null }];
const SUPPLIERS = [{ id: 'ncc1', ma: 'NCC-01', ten: 'Công ty Vật liệu A (giả lập)' }, { id: 'ncc2', ma: 'NCC-02', ten: 'Công ty Vật liệu B (giả lập)' }];
const ORDERS = [
  { id: 'dm1', so: 'DM-0001', trangThai: 'DA_DUYET', nhaCungCapId: 'ncc1', nhaCungCap: 'Công ty Vật liệu A (giả lập)' },
  { id: 'dm2', so: 'DM-0002', trangThai: 'DA_DUYET', nhaCungCapId: 'ncc2', nhaCungCap: 'Công ty Vật liệu B (giả lập)' },
  { id: 'dm3', so: 'DM-0003', trangThai: 'NHAP', nhaCungCapId: 'ncc1', nhaCungCap: 'Công ty Vật liệu A (giả lập)' },
];
const WAREHOUSES = [{ id: 'k1', projectId: 'p1', ma: 'KHO-01', ten: 'Kho công trình', loai: 'CONG_TRINH', diaDiem: null, dangDung: true }];

const base = (me: unknown, extra: Record<string, unknown> = {}) => ({
  '/api/toi': me, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Dự án giả lập' },
  '/api/nha-cung-cap': SUPPLIERS, '/api/du-an/p1/don-mua': ORDERS, '/api/vat-tu': MATERIALS, '/api/kho': WAREHOUSES, '/api/tep/*': { ok: true },
  ...extra,
});

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:gia-lap'), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M22-8: hàm thuần và đường dẫn', () => {
  it('thẻ Đọc phiếu chỉ hiện với người có quyền DOC_PHIEU; đường dẫn mở được lần đọc', () => {
    expect(visibleStockTabs(KEEPER as never, 'p1').map(([c]) => c)).toContain('doc-phieu');
    expect(visibleStockTabs(NO_AI as never, 'p1').map(([c]) => c)).not.toContain('doc-phieu');
    expect(parseRoute('#/du-an/p1/kho/doc-phieu/dp1')).toMatchObject({ page: 'kho-du-an', id: 'p1', tab: 'doc-phieu', itemId: 'dp1' });
    expect(visibleMenu(KEEPER as never).length).toBeGreaterThan(0);
  });

  it('toReviewPayload chỉ gửi chỗ người kiểm đã sửa; chưa sửa thì không gửi gì', () => {
    expect(toReviewPayload(DETAIL, emptyDocEdits())).toBeNull();
    const edits = emptyDocEdits();
    edits.truong.bienSo = '29C-999.99';
    edits.truong.ngay = '2026-12-01';
    edits.dong.l1 = { vatTuId: 'm1', soLuong: '10.0000', donVi: 'tấn' };
    edits.nhaCungCapId = 'ncc1';
    expect(toReviewPayload(DETAIL, edits)).toEqual({ truong: { bienSo: '29C-999.99' }, dong: [{ id: 'l1', vatTuId: 'm1', donVi: 'tấn' }] });
    const clear = emptyDocEdits();
    clear.truong.bienSo = '  ';
    expect(toReviewPayload(DETAIL, clear)).toEqual({ truong: { bienSo: null } });
  });

  it('đếm ô đỏ, vàng và đổi tọa độ sang phần trăm', () => {
    expect(needsAttention(DETAIL)).toEqual({ do: 2, vang: 2 });
    expect(boxStyle({ x: 0.1, y: 0.2, w: 0.5, h: 0.05 })).toEqual({ left: '10%', top: '20%', width: '50%', height: '5%' });
    expect(boxStyle(null)).toBeNull();
    expect(confidencePercent(9500)).toBe('95%');
  });
});

describe('M22-8: danh sách và gửi ảnh', () => {
  it('dịch vụ OCR chưa cấu hình hoặc chức năng bị tắt: nút Đọc phiếu ẩn, hiện lý do tiếng Việt (docs/55 số 14)', async () => {
    mockServer(base(KEEPER, {
      '/api/du-an/p1/doc-phieu/kha-dung': { khaDung: false, lyDo: ['Chưa cấu hình dịch vụ đọc chữ (OCR) nên chưa đọc phiếu được; chỉ đính kèm ảnh như hiện nay.'], soTrangToiDa: 5, kichThuocToiDaMB: 10, ghiChu: [] },
      '/api/du-an/p1/doc-phieu': [],
    }));
    render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId={null} />);
    expect(await screen.findByText(/Chưa cấu hình dịch vụ đọc chữ/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chụp phiếu để đọc' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tải ảnh/PDF phiếu' })).not.toBeInTheDocument();
    expect(await screen.findByText('Chưa có lần đọc phiếu nào.')).toBeInTheDocument();
  });

  it('có nút Chụp phiếu và Tải ảnh/PDF; danh sách lần đọc theo trạng thái; lọc gửi đúng tham số', async () => {
    const server = mockServer(base(KEEPER, { '/api/du-an/p1/doc-phieu/kha-dung': AVAILABLE, '/api/du-an/p1/doc-phieu': ROWS }));
    render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId={null} />);
    expect(await screen.findByRole('button', { name: 'Chụp phiếu để đọc' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tải ảnh/PDF phiếu' })).toBeInTheDocument();
    expect(screen.getByText(/Chưa tra cứu hóa đơn với cơ quan thuế/)).toBeInTheDocument();
    expect(await screen.findByText('PG-0001')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kiểm' })).toHaveAttribute('href', '#/du-an/p1/kho/doc-phieu/dp1');
    expect(screen.getByRole('link', { name: 'Xem' })).toHaveAttribute('href', '#/du-an/p1/kho/doc-phieu/dp2');
    expect(screen.getByRole('link', { name: 'Đọc phiếu' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'CHO_KIEM' } });
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/du-an/p1/doc-phieu?trangThai=CHO_KIEM')).toBe(true));
  });

  it('chọn nhiều trang rồi bấm Đọc phiếu: gửi một lần cả các trang kèm loại, rồi mở màn hình kiểm', async () => {
    const server = mockServer(base(KEEPER, {
      '/api/du-an/p1/doc-phieu/kha-dung': AVAILABLE,
      '/api/du-an/p1/doc-phieu': ROWS,
      'POST /api/du-an/p1/doc-phieu': () => ({ body: DETAIL }),
    }));
    render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId={null} />);
    await screen.findByRole('button', { name: 'Tải ảnh/PDF phiếu' });
    const picker = screen.getByLabelText('Chọn ảnh hoặc PDF phiếu');
    const page1 = new File(['x'], 'trang1.jpg', { type: 'image/jpeg' });
    const page2 = new File(['y'], 'trang2.pdf', { type: 'application/pdf' });
    fireEvent.change(picker, { target: { files: [page1, page2] } });
    expect(await screen.findByText('2 trang')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Loại chứng từ (nếu biết)'), { target: { value: 'PHIEU_CAN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đọc phiếu' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST')).toBe(true));
    const form = server.calls.find((c) => c.method === 'POST')!.body as FormData;
    expect(form.getAll('tep')).toHaveLength(2);
    expect(form.get('loai')).toBe('PHIEU_CAN');
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/kho/doc-phieu/dp1'));
  });

  it('chụp từng trang bằng máy ảnh điện thoại cộng dồn; bỏ được từng trang; quá số trang tối đa thì báo và khóa nút gửi', async () => {
    mockServer(base(KEEPER, { '/api/du-an/p1/doc-phieu/kha-dung': { ...AVAILABLE, soTrangToiDa: 2 }, '/api/du-an/p1/doc-phieu': [] }));
    render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId={null} />);
    await screen.findByRole('button', { name: 'Chụp phiếu để đọc' });
    const camera = screen.getByLabelText('Chụp trang phiếu');
    expect(camera).toHaveAttribute('capture', 'environment');
    for (const n of [1, 2, 3]) fireEvent.change(camera, { target: { files: [new File([String(n)], `chup${n}.jpg`, { type: 'image/jpeg' })] } });
    expect(await screen.findByText('3 trang')).toBeInTheDocument();
    expect(screen.getByText('Quá 2 trang cho một lần đọc.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đọc phiếu' })).toBeDisabled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Bỏ trang này' })[0]!);
    expect(await screen.findByText('2 trang')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đọc phiếu' })).toBeEnabled();
  });
});

describe('M22-8: màn hình kiểm', () => {
  it('khoanh vùng khối chữ chưa chắc, ô tô màu theo độ tin cậy máy chủ trả, cảnh báo hiện nhưng không chặn', async () => {
    mockServer(base(KEEPER, { '/api/doc-phieu/dp1': DETAIL }));
    const { container } = render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId="dp1" />);
    expect(await screen.findByText(/TRUNG_SO_PHIEU:/)).toBeInTheDocument();
    expect(screen.getByText(/Hiện có 2 ô đỏ, 2 ô vàng/)).toBeInTheDocument();
    const wrapOf = (label: string) => screen.getByLabelText(new RegExp(`^${label}`)).closest('.dp-o') as HTMLElement;
    expect(wrapOf('Số phiếu / số hóa đơn')).toHaveClass('dp-xanh');
    expect(wrapOf('Ngày')).toHaveClass('dp-vang');
    expect(wrapOf('Biển số xe')).toHaveClass('dp-do');
    expect(screen.getByText(/Tin cậy thấp, cần kiểm \(30%\)/)).toBeInTheDocument();
    // Chỉ khoanh khối vàng, đỏ có tọa độ (khối xanh không khoanh); trang PDF không khoanh.
    await waitFor(() => expect(container.querySelectorAll('.dp-khung')).toHaveLength(2));
    expect(container.querySelector('.dp-khung.dp-do')).toBeInTheDocument();
    expect(container.querySelector('.dp-khung.dp-vang')).toBeInTheDocument();
    expect(screen.getByText(/Tệp PDF "trang2.pdf"/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Phóng to ảnh' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Phóng to ảnh' }));
    expect(screen.getByRole('button', { name: 'Thu nhỏ ảnh' })).toHaveAttribute('aria-pressed', 'true');
    const line = screen.getByRole('listitem', { name: 'Dòng 1' });
    expect(within(line).getByLabelText(/^Số lượng trên phiếu/).closest('.dp-o')).toHaveClass('dp-do');
    expect(screen.getByRole('button', { name: 'Tạo phiếu nhập nháp' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tạo hóa đơn nháp' })).toBeInTheDocument();
  });

  it('che giá: máy chủ không trả giá (thủ kho) thì không có ô đơn giá, thành tiền, tổng tiền; có giá thì hiện', async () => {
    mockServer(base(KEEPER, { '/api/doc-phieu/dp1': DETAIL }));
    const first = render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId="dp1" />);
    await screen.findByText(/TRUNG_SO_PHIEU:/);
    expect(screen.queryByLabelText(/^Đơn giá/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Thành tiền/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Tổng tiền/)).not.toBeInTheDocument();
    first.unmount();
    vi.unstubAllGlobals();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:gia-lap'), revokeObjectURL: vi.fn() }));
    mockServer(base(SUPPLY, { '/api/doc-phieu/dp1': PRICED }));
    render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId="dp1" />);
    expect(await screen.findByLabelText(/^Đơn giá/)).toHaveValue('1500000');
    expect(screen.getByLabelText(/^Tổng tiền/)).toHaveValue('15000000');
  });

  it('người kiểm sửa trường, chọn vật tư và đơn mua (chỉ đơn đã duyệt của nhà cung cấp đang chọn) rồi lưu: chỉ gửi chỗ đã sửa', async () => {
    const server = mockServer(base(KEEPER, { '/api/doc-phieu/dp1': DETAIL, 'PUT /api/doc-phieu/dp1': () => ({ body: DETAIL }) }));
    render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId="dp1" />);
    await screen.findByText(/TRUNG_SO_PHIEU:/);
    expect(screen.getByText('Chưa sửa gì.')).toBeInTheDocument();
    const orderSelect = screen.getByLabelText('Đơn mua') as HTMLSelectElement;
    await waitFor(() => expect(within(orderSelect).queryByText(/DM-0001/)).toBeInTheDocument());
    expect(within(orderSelect).queryByText(/DM-0002/)).not.toBeInTheDocument(); // nhà cung cấp khác
    expect(within(orderSelect).queryByText(/DM-0003/)).not.toBeInTheDocument(); // đơn nháp
    fireEvent.change(orderSelect, { target: { value: 'dm1' } });
    fireEvent.change(screen.getByLabelText(/^Biển số xe/), { target: { value: '29C-999.99' } });
    await waitFor(() => expect(within(screen.getByRole('listitem', { name: 'Dòng 1' })).getByLabelText('Vật tư')).toBeInTheDocument());
    const line = screen.getByRole('listitem', { name: 'Dòng 1' });
    await waitFor(() => expect(within(within(line).getByLabelText('Vật tư')).queryByText(/XM-PCB40/)).toBeInTheDocument());
    fireEvent.change(within(line).getByLabelText('Vật tư'), { target: { value: 'm1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu chỗ đã sửa' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(body(server.calls.find((c) => c.method === 'PUT')!.body)).toEqual({ donMuaId: 'dm1', truong: { bienSo: '29C-999.99' }, dong: [{ id: 'l1', vatTuId: 'm1' }] });
  });

  it('tạo phiếu nhập nháp cần thủ kho tích xác nhận; tích rồi mới gửi thuKhoXacNhan; hóa đơn nháp và bỏ qua gọi đúng đường dẫn', async () => {
    const server = mockServer(base(KEEPER, {
      '/api/doc-phieu/dp1': DETAIL,
      'POST /api/doc-phieu/dp1/tao-phieu-nhap': () => ({ body: { lanDoc: { ...DETAIL, trangThai: 'DA_TAO_NHAP', phieuNhapId: 'pn1' }, phieuNhapId: 'pn1' } }),
      'POST /api/doc-phieu/dp1/tao-hoa-don': () => ({ body: { lanDoc: DETAIL, hoaDonId: 'hd1' } }),
      'POST /api/doc-phieu/dp1/bo-qua': () => ({ body: { ...DETAIL, trangThai: 'BO_QUA' } }),
    }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId="dp1" />);
    await screen.findByText(/TRUNG_SO_PHIEU:/);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo phiếu nhập nháp' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần thủ kho tích xác nhận');
    expect(server.calls.some((c) => c.url.endsWith('/tao-phieu-nhap'))).toBe(false);
    fireEvent.click(screen.getByLabelText('Thủ kho đã xác nhận số lượng thực nhận của từng dòng'));
    fireEvent.click(screen.getByRole('button', { name: 'Tạo phiếu nhập nháp' }));
    await waitFor(() => expect(server.calls.some((c) => c.url.endsWith('/tao-phieu-nhap'))).toBe(true));
    expect(body(server.calls.find((c) => c.url.endsWith('/tao-phieu-nhap'))!.body)).toEqual({ thuKhoXacNhan: true, khoId: 'k1' });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo hóa đơn nháp' }));
    await waitFor(() => expect(server.calls.some((c) => c.url.endsWith('/tao-hoa-don'))).toBe(true));
    fireEvent.change(screen.getByLabelText(/^Lý do bỏ qua/), { target: { value: 'Ảnh mờ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ qua' }));
    await waitFor(() => expect(server.calls.some((c) => c.url.endsWith('/bo-qua'))).toBe(true));
    expect(body(server.calls.find((c) => c.url.endsWith('/bo-qua'))!.body)).toEqual({ lyDo: 'Ảnh mờ' });
  });

  it('lần đọc đã tạo nháp: chỉ xem, ô khóa, không còn nút tạo; có liên kết tới phiếu nhập nháp (chưa ghi sổ)', async () => {
    mockServer(base(KEEPER, { '/api/doc-phieu/dp1': { ...DETAIL, trangThai: 'DA_TAO_NHAP', phieuNhapId: 'pn1' } }));
    render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId="dp1" />);
    expect(await screen.findByRole('link', { name: 'phiếu nhập nháp' })).toHaveAttribute('href', '#/phieu-kho/pn1');
    expect(screen.getByLabelText(/^Biển số xe/)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Tạo phiếu nhập nháp' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bỏ qua' })).not.toBeInTheDocument();
  });

  it('hóa đơn: ghi rõ chưa tra cứu hóa đơn với cơ quan thuế; lỗi máy chủ hiện bằng tiếng Việt', async () => {
    mockServer(base(KEEPER, { '/api/doc-phieu/dp1': { ...DETAIL, loai: 'HOA_DON', luuY: ['Chưa tra cứu hóa đơn với cơ quan thuế (chức năng này chưa làm ở bản này).'], loi: 'Không đọc được phiếu: hết thời gian' } }));
    render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId="dp1" />);
    expect(await screen.findByText(/Chưa tra cứu hóa đơn với cơ quan thuế/)).toBeInTheDocument();
    expect(screen.getByText(/Không đọc được phiếu: hết thời gian/)).toBeInTheDocument();
  });
});

describe('M22-8: điện thoại', () => {
  it('kiểu riêng xếp dọc dưới 900px, ảnh thu gọn ở trên, nút ≥ 44px; chỉ dùng biến của theme.css, không màu rời rạc', () => {
    const css = readFileSync(join(process.cwd(), 'app/web/src/stock/doc-reader.css'), 'utf8');
    expect(css).toMatch(/@media \(max-width: 899px\)[\s\S]*\.dp-kiem \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    expect(css).toMatch(/\.dp-kiem-anh \.dp-trang:not\(\.dp-trang-phong\) \{ max-height: 220px; \}/);
    expect(css).toMatch(/min-height: var\(--vung-bam\)/);
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
