// VC-4b (docs/74; API VC-4): màn hình xác thực hai lớp — bước nhập mã khi đăng nhập, trang cài bắt buộc, thẻ ở Tài khoản của tôi
// (cài TOTP có mã QR, cài email, 10 mã khôi phục hiện một lần, tắt, tạo lại mã), Quản trị → Xác thực hai lớp. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/web/src/App';
import { ADMIN_TAB_LABELS, ADMIN_TAB_PERMISSION, ADMIN_TABS, visibleAdminTabs } from '../../app/web/src/admin/model';
import { getToken, setToken } from '../../app/web/src/api';
import { TwoFactorAccountCard, TwoFactorAdminTab } from '../../app/web/src/auth/TwoFactor';
import {
  challengeHint,
  isSetupPending,
  normalizeCode,
  overviewSummary,
  recoveryCodesText,
  setSetupPending,
  statusText,
  type TwoFactorStatus,
  type TwoFactorUserRow,
} from '../../app/web/src/auth/two-factor-model';
import { LoginPage } from '../../app/web/src/pages/LoginPage';
import { mockServer } from './helpers';

const CODES = ['AB12-CD34', 'EF56-GH78', 'JK9A-MN2B', 'PQ3C-RS4D', 'TU5E-VW6F', 'XY7G-Z82H', 'A3JB-K4MC', 'N5PD-Q6RE', 'S7TF-U8VG', 'W9XH-Y2ZJ'];
const healthy = async () => ({ trangThai: 'ok' as const, coSoDuLieu: 'ok' as const, thoiDiem: '2026-12-11T00:00:00.000Z' });

const offStatus: TwoFactorStatus = { daBat: false, phuongThuc: null, email: null, batBuoc: false, emailDungDuoc: true, soMaKhoiPhucConLai: 0, chiDeCaiDat: false };
const onStatus: TwoFactorStatus = { daBat: true, phuongThuc: 'TOTP', email: null, batBuoc: false, emailDungDuoc: true, soMaKhoiPhucConLai: 10, chiDeCaiDat: false };

function bodyOf(init: RequestInit | undefined): Record<string, unknown> {
  return JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
}

beforeEach(() => {
  localStorage.clear();
  setToken(null);
  window.location.hash = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
  localStorage.clear();
});

describe('VC-4b: hàm thuần', () => {
  it('lời dặn theo cách nhận mã, chuẩn hóa mã, câu trạng thái, tệp mã khôi phục, cờ cài bắt buộc', () => {
    expect(challengeHint({ phuongThuc: 'TOTP' })).toMatch(/ứng dụng sinh mã/);
    expect(challengeHint({ phuongThuc: 'EMAIL', daGuiEmail: true, guiToi: 'k***@gia-lap.vn' })).toMatch(/k\*\*\*@gia-lap\.vn/);
    expect(challengeHint({ phuongThuc: 'EMAIL', daGuiEmail: false })).toMatch(/mã khôi phục/);
    expect(normalizeCode(' 123 456 ')).toBe('123456');
    expect(normalizeCode(' ab12-cd34 ')).toBe('ab12-cd34');
    expect(statusText(offStatus)).toBe('Chưa bật.');
    expect(statusText({ ...offStatus, batBuoc: true })).toMatch(/bắt buộc/);
    expect(statusText({ ...onStatus, soMaKhoiPhucConLai: 7 })).toMatch(/ứng dụng sinh mã.*Còn 7 mã khôi phục/);
    const text = recoveryCodesText(CODES, 'Phần mềm giả lập');
    expect(text.split('\n').filter((l) => /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(l))).toHaveLength(10);
    expect(isSetupPending()).toBe(false);
    setSetupPending(true);
    expect(isSetupPending()).toBe(true);
    setSetupPending(false);
    expect(isSetupPending()).toBe(false);
  });

  it('thẻ Quản trị → Xác thực hai lớp chỉ cho người quản lý người dùng; câu tóm tắt đếm người bắt buộc chưa cài', () => {
    expect(ADMIN_TABS).toContain('hai-lop');
    expect(ADMIN_TAB_LABELS['hai-lop']).toBe('Xác thực hai lớp');
    expect(ADMIN_TAB_PERMISSION['hai-lop']).toBe('NGUOI_DUNG_QUAN_LY');
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['NGUOI_DUNG_QUAN_LY'] }] })).toContain('hai-lop');
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'KE_TOAN', duAnId: null, quyen: ['THANH_TOAN_XEM'] }] })).not.toContain('hai-lop');
    const rows = [
      { batBuoc: true, daBat: true },
      { batBuoc: true, daBat: false },
      { batBuoc: false, daBat: false },
    ] as TwoFactorUserRow[];
    expect(overviewSummary(rows)).toBe('1/3 người đã bật. 1 người bắt buộc nhưng chưa cài (sẽ phải cài ở lần đăng nhập kế tiếp).');
  });
});

describe('VC-4b: bước nhập mã khi đăng nhập', () => {
  it('mật khẩu đúng nhưng đã bật hai lớp: chưa lưu mã thông báo, hiện ô nhập mã; mã sai báo lỗi; mã đúng thì vào phần mềm', async () => {
    const onLoggedIn = vi.fn();
    const server = mockServer({
      'POST /api/dang-nhap': { canMaHaiLop: true, maThuThach: '00000000-0000-4000-8000-000000000001', phuongThuc: 'TOTP', nguoiDung: { id: 'u1', hoTen: 'Kỹ sư giả lập' } },
      'POST /api/dang-nhap/hai-lop': (init: RequestInit | undefined) =>
        bodyOf(init).ma === '123456' ? { body: { token: 'tok-day-du', nguoiDung: { id: 'u1', hoTen: 'Kỹ sư giả lập' } } } : { status: 401, body: { message: 'Mã xác thực không đúng. Còn 4 lần thử.' } },
    });
    render(<LoginPage onLoggedIn={onLoggedIn} trial={false} />);
    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'kysu' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'mat-khau-gia-lap' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect(await screen.findByRole('heading', { name: 'Xác thực hai lớp' })).toBeTruthy();
    expect(screen.getByText(/ứng dụng sinh mã/)).toBeTruthy();
    expect(getToken()).toBeNull();
    expect(onLoggedIn).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Mã xác thực/), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Còn 4 lần thử');

    fireEvent.change(screen.getByLabelText(/Mã xác thực/), { target: { value: '123 456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(onLoggedIn).toHaveBeenCalled());
    expect(getToken()).toBe('tok-day-du');
    const sent = server.calls.filter((c) => c.url === '/api/dang-nhap/hai-lop').map((c) => JSON.parse(String(c.body)));
    expect(sent.at(-1)).toEqual({ maThuThach: '00000000-0000-4000-8000-000000000001', ma: '123456' });
  });

  it('nhận mã qua email: hiện địa chỉ đã che; nhập mã khôi phục được gửi nguyên dạng; nút Đăng nhập lại quay về ô mật khẩu', async () => {
    const server = mockServer({
      'POST /api/dang-nhap': { canMaHaiLop: true, maThuThach: '00000000-0000-4000-8000-000000000002', phuongThuc: 'EMAIL', daGuiEmail: true, guiToi: 'k***@gia-lap.vn' },
      'POST /api/dang-nhap/hai-lop': { token: 'tok-2', soMaKhoiPhucConLai: 9 },
    });
    const onLoggedIn = vi.fn();
    const { unmount } = render(<LoginPage onLoggedIn={onLoggedIn} trial={false} />);
    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'kysu' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect(await screen.findByText(/k\*\*\*@gia-lap\.vn/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập lại' }));
    expect(screen.getByRole('heading', { name: 'Đăng nhập' })).toBeTruthy();
    expect((screen.getByLabelText('Mật khẩu') as HTMLInputElement).value).toBe('');
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    fireEvent.change(await screen.findByLabelText(/Mã xác thực/), { target: { value: 'AB12-CD34' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(onLoggedIn).toHaveBeenCalled());
    expect(JSON.parse(String(server.calls.find((c) => c.url === '/api/dang-nhap/hai-lop')?.body)).ma).toBe('AB12-CD34');
    unmount();
  });
});

describe('VC-4b: đăng nhập trả canCaiHaiLop thì đưa thẳng vào trang cài', () => {
  it('chỉ vẽ trang cài (không gọi trang khác); quét QR, nhập mã đầu tiên, hiện 10 mã khôi phục, đổi sang mã thông báo đầy đủ rồi vào phần mềm', async () => {
    const server = mockServer({
      'POST /api/dang-nhap': { token: 'tok-tam', canCaiHaiLop: true, nguoiDung: { id: 'u9', hoTen: 'Quản trị giả lập' } },
      '/api/toi/hai-lop': (init: RequestInit | undefined, url: string) => ({ body: getToken() === 'tok-tam' && url ? { ...offStatus, batBuoc: true, chiDeCaiDat: true } : { ...onStatus, batBuoc: true } }),
      'POST /api/toi/hai-lop/bat-dau': { phuongThuc: 'TOTP', khoaBiMat: 'JBSWY3DPEHPK3PXP', duongDan: 'otpauth://totp/Gia%20lap:qt?secret=JBSWY3DPEHPK3PXP&issuer=Gia%20lap' },
      'POST /api/toi/hai-lop/xac-nhan': { daBat: true, phuongThuc: 'TOTP', maKhoiPhuc: CODES, token: 'tok-day-du' },
      '/api/toi': { id: 'u9', hoTen: 'Quản trị giả lập', vaiTro: [] },
      '/api/trang-dau': { trang: 'DU_AN', macDinh: true, doiDuoc: true, luaChon: ['DU_AN'] },
      '/api/du-an': [],
    });
    render(<App loadHealth={healthy} />);
    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'quantri' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect(await screen.findByRole('heading', { name: 'Cài xác thực hai lớp' })).toBeTruthy();
    expect(isSetupPending()).toBe(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Dùng ứng dụng sinh mã' }));
    expect(await screen.findByRole('img', { name: /Mã QR/ })).toBeTruthy();
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Mã 6 số/), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bật xác thực hai lớp' }));
    expect(await screen.findByRole('list', { name: 'Mã khôi phục' })).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(10);
    // Trước khi bấm vào phần mềm, chưa gọi đường nào ngoài /toi/hai-lop (mã tạm bị máy chủ chặn ở mọi đường khác).
    const before = server.calls.map((c) => c.url);
    expect(before.every((u) => u === '/api/dang-nhap' || u.startsWith('/api/toi/hai-lop') || u === '/api/suc-khoe')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /vào phần mềm/ }));
    await waitFor(() => expect(getToken()).toBe('tok-day-du'));
    expect(isSetupPending()).toBe(false);
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/toi')).toBe(true));
  });

  it('tải lại trang khi còn cờ cài bắt buộc thì vẫn vào thẳng trang cài; Đăng xuất xóa mã và cờ', async () => {
    setToken('tok-tam');
    setSetupPending(true);
    mockServer({ '/api/toi/hai-lop': { ...offStatus, batBuoc: true, chiDeCaiDat: true, emailDungDuoc: false } });
    render(<App loadHealth={healthy} />);
    expect(await screen.findByRole('heading', { name: 'Cài xác thực hai lớp' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Dùng ứng dụng sinh mã' })).toBeTruthy();
    // Công ty không cho email (hoặc máy chủ chưa gửi được thư): không hiện nút nhận mã qua email.
    expect(screen.queryByRole('button', { name: 'Nhận mã qua email' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeTruthy();
    expect(getToken()).toBeNull();
    expect(isSetupPending()).toBe(false);
  });
});

describe('VC-4b: thẻ Xác thực hai lớp ở Tài khoản của tôi', () => {
  it('cài bằng email: nhập địa chỉ, gửi mã, nhập mã kèm mã lượt gửi thư, hiện 10 mã khôi phục', async () => {
    let enabled = false;
    const server = mockServer({
      '/api/toi/hai-lop': () => ({ body: enabled ? { ...onStatus, phuongThuc: 'EMAIL', email: 'k***@gia-lap.vn' } : offStatus }),
      'POST /api/toi/hai-lop/bat-dau': { phuongThuc: 'EMAIL', maThuThach: '00000000-0000-4000-8000-000000000003', guiToi: 'k***@gia-lap.vn' },
      'POST /api/toi/hai-lop/xac-nhan': () => {
        enabled = true;
        return { body: { daBat: true, phuongThuc: 'EMAIL', maKhoiPhuc: CODES } };
      },
    });
    setToken('tok');
    render(<TwoFactorAccountCard />);
    expect(await screen.findByText('Chưa bật.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cài xác thực hai lớp' }));
    fireEvent.click(screen.getByRole('button', { name: 'Nhận mã qua email' }));
    fireEvent.change(screen.getByLabelText(/Email nhận mã/), { target: { value: 'kysu@gia-lap.vn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi mã tới email' }));
    expect(await screen.findByText(/Đã gửi mã 6 số tới k\*\*\*@gia-lap\.vn/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Mã 6 số/), { target: { value: '111222' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bật xác thực hai lớp' }));
    expect(await screen.findByRole('list', { name: 'Mã khôi phục' })).toBeTruthy();
    expect(await screen.findByText(/nhận mã bằng mã gửi email \(k\*\*\*@gia-lap\.vn\)/)).toBeTruthy();
    const start = server.calls.find((c) => c.url === '/api/toi/hai-lop/bat-dau');
    expect(JSON.parse(String(start?.body))).toEqual({ phuongThuc: 'EMAIL', email: 'kysu@gia-lap.vn' });
    const confirm = server.calls.find((c) => c.url === '/api/toi/hai-lop/xac-nhan');
    expect(JSON.parse(String(confirm?.body))).toEqual({ ma: '111222', maThuThach: '00000000-0000-4000-8000-000000000003' });
  });

  it('đang bật: tạo lại mã khôi phục (hiện bộ mới), tắt (có hỏi lại); người bắt buộc không có nút Tắt', async () => {
    let enabled = true;
    const server = mockServer({
      '/api/toi/hai-lop': () => ({ body: enabled ? onStatus : offStatus }),
      'POST /api/toi/hai-lop/ma-khoi-phuc': { maKhoiPhuc: CODES },
      'POST /api/toi/hai-lop/tat': () => {
        enabled = false;
        return { body: { daBat: false } };
      },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    setToken('tok');
    const { unmount } = render(<TwoFactorAccountCard />);
    expect(await screen.findByText(/Còn 10 mã khôi phục/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Mã 6 số trong ứng dụng/), { target: { value: '222 333' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo lại mã khôi phục' }));
    expect(await screen.findByRole('list', { name: 'Mã khôi phục' })).toBeTruthy();
    expect(JSON.parse(String(server.calls.find((c) => c.url === '/api/toi/hai-lop/ma-khoi-phuc')?.body))).toEqual({ ma: '222333' });
    fireEvent.change(screen.getByLabelText(/Mã 6 số trong ứng dụng/), { target: { value: '444555' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tắt xác thực hai lớp' }));
    expect(await screen.findByText('Chưa bật.')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Mã khôi phục' })).toBeNull();
    unmount();

    mockServer({ '/api/toi/hai-lop': { ...onStatus, batBuoc: true } });
    render(<TwoFactorAccountCard />);
    expect(await screen.findByText(/bắt buộc dùng xác thực hai lớp nên không tắt được/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tắt xác thực hai lớp' })).toBeNull();
  });
});

describe('VC-4b: Quản trị → Xác thực hai lớp', () => {
  const rows: TwoFactorUserRow[] = [
    { id: 'u1', tenDangNhap: 'quantri', hoTen: 'Quản trị giả lập', taiKhoanNgoai: false, batBuoc: true, daBat: true, phuongThuc: 'TOTP', batLuc: '2026-12-10T02:00:00.000Z', soMaKhoiPhucConLai: 10 },
    { id: 'u2', tenDangNhap: 'kysu', hoTen: 'Kỹ sư giả lập', taiKhoanNgoai: false, batBuoc: false, daBat: true, phuongThuc: 'EMAIL', batLuc: '2026-12-10T03:00:00.000Z', soMaKhoiPhucConLai: 8 },
    { id: 'u3', tenDangNhap: 'tvgs.gl', hoTen: 'Tư vấn giả lập', taiKhoanNgoai: true, batBuoc: true, daBat: false, phuongThuc: null, batLuc: null, soMaKhoiPhucConLai: 0 },
  ];

  it('lưu cấu hình bắt buộc; danh sách ai đã bật; Đặt lại gọi đúng người, không có nút cho chính mình hay người chưa bật', async () => {
    const server = mockServer({
      '/api/cai-dat/hai-lop': { batBuocQuanTri: false, batBuocTaiKhoanNgoai: false, choPhepEmail: true, tenHienThi: 'Xây lắp giả lập', emailSanSang: false },
      'PUT /api/cai-dat/hai-lop': (init: RequestInit | undefined) => ({ body: bodyOf(init) }),
      '/api/cai-dat/hai-lop/nguoi-dung': rows,
      'POST /api/nguoi-dung/u2/hai-lop/dat-lai': { daDatLai: true },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    setToken('tok');
    render(<TwoFactorAdminTab myId="u1" />);
    expect(await screen.findByText(/2\/3 người đã bật\. 1 người bắt buộc nhưng chưa cài/)).toBeTruthy();
    expect(screen.getByText(/Máy chủ chưa cấu hình gửi email/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Đặt lại' })).toHaveLength(1);

    fireEvent.click(screen.getByLabelText('Bắt buộc cho quản trị'));
    fireEvent.click(screen.getByLabelText(/Bắt buộc cho tài khoản ngoài/));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    expect(await screen.findByText(/Đã lưu\./)).toBeTruthy();
    expect(JSON.parse(String(server.calls.find((c) => c.method === 'PUT')?.body))).toEqual({ batBuocQuanTri: true, batBuocTaiKhoanNgoai: true, choPhepEmail: true, tenHienThi: 'Xây lắp giả lập', soNgayGhiNhoMay: 30 }); // VC-4c thêm số ngày ghi nhớ máy

    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/nguoi-dung/u2/hai-lop/dat-lai')).toBe(true));
  });
});
