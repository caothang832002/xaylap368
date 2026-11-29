// M26-2 (docs/58 mục C.5 số 1): màn hình Hôm nay — menu đầu nhóm Chung, trang đầu sau đăng nhập,
// thanh dưới điện thoại, thẻ danh sách gọn (vùng bấm 44px), nút làm nhanh lưới 2 cột trên điện thoại.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/web/src/App';
import { setToken } from '../../app/web/src/api';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { MENU } from '../../app/web/src/layout/menu';
import { TodayPage } from '../../app/web/src/pages/TodayPage';
import { parseRoute } from '../../app/web/src/router';
import { isBareLanding, landingPath, type TodayView } from '../../app/web/src/today/model';
import { mockServer } from './helpers';

const healthy = async () => ({ trangThai: 'ok' as const, coSoDuLieu: 'ok' as const, thoiDiem: '' });

const HOME = { trang: 'HOM_NAY', macDinh: true, doiDuoc: true, luaChon: ['HOM_NAY', 'TONG_QUAN', 'DU_AN'] };

const TASK_OVERDUE = {
  maNguon: 'ton-tai', tenNguon: 'Tồn tại', loai: 'TON_TAI', tieuDe: 'Tồn tại quá hạn giả lập', duAnId: 'p1', tenDuAn: 'Dự án cầu giả lập',
  han: '2026-11-01', mucGap: 'QUA_HAN', duongDan: 'du-an/p1/hien-truong/ton-tai/t1', nhom: 'TOI_DUYET', doiTuongId: 't1',
};
const TASK_DUE = {
  maNguon: 'nhat-ky', tenNguon: 'Nhật ký', loai: 'NHAT_KY', tieuDe: 'Nhật ký chờ xác nhận giả lập', duAnId: 'p1', tenDuAn: 'Dự án cầu giả lập',
  han: '2026-11-29', mucGap: 'DEN_HAN', duongDan: 'nhat-ky/d1', nhom: 'TOI_LAM', doiTuongId: 'd1',
};

function todayView(patch: Partial<TodayView> = {}): TodayView {
  const base: TodayView = {
    kpi: { quaHan: 1, denHanHomNay: 1, choToiXuLy: 2, nhacHanChuaDoc: 1 },
    muc: [TASK_OVERDUE, TASK_DUE],
    nhom: { TOI_LAM: [TASK_DUE], TOI_DUYET: [TASK_OVERDUE], TOI_GIAO: [], TOI_THEO_DOI: [] },
    loiNguon: [{ ma: 'nguon-loi', ten: 'Nguồn giả lập lỗi', ghiChu: 'Không tải được mục của Nguồn giả lập lỗi.' }],
    keHoachTuan: { coPhanHe: false, ghiChu: 'Phân hệ kế hoạch kỳ chưa có.', tu: '2026-11-23T00:00:00.000Z', den: '2026-11-29T00:00:00.000Z', keHoach: [] },
    banTinSang: { coPhanHe: false, ghiChu: 'Phân hệ bản tin sáng chưa có.' },
    duAnGanDay: [{ id: 'p1', ma: 'DA-GL-01', ten: 'Dự án cầu giả lập' }],
    lamNhanh: [
      { ma: 'LAP_NHAT_KY', ten: 'Lập nhật ký', duongDan: 'du-an/p1/nhat-ky/lap' },
      { ma: 'MO_TON_TAI', ten: 'Mở tồn tại', duongDan: 'du-an/p1/hien-truong/ton-tai' },
    ],
    duAnDangChon: 'p1',
    ghiChuLamNhanh: null,
    nhacHan: { chuaDoc: 1, muc: [{ id: 'n1', loai: 'TON_TAI', noiDung: 'Nhắc hạn giả lập của dự án A', duAnId: 'p1', tenDuAn: 'Dự án cầu giả lập', hetHan: '2026-11-29', mucNhac: 'MOC' }] },
  };
  return { ...base, ...patch };
}

const PROJECTS = [
  { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' },
  { id: 'p2', code: 'DA-GL-02', name: 'Dự án đường giả lập' },
];

beforeEach(() => {
  localStorage.clear();
  setToken('tok');
  window.location.hash = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('M26-2: menu, thanh dưới, trang đầu', () => {
  it('Hôm nay là mục đầu nhóm Chung; trên điện thoại là ô đầu thanh dưới, Dự án chuyển vào Thêm', () => {
    const chung = MENU[0];
    expect(chung.title).toBe('Chung');
    expect(chung.items[0]).toMatchObject({ id: 'hom-nay', label: 'Hôm nay', mobile: true });
    expect(chung.items.find((item) => item.id === 'du-an')?.mobile).toBeUndefined();
    expect(parseRoute('#/hom-nay')).toEqual({ page: 'hom-nay' });
    expect(parseRoute('')).toEqual({ page: 'du-an' });
    expect(parseRoute('#/du-an')).toEqual({ page: 'du-an' });
    expect(isBareLanding('')).toBe(true);
    expect(isBareLanding('#/')).toBe(true);
    expect(isBareLanding('#/du-an')).toBe(false);
    expect(landingPath(false, '', 'HOM_NAY')).toBe('hom-nay');
    expect(landingPath(false, '', null)).toBe('hom-nay');
    expect(landingPath(false, '', 'TONG_QUAN')).toBe('tong-quan');
    expect(landingPath(false, '', 'DU_AN')).toBeNull();
    expect(landingPath(true, '', 'HOM_NAY')).toBeNull();
    expect(landingPath(false, '#/du-an/p1/nhat-ky', 'HOM_NAY')).toBeNull();

    const css = readFileSync(join(process.cwd(), 'app/web/src/components/ui/ui.css'), 'utf8');
    expect(css).toMatch(/\.ui-the\.ui-the-gon \{[^}]*min-height: var\(--vung-bam\)/);
    expect(css).toMatch(/@media \(max-width: 900px\) \{\s*\.ui-luoi-lam-nhanh \{\s*grid-template-columns: 1fr 1fr;/);
  });

  it('thanh dưới của người nội bộ bắt đầu bằng Hôm nay; tài khoản ngoài không thấy Hôm nay, Dự án nằm trong menu Thêm', async () => {
    mockServer({ '/api/du-an': PROJECTS, '/api/nhac-han': { muc: [] } });
    const internal = { hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }] };
    const { unmount } = render(
      <AppShell me={internal} route={{ page: 'hom-nay' }} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    const bottom = screen.getByRole('navigation', { name: 'Chức năng chính trên điện thoại' });
    const links = within(bottom).getAllByRole('link');
    expect(links[0]).toHaveTextContent('Hôm nay');
    expect(links[0]).toHaveAttribute('href', '#/hom-nay');
    expect(links[0]).toHaveAttribute('aria-current', 'page');
    expect(within(bottom).queryByRole('link', { name: 'Dự án' })).toBeNull();
    expect(within(bottom).getByRole('button', { name: 'Thêm' })).toBeInTheDocument();
    unmount();

    const outsider = { hoTen: 'Người ngoài giả lập', taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: 'p1', quyen: [] }] };
    render(
      <AppShell me={outsider} route={{ page: 'du-an' }} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    const outsideBottom = screen.getByRole('navigation', { name: 'Chức năng chính trên điện thoại' });
    expect(within(outsideBottom).queryByRole('link', { name: 'Hôm nay' })).toBeNull();
    expect(within(outsideBottom).queryByRole('link', { name: 'Dự án' })).toBeNull();
    const menu = screen.getByRole('navigation', { name: 'Chức năng chính' });
    expect(within(menu).getByRole('link', { name: 'Dự án' })).toHaveAttribute('href', '#/du-an');
    expect(within(menu).queryByRole('link', { name: 'Hôm nay' })).toBeNull();
  });
});

describe('M26-2: màn hình Hôm nay', () => {
  it('hiện ô số liệu, thẻ việc gọn, nút làm nhanh, lỗi nguồn, kế hoạch tuần, dự án gần đây và lưu trang đầu', async () => {
    const { calls } = mockServer({
      '/api/hom-nay': todayView(),
      '/api/trang-dau': HOME,
      'PUT /api/trang-dau': { trang: 'TONG_QUAN', macDinh: false, doiDuoc: true, luaChon: HOME.luaChon },
    });
    render(<TodayPage projectId="p1" />);
    expect(await screen.findByRole('heading', { name: 'Hôm nay' })).toBeInTheDocument();
    const kpi = (label: string) => screen.getByText(label, { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu');
    expect(kpi('Quá hạn')).toHaveTextContent('1');
    expect(kpi('Đến hạn hôm nay')).toHaveTextContent('1');
    expect(kpi('Chờ tôi xử lý')).toHaveTextContent('2');
    expect(kpi('Nhắc hạn chưa đọc')).toHaveTextContent('1');

    const card = screen.getByRole('link', { name: /Tồn tại quá hạn giả lập/ });
    expect(card).toHaveClass('ui-the-gon');
    expect(card).toHaveAttribute('href', '#/du-an/p1/hien-truong/ton-tai/t1');
    expect(card).toHaveTextContent('Quá hạn');
    expect(card).toHaveTextContent('Tôi duyệt');
    expect(screen.getByRole('note')).toHaveTextContent('Không tải được mục của Nguồn giả lập lỗi.');

    const quick = screen.getByRole('group', { name: 'Nút làm nhanh' });
    expect(quick).toHaveClass('ui-luoi-lam-nhanh');
    expect(within(quick).getByRole('link', { name: 'Lập nhật ký' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lap');
    expect(within(quick).getByRole('link', { name: 'Mở tồn tại' })).toBeInTheDocument();
    expect(within(quick).queryByRole('link', { name: 'Giao việc' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Tôi làm \(1\)/ }));
    expect(screen.queryByRole('link', { name: /Tồn tại quá hạn giả lập/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Nhật ký chờ xác nhận giả lập/ })).toHaveAttribute('href', '#/nhat-ky/d1');

    expect(screen.getByText(/Phân hệ kế hoạch kỳ chưa có/)).toBeInTheDocument();
    expect(screen.getByText(/Tuần 23\/11\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/Phân hệ bản tin sáng chưa có/)).toBeInTheDocument();
    const recent = screen.getByRole('heading', { name: 'Dự án gần đây' }).closest('section')!;
    expect(within(recent).getByRole('link', { name: 'DA-GL-01 — Dự án cầu giả lập' })).toHaveAttribute('href', '#/du-an/p1');
    expect(screen.getByRole('link', { name: /Nhắc hạn giả lập của dự án A/ })).toHaveClass('ui-the-gon');

    expect(calls.some((call) => call.url === '/api/hom-nay?duAnId=p1')).toBe(true);
    fireEvent.change(screen.getByLabelText('Trang đầu sau đăng nhập'), { target: { value: 'TONG_QUAN' } });
    await waitFor(() => expect(calls.some((call) => call.method === 'PUT' && call.url === '/api/trang-dau')).toBe(true));
    expect(JSON.parse(String(calls.find((call) => call.method === 'PUT')!.body))).toEqual({ trang: 'TONG_QUAN' });
    expect(screen.getByLabelText('Trang đầu sau đăng nhập')).toHaveValue('TONG_QUAN');
  });

  it('chưa chọn dự án thì không có nút làm nhanh; không có việc thì hiện ô trống', async () => {
    mockServer({
      '/api/hom-nay': todayView({
        kpi: { quaHan: 0, denHanHomNay: 0, choToiXuLy: 0, nhacHanChuaDoc: 0 },
        muc: [],
        nhom: { TOI_LAM: [], TOI_DUYET: [], TOI_GIAO: [], TOI_THEO_DOI: [] },
        loiNguon: [],
        lamNhanh: [],
        duAnDangChon: null,
        ghiChuLamNhanh: 'Chọn dự án để hiện nút làm nhanh.',
        duAnGanDay: [],
        nhacHan: { chuaDoc: 0, muc: [] },
      }),
      '/api/trang-dau': { ...HOME, doiDuoc: false, luaChon: [] },
    });
    render(<TodayPage projectId={null} />);
    expect(await screen.findByText('Chọn dự án để hiện nút làm nhanh.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Nút làm nhanh' })).toBeNull();
    expect(screen.getByText('Hôm nay bạn không có việc nào đang chờ.')).toBeInTheDocument();
    expect(screen.getByText('Chưa có dự án nào vừa mở.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Trang đầu sau đăng nhập')).toBeNull();
  });
});

describe('M26-2: vào trang sau đăng nhập', () => {
  it('người nội bộ, địa chỉ trống, vào Hôm nay; đã chọn Dự án thì ở lại; đã chọn Tổng quan thì sang Tổng quan', async () => {
    const home = { ...HOME };
    const server = mockServer({
      '/api/toi': { hoTen: 'Kế toán giả lập', vaiTro: [] },
      '/api/trang-dau': () => ({ body: home }),
      '/api/hom-nay': todayView(),
      '/api/du-an': PROJECTS,
      '/api/nhac-han': { muc: [] },
    });
    const { unmount } = render(<App loadHealth={healthy} />);
    expect(await screen.findByRole('heading', { name: 'Hôm nay' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/hom-nay');
    expect(server.calls.some((call) => call.url.startsWith('/api/hom-nay'))).toBe(true);
    unmount();

    home.trang = 'DU_AN';
    window.location.hash = '';
    const stay = render(<App loadHealth={healthy} />);
    expect(await screen.findByRole('link', { name: 'DA-GL-01' })).toBeInTheDocument();
    expect(window.location.hash).not.toBe('#/hom-nay');
    stay.unmount();

    home.trang = 'TONG_QUAN';
    window.location.hash = '';
    render(<App loadHealth={healthy} />);
    expect(await screen.findByRole('heading', { name: 'Tổng quan' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/tong-quan');
  });

  it('tài khoản ngoài, địa chỉ trống, ở danh sách dự án và không gọi trang Hôm nay', async () => {
    const { calls } = mockServer({
      '/api/toi': { hoTen: 'Người ngoài giả lập', taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: 'p1', quyen: [] }] },
      '/api/du-an': PROJECTS,
    });
    render(<App loadHealth={healthy} />);
    expect(await screen.findByRole('link', { name: 'DA-GL-01' })).toBeInTheDocument();
    expect(window.location.hash).not.toBe('#/hom-nay');
    expect(calls.some((call) => call.url.startsWith('/api/hom-nay') || call.url.startsWith('/api/trang-dau'))).toBe(false);
  });

  it('đổi dự án đang làm khi đang ở Hôm nay thì không rời trang và tải lại nút làm nhanh', async () => {
    localStorage.setItem('xaylap368.du-an-dang-lam', 'p1');
    window.location.hash = '#/hom-nay';
    mockServer({
      '/api/toi': { hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }] },
      '/api/du-an': PROJECTS,
      '/api/nhac-han': { muc: [] },
      '/api/cho-toi-duyet': { tong: 0 },
      '/api/trang-dau': HOME,
      '/api/hom-nay': (_init: RequestInit | undefined, url: string) => {
        const id = new URL(url, 'http://local').searchParams.get('duAnId');
        const view = todayView();
        if (id === 'p2') {
          view.lamNhanh = [{ ma: 'GHI_THU', ten: 'Ghi thu', duongDan: 'du-an/p2/dong-tien/thu-chi' }];
          view.duAnDangChon = 'p2';
        }
        return { body: view };
      },
    });
    render(<App loadHealth={healthy} />);
    expect(await screen.findByRole('link', { name: 'Lập nhật ký' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lap');
    const select = screen.getByLabelText('Dự án đang làm') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('p1'));
    fireEvent.change(select, { target: { value: 'p2' } });
    expect(window.location.hash).toBe('#/hom-nay');
    expect(await screen.findByRole('link', { name: 'Ghi thu' })).toHaveAttribute('href', '#/du-an/p2/dong-tien/thu-chi');
  });

  it('mở một dự án thì ghi vào dự án gần đây; tài khoản ngoài không ghi', async () => {
    window.location.hash = '#/du-an/p1';
    const internal = mockServer({
      '/api/toi': { hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] },
      '/api/du-an': PROJECTS,
      '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập', location: null, fundingSource: 'DAU_TU_CONG', workGrade: 'II', investor: null, pmu: null, supervisor: null, investmentDecisionDate: null, bidPackages: [] },
      '/api/du-an/p1/hop-dong': [],
      '/api/du-an/p1/nhan-su': [],
      '/api/du-an/p1/bao-cao/gia-tri': { tongGiaTri368: '0' },
      '/api/nhac-han': { muc: [] },
      '/api/cho-toi-duyet': { tong: 0 },
      'POST /api/hom-nay/du-an-gan-day': { duAnGanDay: [{ id: 'p1', ma: 'DA-GL-01', ten: 'Dự án cầu giả lập' }] },
    });
    const first = render(<App loadHealth={healthy} />);
    await waitFor(() => expect(internal.calls.some((call) => call.method === 'POST' && call.url === '/api/hom-nay/du-an-gan-day')).toBe(true));
    expect(JSON.parse(String(internal.calls.find((call) => call.url === '/api/hom-nay/du-an-gan-day')!.body))).toEqual({ duAnId: 'p1' });
    first.unmount();
    vi.unstubAllGlobals();

    window.location.hash = '#/du-an/p1';
    const external = mockServer({
      '/api/toi': { hoTen: 'Người ngoài giả lập', taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: 'p1', quyen: [] }] },
      '/api/du-an': PROJECTS,
      '/api/du-an/p1/hop-dong': [],
      '/api/du-an/p1/ton-tai': [],
    });
    render(<App loadHealth={healthy} />);
    expect(await screen.findByText('Chưa có hợp đồng nào mở cho tài khoản của bạn.')).toBeInTheDocument();
    expect(external.calls.some((call) => call.url.includes('hom-nay'))).toBe(false);
  });
});
