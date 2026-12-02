// M24-1 (docs/57 mục 3.1, 4.1): khóa API của máy phân tích.
// Bí mật hiện MỘT lần khi tạo hoặc đổi khóa. Cơ sở dữ liệu chỉ giữ mã băm SHA-256 của bí mật và 8 ký tự đầu của phần ngẫu nhiên để nhận biết.
// Ký yêu cầu (việc M24-2): HMAC-SHA256 với khóa là chính mã băm này, nên máy phân tích tính
// khóa ký = SHA-256(bí mật) rồi ký; máy chủ không bao giờ giữ bí mật gốc.
import { createHash, randomBytes } from 'node:crypto';

export const CAMERA_SECRET_PREFIX = 'xl368cam_';

export interface GeneratedCameraKey {
  secret: string;
  keyHash: string;
  keyPrefix: string;
}

export function hashCameraSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

export function generateCameraKey(): GeneratedCameraKey {
  const secret = `${CAMERA_SECRET_PREFIX}${randomBytes(32).toString('hex')}`;
  return { secret, keyHash: hashCameraSecret(secret), keyPrefix: secret.slice(CAMERA_SECRET_PREFIX.length, CAMERA_SECRET_PREFIX.length + 8) };
}
