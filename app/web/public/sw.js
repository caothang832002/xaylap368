// M2-3 (docs/41 mục 3, "Ghi offline"): service worker tối giản để MỞ ĐƯỢC ỨNG DỤNG khi mất mạng.
// M29-5 (docs/62 mục 4.5): iPhone chỉ nhận đẩy khi trang đã được thêm vào Màn hình chính. Giao diện hướng dẫn là việc M29-7.
// PL-45: máy chủ mặc định không đưa nội dung tin vào thông báo. Service worker chỉ hiện chữ máy chủ đã gửi, không tải nội dung tin.
// - Chỉ giữ vỏ ứng dụng (trang, mã, kiểu dáng). KHÔNG giữ và không can thiệp lệnh gọi /api: dữ liệu nghiệp vụ luôn
//   đi thẳng máy chủ; nháp nhật ký do ứng dụng tự lưu trong máy và tự gửi khi có mạng.
// - Trang: ưu tiên mạng (để nhận bản mới), mất mạng thì dùng bản đã giữ. Tệp tĩnh có mã băm trong tên: dùng bản đã giữ.
// 09/12/2026: lên v4 — vẫn không giữ /api. Thêm sự kiện đồng bộ nền để báo trang gửi hàng đợi hiện trường.
const CACHE = 'xaylap368-vo-ung-dung-v4';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['/', '/manifest.webmanifest', '/icon.svg']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  // Trang tiến độ xây dựng phần mềm (scripts/bao-cao-tien-do) là trang riêng, luôn lấy mới, không lưu đè vỏ ứng dụng.
  if (url.pathname === '/tien-do.html') return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Chỉ giữ trang tải được bình thường; trang lỗi (ví dụ 502 lúc máy chủ đang đổi bản) không ghi đè vỏ đã giữ.
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put('/', copy));
          }
          return response;
        })
        .catch(() => caches.match('/').then((cached) => cached ?? Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ??
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});

// docs/71: trình duyệt hỗ trợ Background Sync thì báo mọi cửa sổ đang mở gửi hàng đợi.
// Service worker không tự gọi /api (không giữ mã đăng nhập, không gửi nghiệp vụ).
self.addEventListener('sync', (event) => {
  if (event.tag !== 'hang-doi-hien-truong') return;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) client.postMessage({ loai: 'DONG_BO' });
    }),
  );
});

self.addEventListener('message', (event) => {
  if (!event.data || event.data.loai !== 'DANG_KY_DONG_BO') return;
  const registration = self.registration;
  if (registration.sync && typeof registration.sync.register === 'function') {
    event.waitUntil(registration.sync.register('hang-doi-hien-truong'));
  }
});

self.addEventListener('push', (event) => {
  let title = 'Tin nhắn';
  let body = 'Có tin nhắn mới';
  let tag = 'tin-moi';
  try {
    const data = event.data ? event.data.json() : null;
    if (data && typeof data === 'object') {
      if (typeof data.tieuDe === 'string' && data.tieuDe.trim()) title = data.tieuDe;
      if (typeof data.noiDung === 'string' && data.noiDung.trim()) body = data.noiDung;
      if (typeof data.cuocTroChuyenId === 'string' && data.cuocTroChuyenId) tag = `tin-${data.cuocTroChuyenId}`;
    }
  } catch {
    // Giữ chữ mặc định khi dữ liệu không phải JSON.
  }
  event.waitUntil(self.registration.showNotification(title, { body, tag }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const origin = self.location.origin;
      for (const client of clients) {
        if (client.url.startsWith(origin) && 'focus' in client) return client.focus();
      }
      return self.clients.openWindow('/');
    }),
  );
});
