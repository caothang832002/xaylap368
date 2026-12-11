// VC-4c (docs/74 mục VC-4c): ghi nhớ máy quen — ô "Ghi nhớ máy này" ở bước nhập mã (ẩn khi nhập mã khôi phục, ẩn khi công ty tắt),
// thẻ máy cất trong trình duyệt theo tên đăng nhập và gửi kèm lần đăng nhập sau, danh sách máy ở Tài khoản của tôi (xóa, quên mọi máy),
// cột và nút Xóa máy ở Quản trị, ô số ngày trong cấu hình. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getToken, setToken } from '../../app/web/src/api';
import { TwoFactorAccountCard, TwoFactorAdminTab } from '../../app/web/src/auth/TwoFactor';
import {
  devicesSummary,
  getDeviceToken,
  isRecoveryCodeInput,
  rememberLabel,
  setDeviceToken,
  type TrustedDeviceRow,
  type TwoFactorStatus,
  type TwoFactorUserRow,
} from '../../app/web/src/auth/two-factor-model';
import { LoginPage } from '../../app/web/src/pages/LoginPage';
import { mockServer } from './helpers';

const THE_MAY = 'a'.repeat(43);
const onStatus: TwoFactorStatus = { daBat: true, phuongThuc: 'TOTP', email: null, batBuoc: false, emailDungDuoc: true, soMaKhoiPhucConLai: 10, chiDeCaiDat: false, soNgayGhiNhoMay: 30, soMayGhiNho: 2 };
const devices: TrustedDeviceRow[] = [
  { id: 'm1', tenMay: 'Chrome trên Windows', ghiNhoLuc: '2026-12-01T02:00:00.000Z', dungLanCuoi: '2026-12-10T02:00:00.000Z', hetHan: '2026-12-31T02:00:00.000Z', conHieuLuc: true },
  { id: 'm2', tenMay: 'Safari trên iPhone', ghiNhoLuc: '2026-12-02T02:00:00.000Z', dungLanCuoi: '2026-12-09T02:00:00.000Z', hetHan: '2027-01-01T02:00:00.000Z', conHieuLuc: true },
];

function bodyOf(init: RequestInit | undefined): Record<string, unknown> {
  return JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
}

beforeEach(() => {
  localStorage.clear();
  setToken(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
  localStorage.clear();
});

async function loginUntilCode(username: string) {
  fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: username } });
  fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'mat-khau-gia-lap' } });
  fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
}

describe('VC-4c: hàm thuần', () => {
  it('nhận ra mã khôi phục, nhãn ô ghi nhớ, thẻ máy cất riêng theo tên đăng nhập trong khóa xaylap368.may-quen, câu tóm tắt', () => {
    expect(isRecoveryCodeInput('123 456')).toBe(false);
    expect(isRecoveryCodeInput('ab12-cd34')).toBe(true);
    expect(rememberLabel(30)).toBe('Ghi nhớ máy này 30 ngày');
    expect(getDeviceToken('kysu')).toBeUndefined();
    setDeviceToken('KySu', THE_MAY);
    setDeviceToken('ketoan', 'b'.repeat(43));
    expect(getDeviceToken('kysu')).toBe(THE_MAY);
    expect(JSON.parse(localStorage.getItem('xaylap368.may-quen') ?? '{}')).toEqual({ kysu: THE_MAY, ketoan: 'b'.repeat(43) });
    setDeviceToken('kysu', null);
    expect(getDeviceToken('kysu')).toBeUndefined();
    expect(getDeviceToken('ketoan')).toBe('b'.repeat(43));
    localStorage.setItem('xaylap368.may-quen', 'khong-phai-json');
    expect(getDeviceToken('ketoan')).toBeUndefined();
    expect(devicesSummary([], 0)).toMatch(/đã tắt ghi nhớ máy/);
    expect(devicesSummary([], 30)).toMatch(/Chưa ghi nhớ máy nào/);
    expect(devicesSummary(devices, 30)).toMatch(/^2 máy đã ghi nhớ/);
  });

  it('trình duyệt chặn lưu trữ: không lỗi, coi như chưa ghi nhớ', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bị chặn');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bị chặn');
    });
    expect(() => setDeviceToken('kysu', THE_MAY)).not.toThrow();
    expect(getDeviceToken('kysu')).toBeUndefined();
  });
});

describe('VC-4c: ô Ghi nhớ máy này khi đăng nhập', () => {
  it('chọn ô và nhập mã đúng: gửi ghiNhoMay, cất thẻ máy; lần sau gửi kèm thẻ và máy chủ bỏ qua bước hai', async () => {
    let call = 0;
    const server = mockServer({
      'POST /api/dang-nhap': () => {
        call += 1;
        return call === 1
          ? { body: { canMaHaiLop: true, maThuThach: '00000000-0000-4000-8000-000000000011', phuongThuc: 'TOTP', soNgayGhiNhoMay: 30 } }
          : { body: { token: 'tok-may-quen', boQuaHaiLop: true } };
      },
      'POST /api/dang-nhap/hai-lop': { token: 'tok-1', theMay: THE_MAY, hanGhiNho: '2027-01-10T00:00:00.000Z' },
    });
    const onLoggedIn = vi.fn();
    const first = render(<LoginPage onLoggedIn={onLoggedIn} trial={false} />);
    await loginUntilCode('kysu');
    const box = await screen.findByLabelText('Ghi nhớ máy này 30 ngày');
    expect((box as HTMLInputElement).checked).toBe(false); // mặc định không chọn
    fireEvent.click(box);
    expect(screen.getByText(/Máy dùng chung thì để trống/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Mã xác thực/), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(onLoggedIn).toHaveBeenCalledTimes(1));
    expect(bodyOf({ body: server.calls.find((c) => c.url === '/api/dang-nhap/hai-lop')?.body } as RequestInit)).toEqual({
      maThuThach: '00000000-0000-4000-8000-000000000011',
      ma: '123456',
      ghiNhoMay: true,
    });
    expect(getDeviceToken('kysu')).toBe(THE_MAY);
    first.unmount();

    setToken(null);
    render(<LoginPage onLoggedIn={onLoggedIn} trial={false} />);
    await loginUntilCode('kysu');
    await waitFor(() => expect(onLoggedIn).toHaveBeenCalledTimes(2));
    expect(getToken()).toBe('tok-may-quen');
    const logins = server.calls.filter((c) => c.url === '/api/dang-nhap').map((c) => JSON.parse(String(c.body)) as Record<string, unknown>);
    expect(logins[0].theMay).toBeUndefined();
    expect(logins[1]).toEqual({ tenDangNhap: 'kysu', matKhau: 'mat-khau-gia-lap', theMay: THE_MAY });
  });

  it('nhập mã khôi phục thì ẩn ô ghi nhớ và không gửi ghiNhoMay; công ty tắt (0 ngày) thì không có ô', async () => {
    const server = mockServer({
      'POST /api/dang-nhap': { canMaHaiLop: true, maThuThach: '00000000-0000-4000-8000-000000000012', phuongThuc: 'TOTP', soNgayGhiNhoMay: 30 },
      'POST /api/dang-nhap/hai-lop': { token: 'tok-2', soMaKhoiPhucConLai: 9 },
    });
    const onLoggedIn = vi.fn();
    const { unmount } = render(<LoginPage onLoggedIn={onLoggedIn} trial={false} />);
    await loginUntilCode('kysu');
    fireEvent.click(await screen.findByLabelText('Ghi nhớ máy này 30 ngày'));
    fireEvent.change(screen.getByLabelText(/Mã xác thực/), { target: { value: 'AB12-CD34' } });
    expect(screen.queryByLabelText(/Ghi nhớ máy này/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(onLoggedIn).toHaveBeenCalled());
    expect(JSON.parse(String(server.calls.find((c) => c.url === '/api/dang-nhap/hai-lop')?.body))).toEqual({ maThuThach: '00000000-0000-4000-8000-000000000012', ma: 'AB12-CD34' });
    expect(getDeviceToken('kysu')).toBeUndefined();
    unmount();

    mockServer({ 'POST /api/dang-nhap': { canMaHaiLop: true, maThuThach: '00000000-0000-4000-8000-000000000013', phuongThuc: 'TOTP', soNgayGhiNhoMay: 0 } });
    render(<LoginPage onLoggedIn={vi.fn()} trial={false} />);
    await loginUntilCode('kysu');
    expect(await screen.findByLabelText(/Mã xác thực/)).toBeTruthy();
    expect(screen.queryByLabelText(/Ghi nhớ máy này/)).toBeNull();
  });
});

describe('VC-4c: máy đã ghi nhớ ở Tài khoản của tôi', () => {
  it('liệt kê máy (tên, ngày ghi nhớ, lần dùng cuối); xóa từng máy; Quên mọi máy', async () => {
    let rows = [...devices];
    const server = mockServer({
      '/api/toi/hai-lop': () => ({ body: { ...onStatus, soMayGhiNho: rows.length } }),
      '/api/toi/hai-lop/may': () => ({ body: rows }),
      'DELETE /api/toi/hai-lop/may/m2': () => {
        rows = rows.filter((r) => r.id !== 'm2');
        return { body: { daXoa: 1 } };
      },
      'POST /api/toi/hai-lop/may/quen-tat-ca': () => {
        rows = [];
        return { body: { daXoa: 1 } };
      },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    setToken('tok');
    render(<TwoFactorAccountCard />);
    expect(await screen.findByRole('heading', { name: 'Máy đã ghi nhớ' })).toBeTruthy();
    expect(await screen.findByText('Chrome trên Windows')).toBeTruthy();
    expect(screen.getByText('Safari trên iPhone')).toBeTruthy();
    expect(screen.getByText(/2 máy đã ghi nhớ/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Xóa' })[1]);
    await waitFor(() => expect(screen.queryByText('Safari trên iPhone')).toBeNull());
    expect(server.calls.some((c) => c.method === 'DELETE' && c.url === '/api/toi/hai-lop/may/m2')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Quên mọi máy' }));
    expect(await screen.findByText(/Chưa ghi nhớ máy nào/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Quên mọi máy' })).toBeNull();
  });
});

describe('VC-4c: Quản trị → Xác thực hai lớp', () => {
  const rows: TwoFactorUserRow[] = [
    { id: 'u1', tenDangNhap: 'quantri', hoTen: 'Quản trị giả lập', taiKhoanNgoai: false, batBuoc: true, daBat: true, phuongThuc: 'TOTP', batLuc: '2026-12-10T02:00:00.000Z', soMaKhoiPhucConLai: 10, soMayGhiNho: 0 },
    { id: 'u2', tenDangNhap: 'kysu', hoTen: 'Kỹ sư giả lập', taiKhoanNgoai: false, batBuoc: false, daBat: true, phuongThuc: 'EMAIL', batLuc: '2026-12-10T03:00:00.000Z', soMaKhoiPhucConLai: 8, soMayGhiNho: 3 },
  ];

  it('cột số máy ghi nhớ và nút Xóa máy; ô số ngày ghi nhớ (0–90) gửi kèm cấu hình, số sai thì báo lỗi, không gửi', async () => {
    const server = mockServer({
      '/api/cai-dat/hai-lop': { batBuocQuanTri: false, batBuocTaiKhoanNgoai: false, choPhepEmail: true, tenHienThi: 'Xây lắp giả lập', soNgayGhiNhoMay: 30, emailSanSang: true },
      'PUT /api/cai-dat/hai-lop': (init: RequestInit | undefined) => ({ body: bodyOf(init) }),
      '/api/cai-dat/hai-lop/nguoi-dung': rows,
      'DELETE /api/nguoi-dung/u2/hai-lop/may': { daXoa: 3 },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    setToken('tok');
    render(<TwoFactorAdminTab myId="u1" />);
    expect(await screen.findByRole('columnheader', { name: 'Máy ghi nhớ' })).toBeTruthy();
    const buttons = await screen.findAllByRole('button', { name: 'Xóa máy' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(server.calls.some((c) => c.method === 'DELETE' && c.url === '/api/nguoi-dung/u2/hai-lop/may')).toBe(true));

    const days = screen.getByLabelText(/Số ngày ghi nhớ máy quen/) as HTMLInputElement;
    expect(days.value).toBe('30');
    fireEvent.change(days, { target: { value: '120' } });
    expect(screen.getByText('Nhập số nguyên từ 0 đến 90.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(server.calls.some((c) => c.method === 'PUT')).toBe(false);
    fireEvent.change(days, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    expect(await screen.findByText(/Đã lưu\./)).toBeTruthy();
    expect(JSON.parse(String(server.calls.find((c) => c.method === 'PUT')?.body))).toEqual({
      batBuocQuanTri: false,
      batBuocTaiKhoanNgoai: false,
      choPhepEmail: true,
      tenHienThi: 'Xây lắp giả lập',
      soNgayGhiNhoMay: 0,
    });
  });
});
