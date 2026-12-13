// M22-3 (docs/55 mục 6.1, 6.6; kiểm thử M22 số 1, 2, 4, 15 phần giao diện): màn hình Điều hành (ô số liệu, việc cần xử lý, nút Giao việc chỉ mở form
// điền sẵn, Đã xem, Ẩn đến ngày, dự báo tiến độ và chi phí theo quyền, xu hướng 8 tuần, điện thoại chỉ danh sách việc và hai số dự báo), bản tin sáng
// trong Nhắc hạn và Của tôi, bật/tắt nhận trong trang cá nhân. Mọi số do máy chủ trả; dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { MorningBriefCard, MorningBriefToggle } from '../../app/web/src/command/MorningBrief';
import {
  delayText, dueText, forecastDateText, levelChangeText, mondayOf, overrunText, schedulePath, trendSeries, weekStarts,
  type AttentionList, type AttentionView, type BriefContent, type ForecastView, type ScheduleRow, type TrendView,
} from '../../app/web/src/command/model';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { CommandCenterPage } from '../../app/web/src/pages/CommandCenterPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const DIRECTOR = { id: 'u-bgd', vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: ['DU_AN_XEM', 'DIEU_HANH_XEM', 'CHI_PHI_XEM'] }], quyenCapRieng: [] };
const CHIEF = { id: 'u-cht', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'DIEU_HANH_XEM'] }], quyenCapRieng: [] };
const ENGINEER = { id: 'u-kt', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }], quyenCapRieng: [] };
const SUPERVISOR = { id: 'u-tvgs', taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'TU_VAN_GIAM_SAT', duAnId: 'p1', quyen: ['DU_AN_XEM', 'DIEU_HANH_XEM'] }], quyenCapRieng: [] };

const item = (o: Partial<AttentionView> = {}): AttentionView => ({
  khoa: 'BAO_LANH:g1', loai: 'BAO_LANH', tenLoai: 'Bảo lãnh', nguonId: 'g1', khoaNhac: 'bl:g1', duAnId: 'p1', muc: 'DO',
  tieuDe: 'Bảo lãnh thực hiện BL-GL-01 sắp hết hạn', lyDo: 'Bảo lãnh hết hạn ngày 01/12/2026, đã quá 3 ngày.', hetHan: '2026-12-01', soNgayQuaHan: 3,
  soTien: '1500000000', deXuat: 'Giao phòng hợp đồng làm gia hạn', soCanhBao: 1, trangThai: null, daXem: false, daGiaoViec: null,
  giaoViec: { tieuDe: 'Giao phòng hợp đồng làm gia hạn: Bảo lãnh thực hiện BL-GL-01 sắp hết hạn', han: '2026-12-07', duAnId: 'p1', duongDan: 'cong-viec/giao?duAnId=p1&tieuDe=Gia+h%E1%BA%A1n&han=2026-12-07&dieuHanh=BAO_LANH%3Ag1' },
  ...o,
});

const attention = (o: Partial<AttentionList> = {}): AttentionList => ({
  ngay: '2026-12-04', quyTacXepHang: 'Đỏ trước vàng → loại có tiền, mốc hợp đồng trước → quá hạn lâu trước → tiền lớn trước.',
  tongHop: { tong: 2, do: 1, vang: 1, dangAn: 1, hienToiDa: 30 },
  viec: [
    item(),
    item({ khoa: 'NHAT_KY:d1', loai: 'NHAT_KY', tenLoai: 'Nhật ký', nguonId: 'd1', khoaNhac: 'nk:d1', muc: 'VANG', tieuDe: 'Nhật ký 02/12 chờ xác nhận', lyDo: 'Còn 1 ngày.', hetHan: '2026-12-05', soNgayQuaHan: 0, soTien: null, deXuat: 'Nhắc chỉ huy trưởng', daXem: true }),
  ],
  ...o,
});

const sched = (o: Partial<ScheduleRow> = {}): ScheduleRow => ({
  loai: 'CONG_VIEC', doiTuongId: 't1', banTienDoId: 's1', banTienDo: 'Tiến độ giả lập', ma: 'HM-1', ten: 'Đổ bê tông mố M1', loaiViec: 'CONG_VIEC', chaId: null, cap: 0,
  keHoachBatDau: '2026-11-01', keHoachKetThuc: '2026-12-10', duKienM12: '2026-12-15', trangThai: 'DU_BAO', ngayDuBao: '2026-12-28', treNgayLamViec: 15,
  mocHopDong: null, treMocHopDong: false, muc: 'DO',
  dauVao: { keHoach: '100', daXacNhan: '40', conLai: '60', khoiLuongGanDay: '20', soNgayHoatDong: 5, nangSuatNgay: '4', tuNgay: '2026-11-16', soNgayCanThem: 15, soViecKhongDuBao: null },
  ...o,
});

const forecast = (seesCost: boolean): ForecastView => ({
  ngay: '2026-12-04', nhan: 'Dự báo tham khảo, tính theo quy tắc',
  quyTac: { tienDo: 'Năng suất gần đây theo nhật ký đã xác nhận.', chiPhi: 'Số lớn hơn của M12 và đơn giá thực tế.', soNgayDonGia: 30 },
  nguong: { treDoNgayLamViec: 10, soNgayNangSuat: 14, vuotDoPhanVan: 500 },
  tongHop: { mocNguyCoTre: 1, tienDoDo: 1, tienDoVang: 0, chiPhiDo: seesCost ? 1 : null, chiPhiVang: seesCost ? 0 : null },
  duAn: [{
    duAnId: 'p1', tenDuAn: 'Dự án giả lập 1',
    tienDo: [
      sched(),
      sched({ doiTuongId: 't2', ma: 'HM-2', ten: 'Lắp dầm', muc: null, treNgayLamViec: 0, ngayDuBao: '2026-12-01', keHoachKetThuc: '2026-12-05' }),
      sched({ loai: 'MOC_HOP_DONG', doiTuongId: 'm1', ma: null, ten: 'Hoàn thành mố', muc: 'DO', treMocHopDong: true, treNgayLamViec: 3, mocHopDong: { id: 'm1', ma: 'MOC-1', ten: 'Hoàn thành mố', ngayHienHanh: '2026-12-20', daDat: false } }),
    ],
    chiPhi: seesCost ? {
      coDuToan: true,
      o: [{
        hangMucId: 'w1', hangMuc: 'Mố cầu', khoanMucId: 'k1', khoanMuc: 'Vật liệu', duToan: '1000000000', thucTe: '700000000', camKet: '100000000', duBaoM12: '800000000',
        duBaoDonGia: '1100000000', duBaoChon: '1100000000', nguonChon: 'DON_GIA', vuotPhanVan: 1000, muc: 'DO', biChe: false,
        dauVao: { dong: [{}], soDongThieuSoLieu: 0, tuNgay: '2026-11-05', denNgay: '2026-12-04' },
      }],
    } : null,
    chiPhiKhongDuocXem: !seesCost,
  }],
});

const trend: TrendView = {
  ngay: '2026-12-04', soTuan: 8,
  chup: [
    { duAnId: 'p1', loai: 'TIEN_DO', doiTuong: 'CONG_VIEC', khoa: 't1', ten: 'Đổ bê tông', ngayChup: '2026-11-23', ngayDuBao: null, duBao: null, muc: 'VANG', biChe: false },
    { duAnId: 'p1', loai: 'TIEN_DO', doiTuong: 'CONG_VIEC', khoa: 't1', ten: 'Đổ bê tông', ngayChup: '2026-11-30', ngayDuBao: null, duBao: null, muc: 'DO', biChe: false },
    { duAnId: 'p1', loai: 'CHI_PHI', doiTuong: 'O_CHI_PHI', khoa: 'w1:k1', ten: 'Mố — VL', ngayChup: '2026-11-30', ngayDuBao: null, duBao: '1', muc: 'VANG', biChe: false },
    { duAnId: 'p1', loai: 'CHI_PHI', doiTuong: 'O_CHI_PHI', khoa: 'w1:k2', ten: 'Mố — TP', ngayChup: '2026-11-30', ngayDuBao: null, duBao: null, muc: null, biChe: true },
    { duAnId: 'p1', loai: 'TIEN_DO', doiTuong: 'CONG_VIEC', khoa: 't9', ten: 'Cũ', ngayChup: '2026-01-05', ngayDuBao: null, duBao: null, muc: 'DO', biChe: false },
  ],
};

const brief = (o: Partial<BriefContent> = {}): BriefContent => ({
  ngay: '2026-12-04', nhan: 'Bản tin sinh bằng mẫu từ số liệu của phần mềm, không do AI viết.',
  viec: [{ tieuDe: 'Bảo lãnh BL-GL-01 sắp hết hạn', duAnId: 'p1', muc: 'DO', loai: 'Bảo lãnh', lyDo: 'Đã quá 3 ngày.', soTien: '1500000000', duongDan: 'dieu-hanh' }],
  tongViec: { tong: 12, do: 4, vang: 8 },
  doiMuc: [{ duAnId: 'p1', loai: 'TIEN_DO', ten: 'Đổ bê tông mố M1', mucTuanTruoc: 'VANG', mucNay: 'DO', ngayChup: '2026-11-30' }],
  homQua: { ngay: '2026-12-03', duAn: [{ duAnId: 'p1', tenDuAn: 'Dự án giả lập 1', soNhatKyXacNhan: 2, daThu: null, chiPhiGhiSo: '25000000' }] },
  ...o,
});

const routes = (me: unknown, seesCost: boolean, extra: Record<string, unknown> = {}) => ({
  '/api/toi': me,
  '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập 1' }, { id: 'p2', code: 'DA-GL-02', name: 'Dự án giả lập 2' }],
  '/api/dieu-hanh/viec-can-xu-ly': attention(),
  '/api/dieu-hanh/du-bao': forecast(seesCost),
  '/api/dieu-hanh/du-bao/xu-huong': trend,
  'PUT /api/dieu-hanh/viec-can-xu-ly/trang-thai': { khoa: 'x', trangThai: 'DA_XEM' },
  ...extra,
});

const costKpi = () => screen.getAllByText('Ô chi phí nguy cơ vượt').map((e) => e.closest('.tq-dau-the')).find(Boolean) as HTMLElement;

const bodyOf = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => {
  const c = calls.filter((x) => x.method === method && x.url === url).at(-1);
  return c ? JSON.parse(String(c.body)) : undefined;
};

beforeEach(() => {
  setToken('tok');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M22-3: hàm thuần', () => {
  it('hạn, trễ, dự báo kết thúc, vượt dự toán, đường dẫn và dòng đổi mức đổi sang chữ đúng', () => {
    expect(dueText({ hetHan: '2026-12-01', soNgayQuaHan: 3 })).toBe('Quá hạn 3 ngày (hạn 01/12/2026)');
    expect(dueText({ hetHan: '2026-12-05', soNgayQuaHan: 0 })).toBe('Hạn 05/12/2026');
    expect(delayText({ treNgayLamViec: 15, treMocHopDong: true })).toBe('15 ngày làm việc, trễ mốc hợp đồng');
    expect(delayText({ treNgayLamViec: 0, treMocHopDong: false })).toBe('Không trễ');
    expect(forecastDateText({ trangThai: 'DU_BAO', ngayDuBao: '2026-12-28' })).toBe('28/12/2026');
    expect(forecastDateText({ trangThai: 'KHONG_DU_BAO', ngayDuBao: null })).toBe('Không dự báo được — chưa có năng suất gần đây');
    expect(overrunText(1000)).toBe('10%');
    expect(overrunText(525)).toBe('5,25%');
    expect(overrunText(null)).toBe('—');
    expect(schedulePath('p1', { loai: 'CONG_VIEC', doiTuongId: 't1' })).toBe('du-an/p1/tien-do/viec/t1');
    expect(schedulePath('p1', { loai: 'MOC_HOP_DONG', doiTuongId: 'm1' })).toBe('moc/m1');
    expect(levelChangeText(brief().doiMuc[0]!)).toBe('Tiến độ — Đổ bê tông mố M1: vàng → đỏ');
  });

  it('xu hướng 8 tuần: gom theo thứ Hai, ô chi phí bị che không đếm, bản chụp ngoài 8 tuần bỏ qua', () => {
    expect(mondayOf('2026-12-04')).toBe('2026-11-30');
    expect(mondayOf('2026-11-30')).toBe('2026-11-30');
    expect(mondayOf('2026-12-06')).toBe('2026-11-30');
    const weeks = weekStarts('2026-12-04', 8);
    expect(weeks).toHaveLength(8);
    expect(weeks[0]).toBe('2026-10-12');
    expect(weeks[7]).toBe('2026-11-30');
    const s = trendSeries(trend);
    expect(s.categories.at(-1)).toBe('30/11');
    expect(s.tienDoDo.at(-1)).toBe(1);
    expect(s.tienDoVang.at(-2)).toBe(1);
    expect(s.chiPhiNguyCo.at(-1)).toBe(1);
    expect(s.tienDoDo.reduce<number>((a, b) => a + (b ?? 0), 0)).toBe(1); // Issue #52 mục 06: tuần chưa chụp là null
    expect(s.coChiPhi).toBe(true);
    expect(s.soTuanCoChup).toBe(2);
  });

  it('đường dẫn và menu: Điều hành chỉ hiện với DIEU_HANH_XEM, tài khoản ngoài không thấy (kiểm thử M22 số 15)', () => {
    expect(parseRoute('dieu-hanh')).toEqual({ page: 'dieu-hanh' });
    const has = (me: unknown) => visibleMenu(me as never).some((g) => g.items.some((i) => i.id === 'dieu-hanh'));
    expect(has(DIRECTOR)).toBe(true);
    expect(has(CHIEF)).toBe(true);
    expect(has(ENGINEER)).toBe(false);
    expect(has(SUPERVISOR)).toBe(false);
    const chung = visibleMenu(DIRECTOR as never).find((g) => g.title === 'Chung')!;
    const ids = chung.items.map((i) => i.id);
    expect(ids.indexOf('dieu-hanh')).toBe(ids.indexOf('tong-quan') - 1);
  });
});

describe('M22-3: màn hình Điều hành', () => {
  it('ô số liệu, danh sách việc có mức, lý do, số tiền đã che, đề xuất; quy tắc xếp hạng ghi rõ; việc đang ẩn được báo', async () => {
    mockServer(routes(DIRECTOR, true));
    render(<CommandCenterPage />);
    const list = await screen.findByRole('list', { name: 'Việc cần xử lý' });
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getByText('Bảo lãnh thực hiện BL-GL-01 sắp hết hạn')).toBeTruthy();
    expect(within(cards[0]!).getByText(/1\.500\.000\.000 đ/)).toBeTruthy();
    expect(within(cards[0]!).getByText(/Quá hạn 3 ngày/)).toBeTruthy();
    expect(within(cards[0]!).getByText('Đề xuất: Giao phòng hợp đồng làm gia hạn')).toBeTruthy();
    expect(within(cards[0]!).getByText(/DA-GL-01 – Dự án giả lập 1/)).toBeTruthy();
    expect(within(cards[1]!).queryByText(/ đ$/)).toBeNull();
    expect(within(cards[1]!).getByText('Đã xem')).toBeTruthy();
    expect(screen.getByText(/Xếp hạng: Đỏ trước vàng/)).toBeTruthy();
    expect(screen.getByText(/1 việc đang ẩn tạm/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Việc cần xử lý (2: 1 đỏ, 1 vàng)' })).toBeTruthy();
    await screen.findByText('Mốc nguy cơ trễ');
    expect(screen.getByText('Việc đỏ')).toBeTruthy();
    // Mở bản ghi gốc theo loại (bảo lãnh → sổ bảo lãnh; nhật ký → đúng nhật ký).
    expect(within(cards[0]!).getByRole('link', { name: 'Mở' }).getAttribute('href')).toBe('#/bao-lanh');
    expect(within(cards[1]!).getByRole('link', { name: 'Mở' }).getAttribute('href')).toBe('#/nhat-ky/d1');
  });

  it('"Giao việc" chỉ mở form giao việc điền sẵn — không gọi API tạo việc (kiểm thử M22 số 2); Đã xem, Ẩn đến ngày gửi đúng trạng thái', async () => {
    const { calls } = mockServer(routes(DIRECTOR, true));
    render(<CommandCenterPage />);
    const list = await screen.findByRole('list', { name: 'Việc cần xử lý' });
    const first = within(list).getAllByRole('listitem')[0]!;
    const assign = within(first).getByRole('link', { name: 'Giao việc' });
    expect(assign.getAttribute('href')).toBe(`#/${item().giaoViec.duongDan}`);
    fireEvent.click(assign);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.click(within(first).getByRole('button', { name: 'Đã xem' }));
    await waitFor(() => expect(bodyOf(calls, 'PUT', '/api/dieu-hanh/viec-can-xu-ly/trang-thai')).toEqual({ khoa: 'BAO_LANH:g1', trangThai: 'DA_XEM' }));

    const second = within(list).getAllByRole('listitem')[1]!;
    fireEvent.click(within(second).getByRole('button', { name: 'Bỏ đánh dấu' }));
    await waitFor(() => expect(bodyOf(calls, 'PUT', '/api/dieu-hanh/viec-can-xu-ly/trang-thai')).toEqual({ khoa: 'NHAT_KY:d1', trangThai: 'BO_DANH_DAU' }));

    fireEvent.click(within(first).getByRole('button', { name: 'Ẩn đến…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ẩn việc đến ngày' });
    const date = within(dialog).getByLabelText(/Hiện lại vào ngày/) as HTMLInputElement;
    fireEvent.change(date, { target: { value: '2099-01-15' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ẩn đến 15/01/2099' }));
    await waitFor(() => expect(bodyOf(calls, 'PUT', '/api/dieu-hanh/viec-can-xu-ly/trang-thai')).toEqual({ khoa: 'BAO_LANH:g1', trangThai: 'TAM_AN', anDenNgay: '2099-01-15' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('việc đã giao hiện số việc và đường dẫn tới việc, không còn nút Giao việc', async () => {
    mockServer(routes(DIRECTOR, true, {
      '/api/dieu-hanh/viec-can-xu-ly': attention({ viec: [item({ trangThai: 'DA_GIAO_VIEC', daGiaoViec: { id: 'w9', so: 'CV-0009', duongDan: 'cong-viec/w9' } })] }),
    }));
    render(<CommandCenterPage />);
    const list = await screen.findByRole('list', { name: 'Việc cần xử lý' });
    expect(within(list).getByText('Đã giao việc CV-0009')).toBeTruthy();
    expect(within(list).getByRole('link', { name: 'Xem việc đã giao' }).getAttribute('href')).toBe('#/cong-viec/w9');
    expect(within(list).queryByRole('link', { name: 'Giao việc' })).toBeNull();
  });

  it('dự báo tiến độ: hạng mục có cảnh báo, đầu vào, mốc hợp đồng, bấm ra Tiến độ; bật hiện cả hạng mục không cảnh báo; nhãn tham khảo', async () => {
    mockServer(routes(DIRECTOR, true));
    render(<CommandCenterPage />);
    const table = await screen.findByRole('table', { name: 'Dự báo tiến độ theo hạng mục và mốc hợp đồng' });
    const link = within(table).getByRole('link', { name: 'HM-1 Đổ bê tông mố M1' });
    expect(link.getAttribute('href')).toBe('#/du-an/p1/tien-do/viec/t1');
    expect(within(table).getByRole('link', { name: 'Mốc hợp đồng: Hoàn thành mố' }).getAttribute('href')).toBe('#/moc/m1');
    expect(within(table).getAllByText('28/12/2026').length).toBeGreaterThan(0);
    expect(within(table).getAllByText(/còn lại 60 · năng suất 4\/ngày · 5 ngày có hoạt động từ 16\/11\/2026 · cần thêm 15 ngày làm việc/).length).toBeGreaterThan(0);
    expect(within(table).getByText('3 ngày làm việc, trễ mốc hợp đồng')).toBeTruthy();
    expect(within(table).queryByText('HM-2 Lắp dầm')).toBeNull();
    fireEvent.click(screen.getByLabelText('Hiện cả hạng mục không cảnh báo'));
    expect(within(table).getByRole('link', { name: 'HM-2 Lắp dầm' })).toBeTruthy();
    expect(screen.getAllByText(/Dự báo tham khảo, tính theo quy tắc/).length).toBeGreaterThan(0);
  });

  it('dự báo chi phí: người có quyền thấy ô vượt với hai dự báo và mức; người không có CHI_PHI_XEM thấy "không được xem", không có số (kiểm thử M22 số 4)', async () => {
    mockServer(routes(DIRECTOR, true));
    const { unmount } = render(<CommandCenterPage />);
    const table = await screen.findByRole('table', { name: 'Dự báo chi phí theo hạng mục và khoản mục' });
    expect(within(table).getByText('Mố cầu — Vật liệu')).toBeTruthy();
    expect(within(table).getAllByText('1.100.000.000 đ')).toHaveLength(2);
    expect(within(table).getByText('800.000.000 đ')).toBeTruthy();
    expect(within(table).getByText('10%')).toBeTruthy();
    unmount();

    mockServer(routes(CHIEF, false));
    render(<CommandCenterPage />);
    await screen.findByRole('table', { name: 'Dự báo tiến độ theo hạng mục và mốc hợp đồng' });
    expect(screen.queryByRole('table', { name: 'Dự báo chi phí theo hạng mục và khoản mục' })).toBeNull();
    expect(screen.getByText(/Dự báo chi phí không được xem ở mọi dự án/)).toBeTruthy();
    expect(screen.queryByText('1.100.000.000 đ')).toBeNull();
    const kpi = costKpi();
    expect(within(kpi).getByText('không được xem')).toBeTruthy();
  });

  it('lọc dự án gửi duAnId cho cả ba API; xu hướng 8 tuần vẽ bằng SVG có bảng số liệu', async () => {
    const { calls } = mockServer(routes(DIRECTOR, true));
    render(<CommandCenterPage />);
    await screen.findByRole('list', { name: 'Việc cần xử lý' });
    expect(await screen.findByRole('img', { name: /Số đối tượng có nguy cơ theo tuần/ })).toBeTruthy();
    expect(screen.getByText(/2\/8 tuần có bản chụp/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Dự án'), { target: { value: 'p2' } });
    await waitFor(() => {
      expect(calls.some((c) => c.url === '/api/dieu-hanh/viec-can-xu-ly?duAnId=p2')).toBe(true);
      expect(calls.some((c) => c.url === '/api/dieu-hanh/du-bao?duAnId=p2')).toBe(true);
      expect(calls.some((c) => c.url === '/api/dieu-hanh/du-bao/xu-huong?duAnId=p2')).toBe(true);
    });
  });

  it('điện thoại 390px: bảng dự báo, xu hướng và hai ô số việc nằm trong lớp chỉ máy tính; danh sách việc và hai số dự báo luôn hiện', async () => {
    mockServer(routes(DIRECTOR, true));
    const { container } = render(<CommandCenterPage />);
    const schedule = await screen.findByRole('table', { name: 'Dự báo tiến độ theo hạng mục và mốc hợp đồng' });
    expect(schedule.closest('.bo-cuc-chi-may-tinh')).not.toBeNull();
    expect(screen.getByRole('table', { name: 'Dự báo chi phí theo hạng mục và khoản mục' }).closest('.bo-cuc-chi-may-tinh')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Xu hướng dự báo 8 tuần' }).closest('.bo-cuc-chi-may-tinh')).not.toBeNull();
    expect(screen.getByText('Việc đỏ').closest('.bo-cuc-chi-may-tinh')).not.toBeNull();
    expect(screen.getByRole('list', { name: 'Việc cần xử lý' }).closest('.bo-cuc-chi-may-tinh')).toBeNull();
    expect(screen.getByText('Mốc nguy cơ trễ').closest('.bo-cuc-chi-may-tinh')).toBeNull();
    expect(costKpi().closest('.bo-cuc-chi-may-tinh')).toBeNull();
    // Việc là danh sách thẻ, không phải bảng nhiều cột.
    expect(within(screen.getByRole('list', { name: 'Việc cần xử lý' })).queryByRole('table')).toBeNull();
    expect(container.querySelector('[style*="width:"]')).toBeNull();
  });

  it('không có quyền hoặc trung tâm đang tắt: hiện lời báo của máy chủ', async () => {
    mockServer(routes(ENGINEER, false, {
      '/api/dieu-hanh/viec-can-xu-ly': () => ({ status: 403, body: { message: 'Bạn không có quyền mở trung tâm điều hành (cần quyền DIEU_HANH_XEM).' } }),
      '/api/dieu-hanh/du-bao': () => ({ status: 403, body: { message: 'Bạn không có quyền xem dự báo của trung tâm điều hành (cần quyền DIEU_HANH_XEM).' } }),
      '/api/dieu-hanh/du-bao/xu-huong': () => ({ status: 403, body: { message: 'Không có quyền.' } }),
    }));
    render(<CommandCenterPage />);
    expect(await screen.findByText(/Bạn không có quyền mở trung tâm điều hành/)).toBeTruthy();
  });
});

describe('M22-3: bản tin sáng', () => {
  const briefRoutes = (setting: unknown, rows: unknown[]) => ({
    '/api/ban-tin-sang/cai-dat': setting,
    '/api/ban-tin-sang': { banTin: rows },
    'PUT /api/ban-tin-sang/cai-dat': { nhan: true },
    'POST /api/ban-tin-sang/tao': { id: 'b9', ngay: '2026-12-04', moi: true, noiDung: brief() },
    'POST /api/ban-tin-sang/b1/da-doc': { id: 'b1' },
  });

  it('hiện bản mới nhất (việc đầu bảng, đổi mức, số liệu hôm qua đã che), đánh dấu đã đọc, các bản trước gập lại', async () => {
    const { calls } = mockServer(briefRoutes({ nhan: true, duocNhan: true, gioBanTinSang: '06:30' }, [
      { id: 'b1', ngay: '2026-12-04', noiDung: brief(), taoLuc: '2026-12-03T23:30:00.000Z', daDocLuc: null },
      { id: 'b0', ngay: '2026-12-03', noiDung: brief({ ngay: '2026-12-03', tongViec: { tong: 9, do: 2, vang: 7 }, doiMuc: [], homQua: { ngay: '2026-12-02', duAn: [] } }), taoLuc: '2026-12-02T23:30:00.000Z', daDocLuc: '2026-12-03T01:00:00.000Z' },
    ]));
    render(<MorningBriefCard />);
    expect(await screen.findByText('Bản tin ngày 04/12/2026')).toBeTruthy();
    expect(screen.getByText('Chưa đọc')).toBeTruthy();
    expect(screen.getByText(/12 việc \(4 đỏ, 8 vàng\)/)).toBeTruthy();
    const items = screen.getByRole('list', { name: 'Việc cần xử lý trong bản tin 04/12/2026' });
    expect(within(items).getByRole('link').getAttribute('href')).toBe('#/dieu-hanh');
    expect(screen.getByText('Tiến độ — Đổ bê tông mố M1: vàng → đỏ')).toBeTruthy();
    const yesterday = screen.getByRole('list', { name: 'Số liệu hôm qua' });
    expect(within(yesterday).getByText('Dự án giả lập 1: 2 nhật ký đã xác nhận, chi phí ghi sổ 25.000.000 đ')).toBeTruthy();
    expect(within(yesterday).queryByText(/đã thu/)).toBeNull();
    expect(screen.getByText('Các bản trước (1)')).toBeTruthy();
    expect((screen.getByLabelText(/Nhận bản tin sáng mỗi ngày \(lúc 06:30/) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Đã đọc' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/ban-tin-sang/b1/da-doc')).toBe(true));
  });

  it('chưa có bản tin: tạo ngay bản hôm nay; bật nhận gửi đúng lệnh', async () => {
    const { calls } = mockServer(briefRoutes({ nhan: false, duocNhan: true, gioBanTinSang: '06:30' }, []));
    render(<MorningBriefCard />);
    expect(await screen.findByText('Chưa có bản tin nào.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản tin hôm nay' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/ban-tin-sang/tao')).toBe(true));
    fireEvent.click(screen.getByLabelText(/Nhận bản tin sáng mỗi ngày/));
    await waitFor(() => expect(bodyOf(calls, 'PUT', '/api/ban-tin-sang/cai-dat')).toEqual({ nhan: true }));
  });

  it('người không được nhận (không có DIEU_HANH_XEM) hoặc máy chủ chưa có API: không hiện khối, không gọi danh sách bản tin', async () => {
    const { calls } = mockServer(briefRoutes({ nhan: false, duocNhan: false, gioBanTinSang: '06:30' }, []));
    const { container, unmount } = render(<MorningBriefCard />);
    await waitFor(() => expect(calls.some((c) => c.url === '/api/ban-tin-sang/cai-dat')).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe('');
    expect(calls.some((c) => c.url === '/api/ban-tin-sang')).toBe(false);
    unmount();

    mockServer({});
    const second = render(<MorningBriefToggle />);
    await new Promise((r) => setTimeout(r, 20));
    expect(second.container.textContent).toBe('');
  });

  it('trang cá nhân: ô bật/tắt nhận bản tin sáng', async () => {
    const { calls } = mockServer(briefRoutes({ nhan: true, duocNhan: true, gioBanTinSang: '07:00' }, []));
    render(<MorningBriefToggle />);
    const box = (await screen.findByLabelText(/Nhận bản tin sáng mỗi ngày \(lúc 07:00/)) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    await waitFor(() => expect(bodyOf(calls, 'PUT', '/api/ban-tin-sang/cai-dat')).toEqual({ nhan: false }));
  });
});
