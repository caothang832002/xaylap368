// M30-10 (docs/63 mục 6.6, 6.10; kiểm thử số 15 phần cuộc họp): danh sách, lập/sửa, chi tiết, phản hồi,
// ghi có mặt, biên bản lưu nháp khi mất mạng, phát hành có xem trước việc, thẻ dự án và khối Họp hôm nay.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { KeyValueStore } from '../../app/web/src/diary/queue';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { MeetingDetailPage } from '../../app/web/src/pages/MeetingDetailPage';
import { MeetingFormPage } from '../../app/web/src/pages/MeetingFormPage';
import { MeetingListPage } from '../../app/web/src/pages/MeetingListPage';
import { ProjectMeetingsCard, TodayMeetings } from '../../app/web/src/pages/MeetingBlocks';
import { TodayPage } from '../../app/web/src/pages/TodayPage';
import { parseRoute } from '../../app/web/src/router';
import {
  createdMeetingId,
  hashParam,
  meetingBody,
  meetingListPath,
  minutesBody,
  seriesError,
  vnInputToIso,
  vnLocalInput,
  emptyMeetingForm,
  type MeetingView,
  type MinutesView,
} from '../../app/web/src/work/meeting';
import { MeetingMinutesQueue, OFFLINE_MINUTES_NOTE } from '../../app/web/src/work/meeting-queue';
import type { TodayView } from '../../app/web/src/today/model';
import { mockServer } from './helpers';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const MEETING = '33333333-3333-4333-8333-333333333333';
const ATTENDEE = '44444444-4444-4444-8444-444444444444';
const PROJECT = '55555555-5555-4555-8555-555555555555';
const LINE = '66666666-6666-4666-8666-666666666666';
const MINUTES_ID = '77777777-7777-4777-8777-777777777777';

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value), removeItem: (key) => void map.delete(key) };
}

function parseJsonBody(init: RequestInit | undefined): unknown {
  return init?.body ? JSON.parse(String(init.body)) : {};
}

function user(quyen: string[]) {
  return { id: USER, hoTen: 'Kỹ sư giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: null, quyen }] };
}

function meeting(over: Partial<MeetingView> = {}): MeetingView {
  return {
    id: MEETING,
    so: 'HOP-0001',
    tieuDe: 'Giao ban tuần giả lập',
    loai: 'GIAO_BAN_TUAN',
    chuongTrinh: 'Chương trình giả lập',
    chuTriId: USER,
    thuKyId: null,
    batDau: '2026-12-06T02:00:00.000Z',
    ketThuc: '2026-12-06T03:30:00.000Z',
    diaDiem: 'Phòng họp giả lập',
    trucTuyen: true,
    duongDanNgoai: 'https://hop.example/gl',
    nhacDuongDanNgoai: 'liên kết ngoài, phần mềm không kiểm soát',
    duAnId: PROJECT,
    donViId: null,
    doRiengTu: 'THUONG',
    trangThai: 'DU_KIEN',
    lyDoHuy: null,
    mauId: null,
    ngayBuoi: null,
    suaRieng: false,
    nguoiTaoId: USER,
    biMat: false,
    nguoiDu: [
      {
        id: ATTENDEE,
        nguoiDungId: USER,
        hoTen: 'Kỹ sư giả lập',
        donVi: null,
        batBuoc: true,
        phanHoi: 'CHUA_TRA_LOI',
        lyDo: null,
        lucPhanHoi: null,
        coMat: null,
        tenNguoiDuThay: null,
      },
    ],
    lienKet: [],
    vaoHop: { hien: false, trongKhung: false, goiM29: false, nhac: 'liên kết ngoài, phần mềm không kiểm soát' },
    ...over,
  };
}

function minutes(over: Partial<MinutesView> = {}): MinutesView {
  return {
    cuocHopId: MEETING,
    nguoiPhatHanhId: null,
    coTheSoan: true,
    coThePhatHanh: true,
    viecKhongConTrongBienBan: [],
    phienBan: [
      {
        id: MINUTES_ID,
        phienBan: 1,
        trangThai: 'NHAP',
        chuongTrinh: 'Mục chương trình',
        yKien: null,
        ketLuan: 'Kết luận giả lập',
        nguoiSoanId: USER,
        nguoiPhatHanhId: null,
        lucPhatHanh: null,
        daCoBanThayThe: false,
        taiLieuKhoId: null,
        dong: [],
      },
    ],
    ...over,
  };
}

function detailRoutes(row: MeetingView, book: MinutesView = minutes()) {
  return {
    '/api/toi': user(['CUOC_HOP_LAP', 'GIAO_VIEC']),
    [`/api/cuoc-hop/${MEETING}`]: row,
    [`/api/cuoc-hop/${MEETING}/bien-ban`]: book,
    [`/api/cuoc-hop/${MEETING}/viec-buoi-truoc`]: { buoiTruoc: null, viec: [] },
    '/api/cong-viec/nguoi': [{ id: USER, hoTen: 'Kỹ sư giả lập', donViId: null, tenDonVi: null, capDuoi: false, cungDuAn: true }, { id: OTHER, hoTen: 'Kỹ sư khác', donViId: null, tenDonVi: null, capDuoi: false, cungDuAn: true }],
    '/api/du-an': [{ id: PROJECT, code: 'DA-GL-01', name: 'Cầu giả lập' }],
    '/api/cuoc-hop/cau-hinh': { loai: [{ ma: 'GIAO_BAN_TUAN', ten: 'Giao ban tuần' }] },
  };
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M30-10: đường dẫn, menu, hàm thuần', () => {
  it('địa chỉ cuộc họp tách khỏi việc, kể cả khi có query', () => {
    expect(parseRoute('#/cuoc-hop')).toEqual({ page: 'cuoc-hop' });
    expect(parseRoute(`#/cuoc-hop?duAnId=${PROJECT}`)).toEqual({ page: 'cuoc-hop' });
    expect(parseRoute(`#/cuoc-hop/lap?duAnId=${PROJECT}`)).toEqual({ page: 'lap-cuoc-hop' });
    expect(parseRoute(`#/cuoc-hop/${MEETING}`)).toEqual({ page: 'chi-tiet-cuoc-hop', id: MEETING });
    expect(parseRoute(`#/cuoc-hop/${MEETING}/sua`)).toEqual({ page: 'sua-cuoc-hop', id: MEETING });
    expect(hashParam(`#/cuoc-hop?duAnId=${PROJECT}`, 'duAnId')).toBe(PROJECT);
    expect(hashParam('#/cuoc-hop?duAnId=khong-phai-ma', 'duAnId')).toBeNull();
  });

  it('mục Cuộc họp nằm trong Công việc, không mở cho tài khoản ngoài và không lên thanh điện thoại', () => {
    const item = MENU.flatMap((group) => group.items).find((entry) => entry.id === 'cuoc-hop');
    expect(item).toMatchObject({ label: 'Cuộc họp', anyPermission: ['CUOC_HOP_LAP', 'CUOC_HOP_XEM_TOAN_CONG_TY'] });
    expect(item?.externalRoles).toBeUndefined();
    expect(item?.mobile).toBeFalsy();
    const internal = visibleMenu({ vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: null, quyen: ['CUOC_HOP_LAP'] }] });
    expect(internal.flatMap((group) => group.items.map((entry) => entry.id))).toContain('cuoc-hop');
    const hidden = visibleMenu({ vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: null, quyen: ['GIAO_VIEC'] }] });
    expect(hidden.flatMap((group) => group.items.map((entry) => entry.id))).not.toContain('cuoc-hop');
    const external = visibleMenu({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: PROJECT, quyen: ['CUOC_HOP_LAP'] }] });
    expect(external.flatMap((group) => group.items.map((entry) => entry.id))).not.toContain('cuoc-hop');
  });

  it('giờ Việt Nam, mẫu lặp, người dự trùng và dòng kết luận', () => {
    expect(vnInputToIso('2026-12-06T09:00')).toBe('2026-12-06T09:00:00+07:00');
    expect(vnLocalInput('2026-12-06T02:00:00.000Z')).toBe('2026-12-06T09:00');
    expect(meetingListPath({ tab: 'sap-toi', duAnId: PROJECT, loai: 'HOP_DU_AN' })).toBe(`/cuoc-hop?trangThai=DU_KIEN&duAnId=${PROJECT}&loai=HOP_DU_AN`);
    expect(meetingListPath({ tab: 'toi-chu-tri', duAnId: '', loai: '' })).toBe('/cuoc-hop?toiChuTri=true');
    expect(seriesError({ ...emptyMeetingForm(), tuNgay: '2026-12-01', denNgay: '2028-01-01' })).toBe('Mẫu lặp dài tối đa 12 tháng.');
    const duplicated = emptyMeetingForm();
    duplicated.tieuDe = 'Họp';
    duplicated.loai = 'KHAC';
    duplicated.chuTriId = USER;
    duplicated.batDau = '2026-12-06T09:00';
    duplicated.ketThuc = '2026-12-06T10:00';
    duplicated.nguoiDu = [
      { key: 'a', nguoiDungId: USER, hoTen: 'A', donVi: '', batBuoc: true, ngoai: false },
      { key: 'b', nguoiDungId: USER, hoTen: 'A', donVi: '', batBuoc: true, ngoai: false },
    ];
    expect(meetingBody(duplicated, 'tao')).toEqual({ error: 'Người dự bị trùng.' });
    const created = meetingBody({ ...duplicated, nguoiDu: [] }, 'tao');
    expect('body' in created && created.body.thuKyId).toBe(undefined);
    const edited = meetingBody({ ...duplicated, nguoiDu: [] }, 'sua');
    expect('body' in edited && edited.body.thuKyId).toBeNull();
    expect(createdMeetingId({ mau: { id: 'mau' }, cacBuoi: [{ id: MEETING }] })).toBe(MEETING);
    const line = minutesBody({
      chuongTrinh: '  ',
      yKien: '',
      ketLuan: 'Xong',
      dong: [{ key: 'moi-1', id: 'khong-phai-ma', noiDung: 'Làm việc', nguoiThucHienId: OTHER, tenNguoi: 'B', tenNguoiNgoai: '', han: '2026-12-20', uuTien: 'CAO', duAnId: '' }],
    });
    expect(line).toEqual({
      body: {
        chuongTrinh: null,
        yKien: null,
        ketLuan: 'Xong',
        dong: [{ noiDung: 'Làm việc', nguoiThucHienId: OTHER, tenNguoiNgoai: null, han: '2026-12-20', uuTien: 'CAO' }],
      },
    });
  });
});

describe('M30-10: màn hình cuộc họp', () => {
  it('danh sách hiện cuộc họp và chỉ hiện Bận với buổi hạn chế', async () => {
    window.location.hash = `#/cuoc-hop?duAnId=${PROJECT}`;
    mockServer({
      '/api/toi': user(['CUOC_HOP_LAP']),
      '/api/du-an': [{ id: PROJECT, code: 'DA-GL-01', name: 'Cầu giả lập' }],
      '/api/cuoc-hop/cau-hinh': { loai: [{ ma: 'GIAO_BAN_TUAN', ten: 'Giao ban tuần' }] },
      '/api/cuoc-hop': [
        meeting(),
        { id: OTHER, tieuDe: 'Bận', batDau: '2026-12-06T04:00:00.000Z', ketThuc: '2026-12-06T05:00:00.000Z', biMat: true },
      ],
    });
    render(<MeetingListPage />);
    expect(await screen.findByRole('link', { name: /Giao ban tuần giả lập/ })).toHaveAttribute('href', `#/cuoc-hop/${MEETING}`);
    expect(screen.getByText('Bận')).toBeInTheDocument();
    expect(screen.queryByText(/bí mật/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Lập cuộc họp' })).toHaveAttribute('href', `#/cuoc-hop/lap?duAnId=${PROJECT}`);
    expect(screen.getByLabelText('Dự án')).toHaveValue(PROJECT);
  });

  it('lập cuộc họp hiện cảnh báo trùng ngay dưới người dự và không chặn vì cảnh báo', async () => {
    const calls: unknown[] = [];
    mockServer({
      '/api/toi': user(['CUOC_HOP_LAP', 'GIAO_VIEC']),
      '/api/du-an': [{ id: PROJECT, code: 'DA-GL-01', name: 'Cầu giả lập' }],
      '/api/don-vi': [],
      '/api/cuoc-hop/cau-hinh': { loai: [{ ma: 'GIAO_BAN_TUAN', ten: 'Giao ban tuần' }] },
      '/api/cong-viec/nguoi': [{ id: OTHER, hoTen: 'Kỹ sư khác', donViId: null, tenDonVi: 'Ban CH', capDuoi: false, cungDuAn: false }],
      'POST /api/cuoc-hop/canh-bao': (init: RequestInit | undefined) => {
        const body = parseJsonBody(init) as { batDau?: string; nguoiDu?: unknown[] };
        calls.push(body);
        if (!body.nguoiDu?.length) return { body: { canhBao: [], canhBaoDuAn: [] } };
        return { body: { canhBao: [{ nguoiDungId: OTHER, hoTen: 'Kỹ sư khác', noiDung: 'Bận' }], canhBaoDuAn: [] } };
      },
    });
    render(<MeetingFormPage id={null} />);
    fireEvent.change(await screen.findByLabelText('Bắt đầu'), { target: { value: '2026-12-06T09:00' } });
    fireEvent.change(screen.getByLabelText('Kết thúc'), { target: { value: '2026-12-06T10:00' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm vào người dự' }));
    expect(await screen.findByRole('list', { name: 'Cảnh báo trùng lịch' })).toHaveTextContent('Kỹ sư khác: Bận');
    expect(screen.getAllByText(/không chặn lưu/).length).toBeGreaterThan(0);
    await waitFor(() => expect(calls.some((body) => String((body as { batDau?: string }).batDau).endsWith('+07:00'))).toBe(true));
  });

  it('chi tiết: phản hồi, ghi có mặt, phát hành có xem trước việc và xác nhận quá tải', async () => {
    const posts: { url: string; body: unknown }[] = [];
    mockServer({
      ...detailRoutes(meeting()),
      'POST /api/cuoc-hop/*': (init: RequestInit | undefined, url: string) => {
        posts.push({ url, body: parseJsonBody(init) });
        if (url.endsWith('/bien-ban/xem-truoc')) {
          return {
            body: {
              phienBan: 1,
              dongSinhViec: [{ dongId: LINE, noiDung: 'Gửi hồ sơ giả lập', nguoiThucHienId: OTHER, han: '2026-12-20' }],
              dongChuaGiao: [{ dongId: LINE, noiDung: 'Việc chưa giao giả lập', ghiChu: 'chưa giao' }],
              viecKhongConTrongBienBan: [],
              canhBaoQuaTai: [
                {
                  dongId: LINE,
                  nguoiThucHienId: OTHER,
                  canhBao: { mucTai: 'QUA_TAI', ngayQuaTai: [{ ngay: '2026-12-20', taiPhanVan: 12000 }], soViecMo: 9, nguongTaiPhanVan: 10000, nguongSoViecMo: 8 },
                },
              ],
            },
          };
        }
        return { body: meeting() };
      },
      [`PUT /api/cuoc-hop/${MEETING}/bien-ban`]: { cuocHopId: MEETING },
    });
    render(<MeetingDetailPage id={MEETING} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tham dự' }));
    await waitFor(() => expect(posts.some((call) => call.url.endsWith('/phan-hoi') && (call.body as { phanHoi: string }).phanHoi === 'THAM_DU')).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Ghi đã họp' }));
    fireEvent.change(await screen.findByLabelText('Có mặt'), { target: { value: 'VANG' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đã họp' }));
    await waitFor(() => expect(posts.some((call) => call.url.endsWith('/da-hop') && (call.body as { nguoiDu: { coMat: string }[] }).nguoiDu[0].coMat === 'VANG')).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    expect(await screen.findByText('Gửi hồ sơ giả lập')).toBeInTheDocument();
    expect(screen.getByText(/Việc chưa giao giả lập/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Cảnh báo quá tải' })).toHaveTextContent('Ngày vượt ngưỡng');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận phát hành' }));
    await waitFor(() => expect(posts.some((call) => call.url.endsWith('/phat-hanh') && (call.body as { xacNhanQuaTai?: boolean }).xacNhanQuaTai === true)).toBe(true));
  });
});

describe('M30-10 (kiểm thử số 15 phần cuộc họp): nháp biên bản khi mất mạng', () => {
  it('mất mạng thì lưu nháp trong máy và tự gửi khi có mạng; phát hành không xếp hàng', async () => {
    const queue = new MeetingMinutesQueue(memoryStore());
    let online = false;
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
    const puts: unknown[] = [];
    const posts: string[] = [];
    mockServer({
      ...detailRoutes(meeting({ trangThai: 'DA_HOP' })),
      [`PUT /api/cuoc-hop/${MEETING}/bien-ban`]: (init: RequestInit | undefined) => {
        puts.push(parseJsonBody(init));
        return { body: { cuocHopId: MEETING } };
      },
      'POST /api/cuoc-hop/*': (_init: RequestInit | undefined, url: string) => {
        posts.push(url);
        return { body: {} };
      },
    });
    render(<MeetingDetailPage id={MEETING} queue={queue} />);
    const conclusion = await screen.findByLabelText('Kết luận');
    fireEvent.change(conclusion, { target: { value: 'Chốt gửi hồ sơ trước thứ sáu.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    expect(await screen.findByText(OFFLINE_MINUTES_NOTE)).toBeInTheDocument();
    expect(puts).toHaveLength(0);
    expect(queue.get(USER, MEETING)?.than.ketLuan).toBe('Chốt gửi hồ sơ trước thứ sáu.');
    expect(screen.getByRole('button', { name: 'Lưu nháp' }).closest('.ui-nut-cuoi')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    expect(await screen.findByText(/Phát hành biên bản cần có mạng/)).toBeInTheDocument();
    expect(posts.some((url) => url.includes('phat-hanh') || url.includes('xem-truoc'))).toBe(false);

    online = true;
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect((puts[0] as { ketLuan: string }).ketLuan).toBe('Chốt gửi hồ sơ trước thứ sáu.');
    await waitFor(() => expect(queue.get(USER, MEETING)).toBeNull());
    expect(posts.some((url) => url.includes('phat-hanh'))).toBe(false);
  });

  it('mã nguồn màn hình cuộc họp không có bảng trần, nút trần, hay min-width quá 390px', () => {
    const files = ['MeetingListPage.tsx', 'MeetingFormPage.tsx', 'MeetingDetailPage.tsx', 'MeetingBlocks.tsx'];
    for (const file of files) {
      const source = readFileSync(join(process.cwd(), 'app/web/src/pages', file), 'utf8');
      expect(source, file).not.toMatch(/<table[\s>]/);
      expect(source, file).not.toMatch(/<button[\s>]/);
      for (const match of source.matchAll(/min-width:\s*(\d+)px/g)) expect(Number(match[1]), file).toBeLessThanOrEqual(390);
    }
    const detail = readFileSync(join(process.cwd(), 'app/web/src/pages/MeetingDetailPage.tsx'), 'utf8');
    expect(detail).toContain('ui-dong-lap');
    expect(detail).toContain('ui-luoi-o');
    expect(detail).toContain('FormActions');
  });
});

describe('M30-10: Họp hôm nay và thẻ cuộc họp của dự án', () => {
  it('không tải được thì ẩn khối, tải được thì hiện giờ và buổi bận', async () => {
    const today = {
      kpi: { quaHan: 0, denHanHomNay: 0, choToiXuLy: 0, nhacHanChuaDoc: 0 },
      muc: [],
      nhom: { TOI_LAM: [], TOI_DUYET: [], TOI_GIAO: [], TOI_THEO_DOI: [] },
      loiNguon: [],
      keHoachTuan: { coPhanHe: false, ghiChu: null, tu: '2026-12-07T00:00:00.000Z', den: '2026-12-13T00:00:00.000Z', keHoach: [] },
      banTinSang: { coPhanHe: false, ghiChu: null },
      duAnGanDay: [],
      lamNhanh: [],
      duAnDangChon: null,
      ghiChuLamNhanh: null,
      nhacHan: { chuaDoc: 0, muc: [] },
    } satisfies TodayView;
    const hiddenServer = mockServer({ '/api/hom-nay': today, '/api/trang-dau': { trang: 'HOM_NAY', macDinh: true, doiDuoc: false, luaChon: [] } });
    const hidden = render(<TodayPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Hôm nay' })).toBeInTheDocument();
    await waitFor(() => expect(hiddenServer.calls.some((call) => call.url.startsWith('/api/cuoc-hop'))).toBe(true));
    expect(screen.queryByRole('heading', { name: 'Họp hôm nay' })).toBeNull();
    hidden.unmount();

    mockServer({
      '/api/cuoc-hop': [
        meeting({ vaoHop: { hien: true, trongKhung: true, goiM29: false, nhac: null } }),
        { id: OTHER, tieuDe: 'Bận', batDau: '2026-12-06T06:00:00.000Z', ketThuc: '2026-12-06T07:00:00.000Z', biMat: true },
      ],
    });
    render(<TodayMeetings />);
    expect(await screen.findByRole('heading', { name: 'Họp hôm nay' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Giao ban tuần giả lập' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vào họp' })).toBeInTheDocument();
    expect(screen.getByText('Bận')).toBeInTheDocument();
  });

  it('thẻ dự án ẩn khi lỗi và hiện đường dẫn lọc theo dự án khi có dữ liệu', async () => {
    const hiddenServer = mockServer({ '/api/toi': user([]) });
    const hidden = render(<ProjectMeetingsCard projectId={PROJECT} />);
    await waitFor(() => expect(hiddenServer.calls.some((call) => call.url.startsWith('/api/cuoc-hop'))).toBe(true));
    expect(screen.queryByRole('heading', { name: 'Cuộc họp' })).toBeNull();
    hidden.unmount();

    mockServer({
      '/api/toi': user(['CUOC_HOP_LAP']),
      '/api/cuoc-hop': [meeting()],
    });
    render(<ProjectMeetingsCard projectId={PROJECT} />);
    expect(await screen.findByRole('heading', { name: 'Cuộc họp' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xem tất cả' })).toHaveAttribute('href', `#/cuoc-hop?duAnId=${PROJECT}`);
    expect(screen.getByRole('link', { name: 'Lập cuộc họp' })).toHaveAttribute('href', `#/cuoc-hop/lap?duAnId=${PROJECT}`);
  });
});
