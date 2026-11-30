// M17-4b (docs/51 mục M17.6 "giá dự thầu"): màn hình giá dự thầu — bảng dòng, ngăn phân tích đơn giá có ô tham khảo ("dùng số này" ghi
// nguồn), bảng giá phương án, tỷ lệ, so sánh phương án tô chênh, nhập BOQ mời thầu, che giá với người không có GIA_DU_THAU_XEM. Giao diện
// không tự tính tiền: máy chủ đã có kiểm thử M17 số 4, 5, 7 (tests/server/estimates.test.ts, estimates-io.test.ts). Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  applyReference,
  costOfDraft,
  diffTone,
  draftOf,
  EMPTY_COST_DRAFT,
  estimateActions,
  formatDecimal,
  linesPayload,
  parseDecimalInput,
  pricesPayload,
  signedMoney,
  type Comparison,
  type EstimateDetail,
  type EstimateLine,
} from '../../app/web/src/bidding/estimate-model';
import { formatMoney } from '../../app/web/src/format';
import { MENU } from '../../app/web/src/layout/menu';
import { BidEstimatePage } from '../../app/web/src/pages/BidEstimatePage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = null) => ({ vaiTro, duAnId, quyen });
const PLANNER = { id: 'u-kh', vaiTro: [role('PHONG_KE_HOACH', ['DAU_THAU_XEM', 'DAU_THAU_SUA', 'GIA_DU_THAU_SUA', 'GIA_DU_THAU_XEM'])], quyenCapRieng: [] };
const VIEWER = { id: 'u-hd', vaiTro: [role('PHONG_HOP_DONG', ['DAU_THAU_XEM'])], quyenCapRieng: [] };

const LINES: EstimateLine[] = [
  {
    id: 'l1', ma: '1.1', noiDung: 'Bê tông móng', donVi: 'm3', khoiLuong: '100.0000', hangMuc: 'Móng', donGia: '1250000', thanhTien: '125000000',
    phanTich: [
      { id: 'c1', loai: 'VAT_LIEU', ma: 'XM', ten: 'Xi măng', vatTuId: 'm1', haoPhi: '0.350000', donGia: null, donGiaDung: '1500000', nguon: 'BANG_GIA_PHUONG_AN', maNguon: null },
      { id: 'c2', loai: 'NHAN_CONG', ma: 'NC3', ten: 'Nhân công bậc 3', vatTuId: null, haoPhi: '1.500000', donGia: '480000', donGiaDung: '480000', nguon: 'NHAP_TAY', maNguon: null },
    ],
  },
  { id: 'l2', ma: '1.2', noiDung: 'Cốt thép móng', donVi: 'tấn', khoiLuong: '5.5000', hangMuc: 'Móng', donGia: '0', thanhTien: '0', phanTich: [] },
];
const TOTALS = {
  tongTrucTiep: '125000000', chiPhiChung: '6250000', duPhong: '2500000', loiNhuan: '7500000', tongTruocThue: '141250000', thueGtgt: '0', tongGia: '141250000',
  theoLoai: [{ loai: 'VAT_LIEU', ten: 'Vật liệu', giaTri: '52500000' }, { loai: 'NHAN_CONG', ten: 'Nhân công', giaTri: '72000000' }, { loai: 'MAY', ten: 'Máy', giaTri: '0' }], thanhPhanThieuGia: 0,
} as EstimateDetail['tong'];
const estimate = (change: Partial<EstimateDetail> = {}): EstimateDetail => ({
  ghiChuCachTinh: 'Cách cộng giá dự thầu là cấu trúc nội bộ đơn giản do phần mềm chọn để so phương án; không phải cấu trúc dự toán xây dựng của nhà nước (PL-51).',
  id: 'e1', coHoiId: 'b1', phuongAn: 'A', phienBan: 1, trangThai: 'NHAP', ghiChu: null, tyLeChiPhiChung: 500, tyLeDuPhong: 200, tyLeLoiNhuan: 600, tinhThue: false, thueSuat: null,
  chepTuId: null, trinhLuc: null, duyetLuc: null, tong: TOTALS, dong: LINES,
  bangGia: [{ id: 'p1', loai: 'VAT_LIEU', ma: 'XM', ten: 'Xi măng', donVi: 'tấn', donGia: '1500000' }],
  ...change,
});
const SIBLINGS = { giaDuThau: [{ id: 'e1', phuongAn: 'A', phienBan: 1, trangThai: 'NHAP', ghiChu: null, soDong: 2, tong: { tongGia: '141250000' } }, { id: 'e2', phuongAn: 'B', phienBan: 1, trangThai: 'NHAP', ghiChu: null, soDong: 2, tong: { tongGia: '150000000' } }] };
const OPPORTUNITY = { id: 'b1', ma: 'CH-01', tenGoiThau: 'Gói thầu giả lập số 1', trangThai: 'THAM_GIA' };
const COMPARISON: Comparison = {
  ghiChuCachTinh: 'Nội bộ.',
  a: { id: 'e1', phuongAn: 'A', phienBan: 1 },
  b: { id: 'e2', phuongAn: 'B', phienBan: 1 },
  tong: {
    tongTrucTiep: { a: '125000000', b: '132000000', chenhLech: '7000000' }, chiPhiChung: { a: '6250000', b: '6600000', chenhLech: '350000' }, duPhong: { a: '2500000', b: '2640000', chenhLech: '140000' },
    loiNhuan: { a: '7500000', b: '7920000', chenhLech: '420000' }, tongTruocThue: { a: '141250000', b: '149160000', chenhLech: '7910000' }, thueGtgt: { a: '0', b: '0', chenhLech: '0' }, tongGia: { a: '141250000', b: '149160000', chenhLech: '7910000' },
  },
  theoLoai: [{ loai: 'VAT_LIEU', ten: 'Vật liệu', a: '52500000', b: '59500000', chenhLech: '7000000' }],
  dongChenh: [{ ma: '1.1', co: 'CA_HAI', noiDung: 'Bê tông móng', donVi: 'm3', donGiaA: '1250000', donGiaB: '1320000', thanhTienA: '125000000', thanhTienB: '132000000', chenhLech: '7000000' }, { ma: '1.3', co: 'CHI_B', noiDung: 'Ván khuôn', donVi: 'm2', donGiaA: null, donGiaB: '100000', thanhTienA: null, thanhTienB: '0', chenhLech: '0' }],
};
const body = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).map((c) => JSON.parse(String(c.body ?? '{}')));
const baseRoutes = (detail: EstimateDetail, me: object = PLANNER) => ({
  '/api/toi': me,
  '/api/dau-thau/gia-du-thau/e1': detail,
  '/api/dau-thau/co-hoi/b1': OPPORTUNITY,
  '/api/dau-thau/co-hoi/b1/gia-du-thau': SIBLINGS,
  '/api/luong-duyet': { lanTrinh: [] },
  '/api/vat-tu': [{ id: 'm1', ma: 'XM', ten: 'Xi măng', donVi: 'tấn', nhom: null }, { id: 'm2', ma: 'THEP', ten: 'Thép', donVi: 'tấn', nhom: null }],
});

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
  window.location.hash = '';
});

describe('M17-4b: hàm thuần, đường dẫn', () => {
  it('số thập phân là chuỗi (không qua số thực): hao phí, khối lượng; chênh có dấu và tô màu', () => {
    expect(parseDecimalInput('1,5', 6, 'Hao phí')).toBe('1.5');
    expect(parseDecimalInput(' 0.000125 ', 6, 'Hao phí')).toBe('0.000125');
    expect(parseDecimalInput('007', 4, 'Khối lượng')).toBe('7');
    expect(() => parseDecimalInput('0.0000001', 6, 'Hao phí')).toThrow('Hao phí phải là số không âm, tối đa 6 chữ số lẻ.');
    expect(() => parseDecimalInput('-1', 4, 'Khối lượng')).toThrow(/Khối lượng phải là số không âm/);
    expect(formatDecimal('0.350000')).toBe('0,35');
    expect(formatDecimal('2.000000')).toBe('2');
    expect(signedMoney('7000000', formatMoney)).toBe('+7.000.000');
    expect(signedMoney('-500', formatMoney)).toBe('−500');
    expect([diffTone('7000000'), diffTone('-1'), diffTone('0')]).toEqual(['cho', 'dat', null]);
  });

  it('dựng nội dung gửi: thay phân tích một dòng giữ nguyên dòng khác; thành phần theo bảng giá không gửi đơn giá; thêm, bỏ dòng', () => {
    const changed = linesPayload(LINES, { lineId: 'l2', costs: [costOfDraft({ ...EMPTY_COST_DRAFT, loai: 'VAT_LIEU', ma: 'THEP', ten: 'Thép', vatTuId: 'm2', haoPhi: '1,02', donGia: '18.500.000' }, 0)] });
    expect(changed.dong[0]!.phanTich).toEqual([
      { loai: 'VAT_LIEU', ma: 'XM', ten: 'Xi măng', vatTuId: 'm1', haoPhi: '0.350000', donGia: null, nguon: 'BANG_GIA_PHUONG_AN', maNguon: null },
      { loai: 'NHAN_CONG', ma: 'NC3', ten: 'Nhân công bậc 3', vatTuId: null, haoPhi: '1.500000', donGia: '480000', nguon: 'NHAP_TAY', maNguon: null },
    ]);
    expect(changed.dong[1]).toEqual({ ma: '1.2', noiDung: 'Cốt thép móng', donVi: 'tấn', khoiLuong: '5.5000', hangMuc: 'Móng', phanTich: [{ loai: 'VAT_LIEU', ma: 'THEP', ten: 'Thép', vatTuId: 'm2', haoPhi: '1.02', donGia: '18500000', nguon: 'NHAP_TAY', maNguon: null }] });
    expect(linesPayload(LINES, { removedId: 'l1' }).dong.map((d) => d.ma)).toEqual(['1.2']);
    expect(linesPayload(LINES, { added: { ma: ' 1.3 ', noiDung: 'Ván khuôn', donVi: 'm2', khoiLuong: '40', hangMuc: '' } }).dong[2]).toEqual({ ma: '1.3', noiDung: 'Ván khuôn', donVi: 'm2', khoiLuong: '40', hangMuc: null, phanTich: [] });
    expect(() => linesPayload(LINES, { added: { ma: '1.1', noiDung: 'x', donVi: 'm', khoiLuong: '1', hangMuc: null } })).toThrow('Mã dòng "1.1" đã có.');
    expect(() => costOfDraft({ ...EMPTY_COST_DRAFT, ma: 'X', ten: 'X', haoPhi: '1' }, 2)).toThrow('Thành phần 3: phải có đơn giá (hoặc chọn nguồn "Bảng giá phương án").');
    expect(costOfDraft({ ...EMPTY_COST_DRAFT, ma: 'X', ten: 'X', haoPhi: '1', nguon: 'BANG_GIA_PHUONG_AN', donGia: '999' }, 0).donGia).toBeNull();
  });

  it('"dùng số này" ghi nguồn; bảng giá báo trùng; nút theo trạng thái; đường dẫn #/dau-thau/gia-du-thau/<mã>', () => {
    const d = applyReference(draftOf(LINES[0]!.phanTich![0]!), { nguon: 'GIA_MUA_GAN_NHAT', maNguon: 'DON_MUA:DM-01:pl1', donGia: '1450000' });
    expect(d).toMatchObject({ nguon: 'GIA_MUA_GAN_NHAT', maNguon: 'DON_MUA:DM-01:pl1', donGia: '1450000', haoPhi: '0,35' });
    expect(costOfDraft(d, 0)).toMatchObject({ haoPhi: '0.35', donGia: '1450000', nguon: 'GIA_MUA_GAN_NHAT', maNguon: 'DON_MUA:DM-01:pl1', vatTuId: 'm1' });
    expect(pricesPayload([{ loai: 'VAT_LIEU', ma: ' XM ', ten: 'Xi măng', donVi: '', donGia: '1.600.000' }])).toEqual({ bangGia: [{ loai: 'VAT_LIEU', ma: 'XM', ten: 'Xi măng', donVi: null, donGia: '1600000' }] });
    expect(() => pricesPayload([{ loai: 'MAY', ma: 'MX', ten: 'Máy xúc', donVi: 'ca', donGia: '1' }, { loai: 'MAY', ma: 'MX', ten: 'Máy xúc 2', donVi: 'ca', donGia: '2' }])).toThrow('Bảng giá có mục trùng: Máy mã MX.');
    const can = { sua: true, xemGia: true };
    expect(estimateActions('NHAP', can, true)).toMatchObject({ sua: true, trinh: true, phienBanMoi: false, rutLai: false });
    expect(estimateActions('DA_DUYET', can, true)).toMatchObject({ sua: false, phienBanMoi: true });
    expect(estimateActions('DA_DUYET', can, false).phienBanMoi).toBe(false);
    expect(estimateActions('CHO_DUYET', can, true)).toMatchObject({ rutLai: true, duyet: true, sua: false });
    expect(estimateActions('NHAP', { sua: false, xemGia: false }, true)).toMatchObject({ sua: false, xuat: false, soSanh: false });
    expect(parseRoute('#/dau-thau/gia-du-thau/e1')).toEqual({ page: 'gia-du-thau', id: 'e1' });
    expect(parseRoute('#/dau-thau/co-hoi/b1')).toEqual({ page: 'co-hoi-du-thau', id: 'b1' });
    expect(MENU.flatMap((g) => g.items).find((i) => i.id === 'dau-thau')!.pages).toContain('gia-du-thau');
  });
});

describe('M17-4b: màn hình giá dự thầu', () => {
  it('bảng dòng có đơn giá, thành tiền; ngăn phân tích; tham khảo giá mua gần nhất, "dùng số này" rồi lưu ghi nguồn', async () => {
    const { calls } = mockServer({
      ...baseRoutes(estimate()),
      '/api/dau-thau/gia-du-thau-tham-khao': (_init: RequestInit | undefined, url: string) => ({
        body: url.includes('vatTuId=m1')
          ? { thucTe: { coSoLieu: false, thongBao: 'Chưa có số liệu thực tế', ghiNhac: 'Nên dùng hao phí thực tế × giá hiện tại.', bo: [] }, giaMuaGanNhat: { duocXem: true, thongBao: null, vatTu: { ma: 'XM', ten: 'Xi măng', donVi: 'tấn' }, dong: [{ donMuaId: 'po1', soDon: 'DM-01', ngay: '2026-11-20', nhaCungCap: 'Nhà cung cấp giả lập', donGia: '1450000', donVi: 'tấn', dungSoNay: { nguon: 'GIA_MUA_GAN_NHAT', maNguon: 'DON_MUA:DM-01:pl1', donGia: '1450000' } }] } }
          : { thucTe: { coSoLieu: false, thongBao: 'Chưa có số liệu thực tế', ghiNhac: '', bo: [] }, giaMuaGanNhat: null },
      }),
      'PUT /api/dau-thau/gia-du-thau/e1/dong': () => ({ body: estimate() }),
    });
    render(<BidEstimatePage id="e1" />);
    const table = await screen.findByRole('table', { name: 'Dòng giá dự thầu' });
    expect(within(table).getByText('125.000.000')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /Giá dự thầu CH-01 — phương án A, phiên bản 1/ })).toBeInTheDocument();
    expect(screen.getByText(/không phải cấu trúc dự toán xây dựng của nhà nước/)).toBeInTheDocument();
    expect(screen.getAllByText('141.250.000', { selector: '.ui-so-lieu-gia-tri' })).toHaveLength(2); // tổng trước thuế = tổng giá khi không tính thuế
    fireEvent.click(within(table).getByRole('button', { name: 'Phân tích đơn giá dòng 1.1' }));
    const panel = await screen.findByRole('list', { name: 'Thành phần của dòng 1.1' });
    expect(within(panel).getByText('1.500.000 đồng (bảng giá)')).toBeInTheDocument();
    fireEvent.click(within(panel).getAllByRole('button', { name: 'Tham khảo' })[0]!);
    const ref = await screen.findByRole('region', { name: 'Tham khảo' });
    expect(within(ref).getByText(/chưa có số liệu thực tế/)).toBeInTheDocument();
    fireEvent.click(await within(ref).findByRole('button', { name: 'Dùng số này' }));
    expect(within(panel).getByLabelText('Đơn giá 1 (đồng)')).toHaveValue('1450000');
    expect(within(panel).getByText('Nguồn: Giá mua gần nhất · DON_MUA:DM-01:pl1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu phân tích' }));
    await waitFor(() => expect(body(calls, 'PUT', '/api/dau-thau/gia-du-thau/e1/dong')).toHaveLength(1));
    const [sent] = body(calls, 'PUT', '/api/dau-thau/gia-du-thau/e1/dong');
    expect(sent.dong[0].phanTich[0]).toEqual({ loai: 'VAT_LIEU', ma: 'XM', ten: 'Xi măng', vatTuId: 'm1', haoPhi: '0.35', donGia: '1450000', nguon: 'GIA_MUA_GAN_NHAT', maNguon: 'DON_MUA:DM-01:pl1' });
    expect(sent.dong[1].ma).toBe('1.2');
  });

  it('so sánh phương án: chọn B, tô chênh, dòng chỉ có ở B, xuất phần chênh', async () => {
    const { calls } = mockServer({ ...baseRoutes(estimate()), '/api/dau-thau/co-hoi/b1/so-sanh-gia': COMPARISON, '/api/dau-thau/co-hoi/b1/so-sanh-gia/xuat-excel': { ok: true } });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:gia-lap'), revokeObjectURL: vi.fn() }));
    render(<BidEstimatePage id="e1" />);
    await screen.findByRole('table', { name: 'Dòng giá dự thầu' });
    const select = await screen.findByLabelText('So với');
    await within(select).findByRole('option', { name: /Phương án B, phiên bản 1/ });
    fireEvent.change(select, { target: { value: 'e2' } });
    const lines = await screen.findByRole('table', { name: 'Phần chênh tới dòng' });
    expect(calls.some((c) => c.url === '/api/dau-thau/co-hoi/b1/so-sanh-gia?a=e1&b=e2')).toBe(true);
    expect(within(lines).getByText('+7.000.000')).toHaveClass('ui-nhan-cho');
    expect(within(lines).getByText('chỉ có ở B')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'So sánh theo tổng' })).getAllByText('+7.910.000')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Xuất phần chênh' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/dau-thau/co-hoi/b1/so-sanh-gia/xuat-excel?a=e1&b=e2')).toBe(true));
  });

  it('bảng giá phương án: sửa đơn giá một chỗ gửi cả bảng; tỷ lệ nhập theo phần trăm gửi phần vạn', async () => {
    const { calls } = mockServer({ ...baseRoutes(estimate()), 'PUT /api/dau-thau/gia-du-thau/e1/bang-gia': () => ({ body: estimate() }), 'PUT /api/dau-thau/gia-du-thau/e1': () => ({ body: estimate() }) });
    render(<BidEstimatePage id="e1" />);
    await screen.findByRole('table', { name: 'Bảng giá phương án' });
    fireEvent.click(screen.getByRole('button', { name: 'Sửa bảng giá' }));
    fireEvent.change(screen.getByLabelText('Đơn giá bảng 1 (đồng)'), { target: { value: '1.650.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bảng giá' }));
    await waitFor(() => expect(body(calls, 'PUT', '/api/dau-thau/gia-du-thau/e1/bang-gia')).toEqual([{ bangGia: [{ loai: 'VAT_LIEU', ma: 'XM', ten: 'Xi măng', donVi: 'tấn', donGia: '1650000' }] }]));
    fireEvent.click(screen.getByRole('button', { name: 'Sửa tỷ lệ' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Chi phí chung (%)')).toHaveValue('5');
    fireEvent.change(within(dialog).getByLabelText('Lợi nhuận (%)'), { target: { value: '7,5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(body(calls, 'PUT', '/api/dau-thau/gia-du-thau/e1')).toEqual([{ tyLeChiPhiChung: 500, tyLeDuPhong: 200, tyLeLoiNhuan: 750, tinhThue: false, thueSuat: null, ghiChu: null }]));
  });

  it('nhập BOQ mời thầu: đọc thử trước, báo dòng cũ bị bỏ, đồng ý mới nhận', async () => {
    const preview = { tep: 'boq.xlsx', phanMem: { ma: 'chung', ten: 'Mẫu chung' }, trangTinh: 'BOQ', dongTieuDe: 3, dong: [{ ma: '1.1', noiDung: 'Bê tông móng', donVi: 'm3', khoiLuong: '120', hangMuc: 'Móng' }], loi: [], giuPhanTich: 1, dongMoi: 0, dongBo: ['1.2'] };
    const { calls } = mockServer({ ...baseRoutes(estimate()), 'POST /api/dau-thau/gia-du-thau/e1/nhap-excel': (init: RequestInit | undefined) => ({ status: 201, body: (init?.body as FormData).get('docThu') === 'true' ? preview : { ...preview, daNhan: 1 } }) });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BidEstimatePage id="e1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nhập BOQ mời thầu' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Tệp BOQ mời thầu'), { target: { files: [new File(['x'], 'boq.xlsx')] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đọc thử' }));
    expect(await within(dialog).findByText('Đọc thử: 1 dòng')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Nhận 1 dòng' }));
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/dau-thau/gia-du-thau/e1/nhap-excel').map((c) => (c.body as FormData).get('docThu'))).toEqual(['true', 'false']));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('bỏ 1 dòng cũ không có trong tệp (1.2)'));
  });

  it('che giá (M17 số 7): người chỉ có DAU_THAU_XEM thấy dòng, không có cột đơn giá, phân tích, bảng giá, so sánh, nút sửa', async () => {
    const hidden = estimate({ tong: null, bangGia: null, tyLeChiPhiChung: null, tyLeDuPhong: null, tyLeLoiNhuan: null, dong: LINES.map((l) => ({ ...l, donGia: null, thanhTien: null, phanTich: null })) });
    mockServer(baseRoutes(hidden, VIEWER));
    render(<BidEstimatePage id="e1" />);
    const table = await screen.findByRole('table', { name: 'Dòng giá dự thầu' });
    expect(within(table).getByText('Bê tông móng')).toBeInTheDocument();
    expect(within(table).queryByText('Đơn giá (đồng)')).toBeNull();
    expect(screen.getByText(/không có quyền xem đơn giá, phân tích/)).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Bảng giá phương án' })).toBeNull();
    expect(screen.queryByText('So sánh phương án')).toBeNull();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Trình duyệt giá' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Xuất Excel' })).toBeNull();
  });

  it('đã duyệt: không sửa được, có nút phiên bản mới mở phiên bản vừa tạo; chờ duyệt có khung duyệt và rút lại', async () => {
    const { calls } = mockServer({ ...baseRoutes(estimate({ trangThai: 'DA_DUYET' })), 'POST /api/dau-thau/gia-du-thau/e1/phien-ban-moi': () => ({ status: 201, body: estimate({ id: 'e3', phienBan: 2 }) }) });
    const { unmount } = render(<BidEstimatePage id="e1" />);
    await screen.findByRole('table', { name: 'Dòng giá dự thầu' });
    expect(screen.queryByRole('button', { name: 'Sửa bảng giá' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nhập BOQ mời thầu' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /Phiên bản mới/ }));
    await waitFor(() => expect(window.location.hash).toBe('#/dau-thau/gia-du-thau/e3'));
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/dau-thau/gia-du-thau/e1/phien-ban-moi')).toBe(true);
    unmount();
    mockServer({ ...baseRoutes(estimate({ trangThai: 'CHO_DUYET' })), 'POST /api/dau-thau/gia-du-thau/e1/rut-lai': () => ({ status: 201, body: estimate() }) });
    render(<BidEstimatePage id="e1" />);
    expect(await screen.findByRole('button', { name: 'Duyệt giá' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Rút lại/ })).toBeInTheDocument();
  });
});
