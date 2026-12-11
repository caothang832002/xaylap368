// VC-4 (docs/74): xác thực hai lớp — cấu hình, mã hóa khóa TOTP, lượt hỏi mã, mã khôi phục, gửi mã qua email.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { TwoFactorMethod } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { sendSmtp, smtpConfigFromEnv, type SmtpConfig, type SmtpMessage } from '../reminders/smtp-client.js';
import { authSecret } from './token.js';
import { verifyTotp } from './totp.js';

export const TWO_FACTOR_SETTING_KEY = 'xacThucHaiLop';

/**
 * Cấu hình của 368 (CLAUDE.md: chính sách riêng là cấu hình). Đặc tả muốn bắt buộc với quản trị và tài khoản ngoài, nhưng
 * mặc định chưa bật để không khóa ngoài người đang dùng khi chưa ai cài ứng dụng sinh mã: quản trị bật ở màn hình cấu hình
 * khi đã sẵn sàng. Người khác luôn được tự bật.
 */
export interface TwoFactorConfig {
  batBuocQuanTri: boolean;
  batBuocTaiKhoanNgoai: boolean;
  /** Cho chọn nhận mã qua email (chỉ dùng được khi máy chủ đã cấu hình SMTP). */
  choPhepEmail: boolean;
  /** Tên hiện trong ứng dụng sinh mã. */
  tenHienThi: string;
  /** VC-4c: số ngày ghi nhớ máy quen (0–90); 0 là tắt hẳn ô "Ghi nhớ máy này". */
  soNgayGhiNhoMay: number;
}

export const DEFAULT_TWO_FACTOR_CONFIG: TwoFactorConfig = {
  batBuocQuanTri: false,
  batBuocTaiKhoanNgoai: false,
  choPhepEmail: true,
  tenHienThi: 'Xay lap 368',
  soNgayGhiNhoMay: 30,
};

export const MAX_REMEMBER_DAYS = 90;

export function twoFactorConfigOf(stored: unknown): TwoFactorConfig {
  const v = stored && typeof stored === 'object' ? (stored as Partial<TwoFactorConfig>) : {};
  return {
    batBuocQuanTri: typeof v.batBuocQuanTri === 'boolean' ? v.batBuocQuanTri : DEFAULT_TWO_FACTOR_CONFIG.batBuocQuanTri,
    batBuocTaiKhoanNgoai: typeof v.batBuocTaiKhoanNgoai === 'boolean' ? v.batBuocTaiKhoanNgoai : DEFAULT_TWO_FACTOR_CONFIG.batBuocTaiKhoanNgoai,
    choPhepEmail: typeof v.choPhepEmail === 'boolean' ? v.choPhepEmail : DEFAULT_TWO_FACTOR_CONFIG.choPhepEmail,
    tenHienThi: typeof v.tenHienThi === 'string' && v.tenHienThi.trim() ? v.tenHienThi.trim().slice(0, 60) : DEFAULT_TWO_FACTOR_CONFIG.tenHienThi,
    soNgayGhiNhoMay:
      typeof v.soNgayGhiNhoMay === 'number' && Number.isInteger(v.soNgayGhiNhoMay) && v.soNgayGhiNhoMay >= 0 && v.soNgayGhiNhoMay <= MAX_REMEMBER_DAYS
        ? v.soNgayGhiNhoMay
        : DEFAULT_TWO_FACTOR_CONFIG.soNgayGhiNhoMay,
  };
}

export async function loadTwoFactorConfig(prisma: Pick<PrismaService, 'appSetting'>): Promise<TwoFactorConfig> {
  return twoFactorConfigOf((await prisma.appSetting.findUnique({ where: { key: TWO_FACTOR_SETTING_KEY } }))?.value);
}

/** Người này có bắt buộc dùng hai lớp không: quản trị (vai trò QUAN_TRI ở bất kỳ phạm vi nào) hoặc tài khoản ngoài, theo cấu hình. */
export function isTwoFactorRequired(config: TwoFactorConfig, user: { external: boolean; roles: readonly { role: string }[] }): boolean {
  if (user.external) return config.batBuocTaiKhoanNgoai;
  return config.batBuocQuanTri && user.roles.some((r) => r.role === 'QUAN_TRI');
}

// --- Mã hóa khóa TOTP trong cơ sở dữ liệu (AES-256-GCM, khóa suy ra từ AUTH_SECRET) --------------------------------

function encryptionKey(): Buffer {
  return createHash('sha256').update(`xaylap368:hai-lop:${authSecret()}`).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ct.toString('base64url')}`;
}

export function decryptSecret(stored: string): string {
  const [ver, iv, tag, ct] = stored.split('.');
  if (ver !== 'v1' || !iv || !tag || !ct) throw new Error('Khóa hai lớp lưu sai định dạng.');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
}

// --- Băm mã (mã email, mã khôi phục) --------------------------------------------------------------------------------

export function hashCode(code: string): string {
  return createHmac('sha256', `xaylap368:ma-hai-lop:${authSecret()}`).update(normalizeRecoveryCode(code)).digest('base64url');
}

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const RECOVERY_CODE_COUNT = 10;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // bỏ chữ dễ nhầm: I, O, 0, 1

function normalizeRecoveryCode(code: string): string {
  return code.trim().toUpperCase().replace(/[\s-]/g, '');
}

/** 10 mã khôi phục dạng XXXX-XXXX, mỗi mã dùng một lần. Chỉ trả về cho người dùng một lần; kho chỉ giữ băm. */
export function newRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    let s = '';
    for (let i = 0; i < 8; i++) s += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}

export function looksLikeRecoveryCode(code: string): boolean {
  return /^[A-Z0-9]{8}$/.test(normalizeRecoveryCode(code)) && !/^\d{8}$/.test(normalizeRecoveryCode(code));
}

/** Tìm mã khôi phục khớp; trả về danh sách băm còn lại sau khi bỏ mã đã dùng, hoặc null. */
export function consumeRecoveryCode(hashes: readonly string[], code: string): string[] | null {
  const h = hashCode(code);
  const idx = hashes.findIndex((x) => sameHash(x, h));
  if (idx < 0) return null;
  return hashes.filter((_, i) => i !== idx);
}

export function newEmailCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function emailCodeMatches(codeHash: string | null, code: string): boolean {
  return Boolean(codeHash) && /^\d{6}$/.test(code.trim()) && sameHash(codeHash as string, hashCode(code.trim()));
}

/** Kiểm mã TOTP với khóa đã mã hóa; trả bước thời gian khớp hoặc null. */
export function checkTotp(totpSecretEnc: string | null, code: string, lastStep: number | null, nowMs = Date.now()): number | null {
  if (!totpSecretEnc) return null;
  return verifyTotp(decryptSecret(totpSecretEnc), code.trim(), nowMs, lastStep);
}

// --- Lượt hỏi mã ----------------------------------------------------------------------------------------------------

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const CHALLENGE_MAX_ATTEMPTS = 5;

export type ChallengePurpose = 'DANG_NHAP' | 'CAI_DAT';

/** Che địa chỉ email khi báo "đã gửi mã tới …": giữ ký tự đầu và tên miền. */
export function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  if (!name || !domain) return '***';
  return `${name[0]}***@${domain}`;
}

// --- VC-4c: máy đã ghi nhớ -----------------------------------------------------------------------------------------

/** Tối đa số máy ghi nhớ mỗi người; quá thì bỏ máy dùng lâu nhất. */
export const MAX_TRUSTED_DEVICES = 10;

/** Thẻ thiết bị: 32 byte ngẫu nhiên (base64url). Chỉ trả cho trình duyệt một lần; kho giữ băm SHA-256. */
export function newDeviceToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashDeviceToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('base64url');
}

/** Thẻ hợp lệ về hình thức (43 ký tự base64url) — thẻ rác thì không tra kho. */
export function looksLikeDeviceToken(token: unknown): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
}

/** Tên máy rút gọn từ chuỗi trình duyệt, ví dụ "Chrome trên Windows". Không lưu nguyên chuỗi trình duyệt. */
export function deviceNameFromUserAgent(ua: string | undefined | null): string {
  const s = ua ?? '';
  const browser = /Edg\//.test(s)
    ? 'Edge'
    : /OPR\/|Opera/.test(s)
      ? 'Opera'
      : /CocCoc|coc_coc/i.test(s)
        ? 'Cốc Cốc'
        : /Zalo/i.test(s)
          ? 'Zalo'
          : /Firefox\/|FxiOS/.test(s)
            ? 'Firefox'
            : /Chrome\/|CriOS/.test(s)
              ? 'Chrome'
              : /Safari\//.test(s)
                ? 'Safari'
                : 'Trình duyệt';
  const os = /iPhone/.test(s)
    ? 'iPhone'
    : /iPad/.test(s)
      ? 'iPad'
      : /Android/.test(s)
        ? 'Android'
        : /Windows/.test(s)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(s)
            ? 'macOS'
            : /CrOS/.test(s)
              ? 'ChromeOS'
              : /Linux/.test(s)
                ? 'Linux'
                : 'máy không rõ';
  return `${browser} trên ${os}`;
}

// --- Gửi mã qua email -----------------------------------------------------------------------------------------------

/** Lớp gửi thư mã hai lớp. Mặc định dùng SMTP trong biến môi trường; chưa cấu hình thì `ready` là false. Bài kiểm thử thay `send`. */
@Injectable()
export class TwoFactorMailer {
  config: SmtpConfig | null = smtpConfigFromEnv(process.env);
  send: (config: SmtpConfig, message: SmtpMessage) => Promise<void> = (config, message) => sendSmtp(config, message);

  get ready(): boolean {
    return this.config !== null;
  }

  async sendCode(to: string, code: string, appName: string): Promise<boolean> {
    if (!this.config) return false;
    await this.send(this.config, {
      to,
      subject: `${appName}: mã xác thực ${code}`,
      text: `Mã xác thực của anh/chị là ${code}. Mã dùng được trong 5 phút.\nNếu anh/chị không đăng nhập, hãy bỏ qua thư này và báo quản trị.`,
    });
    return true;
  }
}

export type { TwoFactorMethod };
