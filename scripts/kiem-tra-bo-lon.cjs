// GL-6b (docs/59 mục 5, docs/60): xem các màn hình chính với BỘ CÔNG TY GIẢ LẬP đã nạp đủ vào cơ sở dữ liệu thử.
// Khác scripts/chup-anh-giao-dien.cjs (máy chủ giả lập trong trình duyệt): tập lệnh này gọi MÁY CHỦ THẬT đang chạy với
// cơ sở dữ liệu đã nạp `npm run seed:gia-lap -w app/server` (dữ liệu trong data/gia-lap/, toàn bộ là giả).
// Với mỗi trang, ở 390 px và 1280 px: chụp ảnh, báo tràn ngang (trang rộng hơn khung nhìn), đo thời gian trả lời của mọi lời
// gọi /api mà trang phát ra. Lời gọi nào chậm hơn NGUONG_MS (mặc định 2000) hoặc trang nào tràn thì kết thúc với mã lỗi.
// Cách chạy:
//   npm run build && API_URL=http://localhost:3000 SEED_PASSWORD=... node scripts/kiem-tra-bo-lon.cjs
// Biến: API_URL (máy chủ NestJS), WEB_DIST (mặc định app/web/dist), THU_MUC_ANH (mặc định thư mục tạm của hệ điều hành),
// SEED_PASSWORD (mật khẩu chung của tài khoản *.gialap, mặc định như lệnh nạp), NGUONG_MS.
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const API = (process.env.API_URL || 'http://localhost:3000').replace(/\/$/, '');
const DIST = process.env.WEB_DIST || path.join(__dirname, '..', 'app', 'web', 'dist');
const OUT = process.env.THU_MUC_ANH || fs.mkdtempSync(path.join(os.tmpdir(), 'bo-lon-'));
const PASSWORD = process.env.SEED_PASSWORD || 'doi-mat-khau-gia-lap';
const LIMIT_MS = Number(process.env.NGUONG_MS || 2000);
const WIDTHS = [
  { ten: '390', width: 390, height: 844 },
  { ten: '1280', width: 1280, height: 800 },
];

// Trang cần xem: tài khoản trình diễn (docs/50 mục 8) và đường dẫn sau dấu #. {MA} thay bằng id dự án theo mã.
const PAGES = [
  { ten: 'tong-quan', taiKhoan: 'tgd.cty.gialap', duongDan: 'tong-quan' },
  { ten: 'du-an', taiKhoan: 'tgd.cty.gialap', duongDan: 'du-an' },
  { ten: 'dieu-phoi', taiKhoan: 'thietbi.ks1.gialap', duongDan: 'dieu-phoi' },
  { ten: 'cham-cong-the', taiKhoan: 'cht.th01.gialap', duongDan: 'du-an/{GLC-TH-01}/cham-cong/the' },
  { ten: 'cham-cong-bang-cong', taiKhoan: 'cht.th01.gialap', duongDan: 'du-an/{GLC-TH-01}/cham-cong/bang-cong' },
  { ten: 'kho-ton-kho', taiKhoan: 'thukho.na01.gialap', duongDan: 'du-an/{GLC-NA-01}/kho/ton-kho' },
  { ten: 'kho-phieu', taiKhoan: 'thukho.na01.gialap', duongDan: 'du-an/{GLC-NA-01}/kho/phieu' },
  { ten: 'ho-so-vat-lieu', taiKhoan: 'kt.na02.gialap', duongDan: 'du-an/{GLC-NA-02}/ho-so/vat-lieu' },
];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };

/** Máy chủ tĩnh cho bản build giao diện, chuyển /api sang máy chủ NestJS (như nginx của bản chạy thử). */
function startWeb() {
  const api = new URL(API);
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api')) {
      const upstream = http.request({ hostname: api.hostname, port: api.port, path: req.url, method: req.method, headers: { ...req.headers, host: api.host } }, (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      upstream.on('error', () => { res.writeHead(502); res.end(); });
      req.pipe(upstream);
      return;
    }
    const clean = decodeURIComponent(req.url.split('?')[0]);
    let file = path.join(DIST, clean === '/' ? 'index.html' : clean);
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function login(username) {
  const res = await fetch(`${API}/api/dang-nhap`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenDangNhap: username, matKhau: PASSWORD }) });
  if (!res.ok) throw new Error(`Không đăng nhập được ${username} (${res.status}). Đã nạp bộ công ty giả lập và đặt đúng SEED_PASSWORD chưa?`);
  return (await res.json()).token;
}

async function main() {
  const web = await startWeb();
  const base = `http://127.0.0.1:${web.address().port}`;
  const tokens = {};
  for (const u of new Set(PAGES.map((p) => p.taiKhoan))) tokens[u] = await login(u);
  const projects = await (await fetch(`${API}/api/du-an`, { headers: { authorization: `Bearer ${tokens['tgd.cty.gialap']}` } })).json();
  const idOf = Object.fromEntries(projects.map((p) => [p.code, p.id]));

  const browser = await chromium.launch();
  const problems = [];
  const rows = [];
  for (const pg of PAGES) {
    const hash = pg.duongDan.replace(/\{([^}]+)\}/g, (_, code) => {
      if (!idOf[code]) throw new Error(`Chưa có dự án ${code} trong cơ sở dữ liệu.`);
      return idOf[code];
    });
    for (const w of WIDTHS) {
      const context = await browser.newContext({ viewport: { width: w.width, height: w.height }, deviceScaleFactor: 1 });
      await context.addInitScript((t) => localStorage.setItem('xaylap368.token', t), tokens[pg.taiKhoan]);
      const page = await context.newPage();
      const calls = [];
      page.on('requestfinished', async (req) => {
        if (!req.url().includes('/api/')) return;
        const t = req.timing();
        calls.push({ url: req.url().replace(base, ''), ms: Math.round(t.responseEnd - t.requestStart) });
      });
      const started = Date.now();
      await page.goto(`${base}/#/${hash}`, { waitUntil: 'networkidle', timeout: 60000 });
      await page.waitForTimeout(300);
      const loadMs = Date.now() - started;
      const size = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, view: window.innerWidth, rows: document.querySelectorAll('tbody tr').length, error: document.querySelector('[role="alert"]')?.textContent ?? null }));
      await page.screenshot({ path: path.join(OUT, `${pg.ten}-${w.ten}.png`), fullPage: true });
      const slow = calls.filter((c) => c.ms > LIMIT_MS);
      rows.push({ trang: pg.ten, rong: w.ten, taiTrangMs: loadMs, soLoiGoi: calls.length, cham: Math.max(0, ...calls.map((c) => c.ms)), dongBang: size.rows, tran: size.scroll > size.view });
      if (size.scroll > size.view) problems.push(`${pg.ten} @${w.ten}px tràn ngang: rộng ${size.scroll}px > khung ${size.view}px`);
      for (const c of slow) problems.push(`${pg.ten} @${w.ten}px: ${c.url} trả lời ${c.ms} ms (> ${LIMIT_MS})`);
      if (size.error) problems.push(`${pg.ten} @${w.ten}px báo lỗi: ${size.error}`);
      await context.close();
    }
  }
  await browser.close();
  web.close();
  console.table(rows);
  console.log(`Ảnh chụp: ${OUT}`);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('Không trang nào tràn ngang, không lời gọi API nào chậm hơn ngưỡng.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
