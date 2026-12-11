// VC-4c (docs/74 mục VC-4c): ghi nhớ máy quen khi đăng nhập hai lớp — thẻ thiết bị chỉ lưu băm, bỏ qua bước hai trên máy quen,
// hết hiệu lực khi quá hạn, đổi mật khẩu, tắt hoặc cài lại hai lớp, tạo lại mã khôi phục, quản trị đặt lại, xóa máy, quên mọi máy;
// cấu hình số ngày (0 là tắt); tối đa 10 máy mỗi người. Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { totpCode } from '../../app/server/src/auth/totp.js';
import { TwoFactorService } from '../../app/server/src/auth/two-factor.controller.js';
import {
  DEFAULT_TWO_FACTOR_CONFIG,
  deviceNameFromUserAgent,
  hashDeviceToken,
  looksLikeDeviceToken,
  MAX_TRUSTED_DEVICES,
  newDeviceToken,
  twoFactorConfigOf,
  type TwoFactorConfig,
} from '../../app/server/src/auth/two-factor.js';
import { PERSONAL_DATA_INVENTORY, USER_REFERENCES_DELETED } from '../../app/server/src/privacy/personal-data.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const PASSWORD = 'mat-khau-gia-lap-vc4c';
const UA_CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const DAY_MS = 24 * 60 * 60 * 1000;

describe('VC-4c: hàm thuần (không cần cơ sở dữ liệu)', () => {
  it('tên máy rút gọn từ trình duyệt; thẻ 32 byte base64url, băm SHA-256 khác thẻ', () => {
    expect(deviceNameFromUserAgent(UA_CHROME_WIN)).toBe('Chrome trên Windows');
    expect(deviceNameFromUserAgent(UA_SAFARI_IPHONE)).toBe('Safari trên iPhone');
    expect(deviceNameFromUserAgent(`${UA_CHROME_WIN} Edg/131.0.0.0`)).toBe('Edge trên Windows');
    expect(deviceNameFromUserAgent('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox trên Linux');
    expect(deviceNameFromUserAgent(undefined)).toBe('Trình duyệt trên máy không rõ');
    const token = newDeviceToken();
    expect(looksLikeDeviceToken(token)).toBe(true);
    expect(looksLikeDeviceToken('ngan')).toBe(false);
    expect(looksLikeDeviceToken(undefined)).toBe(false);
    expect(hashDeviceToken(token)).not.toBe(token);
    expect(hashDeviceToken(token)).toBe(hashDeviceToken(token));
    expect(newDeviceToken()).not.toBe(token);
  });

  it('cấu hình số ngày ghi nhớ: mặc định 30, nhận 0–90, giá trị sai trở về mặc định', () => {
    expect(DEFAULT_TWO_FACTOR_CONFIG.soNgayGhiNhoMay).toBe(30);
    expect(twoFactorConfigOf({}).soNgayGhiNhoMay).toBe(30);
    expect(twoFactorConfigOf({ soNgayGhiNhoMay: 0 }).soNgayGhiNhoMay).toBe(0);
    expect(twoFactorConfigOf({ soNgayGhiNhoMay: 90 }).soNgayGhiNhoMay).toBe(90);
    expect(twoFactorConfigOf({ soNgayGhiNhoMay: 91 }).soNgayGhiNhoMay).toBe(30);
    expect(twoFactorConfigOf({ soNgayGhiNhoMay: 1.5 }).soNgayGhiNhoMay).toBe(30);
  });

  it('bảng kê dữ liệu cá nhân có tên máy và thời điểm dùng; xóa dữ liệu cá nhân xóa máy đã ghi nhớ', () => {
    const item = PERSONAL_DATA_INVENTORY.find((i) => i.ma === 'XAC_THUC_HAI_LOP');
    expect(item?.truong).toEqual(expect.arrayContaining(['TrustedDevice.userId', 'TrustedDevice.name', 'TrustedDevice.lastUsedAt']));
    expect(USER_REFERENCES_DELETED).toContain('TrustedDevice.userId');
  });
});

describe.skipIf(!hasDatabase)('VC-4c: ghi nhớ máy qua API', () => {
  let t: TestApp;
  let admin: TestUser;
  let service: TwoFactorService;
  let config: TwoFactorConfig = { ...DEFAULT_TWO_FACTOR_CONFIG };

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    service = t.app.get(TwoFactorService);
    // Cấu hình chỉ thay trên ứng dụng của tệp này (các tệp kiểm thử khác chạy song song cùng cơ sở dữ liệu).
    service.loadConfig = async () => config;
  });
  afterAll(async () => {
    await t?.close();
  });

  const as = (token: string): TestUser => ({ id: '', token });
  const login = (username: string, theMay?: string) => api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: PASSWORD, ...(theMay ? { theMay } : {}) });
  const deviceCount = (userId: string) => t.prisma.trustedDevice.count({ where: { userId } });

  /** Người dùng mới đã bật TOTP (bước hiện tại đã dùng khi xác nhận cài). */
  async function userWithTotp() {
    const username = uniq('may-quen');
    const user = await t.prisma.user.create({ data: { username, fullName: 'Người dùng giả lập VC-4c', passwordHash: await hashPassword(PASSWORD) } });
    const token = (await login(username).expect(200)).body.token as string;
    const start = await api(t.app, as(token)).post('/toi/hai-lop/bat-dau', { phuongThuc: 'TOTP' }).expect(200);
    const secret = start.body.khoaBiMat as string;
    const ok = await api(t.app, as(token)).post('/toi/hai-lop/xac-nhan', { ma: totpCode(secret) }).expect(200);
    return { id: user.id, username, secret, token, recovery: ok.body.maKhoiPhuc as string[] };
  }

  /** Ghi nhớ một máy trực tiếp qua dịch vụ (để kiểm các đường làm thẻ hết hiệu lực mà không tốn bước TOTP). */
  async function remember(userId: string, ua = UA_CHROME_WIN, days = 30) {
    return (await service.rememberDevice(userId, ua, days)).token;
  }

  it('chọn ghi nhớ và nhập mã đúng: trả thẻ một lần, kho chỉ giữ băm; lần sau đúng thẻ thì bỏ qua bước hai và ghi nhật ký', async () => {
    config = { ...DEFAULT_TWO_FACTOR_CONFIG };
    const u = await userWithTotp();
    const first = await login(u.username).expect(200);
    expect(first.body.canMaHaiLop).toBe(true);
    expect(first.body.soNgayGhiNhoMay).toBe(30);
    const verified = await api(t.app)
      .post('/dang-nhap/hai-lop', { maThuThach: first.body.maThuThach, ma: totpCode(u.secret, Date.now() + 30_000), ghiNhoMay: true })
      .set('User-Agent', UA_CHROME_WIN)
      .expect(200);
    const theMay = verified.body.theMay as string;
    expect(looksLikeDeviceToken(theMay)).toBe(true);
    expect(new Date(verified.body.hanGhiNho).getTime()).toBeGreaterThan(Date.now() + 29 * DAY_MS);
    const rows = await t.prisma.trustedDevice.findMany({ where: { userId: u.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(hashDeviceToken(theMay));
    expect(JSON.stringify(rows)).not.toContain(theMay);
    expect(rows[0].name).toBe('Chrome trên Windows');
    const rememberLog = await t.prisma.accessLog.findFirstOrThrow({ where: { userId: u.id, kind: 'DANG_NHAP', path: '/api/dang-nhap/hai-lop' }, orderBy: { at: 'desc' } });
    expect(rememberLog.detail).toMatchObject({ haiLop: 'MA', ghiNhoMay: true, tenMay: 'Chrome trên Windows' });

    const before = rows[0].lastUsedAt.getTime();
    await new Promise((r) => setTimeout(r, 15));
    const skipped = await login(u.username, theMay).expect(200);
    expect(typeof skipped.body.token).toBe('string');
    expect(skipped.body.boQuaHaiLop).toBe(true);
    expect(skipped.body.canMaHaiLop).toBeUndefined();
    await api(t.app, as(skipped.body.token)).get('/toi').expect(200);
    const log = await t.prisma.accessLog.findFirstOrThrow({ where: { userId: u.id, kind: 'DANG_NHAP', path: '/api/dang-nhap' }, orderBy: { at: 'desc' } });
    expect(log.detail).toMatchObject({ haiLop: 'MAY_DA_GHI_NHO', ghiChu: 'Bỏ qua bước hai nhờ máy đã ghi nhớ', tenMay: 'Chrome trên Windows' });
    const after = await t.prisma.trustedDevice.findFirstOrThrow({ where: { userId: u.id } });
    expect(after.lastUsedAt.getTime()).toBeGreaterThan(before);

    // Mật khẩu sai thì thẻ không giúp gì.
    await api(t.app).post('/dang-nhap', { tenDangNhap: u.username, matKhau: 'sai-mat-khau', theMay }).expect(401);

    const list = await api(t.app, as(skipped.body.token)).get('/toi/hai-lop/may').expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ tenMay: 'Chrome trên Windows', conHieuLuc: true });
    expect(list.body[0].tokenHash).toBeUndefined();
    expect(JSON.stringify(list.body)).not.toContain(theMay);
    const status = await api(t.app, as(skipped.body.token)).get('/toi/hai-lop').expect(200);
    expect(status.body).toMatchObject({ soNgayGhiNhoMay: 30, soMayGhiNho: 1 });
  });

  it('không chọn ghi nhớ thì không tạo máy; mã khôi phục không được ghi nhớ', async () => {
    config = { ...DEFAULT_TWO_FACTOR_CONFIG };
    const u = await userWithTotp();
    const c1 = await login(u.username).expect(200);
    const r1 = await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: c1.body.maThuThach, ma: totpCode(u.secret, Date.now() + 30_000) }).expect(200);
    expect(r1.body.theMay).toBeUndefined();
    const c2 = await login(u.username).expect(200);
    const r2 = await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: c2.body.maThuThach, ma: u.recovery[0], ghiNhoMay: true }).expect(200);
    expect(r2.body.theMay).toBeUndefined();
    expect(await deviceCount(u.id)).toBe(0);
  });

  it('thẻ sai, thẻ của người khác, thẻ hết hạn: hỏi mã như thường, không báo lý do', async () => {
    config = { ...DEFAULT_TWO_FACTOR_CONFIG };
    const a = await userWithTotp();
    const b = await userWithTotp();
    const tokenB = await remember(b.id);
    for (const theMay of [newDeviceToken(), tokenB, 'khong-dung-hinh-thuc']) {
      const res = await login(a.username, theMay).expect(200);
      expect(res.body.canMaHaiLop).toBe(true);
      expect(res.body.token).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toMatch(/hết hạn|không hợp lệ|thẻ/i);
    }
    const tokenA = await remember(a.id);
    await t.prisma.trustedDevice.updateMany({ where: { userId: a.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await login(a.username, tokenA).expect(200)).body.canMaHaiLop).toBe(true);
  });

  it('cấu hình 0 ngày: tắt hẳn (không hiện ô, không ghi nhớ, máy cũ không dùng được); rút ngắn số ngày thì máy cũ quá số mới hết hiệu lực', async () => {
    const u = await userWithTotp();
    const token = await remember(u.id);
    config = { ...DEFAULT_TWO_FACTOR_CONFIG, soNgayGhiNhoMay: 0 };
    const c = await login(u.username, token).expect(200);
    expect(c.body.canMaHaiLop).toBe(true);
    expect(c.body.soNgayGhiNhoMay).toBe(0);
    const r = await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: c.body.maThuThach, ma: totpCode(u.secret, Date.now() + 30_000), ghiNhoMay: true }).expect(200);
    expect(r.body.theMay).toBeUndefined();
    expect(await deviceCount(u.id)).toBe(1);

    config = { ...DEFAULT_TWO_FACTOR_CONFIG, soNgayGhiNhoMay: 30 };
    expect((await login(u.username, token).expect(200)).body.boQuaHaiLop).toBe(true);
    await t.prisma.trustedDevice.updateMany({ where: { userId: u.id }, data: { createdAt: new Date(Date.now() - 3 * DAY_MS) } });
    config = { ...DEFAULT_TWO_FACTOR_CONFIG, soNgayGhiNhoMay: 2 };
    expect((await login(u.username, token).expect(200)).body.canMaHaiLop).toBe(true);
    config = { ...DEFAULT_TWO_FACTOR_CONFIG };
  });

  it('tối đa 10 máy mỗi người: quá thì bỏ máy dùng lâu nhất', async () => {
    const u = await userWithTotp();
    const first = await remember(u.id, UA_SAFARI_IPHONE);
    await t.prisma.trustedDevice.updateMany({ where: { userId: u.id }, data: { lastUsedAt: new Date(Date.now() - DAY_MS) } });
    for (let i = 0; i < MAX_TRUSTED_DEVICES; i++) await remember(u.id);
    expect(await deviceCount(u.id)).toBe(MAX_TRUSTED_DEVICES);
    expect(await t.prisma.trustedDevice.count({ where: { tokenHash: hashDeviceToken(first) } })).toBe(0);
  });

  it('hết hiệu lực khi tự đổi mật khẩu và khi quản trị đặt lại mật khẩu', async () => {
    const u = await userWithTotp();
    const token = await remember(u.id);
    await api(t.app, as(u.token)).post('/toi/doi-mat-khau', { matKhauCu: PASSWORD, matKhauMoi: `${PASSWORD}-moi` }).expect(200);
    expect(await deviceCount(u.id)).toBe(0);
    await t.prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(PASSWORD) } });
    expect((await login(u.username, token).expect(200)).body.canMaHaiLop).toBe(true);

    await remember(u.id);
    await api(t.app, admin).post(`/nguoi-dung/${u.id}/dat-lai-mat-khau`, { matKhauMoi: PASSWORD }).expect(201);
    expect(await deviceCount(u.id)).toBe(0);
  });

  it('hết hiệu lực khi tắt hai lớp, tạo lại mã khôi phục, quản trị đặt lại hai lớp, và khi cài lại', async () => {
    const a = await userWithTotp();
    await remember(a.id);
    await api(t.app, as(a.token)).post('/toi/hai-lop/ma-khoi-phuc', { ma: totpCode(a.secret, Date.now() + 30_000) }).expect(200);
    expect(await deviceCount(a.id)).toBe(0);

    const b = await userWithTotp();
    await remember(b.id);
    await api(t.app, as(b.token)).post('/toi/hai-lop/tat', { ma: totpCode(b.secret, Date.now() + 30_000) }).expect(200);
    expect(await deviceCount(b.id)).toBe(0);
    // Cài lại: máy ghi lúc chưa bật (nếu có) cũng bị bỏ khi bắt đầu cài.
    await remember(b.id);
    await api(t.app, as(b.token)).post('/toi/hai-lop/bat-dau', { phuongThuc: 'TOTP' }).expect(200);
    expect(await deviceCount(b.id)).toBe(0);

    const c = await userWithTotp();
    await remember(c.id);
    await api(t.app, admin).post(`/nguoi-dung/${c.id}/hai-lop/dat-lai`).expect(200);
    expect(await deviceCount(c.id)).toBe(0);
  });

  it('người dùng xóa từng máy, Quên mọi máy; không xóa được máy của người khác; có ghi nhật ký', async () => {
    const u = await userWithTotp();
    const other = await userWithTotp();
    const t1 = await remember(u.id, UA_CHROME_WIN);
    await remember(u.id, UA_SAFARI_IPHONE);
    await remember(other.id);
    const list = (await api(t.app, as(u.token)).get('/toi/hai-lop/may').expect(200)).body as { id: string; tenMay: string }[];
    expect(list.map((d) => d.tenMay).sort()).toEqual(['Chrome trên Windows', 'Safari trên iPhone']);
    const chrome = list.find((d) => d.tenMay === 'Chrome trên Windows') as { id: string };
    const otherDevice = await t.prisma.trustedDevice.findFirstOrThrow({ where: { userId: other.id } });
    await api(t.app, as(u.token)).delete(`/toi/hai-lop/may/${otherDevice.id}`).expect(404);
    await api(t.app, as(u.token)).delete(`/toi/hai-lop/may/${chrome.id}`).expect(200);
    expect(await deviceCount(u.id)).toBe(1);
    expect((await login(u.username, t1).expect(200)).body.canMaHaiLop).toBe(true);
    const all = await api(t.app, as(u.token)).post('/toi/hai-lop/may/quen-tat-ca').expect(200);
    expect(all.body.daXoa).toBe(1);
    expect(await deviceCount(u.id)).toBe(0);
    expect(await deviceCount(other.id)).toBe(1);
    const kinds = (await t.prisma.accessLog.findMany({ where: { userId: u.id, kind: 'HAI_LOP_XOA_MAY' } })).length;
    expect(kinds).toBe(2);
  });

  it('quản trị: danh sách có số máy ghi nhớ, nút xóa máy của một người; người không có quyền bị chặn', async () => {
    const u = await userWithTotp();
    await remember(u.id);
    await remember(u.id, UA_SAFARI_IPHONE);
    const list = await api(t.app, admin).get('/cai-dat/hai-lop/nguoi-dung').expect(200);
    expect((list.body as { id: string; soMayGhiNho: number }[]).find((r) => r.id === u.id)?.soMayGhiNho).toBe(2);
    const other = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    await api(t.app, other).delete(`/nguoi-dung/${u.id}/hai-lop/may`).expect(403);
    const res = await api(t.app, admin).delete(`/nguoi-dung/${u.id}/hai-lop/may`).expect(200);
    expect(res.body.daXoa).toBe(2);
    expect(await deviceCount(u.id)).toBe(0);
    const log = await t.prisma.accessLog.findFirstOrThrow({ where: { kind: 'HAI_LOP_XOA_MAY', userId: admin.id }, orderBy: { at: 'desc' } });
    expect(log.detail).toMatchObject({ doiTuong: { id: u.id, tenDangNhap: u.username }, soMay: 2 });
  });

  it('cấu hình: lưu số ngày 0–90; không gửi số ngày thì giữ giá trị cũ; ngoài khoảng thì báo lỗi', async () => {
    const base = { batBuocQuanTri: false, batBuocTaiKhoanNgoai: false, choPhepEmail: true, tenHienThi: 'Xay lap 368' };
    const before = (await api(t.app, admin).get('/cai-dat/hai-lop').expect(200)).body;
    try {
      await api(t.app, admin).put('/cai-dat/hai-lop', { ...base, soNgayGhiNhoMay: 14 }).expect(200);
      expect((await api(t.app, admin).get('/cai-dat/hai-lop').expect(200)).body.soNgayGhiNhoMay).toBe(14);
      await api(t.app, admin).put('/cai-dat/hai-lop', base).expect(200);
      expect((await api(t.app, admin).get('/cai-dat/hai-lop').expect(200)).body.soNgayGhiNhoMay).toBe(14);
      await api(t.app, admin).put('/cai-dat/hai-lop', { ...base, soNgayGhiNhoMay: 91 }).expect(400);
      await api(t.app, admin).put('/cai-dat/hai-lop', { ...base, soNgayGhiNhoMay: -1 }).expect(400);
    } finally {
      const { emailSanSang: _ignored, ...restore } = before as Record<string, unknown>;
      await api(t.app, admin).put('/cai-dat/hai-lop', restore).expect(200);
    }
  });
});
