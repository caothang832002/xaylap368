// M24-6 (docs/57 mục 6.1, 6.3; kiểm thử M24 số 6 phần giao diện): màn hình Camera — thẻ Tổng quan, thẻ Ảnh tiến độ có trình chiếu tua nhanh
// tuần, khối "Ảnh camera hôm nay" trong màn hình lập nhật ký. Giao diện không tự tính: số KPI, ảnh đúng mốc giờ do máy chủ trả về.
// Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { CameraTodayPhotos } from '../../app/web/src/camera/TodayPhotos';
import {
  addDays, CAMERA_MENU_PERMISSIONS, daysBetween, frameDelayMs, groupByDay, hourBars, isCameraTab, MAX_RANGE_DAYS, nextFrame, slideFrames, vnDate,
  type CameraOverview, type ProgressPhoto, type ProgressRange,
} from '../../app/web/src/camera/model';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { CameraProjectPage, HourChart, ProgressTab } from '../../app/web/src/pages/CameraPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[], duAnId: string | null = 'p1') => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId, quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const CHIEF = role('u-cht', 'CHI_HUY_TRUONG', ['CAMERA_XEM', 'NHAT_KY_LAP']);
const ACCOUNTANT = role('u-kt', 'KE_TOAN', []);
const body = (b: unknown) => JSON.parse(String(b)) as Record<string, unknown>;
const sent = (server: ReturnType<typeof mockServer>, method: string) => server.calls.filter((c) => c.method === method);

const hours = Array.from({ length: 24 }, (_, gio) => ({ gio, vao: gio === 8 ? 7 : 0, ra: gio === 8 ? 4 : gio === 23 ? 1 : 0 }));
const OVERVIEW: CameraOverview = {
  duAnId: 'p1',
  ngay: '2026-12-02',
  kpi: { cameraHoatDong: 1, cameraTong: 2, matTinHieu: 1, canhBaoChoXacNhan: 2, doiChieuChoXem: 3 },
  camera: [
    { id: 'c1', ma: 'CAM-GL-01', ten: 'Camera cổng chính', viTri: 'Cổng phía bắc', mucDich: ['ANH_TIEN_DO', 'CONG_RA_VAO'], trangThai: 'HOAT_DONG', coTinHieuGanNhat: '2026-12-02T08:00:00.000Z', anhGanNhat: { anhId: 'a-last', tenTep: 'anh.png', luc: '2026-12-02T04:00:00.000Z' } },
    { id: 'c2', ma: 'CAM-GL-02', ten: 'Camera bãi vật liệu', viTri: null, mucDich: ['MAY_THI_CONG'], trangThai: 'MAT_TIN_HIEU', coTinHieuGanNhat: null, anhGanNhat: null },
  ],
  demXeTheoGio: hours,
};

const photo = (id: string, ngay: string, giovn: string, extra: Partial<ProgressPhoto> = {}): ProgressPhoto => ({
  suKienId: `ev-${id}`, ngay, luc: new Date(`${ngay}T${giovn}:00+07:00`).toISOString(), cameraId: 'c1', maCamera: 'CAM-GL-01', tenCamera: 'Camera cổng chính', anhId: id, tenTep: `${id}.png`, ...extra,
});
const range = (photos: ProgressPhoto[], moc: string | null = null): ProgressRange => ({ duAnId: 'p1', tuNgay: '2026-11-26', denNgay: '2026-12-02', moc, catBot: false, soAnh: photos.length, anhTienDo: photos });

const ALL = [photo('p-1', '2026-12-01', '07:00'), photo('p-2', '2026-12-01', '11:02'), photo('p-3', '2026-12-02', '10:55')];
/** Máy chủ giả: có mốc thì chỉ trả ảnh đúng mốc (máy chủ thật làm việc đó, giao diện chỉ hiện). */
const rangeHandler = (_init: RequestInit | undefined, url: string) => {
  const moc = new URL(url, 'http://x').searchParams.get('moc');
  return { body: moc === '11:00' ? range([ALL[1]!, ALL[2]!], '11:00') : moc === '07:00' ? range([ALL[0]!], '07:00') : range(ALL) };
};
const FILES = { '/api/tep/*': { ok: true } };

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:anh-gia-lap'), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M24-6: hàm thuần, đường dẫn, menu', () => {
  it('đường dẫn du-an/<mã>/camera/<thẻ>; mặc định thẻ Tổng quan; thẻ lạ về Tổng quan', () => {
    expect(parseRoute('#/du-an/p1/camera')).toEqual({ page: 'camera-du-an', id: 'p1', tab: 'tong-quan' });
    expect(parseRoute('#/du-an/p1/camera/anh-tien-do')).toEqual({ page: 'camera-du-an', id: 'p1', tab: 'anh-tien-do' });
    expect(parseRoute('#/du-an/p1/camera/khong-co')).toEqual({ page: 'camera-du-an', id: 'p1', tab: 'tong-quan' });
    expect(isCameraTab('anh-tien-do')).toBe(true);
    expect(isCameraTab('xyz')).toBe(false);
    expect(projectOfRoute({ page: 'camera-du-an', id: 'p1', tab: 'tong-quan' })).toBe('p1');
  });

  it('mục menu Camera: nhóm Thi công, cần chọn dự án, chỉ người có CAMERA_XEM; tài khoản ngoài không thấy', () => {
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'camera')!;
    expect(MENU.find((g) => g.items.includes(item))!.title).toBe('Thi công');
    expect(item.needsProject).toBe(true);
    expect(item.pages).toEqual(['camera-du-an']);
    expect(item.anyPermission).toEqual(CAMERA_MENU_PERMISSIONS);
    expect(item.path('p1')).toBe('du-an/p1/camera');
    expect(item.externalRoles).toBeUndefined();
    const ids = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.id));
    expect(ids(CHIEF)).toContain('camera');
    expect(ids(ACCOUNTANT)).not.toContain('camera');
    expect(ids({ ...CHIEF, taiKhoanNgoai: true })).not.toContain('camera');
  });

  it('biểu đồ: cột cao theo giá trị lớn nhất trong ngày; tổng vào, ra cộng đúng; ngày không có xe thì max = 0', () => {
    const { bars, max, tongVao, tongRa } = hourBars(hours);
    expect(max).toBe(7);
    expect([tongVao, tongRa]).toEqual([7, 5]);
    expect(bars[8]).toMatchObject({ caoVao: 100, caoRa: 57 });
    expect(bars[0]).toMatchObject({ caoVao: 0, caoRa: 0 });
    expect(hourBars(hours.map((h) => ({ ...h, vao: 0, ra: 0 }))).max).toBe(0);
  });

  it('gom ảnh theo ngày (ngày mới trước, trong ngày theo giờ); khung trình chiếu theo thứ tự thời gian tăng dần', () => {
    const groups = groupByDay([photo('a', '2026-12-01', '11:00'), photo('b', '2026-12-02', '07:00'), photo('c', '2026-12-01', '07:00')]);
    expect(groups.map((g) => g.ngay)).toEqual(['2026-12-02', '2026-12-01']);
    expect(groups[1]!.anh.map((p) => p.anhId)).toEqual(['c', 'a']);
    expect(slideFrames([photo('b', '2026-12-02', '07:00'), photo('a', '2026-12-01', '11:00')]).map((p) => p.anhId)).toEqual(['a', 'b']);
  });

  it('trình chiếu: khung kế tiếp, dừng ở khung cuối; tốc độ 1–10 ảnh/giây; khoảng ngày tối đa 6 tháng', () => {
    expect(nextFrame(0, 3)).toBe(1);
    expect(nextFrame(2, 3)).toBeNull();
    expect([frameDelayMs(1), frameDelayMs(2), frameDelayMs(10), frameDelayMs(99), frameDelayMs(0)]).toEqual([1000, 500, 100, 100, 1000]);
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
    expect(daysBetween('2026-12-01', '2026-12-07')).toBe(7);
    expect(MAX_RANGE_DAYS).toBe(184);
    expect(vnDate(new Date('2026-12-01T18:00:00Z'))).toBe('2026-12-02'); // 01:00 sáng 02/12 giờ Việt Nam
  });
});

describe('M24-6: thẻ Tổng quan', () => {
  it('hiện bốn ô số liệu, bảng camera (trạng thái, tín hiệu, ảnh gần nhất) và biểu đồ xe vào – ra theo giờ', async () => {
    const server = mockServer({ ...FILES, '/api/toi': CHIEF, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu vượt giả lập' }, '/api/camera/tong-quan': OVERVIEW });
    render(<CameraProjectPage projectId="p1" tab="tong-quan" />);
    expect(await screen.findByText('Camera cổng chính')).toBeInTheDocument();
    expect(screen.getByText('Camera đang hoạt động').closest('.ui-so-lieu')).toHaveTextContent('1/2');
    expect(screen.getByText('Camera mất tín hiệu').closest('.ui-so-lieu')).toHaveTextContent('1');
    expect(screen.getByText('Cảnh báo chờ xác nhận').closest('.ui-so-lieu')).toHaveTextContent('2');
    expect(screen.getByText('Đối chiếu chờ xem').closest('.ui-so-lieu')).toHaveTextContent('3');
    const table = screen.getByRole('table', { name: 'Camera của dự án' });
    const lost = within(table).getByText('Camera bãi vật liệu').closest('tr')!;
    expect(lost).toHaveTextContent('Mất tín hiệu');
    expect(lost).toHaveTextContent('Chưa có');
    expect(within(table).getByText('Camera cổng chính').closest('tr')).toHaveTextContent('Đang hoạt động');
    expect(await screen.findByAltText('Ảnh gần nhất của Camera cổng chính')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Số xe vào 7, số xe ra 5/ })).toBeInTheDocument();
    expect(screen.getByText('Xe vào: 7')).toBeInTheDocument();
    expect(server.calls.some((c) => c.url.startsWith('/api/camera/tong-quan?duAnId=p1&ngay='))).toBe(true);
    // Nhãn tham khảo: camera không nhận diện khuôn mặt.
    expect(screen.getByText(/không nhận diện khuôn mặt/)).toBeInTheDocument();
  });

  it('chọn ngày khác thì tải lại số đếm của ngày đó; ngày không có xe thì hiện ô trống có hướng dẫn', async () => {
    const server = mockServer({ ...FILES, '/api/toi': CHIEF, '/api/du-an/p1': { code: 'DA', name: 'D' }, '/api/camera/tong-quan': (_i: RequestInit | undefined, url: string) => ({ body: url.includes('ngay=2026-11-30') ? { ...OVERVIEW, ngay: '2026-11-30', demXeTheoGio: hours.map((h) => ({ ...h, vao: 0, ra: 0 })) } : OVERVIEW }) });
    render(<CameraProjectPage projectId="p1" tab="tong-quan" />);
    await screen.findByText('Camera cổng chính');
    fireEvent.change(screen.getByLabelText('Ngày xem số đếm'), { target: { value: '2026-11-30' } });
    expect(await screen.findByText('Chưa có số đếm xe trong ngày này.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.url.includes('ngay=2026-11-30'))).toBe(true);
  });

  it('dự án chưa có camera: ô trống nói rõ làm gì tiếp; máy chủ từ chối thì hiện lỗi đỏ', async () => {
    mockServer({ '/api/toi': CHIEF, '/api/du-an/p1': { code: 'DA', name: 'D' }, '/api/camera/tong-quan': { ...OVERVIEW, kpi: { ...OVERVIEW.kpi, cameraTong: 0, cameraHoatDong: 0 }, camera: [] } });
    const { unmount } = render(<CameraProjectPage projectId="p1" tab="tong-quan" />);
    expect(await screen.findByText('Dự án chưa có camera.')).toBeInTheDocument();
    unmount();
    mockServer({ '/api/toi': CHIEF, '/api/du-an/p1': { code: 'DA', name: 'D' }, '/api/camera/tong-quan': () => ({ status: 403, body: { message: 'Bạn không có quyền xem camera của dự án này (cần quyền CAMERA_XEM).' } }) });
    render(<CameraProjectPage projectId="p1" tab="tong-quan" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('cần quyền CAMERA_XEM');
  });

  it('biểu đồ có tên đọc được cho người dùng trình đọc màn hình và chú thích từng cột', () => {
    render(<HourChart counts={hours} />);
    expect(screen.getByRole('img', { name: /theo từng giờ/ })).toBeInTheDocument();
    expect(document.querySelectorAll('title')).toHaveLength(48);
  });
});

describe('M24-6: thẻ Ảnh tiến độ', () => {
  const routes = (extra: Record<string, unknown> = {}) => ({ ...FILES, '/api/toi': CHIEF, '/api/camera/tong-quan': OVERVIEW, '/api/camera/anh-tien-do/khoang': rangeHandler, ...extra });

  it('lưới ảnh theo ngày (ngày mới trước), mỗi ảnh ghi camera và giờ; bấm ảnh mở lớn', async () => {
    mockServer(routes());
    render(<ProgressTab projectId="p1" />);
    const day2 = await screen.findByRole('region', { name: 'Ảnh ngày 02/12/2026' });
    const day1 = screen.getByRole('region', { name: 'Ảnh ngày 01/12/2026' });
    expect(day2.compareDocumentPosition(day1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(day1).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(within(day1).getByRole('button', { name: 'Mở lớn ảnh Camera cổng chính lúc 11:02' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Camera cổng chính — 01/12/2026 11:02');
    expect(await within(dialog).findByAltText('Ảnh lớn Camera cổng chính lúc 11:02')).toBeInTheDocument();
  });

  it('khoảng ngày quá 6 tháng hoặc ngược thì báo lỗi ngay và không gọi máy chủ lấy ảnh', async () => {
    const server = mockServer(routes());
    render(<ProgressTab projectId="p1" />);
    await screen.findByRole('region', { name: 'Ảnh ngày 02/12/2026' });
    const before = server.calls.filter((c) => c.url.includes('/khoang')).length;
    fireEvent.change(screen.getAllByLabelText('Từ ngày')[0]!, { target: { value: addDays(vnDate(), -200) } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Khoảng ngày tối đa 6 tháng.');
    expect(server.calls.filter((c) => c.url.includes('/khoang')).length).toBe(before);
  });

  it('chưa có ảnh: ô trống có hướng dẫn', async () => {
    mockServer(routes({ '/api/camera/anh-tien-do/khoang': () => ({ body: range([]) }) }));
    render(<ProgressTab projectId="p1" />);
    expect(await screen.findByText('Chưa có ảnh tiến độ trong khoảng ngày này.')).toBeInTheDocument();
  });

  it('"Tua nhanh tuần": mặc định mốc 11:00 — chỉ hiện đúng ảnh máy chủ trả theo mốc; đổi mốc hoặc chọn mọi ảnh thì gọi lại', async () => {
    const server = mockServer(routes());
    render(<ProgressTab projectId="p1" />);
    await screen.findByRole('region', { name: 'Ảnh ngày 02/12/2026' });
    fireEvent.click(screen.getByRole('button', { name: 'Tua nhanh tuần' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/ảnh 1\/2/)).toHaveTextContent('Camera cổng chính — 01/12/2026 11:02');
    const urls = () => server.calls.map((c) => c.url).filter((u) => u.includes('/khoang'));
    expect(urls().some((u) => u.includes('moc=11%3A00'))).toBe(true);
    // Đổi mốc 07:00 → một ảnh.
    fireEvent.change(within(dialog).getByLabelText('Mốc giờ'), { target: { value: '07:00' } });
    expect(await within(dialog).findByText(/ảnh 1\/1/)).toHaveTextContent('01/12/2026 07:00');
    expect(urls().some((u) => u.includes('moc=07%3A00'))).toBe(true);
    // Mọi ảnh → ba ảnh, không gửi mốc.
    fireEvent.click(within(dialog).getByLabelText('Mọi ảnh trong khoảng ngày (không chọn mốc giờ)'));
    expect(await within(dialog).findByText(/ảnh 1\/3/)).toBeInTheDocument();
    expect(urls().at(-1)).not.toContain('moc=');
  });

  it('trình chiếu: kéo thanh thời gian tới khung bất kỳ; bấm Phát tự chạy tới khung cuối rồi dừng; có chọn tốc độ 1–10', async () => {
    mockServer(routes());
    render(<ProgressTab projectId="p1" />);
    await screen.findByRole('region', { name: 'Ảnh ngày 02/12/2026' });
    fireEvent.click(screen.getByRole('button', { name: 'Tua nhanh tuần' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/ảnh 1\/2/);
    const slider = within(dialog).getByLabelText('Thanh thời gian');
    expect(slider).toHaveAttribute('max', '1');
    fireEvent.change(slider, { target: { value: '1' } });
    expect(await within(dialog).findByText(/ảnh 2\/2/)).toHaveTextContent('02/12/2026 10:55');
    fireEvent.change(slider, { target: { value: '0' } });
    await within(dialog).findByText(/ảnh 1\/2/);
    const speed = within(dialog).getByLabelText('Tốc độ (ảnh/giây)');
    expect(within(speed).getAllByRole('option').map((o) => o.textContent)).toEqual(['1', '2', '3', '5', '10']);
    fireEvent.change(speed, { target: { value: '10' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Phát' }));
    expect(await within(dialog).findByText(/ảnh 2\/2/, undefined, { timeout: 3000 })).toBeInTheDocument();
    // Hết khung thì tự dừng: nút trở lại "Phát".
    expect(await within(dialog).findByRole('button', { name: 'Phát' })).toBeInTheDocument();
  });

  it('không có ảnh khớp mốc: báo rõ và gợi ý thử mốc khác', async () => {
    mockServer(routes({ '/api/camera/anh-tien-do/khoang': (_i: RequestInit | undefined, url: string) => ({ body: url.includes('moc=') ? range([], '11:00') : range(ALL) }) }));
    render(<ProgressTab projectId="p1" />);
    await screen.findByRole('region', { name: 'Ảnh ngày 02/12/2026' });
    fireEvent.click(screen.getByRole('button', { name: 'Tua nhanh tuần' }));
    expect(await screen.findByText('Không có ảnh nào khớp.')).toBeInTheDocument();
  });

  it('"Đưa vào nhật ký ngày này": chưa có nhật ký nháp thì chỉ báo, không gửi gì; có nháp thì chỉ gửi ảnh người dùng TỰ CHỌN', async () => {
    const draft = [{ id: 'nk1', date: '2026-12-01T00:00:00.000Z', shift: 'CA_NGAY', shiftCode: null, status: 'NHAP' }];
    let drafts: unknown[] = [];
    const server = mockServer(routes({ '/api/du-an/p1/nhat-ky': () => ({ body: drafts }), 'POST /api/camera/anh-tien-do/chon-vao-nhat-ky': () => ({ status: 201, body: { id: 'f1', daCo: false } }) }));
    const { unmount } = render(<ProgressTab projectId="p1" />);
    const day1 = await screen.findByRole('region', { name: 'Ảnh ngày 01/12/2026' });
    fireEvent.click(within(day1).getByRole('button', { name: 'Đưa vào nhật ký ngày này' }));
    expect(await screen.findByText(/chưa có nhật ký nháp cho ngày này/)).toBeInTheDocument();
    expect(sent(server, 'POST')).toHaveLength(0);
    unmount();

    drafts = draft;
    const server2 = mockServer(routes({ '/api/du-an/p1/nhat-ky': () => ({ body: drafts }), 'POST /api/camera/anh-tien-do/chon-vao-nhat-ky': () => ({ status: 201, body: { id: 'f1', daCo: false } }) }));
    render(<ProgressTab projectId="p1" />);
    const day1b = await screen.findByRole('region', { name: 'Ảnh ngày 01/12/2026' });
    fireEvent.click(within(day1b).getByRole('button', { name: 'Đưa vào nhật ký ngày này' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/mặc định không chọn ảnh nào/);
    // Chưa chọn ảnh mà bấm thì báo lỗi, không gửi.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đưa vào nhật ký' }));
    expect(await within(dialog).findByText('Hãy chọn ít nhất một ảnh.')).toBeInTheDocument();
    expect(sent(server2, 'POST')).toHaveLength(0);
    fireEvent.click(within(dialog).getByLabelText(/Camera cổng chính · 11:02/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đưa vào nhật ký' }));
    await within(dialog).findByText(/Đã đưa 1 ảnh vào nhật ký nháp/);
    const posts = sent(server2, 'POST');
    expect(posts).toHaveLength(1);
    expect(body(posts[0]!.body)).toEqual({ nhatKyId: 'nk1', anhId: 'p-2' });
  });

  it('người không có quyền lập nhật ký không thấy nút "Đưa vào nhật ký ngày này" (máy chủ vẫn là nơi từ chối)', async () => {
    mockServer(routes({ '/api/toi': role('u-xem', 'KY_THUAT_HIEN_TRUONG', ['CAMERA_XEM']) }));
    render(<ProgressTab projectId="p1" />);
    await screen.findByRole('region', { name: 'Ảnh ngày 01/12/2026' });
    expect(screen.queryByRole('button', { name: 'Đưa vào nhật ký ngày này' })).not.toBeInTheDocument();
  });
});

describe('M24-6: khối "Ảnh camera hôm nay" trong màn hình lập nhật ký', () => {
  const day = vnDate();
  const suggestion = {
    duAnId: 'p1', ngay: day, loc: 'GOI_Y',
    anhTienDo: [{ suKienId: 'e1', maCamera: 'CAM-GL-01', tenCamera: 'Camera cổng chính', luc: new Date(`${day}T11:03:00+07:00`).toISOString(), theoLich: true, goiYVaoNhatKy: true, nhan: 'Ảnh tiến độ', anh: [{ id: 'a1', sha256: 'x', tenTep: 'a1.png', loaiTep: 'image/png', kichThuoc: 10 }] }],
  };

  it('hiện ảnh gợi ý của đúng ngày; KHÔNG tự gắn: chưa bấm thì không gửi gì; bấm thì gửi đúng nhật ký và ảnh đó', async () => {
    const server = mockServer({ ...FILES, '/api/camera/anh-tien-do': (_i: RequestInit | undefined, url: string) => ({ body: url.includes(`ngay=${day}`) && url.includes('loc=GOI_Y') ? suggestion : { ...suggestion, anhTienDo: [] } }), 'POST /api/camera/anh-tien-do/chon-vao-nhat-ky': () => ({ status: 201, body: { id: 'f1', daCo: false } }) });
    render(<CameraTodayPhotos projectId="p1" day={day} diaryId="nk1" />);
    expect(await screen.findByText('Ảnh camera hôm nay')).toBeInTheDocument();
    expect(await screen.findByAltText('Camera cổng chính lúc 11:03')).toBeInTheDocument();
    expect(sent(server, 'POST')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Đưa vào nhật ký' }));
    expect(await screen.findByText('Đã đưa vào nhật ký')).toBeInTheDocument();
    const posts = sent(server, 'POST');
    expect(posts).toHaveLength(1);
    expect(body(posts[0]!.body)).toEqual({ nhatKyId: 'nk1', anhId: 'a1' });
  });

  it('nhật ký chưa lưu nháp: nhắc lưu nháp trước và không gửi gì', async () => {
    const server = mockServer({ ...FILES, '/api/camera/anh-tien-do': suggestion });
    render(<CameraTodayPhotos projectId="p1" day={day} diaryId={null} />);
    expect(await screen.findByText(/lưu nháp nhật ký này trước/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đưa vào nhật ký' }));
    expect(await screen.findByText(/lưu nháp nhật ký trước khi đưa ảnh camera vào/)).toBeInTheDocument();
    expect(sent(server, 'POST')).toHaveLength(0);
  });

  it('ngày khác hôm nay ghi rõ ngày; không có quyền (403), không có ảnh hoặc dự án chưa có camera thì khối không hiện', async () => {
    mockServer({ ...FILES, '/api/camera/anh-tien-do': { ...suggestion, ngay: '2026-11-20' } });
    const first = render(<CameraTodayPhotos projectId="p1" day="2026-11-20" diaryId="nk1" />);
    expect(await screen.findByText('Ảnh camera ngày 20/11/2026')).toBeInTheDocument();
    first.unmount();
    mockServer({ '/api/camera/anh-tien-do': () => ({ status: 403, body: { message: 'Bạn không có quyền xem ảnh tiến độ của dự án này.' } }) });
    const denied = render(<CameraTodayPhotos projectId="p1" day={day} diaryId="nk1" />);
    await waitFor(() => expect(denied.container).toBeEmptyDOMElement());
    denied.unmount();
    mockServer({ '/api/camera/anh-tien-do': { ...suggestion, anhTienDo: [] } });
    const empty = render(<CameraTodayPhotos projectId="p1" day={day} diaryId="nk1" />);
    await waitFor(() => expect(empty.container).toBeEmptyDOMElement());
  });

  it('điện thoại (màn hình hẹp): chỉ có nút "Ảnh camera (n)" mở danh sách chọn', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    mockServer({ ...FILES, '/api/camera/anh-tien-do': suggestion });
    render(<CameraTodayPhotos projectId="p1" day={day} diaryId="nk1" />);
    const open = await screen.findByRole('button', { name: 'Ảnh camera (1)' });
    expect(screen.queryByText('Ảnh camera hôm nay')).not.toBeInTheDocument();
    fireEvent.click(open);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Đưa vào nhật ký' })).toBeInTheDocument();
  });
});
