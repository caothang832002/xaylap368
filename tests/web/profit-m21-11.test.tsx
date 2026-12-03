// M21-11 (docs/54 mục 6.2, 4.3, 4.10; kiểm thử M21 số 6, 7, 15 phần giao diện; PL-64 CHUA-DOI-CHIEU): màn hình Hiệu quả — danh sách dự án,
// một dự án (nhãn "Số quản trị, không phải số kế toán", bảng tháng, chốt và hủy chốt có lý do, xuất Excel), cấu hình thuế của hợp đồng
// (không có thuế suất mặc định), menu chỉ hiện với HIEU_QUA_XEM. Mọi số do máy chủ trả; null → "không được xem". Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { closableMonths, parseVatPercent, profitTone, rateText, vatPercentText, type ProfitList, type ProfitMonth, type ProfitReport } from '../../app/web/src/output/profit-model';
import { ProfitListPage, ProfitProjectPage } from '../../app/web/src/pages/ProfitPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const CHIEF_ACC = { id: 'u-ktt', hoTen: 'Kế toán trưởng giả lập', vaiTro: [{ vaiTro: 'KE_TOAN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'HIEU_QUA_XEM', 'HIEU_QUA_CHOT'] }], quyenCapRieng: [] };
const PM = { id: 'u-gdda', hoTen: 'Giám đốc dự án giả lập', vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['DU_AN_XEM', 'HIEU_QUA_XEM'] }], quyenCapRieng: [] };
const CHIEF = { id: 'u-cht', hoTen: 'Chỉ huy trưởng giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'SAN_LUONG_XEM'] }], quyenCapRieng: [] };

const month = (thang: number, o: Partial<ProfitMonth> = {}): ProfitMonth => ({
  thang, sanLuongNhatKy: '0', doanhThu: '0', chuaTachThue: false, chiPhi: '0', chiPhiTheoKhoanMuc: [], laiGop: null, tySuatLaiGopPhanVan: null,
  duLieuChiPhi: { du: false, nhan: 'chưa đủ dữ liệu chi phí', khoanMucThieu: [] }, chot: null, ...o,
});

const report = (o: Partial<ProfitReport> = {}): ProfitReport => ({
  nam: 2026, nhan: 'Số quản trị, không phải số kế toán', coSoDoanhThu: 'NGHIEM_THU', nhanCoSoDoanhThu: 'Doanh thu theo nghiệm thu, phần của 368',
  duocXemSoTien: true, duocXemChiPhi: true,
  thang: [
    month(1),
    month(2),
    month(3, {
      sanLuongNhatKy: '3000000', doanhThu: '10000001', chuaTachThue: true, chiPhi: '5000000',
      chiPhiTheoKhoanMuc: [{ khoanMucId: 'k1', ma: 'NC', ten: 'Nhân công', soTien: '2000000' }, { khoanMucId: 'k2', ma: 'VL', ten: 'Vật liệu', soTien: '3000000' }],
      laiGop: '5000001', tySuatLaiGopPhanVan: 5000, duLieuChiPhi: { du: true, nhan: null, khoanMucThieu: [] },
      chot: { trangThai: 'DA_CHOT', luc: '2026-04-05T03:00:00.000Z', coSoDoanhThu: 'NGHIEM_THU', lyDoHuy: null, lucHuy: null, soGocDaDoi: true },
    }),
    month(4, { chiPhi: '1000000', laiGop: null }),
    ...[5, 6, 7, 8, 9, 10, 11, 12].map((m) => month(m)),
  ],
  luyKeNam: { sanLuongNhatKy: '3000000', doanhThu: '10000001', chiPhi: '6000000', laiGop: '4000001', tySuatLaiGopPhanVan: 4000, chuaTachThue: true },
  luyKeTuDauDuAn: { denThang: '2026-04', doanhThu: '10000001', chiPhi: '6000000', laiGop: '4000001', tySuatLaiGopPhanVan: 4000, chuaTachThue: true },
  bangHangMuc: { thang: null, dong: [{ hangMucId: 'w1', ma: 'HM-1', ten: 'Mố cầu giả lập', doanhThu: '6000000', chiPhi: '3500000', laiGop: '2500000', tySuatLaiGopPhanVan: 4167 }, { hangMucId: null, ma: null, ten: 'Chung toàn dự án', doanhThu: '4000001', chiPhi: '2500000', laiGop: '1500001', tySuatLaiGopPhanVan: 3750 }] },
  duBaoCuoi: {
    ngay: '2026-12-03', doanhThuDuKien: '1000000000', chuaTachThue: true,
    theoDuToanNoiBo: { chiPhiDuKien: '70000000', laiDuKien: '930000000', phienBanDuToan: 0 },
    theoDuBaoM12: { chiPhiDuKien: '80000000', laiDuKien: '920000000' },
    cachTinh: 'Cách tính giả lập.',
  },
  canhBao: [],
  ghiChu: ['Số quản trị, không phải số kế toán (PL-64, chưa đối chiếu với sổ kế toán).'],
  ...o,
});

const hidden = (): ProfitReport => {
  const r = report({ duocXemSoTien: false, duocXemChiPhi: false, duBaoCuoi: null });
  r.thang = r.thang.map((m) => ({ ...m, doanhThu: null, chiPhi: null, chiPhiTheoKhoanMuc: null, laiGop: null, tySuatLaiGopPhanVan: null, duLieuChiPhi: null, chot: null }));
  r.luyKeNam = { sanLuongNhatKy: '3000000', doanhThu: null, chiPhi: null, laiGop: null, tySuatLaiGopPhanVan: null, chuaTachThue: true };
  r.luyKeTuDauDuAn = { denThang: '2026-04', doanhThu: null, chiPhi: null, laiGop: null, tySuatLaiGopPhanVan: null };
  return r;
};

const list: ProfitList = {
  nam: 2026, nhan: 'Số quản trị, không phải số kế toán',
  duAn: [
    { duAnId: 'p1', ma: 'DA-GL-01', ten: 'Dự án giả lập 1', denThang: '2026-04', doanhThu: '10000001', chiPhi: '6000000', laiGop: '4000001', tySuatLaiGopPhanVan: 4000, chuaTachThue: true, duocXemChiPhi: true, duBaoLaiCuoi: { theoDuToanNoiBo: '930000000', theoDuBaoM12: '920000000' }, chotGanNhat: { thang: '2026-03', trangThai: 'DA_CHOT' }, soCanhBao: 0 },
    { duAnId: 'p2', ma: 'DA-GL-02', ten: 'Dự án giả lập 2', denThang: '2026-05', doanhThu: '1000000', chiPhi: '3000000', laiGop: '-2000000', tySuatLaiGopPhanVan: -20000, chuaTachThue: false, duocXemChiPhi: true, duBaoLaiCuoi: { theoDuToanNoiBo: null, theoDuBaoM12: '-5000000' }, chotGanNhat: null, soCanhBao: 1 },
  ],
  tong: { doanhThu: '11000001', chiPhi: '9000000', laiGop: '2000001', tySuatLaiGopPhanVan: 1818 },
};

const vat = { hopDongId: 'c1', donGiaGomThue: null, thueSuatPhanVan: null, apDung: { donGiaGomThue: true, theoKyThanhToan: true, thueSuatPhanVan: null }, nhan: 'Chưa nhập thuế suất: doanh thu chưa tách thuế GTGT — không so được trực tiếp với chi phí trước thuế.', capNhatLuc: null };

const routes = (me: unknown, r: ProfitReport, extra: Record<string, unknown> = {}) => ({
  '/api/toi': me,
  '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập 1' },
  '/api/du-an/p1/hieu-qua': r,
  '/api/cau-hinh-san-luong': { tySuatLaiGopToiThieuPhanVan: null },
  '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }, { id: 'c2', number: 'HĐ-GT-01', direction: 'GIAO_THAU' }],
  '/api/hop-dong/c1/cau-hinh-thue-doanh-thu': vat,
  ...extra,
});

const bodyOf = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => {
  const c = calls.find((x) => x.method === method && x.url === url);
  return c ? JSON.parse(String(c.body)) : undefined;
};

beforeEach(() => {
  setToken('tok');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M21-11: hàm thuần', () => {
  it('tỷ suất phần vạn ra phần trăm đúng cả số âm; tô màu lãi âm đỏ, dưới ngưỡng vàng, ngưỡng trống không tô', () => {
    expect(rateText(5000)).toBe('50%');
    expect(rateText(4167)).toBe('41,67%');
    expect(rateText(-6667)).toBe('-66,67%');
    expect(rateText(-20000)).toBe('-200%');
    expect(rateText(null)).toBe('—');
    expect(profitTone('-1', 100, null)).toBe('loi');
    expect(profitTone('100', 500, 1000)).toBe('cho');
    expect(profitTone('100', 500, null)).toBeUndefined();
  });

  it('thuế suất nhập theo phần trăm → phần vạn; trống là chưa nhập (không có mặc định); sai dạng bị từ chối', () => {
    expect(parseVatPercent('10')).toBe(1000);
    expect(parseVatPercent('5,5')).toBe(550);
    expect(parseVatPercent('8.25')).toBe(825);
    expect(parseVatPercent('')).toBeNull();
    expect(parseVatPercent('abc')).toBeUndefined();
    expect(parseVatPercent('101')).toBeUndefined();
    expect(vatPercentText(550)).toBe('5,5');
    expect(vatPercentText(null)).toBe('');
  });

  it('chỉ chốt được tháng đã kết thúc', () => {
    expect(closableMonths(2026, new Date(2026, 11, 3))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(closableMonths(2025, new Date(2026, 0, 3))).toHaveLength(12);
    expect(closableMonths(2026, new Date(2026, 0, 3))).toEqual([]);
    expect(closableMonths(2027, new Date(2026, 5, 3))).toEqual([]);
  });

  it('đường dẫn và menu: mục Hiệu quả chỉ hiện với HIEU_QUA_XEM', () => {
    expect(parseRoute('hieu-qua')).toEqual({ page: 'hieu-qua' });
    expect(parseRoute('du-an/p1/hieu-qua')).toEqual({ page: 'hieu-qua-du-an', id: 'p1' });
    const has = (me: unknown) => visibleMenu(me as never).some((g) => g.items.some((i) => i.id === 'hieu-qua'));
    expect(has(PM)).toBe(true);
    expect(has(CHIEF)).toBe(false);
  });
});

describe('M21-11: danh sách dự án', () => {
  it('hiện doanh thu, chi phí, lãi, tỷ suất, dự báo lãi cuối, chốt gần nhất và dòng tổng; lãi âm có cảnh báo', async () => {
    mockServer({ '/api/toi': PM, '/api/hieu-qua': list, '/api/cau-hinh-san-luong': { tySuatLaiGopToiThieuPhanVan: null } });
    render(<ProfitListPage />);
    const table = await screen.findByRole('table', { name: 'Hiệu quả kinh doanh các dự án năm 2026' });
    expect(screen.getByText(/Số quản trị, không phải số kế toán/)).toBeTruthy();
    const link = within(table).getByRole('link', { name: 'DA-GL-01 — Dự án giả lập 1' });
    expect(link.getAttribute('href')).toBe('#/du-an/p1/hieu-qua');
    expect(within(table).getByText('10.000.001 *')).toBeTruthy();
    expect(within(table).getByText('-200%')).toBeTruthy();
    expect(within(table).getByText('Tháng 3/2026: Đã chốt')).toBeTruthy();
    expect(within(table).getByText('chưa có dự toán')).toBeTruthy();
    expect(within(table).getByText('1 cảnh báo')).toBeTruthy();
    expect(within(table).getByText('Tổng các dự án')).toBeTruthy();
    expect(within(table).getByText('11.000.001')).toBeTruthy();
  });

  it('máy chủ từ chối (không có quyền) thì hiện lỗi tiếng Việt', async () => {
    mockServer({ '/api/toi': CHIEF, '/api/hieu-qua': () => ({ status: 403, body: { message: 'Bạn không có quyền xem hiệu quả kinh doanh (cần quyền HIEU_QUA_XEM).' } }) });
    render(<ProfitListPage />);
    expect(await screen.findByText(/không có quyền xem hiệu quả kinh doanh/)).toBeTruthy();
  });
});

describe('M21-11: một dự án', () => {
  it('M21 số 6, 7: nhãn số quản trị, bảng tháng có chi phí theo khoản mục, tháng chưa đủ dữ liệu ghi rõ, bản chốt có chú thích số gốc đã đổi; dự báo hai cột', async () => {
    mockServer(routes(PM, report()));
    render(<ProfitProjectPage projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Hiệu quả kinh doanh theo tháng năm 2026' });
    expect(screen.getAllByText('Số quản trị, không phải số kế toán').length).toBeGreaterThan(0);
    expect(screen.getByText(/Doanh thu theo nghiệm thu, phần của 368/)).toBeTruthy();
    expect(within(table).getByText('NC 2.000.000 · VL 3.000.000')).toBeTruthy();
    expect(within(table).getByText('Đã chốt — số gốc đã đổi sau khi chốt')).toBeTruthy();
    expect(within(table).getAllByText('chưa đủ dữ liệu chi phí').length).toBeGreaterThan(0);
    expect(within(table).getByText('Cả năm')).toBeTruthy();
    expect(await screen.findByRole('table', { name: 'Hiệu quả theo hạng mục' })).toBeTruthy();
    expect(screen.getByText('Chung toàn dự án')).toBeTruthy();
    expect(screen.getByText(/Theo dự toán nội bộ \(phiên bản 0\)/)).toBeTruthy();
    expect(screen.getByText('Lãi dự kiến: 920.000.000')).toBeTruthy();
    // Giám đốc dự án không có HIEU_QUA_CHOT: không có nút chốt, hủy chốt, sửa cấu hình thuế.
    expect(screen.queryByRole('button', { name: /Chốt tháng/ })).toBeNull();
    expect(within(table).queryByRole('button', { name: 'Hủy chốt' })).toBeNull();
    expect(await screen.findByText(/Hợp đồng HĐ-GL-01/)).toBeTruthy();
    expect(screen.queryByText(/HĐ-GT-01/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sửa cấu hình thuế' })).toBeNull();
  });

  it('M21 số 15: người không được xem tiền thấy "không được xem", không có cấu hình thuế', async () => {
    mockServer(routes(CHIEF, hidden()));
    render(<ProfitProjectPage projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Hiệu quả kinh doanh theo tháng năm 2026' });
    expect(within(table).getAllByText('không được xem').length).toBeGreaterThan(10);
    expect(screen.getByText(/Bạn không được xem doanh thu, chi phí, lãi/)).toBeTruthy();
    expect(screen.queryByText('Cấu hình thuế của hợp đồng nhận thầu')).toBeNull();
  });

  it('M21 số 7: kế toán trưởng chốt tháng đã qua; hủy chốt bắt buộc lý do', async () => {
    const s = mockServer(routes(CHIEF_ACC, report(), {
      'POST /api/du-an/p1/hieu-qua/chot': { id: 's1', thang: '2026-04', trangThai: 'DA_CHOT' },
      'POST /api/du-an/p1/hieu-qua/huy-chot': { id: 's0', thang: '2026-03', trangThai: 'HUY_CHOT' },
    }));
    render(<ProfitProjectPage projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Hiệu quả kinh doanh theo tháng năm 2026' });
    fireEvent.click(screen.getByRole('button', { name: /Chốt tháng/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Tháng'), { target: { value: '4' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chốt tháng 4/2026' }));
    await waitFor(() => expect(bodyOf(s.calls, 'POST', '/api/du-an/p1/hieu-qua/chot')).toEqual({ thang: '2026-04' }));

    fireEvent.click(within(table).getByRole('button', { name: 'Hủy chốt' }));
    const cancel = await screen.findByRole('dialog');
    expect((within(cancel).getByRole('button', { name: 'Hủy chốt' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(cancel).getByLabelText(/Lý do hủy chốt/), { target: { value: 'abc' } });
    expect(within(cancel).getByText('Ghi lý do ít nhất 5 ký tự.')).toBeTruthy();
    fireEvent.change(within(cancel).getByLabelText(/Lý do hủy chốt/), { target: { value: 'Bổ sung bút toán giả lập' } });
    fireEvent.click(within(cancel).getByRole('button', { name: 'Hủy chốt' }));
    await waitFor(() => expect(bodyOf(s.calls, 'POST', '/api/du-an/p1/hieu-qua/huy-chot')).toEqual({ thang: '2026-03', lyDo: 'Bổ sung bút toán giả lập' }));
  });

  it('kế toán trưởng nhập cấu hình thuế: thuế suất theo phần trăm gửi phần vạn; để trống gửi null (không có mặc định)', async () => {
    const s = mockServer(routes(CHIEF_ACC, report(), { 'PUT /api/hop-dong/c1/cau-hinh-thue-doanh-thu': { ...vat, donGiaGomThue: true, thueSuatPhanVan: 1000 } }));
    render(<ProfitProjectPage projectId="p1" />);
    expect(await screen.findByText(/thuế suất chưa nhập/)).toBeTruthy();
    expect(screen.getByText(/Chưa nhập thuế suất: doanh thu chưa tách thuế GTGT/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sửa cấu hình thuế' }));
    const rate = screen.getByLabelText(/Thuế suất GTGT/) as HTMLInputElement;
    expect(rate.value).toBe('');
    fireEvent.change(rate, { target: { value: 'mười' } });
    expect(screen.getByText(/Thuế suất là số phần trăm/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Đơn giá hợp đồng'), { target: { value: 'true' } });
    fireEvent.change(rate, { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(bodyOf(s.calls, 'PUT', '/api/hop-dong/c1/cau-hinh-thue-doanh-thu')).toEqual({ donGiaGomThue: true, thueSuatPhanVan: 1000 }));
  });

  it('xuất Excel gọi đúng đường dẫn theo năm', async () => {
    const s = mockServer(routes(PM, report(), { '/api/du-an/p1/hieu-qua/xuat-excel': {} }));
    render(<ProfitProjectPage projectId="p1" />);
    await screen.findByRole('table', { name: 'Hiệu quả kinh doanh theo tháng năm 2026' });
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    fireEvent.click(screen.getByRole('button', { name: /Xuất Excel/ }));
    await waitFor(() => expect(s.calls.some((c) => c.url.startsWith('/api/du-an/p1/hieu-qua/xuat-excel?nam='))).toBe(true));
  });
});
