// M22-9b (docs/58 mục H — phần màn hình; PL-17, PL-18): đọc phiếu đề nghị vật tư bằng giấy trong thẻ Đề xuất của Vật tư kho.
// Nút "Chụp phiếu đề nghị" ẩn khi máy chủ báo chưa đọc được (kiểm thử bắt buộc 4, phần giao diện); màn hình kiểm dùng lại của M22-8
// với các cột của đề xuất; ô đỏ phải chọn lại (gửi cả khi trùng giá trị để máy chủ ghi `AiProposal.reviewed` — kiểm thử 5); cảnh báo
// thiếu định mức, vượt được phép dùng hiện nhưng không chặn (kiểm thử 3); "Tạo đề xuất nháp" chỉ tạo nháp (kiểm thử 2).
// Giao diện không tự trích, không tự ghép, không tự tính: màu, số, cảnh báo do máy chủ trả. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { StockProjectPage } from '../../app/web/src/pages/StockPage';
import { parseRoute } from '../../app/web/src/router';
import {
  docReviewPath, emptyDocEdits, needsAttention, requisitionScanId, requisitionScanPath, toReviewPayload, unresolvedRedCells, type DocDetail, type DocListRow,
} from '../../app/web/src/stock/doc-reader';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const CHIEF = role('CHI_HUY_TRUONG', ['KHO_XEM', 'VAT_TU_DE_XUAT']);
const body = (b: unknown) => JSON.parse(String(b)) as Record<string, unknown>;
const cell = (mau: 'XANH' | 'VANG' | 'DO', doTinCay: number) => ({ doTinCay, mau });

const AVAILABLE = { khaDung: true, lyDo: [], soTrangToiDa: 5, kichThuocToiDaMB: 10, ghiChu: [] };
const MATERIALS = [{ id: 'xm', ma: 'XM-PCB40', ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: null }, { id: 'thep', ma: 'THEP-D16', ten: 'Thép D16 giả lập', donVi: 'kg', nhom: null }];
const WBS = [{ id: 'w1', code: 'T1', name: 'Trụ T1 giả lập', children: [] }];
const CONTRACTS = [{ id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }];
const BOQ = { phienBan: { id: 'v1' }, tong: null, dong: [{ lineKey: 'boq1', code: 'BT.01', description: 'Bê tông thân trụ giả lập', unit: 'm3', wbsNodeId: 'w1' }] };
const SCANS: DocListRow[] = [
  { id: 'dn1', loai: 'DE_NGHI_VAT_TU', trangThai: 'CHO_KIEM', soTrang: 1, soDong: 2, nhaCungCapId: null, nhaCungCap: null, soChungTu: 'DN-GL-07', soCanhBao: 2, loi: null, taoLuc: '2026-12-05T01:00:00.000Z', nguoiTaoId: 'u1' },
];
const DETAIL: DocDetail = {
  id: 'dn1', duAnId: 'p1', loai: 'DE_NGHI_VAT_TU', trangThai: 'CHO_KIEM', nhaCungCapDoc: { ma: 'gia-lap', goiRaNgoai: false }, soTrang: 1,
  tep: [{ id: 'f1', tenTep: 'de-nghi.jpg', loaiTep: 'image/jpeg', kichThuoc: 1000, maBam: 'c'.repeat(64), trang: 1 }],
  truong: {
    soChungTu: { giaTri: 'DN-GL-07', doTinCay: 9500, mau: 'XANH', khoi: 0, daSua: false },
    ngay: { giaTri: '2026-12-04', doTinCay: 9000, mau: 'XANH', khoi: 1, daSua: false },
  },
  cacMaSoThue: [],
  dong: [
    {
      id: 'l1', thuTu: 1, tenHang: 'Xi mang PCB40', donVi: 'tấn', soLuong: '12.0000', donGia: null, thanhTien: null,
      doTinCay: { ten: cell('DO', 3000), donVi: cell('XANH', 9500), soLuong: cell('DO', 4000), donGia: null, thanhTien: null },
      khoi: 2, vatTuId: 'xm', cachGhep: 'TEN_GAN_DUNG', dongDonMuaId: null, heSoQuyDoi: '1.0000', soLuongThucNhan: null,
      ngayCan: '2026-12-10', hangMucId: 'w1', dongBoqKey: 'boq1', hangMucTrenPhieu: 'Tru T1', ghiChu: null,
      doTinCayThem: { ngayCan: cell('XANH', 9000), hangMuc: cell('VANG', 7000), ghiChu: null },
    },
    {
      id: 'l2', thuTu: 2, tenHang: 'Thep D16', donVi: 'kg', soLuong: '500.0000', donGia: null, thanhTien: null,
      doTinCay: { ten: cell('XANH', 9000), donVi: cell('XANH', 9500), soLuong: cell('XANH', 9500), donGia: null, thanhTien: null },
      khoi: 3, vatTuId: 'thep', cachGhep: 'BI_DANH', dongDonMuaId: null, heSoQuyDoi: '1.0000', soLuongThucNhan: null,
      ngayCan: null, hangMucId: null, dongBoqKey: null, hangMucTrenPhieu: null, ghiChu: 'Gấp',
      doTinCayThem: { ngayCan: null, hangMuc: null, ghiChu: cell('XANH', 9000) },
    },
  ],
  nhaCungCapId: null, nhaCungCap: null, donMuaId: null, donMua: null, khoId: null,
  canhBao: [
    { ma: 'VUOT_DUOC_PHEP_DUNG', noiDung: 'Dòng 1: lũy kế đề xuất 62 vượt được phép dùng theo định mức 48.', dong: 1 },
    { ma: 'THIEU_DINH_MUC', noiDung: 'Dòng 2: vật tư không có định mức cho dòng BOQ nào của hạng mục.', dong: 2 },
  ],
  luuY: [], nguong: { vang: 8000, do: 5000 },
  khoiChu: [
    { khoi: 0, trang: 1, chu: 'DN-GL-07', doTinCay: 9500, mau: 'XANH', khung: null },
    { khoi: 1, trang: 1, chu: '04/12/2026', doTinCay: 9000, mau: 'XANH', khung: null },
    { khoi: 2, trang: 1, chu: 'Xi mang PCB40 12 tấn', doTinCay: 3000, mau: 'DO', khung: { x: 0.1, y: 0.4, w: 0.6, h: 0.05 } },
    { khoi: 3, trang: 1, chu: 'Thep D16 500 kg', doTinCay: 9000, mau: 'XANH', khung: null },
  ],
  vanBanTho: null, loi: null, phieuNhapId: null, hoaDonId: null, deXuatId: null, taoLuc: '2026-12-05T01:00:00.000Z',
};

const base = (extra: Record<string, unknown> = {}) => ({
  '/api/toi': CHIEF, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Dự án giả lập' }, '/api/du-an/p1/de-xuat-vat-tu': [], '/api/vat-tu': MATERIALS,
  '/api/du-an/p1/hang-muc': WBS, '/api/du-an/p1/hop-dong': CONTRACTS, '/api/hop-dong/c1/boq': BOQ, '/api/hop-dong/c1/dinh-muc/doi-chieu': () => ({ status: 404, body: {} }),
  '/api/tep/*': { ok: true },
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

describe('M22-9b: hàm thuần và đường dẫn', () => {
  it('lần đọc phiếu đề nghị mở trong thẻ Đề xuất (`de-xuat/doc-<mã>`); loại khác vẫn về thẻ Đọc phiếu', () => {
    expect(requisitionScanPath('p1', 'dn1')).toBe('du-an/p1/kho/de-xuat/doc-dn1');
    expect(parseRoute('#/du-an/p1/kho/de-xuat/doc-dn1')).toMatchObject({ page: 'kho-du-an', tab: 'de-xuat', itemId: 'doc-dn1' });
    expect(requisitionScanId('doc-dn1')).toBe('dn1');
    expect(requisitionScanId('dx1')).toBeNull();
    expect(requisitionScanId(null)).toBeNull();
    expect(docReviewPath('p1', 'DE_NGHI_VAT_TU', 'dn1')).toBe('du-an/p1/kho/de-xuat/doc-dn1');
    expect(docReviewPath('p1', 'PHIEU_GIAO', 'dp1')).toBe('du-an/p1/kho/doc-phieu/dp1');
  });

  it('ô đỏ chưa chọn lại được liệt kê; chọn lại (kể cả trùng giá trị máy đọc) thì gửi lên để máy chủ bỏ đỏ và ghi ô đã sửa (mục H số 5)', () => {
    expect(needsAttention(DETAIL)).toEqual({ do: 2, vang: 1 });
    expect(unresolvedRedCells(DETAIL, emptyDocEdits())).toEqual(['Dòng 1: tên vật tư đọc kém — hãy chọn lại vật tư.', 'Dòng 1: số lượng đọc kém — hãy kiểm và nhập lại số lượng.']);
    expect(toReviewPayload(DETAIL, emptyDocEdits())).toBeNull();
    const edits = emptyDocEdits();
    edits.dong.l1 = { vatTuId: 'xm', soLuong: '12.0000', ngayCan: '2026-12-10' }; // vật tư, số lượng đỏ: gửi dù trùng; ngày cần xanh, trùng: không gửi
    edits.dong.l2 = { hangMucId: 'w1', dongBoqKey: 'boq1', ghiChu: 'Gấp' };
    expect(unresolvedRedCells(DETAIL, edits)).toEqual([]);
    expect(toReviewPayload(DETAIL, edits)).toEqual({ dong: [{ id: 'l1', vatTuId: 'xm', soLuong: '12.0000' }, { id: 'l2', hangMucId: 'w1', dongBoqKey: 'boq1' }] });
    // Lần đọc phiếu giao hàng (M22-8) không đổi: ô đỏ trùng giá trị không gửi.
    expect(toReviewPayload({ ...DETAIL, loai: 'PHIEU_GIAO' }, edits)).toEqual({ dong: [{ id: 'l2', hangMucId: 'w1', dongBoqKey: 'boq1' }] });
    expect(unresolvedRedCells({ ...DETAIL, loai: 'PHIEU_GIAO' }, emptyDocEdits())).toEqual([]);
  });
});

describe('M22-9b: nút Chụp phiếu đề nghị trong thẻ Đề xuất', () => {
  it('máy chủ báo chưa đọc được (OCR chưa cấu hình hoặc chức năng tắt ở sổ AI): nút ẩn, hiện lý do tiếng Việt (mục H số 4)', async () => {
    const server = mockServer(base({
      '/api/du-an/p1/doc-phieu/kha-dung': { khaDung: false, lyDo: ['Chức năng đọc phiếu đề nghị vật tư đã bị người giám sát tắt trong sổ đăng ký AI.'], soTrangToiDa: 5, kichThuocToiDaMB: 10, ghiChu: [] },
      '/api/du-an/p1/doc-phieu': [],
    }));
    render(<StockProjectPage projectId="p1" tab="de-xuat" itemId={null} />);
    expect(await screen.findByText(/đã bị người giám sát tắt trong sổ đăng ký AI/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chụp phiếu đề nghị' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tải ảnh/PDF phiếu đề nghị' })).not.toBeInTheDocument();
    expect(server.calls.some((c) => c.url === '/api/du-an/p1/doc-phieu/kha-dung?loai=DE_NGHI_VAT_TU')).toBe(true);
    expect(await screen.findByText('Lập đề xuất vật tư')).toBeInTheDocument(); // lập tay vẫn như cũ
  });

  it('người không có quyền đọc phiếu (máy chủ trả 403): không hiện gì thêm, thẻ Đề xuất vẫn dùng bình thường', async () => {
    mockServer(base({ '/api/du-an/p1/doc-phieu/kha-dung': () => ({ status: 403, body: { message: 'Bạn không có quyền.' } }), '/api/du-an/p1/doc-phieu': () => ({ status: 403, body: { message: 'Bạn không có quyền.' } }) }));
    render(<StockProjectPage projectId="p1" tab="de-xuat" itemId={null} />);
    expect(await screen.findByText('Chưa có đề xuất vật tư nào.')).toBeInTheDocument();
    expect(screen.queryByText(/Chưa chụp phiếu đề nghị/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chụp phiếu đề nghị' })).not.toBeInTheDocument();
  });

  it('chụp nhiều trang bằng máy ảnh điện thoại rồi gửi: loại cố định DE_NGHI_VAT_TU, mở màn hình kiểm trong thẻ Đề xuất; có danh sách phiếu đã chụp', async () => {
    const server = mockServer(base({
      '/api/du-an/p1/doc-phieu/kha-dung': AVAILABLE,
      '/api/du-an/p1/doc-phieu': SCANS,
      'POST /api/du-an/p1/doc-phieu': () => ({ body: DETAIL }),
    }));
    render(<StockProjectPage projectId="p1" tab="de-xuat" itemId={null} />);
    expect(await screen.findByRole('button', { name: 'Chụp phiếu đề nghị' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Loại chứng từ (nếu biết)')).not.toBeInTheDocument();
    expect(await screen.findByText('DN-GL-07')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kiểm' })).toHaveAttribute('href', '#/du-an/p1/kho/de-xuat/doc-dn1');
    expect(server.calls.some((c) => c.url === '/api/du-an/p1/doc-phieu?loai=DE_NGHI_VAT_TU')).toBe(true);
    const camera = screen.getByLabelText('Chụp trang phiếu');
    expect(camera).toHaveAttribute('capture', 'environment');
    for (const n of [1, 2]) fireEvent.change(camera, { target: { files: [new File([String(n)], `trang${n}.jpg`, { type: 'image/jpeg' })] } });
    expect(await screen.findByText('2 trang')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đọc phiếu' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST')).toBe(true));
    const form = server.calls.find((c) => c.method === 'POST')!.body as FormData;
    expect(form.getAll('tep')).toHaveLength(2);
    expect(form.get('loai')).toBe('DE_NGHI_VAT_TU');
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/kho/de-xuat/doc-dn1'));
  });

  it('danh sách Đọc phiếu (M22-8) mở lần đọc phiếu đề nghị ở thẻ Đề xuất', async () => {
    mockServer(base({ '/api/toi': role('THU_KHO', ['KHO_XEM', 'DOC_PHIEU']), '/api/du-an/p1/doc-phieu/kha-dung': AVAILABLE, '/api/du-an/p1/doc-phieu': SCANS }));
    render(<StockProjectPage projectId="p1" tab="doc-phieu" itemId={null} />);
    expect(await screen.findByRole('link', { name: 'Kiểm' })).toHaveAttribute('href', '#/du-an/p1/kho/de-xuat/doc-dn1');
  });
});

describe('M22-9b: màn hình kiểm phiếu đề nghị', () => {
  it('các cột của đề xuất; không có nhà cung cấp, đơn mua, kho, giá; ô đỏ nhắc phải chọn lại; cảnh báo hiện nhưng không chặn (mục H số 3)', async () => {
    const server = mockServer(base({ '/api/doc-phieu/dn1': DETAIL }));
    render(<StockProjectPage projectId="p1" tab="de-xuat" itemId="doc-dn1" />);
    expect(await screen.findByText(/VUOT_DUOC_PHEP_DUNG:/)).toBeInTheDocument();
    expect(screen.getByText(/THIEU_DINH_MUC:/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← Đề xuất vật tư' })).toHaveAttribute('href', '#/du-an/p1/kho/de-xuat');
    expect(screen.getByText('Phiếu đề nghị vật tư — Chờ kiểm')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nhà cung cấp')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Đơn mua')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Kho nhập')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Đơn giá/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tạo phiếu nhập nháp' })).not.toBeInTheDocument();
    const line = screen.getByRole('listitem', { name: 'Dòng 1' });
    for (const label of ['Tên vật tư trên phiếu', 'Vật tư', 'Đơn vị', 'Số lượng', 'Ngày cần', 'Hạng mục', 'Dùng cho dòng BOQ', 'Ghi chú dòng']) expect(within(line).getByLabelText(new RegExp(`^${label}`))).toBeInTheDocument();
    expect(within(line).getByLabelText(/^Vật tư/).closest('.dp-o')).toHaveClass('dp-do');
    expect(within(line).getByLabelText(/^Số lượng/).closest('.dp-o')).toHaveClass('dp-do');
    expect(within(line).getByLabelText(/^Hạng mục/).closest('.dp-o')).toHaveClass('dp-vang');
    expect(within(line).getByText(/Trên phiếu: Tru T1/)).toBeInTheDocument();
    expect(within(line).getByLabelText(/^Ngày cần/)).toHaveValue('2026-12-10');
    expect(screen.getByText('Còn 2 ô đỏ phải chọn lại trước khi tạo đề xuất:')).toBeInTheDocument();
    expect(screen.getByText(/Hiện có 2 ô đỏ, 1 ô vàng/)).toBeInTheDocument();
    // Còn ô đỏ: bấm tạo thì báo, không gọi máy chủ.
    fireEvent.click(screen.getByRole('button', { name: 'Tạo đề xuất nháp' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Còn ô đỏ chưa chọn lại');
    expect(server.calls.some((c) => c.url.endsWith('/tao-de-xuat'))).toBe(false);
  });

  it('chọn lại ô đỏ rồi tạo: lưu chỗ đã sửa (gửi cả vật tư trùng), tạo đề xuất NHÁP kèm ghi chú, mở đề xuất vừa tạo (mục H số 2, 5)', async () => {
    const server = mockServer(base({
      '/api/doc-phieu/dn1': DETAIL,
      'PUT /api/doc-phieu/dn1': () => ({ body: DETAIL }),
      'POST /api/doc-phieu/dn1/tao-de-xuat': () => ({ body: { lanDoc: { ...DETAIL, trangThai: 'DA_TAO_NHAP', deXuatId: 'dx9' }, deXuatId: 'dx9' } }),
    }));
    render(<StockProjectPage projectId="p1" tab="de-xuat" itemId="doc-dn1" />);
    await screen.findByText(/VUOT_DUOC_PHEP_DUNG:/);
    const line = screen.getByRole('listitem', { name: 'Dòng 1' });
    await waitFor(() => expect(within(within(line).getByLabelText(/^Vật tư/)).queryByText(/XM-PCB40/)).toBeInTheDocument());
    fireEvent.change(within(line).getByLabelText(/^Vật tư/), { target: { value: 'xm' } });
    fireEvent.change(within(line).getByLabelText(/^Số lượng/), { target: { value: '15' } });
    await waitFor(() => expect(screen.queryByText(/ô đỏ phải chọn lại trước khi tạo đề xuất/)).not.toBeInTheDocument());
    expect(within(line).getByLabelText(/^Vật tư/).closest('.dp-o')).not.toHaveClass('dp-do');
    fireEvent.change(screen.getByLabelText(/^Ghi chú của đề xuất/), { target: { value: 'Đổ bê tông trụ T1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo đề xuất nháp' }));
    await waitFor(() => expect(server.calls.some((c) => c.url.endsWith('/tao-de-xuat'))).toBe(true));
    const put = server.calls.find((c) => c.method === 'PUT')!;
    expect(body(put.body)).toEqual({ dong: [{ id: 'l1', vatTuId: 'xm', soLuong: '15' }] });
    expect(server.calls.findIndex((c) => c.method === 'PUT')).toBeLessThan(server.calls.findIndex((c) => c.url.endsWith('/tao-de-xuat')));
    expect(body(server.calls.find((c) => c.url.endsWith('/tao-de-xuat'))!.body)).toEqual({ ghiChu: 'Đổ bê tông trụ T1' });
    // Không gọi gửi, duyệt đề xuất.
    expect(server.calls.some((c) => /\/de-xuat-vat-tu\/[^/]+\/(gui|duyet)$/.test(c.url))).toBe(false);
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/kho/de-xuat/dx9'));
  });

  it('máy chủ từ chối (vd. thiếu hệ số quy đổi): lời tiếng Việt kèm chi tiết từng dòng', async () => {
    mockServer(base({
      '/api/doc-phieu/dn1': { ...DETAIL, dong: [{ ...DETAIL.dong[1]! }] },
      'POST /api/doc-phieu/dn1/tao-de-xuat': () => ({ status: 400, body: { message: 'Chưa đủ thông tin để tạo đề xuất vật tư.', chiTiet: ['Dòng 1: đơn vị trên phiếu (kg) khác đơn vị chính của vật tư (tấn) — hãy chọn hệ số quy đổi.'] } }),
    }));
    render(<StockProjectPage projectId="p1" tab="de-xuat" itemId="doc-dn1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tạo đề xuất nháp' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa đủ thông tin để tạo đề xuất vật tư. Dòng 1: đơn vị trên phiếu (kg) khác đơn vị chính');
  });

  it('lần đọc đã tạo đề xuất: chỉ xem, ô khóa, không còn nút tạo; có liên kết tới đề xuất nháp', async () => {
    mockServer(base({ '/api/doc-phieu/dn1': { ...DETAIL, trangThai: 'DA_TAO_NHAP', deXuatId: 'dx9' } }));
    render(<StockProjectPage projectId="p1" tab="de-xuat" itemId="doc-dn1" />);
    expect(await screen.findByRole('link', { name: 'đề xuất vật tư nháp' })).toHaveAttribute('href', '#/du-an/p1/kho/de-xuat/dx9');
    expect(within(screen.getByRole('listitem', { name: 'Dòng 1' })).getByLabelText(/^Số lượng/)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Tạo đề xuất nháp' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bỏ qua' })).not.toBeInTheDocument();
  });
});
