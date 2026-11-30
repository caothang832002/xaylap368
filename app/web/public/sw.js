// M2-3 (docs/41 mục 3, "Ghi offline"): service worker tối giản để MỞ ĐƯỢC ỨNG DỤNG khi mất mạng.
// - Chỉ giữ vỏ ứng dụng (trang, mã, kiểu dáng). KHÔNG giữ và không can thiệp lệnh gọi /api: dữ liệu nghiệp vụ luôn
//   đi thẳng máy chủ; nháp nhật ký do ứng dụng tự lưu trong máy và tự gửi khi có mạng.
// - Trang: ưu tiên mạng (để nhận bản mới), mất mạng thì dùng bản đã giữ. Tệp tĩnh có mã băm trong tên: dùng bản đã giữ.
const CACHE = 'xaylap368-vo-ung-dung-v1';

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
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('/', copy));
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
