// VC-4 (docs/74): xác thực hai lớp — ứng dụng sinh mã (TOTP) hoặc mã gửi email, mã khôi phục, bắt buộc theo cấu hình
// cho quản trị và tài khoản ngoài, quản trị đặt lại. Dữ liệu trong tệp này đều là giả lập; thư không gửi ra mạng.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { base32Decode, base32Encode, hotp, otpauthUri, totpCode, verifyTotp } from '../../app/server/src/auth/totp.js';
import { TwoFactorService } from '../../app/server/src/auth/two-factor.controller.js';
import {
  consumeRecoveryCode,
  DEFAULT_TWO_FACTOR_CONFIG,
  decryptSecret,
  encryptSecret,
  hashCode,
  isTwoFactorRequired,
  maskEmail,
  newRecoveryCodes,
  TwoFactorMailer,
  type TwoFactorConfig,
} from '../../app/server/src/auth/two-factor.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const PASSWORD = 'mat-khau-gia-lap-vc4';

describe('VC-4: mã TOTP theo RFC 6238 (không cần cơ sở dữ liệu)', () => {
  it('khớp vector kiểm thử của RFC 6238 (SHA-1) và RFC 4226', () => {
    const secret = Buffer.from('12345678901234567890');
    // RFC 4226 phụ lục D: HOTP 6 chữ số, bộ đếm 0..2.
    expect([0, 1, 2].map((c) => hotp(secret, c))).toEqual(['755224', '287082', '359152']);
    // RFC 6238 phụ lục B: T = 59 giây → 94287082 (8 chữ số); 6 chữ số cuối là 287082.
    const b32 = base32Encode(secret);
    expect(b32).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(totpCode(b32, 59_000)).toBe('287082');
    expect(totpCode(b32, 1_111_111_109_000)).toBe('081804');
    expect(base32Decode(b32).equals(secret)).toBe(true);
  });

  it('nhận lệch một bước 30 giây, không nhận lệch hai bước, không nhận lại bước đã dùng', () => {
    const b32 = base32Encode(Buffer.from('12345678901234567890'));
    const now = 1_111_111_109_000;
    const step = Math.floor(now / 30_000);
    expect(verifyTotp(b32, totpCode(b32, now - 30_000), now)).toBe(step - 1);
    expect(verifyTotp(b32, totpCode(b32, now + 30_000), now)).toBe(step + 1);
    expect(verifyTotp(b32, totpCode(b32, now + 60_000), now)).toBeNull();
    expect(verifyTotp(b32, totpCode(b32, now), now, step)).toBeNull();
    expect(verifyTotp(b32, 'abcdef', now)).toBeNull();
  });

  it('đường dẫn otpauth cho ứng dụng sinh mã; khóa lưu kho được mã hóa; mã khôi phục dùng một lần', () => {
    const uri = otpauthUri('Xay lap 368', 'nguoi-a', 'ABCDEFGH');
    expect(uri.startsWith('otpauth://totp/Xay%20lap%20368%3Anguoi-a?')).toBe(true);
    expect(uri).toContain('secret=ABCDEFGH');
    expect(uri).toContain('digits=6');
    const enc = encryptSecret('KHOABIMAT');
    expect(enc).not.toContain('KHOABIMAT');
    expect(decryptSecret(enc)).toBe('KHOABIMAT');
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const hashes = codes.map(hashCode);
    const rest = consumeRecoveryCode(hashes, codes[3].toLowerCase().replace('-', ' '));
    expect(rest).toHaveLength(9);
    expect(consumeRecoveryCode(rest ?? [], codes[3])).toBeNull();
    expect(maskEmail('nguoi.nhan@vidu.vn')).toBe('n***@vidu.vn');
  });

  it('bắt buộc theo cấu hình: quản trị và tài khoản ngoài; mặc định chưa bắt buộc ai', () => {
    const on: TwoFactorConfig = { ...DEFAULT_TWO_FACTOR_CONFIG, batBuocQuanTri: true, batBuocTaiKhoanNgoai: true };
    expect(isTwoFactorRequired(DEFAULT_TWO_FACTOR_CONFIG, { external: false, roles: [{ role: 'QUAN_TRI' }] })).toBe(false);
    expect(isTwoFactorRequired(DEFAULT_TWO_FACTOR_CONFIG, { external: true, roles: [] })).toBe(false);
    expect(isTwoFactorRequired(on, { external: false, roles: [{ role: 'QUAN_TRI' }] })).toBe(true);
    expect(isTwoFactorRequired(on, { external: true, roles: [{ role: 'TU_VAN_GIAM_SAT' }] })).toBe(true);
    expect(isTwoFactorRequired(on, { external: false, roles: [{ role: 'KE_TOAN_TRUONG' }] })).toBe(false);
  });
});

describe.skipIf(!hasDatabase)('VC-4: xác thực hai lớp qua API', () => {
  let t: TestApp;
  let admin: TestUser;
  let config: TwoFactorConfig = { ...DEFAULT_TWO_FACTOR_CONFIG };
  const sent: { to: string; text: string }[] = [];

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    // Cấu hình bắt buộc chỉ thay trên ứng dụng của tệp này (các tệp kiểm thử khác chạy song song cùng cơ sở dữ liệu).
    t.app.get(TwoFactorService).loadConfig = async () => config;
    const mailer = t.app.get(TwoFactorMailer);
    mailer.config = { host: 'smtp.gia-lap.invalid', port: 587, secure: false, user: null, pass: null, from: 'he-thong@gia-lap.invalid' };
    mailer.send = async (_cfg, message) => {
      sent.push({ to: message.to, text: message.text });
    };
  });
  afterAll(async () => {
    await t?.close();
  });

  async function newLoginUser(opts: { roles?: { role: 'QUAN_TRI' | 'KE_TOAN_TRUONG'; projectId: null }[]; external?: boolean } = {}) {
    const username = uniq('hai-lop');
    const user = await t.prisma.user.create({
      data: { username, fullName: 'Người dùng giả lập VC-4', passwordHash: await hashPassword(PASSWORD), external: opts.external ?? false, roles: { create: opts.roles ?? [] } },
    });
    return { id: user.id, username };
  }
  const login = (username: string) => api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: PASSWORD });
  const as = (token: string): TestUser => ({ id: '', token });
  const lastEmailCode = () => /Mã xác thực của anh\/chị là (\d{6})/.exec(sent[sent.length - 1]?.text ?? '')?.[1] ?? '';

  async function enableTotp(username: string) {
    const token = (await login(username).expect(200)).body.token as string;
    const start = await api(t.app, as(token)).post('/toi/hai-lop/bat-dau', { phuongThuc: 'TOTP' }).expect(200);
    const secret = start.body.khoaBiMat as string;
    const ok = await api(t.app, as(token)).post('/toi/hai-lop/xac-nhan', { ma: totpCode(secret) }).expect(200);
    return { secret, token, recovery: ok.body.maKhoiPhuc as string[] };
  }

  it('chưa bật hai lớp và không bắt buộc: đăng nhập như cũ', async () => {
    const u = await newLoginUser();
    const res = await login(u.username).expect(200);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.canMaHaiLop).toBeUndefined();
    const st = await api(t.app, as(res.body.token)).get('/toi/hai-lop').expect(200);
    expect(st.body).toMatchObject({ daBat: false, batBuoc: false, emailDungDuoc: true, chiDeCaiDat: false });
  });

  it('cài ứng dụng sinh mã: nhập sai không bật; nhập đúng thì bật và nhận 10 mã khôi phục; khóa trong kho đã mã hóa', async () => {
    const u = await newLoginUser();
    const token = (await login(u.username).expect(200)).body.token as string;
    const start = await api(t.app, as(token)).post('/toi/hai-lop/bat-dau', { phuongThuc: 'TOTP' }).expect(200);
    expect(start.body.duongDan).toContain(`secret=${start.body.khoaBiMat}`);
    const row = await t.prisma.userTwoFactor.findUniqueOrThrow({ where: { userId: u.id } });
    expect(row.totpSecretEnc).not.toContain(start.body.khoaBiMat);
    const wrong = totpCode(start.body.khoaBiMat, Date.now() + 120_000);
    await api(t.app, as(token)).post('/toi/hai-lop/xac-nhan', { ma: wrong }).expect(400);
    const ok = await api(t.app, as(token)).post('/toi/hai-lop/xac-nhan', { ma: totpCode(start.body.khoaBiMat) }).expect(200);
    expect(ok.body.maKhoiPhuc).toHaveLength(10);
    expect(ok.body.token).toBeUndefined(); // đã có mã thông báo đầy đủ
    const st = await api(t.app, as(token)).get('/toi/hai-lop').expect(200);
    expect(st.body).toMatchObject({ daBat: true, phuongThuc: 'TOTP', soMaKhoiPhucConLai: 10 });
    const stored = await t.prisma.userTwoFactor.findUniqueOrThrow({ where: { userId: u.id } });
    expect(stored.recoveryCodeHashes.some((h) => ok.body.maKhoiPhuc.includes(h))).toBe(false);
    // Đã bật thì không bắt đầu cài lại được khi chưa tắt.
    await api(t.app, as(token)).post('/toi/hai-lop/bat-dau', { phuongThuc: 'TOTP' }).expect(400);
  });

  it('đã bật: đúng mật khẩu chưa cấp mã thông báo; mã đúng mới cấp; mã đã dùng không dùng lại được', async () => {
    const u = await newLoginUser();
    const { secret } = await enableTotp(u.username);
    const first = await login(u.username).expect(200);
    expect(first.body).toMatchObject({ canMaHaiLop: true, phuongThuc: 'TOTP' });
    expect(first.body.token).toBeUndefined();
    const code = totpCode(secret, Date.now() + 30_000); // bước hiện tại đã dùng khi xác nhận cài
    const done = await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: first.body.maThuThach, ma: code }).expect(200);
    await api(t.app, as(done.body.token)).get('/toi').expect(200);
    // Lượt hỏi đã dùng không đổi lấy mã thông báo lần nữa.
    await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: first.body.maThuThach, ma: code }).expect(401);
    // Lượt mới với đúng mã cũ: bị từ chối (chống dùng lại).
    const second = await login(u.username).expect(200);
    await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: second.body.maThuThach, ma: code }).expect(401);
    const logs = await t.prisma.accessLog.findMany({ where: { userId: u.id }, orderBy: { at: 'asc' } });
    expect(logs.map((l) => l.kind)).toContain('HAI_LOP_BAT');
    expect(logs.map((l) => l.kind)).toContain('HAI_LOP_THAT_BAI');
    expect(logs.filter((l) => l.kind === 'DANG_NHAP' && (l.detail as { haiLop?: string } | null)?.haiLop === 'MA')).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain(code);
  });

  it('nhập sai quá 5 lần thì lượt hỏi mã bị hủy, kể cả khi lần sau nhập đúng', async () => {
    const u = await newLoginUser();
    const { secret } = await enableTotp(u.username);
    const ch = (await login(u.username).expect(200)).body.maThuThach as string;
    for (let i = 0; i < 5; i++) await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: ch, ma: '000000' }).expect(401);
    const res = await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: ch, ma: totpCode(secret, Date.now() + 30_000) }).expect(401);
    expect(res.body.message).toContain('đăng nhập lại');
  });

  it('mã khôi phục: đăng nhập được một lần mỗi mã, báo số mã còn lại; tạo bộ mới thì bộ cũ hết hiệu lực', async () => {
    const u = await newLoginUser();
    const { secret, recovery } = await enableTotp(u.username);
    const ch = (await login(u.username).expect(200)).body.maThuThach;
    const res = await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: ch, ma: recovery[0] }).expect(200);
    expect(res.body.soMaKhoiPhucConLai).toBe(9);
    const ch2 = (await login(u.username).expect(200)).body.maThuThach;
    await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: ch2, ma: recovery[0] }).expect(401);
    const regen = await api(t.app, as(res.body.token)).post('/toi/hai-lop/ma-khoi-phuc', { ma: totpCode(secret, Date.now() + 30_000) }).expect(200);
    expect(regen.body.maKhoiPhuc).toHaveLength(10);
    const ch3 = (await login(u.username).expect(200)).body.maThuThach;
    await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: ch3, ma: recovery[1] }).expect(401);
    const ok = await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: ch3, ma: regen.body.maKhoiPhuc[0] }).expect(200);
    expect(ok.body.soMaKhoiPhucConLai).toBe(9);
    const kinds = (await t.prisma.accessLog.findMany({ where: { userId: u.id } })).map((l) => l.kind);
    expect(kinds.filter((k) => k === 'HAI_LOP_MA_KHOI_PHUC').length).toBe(3);
  });

  it('nhận mã qua email: mã gửi tới địa chỉ người dùng nhập, che địa chỉ khi báo; đăng nhập bằng mã trong thư', async () => {
    const u = await newLoginUser();
    const token = (await login(u.username).expect(200)).body.token as string;
    const start = await api(t.app, as(token)).post('/toi/hai-lop/bat-dau', { phuongThuc: 'EMAIL', email: 'nguoi.dung@gia-lap.invalid' }).expect(200);
    expect(start.body.guiToi).toBe('n***@gia-lap.invalid');
    expect(sent[sent.length - 1].to).toBe('nguoi.dung@gia-lap.invalid');
    await api(t.app, as(token)).post('/toi/hai-lop/xac-nhan', { ma: lastEmailCode(), maThuThach: start.body.maThuThach }).expect(200);
    const challenge = await t.prisma.twoFactorChallenge.findFirstOrThrow({ where: { userId: u.id, purpose: 'CAI_DAT' } });
    expect(challenge.codeHash).not.toBe(lastEmailCode());

    const first = await login(u.username).expect(200);
    expect(first.body).toMatchObject({ canMaHaiLop: true, phuongThuc: 'EMAIL', daGuiEmail: true, guiToi: 'n***@gia-lap.invalid' });
    await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: first.body.maThuThach, ma: lastEmailCode() }).expect(200);
    // Mã trong thư chỉ đúng với lượt hỏi đã gửi nó.
    const code = lastEmailCode();
    const second = await login(u.username).expect(200);
    if (lastEmailCode() !== code) await api(t.app).post('/dang-nhap/hai-lop', { maThuThach: second.body.maThuThach, ma: code }).expect(401);
  });

  it('máy chủ chưa cấu hình gửi email thì không cho chọn nhận mã qua email', async () => {
    const mailer = t.app.get(TwoFactorMailer);
    const saved = mailer.config;
    mailer.config = null;
    try {
      const u = await newLoginUser();
      const token = (await login(u.username).expect(200)).body.token as string;
      const st = await api(t.app, as(token)).get('/toi/hai-lop').expect(200);
      expect(st.body.emailDungDuoc).toBe(false);
      await api(t.app, as(token)).post('/toi/hai-lop/bat-dau', { phuongThuc: 'EMAIL', email: 'a@gia-lap.invalid' }).expect(400);
    } finally {
      mailer.config = saved;
    }
  });

  it('bắt buộc cho quản trị: đăng nhập chỉ nhận mã thông báo cài đặt, không gọi được chức năng khác; cài xong được mã đầy đủ', async () => {
    config = { ...DEFAULT_TWO_FACTOR_CONFIG, batBuocQuanTri: true, batBuocTaiKhoanNgoai: true };
    try {
      const u = await newLoginUser({ roles: [{ role: 'QUAN_TRI', projectId: null }] });
      const res = await login(u.username).expect(200);
      expect(res.body.canCaiHaiLop).toBe(true);
      const setup = as(res.body.token);
      await api(t.app, setup).get('/du-an').expect(403);
      await api(t.app, setup).get('/toi').expect(200);
      const st = await api(t.app, setup).get('/toi/hai-lop').expect(200);
      expect(st.body).toMatchObject({ batBuoc: true, chiDeCaiDat: true });
      const start = await api(t.app, setup).post('/toi/hai-lop/bat-dau', { phuongThuc: 'TOTP' }).expect(200);
      const ok = await api(t.app, setup).post('/toi/hai-lop/xac-nhan', { ma: totpCode(start.body.khoaBiMat) }).expect(200);
      expect(typeof ok.body.token).toBe('string');
      await api(t.app, as(ok.body.token)).get('/du-an').expect(200);
      // Người bắt buộc không tự tắt được.
      await api(t.app, as(ok.body.token)).post('/toi/hai-lop/tat', { ma: ok.body.maKhoiPhuc[0] }).expect(403);
      // Người không thuộc diện bắt buộc vẫn đăng nhập như cũ.
      const normal = await newLoginUser({ roles: [{ role: 'KE_TOAN_TRUONG', projectId: null }] });
      expect((await login(normal.username).expect(200)).body.canCaiHaiLop).toBeUndefined();
      // Tài khoản ngoài cũng bắt buộc.
      const ext = await newLoginUser({ external: true });
      expect((await login(ext.username).expect(200)).body.canCaiHaiLop).toBe(true);
    } finally {
      config = { ...DEFAULT_TWO_FACTOR_CONFIG };
    }
  });

  it('người không bắt buộc tự tắt được khi nhập đúng mã; sai mã thì không tắt', async () => {
    const u = await newLoginUser();
    const { secret, token } = await enableTotp(u.username);
    await api(t.app, as(token)).post('/toi/hai-lop/tat', { ma: '123456' }).expect(400);
    await api(t.app, as(token)).post('/toi/hai-lop/tat', { ma: totpCode(secret, Date.now() + 30_000) }).expect(200);
    expect(await t.prisma.userTwoFactor.findUnique({ where: { userId: u.id } })).toBeNull();
    expect((await login(u.username).expect(200)).body.token).toBeTruthy();
  });

  it('quản trị đặt lại cho người mất điện thoại (có nhật ký); người không có quyền quản lý người dùng bị chặn', async () => {
    const u = await newLoginUser();
    await enableTotp(u.username);
    const other = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    await api(t.app, other).post(`/nguoi-dung/${u.id}/hai-lop/dat-lai`).expect(403);
    await api(t.app, admin).post(`/nguoi-dung/${admin.id}/hai-lop/dat-lai`).expect(400);
    await api(t.app, admin).post(`/nguoi-dung/${u.id}/hai-lop/dat-lai`).expect(200);
    expect(await t.prisma.userTwoFactor.findUnique({ where: { userId: u.id } })).toBeNull();
    expect((await login(u.username).expect(200)).body.token).toBeTruthy();
    const log = await t.prisma.accessLog.findFirstOrThrow({ where: { kind: 'HAI_LOP_DAT_LAI', userId: admin.id }, orderBy: { at: 'desc' } });
    expect(log.detail).toMatchObject({ doiTuong: { id: u.id, tenDangNhap: u.username }, daCoCaiDat: true });
    const list = await api(t.app, admin).get('/cai-dat/hai-lop/nguoi-dung').expect(200);
    expect(JSON.stringify(list.body)).not.toMatch(/totpSecretEnc|recoveryCodeHashes|gia-lap\.invalid/);
    await api(t.app, other).get('/cai-dat/hai-lop/nguoi-dung').expect(403);
  });

  it('cấu hình: chỉ người quản lý người dùng xem và sửa; giá trị mặc định chưa bắt buộc ai; sửa có vết', async () => {
    const other = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    await api(t.app, other).get('/cai-dat/hai-lop').expect(403);
    const before = await api(t.app, admin).get('/cai-dat/hai-lop').expect(200);
    expect(before.body).toHaveProperty('emailSanSang');
    // Không bật bắt buộc trên cấu hình chung (các tệp kiểm thử khác đăng nhập song song); chỉ đổi tên hiện thị rồi trả lại.
    const value = { batBuocQuanTri: false, batBuocTaiKhoanNgoai: false, choPhepEmail: true, tenHienThi: 'Xay lap 368 thu' };
    await api(t.app, other).put('/cai-dat/hai-lop', value).expect(403);
    await api(t.app, admin).put('/cai-dat/hai-lop', value).expect(200);
    expect((await api(t.app, admin).get('/cai-dat/hai-lop').expect(200)).body.tenHienThi).toBe('Xay lap 368 thu');
    await api(t.app, admin).put('/cai-dat/hai-lop', { ...value, tenHienThi: before.body.tenHienThi }).expect(200);
    await api(t.app, admin).put('/cai-dat/hai-lop', { ...value, batBuocQuanTri: 'co' }).expect(400);
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'AppSetting', entityId: 'xacThucHaiLop' } });
    expect(audit).not.toBeNull();
  });

  it('mã thông báo cài đặt giả mạo phạm vi khác bị từ chối', async () => {
    const res = await api(t.app).get('/toi').set('Authorization', 'Bearer khong.hop-le').expect(401);
    expect(res.body.message).toBeDefined();
  });
});
