// M30-12 (docs/63 mục 6.5, 6.7, 6.9; kiểm thử mục 7 số 12, 13, 15 — phần giao diện; PL-17, PL-45): màn hình Lịch, Lịch của tôi, Quản trị lịch.
// Dữ liệu giả lập tự soạn. Máy chủ (M30-11) quyết định quyền; giao diện chỉ vẽ lại và không tự mở rộng quyền.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ADMIN_TAB_PERMISSION, visibleAdminTabs } from '../../app/web/src/admin/model';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { AccountPage } from '../../app/web/src/pages/ExternalPortalPage';
import { CalendarPage } from '../../app/web/src/pages/CalendarPage';
import { CalendarAdminTab, CalendarFeedCard } from '../../app/web/src/pages/CalendarSettings';
import { MeetingFormPage } from '../../app/web/src/pages/MeetingFormPage';
import { parseRoute } from '../../app/web/src/router';
import {
  addDays, allDayItems, calendarQuery, calendarRange, daysBetween, feedFullUrl, hashDateTime, itemHref, itemsInHour, itemsOnDay, itemTimeText,
  lichConfigProblem, newMeetingHash, rangeTitle, shiftAnchor, todayVn, vnTime, vnYmd, DEFAULT_CALENDAR_FILTER,
  type CalendarItem,
} from '../../app/web/src/work/calendar';
import { mockServer } from './helpers';

const USER = '11111111-1111-4111-8111-111111111111';
const MEETING = '33333333-3333-4333-8333-333333333333';
const TASK = '44444444-4444-4444-8444-444444444444';
const UNIT = '55555555-5555-4555-8555-555555555555';
const PROJECT = '66666666-6666-4666-8666-666666666666';
const FEED = '77777777-7777-4777-8777-777777777777';
const SECRET_PATH = '/api/lich/ics/MA-BI-MAT-GIA-LAP-0123456789.ics';

function user(quyen: string[]) {
  return { id: USER, hoTen: 'Kỹ sư giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: null, quyen }] };
}

function item(over: Partial<CalendarItem> = {}): CalendarItem {
  return {
    khoa: `CUOC_HOP-${MEETING}`,
    nguon: 'CUOC_HOP',
    doiTuongId: MEETING,
    tieuDe: 'Giao ban tuần giả lập',
    caNgay: false,
    batDau: '2026-12-08T02:00:00.000Z',
    ketThuc: '2026-12-08T03:30:00.000Z',
    tuNgay: null,
    denNgay: null,
    diaDiem: 'Phòng họp giả lập',
    duongDan: `cuoc-hop/${MEETING}`,
    ban: false,
    mo: false,
    rieng: false,
    capNhat: '2026-12-01T00:00:00.000Z',
    ...over,
  };
}

const TASK_ITEM = item({
  khoa: `HAN_VIEC-${TASK}`, nguon: 'HAN_VIEC', doiTuongId: TASK, tieuDe: 'Nộp hồ sơ giả lập', caNgay: true, batDau: null, ketThuc: null,
  tuNgay: '2026-12-08', denNgay: '2026-12-08', diaDiem: null, duongDan: `cong-viec/${TASK}`,
});
const BUSY_ITEM = item({ khoa: 'CUOC_HOP-an', doiTuongId: null, tieuDe: 'Bận', diaDiem: null, duongDan: null, ban: true, batDau: '2026-12-08T07:00:00.000Z', ketThuc: '2026-12-08T08:00:00.000Z' });
const HOLIDAY_ITEM = item({ khoa: 'NGAY_LE-1', nguon: 'NGAY_LE', doiTuongId: 'le', tieuDe: 'Ngày lễ giả lập', caNgay: true, batDau: null, ketThuc: null, tuNgay: '2026-12-09', denNgay: '2026-12-09', diaDiem: null, duongDan: null });
const DIM_ITEM = item({ khoa: 'CUOC_HOP-mo', doiTuongId: 'mo', tieuDe: 'Họp đã từ chối', mo: true, batDau: '2026-12-10T02:00:00.000Z', ketThuc: '2026-12-10T03:00:00.000Z', duongDan: 'cuoc-hop/mo' });

function view(muc: CalendarItem[], over: Record<string, unknown> = {}) {
  return { phamVi: 'CA_NHAN', ma: USER, tu: '2026-11-30', den: '2027-01-03', muc, ...over };
}

function feedState(over: Record<string, unknown> = {}) {
  return { id: FEED, hop: true, hanViec: true, nghi: true, cheDo: 'DAY_DU', taoLuc: '2026-12-01T01:00:00.000Z', docGanNhat: null, soLanDoc: 0, ...over };
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M30-12: hàm thuần của lịch', () => {
  it('khoảng xem theo chế độ: tháng bắt đầu từ thứ hai, tuần thứ hai đến chủ nhật, ngày một ngày', () => {
    // 01/12/2026 là thứ ba; 31/12/2026 là thứ năm.
    expect(calendarRange('THANG', '2026-12-15')).toEqual({ tu: '2026-11-30', den: '2027-01-03' });
    expect(calendarRange('TUAN', '2026-12-09')).toEqual({ tu: '2026-12-07', den: '2026-12-13' });
    expect(calendarRange('NGAY', '2026-12-09')).toEqual({ tu: '2026-12-09', den: '2026-12-09' });
    expect(daysBetween('2026-11-30', '2027-01-03')).toHaveLength(35);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('nút trước/sau: tháng giữ ngày 1 và qua năm đúng; tiêu đề kỳ', () => {
    expect(shiftAnchor('THANG', '2026-12-15', 1)).toBe('2027-01-01');
    expect(shiftAnchor('THANG', '2026-01-20', -1)).toBe('2025-12-01');
    expect(shiftAnchor('TUAN', '2026-12-09', -1)).toBe('2026-12-02');
    expect(shiftAnchor('NGAY', '2026-12-31', 1)).toBe('2027-01-01');
    expect(rangeTitle('THANG', '2026-12-15')).toBe('Tháng 12/2026');
    expect(rangeTitle('TUAN', '2026-12-09')).toBe('07/12/2026 – 13/12/2026');
    expect(rangeTitle('NGAY', '2026-12-09')).toBe('T4, 09/12/2026');
  });

  it('giờ Việt Nam: mục 17:00 giờ UTC thuộc ngày hôm sau; hôm nay tính theo giờ Việt Nam', () => {
    expect(vnYmd('2026-12-08T17:30:00.000Z')).toBe('2026-12-09');
    expect(vnTime('2026-12-08T02:00:00.000Z')).toBe('09:00');
    expect(todayVn(new Date('2026-12-08T17:30:00.000Z'))).toBe('2026-12-09');
  });

  it('mục rơi đúng ngày và đúng ô giờ; mục cả ngày tách riêng; họp qua đêm chiếm cả hai ngày', () => {
    const items = [item(), TASK_ITEM, BUSY_ITEM, HOLIDAY_ITEM];
    expect(itemsOnDay(items, '2026-12-08').map((x) => x.khoa)).toEqual([`CUOC_HOP-${MEETING}`, `HAN_VIEC-${TASK}`, 'CUOC_HOP-an']);
    expect(allDayItems(items, '2026-12-08').map((x) => x.khoa)).toEqual([`HAN_VIEC-${TASK}`]);
    expect(itemsInHour(items, '2026-12-08', 9).map((x) => x.khoa)).toEqual([`CUOC_HOP-${MEETING}`]);
    expect(itemsInHour(items, '2026-12-08', 14).map((x) => x.khoa)).toEqual(['CUOC_HOP-an']);
    const overnight = item({ batDau: '2026-12-08T15:00:00.000Z', ketThuc: '2026-12-08T18:00:00.000Z' });
    expect(itemsOnDay([overnight], '2026-12-08')).toHaveLength(1);
    expect(itemsOnDay([overnight], '2026-12-09')).toHaveLength(1);
    expect(itemTimeText(item())).toBe('09:00–10:30');
    expect(itemTimeText(TASK_ITEM)).toBe('Cả ngày');
  });

  it('mục Bận hoặc không có đường dẫn không có liên kết; còn lại mở đúng đối tượng gốc', () => {
    expect(itemHref(BUSY_ITEM)).toBeNull();
    expect(itemHref(HOLIDAY_ITEM)).toBeNull();
    expect(itemHref(item())).toBe(`#/cuoc-hop/${MEETING}`);
    expect(itemHref(TASK_ITEM)).toBe(`#/cong-viec/${TASK}`);
  });

  it('đường dẫn API: cá nhân không gửi mã; đơn vị/dự án gửi mã; cờ nguồn đúng phạm vi', () => {
    const range = { tu: '2026-12-07', den: '2026-12-13' };
    expect(calendarQuery(DEFAULT_CALENDAR_FILTER, range)).toBe('/lich?phamVi=CA_NHAN&tu=2026-12-07&den=2026-12-13&hop=1&hanViec=1&nghi=1&ngayLe=1&viecToiGiao=0');
    expect(calendarQuery({ ...DEFAULT_CALENDAR_FILTER, phamVi: 'DON_VI', ma: UNIT }, range)).toBe(`/lich?phamVi=DON_VI&tu=2026-12-07&den=2026-12-13&ma=${UNIT}&hop=1&hanViec=1&nghi=1&ngayLe=1`);
    expect(calendarQuery({ ...DEFAULT_CALENDAR_FILTER, phamVi: 'DU_AN', ma: PROJECT, mocHopDong: true }, range)).toContain('mocHopDong=1');
  });

  it('tạo họp từ ô giờ: điền sẵn giờ bắt đầu, kết thúc sau một giờ, giữ dự án; chỉ nhận giờ đúng dạng', () => {
    const hash = newMeetingHash('2026-12-09', 14, PROJECT);
    expect(hash.startsWith('#/cuoc-hop/lap?')).toBe(true);
    expect(hashDateTime(hash, 'batDau')).toBe('2026-12-09T14:00');
    expect(hashDateTime(hash, 'ketThuc')).toBe('2026-12-09T15:00');
    expect(parseRoute(hash)).toEqual({ page: 'lap-cuoc-hop' });
    expect(hashDateTime('#/cuoc-hop/lap?batDau=bay-ba', 'batDau')).toBe('');
    expect(hashDateTime('#/cuoc-hop/lap?batDau=2026-13-45T10:00', 'batDau')).toBe('');
  });

  it('địa chỉ lịch, mục Lịch trong menu Công việc (không cho tài khoản ngoài), thẻ Quản trị theo LICH_CAU_HINH', () => {
    expect(parseRoute('#/cong-viec/lich')).toEqual({ page: 'lich' });
    expect(parseRoute('#/cong-viec/khoi-luong')).toEqual({ page: 'khoi-luong-viec' });
    const entry = MENU.flatMap((group) => group.items).find((row) => row.id === 'lich');
    expect(entry).toMatchObject({ label: 'Lịch' });
    expect(entry?.externalRoles).toBeUndefined();
    expect(entry?.mobile).toBeFalsy();
    const internal = visibleMenu({ vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: null, quyen: ['GIAO_VIEC'] }] });
    expect(internal.flatMap((group) => group.items.map((row) => row.id))).toContain('lich');
    const external = visibleMenu({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: PROJECT, quyen: ['GIAO_VIEC', 'CUOC_HOP_LAP'] }] });
    expect(external.flatMap((group) => group.items.map((row) => row.id))).not.toContain('lich');
    expect(ADMIN_TAB_PERMISSION['cong-viec-lich']).toBe('LICH_CAU_HINH');
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'NHAN_VIEN', duAnId: null, quyen: ['GIAO_VIEC'] }] })).not.toContain('cong-viec-lich');
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['LICH_CAU_HINH'] }] })).toContain('cong-viec-lich');
  });

  it('địa chỉ đầy đủ của đường dẫn lịch và kiểm tra cấu hình', () => {
    expect(feedFullUrl('/api/lich/ics/abc.ics', 'https://phanmem.example/')).toBe('https://phanmem.example/api/lich/ics/abc.ics');
    expect(lichConfigProblem({ ngayTruoc: 30, ngaySau: 180 })).toBeNull();
    expect(lichConfigProblem({ ngayTruoc: -1, ngaySau: 180 })).toMatch(/0 đến 366/);
    expect(lichConfigProblem({ ngayTruoc: 30, ngaySau: 0 })).toMatch(/1 đến 731/);
  });
});

describe('M30-12: màn hình Lịch', () => {
  function routes(extra: Record<string, unknown> = {}) {
    return {
      '/api/toi': user(['GIAO_VIEC', 'CUOC_HOP_LAP']),
      '/api/lich/pham-vi': { donVi: [{ id: UNIT, ten: 'Phòng kỹ thuật giả lập' }], duAn: [{ id: PROJECT, ten: 'Cầu giả lập' }] },
      '/api/lich': view([item(), TASK_ITEM, BUSY_ITEM, HOLIDAY_ITEM, DIM_ITEM]),
      ...extra,
    };
  }

  function useDay(day: string) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${day}T03:00:00.000Z`));
  }

  it('chế độ Tháng: mỗi mục hiện biểu tượng, chữ và màu theo nguồn; mục Bận không có liên kết; mục đã từ chối hiện mờ', async () => {
    useDay('2026-12-08');
    const { calls } = mockServer(routes());
    render(<CalendarPage />);
    expect(await screen.findByRole('grid', { name: 'Lịch tháng' })).toBeTruthy();
    const link = await screen.findByRole('link', { name: /Họp: Giao ban tuần giả lập/ });
    expect(link.getAttribute('href')).toBe(`#/cuoc-hop/${MEETING}`);
    expect(link.getAttribute('style')).toContain('--lich-mau');
    expect(link.querySelector('svg')).not.toBeNull();
    const busy = screen.getAllByLabelText(/^Bận, /)[0];
    expect(busy.tagName).toBe('SPAN');
    expect(busy.getAttribute('href')).toBeNull();
    expect(screen.getByLabelText(/Họp: Họp đã từ chối/).className).toContain('lich-mo');
    expect(screen.getByLabelText(/Ngày lễ: Ngày lễ giả lập/).tagName).toBe('SPAN');
    expect(screen.getByRole('list', { name: 'Chú giải màu và biểu tượng' })).toBeTruthy();
    const first = calls.find((call) => call.url.startsWith('/api/lich?'));
    expect(first?.url).toContain('phamVi=CA_NHAN');
    expect(first?.url).toContain('tu=2026-11-30');
    expect(first?.url).toContain('den=2027-01-03');
  });

  it('bấm số ngày trong tháng chuyển sang chế độ Ngày của ngày đó; nút Hôm nay, trước, sau đổi kỳ', async () => {
    useDay('2026-12-08');
    mockServer(routes());
    render(<CalendarPage />);
    await screen.findByRole('grid', { name: 'Lịch tháng' });
    expect(screen.getByText('Tháng 12/2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tháng sau' }));
    expect(await screen.findByText('Tháng 1/2027')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hôm nay' }));
    expect(await screen.findByText('Tháng 12/2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xem ngày 09/12/2026' }));
    expect(await screen.findByText('T4, 09/12/2026')).toBeTruthy();
    expect(screen.getByRole('grid', { name: 'Lịch ngày' })).toBeTruthy();
  });

  it('chế độ Tuần: ô giờ trống bấm được và mở form lập họp điền sẵn giờ; mục có giờ nằm đúng ô', async () => {
    useDay('2026-12-08');
    mockServer(routes());
    render(<CalendarPage />);
    await screen.findByRole('grid', { name: 'Lịch tháng' });
    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));
    const grid = await screen.findByRole('grid', { name: 'Lịch tuần' });
    const slot = grid.querySelector('[data-ngay="2026-12-08"][data-gio="9"]') as HTMLElement;
    expect(within(slot).getByRole('link', { name: /Họp: Giao ban tuần giả lập/ })).toBeTruthy();
    const create = within(grid).getByRole('link', { name: 'Tạo cuộc họp lúc 14:00 ngày 09/12/2026' });
    const target = create.getAttribute('href') ?? '';
    expect(hashDateTime(target, 'batDau')).toBe('2026-12-09T14:00');
    expect(hashDateTime(target, 'ketThuc')).toBe('2026-12-09T15:00');
  });

  it('không có quyền lập họp thì ô giờ trống không có liên kết tạo', async () => {
    useDay('2026-12-08');
    mockServer(routes({ '/api/toi': user(['GIAO_VIEC']) }));
    render(<CalendarPage />);
    await screen.findByRole('grid', { name: 'Lịch tháng' });
    fireEvent.click(screen.getByRole('button', { name: 'Ngày' }));
    const grid = await screen.findByRole('grid', { name: 'Lịch ngày' });
    expect(within(grid).queryAllByRole('link', { name: /^Tạo cuộc họp lúc/ })).toHaveLength(0);
    expect(screen.queryByRole('link', { name: 'Tạo cuộc họp' })).toBeNull();
  });

  it('lịch Đơn vị và Dự án phải chọn trước khi tải; chọn xong gửi mã; máy chủ từ chối thì hiện lý do, không tự mở quyền', async () => {
    useDay('2026-12-08');
    const { calls } = mockServer(
      routes({
        '/api/lich': (_init: RequestInit | undefined, url: string) =>
          url.includes(`ma=${PROJECT}`) ? { status: 403, body: { message: 'Bạn không có vai trò ở dự án này.' } } : { body: view([item({ khoa: 'VANG-1', nguon: 'VANG', tieuDe: 'Vắng', caNgay: true, batDau: null, ketThuc: null, tuNgay: '2026-12-08', denNgay: '2026-12-08', diaDiem: null, duongDan: null })], { phamVi: 'DON_VI', ma: UNIT }) },
      }),
    );
    render(<CalendarPage />);
    await screen.findByRole('grid', { name: 'Lịch tháng' });
    fireEvent.click(screen.getByRole('button', { name: 'Lịch đơn vị' }));
    expect(await screen.findByText('Chọn một đơn vị để xem lịch.')).toBeTruthy();
    const before = calls.filter((call) => call.url.includes('phamVi=DON_VI')).length;
    expect(before).toBe(0);
    fireEvent.change(await screen.findByLabelText('Đơn vị'), { target: { value: UNIT } });
    expect(await screen.findByLabelText('Vắng: Vắng, Cả ngày')).toBeTruthy();
    expect(screen.queryByText(/Nghỉ ốm|Nghỉ phép/)).toBeNull();
    expect(calls.some((call) => call.url.includes('phamVi=DON_VI') && call.url.includes(`ma=${UNIT}`))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Lịch dự án' }));
    fireEvent.change(await screen.findByLabelText('Dự án'), { target: { value: PROJECT } });
    expect(await screen.findByText('Bạn không có vai trò ở dự án này.')).toBeTruthy();
  });

  it('tắt một nguồn thì tải lại với cờ tắt', async () => {
    useDay('2026-12-08');
    const { calls } = mockServer(routes());
    render(<CalendarPage />);
    await screen.findByRole('grid', { name: 'Lịch tháng' });
    fireEvent.click(screen.getByLabelText('Hạn việc'));
    await waitFor(() => expect(calls.some((call) => call.url.includes('hanViec=0'))).toBe(true));
  });

  it('điện thoại: danh sách theo ngày, mặc định chế độ Ngày, có nút ngày trước/sau, không dùng lưới', async () => {
    useDay('2026-12-08');
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    mockServer(routes());
    render(<CalendarPage />);
    const list = await screen.findByLabelText('Lịch theo ngày');
    expect(screen.queryByRole('grid')).toBeNull();
    expect(within(list).getByText('T3, 08/12/2026')).toBeTruthy();
    expect(within(list).getByRole('link', { name: /Họp: Giao ban tuần giả lập/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ngày sau' }));
    expect(await screen.findByRole('heading', { name: 'T4, 09/12/2026' })).toBeTruthy();
    expect(await screen.findByLabelText(/Ngày lễ: Ngày lễ giả lập/)).toBeTruthy();
  });

  it('ở 390px và 1280px khung lịch cuộn ngang trong khung riêng, trang không tràn ngang (kiểu dáng)', () => {
    const css = readFileSync(join(process.cwd(), 'app/web/src/work/calendar.css'), 'utf8');
    expect(css).toMatch(/\.lich-khung\s*\{[^}]*overflow-x:\s*auto/);
    expect(css).toMatch(/@media \(max-width: 899px\)[\s\S]*min-height: 44px/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });
});

describe('M30-12: trang cá nhân — Lịch của tôi (đường dẫn lịch ngoài)', () => {
  it('công ty chưa bật đồng bộ thì chỉ hiện dòng báo, không có nút tạo', async () => {
    mockServer({ '/api/lich/duong-dan': { batDongBo: false, nhac: 'Cảnh báo PL-45', duongDan: null } });
    render(<CalendarFeedCard />);
    expect(await screen.findByText('Công ty chưa bật đồng bộ lịch ra ngoài.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Tạo đường dẫn/ })).toBeNull();
  });

  it('tạo đường dẫn: hiện mã một lần kèm cảnh báo và hướng dẫn Google/Outlook; đóng rồi không còn mã; trạng thái không lộ mã', async () => {
    let created = false;
    const { calls } = mockServer({
      'POST /api/lich/duong-dan': () => {
        created = true;
        return { body: { ...feedState(), maBiMat: 'MA-BI-MAT-GIA-LAP-0123456789', duongDan: SECRET_PATH, nhac: 'Mã này chỉ hiện một lần.' } };
      },
      '/api/lich/duong-dan': () => ({ body: { batDongBo: true, nhac: 'Cảnh báo dữ liệu đi ra ngoài PL-45', duongDan: created ? feedState() : null } }),
    });
    render(<CalendarFeedCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tạo đường dẫn lịch' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Ai có đường dẫn này đều xem được lịch của anh\/chị/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Mức chi tiết'), { target: { value: 'CHI_BAN' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo đường dẫn' }));
    const code = await within(dialog).findByTestId('duong-dan-lich');
    expect(code.textContent).toBe(`${window.location.origin}${SECRET_PATH}`);
    expect(within(dialog).getByText(/Google Calendar:/)).toBeTruthy();
    expect(within(dialog).getByText(/Outlook:/)).toBeTruthy();
    expect(within(dialog).getByText(/chỉ hiện một lần/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Sao chép' })).toBeTruthy();
    const post = calls.find((call) => call.method === 'POST');
    expect(JSON.parse(String(post?.body))).toEqual({ hop: true, hanViec: true, nghi: true, cheDo: 'CHI_BAN' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đã lưu, đóng' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText(/Đang có một đường dẫn lịch/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('MA-BI-MAT-GIA-LAP');
    expect(localStorage.length).toBe(0);
  });

  it('phải chọn ít nhất một loại mục; có đường dẫn thì có nút Thu hồi gọi máy chủ', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { calls } = mockServer({
      'POST /api/lich/duong-dan/thu-hoi': { body: { daThuHoi: 1 } },
      '/api/lich/duong-dan': { batDongBo: true, nhac: 'Cảnh báo', duongDan: feedState({ docGanNhat: '2026-12-05T01:00:00.000Z', soLanDoc: 4 }) },
    });
    render(<CalendarFeedCard />);
    expect(await screen.findByText('4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tạo lại đường dẫn' }));
    const dialog = await screen.findByRole('dialog');
    for (const name of ['Cuộc họp', 'Hạn việc', 'Ngày nghỉ']) fireEvent.click(within(dialog).getByLabelText(name));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo đường dẫn' }));
    expect(await within(dialog).findByText('Hãy chọn ít nhất một loại mục đưa ra lịch ngoài.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST' && call.url === '/api/lich/duong-dan')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    fireEvent.click(screen.getByRole('button', { name: 'Thu hồi' }));
    await waitFor(() => expect(calls.some((call) => call.url === '/api/lich/duong-dan/thu-hoi' && call.method === 'POST')).toBe(true));
  });

  it('trang tài khoản của người trong công ty có khối Lịch của tôi; tài khoản ngoài thì không', async () => {
    mockServer({ '/api/lich/duong-dan': { batDongBo: false, nhac: '', duongDan: null }, '/api/toi': user([]) });
    const { unmount } = render(<AccountPage me={{ hoTen: 'A', tenDangNhap: 'a' } as never} />);
    expect(await screen.findByText('Lịch của tôi')).toBeTruthy();
    unmount();
    render(<AccountPage me={{ hoTen: 'B', tenDangNhap: 'b', taiKhoanNgoai: true } as never} />);
    expect(screen.queryByText('Lịch của tôi')).toBeNull();
  });
});

describe('M30-12: Quản trị → Công việc và lịch', () => {
  function adminRoutes(extra: Record<string, unknown> = {}) {
    return {
      '/api/lich/cau-hinh': { dongBoRaNgoai: false, ngayTruoc: 30, ngaySau: 180, thanhVienXemLichDonVi: true, nhac: 'Khi bật, dữ liệu đi ra ngoài công ty (PL-17, PL-45, CHUA-DOI-CHIEU).' },
      '/api/lich/duong-dan/tat-ca': [{ ...feedState(), hoTen: 'Nguyễn Giả Lập', nguoiDungId: USER, maBiMat: 'KHONG-DUOC-HIEN', tokenHash: 'KHONG-DUOC-HIEN' }],
      '/api/cuoc-hop/cau-hinh': { loai: [{ ma: 'KHAC', ten: 'Khác' }], mocNhacPhut: [15], mocNhacNgayCoNguoiNgoai: 1, luuVaoKho: true, cuaSoVaoHopPhut: 15, ngayNhacChuaGhi: 2 },
      '/api/cau-hinh/khoi-luong-viec': { nguongTaiPhanVan: 10000, nguongSoViecMo: null, phutMacDinh: null, soTuanXem: 2, soNgayNghiNhacChuyenGiao: 3, phutLamMoiNgay: 480 },
      ...extra,
    };
  }

  it('hiện dòng nhắc PL-17/PL-45, lưu cấu hình lịch đúng thân yêu cầu, danh sách đường dẫn không lộ mã', async () => {
    const { calls } = mockServer(adminRoutes({ 'PUT /api/lich/cau-hinh': { body: {} } }));
    render(<CalendarAdminTab />);
    expect(await screen.findByText(/PL-17, PL-45, CHUA-DOI-CHIEU/)).toBeTruthy();
    expect(await screen.findByText('Nguyễn Giả Lập')).toBeTruthy();
    expect(document.body.textContent).not.toContain('KHONG-DUOC-HIEN');
    fireEvent.click(screen.getByLabelText(/Cho phép mỗi người tạo đường dẫn lịch/));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình lịch' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'PUT' && call.url === '/api/lich/cau-hinh')).toBe(true));
    const put = calls.find((call) => call.method === 'PUT' && call.url === '/api/lich/cau-hinh');
    expect(JSON.parse(String(put?.body))).toEqual({ dongBoRaNgoai: true, ngayTruoc: 30, ngaySau: 180, thanhVienXemLichDonVi: true });
    expect(await screen.findByText('Đã lưu cấu hình lịch.')).toBeTruthy();
  });

  it('số ngày sai thì báo lỗi, không gọi máy chủ', async () => {
    const { calls } = mockServer(adminRoutes());
    render(<CalendarAdminTab />);
    const before = await screen.findByLabelText('Đưa vào lịch ngoài: số ngày sau hôm nay');
    fireEvent.change(before, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình lịch' }));
    expect(await screen.findByText(/1 đến 731/)).toBeTruthy();
    expect(calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('thu hồi đường dẫn của người khác gọi đúng địa chỉ', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { calls } = mockServer(adminRoutes({ [`POST /api/lich/duong-dan/${FEED}/thu-hoi`]: { body: {} } }));
    render(<CalendarAdminTab />);
    await screen.findByText('Nguyễn Giả Lập');
    const row = screen.getByText('Nguyễn Giả Lập').closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Thu hồi' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === `/api/lich/duong-dan/${FEED}/thu-hoi`)).toBe(true));
  });

  it('cấu hình cuộc họp và khối lượng việc lưu đúng thân yêu cầu (ô trống = không ngưỡng)', async () => {
    const { calls } = mockServer(adminRoutes({ 'PUT /api/cuoc-hop/cau-hinh': { body: {} }, 'PUT /api/cau-hinh/khoi-luong-viec': { body: {} } }));
    render(<CalendarAdminTab />);
    const minutes = await screen.findByLabelText(/Nhắc trước giờ họp/);
    fireEvent.change(minutes, { target: { value: '15, 60' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình cuộc họp' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'PUT' && call.url === '/api/cuoc-hop/cau-hinh')).toBe(true));
    expect(JSON.parse(String(calls.find((call) => call.url === '/api/cuoc-hop/cau-hinh' && call.method === 'PUT')?.body))).toEqual({
      loai: [{ ma: 'KHAC', ten: 'Khác' }], mocNhacPhut: [60, 15], mocNhacNgayCoNguoiNgoai: 1, luuVaoKho: true, cuaSoVaoHopPhut: 15, ngayNhacChuaGhi: 2,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình khối lượng việc' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'PUT' && call.url === '/api/cau-hinh/khoi-luong-viec')).toBe(true));
    expect(JSON.parse(String(calls.find((call) => call.url === '/api/cau-hinh/khoi-luong-viec' && call.method === 'PUT')?.body))).toEqual({
      nguongTaiPhanVan: 10000, nguongSoViecMo: null, phutMacDinh: null, soTuanXem: 2, soNgayNghiNhacChuyenGiao: 3, phutLamMoiNgay: 480,
    });
  });
});

describe('M30-12: form lập cuộc họp nhận giờ từ ô lịch', () => {
  it('mở từ ô giờ trống thì điền sẵn bắt đầu và kết thúc', async () => {
    window.location.hash = newMeetingHash('2026-12-09', 14);
    mockServer({
      '/api/toi': user(['CUOC_HOP_LAP']),
      '/api/don-vi': [],
      '/api/du-an': [],
      '/api/cuoc-hop/cau-hinh': { loai: [{ ma: 'KHAC', ten: 'Khác' }] },
    });
    render(<MeetingFormPage id={null} />);
    const start = (await screen.findByLabelText(/Bắt đầu/)) as HTMLInputElement;
    expect(start.value).toBe('2026-12-09T14:00');
    expect((screen.getByLabelText(/Kết thúc/) as HTMLInputElement).value).toBe('2026-12-09T15:00');
  });
});
