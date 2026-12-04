// M29-9 (docs/62 mục 3.4, 4.7): quy tắc thuần của cuộc gọi. Không gọi mạng, không đọc cấu hình.
// Tên phòng và danh tính gửi nhà cung cấp là mã ngẫu nhiên. Chuỗi có tên người hoặc dự án thì bị thay.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const RING_TIMEOUT_MS = 45_000;
export const DEFAULT_JOIN_TTL_MINUTES = 10;
/** Khóa ký của nhà cung cấp giả lập. Không phải khóa máy chủ thật. */
export const FAKE_WEBHOOK_SECRET = 'gia-lap-khong-phai-khoa-that';
export const FAKE_TOKEN_SECRET = 'gia-lap-ma-vao-phong-khong-phai-khoa-that';

const LEAK_MIN = 3;

export function randomOpaque(prefix: string): string {
  return `${prefix}-${randomBytes(16).toString('hex')}`;
}

function leaks(value: string, forbidden: readonly string[]): boolean {
  const hay = value.toLowerCase();
  return forbidden.some((item) => {
    const needle = item.trim().toLowerCase();
    return needle.length >= LEAK_MIN && hay.includes(needle);
  });
}

/** Tên phòng hoặc danh tính. Nếu lỡ chứa tên cấm thì đổi mã mới. */
export function sanitizeProviderName(value: string, forbidden: readonly string[]): string {
  const trimmed = value.trim();
  if (!trimmed || leaks(trimmed, forbidden)) return randomOpaque('phong');
  return trimmed;
}

/** Tên hiển thị gửi nhà cung cấp: tên viết tắt đã cấu hình, hoặc chính mã danh tính. Không dùng họ tên. */
export function providerDisplayName(tenVietTat: string | null, identity: string, forbidden: readonly string[]): string {
  const abbr = tenVietTat?.trim() ?? '';
  if (abbr && abbr.length <= 20 && !leaks(abbr, forbidden)) return abbr;
  return identity;
}

export interface JoinClaims {
  phienId: string;
  danhTinh: string;
  phong: string;
  exp: number;
}

function b64url(value: Buffer | string): string {
  return Buffer.from(value).toString('base64url');
}

/** Mã vào phòng ngắn hạn. `nowMs` đưa từ ngoài để bài kiểm thử không phải đợi. */
export function signJoinToken(claims: Omit<JoinClaims, 'exp'>, ttlSeconds: number, nowMs: number, secret = FAKE_TOKEN_SECRET): { token: string; hetHanLuc: Date } {
  const exp = Math.floor(nowMs / 1000) + ttlSeconds;
  const body = b64url(JSON.stringify({ ...claims, exp }));
  const sig = b64url(createHmac('sha256', secret).update(body).digest());
  return { token: `v1.${body}.${sig}`, hetHanLuc: new Date(exp * 1000) };
}

export function readJoinToken(token: string, nowMs: number, secret = FAKE_TOKEN_SECRET): JoinClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const expected = b64url(createHmac('sha256', secret).update(parts[1]).digest());
  const got = Buffer.from(parts[2]);
  const want = Buffer.from(expected);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Partial<JoinClaims>;
    if (!parsed.phienId || !parsed.danhTinh || !parsed.phong || typeof parsed.exp !== 'number') return null;
    if (parsed.exp * 1000 <= nowMs) return null;
    return { phienId: parsed.phienId, danhTinh: parsed.danhTinh, phong: parsed.phong, exp: parsed.exp };
  } catch {
    return null;
  }
}

export function signFakeWebhook(raw: Buffer | string, secret = FAKE_WEBHOOK_SECRET): string {
  return createHmac('sha256', secret).update(raw).digest('hex');
}

export function verifyFakeWebhook(raw: Buffer, header: string | undefined, secret = FAKE_WEBHOOK_SECRET): boolean {
  if (!header) return false;
  const expected = Buffer.from(signFakeWebhook(raw, secret));
  const got = Buffer.from(header.trim());
  if (expected.length !== got.length) return false;
  return timingSafeEqual(expected, got);
}

/** Cuộc gọi 1–1 còn chuông quá 45 giây và chưa ai ngoài người gọi vào thì là cuộc gọi nhỡ. */
export function missedRing(input: { status: string; startedAt: Date; now: Date; someoneElseJoined: boolean }): boolean {
  if (input.status !== 'DANG_GOI_CHUONG' || input.someoneElseJoined) return false;
  return input.now.getTime() - input.startedAt.getTime() >= RING_TIMEOUT_MS;
}
