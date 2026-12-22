// M2-3 (docs/41 mục 3, "Ghi offline"): service worker tối giản để MỞ ĐƯỢC ỨNG DỤNG khi mất mạng.
// M29-5 (docs/62 mục 4.5): iPhone chỉ nhận đẩy khi trang đã được thêm vào Màn hình chính. Giao diện hướng dẫn là việc M29-7.
// PL-45: máy chủ mặc định không đưa nội dung tin vào thông báo. Service worker chỉ hiện chữ máy chủ đã gửi, không tải nội dung tin.
// - Chỉ giữ vỏ ứng dụng (trang, mã, kiểu dáng). KHÔNG giữ và không can thiệp lệnh gọi /api: dữ liệu nghiệp vụ luôn
//   đi thẳng máy chủ; nháp nhật ký do ứng dụng tự lưu trong máy và tự gửi khi có mạng.
// - Trang: ưu tiên mạng (để nhận bản mới), mất mạng thì dùng bản đã giữ. Tệp tĩnh có mã băm trong tên: dùng bản đã giữ.
// 09/12/2026: lên v4 — vẫn không giữ /api. Thêm sự kiện đồng bộ nền để báo trang gửi hàng đợi hiện trường.
// GD-25d (góp ý GY-0010): tải lại trang hoặc mở từ Màn hình chính lúc mất mạng thì vỏ ứng dụng phải chạy được. Trước đây mã JS/CSS
// chỉ được giữ khi trình duyệt tải chúng SAU khi service worker đã chạy, nên lần mở đầu tiên (service worker vừa cài) không giữ
// được tệp mã chính → tải lại khi mất mạng có thể trắng trang. Nay mỗi lần giữ trang ('/') thì đọc trang đó và giữ luôn các tệp
// mã, kiểu dáng mà trang trỏ tới; bỏ bản mã chính cũ không còn dùng. Cách cập nhật không đổi: trang vẫn ưu tiên mạng.
const CACHE = 'xaylap368-vo-ung-dung-v4';
const SHELL_FILES = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];

/** Tệp mã, kiểu dáng (/assets/…) mà trang vỏ trỏ tới. */
function assetsOf(html) {
  const found = new Set();
  const pattern = /(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g;
  let match;
  while ((match = pattern.exec(html)) !== null) found.add(match[1]);
  return [...found];
}

/** Giữ trang vỏ cùng các tệp nó cần; bỏ tệp mã chính (index-*) của bản cũ. Lỗi từng tệp thì bỏ qua (lần sau giữ lại). */
async function keepShell(cache, response) {
  const html = await response.clone().text();
  await cache.put('/', response);
  const assets = assetsOf(html);
  const keep = async (path) => {
    const had = await cache.match(path, { ignoreVary: true });
    if (had) return had;
    try {
      const file = await fetch(path);
      if (!file.ok) return null;
      await cache.put(path, file.clone());
      return file;
    } catch {
      return null; // Mất mạng giữa chừng: tệp này được giữ ở lần tải sau.
    }
  };
  await Promise.all(
    assets.map(async (path) => {
      const file = await keep(path);
      // Phông chữ mà tệp kiểu dáng trỏ tới (vài trăm KB), để mất mạng chữ vẫn đúng kiểu.
      if (!file || !path.endsWith('.css')) return;
      const fonts = new Set((await file.text()).match(/\/assets\/[^)"'\s]+\.woff2/g) ?? []);
      await Promise.all([...fonts].map(keep));
    }),
  );
  if (!assets.length) return;
  const keys = await cache.keys();
  await Promise.all(
    keys
      .filter((req) => {
        const path = new URL(req.url).pathname;
        return /^\/assets\/index-[^/]+\.(?:js|css)$/.test(path) && !assets.includes(path);
      })
      .map((req) => cache.delete(req)),
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(async (cache) => {
        await cache.addAll(SHELL_FILES.filter((path) => path !== '/'));
        const page = await fetch('/', { cache: 'no-cache' });
        if (page.ok) await keepShell(cache, page);
      })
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
  // GY-0020b: /phien-ban.json cho trang đang mở biết đã có bản mới, phải luôn hỏi máy chủ.
  if (url.pathname === '/tien-do.html' || url.pathname === '/phien-ban.json') return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Chỉ giữ trang tải được bình thường; trang lỗi (ví dụ 502 lúc máy chủ đang đổi bản) không ghi đè vỏ đã giữ.
          // GD-25d: giữ kèm các tệp mã, kiểu dáng của trang này, để tải lại lúc mất mạng vẫn chạy được.
          if (response.ok && (response.headers.get('content-type') ?? '').includes('text/html')) {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE).then((cache) => keepShell(cache, copy)).catch(() => undefined));
          }
          return response;
        })
        // Mất mạng: mọi địa chỉ trong phạm vi ứng dụng (mở từ Màn hình chính là '/', có thể kèm ?…) đều dùng vỏ đã giữ.
        .catch(() => caches.match('/', { ignoreSearch: true }).then((cached) => cached ?? Response.error())),
    );
    return;
  }

  // GD-25d: bỏ qua "Vary" khi tìm bản đã giữ. Trang tải mã bằng thẻ có crossorigin (kèm tiêu đề Origin) còn bản giữ sẵn lấy bằng
  // fetch trong service worker (không kèm), nên máy chủ trả "Vary: Origin" làm hai bên không khớp → mất mạng thì trắng trang.
  event.respondWith(
    caches.match(request, { ignoreVary: true }).then(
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
