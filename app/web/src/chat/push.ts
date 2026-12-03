// M29-7 (docs/62 mục 4.5, PL-45): đăng ký Web Push trên máy này. Nội dung tin không do máy khách đưa vào thông báo —
// service worker chỉ hiện chữ máy chủ đã gửi, và máy chủ mặc định ẩn nội dung.

/** Khóa công khai VAPID dạng base64url sang mảng byte cho pushManager.subscribe. */
export function vapidKeyBytes(publicKey: string): Uint8Array {
  const pad = '='.repeat((4 - (publicKey.length % 4)) % 4);
  const base64 = `${publicKey}${pad}`.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export function isQuietHour(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export interface PushRegistration {
  diaChi: string;
  khoaP256dh: string;
  khoaXacThuc: string;
}

/** null khi trình duyệt không có đẩy hoặc chưa có service worker. */
export async function subscribeThisDevice(publicKey: string): Promise<PushRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const bytes = vapidKeyBytes(publicKey);
  const key = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const subscription = existing ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const json = subscription.toJSON();
  const diaChi = json.endpoint;
  const khoaP256dh = json.keys?.p256dh;
  const khoaXacThuc = json.keys?.auth;
  if (!diaChi || !khoaP256dh || !khoaXacThuc) return null;
  return { diaChi, khoaP256dh, khoaXacThuc };
}
