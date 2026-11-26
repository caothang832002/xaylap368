// GD-1 (docs/60 mục 5): chụp ảnh màn hình các trang chính vào docs/anh-giao-dien/ bằng trình duyệt Chromium (Playwright).
// Máy chủ được GIẢ LẬP ngay trong trình duyệt bằng dữ liệu giả (tên dự án, người đều là giả), không cần cơ sở dữ liệu.
// Cách chạy (cần máy đã có Playwright và Chromium):
//   npm run build -w app/web && (cd app/web && npx vite preview --port 4173 &) && node scripts/chup-anh-giao-dien.cjs
const { chromium } = require('playwright');
const path = require('node:path');

const BASE = process.env.DIA_CHI_WEB || 'http://localhost:4173';
const OUT = path.join(__dirname, '..', 'docs', 'anh-giao-dien');

const projects = [
  { id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt sông giả lập — gói XL-02', location: 'Tỉnh giả lập', fundingSource: 'DAU_TU_CONG', workGrade: 'II', investor: { name: 'Ban quản lý dự án giả lập' } },
  { id: 'p2', code: 'DA-GL-02', name: 'Đường nối khu công nghiệp giả lập', location: 'Tỉnh giả lập', fundingSource: 'TU_NHAN', workGrade: 'III', investor: { name: 'Công ty hạ tầng giả lập' } },
  { id: 'p3', code: 'DA-GL-03', name: 'Nâng cấp tuyến đường tỉnh giả lập, đoạn Km12–Km31', location: 'Tỉnh giả lập', fundingSource: 'PPP', workGrade: 'II', investor: { name: 'Sở giao thông giả lập' } },
];
const me = { id: 'u1', tenDangNhap: 'chihuy', hoTen: 'Nguyễn Văn Giả Lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DU_AN_XEM', 'DU_AN_SUA', 'NGUOI_DUNG_QUAN_LY', 'NHAT_KY_LAP', 'THANH_TOAN_LAP', 'TAM_UNG_SUA'] }], quyenCapRieng: [] };
const reminders = { ngay: '2026-11-27', mocNgay: [30, 15, 7], nhatKyChoXacNhanNgay: 2, muc: [
  { loai: 'BAO_LANH', id: 'b1', moTa: 'Bảo lãnh thực hiện hợp đồng HĐ-GL-01 (ngân hàng giả lập)', hetHan: '2026-12-06', muc: { kind: 'MOC', moc: 15, daysLeft: 9 } },
  { loai: 'CHUNG_CHI', id: 'c1', moTa: 'Chứng chỉ hành nghề của chỉ huy trưởng giả lập', hetHan: '2026-11-20', muc: { kind: 'QUA_HAN', daysLeft: -7 } },
  { loai: 'NHAT_KY', id: 'n1', moTa: 'Nhật ký ngày 24/11 chờ xác nhận', hetHan: '2026-11-26', muc: { kind: 'QUA_HAN', daysLeft: -1 } },
] };

const contracts = [
  { id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU', signedDate: '2026-08-01', value: '100000000000', regimeStatus: 'DA_XAC_NHAN', partyA: { name: 'Ban quản lý dự án giả lập' }, partyB: { name: 'Liên danh Xây lắp 368 — Công ty giả lập B' } },
  { id: 'c2', number: 'HĐTP-GL-01', direction: 'GIAO_THAU', signedDate: '2026-08-15', value: '4200000000', regimeStatus: 'DANG_XEM_XET', partyA: { name: 'Xây lắp 368' }, partyB: { name: 'Thầu phụ bê tông giả lập' } },
  { id: 'c3', number: 'HĐTP-GL-02', direction: 'GIAO_THAU', signedDate: '2026-09-01', value: '1850500000', regimeStatus: 'CHUA_XAC_DINH', partyA: { name: 'Xây lắp 368' }, partyB: { name: 'Thầu phụ cốt thép giả lập' } },
];
const people = [
  { id: 'n1', personName: 'Trần Văn Giả Lập', role: 'CHI_HUY_TRUONG', certGrade: 'II', certExpiry: '2026-12-20', requiredGrade: 'I', assessment: 'CHUA_DANH_GIA', canhBao: [{ ruleCode: 'PL-09', outcome: 'CANH_BAO', message: 'Hạng chứng chỉ thấp hơn hạng yêu cầu (dữ liệu giả).' }] },
];

async function mockApi(page) {
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/suc-khoe') return json({ trangThai: 'ok', coSoDuLieu: 'ok', thoiDiem: '' });
    if (url.pathname === '/api/dang-nhap') return json({ token: 'gia-lap' });
    if (url.pathname === '/api/toi') return json(me);
    if (url.pathname === '/api/du-an') return json(projects);
    if (url.pathname === '/api/nhac-han') return json(reminders);
    if (url.pathname === '/api/du-an/p1') return json({ ...projects[0], investmentDecisionDate: '2026-03-01', pmu: { name: 'Ban quản lý dự án giả lập' }, supervisor: { name: 'Tư vấn giám sát giả lập' }, bidPackages: [{ id: 'g1', code: 'XL-02', name: 'Xây lắp cầu chính và đường dẫn (giả lập)', hsmtIssuedDate: '2026-05-10', bidClosingDate: '2026-06-15' }] });
    if (url.pathname === '/api/du-an/p1/hop-dong') return json(contracts);
    if (url.pathname === '/api/du-an/p1/nhan-su') return json(people);
    if (url.pathname === '/api/du-an/p1/bao-cao/gia-tri') return json({ tongGiaTri368: '40000000000' });
    if (url.pathname === '/api/doi-tac' || url.pathname === '/api/bao-lanh') return json([]);
    return json({ message: 'Không tìm thấy dữ liệu.' }, 404);
  });
}

async function shoot(browser, name, viewport, prepare) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'vi-VN' });
  const page = await context.newPage();
  await mockApi(page);
  await prepare(page);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  // Kiểm tràn ngang: trang không được rộng hơn khung nhìn (bảng tự cuộn bên trong khung của nó).
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  console.log(`${name}: ${viewport.width}x${viewport.height}, tràn ngang ${overflow}px`);
  await context.close();
  return overflow;
}

const loggedIn = (hash) => async (page) => {
  await page.addInitScript(() => localStorage.setItem('xaylap368.token', 'gia-lap'));
  await page.goto(`${BASE}/#/${hash}`);
};

(async () => {
  const browser = await chromium.launch();
  const desktop = { width: 1280, height: 800 };
  const phone = { width: 390, height: 844 };
  const results = [
    await shoot(browser, 'dang-nhap-may-tinh', desktop, (page) => page.goto(BASE)),
    await shoot(browser, 'dang-nhap-dien-thoai', phone, (page) => page.goto(BASE)),
    await shoot(browser, 'du-an-may-tinh', desktop, loggedIn('du-an')),
    await shoot(browser, 'du-an-dien-thoai', phone, loggedIn('du-an')),
    await shoot(browser, 'chi-tiet-du-an-may-tinh', desktop, loggedIn('du-an/p1')),
    await shoot(browser, 'chi-tiet-du-an-dien-thoai', phone, loggedIn('du-an/p1')),
    await shoot(browser, 'so-bao-lanh-may-tinh', desktop, loggedIn('bao-lanh')),
    await shoot(browser, 'nhac-han-may-tinh', desktop, loggedIn('nhac-han')),
    await shoot(browser, 'nhac-han-dien-thoai', phone, loggedIn('nhac-han')),
    await shoot(browser, 'menu-dien-thoai', phone, async (page) => {
      await loggedIn('du-an')(page);
      await page.getByRole('button', { name: 'Thêm' }).click();
    }),
  ];
  await browser.close();
  if (results.some((o) => o > 0)) {
    console.error('Có trang bị tràn ngang.');
    process.exit(1);
  }
})();
