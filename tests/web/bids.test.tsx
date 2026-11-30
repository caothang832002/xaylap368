// M17-4 (docs/51 mục M17.6): màn hình mục menu "Đấu thầu" — danh sách cơ hội (ô số, hạn nộp tô màu, cột theo trạng thái) và chi tiết cơ hội
// (đối chiếu năng lực và cảnh báo, trình quyết định tham gia, hồ sơ nộp, kết quả, chuyển thành dự án). Giao diện không tự quyết quyền, không
// tự tính tiền, không tự tính cảnh báo: máy chủ đã có kiểm thử M17 số 1–8 (tests/server/bids.test.ts, capability.test.ts…). Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  bidActions,
  bidKpis,
  bidsByStatus,
  bidReminderPath,
  deadlineInfo,
  EMPTY_OPPORTUNITY_FORM,
  filterBids,
  formatVietnamDateTime,
  opportunityPayload,
  requirementLines,
  vietnamDateTimeToIso,
  vietnamToday,
  type BidDetail,
  type BidSummary,
} from '../../app/web/src/bidding/model';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { BidDetailPage, BidListPage } from '../../app/web/src/pages/BidsPage';
import { sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = null) => ({ vaiTro, duAnId, quyen });
const PLANNER = { id: 'u-kh', vaiTro: [role('PHONG_KE_HOACH', ['DAU_THAU_XEM', 'DAU_THAU_SUA', 'GIA_DU_THAU_SUA', 'GIA_DU_THAU_XEM', 'NANG_LUC_XEM', 'NANG_LUC_SUA'])], quyenCapRieng: [] };
const DIRECTOR = { id: 'u-bgd', vaiTro: [role('BAN_GIAM_DOC', ['DAU_THAU_XEM', 'DAU_THAU_CHUYEN_DU_AN', 'NANG_LUC_XEM'])], quyenCapRieng: [] };
const ENGINEER = { id: 'u-kt', vaiTro: [role('KY_THUAT_HIEN_TRUONG', ['DU_AN_XEM'], 'p1')], quyenCapRieng: [] };
// 30/11/2026 10:00 giờ Việt Nam.
const NOW = new Date('2026-11-30T03:00:00.000Z');

const bid = (change: Partial<BidSummary>): BidSummary => ({
  id: 'b1', ma: 'CH-01', tenGoiThau: 'Gói thầu giả lập số 1', tenDuAn: 'Dự án đường giả lập', benMoiThau: { id: 'pa1', ten: 'Ban quản lý giả lập' }, nguonVon: null,
  giaGoiThau: '95000000000', hanNop: '2026-12-02T02:00:00.000Z', ngayDongThau: '2026-12-02T00:00:00.000Z', trangThai: 'THEO_DOI', tenTrangThai: 'Đang theo dõi',
  giaTrung: null, ngayQuyetDinh: null, duAnId: null, ...change,
});
const LIST: BidSummary[] = [
  bid({}),
  bid({ id: 'b2', ma: 'CH-02', tenGoiThau: 'Gói cầu giả lập', hanNop: '2026-12-06T02:00:00.000Z', ngayDongThau: '2026-12-06T00:00:00.000Z', trangThai: 'THAM_GIA' }),
  bid({ id: 'b3', ma: 'CH-03', tenGoiThau: 'Gói nút giao', hanNop: '2027-01-20T02:00:00.000Z', ngayDongThau: '2027-01-20T00:00:00.000Z', trangThai: 'CHO_QUYET_DINH' }),
  bid({ id: 'b4', ma: 'CH-04', hanNop: '2026-11-01T02:00:00.000Z', ngayDongThau: '2026-11-01T00:00:00.000Z', trangThai: 'DA_NOP' }),
  bid({ id: 'b5', ma: 'CH-05', trangThai: 'TRUNG', giaTrung: '90000000000', ngayQuyetDinh: '2026-10-01T00:00:00.000Z', hanNop: '2026-09-01T02:00:00.000Z', ngayDongThau: '2026-09-01T00:00:00.000Z' }),
  bid({ id: 'b6', ma: 'CH-06', trangThai: 'TRUOT', ngayQuyetDinh: '2026-08-01T00:00:00.000Z', hanNop: '2026-07-01T02:00:00.000Z', ngayDongThau: '2026-07-01T00:00:00.000Z' }),
  bid({ id: 'b7', ma: 'CH-07', trangThai: 'TRUOT', ngayQuyetDinh: '2026-04-01T00:00:00.000Z', hanNop: '2026-03-01T02:00:00.000Z', ngayDongThau: '2026-03-01T00:00:00.000Z' }),
  bid({ id: 'b8', ma: 'CH-08', trangThai: 'TRUNG', ngayQuyetDinh: '2025-12-01T00:00:00.000Z', hanNop: '2025-11-01T02:00:00.000Z', ngayDongThau: '2025-11-01T00:00:00.000Z' }),
];

const detail = (change: Partial<BidDetail> = {}): BidDetail => ({
  ...bid({}),
  nguonTin: 'Mạng đấu thầu', hinhThucLuaChon: 'Đấu thầu rộng rãi', loaiHopDong: 'Đơn giá cố định', ngayPhatHanh: '2026-11-15T00:00:00.000Z', moThauLuc: null,
  hieuLucHoSoNgay: 120, baoDamDuThau: '900000000', baoDamHieuLucNgay: 150, baoLanhPhaiConHanToi: '2027-05-01T00:00:00.000Z',
  yeuCau: { hopDongTuongTu: { loaiCongTrinh: ['DUONG'], soLuong: 2, giaTriToiThieu: '90000000000', theoGiaTri: 'PHAN_368', soNam: 5 }, doanhThuBinhQuan: null, soNamDoanhThu: null, chungChi: ['HDXD_THI_CONG'], nhanSu: [], thietBi: [], ghiChu: null },
  lienDanh: [], nguoiPhuTrachId: null, ghiChuTrinh: null, lyDoDong: null, ketQua: null, phienDuyet: null,
  baoLanh: [{ id: 'g1', soThu: 'BL-GL-01', nganHang: { id: 'nh1', name: 'Ngân hàng giả lập' }, giaTri: '900000000', ngayPhatHanh: '2026-11-20T00:00:00.000Z', ngayHetHan: '2027-03-01T00:00:00.000Z', trangThai: 'HIEU_LUC', conHieuLuc: true, duAnId: null }],
  lamRo: [], hoSoNop: [], chuyenDuAn: null, ...change,
});
const CHECK = {
  loc: {
    moTaTieuChi: 'Tiêu chí: loại DUONG; hoàn thành từ năm 2021; giá trị phần 368 từ 90000000000 đồng; hạn tính tại ngày 02/12/2026.',
    congTrinh: [{ id: 'r1', ma: 'CT-01', ten: 'Đường giả lập A', loaiCongTrinh: 'DUONG', namHoanThanh: 2024, giaTriHopDong: '120000000000', giaTriPhan368: '95000000000' }],
    congTrinhKhongDat: [],
    chungChi: { conHan: [], canThay: [{ id: 'c1', loai: 'HDXD_THI_CONG', so: 'CC-GL-01', hang: 'I', ngayHetHan: '2026-12-01' }] },
    nhanSu: { conHan: [], canThay: [] },
    thietBi: { conHan: [], canThay: [] },
  },
  canhBao: [
    { ma: 'CHUNG_CHI_HET_HAN', noiDung: 'Chứng chỉ "Năng lực thi công" hết hạn trước ngày đóng thầu 02/12/2026, cần gia hạn hoặc thay.' },
    { ma: 'HOP_DONG_TUONG_TU', noiDung: 'Kho năng lực có 1 hợp đồng tương tự đạt yêu cầu, hồ sơ mời thầu yêu cầu 2.' },
    { ma: 'BAO_LANH_HET_HAN', noiDung: 'Bảo lãnh dự thầu hết hạn trước 01/05/2027 (ngày đóng thầu + 150 ngày hiệu lực yêu cầu).' },
  ],
};
const CAP_CONFIG = { loaiCongTrinh: [{ ma: 'DUONG', ten: 'Đường' }, { ma: 'CAU', ten: 'Cầu' }], loaiChungChi: [{ ma: 'HDXD_THI_CONG', ten: 'Năng lực thi công' }] };
const sent = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).map((c) => JSON.parse(String(c.body ?? '{}')));

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
  window.location.hash = '';
});

describe('M17-4: hàm thuần, đường dẫn, menu', () => {
  it('hạn nộp tô màu theo ngày đóng thầu (giờ Việt Nam): ≤ 3 ngày hoặc quá hạn đỏ, ≤ 7 ngày vàng; đã nộp thì không tô', () => {
    const today = vietnamToday(NOW);
    expect(today).toBe('2026-11-30');
    expect(vietnamToday(new Date('2026-11-30T18:00:00.000Z'))).toBe('2026-12-01'); // 01:00 sáng 1/12 giờ Việt Nam
    expect(deadlineInfo(LIST[0]!, today)).toEqual({ tone: 'loi', text: 'còn 2 ngày', days: 2 });
    expect(deadlineInfo(LIST[1]!, today)).toMatchObject({ tone: 'cho', text: 'còn 6 ngày' });
    expect(deadlineInfo(LIST[2]!, today)).toMatchObject({ tone: null, text: 'còn 51 ngày' });
    expect(deadlineInfo(bid({ ngayDongThau: '2026-11-28T00:00:00.000Z' }), today)).toMatchObject({ tone: 'loi', text: 'quá hạn 2 ngày' });
    expect(deadlineInfo(bid({ ngayDongThau: '2026-11-30T00:00:00.000Z' }), today)).toMatchObject({ tone: 'loi', text: 'hôm nay' });
    expect(deadlineInfo(LIST[3]!, today)).toMatchObject({ tone: null, text: '' });
  });

  it('ô số: đang theo dõi, sắp hạn nộp 7 ngày, đã nộp chờ kết quả, tỷ lệ trúng năm nay theo số gói (năm trước không tính)', () => {
    const k = bidKpis(LIST, '2026-11-30');
    expect(k).toEqual({ dangTheoDoi: 3, sapHanNop: 2, choKetQua: 1, tyLeTrungPhanVan: 3333, trung: 1, coKetQua: 3 });
    expect(bidKpis([], '2026-11-30').tyLeTrungPhanVan).toBeNull();
    const groups = bidsByStatus(LIST);
    expect(groups.TRUOT.map((r) => r.ma)).toEqual(['CH-06', 'CH-07']);
    expect(groups.HUY).toEqual([]);
    expect(filterBids(LIST, 'cau GIA').map((r) => r.ma)).toEqual(['CH-02']);
    expect(filterBids(LIST, 'ban quan ly').length).toBe(LIST.length);
  });

  it('biểu mẫu lập cơ hội: hạn nộp theo giờ Việt Nam, tiền là chuỗi số nguyên đồng, sai dạng báo lỗi tiếng Việt', () => {
    expect(vietnamDateTimeToIso('2026-12-15', '09:00')).toBe('2026-12-15T02:00:00.000Z');
    expect(formatVietnamDateTime('2026-12-15T02:00:00.000Z')).toBe('15/12/2026 09:00');
    const payload = opportunityPayload({ ...EMPTY_OPPORTUNITY_FORM, ma: ' CH-09 ', tenGoiThau: 'Gói 9', giaGoiThau: '95.000.000.000', hanNopNgay: '2026-12-15', hanNopGio: '09:00', hdSoLuong: '2', hdGiaTriToiThieu: '90.000.000.000', hdSoNam: '5', hdLoaiCongTrinh: ['DUONG'], chungChi: ['HDXD_THI_CONG'] });
    expect(payload).toMatchObject({ ma: 'CH-09', giaGoiThau: '95000000000', hanNop: '2026-12-15T02:00:00.000Z', benMoiThauId: null });
    expect(payload.yeuCau).toEqual({ hopDongTuongTu: { loaiCongTrinh: ['DUONG'], soLuong: 2, giaTriToiThieu: '90000000000', theoGiaTri: 'PHAN_368', soNam: 5 }, doanhThuBinhQuan: null, soNamDoanhThu: null, chungChi: ['HDXD_THI_CONG'], nhanSu: [], thietBi: [], ghiChu: null });
    expect(opportunityPayload({ ...EMPTY_OPPORTUNITY_FORM, ma: 'A', tenGoiThau: 'B', hanNopNgay: '2026-12-15' }).yeuCau.hopDongTuongTu).toBeNull();
    expect(() => opportunityPayload({ ...EMPTY_OPPORTUNITY_FORM, ma: 'A', tenGoiThau: 'B', hanNopNgay: '' })).toThrow('Phải ghi ngày hạn nộp.');
    expect(() => opportunityPayload({ ...EMPTY_OPPORTUNITY_FORM, ma: 'A', tenGoiThau: 'B', hanNopNgay: '2026-12-15', giaGoiThau: '1,5' })).toThrow(/Giá gói thầu phải là số nguyên đồng/);
  });

  it('nút theo trạng thái; tóm tắt yêu cầu năng lực; đường dẫn từ dòng nhắc DAU_THAU', () => {
    const all = { sua: true, chuyen: true, daChuyen: false };
    expect(bidActions('THEO_DOI', all)).toMatchObject({ sua: true, trinh: true, khongThamGia: true, nop: false, ketQua: false, chuyen: false });
    expect(bidActions('CHO_QUYET_DINH', all)).toMatchObject({ sua: false, trinh: false, khongThamGia: true });
    expect(bidActions('DA_NOP', all)).toMatchObject({ nop: true, ketQua: true, khongThamGia: false });
    expect(bidActions('TRUNG', all)).toMatchObject({ chuyen: true, sua: false, huy: false });
    expect(bidActions('TRUNG', { ...all, daChuyen: true }).chuyen).toBe(false);
    expect(bidActions('TRUNG', { sua: true, chuyen: false, daChuyen: false }).chuyen).toBe(false);
    expect(requirementLines(detail().yeuCau, { loaiCongTrinh: (m) => (m === 'DUONG' ? 'Đường' : m) })).toEqual([
      'Hợp đồng tương tự: 2 hợp đồng loại Đường, giá trị phần 368 từ 90.000.000.000 đồng, hoàn thành trong 5 năm gần nhất.',
      'Chứng chỉ năng lực: HDXD_THI_CONG.',
    ]);
    expect(bidReminderPath('b1', 'DAU_THAU:han-nop:b1:MOC-7')).toBe('dau-thau/co-hoi/b1');
    expect(bidReminderPath('lr1', 'DAU_THAU:lam-ro:lr1:QUA_HAN')).toBe('dau-thau');
    expect(sourcePath('DAU_THAU', 'b1', null, 'DAU_THAU:han-nop:b1:MOC-3')).toBe('dau-thau/co-hoi/b1');
    expect(sourcePath('DAU_THAU', 'c1', null, 'DAU_THAU:c1:MOC-30')).toBe('ho-so-nang-luc/chung-chi/c1');
  });

  it('#/dau-thau, #/dau-thau/cot, #/dau-thau/co-hoi/<mã>; mục menu "Đấu thầu" chỉ hiện với người có quyền đấu thầu', () => {
    expect(parseRoute('#/dau-thau')).toEqual({ page: 'dau-thau', view: 'bang' });
    expect(parseRoute('#/dau-thau/cot')).toEqual({ page: 'dau-thau', view: 'cot' });
    expect(parseRoute('#/dau-thau/co-hoi/b1')).toEqual({ page: 'co-hoi-du-thau', id: 'b1' });
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'dau-thau')!;
    expect(item.pages).toEqual(['dau-thau', 'co-hoi-du-thau', 'gia-du-thau']);
    expect(item.needsProject).toBeFalsy();
    const ids = (me: object) => visibleMenu(me as never).flatMap((g) => g.items.map((i) => i.id));
    expect(ids(PLANNER)).toContain('dau-thau');
    expect(ids(DIRECTOR)).toContain('dau-thau');
    expect(ids(ENGINEER)).not.toContain('dau-thau');
  });
});

describe('M17-4: màn hình Đấu thầu', () => {
  it('danh sách: ô số, hạn nộp tô màu, liên kết sang chi tiết; dạng cột theo trạng thái', async () => {
    mockServer({ '/api/toi': PLANNER, '/api/dau-thau/co-hoi': LIST });
    const { unmount } = render(<BidListPage view="bang" now={NOW} />);
    const table = await screen.findByRole('table', { name: 'Cơ hội dự thầu' });
    expect(screen.getByText('Đang theo dõi', { selector: '.ui-so-lieu-nhan' })).toBeInTheDocument();
    expect(screen.getByText('33,33%')).toBeInTheDocument();
    expect(screen.getByText('1/3 gói có kết quả')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'CH-01' })).toHaveAttribute('href', '#/dau-thau/co-hoi/b1');
    expect(within(table).getByText('còn 2 ngày')).toHaveClass('ui-nhan-loi');
    expect(within(table).getByText('còn 6 ngày')).toHaveClass('ui-nhan-cho');
    expect(screen.getByRole('button', { name: 'Lập cơ hội' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tìm'), { target: { value: 'nút giao' } });
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Cơ hội dự thầu' })).queryByText('CH-01')).toBeNull());
    unmount();
    render(<BidListPage view="cot" now={NOW} />);
    const board = await screen.findByLabelText('Cơ hội theo trạng thái');
    expect(within(board).getByLabelText('Trượt thầu: 2 cơ hội')).toBeInTheDocument();
    expect(within(board).getByLabelText('Đã nộp: 1 cơ hội')).toBeInTheDocument();
  });

  it('người chỉ xem không có nút lập; lập cơ hội gửi đúng nội dung rồi mở chi tiết', async () => {
    const { calls } = mockServer({
      '/api/toi': PLANNER,
      '/api/dau-thau/co-hoi': [],
      '/api/doi-tac': [{ id: 'pa1', code: 'DT-01', name: 'Ban quản lý giả lập' }],
      '/api/cau-hinh-nang-luc': CAP_CONFIG,
      'POST /api/dau-thau/co-hoi': () => ({ status: 201, body: detail({ id: 'b9', ma: 'CH-09' }) }),
    });
    render(<BidListPage view="bang" now={NOW} />);
    expect(await screen.findByText('Chưa có cơ hội dự thầu nào.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lập cơ hội' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Mã cơ hội'), { target: { value: 'CH-09' } });
    fireEvent.change(within(dialog).getByLabelText('Tên gói thầu'), { target: { value: 'Gói giả lập 9' } });
    fireEvent.change(within(dialog).getByLabelText('Hạn nộp — ngày'), { target: { value: '2026-12-15' } });
    await within(dialog).findByRole('option', { name: 'DT-01 – Ban quản lý giả lập' });
    fireEvent.change(within(dialog).getByLabelText('Bên mời thầu'), { target: { value: 'pa1' } });
    fireEvent.change(within(dialog).getByLabelText('Số hợp đồng tương tự'), { target: { value: '2' } });
    fireEvent.click(await within(dialog).findByLabelText('Đường'));
    fireEvent.click(within(dialog).getByLabelText('Năng lực thi công'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(window.location.hash).toBe('#/dau-thau/co-hoi/b9'));
    const [body] = sent(calls, 'POST', '/api/dau-thau/co-hoi');
    expect(body).toMatchObject({ ma: 'CH-09', tenGoiThau: 'Gói giả lập 9', benMoiThauId: 'pa1', hanNop: '2026-12-15T02:00:00.000Z' });
    expect(body.yeuCau.hopDongTuongTu).toEqual({ loaiCongTrinh: ['DUONG'], soLuong: 2, giaTriToiThieu: null, theoGiaTri: 'PHAN_368', soNam: null });
    expect(body.yeuCau.chungChi).toEqual(['HDXD_THI_CONG']);
  });

  it('người chỉ xem (ban giám đốc) không thấy nút "Lập cơ hội"', async () => {
    mockServer({ '/api/toi': DIRECTOR, '/api/dau-thau/co-hoi': LIST });
    render(<BidListPage view="bang" now={NOW} />);
    await screen.findByRole('table', { name: 'Cơ hội dự thầu' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Lập cơ hội' })).toBeNull());
  });

  it('chi tiết: khung đối chiếu năng lực hiện cảnh báo và mục "cần thay"; trình quyết định tham gia vẫn trình được và hiện cảnh báo (M17 số 2)', async () => {
    const { calls } = mockServer({
      '/api/toi': PLANNER,
      '/api/dau-thau/co-hoi/b1': detail(),
      '/api/dau-thau/co-hoi/b1/doi-chieu-nang-luc': CHECK,
      '/api/dau-thau/co-hoi/b1/gia-du-thau': { ghiChuCachTinh: 'Cấu trúc nội bộ đơn giản do phần mềm chọn.', giaDuThau: [] },
      '/api/cau-hinh-nang-luc': CAP_CONFIG,
      '/api/cau-hinh-dau-thau': { mocNhacHanNop: [7, 3, 1], lyDoTruot: [{ ma: 'GIA_CAO', ten: 'Giá dự thầu cao hơn' }] },
      '/api/luong-duyet': { lanTrinh: [] },
      'POST /api/dau-thau/co-hoi/b1/trinh-quyet-dinh': () => ({ status: 201, body: { ...detail({ trangThai: 'CHO_QUYET_DINH' }), canhBao: CHECK.canhBao } }),
    });
    render(<BidDetailPage id="b1" now={NOW} />);
    expect(await screen.findByRole('heading', { name: /CH-01 — Gói thầu giả lập số 1/ })).toBeInTheDocument();
    const warnings = await screen.findByRole('list', { name: 'Cảnh báo đối chiếu năng lực' });
    expect(within(warnings).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('CC-GL-01 (hết hạn 01/12/2026)')).toBeInTheDocument();
    expect(screen.getByText('1 công trình: CT-01')).toBeInTheDocument();
    expect(await screen.findByText('Hợp đồng tương tự: 2 hợp đồng loại Đường, giá trị phần 368 từ 90.000.000.000 đồng, hoàn thành trong 5 năm gần nhất.')).toBeInTheDocument();
    expect(screen.getByText('Chứng chỉ năng lực: Năng lực thi công.')).toBeInTheDocument();
    expect(screen.getByText('hết trước hạn yêu cầu')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chuyển thành dự án' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Trình quyết định tham gia' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Ghi chú trình'), { target: { value: ' Đề nghị tham gia ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Trình' }));
    expect(await screen.findByText('Đã trình, kèm cảnh báo (không chặn)')).toBeInTheDocument();
    expect(sent(calls, 'POST', '/api/dau-thau/co-hoi/b1/trinh-quyet-dinh')).toEqual([{ ghiChu: 'Đề nghị tham gia' }]);
  });

  it('người không có quyền xem kho năng lực: khung đối chiếu báo lý do, trang vẫn mở', async () => {
    mockServer({
      '/api/toi': { vaiTro: [role('PHONG_HOP_DONG', ['DAU_THAU_XEM'])], quyenCapRieng: [] },
      '/api/dau-thau/co-hoi/b1': detail(),
      '/api/dau-thau/co-hoi/b1/doi-chieu-nang-luc': () => ({ status: 403, body: { message: 'Bạn không có quyền thực hiện thao tác này (cần quyền NANG_LUC_XEM).' } }),
      '/api/luong-duyet': { lanTrinh: [] },
    });
    render(<BidDetailPage id="b1" now={NOW} />);
    expect(await screen.findByText(/Không xem được đối chiếu năng lực: Bạn không có quyền/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Trình quyết định tham gia' })).toBeNull());
  });

  it('đã nộp: ghi kết quả trượt chọn nhóm lý do cấu hình; lưu bản nộp hỏi xác nhận và gửi tệp kèm giá', async () => {
    const { calls } = mockServer({
      '/api/toi': PLANNER,
      '/api/dau-thau/co-hoi/b1': detail({ trangThai: 'DA_NOP', hoSoNop: [{ id: 's1', nopLuc: '2026-12-02T01:30:00.000Z', giaDuThau: '93000000000', giamGia: '1000000000', giaSauGiam: '92000000000', phuongAn: 'Phương án A, phiên bản 2', giaDuThauId: 'e1', bienNhan: null, tep: { tenTep: 'ho-so.zip', kichThuoc: 10, sha256: 'abc' }, luuLuc: '2026-12-02T01:40:00.000Z' }] }),
      '/api/dau-thau/co-hoi/b1/doi-chieu-nang-luc': CHECK,
      '/api/dau-thau/co-hoi/b1/gia-du-thau': { ghiChuCachTinh: 'Nội bộ.', giaDuThau: [{ id: 'e1', phuongAn: 'A', phienBan: 2, trangThai: 'DA_DUYET', ghiChu: null, soDong: 3, tong: { tongGia: '93000000000' } }] },
      '/api/cau-hinh-dau-thau': { mocNhacHanNop: [7, 3, 1], lyDoTruot: [{ ma: 'GIA_CAO', ten: 'Giá dự thầu cao hơn' }] },
      '/api/luong-duyet': { lanTrinh: [] },
      'POST /api/dau-thau/co-hoi/b1/ket-qua': () => ({ status: 201, body: detail({ trangThai: 'TRUOT' }) }),
      'POST /api/dau-thau/co-hoi/b1/ho-so-nop': () => ({ status: 201, body: { id: 's2' } }),
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<BidDetailPage id="b1" now={NOW} />);
    const subs = await screen.findByRole('table', { name: 'Hồ sơ nộp' });
    expect(within(subs).getByText('92.000.000.000')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Trình quyết định tham gia' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ghi kết quả' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Kết quả'), { target: { value: 'TRUOT' } });
    await within(dialog).findByRole('option', { name: 'Giá dự thầu cao hơn' });
    fireEvent.change(within(dialog).getByLabelText('Nhóm lý do'), { target: { value: 'GIA_CAO' } });
    fireEvent.change(within(dialog).getByLabelText('Ngày quyết định'), { target: { value: '2026-12-20' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/dau-thau/co-hoi/b1/ket-qua')).toEqual([{ ketQua: 'TRUOT', ngayQuyetDinh: '2026-12-20', nhomLyDo: 'GIA_CAO', nhaThauTrung: null, giaNhaThauTrung: null, ghiChu: null }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản đã nộp' }));
    dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: 'Phương án A, phiên bản 2' });
    // Ghi rõ ngày nộp: mặc định là hôm nay theo giờ Việt Nam nên bài không được phụ thuộc ngày chạy.
    fireEvent.change(within(dialog).getByLabelText('Ngày nộp'), { target: { value: '2026-11-30' } });
    fireEvent.change(within(dialog).getByLabelText('Giá dự thầu đã nộp'), { target: { value: 'e1' } });
    expect(within(dialog).getByLabelText('Giá dự thầu (đồng)')).toHaveValue('93000000000');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Chọn tệp bản đã nộp.');
    fireEvent.change(within(dialog).getByLabelText('Tệp bản đã nộp'), { target: { files: [new File(['x'], 'ban-nop.zip')] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/dau-thau/co-hoi/b1/ho-so-nop')).toBe(true));
    const form = calls.find((c) => c.url === '/api/dau-thau/co-hoi/b1/ho-so-nop')!.body as FormData;
    expect(form.get('giaDuThau')).toBe('93000000000');
    expect(form.get('giaDuThauId')).toBe('e1');
    expect(form.get('nopLuc')).toBe('2026-11-30T02:00:00.000Z');
  });

  it('trúng thầu: người có DAU_THAU_CHUYEN_DU_AN chuyển thành dự án; gửi lại báo đã có từ trước (M17 số 3 — một dự án)', async () => {
    let converted = false;
    const { calls } = mockServer({
      '/api/toi': DIRECTOR,
      '/api/dau-thau/co-hoi/b1': () => ({ body: detail({ trangThai: 'TRUNG', giaTrung: '90000000000', ketQua: { ngayQuyetDinh: '2026-12-20T00:00:00.000Z', giaTrung: '90000000000', nhomLyDo: null, ghiChu: null, nhaThauTrung: null, giaNhaThauTrung: null } }) }),
      '/api/dau-thau/co-hoi/b1/doi-chieu-nang-luc': CHECK,
      '/api/dau-thau/co-hoi/b1/gia-du-thau': { ghiChuCachTinh: 'Nội bộ.', giaDuThau: [] },
      '/api/cau-hinh-dau-thau': { mocNhacHanNop: [7, 3, 1], lyDoTruot: [] },
      '/api/luong-duyet': { lanTrinh: [] },
      'POST /api/dau-thau/co-hoi/b1/chuyen-du-an': () => {
        const body = { status: 201, body: { daCoTruoc: converted, duAn: { id: 'p9', code: 'CH-01', name: 'Dự án đường giả lập' }, hopDong: { id: 'h9', number: 'CH-01-HD' } } };
        converted = true;
        return body;
      },
    });
    render(<BidDetailPage id="b1" now={NOW} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Chuyển thành dự án' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chuyển thành dự án' }));
    expect(await within(dialog).findByText('Đã tạo dự án')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Mở dự án CH-01' })).toHaveAttribute('href', '#/du-an/p9');
    expect(sent(calls, 'POST', '/api/dau-thau/co-hoi/b1/chuyen-du-an')).toEqual([{ tenDuAn: 'Dự án đường giả lập' }]);
    fireEvent.click(within(dialog).getByRole('button', { name: /Đóng/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Chuyển thành dự án' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chuyển thành dự án' }));
    expect(await within(dialog).findByText('Gói này đã chuyển thành dự án từ trước')).toBeInTheDocument();
  });
});
