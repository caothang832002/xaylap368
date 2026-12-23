// M23-9 (docs/56 mục 6.1, 6.3, 6.4): màn hình An toàn trên máy tính và Quản trị → An toàn. Bài bắt buộc M23 số 13 (phần giao diện của
// "Phạm vi"): mục menu chỉ hiện với người xem an toàn; trang chỉ hiển thị điều máy chủ trả (máy chủ lọc dự án, tổ, tài khoản ngoài) và hiện lý do
// khi máy chủ từ chối; nút lập chỉ hiện khi có quyền; thẻ cấu hình chỉ hiện với người có AN_TOAN_CAU_HINH. Kèm: thẻ Tổng quan, Họp đầu ca,
// Kiểm tra, Môi trường, Tài liệu; cấu hình ghi rõ chưa đối chiếu; loại An toàn của trung tâm nhắc hạn mở đúng thẻ. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleAdminTabs } from '../../app/web/src/admin/model';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { SafetyConfigTab, configBody, parseCatalog } from '../../app/web/src/pages/SafetyConfigTab';
import { BriefingsTab, DocumentsTab, EnvironmentTab, InspectionsTab, OverviewTab, SafetyPage } from '../../app/web/src/pages/SafetyPage';
import { sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';
import {
  basisPointsText, crewsNotBriefed, monthsBackStart, riskLevelOf, safetyReminderPath, sumDecimals, wasteByMonth, weekOf,
} from '../../app/web/src/safety/desk-model';
import { mockServer } from './helpers';

const ME = (quyen: string[], duAnId: string | null = 'p1') => ({ id: 'u1', hoTen: 'Người giả lập', vaiTro: [{ vaiTro: 'CAN_BO_AN_TOAN', duAnId, quyen }], quyenCapRieng: [] });

beforeEach(() => {
  setToken('tok');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M23-9: hàm thuần, đường dẫn, menu', () => {
  it('đường dẫn du-an/<id>/an-toan/<thẻ>, thẻ lạ về Tổng quan; khác trang an toàn hiện trường', () => {
    expect(parseRoute('#/du-an/p1/an-toan/kiem-tra')).toEqual({ page: 'an-toan', id: 'p1', tab: 'kiem-tra' });
    expect(parseRoute('#/du-an/p1/an-toan/xyz')).toEqual({ page: 'an-toan', id: 'p1', tab: 'tong-quan' });
    expect(parseRoute('#/du-an/p1/an-toan-hien-truong/su-co')).toEqual({ page: 'an-toan-hien-truong', id: 'p1', tab: 'su-co' });
  });

  it('tuần bắt đầu thứ Hai; tháng lùi; tỷ lệ phần vạn; cộng số thập phân không qua số thực', () => {
    expect(weekOf('2026-12-04')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(weekOf('2026-12-06')[0]).toBe('2026-11-30');
    expect(monthsBackStart('2026-02-15', 6)).toBe('2025-09-01');
    expect(basisPointsText('8750')).toBe('87,5%');
    expect(basisPointsText(10000)).toBe('100%');
    expect(basisPointsText('8705')).toBe('87,05%');
    expect(basisPointsText(null)).toBe('—');
    // 0,1 + 0,2 phải đúng 0,3 (số thực cho 0,30000000000000004).
    expect(sumDecimals(['0.1', '0.2'])).toBe('0,3');
    expect(sumDecimals(['1250.5', '3.2505', '0'])).toBe('1.253,7505');
  });

  it('chất thải gom theo tháng, loại, đơn vị — khác đơn vị thì tách dòng, không tự quy đổi', () => {
    const rows = wasteByMonth([
      { ngay: '2026-11-02', loai: 'DAT', tenLoai: 'Đất đá thải', khoiLuong: '10.5', donVi: 'm3' },
      { ngay: '2026-11-20', loai: 'DAT', tenLoai: 'Đất đá thải', khoiLuong: '4.25', donVi: 'm3' },
      { ngay: '2026-11-21', loai: 'DAT', tenLoai: 'Đất đá thải', khoiLuong: '3', donVi: 'tấn' },
      { ngay: '2026-12-01', loai: 'DAT', tenLoai: 'Đất đá thải', khoiLuong: '1', donVi: 'm3' },
    ]);
    expect(rows.map((r) => [r.thang, r.donVi, r.tong, r.soLan])).toEqual([
      ['2026-12', 'm3', '1', 1],
      ['2026-11', 'm3', '14,75', 2],
      ['2026-11', 'tấn', '3', 1],
    ]);
  });

  it('mức ma trận theo ngưỡng cấu hình; tổ chưa họp đếm theo tổ', () => {
    const n = { THAP: 4, TRUNG_BINH: 9, CAO: 16 };
    expect([1, 4, 5, 9, 10, 16, 17, 25].map((s) => riskLevelOf(s, n))).toEqual(['THAP', 'THAP', 'TRUNG_BINH', 'TRUNG_BINH', 'CAO', 'CAO', 'RAT_CAO', 'RAT_CAO']);
    expect(crewsNotBriefed([{ toDoiId: 'c1' }, { toDoiId: 'c1' }, { toDoiId: 'c2' }, { toDoiId: null }], (id) => (id === 'c1' ? 'Tổ B' : 'Tổ A'))).toEqual([
      { toDoiId: 'c2', ten: 'Tổ A', soNguoi: 1 },
      { toDoiId: 'c1', ten: 'Tổ B', soNguoi: 2 },
    ]);
  });

  it('trung tâm nhắc hạn: dòng An toàn mở đúng thẻ theo khóa nhắc', () => {
    expect(safetyReminderPath('p1', 'tai-lieu:p1:NOI_QUY')).toBe('du-an/p1/an-toan/tai-lieu');
    expect(safetyReminderPath('p1', 'luot-kiem-tra:s1:2026-12-01')).toBe('du-an/p1/an-toan/kiem-tra');
    expect(safetyReminderPath('p1', 'kiem-tra-nghiem-trong:i1')).toBe('du-an/p1/an-toan/kiem-tra');
    // M23-10: giấy phép quá giờ và sự cố mở thẻ riêng của trang An toàn.
    expect(safetyReminderPath('p1', 'giay-phep-het-han:g1')).toBe('du-an/p1/an-toan/rui-ro');
    expect(safetyReminderPath('p1', 'su-co-chua-tiep-nhan:e1')).toBe('du-an/p1/an-toan/su-co');
    expect(safetyReminderPath('p1', 'nghia-vu-bao-cao:o1')).toBe('du-an/p1/an-toan/su-co');
    expect(safetyReminderPath('p1', 'the-an-toan:p1:w1:THE')).toBe('du-an/p1/an-toan/tong-quan');
    expect(sourcePath('AN_TOAN', 'x', 'p1', 'luot-kiem-tra:s1:2026-12-01')).toBe('du-an/p1/an-toan/kiem-tra');
    expect(sourcePath('AN_TOAN', 'x', null, 'tai-lieu:p1:X')).toBeNull();
  });

  it('TC M23 số 13 (giao diện) — mục menu "An toàn" chỉ hiện với người có quyền xem an toàn; tài khoản ngoài không thấy', () => {
    const labels = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.id));
    expect(labels(ME(['DU_AN_XEM', 'AN_TOAN_XEM']))).toContain('an-toan');
    expect(labels(ME(['DU_AN_XEM', 'NHAT_KY_XEM']))).not.toContain('an-toan');
    expect(labels({ ...ME(['AN_TOAN_XEM']), taiKhoanNgoai: true })).not.toContain('an-toan');
  });

  it('TC M23 số 13 (giao diện) — thẻ Quản trị → An toàn chỉ hiện với AN_TOAN_CAU_HINH toàn công ty', () => {
    expect(visibleAdminTabs(ME(['AN_TOAN_CAU_HINH'], null))).toContain('an-toan');
    expect(visibleAdminTabs(ME(['AN_TOAN_CAU_HINH'], 'p1'))).not.toContain('an-toan');
    expect(visibleAdminTabs(ME(['AN_TOAN_XEM'], null))).not.toContain('an-toan');
  });
});

// ------------------------------------------------------------ Trang An toàn

const METRICS = {
  tuNgay: '2026-12-01', denNgay: '2026-12-04', ngayTinh: '2026-12-04',
  gioCong: { gio: 1234 }, ngayKhongTaiNan: { soNgay: 57, tinhTu: '2026-10-08', coTaiNan: false },
  tyLeHop: { phanVan: '8750', soNgayToCoHop: 7, soNgayToCoThe: 8, chuaHop: [] }, kiemTraDungHan: { phanVan: '10000', dungHan: 3, tong: 3 },
  tonTaiQuaHan: { tong: 2, nghiemTrong: 1 }, suytXayRa: 1,
  suCo: { tong: 3, theoLoai: { SUYT_XAY_RA: 2, SO_CUU: 1 }, theoThang: [{ thang: '2026-11', theoLoai: { SUYT_XAY_RA: 2 } }, { thang: '2026-12', theoLoai: { SO_CUU: 1 } }] },
  nhanLoaiSuCo: { SUYT_XAY_RA: 'Suýt xảy ra', SO_CUU: 'Sơ cứu' },
  ghiChu: 'Chỉ số nội bộ, không phải báo cáo theo quy định.',
};
const CREWS = [{ id: 'c1', ma: 'TO-01', ten: 'Tổ cốt thép giả lập' }, { id: 'c2', ma: 'TO-02', ten: 'Tổ giàn giáo giả lập' }];

describe('M23-9: thẻ Tổng quan', () => {
  it('số liệu từ máy chủ, cảnh báo đầu trang (chỉ cảnh báo), danh sách hôm nay, biểu đồ sự cố theo loại theo tháng', async () => {
    const s = mockServer({
      '/api/du-an/p1/an-toan/ho-so': { nguoiPhuTrach: [], canhBao: [{ ma: 'PL-08', noiDung: 'Dự án chưa có người phụ trách an toàn còn hiệu lực.' }] },
      '/api/du-an/p1/an-toan/chi-so': METRICS,
      '/api/du-an/p1/an-toan/giay-phep': [
        { id: 'g1', so: 'GP-0001', viTri: 'Trụ T3 giả lập', trangThai: 'DA_CAP', hieuLucDen: '2099-01-01T00:00:00.000Z' },
        { id: 'g2', so: 'GP-0002', viTri: 'Mố M1', trangThai: 'DONG', hieuLucDen: null },
      ],
      '/api/du-an/p1/an-toan/luot-kiem-tra': [{ keHoachId: 's1', maMau: 'KT-TUAN', ngay: '2026-12-04', han: '2026-12-04', trangThai: 'CHUA_KIEM' }],
      '/api/du-an/p1/an-toan/hop-dau-ca': [{ id: 'b1', so: 'HAT-0003', ngay: '2026-12-04', tenCa: 'Ca 1', trangThai: 'DA_GHI', conHieuLuc: true, tinhLaDaHop: true, soNguoiDu: 12, thoiLuongPhut: 15, toDoiIds: ['c1'], coPhoBienNoiQuy: false }],
      '/api/du-an/p1/an-toan/hop-dau-ca/chua-hop': { batCanhBao: true, congNhan: [{ congNhanId: 'w1', hoTen: 'A', toDoiId: 'c2' }, { congNhanId: 'w2', hoTen: 'B', toDoiId: 'c2' }] },
      '/api/to-doi': CREWS,
      '/api/du-an/p1/thiet-bi': [{ id: 'e1', ma: 'TB-01', ten: 'Cần trục giả lập', trangThai: 'DANG_DUNG', duDieuKienSuDung: false, lyDo: ['Kiểm định hết hạn.'] }],
    });
    render(<OverviewTab projectId="p1" today="2026-12-04" />);
    expect(await screen.findByText('57')).toBeTruthy();
    expect(screen.getByText('1.234')).toBeTruthy();
    expect(screen.getByText('87,5%')).toBeTruthy();
    expect(screen.getByText(/chưa có người phụ trách an toàn/)).toBeTruthy();
    expect(screen.getByText(/TB-01 — Cần trục giả lập/)).toBeTruthy();
    expect(screen.getByText(/HAT-0003/)).toBeTruthy();
    expect(screen.getByText(/Tổ giàn giáo giả lập: 2 người/)).toBeTruthy();
    expect(screen.getByText(/GP-0001/)).toBeTruthy();
    expect(screen.queryByText(/GP-0002/)).toBeNull();
    expect(screen.getByText(/Mẫu KT-TUAN/)).toBeTruthy();
    expect(screen.getByRole('img', { name: /sự cố theo loại theo tháng/ })).toBeTruthy();
    // Ba kỳ chỉ số: tháng này (mặc định), 7 ngày, 6 tháng.
    const metricCalls = s.calls.filter((c) => c.url.startsWith('/api/du-an/p1/an-toan/chi-so')).map((c) => c.url);
    expect(metricCalls).toEqual(['/api/du-an/p1/an-toan/chi-so', '/api/du-an/p1/an-toan/chi-so?tuNgay=2026-11-28&denNgay=2026-12-04', '/api/du-an/p1/an-toan/chi-so?tuNgay=2026-07-01&denNgay=2026-12-04']);
    // Chỉ đọc, không ghi gì.
    expect(s.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('TC M23 số 13 (giao diện) — máy chủ từ chối (người dự án khác) thì hiện lý do, không hiện số liệu', async () => {
    mockServer({
      '/api/toi': ME(['DU_AN_XEM', 'AN_TOAN_XEM'], 'p2'),
      '/api/du-an/p1/an-toan/ho-so': () => ({ status: 404, body: { message: 'Không tìm thấy dự án.' } }),
      '/api/du-an/p1/an-toan/chi-so': () => ({ status: 404, body: { message: 'Không tìm thấy dự án.' } }),
    });
    render(<SafetyPage projectId="p1" tab="tong-quan" />);
    expect((await screen.findByRole('alert')).textContent).toContain('Không tìm thấy dự án.');
    expect(screen.queryByText('Ngày không tai nạn mất ngày công')).toBeNull();
    // Không có quyền lập ở dự án này → không có nút Họp đầu ca, Báo sự cố.
    expect(screen.getAllByRole('link').filter((a) => (a.getAttribute('href') ?? '').includes('an-toan-hien-truong'))).toEqual([]);
    expect(screen.queryByRole('link', { name: 'Báo sự cố' })).toBeNull();
  });
});

describe('M23-9: thẻ Họp đầu ca', () => {
  const BRIEFINGS = [
    { id: 'b1', so: 'HAT-0001', ngay: '2026-11-30', tenCa: 'Ca 1', trangThai: 'DA_GHI', conHieuLuc: true, tinhLaDaHop: true, soNguoiDu: 2, thoiLuongPhut: 15, toDoiIds: ['c1'], coPhoBienNoiQuy: true },
    { id: 'b2', so: 'HAT-0002', ngay: '2026-12-02', tenCa: 'Ca 1', trangThai: 'DA_GHI', conHieuLuc: true, tinhLaDaHop: false, soNguoiDu: 5, thoiLuongPhut: 3, toDoiIds: ['c2'], coPhoBienNoiQuy: false },
  ];
  it('lịch tuần theo ngày, lọc tổ, chuyển tuần gọi lại máy chủ; chi tiết buổi có người dự và cách xác nhận (khách không có số giấy tờ)', async () => {
    const s = mockServer({
      '/api/du-an/p1/an-toan/hop-dau-ca': BRIEFINGS,
      '/api/to-doi': CREWS,
      '/api/an-toan/hop-dau-ca/b1': {
        id: 'b1', so: 'HAT-0001', ngay: '2026-11-30', tenCa: 'Ca 1', trangThai: 'DA_GHI', nguoiChuTri: 'Kỹ thuật giả lập', gioBatDau: '06:15', thoiLuongPhut: 15,
        chuDe: [{ id: 't1', ma: 'CD-01', tieuDe: 'Làm việc trên cao' }], noiDungThem: null, thoiTiet: null, ghiChu: null, coPhoBienNoiQuy: true, lyDoDinhChinh: null, canhBao: [],
        nguoiDu: [
          { id: 'a1', loai: 'CONG_NHAN', hoTen: 'Nguyễn Văn Giả', ma: 'CN-01', donVi: null, cachXacNhan: 'KY_TREN_MAY', choChuKy: false, veSom: false },
          { id: 'a2', loai: 'KHACH', hoTen: 'Khách giả lập', ma: null, donVi: 'Tư vấn giả lập', cachXacNhan: 'DANH_DAU', choChuKy: false, veSom: false },
        ],
      },
    });
    render(<BriefingsTab projectId="p1" today="2026-12-04" />);
    expect(await screen.findByText('HAT-0001')).toBeTruthy();
    expect(screen.getByText('HAT-0002')).toBeTruthy();
    expect(screen.getByText('Chưa đủ thời lượng')).toBeTruthy();
    expect(s.calls[0].url).toBe('/api/du-an/p1/an-toan/hop-dau-ca?tuNgay=2026-11-30&denNgay=2026-12-06');
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(1));
    fireEvent.change(screen.getByLabelText('Tổ đội'), { target: { value: 'c1' } });
    expect(screen.queryByText('HAT-0002')).toBeNull();
    fireEvent.click(screen.getByText('HAT-0001'));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/Nguyễn Văn Giả/)).toBeTruthy();
    expect(within(dialog).getByText('Ký trên máy')).toBeTruthy();
    expect(within(dialog).getByText(/Khách giả lập — Tư vấn giả lập/)).toBeTruthy();
    expect(within(dialog).queryByText(/giấy tờ|CCCD|căn cước/i)).toBeNull();
    fireEvent.click(within(dialog).getByLabelText('Đóng'));
    fireEvent.click(screen.getByText('Tuần sau'));
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/du-an/p1/an-toan/hop-dau-ca?tuNgay=2026-12-07&denNgay=2026-12-13')).toBe(true));
  });
});

describe('M23-9: thẻ Kiểm tra', () => {
  const routes = {
    '/api/du-an/p1/an-toan/ke-hoach-kiem-tra': [{ id: 's1', maMau: 'KT-TUAN', tanSuat: 'HANG_TUAN', tuNgay: '2026-11-01', denNgay: null, trangThai: 'HOAT_DONG', luotQuaHan: [{ ngay: '2026-11-23', han: '2026-11-29' }], luotKeTiep: { ngay: '2026-12-07', han: '2026-12-13' } }],
    '/api/du-an/p1/an-toan/luot-kiem-tra': [{ keHoachId: 's1', maMau: 'KT-TUAN', ngay: '2026-11-23', han: '2026-11-29', trangThai: 'QUA_HAN' }],
    '/api/du-an/p1/an-toan/kiem-tra': [{ id: 'k1', so: 'KT-0001', nhom: 'AN_TOAN', ngayGio: '2026-12-01T02:00:00.000Z', khuVuc: 'Trụ T1', trangThai: 'DA_GUI', tyLeDatPhanVan: 5000, soMuc: { DAT: 1, KHONG_DAT: 1, KHONG_AP_DUNG: 0, CHUA_CHAM: 0 } }],
    '/api/an-toan/kiem-tra/k1': {
      id: 'k1', so: 'KT-0001', nhom: 'AN_TOAN', ngayGio: '2026-12-01T02:00:00.000Z', khuVuc: 'Trụ T1', trangThai: 'DA_GUI', tyLeDatPhanVan: 5000, soMuc: { DAT: 1, KHONG_DAT: 1, KHONG_AP_DUNG: 0, CHUA_CHAM: 0 },
      tenMau: 'Kiểm tra tuần giả lập', maMau: 'KT-TUAN', canhBao: ['Có mục nghiêm trọng không đạt — cân nhắc lập lệnh dừng.'],
      ketQua: [
        { id: 'r1', thuTu: 1, noiDung: 'Lan can đủ', mucDo: 'NGHIEM_TRONG', ketQua: 'KHONG_DAT', ghiChu: null, nguoiChiuTrachNhiem: null, tonTai: { id: 'i1', so: 'TT-0007', trangThai: 'MO', hanSua: '2026-12-02' } },
        { id: 'r2', thuTu: 2, noiDung: 'Biển báo', mucDo: 'NHE', ketQua: 'DAT', ghiChu: null, nguoiChiuTrachNhiem: null, tonTai: null },
      ],
    },
  };
  it('kế hoạch có lượt quá hạn, phiếu có tỷ lệ đạt; mục không đạt liên kết tới tồn tại sinh ra; không có quyền lập thì không có nút', async () => {
    mockServer(routes);
    render(<InspectionsTab projectId="p1" canCreate={false} />);
    expect(await screen.findByText('KT-0001')).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
    expect(screen.getByText('Quá hạn')).toBeTruthy();
    expect(screen.queryByText('Thêm kế hoạch')).toBeNull();
    expect(screen.queryByText('Lập phiếu')).toBeNull();
    fireEvent.click(screen.getByText('KT-0001'));
    const dialog = await screen.findByRole('dialog');
    const link = await within(dialog).findByRole('link', { name: 'TT-0007' });
    expect(link.getAttribute('href')).toBe('#/du-an/p1/hien-truong/ton-tai/i1');
    expect(within(dialog).getByText(/cân nhắc lập lệnh dừng/)).toBeTruthy();
  });

  it('có quyền lập: thêm kế hoạch gửi mã mẫu, ngày; lỗi máy chủ hiện nguyên văn', async () => {
    const s = mockServer({
      ...routes,
      '/api/an-toan/mau-kiem-tra': [{ id: 't1', ma: 'KT-TUAN', ten: 'Kiểm tra tuần giả lập', nhom: 'AN_TOAN', tanSuat: 'HANG_TUAN' }],
      'POST /api/du-an/p1/an-toan/ke-hoach-kiem-tra': () => ({ status: 400, body: { message: 'Mẫu kiểm tra KT-TUAN không áp cho dự án này.' } }),
    });
    render(<InspectionsTab projectId="p1" canCreate />);
    fireEvent.click(await screen.findByText('Thêm kế hoạch'));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('KT-TUAN — Kiểm tra tuần giả lập');
    fireEvent.change(within(dialog).getByLabelText(/Mẫu kiểm tra/), { target: { value: 'KT-TUAN' } });
    fireEvent.change(within(dialog).getByLabelText(/Từ ngày/), { target: { value: '2026-12-07' } });
    fireEvent.click(within(dialog).getByText('Lưu'));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('không áp cho dự án này');
    const call = s.calls.find((c) => c.method === 'POST');
    expect(JSON.parse(String(call?.body))).toEqual({ maMau: 'KT-TUAN', tuNgay: '2026-12-07' });
  });
});

describe('M23-9: thẻ Môi trường và Tài liệu', () => {
  it('chất thải theo tháng, quan trắc vượt ngưỡng tô đỏ, phiếu vệ sinh môi trường lọc ở máy chủ', async () => {
    const s = mockServer({
      '/api/du-an/p1/an-toan/chat-thai': [
        { id: 'w1', ngay: '2026-11-03', loai: 'DAT_DA_THAI', tenLoai: 'Đất đá thải', khoiLuong: '0.1', donVi: 'm3', noiDo: null, soChungTu: null },
        { id: 'w2', ngay: '2026-11-04', loai: 'DAT_DA_THAI', tenLoai: 'Đất đá thải', khoiLuong: '0.2', donVi: 'm3', noiDo: null, soChungTu: null },
      ],
      '/api/du-an/p1/an-toan/quan-trac': [
        { id: 'm1', ngay: '2026-11-05', viTri: 'Cổng công trường', thongSo: 'BUI', tenThongSo: 'Bụi', giaTri: '0.45', donVi: 'mg/m3', nguong: '0.3', vuotNguong: true },
        { id: 'm2', ngay: '2026-11-05', viTri: 'Lán trại', thongSo: 'TIENG_ON', tenThongSo: 'Tiếng ồn', giaTri: '60', donVi: 'dBA', nguong: null, vuotNguong: false },
      ],
      '/api/du-an/p1/an-toan/kiem-tra': [],
    });
    render(<EnvironmentTab projectId="p1" canCreate={false} />);
    expect(await screen.findByText('0,3 m3')).toBeTruthy();
    const exceeded = screen.getByText('Vượt ngưỡng').closest('tr');
    expect(exceeded?.className).toContain('loi');
    expect(screen.getByText('Lán trại').closest('tr')?.className ?? '').not.toContain('loi');
    expect(s.calls.some((c) => c.url === '/api/du-an/p1/an-toan/kiem-tra?nhom=VE_SINH_MOI_TRUONG')).toBe(true);
    expect(screen.queryByText('Ghi chất thải')).toBeNull();
  });

  it('tài liệu theo loại, người phụ trách an toàn từ nhân sự chủ chốt; có quyền thì gửi duyệt được', async () => {
    const s = mockServer({
      '/api/du-an/p1/an-toan/ho-so': { nguoiPhuTrach: [{ id: 'k1', hoTen: 'Lê Văn Giả', tuNgay: '2026-01-01', denNgay: null, conHieuLuc: true }], canhBao: [] },
      '/api/du-an/p1/an-toan/tai-lieu': [{ id: 'd1', so: 'ATD-0001', phienBan: 1, loai: 'NOI_QUY', tenLoai: 'Nội quy công trường', batBuoc: true, ten: 'Nội quy giả lập', trangThai: 'NHAP', duyetLuc: null, nguoiLapId: 'u1' }],
      'POST /api/an-toan/tai-lieu/d1/gui-duyet': { id: 'd1', trangThai: 'CHO_DUYET' },
    });
    render(<DocumentsTab projectId="p1" canEdit />);
    expect(await screen.findByText('Lê Văn Giả', { exact: false })).toBeTruthy();
    expect(screen.getByText('Nội quy công trường (bắt buộc)')).toBeTruthy();
    expect(screen.getByText(/chưa đối chiếu văn bản gốc/)).toBeTruthy();
    fireEvent.click(screen.getByText('Gửi duyệt'));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/an-toan/tai-lieu/d1/gui-duyet')).toBe(true));
  });

  it('không có quyền sửa tài liệu thì không có nút lập, gửi duyệt', async () => {
    mockServer({
      '/api/du-an/p1/an-toan/ho-so': { nguoiPhuTrach: [], canhBao: [] },
      '/api/du-an/p1/an-toan/tai-lieu': [{ id: 'd1', so: 'ATD-0001', phienBan: 1, loai: 'NOI_QUY', tenLoai: 'Nội quy công trường', batBuoc: false, ten: 'Nội quy giả lập', trangThai: 'NHAP', duyetLuc: null, nguoiLapId: 'u2' }],
    });
    render(<DocumentsTab projectId="p1" canEdit={false} />);
    expect(await screen.findByText('Nội quy giả lập')).toBeTruthy();
    expect(screen.getByText('Chưa có người phụ trách an toàn.')).toBeTruthy();
    expect(screen.queryByText('Gửi duyệt')).toBeNull();
    expect(screen.queryByText('Lập tài liệu')).toBeNull();
  });
});

// ------------------------------------------------------------ Quản trị → An toàn

const CONFIG = {
  batHopDauCa: true, canhBaoChuaHop: true, thoiLuongHopToiThieuPhut: 0, cachXacNhanMacDinh: 'DANH_DAU',
  maTranRuiRo: { nhanKhaNang: ['Hiếm', 'Có thể', 'Thường'], nhanHauQua: ['Nhẹ', 'Vừa', 'Nặng'], nguong: { THAP: 2, TRUNG_BINH: 4, CAO: 6 } },
  mucCanDuyetCapCao: 'CAO', vaiTroDuyetCapCao: ['GIAM_DOC_DU_AN'], thoiHanGiayPhepGio: 12, giayPhepCanPhanTichDaDuyet: true, hanSuaTonTaiNgay: { NHE: 7, TRUNG_BINH: 3, NGHIEM_TRONG: 1 },
  mucSuCoBaoNgay: 'NGHIEM_TRONG', choPhepAnTenNguoiBao: true, heSoTanSuatGio: 1000000, soNgayBaoTruocTheHetHan: 30, ngheCanTheAnToan: [],
  loaiTaiLieu: [{ ma: 'NOI_QUY', ten: 'Nội quy công trường', batBuoc: false }],
  loaiChatThai: [{ ma: 'DAT_DA_THAI', ten: 'Đất đá thải', donVi: 'm3' }],
  thongSoQuanTrac: [{ ma: 'BUI', ten: 'Bụi', donVi: 'mg/m3' }],
};
const CONFIG_RESPONSE = {
  ...CONFIG,
  macDinh: CONFIG,
  quyTacPhapLy: [{ ma: 'PL-67-HUAN-LUYEN-AN-TOAN', phienBan: 1, cachXuLy: 'CANH_BAO', trangThaiPhapLy: 'CHUA_DOI_CHIEU', daNhapThamSo: false, ghiChu: 'Chưa có quy định được nhập (pháp chế nhập tham số của quy tắc).' }],
};

describe('M23-9: Quản trị → An toàn', () => {
  it('danh mục "MÃ | Tên | đơn vị" đọc lại đúng; thân gửi bỏ phần máy chủ trả kèm', () => {
    expect(parseCatalog('BUI | Bụi | mg/m3\n\nON|Tiếng ồn|dBA')).toEqual([{ ma: 'BUI', ten: 'Bụi', donVi: 'mg/m3' }, { ma: 'ON', ten: 'Tiếng ồn', donVi: 'dBA' }]);
    const body = configBody(CONFIG_RESPONSE as never) as unknown as Record<string, unknown>;
    expect(body.macDinh).toBeUndefined();
    expect(body.quyTacPhapLy).toBeUndefined();
    expect(Object.keys(body).sort()).toEqual(Object.keys(CONFIG).sort());
  });

  it('cấu hình chung: quy tắc chỉ cảnh báo, ghi rõ chưa đối chiếu; xem trước ma trận theo ngưỡng đang sửa; lưu gửi đủ khóa, đánh dấu loại tài liệu bắt buộc', async () => {
    const s = mockServer({ '/api/an-toan/cau-hinh': CONFIG_RESPONSE, 'PUT /api/an-toan/cau-hinh': (init: RequestInit | undefined) => ({ body: JSON.parse(String(init?.body)) }) });
    render(<SafetyConfigTab />);
    expect(await screen.findByText('Chỉ cảnh báo')).toBeTruthy();
    expect(screen.getAllByText(/chưa đối chiếu/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Chưa có quy định được nhập/)).toBeTruthy();
    expect(screen.queryByText(/CHAN\b|Chặn/)).toBeNull();
    const matrix = screen.getByRole('table', { name: 'Xem trước ma trận rủi ro' });
    expect(within(matrix).getByText('9 · Rất cao')).toBeTruthy();
    expect(within(matrix).getByText('4 · Trung bình')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Cao đến điểm (trên là Rất cao)'), { target: { value: '9' } });
    expect(within(matrix).getByText('9 · Cao')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Bắt buộc: Nội quy công trường'));
    fireEvent.change(screen.getByLabelText(/Thông số quan trắc/), { target: { value: 'BUI | Bụi | mg/m3\nON | Tiếng ồn | dBA' } });
    fireEvent.click(screen.getByText('Lưu cấu hình'));
    expect(await screen.findByText('Đã lưu cấu hình an toàn.')).toBeTruthy();
    const put = s.calls.find((c) => c.method === 'PUT');
    const body = JSON.parse(String(put?.body));
    expect(Object.keys(body).sort()).toEqual(Object.keys(CONFIG).sort());
    expect(body.maTranRuiRo.nguong).toEqual({ THAP: 2, TRUNG_BINH: 4, CAO: 9 });
    expect(body.loaiTaiLieu).toEqual([{ ma: 'NOI_QUY', ten: 'Nội quy công trường', batBuoc: true }]);
    expect(body.thongSoQuanTrac).toEqual([{ ma: 'BUI', ten: 'Bụi', donVi: 'mg/m3' }, { ma: 'ON', ten: 'Tiếng ồn', donVi: 'dBA' }]);
  });

  it('mẫu danh mục: xem trước theo nhóm con, phát hành mẫu nháp, lập phiên bản mới cho mẫu hiệu lực', async () => {
    const s = mockServer({
      '/api/an-toan/cau-hinh': CONFIG_RESPONSE,
      '/api/an-toan/mau-kiem-tra': [
        { id: 't1', ma: 'KT-TUAN', phienBan: 2, ten: 'Kiểm tra tuần giả lập', nhom: 'AN_TOAN', tanSuat: 'HANG_TUAN', apDung: 'MOI_DU_AN', duAnIds: [], loaiMay: null, trangThai: 'NHAP',
          cacMuc: [{ id: 'm1', thuTu: 1, nhomCon: 'Giàn giáo', noiDung: 'Lan can đủ', mucDo: 'NGHIEM_TRONG', batBuocAnh: true }, { id: 'm2', thuTu: 2, nhomCon: null, noiDung: 'Biển báo', mucDo: 'NHE', batBuocAnh: false }] },
        { id: 't0', ma: 'KT-MT', phienBan: 1, ten: 'Vệ sinh môi trường giả lập', nhom: 'VE_SINH_MOI_TRUONG', tanSuat: 'HANG_TUAN', apDung: 'MOI_DU_AN', duAnIds: [], loaiMay: null, trangThai: 'HIEU_LUC', cacMuc: [] },
      ],
      'POST /api/an-toan/mau-kiem-tra/t1/hieu-luc': { id: 't1' },
      'POST /api/an-toan/mau-kiem-tra/t0/phien-ban-moi': { id: 't2' },
    });
    render(<SafetyConfigTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mẫu danh mục kiểm tra' }));
    expect(await screen.findByText('Kiểm tra tuần giả lập')).toBeTruthy();
    fireEvent.click(screen.getAllByText('Xem trước')[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Giàn giáo')).toBeTruthy();
    expect(within(dialog).getByText('Chung')).toBeTruthy();
    expect(within(dialog).getByText(/không đạt phải có ảnh/)).toBeTruthy();
    fireEvent.click(within(dialog).getByLabelText('Đóng'));
    fireEvent.click(screen.getByText('Phát hành'));
    fireEvent.click(screen.getByText('Phiên bản mới'));
    await waitFor(() => expect(s.calls.filter((c) => c.method === 'POST').map((c) => c.url).sort()).toEqual(['/api/an-toan/mau-kiem-tra/t0/phien-ban-moi', '/api/an-toan/mau-kiem-tra/t1/hieu-luc']));
  });

  it('huấn luyện: nhóm đối tượng, yêu cầu trống thì ghi "chưa có quy định được nhập", màn hình ghi rõ chưa đối chiếu', async () => {
    mockServer({
      '/api/an-toan/cau-hinh': CONFIG_RESPONSE,
      '/api/an-toan/nhom-huan-luyen': { danhSach: [], ghiChuPhapLy: 'Chưa có quy định được nhập (pháp chế nhập tham số của quy tắc).', trangThaiPhapLy: 'CHUA-DOI-CHIEU' },
      '/api/an-toan/yeu-cau-huan-luyen': { danhSach: [], ghiChuPhapLy: 'Chưa có quy định được nhập (pháp chế nhập tham số của quy tắc).', maQuyTac: 'PL-67-HUAN-LUYEN-AN-TOAN', trangThaiPhapLy: 'CHUA-DOI-CHIEU' },
    });
    render(<SafetyConfigTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Huấn luyện' }));
    expect(await screen.findByText(/Nhóm đối tượng huấn luyện \(chưa đối chiếu văn bản gốc\)/)).toBeTruthy();
    expect(screen.getAllByText(/Chưa có quy định được nhập/).length).toBeGreaterThan(0);
    expect(screen.getByText(/pháp chế nhập. Phần mềm không tự đặt/)).toBeTruthy();
  });
});
