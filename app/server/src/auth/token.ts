// IAM-01: mã thông báo đăng nhập, ký HMAC-SHA256 bằng AUTH_SECRET (node:crypto).
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TokenPayload {
  sub: string;
  exp: number; // giây kể từ 1970
  /** VC-4: mã thông báo giới hạn — chỉ dùng để cài xác thực hai lớp (người bắt buộc dùng mà chưa cài). */
  scope?: 'CAI_HAI_LOP';
}

export const SETUP_TOKEN_TTL_SECONDS = 15 * 60;

const DEFAULT_TTL_SECONDS = 12 * 60 * 60;
const DEV_SECRET = 'chi-dung-de-thu-nghiem-khong-dung-that';

export function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Thiếu biến môi trường AUTH_SECRET.');
  }
  return DEV_SECRET;
}

function sign(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

export function issueToken(userId: string, secret = authSecret(), ttlSeconds = DEFAULT_TTL_SECONDS, scope?: TokenPayload['scope']): string {
  const payload: TokenPayload = { sub: userId, exp: Math.floor(Date.now() / 1000) + ttlSeconds, ...(scope ? { scope } : {}) };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

export function verifyToken(token: string, secret = authSecret()): TokenPayload | null {
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;
  const expected = Buffer.from(sign(body, secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (payload.scope !== undefined && payload.scope !== 'CAI_HAI_LOP') return null;
    return payload;
  } catch {
    return null;
  }
}

/** VC-4: mã thông báo chỉ để cài xác thực hai lớp, hạn 15 phút. */
export function issueSetupToken(userId: string): string {
  return issueToken(userId, authSecret(), SETUP_TOKEN_TTL_SECONDS, 'CAI_HAI_LOP');
}
