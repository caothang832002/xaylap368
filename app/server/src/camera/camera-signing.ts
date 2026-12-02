// M24-2 (docs/57 mục 4.1): ký yêu cầu của máy phân tích. Dùng chung cho máy chủ, bộ giả lập và kiểm thử.
// Khóa ký = mã băm SHA-256 của bí mật (chính là `keyHash` đã lưu), nên máy chủ không bao giờ giữ bí mật gốc.
// Chuỗi được ký: PHƯƠNG THỨC + "\n" + ĐƯỜNG DẪN (không có chuỗi truy vấn) + "\n" + DẤU THỜI GIAN (mili giây Unix) + "\n" + SHA-256(thân yêu cầu).
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { hashCameraSecret } from './camera-keys.js';

export const HEADER_ANALYZER = 'x-camera-analyzer';
export const HEADER_TIMESTAMP = 'x-camera-timestamp';
export const HEADER_SIGNATURE = 'x-camera-signature';
export const HEADER_EVENT_KEY = 'x-camera-event-key';
/** Dấu thời gian lệch quá mức này (mili giây) thì từ chối — chống phát lại. */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;
/** Một chữ ký chỉ dùng được một lần trong khoảng này. */
export const SIGNATURE_MEMORY_MS = 10 * 60_000;
export const MAX_EVENTS_BODY_BYTES = 1024 * 1024;
export const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
export const MAX_BATCH_EVENTS = 500;

export function bodyDigest(body: Buffer | string): string {
  return createHash('sha256').update(body).digest('hex');
}

export function signingString(method: string, path: string, timestampMs: string, bodySha256: string): string {
  return `${method.toUpperCase()}\n${path}\n${timestampMs}\n${bodySha256}`;
}

/** Chữ ký bằng khóa ký (mã băm của bí mật). */
export function signWithKeyHash(keyHash: string, method: string, path: string, timestampMs: string, body: Buffer | string): string {
  return createHmac('sha256', keyHash).update(signingString(method, path, timestampMs, bodyDigest(body))).digest('hex');
}

/** Phía máy phân tích: có bí mật gốc thì tự tính khóa ký rồi ký. */
export function signWithSecret(secret: string, method: string, path: string, timestampMs: string, body: Buffer | string): string {
  return signWithKeyHash(hashCameraSecret(secret), method, path, timestampMs, body);
}

export function signaturesEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}
