// VC-4 (docs/74): xác thực hai lớp — bước hai của đăng nhập, tự cài/tắt, mã khôi phục, quản trị đặt lại, cấu hình.
import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, Post, Put, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { ExternalAllowed, MOI_TAI_KHOAN_NGOAI } from '../access/external-access.js';
import type { UserContext } from '../access/user-context.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import type { TwoFactorMethod } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CurrentUser, Public } from './auth.guard.js';
import { issueSetupToken, issueToken } from './token.js';
import { otpauthUri, newTotpSecret } from './totp.js';
import {
  CHALLENGE_MAX_ATTEMPTS,
  CHALLENGE_TTL_MS,
  checkTotp,
  consumeRecoveryCode,
  emailCodeMatches,
  encryptSecret,
  hashCode,
  isTwoFactorRequired,
  loadTwoFactorConfig,
  looksLikeRecoveryCode,
  maskEmail,
  newEmailCode,
  newRecoveryCodes,
  RECOVERY_CODE_COUNT,
  TWO_FACTOR_SETTING_KEY,
  TwoFactorMailer,
  twoFactorConfigOf,
  type ChallengePurpose,
  type TwoFactorConfig,
} from './two-factor.js';

const VerifyLoginInput = z.object({ maThuThach: zUuid, ma: z.string().trim().min(6).max(20) });
const StartSetupInput = z.object({ phuongThuc: z.enum(['TOTP', 'EMAIL']), email: z.email('Email không hợp lệ.').max(200).optional() });
const ConfirmSetupInput = z.object({ ma: z.string().trim().regex(/^\d{6}$/, 'Mã gồm 6 chữ số.'), maThuThach: zUuid.optional() });
const CodeInput = z.object({ ma: z.string().trim().min(6).max(20) });
const ConfigInput = z.object({
  batBuocQuanTri: z.boolean(),
  batBuocTaiKhoanNgoai: z.boolean(),
  choPhepEmail: z.boolean(),
  tenHienThi: z.string().trim().min(1).max(60),
});

interface LoginUser {
  id: string;
  username: string;
  fullName: string;
  external: boolean;
}

@Injectable()
export class TwoFactorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
    private readonly mailer: TwoFactorMailer,
  ) {}

  /** Cấu hình hai lớp (đọc qua đây để bài kiểm thử thay được trên ứng dụng riêng của mình, không đụng cấu hình chung). */
  loadConfig(): Promise<TwoFactorConfig> {
    return loadTwoFactorConfig(this.prisma);
  }

  /**
   * Gọi sau khi đúng mật khẩu. Chưa bật hai lớp và không bắt buộc: cấp mã thông báo như cũ. Đã bật: tạo lượt hỏi mã
   * (gửi email nếu phương thức là email). Bắt buộc mà chưa cài: cấp mã thông báo chỉ để cài hai lớp.
   */
  async afterPassword(user: LoginUser) {
    const nguoiDung = { id: user.id, hoTen: user.fullName };
    const tf = await this.prisma.userTwoFactor.findUnique({ where: { userId: user.id } });
    if (tf?.enabled) {
      const challenge = await this.createChallenge(user.id, 'DANG_NHAP', tf.method, tf.email);
      return { canMaHaiLop: true, maThuThach: challenge.id, phuongThuc: tf.method, ...challenge.extra, nguoiDung };
    }
    const config = await this.loadConfig();
    const roles = await this.prisma.roleAssignment.findMany({ where: { userId: user.id }, select: { role: true } });
    if (isTwoFactorRequired(config, { external: user.external, roles })) {
      return { token: issueSetupToken(user.id), canCaiHaiLop: true, nguoiDung };
    }
    return { token: issueToken(user.id), nguoiDung };
  }

  async createChallenge(userId: string, purpose: ChallengePurpose, method: TwoFactorMethod, email: string | null) {
    let codeHash: string | null = null;
    let extra: { daGuiEmail?: boolean; guiToi?: string } = {};
    if (method === 'EMAIL') {
      const code = newEmailCode();
      codeHash = hashCode(code);
      const config = await this.loadConfig();
      let sent = false;
      if (email && this.mailer.ready) {
        try {
          sent = await this.mailer.sendCode(email, code, config.tenHienThi);
        } catch {
          sent = false;
        }
      }
      extra = { daGuiEmail: sent, ...(email ? { guiToi: maskEmail(email) } : {}) };
    }
    const row = await this.prisma.twoFactorChallenge.create({
      data: { userId, purpose, method, codeHash, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) },
    });
    return { id: row.id, extra };
  }

  /** Lấy lượt hỏi mã còn dùng được, đúng người và đúng mục đích. */
  async openChallenge(id: string, purpose: ChallengePurpose, userId?: string) {
    const c = await this.prisma.twoFactorChallenge.findUnique({ where: { id } });
    if (!c || c.purpose !== purpose || (userId && c.userId !== userId) || c.usedAt || c.expiresAt.getTime() <= Date.now() || c.attempts >= CHALLENGE_MAX_ATTEMPTS) {
      throw new UnauthorizedException('Mã xác thực đã hết hạn hoặc không còn dùng được. Anh/chị đăng nhập lại.');
    }
    return c;
  }

  async failAttempt(challengeId: string, user: { id: string; username: string }, path: string) {
    const updated = await this.prisma.twoFactorChallenge.update({ where: { id: challengeId }, data: { attempts: { increment: 1 } } });
    await this.accessLog.record({ kind: 'HAI_LOP_THAT_BAI', userId: user.id, username: user.username, method: 'POST', path, detail: { lanSai: updated.attempts } });
    const left = CHALLENGE_MAX_ATTEMPTS - updated.attempts;
    throw new UnauthorizedException(left > 0 ? `Mã xác thực không đúng. Còn ${left} lần thử.` : 'Mã xác thực không đúng. Đã hết lượt thử, anh/chị đăng nhập lại.');
  }

  /**
   * Kiểm mã của người đã bật hai lớp: mã TOTP, mã email của lượt hỏi, hoặc mã khôi phục (dùng một lần).
   * Trả về 'MA' / 'MA_KHOI_PHUC' khi đúng, null khi sai. Mã TOTP đúng thì ghi bước đã dùng để không nhận lại.
   */
  async checkCode(userId: string, code: string, challenge: { method: TwoFactorMethod; codeHash: string | null } | null): Promise<'MA' | 'MA_KHOI_PHUC' | null> {
    const tf = await this.prisma.userTwoFactor.findUnique({ where: { userId } });
    if (!tf?.enabled) return null;
    if (looksLikeRecoveryCode(code)) {
      const rest = consumeRecoveryCode(tf.recoveryCodeHashes, code);
      if (!rest) return null;
      await this.prisma.userTwoFactor.update({ where: { userId }, data: { recoveryCodeHashes: rest } });
      return 'MA_KHOI_PHUC';
    }
    if (tf.method === 'TOTP') {
      const step = checkTotp(tf.totpSecretEnc, code, tf.lastTotpStep);
      if (step === null) return null;
      // Ghi có điều kiện để hai yêu cầu cùng lúc không dùng chung một mã.
      const { count } = await this.prisma.userTwoFactor.updateMany({
        where: { userId, OR: [{ lastTotpStep: null }, { lastTotpStep: { lt: step } }] },
        data: { lastTotpStep: step },
      });
      return count === 1 ? 'MA' : null;
    }
    return challenge && challenge.method === 'EMAIL' && emailCodeMatches(challenge.codeHash, code) ? 'MA' : null;
  }
}

@Controller()
export class TwoFactorController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
    private readonly service: TwoFactorService,
    private readonly mailer: TwoFactorMailer,
  ) {}

  /** Bước hai của đăng nhập: nhập mã từ ứng dụng sinh mã, mã đã gửi email, hoặc mã khôi phục. */
  @Public()
  @Post('dang-nhap/hai-lop')
  @HttpCode(200)
  async verifyLogin(@Body() body: unknown) {
    const input = parseInput(VerifyLoginInput, body);
    const challenge = await this.service.openChallenge(input.maThuThach, 'DANG_NHAP');
    const user = await this.prisma.user.findUnique({ where: { id: challenge.userId } });
    const expired = Boolean(user?.external && user.expiresAt && user.expiresAt.getTime() <= Date.now());
    if (!user || !user.active || expired) throw new UnauthorizedException('Tài khoản không tồn tại hoặc đã bị khóa.');
    const path = '/api/dang-nhap/hai-lop';
    const result = await this.service.checkCode(user.id, input.ma, challenge);
    if (!result) return this.service.failAttempt(challenge.id, user, path);
    // Đánh dấu đã dùng có điều kiện: một lượt hỏi chỉ đổi được một mã thông báo.
    const { count } = await this.prisma.twoFactorChallenge.updateMany({ where: { id: challenge.id, usedAt: null }, data: { usedAt: new Date() } });
    if (count !== 1) throw new UnauthorizedException('Mã xác thực đã được dùng. Anh/chị đăng nhập lại.');
    const tf = await this.prisma.userTwoFactor.findUniqueOrThrow({ where: { userId: user.id }, select: { recoveryCodeHashes: true } });
    if (result === 'MA_KHOI_PHUC') {
      await this.accessLog.record({ kind: 'HAI_LOP_MA_KHOI_PHUC', userId: user.id, username: user.username, method: 'POST', path, detail: { conLai: tf.recoveryCodeHashes.length } });
    }
    await this.accessLog.record({ kind: 'DANG_NHAP', userId: user.id, username: user.username, method: 'POST', path, detail: { haiLop: result, ...(user.external ? { taiKhoanNgoai: true } : {}) } });
    return {
      token: issueToken(user.id),
      nguoiDung: { id: user.id, hoTen: user.fullName },
      ...(result === 'MA_KHOI_PHUC' ? { soMaKhoiPhucConLai: tf.recoveryCodeHashes.length } : {}),
    };
  }

  /** Trạng thái hai lớp của chính mình. */
  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Get('toi/hai-lop')
  async status(@CurrentUser() me: UserContext) {
    const [tf, config] = await Promise.all([this.prisma.userTwoFactor.findUnique({ where: { userId: me.userId } }), this.service.loadConfig()]);
    return {
      daBat: tf?.enabled ?? false,
      phuongThuc: tf?.enabled ? tf.method : null,
      email: tf?.enabled && tf.email ? maskEmail(tf.email) : null,
      batBuoc: isTwoFactorRequired(config, { external: me.external ?? false, roles: me.roles }),
      emailDungDuoc: config.choPhepEmail && this.mailer.ready,
      soMaKhoiPhucConLai: tf?.enabled ? tf.recoveryCodeHashes.length : 0,
      chiDeCaiDat: me.twoFactorSetupOnly ?? false,
    };
  }

  /**
   * Bắt đầu cài (hoặc đổi phương thức khi chưa bật). TOTP: trả khóa và đường dẫn otpauth để quét. EMAIL: gửi mã tới địa chỉ
   * người dùng nhập. Đã bật thì phải tắt trước (có mã) mới cài lại.
   */
  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Post('toi/hai-lop/bat-dau')
  @HttpCode(200)
  async startSetup(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(StartSetupInput, body);
    const existing = await this.prisma.userTwoFactor.findUnique({ where: { userId: me.userId } });
    if (existing?.enabled) throw new BadRequestException('Xác thực hai lớp đang bật. Muốn đổi cách nhận mã thì tắt trước rồi cài lại.');
    const config = await this.service.loadConfig();
    if (input.phuongThuc === 'TOTP') {
      const secret = newTotpSecret();
      const data = { method: 'TOTP' as const, enabled: false, totpSecretEnc: encryptSecret(secret), lastTotpStep: null, email: null, recoveryCodeHashes: [] };
      await this.prisma.userTwoFactor.upsert({ where: { userId: me.userId }, create: { userId: me.userId, ...data }, update: data });
      return { phuongThuc: 'TOTP', khoaBiMat: secret, duongDan: otpauthUri(config.tenHienThi, me.username, secret) };
    }
    if (!config.choPhepEmail) throw new BadRequestException('Công ty chưa cho nhận mã qua email. Anh/chị dùng ứng dụng sinh mã.');
    if (!this.mailer.ready) throw new BadRequestException('Máy chủ chưa cấu hình gửi email. Anh/chị dùng ứng dụng sinh mã hoặc báo quản trị.');
    if (!input.email) throw new BadRequestException('Anh/chị nhập địa chỉ email nhận mã.');
    const data = { method: 'EMAIL' as const, enabled: false, totpSecretEnc: null, lastTotpStep: null, email: input.email, recoveryCodeHashes: [] };
    await this.prisma.userTwoFactor.upsert({ where: { userId: me.userId }, create: { userId: me.userId, ...data }, update: data });
    const challenge = await this.service.createChallenge(me.userId, 'CAI_DAT', 'EMAIL', input.email);
    if (!challenge.extra.daGuiEmail) throw new BadRequestException('Không gửi được thư tới địa chỉ này. Anh/chị kiểm lại địa chỉ hoặc dùng ứng dụng sinh mã.');
    return { phuongThuc: 'EMAIL', maThuThach: challenge.id, guiToi: challenge.extra.guiToi };
  }

  /** Nhập mã đầu tiên để bật. Trả 10 mã khôi phục (chỉ hiện một lần); đang dùng mã thông báo cài đặt thì cấp mã thông báo đầy đủ. */
  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Post('toi/hai-lop/xac-nhan')
  @HttpCode(200)
  async confirmSetup(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(ConfirmSetupInput, body);
    const tf = await this.prisma.userTwoFactor.findUnique({ where: { userId: me.userId } });
    if (!tf || tf.enabled) throw new BadRequestException('Chưa bắt đầu cài xác thực hai lớp, hoặc đã bật rồi.');
    const path = '/api/toi/hai-lop/xac-nhan';
    let step: number | null = null;
    if (tf.method === 'TOTP') {
      step = checkTotp(tf.totpSecretEnc, input.ma, null);
      if (step === null) {
        await this.accessLog.record({ kind: 'HAI_LOP_THAT_BAI', userId: me.userId, username: me.username, method: 'POST', path });
        throw new BadRequestException('Mã chưa đúng. Anh/chị kiểm giờ trên điện thoại và nhập mã đang hiện.');
      }
    } else {
      if (!input.maThuThach) throw new BadRequestException('Thiếu mã lượt gửi thư.');
      const challenge = await this.service.openChallenge(input.maThuThach, 'CAI_DAT', me.userId);
      if (!emailCodeMatches(challenge.codeHash, input.ma)) return this.service.failAttempt(challenge.id, { id: me.userId, username: me.username }, path);
      await this.prisma.twoFactorChallenge.update({ where: { id: challenge.id }, data: { usedAt: new Date() } });
    }
    const codes = newRecoveryCodes();
    await this.prisma.userTwoFactor.update({
      where: { userId: me.userId },
      data: { enabled: true, enabledAt: new Date(), lastTotpStep: step, recoveryCodeHashes: codes.map(hashCode) },
    });
    await this.accessLog.record({ kind: 'HAI_LOP_BAT', userId: me.userId, username: me.username, method: 'POST', path, detail: { phuongThuc: tf.method } });
    return { daBat: true, phuongThuc: tf.method, maKhoiPhuc: codes, ...(me.twoFactorSetupOnly ? { token: issueToken(me.userId) } : {}) };
  }

  /** Tự tắt: phải nhập mã đúng. Người bắt buộc dùng hai lớp không tự tắt được (quản trị đặt lại nếu mất điện thoại). */
  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Post('toi/hai-lop/tat')
  @HttpCode(200)
  async disable(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(CodeInput, body);
    const config = await this.service.loadConfig();
    if (isTwoFactorRequired(config, { external: me.external ?? false, roles: me.roles })) {
      throw new ForbiddenException('Tài khoản của anh/chị bắt buộc dùng xác thực hai lớp, không tắt được.');
    }
    await this.requireCode(me, input.ma, '/api/toi/hai-lop/tat');
    await this.prisma.$transaction([
      this.prisma.userTwoFactor.delete({ where: { userId: me.userId } }),
      this.prisma.twoFactorChallenge.deleteMany({ where: { userId: me.userId } }),
    ]);
    await this.accessLog.record({ kind: 'HAI_LOP_TAT', userId: me.userId, username: me.username, method: 'POST', path: '/api/toi/hai-lop/tat' });
    return { daBat: false };
  }

  /** Tạo bộ mã khôi phục mới (bộ cũ hết hiệu lực). Phải nhập mã đúng (mã TOTP; người dùng email nhập một mã khôi phục còn lại). */
  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Post('toi/hai-lop/ma-khoi-phuc')
  @HttpCode(200)
  async regenerateRecovery(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(CodeInput, body);
    await this.requireCode(me, input.ma, '/api/toi/hai-lop/ma-khoi-phuc');
    const codes = newRecoveryCodes();
    await this.prisma.userTwoFactor.update({ where: { userId: me.userId }, data: { recoveryCodeHashes: codes.map(hashCode) } });
    await this.accessLog.record({ kind: 'HAI_LOP_MA_KHOI_PHUC', userId: me.userId, username: me.username, method: 'POST', path: '/api/toi/hai-lop/ma-khoi-phuc', detail: { taoMoi: RECOVERY_CODE_COUNT } });
    return { maKhoiPhuc: codes };
  }

  /** Quản trị đặt lại khi người dùng mất điện thoại hoặc mất hết mã khôi phục: xóa cài đặt, người đó cài lại ở lần đăng nhập sau. */
  @Post('nguoi-dung/:id/hai-lop/dat-lai')
  @HttpCode(200)
  async adminReset(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const userId = parseInput(zUuid, id);
    if (userId === me.userId) throw new BadRequestException('Không tự đặt lại xác thực hai lớp của chính mình; nhờ quản trị khác.');
    const target = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true } });
    if (!target) throw new NotFoundException('Không tìm thấy người dùng.');
    const { count } = await this.prisma.userTwoFactor.deleteMany({ where: { userId } });
    await this.prisma.twoFactorChallenge.deleteMany({ where: { userId } });
    await this.accessLog.record({ kind: 'HAI_LOP_DAT_LAI', userId: me.userId, username: me.username, method: 'POST', path: `/api/nguoi-dung/${userId}/hai-lop/dat-lai`, detail: { doiTuong: { id: target.id, tenDangNhap: target.username }, daCoCaiDat: count > 0 } });
    return { daDatLai: true };
  }

  /** Danh sách ai đã bật hai lớp (không có khóa, không có email đầy đủ) — để quản trị nhắc người bắt buộc mà chưa cài. */
  @Get('cai-dat/hai-lop/nguoi-dung')
  async overview(@CurrentUser() me: UserContext) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const [config, users] = await Promise.all([
      this.service.loadConfig(),
      this.prisma.user.findMany({
        where: { active: true },
        select: { id: true, username: true, fullName: true, external: true, roles: { select: { role: true } }, twoFactor: { select: { enabled: true, method: true, enabledAt: true, recoveryCodeHashes: true } } },
        orderBy: { username: 'asc' },
      }),
    ]);
    return users.map((u) => ({
      id: u.id,
      tenDangNhap: u.username,
      hoTen: u.fullName,
      taiKhoanNgoai: u.external,
      batBuoc: isTwoFactorRequired(config, u),
      daBat: u.twoFactor?.enabled ?? false,
      phuongThuc: u.twoFactor?.enabled ? u.twoFactor.method : null,
      batLuc: u.twoFactor?.enabled ? u.twoFactor.enabledAt : null,
      soMaKhoiPhucConLai: u.twoFactor?.enabled ? u.twoFactor.recoveryCodeHashes.length : 0,
    }));
  }

  @Get('cai-dat/hai-lop')
  async getConfig(@CurrentUser() me: UserContext) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    return { ...(await loadTwoFactorConfig(this.prisma)), emailSanSang: this.mailer.ready };
  }

  /** Bật bắt buộc không cắt phiên đang mở; người bắt buộc mà chưa cài sẽ phải cài ở lần đăng nhập kế tiếp. */
  @Put('cai-dat/hai-lop')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const value = twoFactorConfigOf(parseInput(ConfigInput, body));
    const before = await loadTwoFactorConfig(this.prisma);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: TWO_FACTOR_SETTING_KEY }, create: { key: TWO_FACTOR_SETTING_KEY, value: { ...value } }, update: { value: { ...value } } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: TWO_FACTOR_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  private async requireCode(me: UserContext, code: string, path: string): Promise<void> {
    const tf = await this.prisma.userTwoFactor.findUnique({ where: { userId: me.userId } });
    if (!tf?.enabled) throw new BadRequestException('Xác thực hai lớp chưa bật.');
    const ok = await this.service.checkCode(me.userId, code, null);
    if (!ok) {
      await this.accessLog.record({ kind: 'HAI_LOP_THAT_BAI', userId: me.userId, username: me.username, method: 'POST', path });
      throw new BadRequestException(tf.method === 'EMAIL' ? 'Mã không đúng. Anh/chị nhập một mã khôi phục còn lại.' : 'Mã không đúng.');
    }
  }
}
