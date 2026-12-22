// 22/12/2026 (chủ dự án báo "hay bị lỗi này suốt", ảnh Error 1033 của Cloudflare lúc 11:14): trang chờ hiện trong lúc máy demo đổi sang bản
// mới. cap-nhat.ps1 bật tệp này ở cổng 8080 sau khi dừng bản cũ, tắt trước khi chạy bản mới. Không đọc, không ghi dữ liệu gì.
// Trả mã 503 để service worker không giữ nhầm trang này làm vỏ ứng dụng; trang tự mở lại khi phần mềm chạy.
const http = require('node:http');
const port = Number(process.argv[2] || 8080);
const TEXT = 'Phần mềm đang lên bản mới, thường xong trong khoảng 1 phút.';
const page = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Đang lên bản mới</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1210;color:#e8efe9;font:17px/1.6 system-ui,'Segoe UI',sans-serif}main{max-width:30rem;padding:2rem}h1{font-size:1.6rem;margin:0 0 .5rem}</style></head>
<body><main><h1>Đang lên bản mới</h1><p>${TEXT} Trang này tự mở lại, không cần bấm gì.</p></main>
<script>setInterval(function(){fetch('/api/suc-khoe',{cache:'no-store'}).then(function(r){if(r.ok)location.reload()}).catch(function(){})},4000)</script></body></html>`;
http
  .createServer((req, res) => {
    const api = req.url.startsWith('/api/');
    res.writeHead(503, { 'Content-Type': api ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '30' });
    res.end(api ? JSON.stringify({ statusCode: 503, message: `${TEXT} Thử lại sau ít phút.` }) : page);
  })
  .listen(port, '127.0.0.1');
