// M21-11b (docs/54 mục 3.6, 3.8, 6.4, 6.5; kiểm thử M21 số 15 — phần giao diện): tổng quan lãnh đạo có cột sản lượng tháng / kế hoạch,
// lãi gộp lũy kế (số bị che hiện "không được xem", không hiện 0) và khối "Sản lượng công ty năm" chỉ khi máy chủ trả; thẻ "Sản lượng"
// trong Quản trị sửa cấu hình `sanLuong` và hao hụt cho phép. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleAdminTabs } from '../../app/web/src/admin/model';
import {
  bpToPercentText, emptyAllowanceForm, percentTextToBp, toAllowancePayload, toOutputConfigForm, toOutputConfigPayload, type OutputConfig,
} from '../../app/web/src/admin/output-config';
import { completionTone, isNegativeMoney, type OverviewOutput } from '../../app/web/src/overview/output';
import { AdminPage } from '../../app/web/src/pages/AdminPage';
import { OverviewOutputPanel } from '../../app/web/src/pages/OverviewOutput';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const CONFIG: OutputConfig = {
  coSoDoanhThu: 'NGHIEM_THU', thuocDoHoanThanhKeHoach: 'NHAT_KY', gioTinhGiaThanhNgay: '20:00', tinhLaiKhiCoSuKien: true, nguongLechVangPhanVan: 1000, nguongLechDoPhanVan: 2000,
  soNgayLechLienTiepBao: 1, khoiLuongToiThieuPhanVan: 500, ngayNhacSanLuongThang: 20, nguongSanLuongThangPhanVan: 5000, tySuatLaiGopToiThieuPhanVan: null, tamNhinHuyDongThang: 3,
  soTuanChiaTuanHuyDong: 4, gioChayMayBinhQuanNgay: 8,
};
const ADMIN = { id: 'u-qt', hoTen: 'Quản trị giả lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['SAN_LUONG_CAU_HINH'] }], quyenCapRieng: [] };
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;

const OUTPUT: OverviewOutput = {
  ngay: '2026-12-03', nam: 2026, thang: 12, nhanThuocDo: 'theo nhật ký đã xác nhận',
  duAn: [
    { duAnId: 'p1', ma: 'DA-GL-01', ten: 'Cầu vượt giả lập', sanLuongThang: '1200000000', keHoachThang: '2000000000', hoanThanhThangPhanVan: 6000, laiGopLuyKe: '-350000000', tySuatLaiGopLuyKePhanVan: -500 },
    { duAnId: 'p2', ma: 'DA-GL-02', ten: 'Đường nối giả lập', sanLuongThang: null, keHoachThang: null, hoanThanhThangPhanVan: null, laiGopLuyKe: null, tySuatLaiGopLuyKePhanVan: null },
  ],
  congTyNam: { mucTieu: null, keHoach: '24000000000', thucHien: '18000000000', hoanThanhPhanVan: 7500, soDuAn: 1 },
  ghiChu: ['Lãi gộp lũy kế từ đầu dự án là số quản trị, không phải số kế toán.'],
};

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M21-11b: hàm thuần', () => {
  it('% ↔ phần vạn bằng phép tính trên chuỗi (cho phép 0 và số âm); cấu hình gửi đi đúng dạng; lỗi tiếng Việt', () => {
    expect([bpToPercentText(1000), bpToPercentText(1250), bpToPercentText(-305), bpToPercentText(null), bpToPercentText(0)]).toEqual(['10', '12,5', '-3,05', '', '0']);
    expect([percentTextToBp('12,5'), percentTextToBp('-3.05'), percentTextToBp('0'), percentTextToBp('1,234'), percentTextToBp('abc')]).toEqual([1250, -305, 0, null, null]);
    const form = toOutputConfigForm(CONFIG);
    expect(form.tySuatLaiGopToiThieu).toBe('');
    expect(toOutputConfigPayload(form)).toEqual({ payload: CONFIG, errors: [] });
    expect(toOutputConfigPayload({ ...form, tySuatLaiGopToiThieu: '8,5' }).payload!.tySuatLaiGopToiThieuPhanVan).toBe(850);
    expect(toOutputConfigPayload({ ...form, nguongLechVang: '30', nguongLechDo: '20' }).errors).toEqual(['Ngưỡng lệch đỏ không được thấp hơn ngưỡng lệch vàng.']);
    const bad = toOutputConfigPayload({ ...form, gioTinhGiaThanhNgay: '25:00', ngayNhacSanLuongThang: '31' });
    expect(bad.payload).toBeNull();
    expect(bad.errors).toEqual(['Giờ tính giá thành ngày phải theo dạng HH:MM (00:00 đến 23:59).', 'Ngày nhắc sản lượng tháng: nhập số nguyên từ 1 đến 28.']);
  });

  it('hao hụt cho phép: chọn đúng một trong vật tư hoặc nhóm; tỷ lệ 0–100%', () => {
    const f = emptyAllowanceForm('2026-12-03');
    expect(toAllowancePayload(f).errors).toEqual(['Nhập nhóm vật tư (đúng như ở danh mục vật tư).', 'Tỷ lệ hao hụt cho phép: nhập số % từ 0 đến 100 (tối đa 2 chữ số lẻ).']);
    expect(toAllowancePayload({ ...f, nhomVatTu: 'Thép', tyLe: '1,5' }).payload).toEqual({ nhomVatTu: 'Thép', tyLeChoPhepPhanVan: 150, dinhMucDaGomHaoHut: true, hieuLucTu: '2026-12-03', ghiChu: null });
    expect(toAllowancePayload({ ...f, theo: 'VAT_TU', vatTuId: 'm1', tyLe: '2' }).payload).toMatchObject({ vatTuId: 'm1', tyLeChoPhepPhanVan: 200 });
    expect(toAllowancePayload({ ...f, nhomVatTu: 'Thép', tyLe: '101' }).payload).toBeNull();
  });

  it('màu % hoàn thành và lãi âm; thẻ Sản lượng chỉ với SAN_LUONG_CAU_HINH toàn công ty', () => {
    expect([completionTone(null), completionTone(4999), completionTone(8999), completionTone(9000)]).toEqual([undefined, 'loi', 'cho', 'dat']);
    expect([isNegativeMoney('-1'), isNegativeMoney('0'), isNegativeMoney(null)]).toEqual([true, false, false]);
    expect(visibleAdminTabs(ADMIN)).toEqual(['san-luong']);
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['SAN_LUONG_CAU_HINH'] }] })).toEqual([]);
    expect(parseRoute('#/quan-tri/san-luong')).toEqual({ page: 'quan-tri', tab: 'san-luong' });
  });
});

describe('M21-11b: tổng quan lãnh đạo — sản lượng và lãi gộp', () => {
  it('M21 số 15: bảng theo dự án, số bị che hiện "không được xem"; khối sản lượng công ty năm', async () => {
    const s = mockServer({ '/api/tong-quan/san-luong': OUTPUT });
    render(<OverviewOutputPanel phase="" />);
    const table = await screen.findByRole('table', { name: 'Sản lượng và lãi gộp theo từng dự án' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(within(rows[0]).getByRole('link', { name: '1.200.000.000' })).toHaveAttribute('href', '#/du-an/p1/san-luong');
    expect(within(rows[0]).getByText('60%')).toBeTruthy();
    expect(within(rows[0]).getByRole('link', { name: '-350.000.000' })).toHaveAttribute('href', '#/du-an/p1/hieu-qua');
    expect(within(rows[1]).getAllByText('không được xem')).toHaveLength(3);
    expect(within(rows[1]).getByText('chưa có kế hoạch')).toBeTruthy();
    expect(within(rows[1]).queryByText('0')).toBeNull();
    expect(screen.getByText('Sản lượng công ty năm 2026')).toBeTruthy();
    expect(screen.getByText('ban giám đốc chưa duyệt mục tiêu năm')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    expect(s.calls[0]!.url).toBe('/api/tong-quan/san-luong');
  });

  it('không phải vai trò toàn công ty: không có khối công ty; giai đoạn gửi theo truy vấn; lỗi tải thì ẩn phần này', async () => {
    const s = mockServer({ '/api/tong-quan/san-luong': { ...OUTPUT, congTyNam: null } });
    const { unmount } = render(<OverviewOutputPanel phase="THI_CONG" />);
    await screen.findByRole('table', { name: 'Sản lượng và lãi gộp theo từng dự án' });
    expect(screen.queryByText(/Sản lượng công ty năm/)).toBeNull();
    expect(s.calls[0]!.url).toBe('/api/tong-quan/san-luong?giaiDoan=THI_CONG');
    unmount();
    mockServer({});
    render(<OverviewOutputPanel phase="" />);
    await waitFor(() => expect(screen.queryByRole('table')).toBeNull());
    expect(screen.queryByText(/Không tìm thấy/)).toBeNull();
  });
});

describe('M21-11b: Quản trị — thẻ Sản lượng', () => {
  const ALLOW = [{ id: 'a1', vatTuId: null, maVatTu: null, vatTu: null, nhomVatTu: 'Thép', tyLeChoPhepPhanVan: 150, dinhMucDaGomHaoHut: true, hieuLucTu: '2026-01-01', ghiChu: null }];
  const MATERIALS = [{ id: 'm1', ma: 'XM-01', ten: 'Xi măng giả lập', donVi: 'tấn', nhom: 'Xi măng' }, { id: 'm2', ma: 'TH-01', ten: 'Thép giả lập', donVi: 'tấn', nhom: 'Thép' }];

  it('sửa cấu hình sanLuong: tỷ lệ nhập %, gửi phần vạn; lỗi kiểm nhanh không gửi', async () => {
    const s = mockServer({ '/api/toi': ADMIN, '/api/cau-hinh-san-luong': CONFIG, 'PUT /api/cau-hinh-san-luong': CONFIG, '/api/hao-hut-cho-phep': ALLOW });
    render(<AdminPage tab="san-luong" />);
    const rate = await screen.findByLabelText(/Tỷ suất lãi gộp tối thiểu/);
    fireEvent.change(rate, { target: { value: '8,5' } });
    fireEvent.change(screen.getByLabelText(/Ngưỡng lệch đỏ/), { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText(/Cơ sở doanh thu/), { target: { value: 'THANH_TOAN_CHOT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình sản lượng' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(jsonOf(s.calls.find((c) => c.method === 'PUT')!.body)).toEqual({ ...CONFIG, tySuatLaiGopToiThieuPhanVan: 850, nguongLechDoPhanVan: 2500, coSoDoanhThu: 'THANH_TOAN_CHOT' });
    expect(await screen.findByText('Đã lưu cấu hình sản lượng.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Giờ tính giá thành ngày/), { target: { value: '8h' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình sản lượng' }));
    expect(await screen.findByText(/Giờ tính giá thành ngày phải theo dạng HH:MM/)).toBeTruthy();
    expect(s.calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
  });

  it('hao hụt cho phép: danh sách, thêm theo nhóm vật tư (chọn từ danh mục), xóa', async () => {
    const s = mockServer({ '/api/toi': ADMIN, '/api/cau-hinh-san-luong': CONFIG, '/api/hao-hut-cho-phep': ALLOW, '/api/vat-tu': MATERIALS, 'POST /api/hao-hut-cho-phep': { id: 'a2' }, 'DELETE /api/hao-hut-cho-phep/a1': { ok: true } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<AdminPage tab="san-luong" />);
    const table = await screen.findByRole('table', { name: 'Hao hụt vật tư cho phép' });
    expect(within(table).getByText('Nhóm: Thép')).toBeTruthy();
    expect(within(table).getByText('1,5%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Thêm hao hụt cho phép/ }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Xi măng' })).toBeTruthy());
    fireEvent.change(within(dialog).getByLabelText(/Nhóm vật tư/), { target: { value: 'Xi măng' } });
    fireEvent.change(within(dialog).getByLabelText(/Tỷ lệ hao hụt cho phép/), { target: { value: '2' } });
    fireEvent.change(within(dialog).getByLabelText(/Hiệu lực từ/), { target: { value: '2026-12-01' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST')).toBe(true));
    expect(jsonOf(s.calls.find((c) => c.method === 'POST')!.body)).toEqual({ nhomVatTu: 'Xi măng', tyLeChoPhepPhanVan: 200, dinhMucDaGomHaoHut: true, hieuLucTu: '2026-12-01', ghiChu: null });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(within(await screen.findByRole('table', { name: 'Hao hụt vật tư cho phép' })).getByRole('button', { name: 'Xóa' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'DELETE' && c.url === '/api/hao-hut-cho-phep/a1')).toBe(true));
  });
});
