// Bộ kiểm thử tự động theo vai trò (docs/60 mục 15.15): 27 vai trò, 60 tài khoản giả lập của bộ công ty giả lập.
// Mỗi vai trò chạy ở hai khung: máy tính (1440×900) và điện thoại (390×844). Các nhóm phép kiểm:
//   1. Đăng nhập bằng giao diện (tài khoản đại diện) và qua API (mọi tài khoản của vai trò), đúng vai trò, đúng phạm vi dự án.
//   2. Menu: đúng bảng kỳ vọng đã duyệt (ky-vong/menu.json) và không lộ mục nhạy cảm cho tài khoản ngoài.
//   3. Phân quyền máy chủ: mã 200/403 của các đường gọi khớp bảng quyền máy chủ tự công bố; chặn chéo dự án.
//   4. Mở từng trang trong menu: không lỗi chạy trang, không lỗi máy chủ, không báo thiếu quyền, nút đều có tên,
//      không tràn ngang (điện thoại).
//   5. Chuyển dự án và số liệu: ô chọn dự án khớp danh sách máy chủ, đổi dự án đổi trang, việc làm nhanh đúng quyền,
//      ô Tổng quan khớp số máy chủ.
// Chỉ chạy trên môi trường kiểm thử riêng với dữ liệu giả lập. Mật khẩu lấy từ E2E_MAT_KHAU.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from './lib/ghi-nhan';
import { BASE_URL, dangNhapApi, dangNhapGiaoDien, goiApi, nguCanhDaDangNhap } from './lib/phien';
import { PHEP_THU_CONG_TY, PHEP_THU_DU_AN, coTaiDuAn, laToanCongTy } from './lib/quyen';
import { TAI_KHOAN, VAI_TRO, daiDien, taiKhoanCua } from './lib/tai-khoan';
import { cauThieuQuyen, choTrang, docMenu, docThe, moHash, nutKhongTen, thanhDuoi, theoDoi, tranNgang, type MucMenu } from './lib/trang';

const KY_VONG_FILE = fileURLToPath(new URL('./ky-vong/menu.json', import.meta.url));
const KY_VONG: Record<string, { menu: string[]; thanhDuoi?: string[] }> = existsSync(KY_VONG_FILE) ? JSON.parse(readFileSync(KY_VONG_FILE, 'utf8')) : {};
const THU_MUC_BAO_CAO = process.env.E2E_THU_MUC_BAO_CAO ?? 'bao-cao-e2e';

/** Mục menu chỉ dành cho người trong công ty: tài khoản ngoài thấy là lộ chức năng nội bộ. */
const MUC_NOI_BO = ['Quản trị', 'Kết nối kế toán', 'Bảng lương', 'Nhân viên', 'Hợp đồng lao động', 'Đấu thầu', 'Hồ sơ năng lực', 'Dòng tiền', 'Hiệu quả', 'Chi phí', 'Điều hành', 'Cuộc họp', 'Tổng quan'];
/** Mục chỉ dành cho tài khoản nhà cung cấp: người trong công ty không được thấy (M8-11). */
const MUC_CHI_NHA_CUNG_CAP = ['Báo giá', 'Đơn mua'];

function ghiQuanSat(ten: string, data: unknown): void {
  const dir = join(THU_MUC_BAO_CAO, 'quan-sat');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ten), JSON.stringify(data, null, 2));
}

let tatCaDuAn: Promise<{ id: string; code: string; name: string }[]> | null = null;
/** Toàn bộ dự án (đọc bằng tài khoản quản trị toàn công ty) để chọn dự án "không được giao" khi thử chặn chéo. */
function danhSachDuAnDayDu() {
  tatCaDuAn ??= (async () => {
    const qt = taiKhoanCua('QUAN_TRI').find((t) => t.toanCongTy)!;
    const { token } = await dangNhapApi(qt.tenDangNhap);
    const res = await goiApi(token, '/du-an');
    return res.body as { id: string; code: string; name: string }[];
  })();
  return tatCaDuAn;
}

async function duAnCua(token: string): Promise<{ id: string; code: string; name: string }[]> {
  const res = await goiApi(token, '/du-an');
  return res.status === 200 ? (res.body as { id: string; code: string; name: string }[]) : [];
}

test.describe('Bảo mật chung', () => {
  test('sai mật khẩu, không có mã phiên hoặc mã phiên giả đều bị từ chối', async ({ batDau }, testInfo) => {
    test.skip(testInfo.project.name !== 'may-tinh', 'Chạy một lần ở khung máy tính.');
    const g = batDau('CHUNG', '-', 'bao-mat');
    const ten = TAI_KHOAN[0].tenDangNhap;
    const sai = await fetch(`${BASE_URL}/api/dang-nhap`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tenDangNhap: ten, matKhau: `sai-${Date.now()}` }) });
    g.bang('Sai mật khẩu bị từ chối (401)', sai.status, 401);
    const body = await sai.text();
    g.ghi('Câu báo sai mật khẩu không cho biết tài khoản có tồn tại hay không', /không đúng/.test(body) && !/không tồn tại/.test(body), body.slice(0, 120));
    g.bang('Không có mã phiên thì GET /api/toi bị từ chối (401)', (await goiApi(null, '/toi')).status, 401);
    g.bang('Mã phiên giả bị từ chối (401)', (await goiApi('ma-gia.khong-hop-le.123', '/toi')).status, 401);
    g.bang('Không có mã phiên thì không xem được danh sách dự án (401)', (await goiApi(null, '/du-an')).status, 401);
  });
});

for (const [vaiTro, info] of Object.entries(VAI_TRO)) {
  const tk = daiDien(vaiTro);
  const ngoai = info.nhom === 'ngoai';

  test.describe(`${vaiTro} · ${info.ten}`, () => {
    // KT-VT-6 (issue #53): MỌI tài khoản của vai trò đăng nhập bằng biểu mẫu trên giao diện, ở cả hai khung (trước chỉ tài khoản đại diện).
    test('đăng nhập bằng giao diện (mọi tài khoản của vai trò)', async ({ browser, batDau }, testInfo) => {
      test.setTimeout(3 * 60_000 + taiKhoanCua(vaiTro).length * 30_000);
      const dienThoai = testInfo.project.name === 'dien-thoai';
      for (const t of taiKhoanCua(vaiTro)) {
        const g = batDau(vaiTro, t.tenDangNhap, 'dang-nhap-giao-dien');
        // Mỗi tài khoản một ngữ cảnh trống (không có mã phiên sẵn), như máy của người dùng.
        const context = await browser.newContext(Object.fromEntries((['viewport', 'userAgent', 'deviceScaleFactor', 'isMobile', 'hasTouch', 'locale', 'timezoneId', 'baseURL'] as const).map((k) => [k, (testInfo.project.use as Record<string, unknown>)[k]]).filter(([, v]) => v !== undefined)));
        const page = await context.newPage();
        const td = theoDoi(page);
        try {
          await dangNhapGiaoDien(page, t.tenDangNhap);
          await choTrang(page);
          const nguoiDung = (await page.locator('.bo-cuc-nguoi-dung').innerText()).replace(/\s+/g, ' ');
          g.quanSat('dauTrang', nguoiDung);
          g.quanSat('trangDau', new URL(page.url()).hash);
          g.ghi('Đầu trang hiện đúng họ tên người đăng nhập', nguoiDung.includes(t.hoTen), nguoiDung);
          g.ghi(`Đầu trang hiện tên vai trò "${info.ten}"`, nguoiDung.includes(info.ten) || (await page.locator('.bo-cuc-nguoi-dung [title]').evaluateAll((els, x) => els.some((e) => (e.getAttribute('title') ?? '').includes(x)), info.ten)), nguoiDung);
          g.ghi('Không có lỗi chạy trang sau đăng nhập', td.loiTrang.length === 0, td.loiTrang.join(' | '));
          g.ghi('Không có lỗi máy chủ (5xx) sau đăng nhập', td.loiMayChu.length === 0, td.loiMayChu.join(' | '));
          if (dienThoai) g.ghi('Trang đầu không tràn ngang trên điện thoại', (await tranNgang(page)) <= 1, `${await tranNgang(page)} px`);
          // Ảnh trang đầu chỉ chụp cho tài khoản đại diện (đủ để đối chiếu, báo cáo không quá nặng); lỗi thì chụp mọi tài khoản.
          if (t.tenDangNhap === tk.tenDangNhap || g.ketQua.dong.some((d) => !d.dat)) await g.chup(page, 'trang-dau');
          // Đăng xuất về đúng màn hình đăng nhập, mã phiên bị xóa khỏi trình duyệt.
          await page.getByRole('button', { name: /Đăng xuất/ }).first().click();
          await expect(page.getByLabel('Tên đăng nhập')).toBeVisible();
          g.ghi('Đăng xuất xóa mã phiên khỏi trình duyệt', (await page.evaluate(() => localStorage.getItem('xaylap368.token'))) === null);
        } catch (e) {
          const anh = await g.chup(page, 'loi-dang-nhap');
          g.ghi('Đăng nhập bằng giao diện thành công', false, String((e as Error).message ?? e).slice(0, 200), anh);
        } finally {
          await context.close();
        }
      }
    });

    test('mọi tài khoản của vai trò: đăng nhập, đúng vai trò, đúng phạm vi dự án, máy chủ chặn đúng quyền', async ({ batDau }, testInfo) => {
      test.skip(testInfo.project.name !== 'may-tinh', 'Phép kiểm qua API, chạy một lần ở khung máy tính.');
      const all = await danhSachDuAnDayDu();
      for (const t of taiKhoanCua(vaiTro)) {
        const g = batDau(vaiTro, t.tenDangNhap, 'phan-quyen-may-chu');
        const { token, toi } = await dangNhapApi(t.tenDangNhap);
        g.ghi('Đăng nhập qua API thành công', Boolean(token));
        g.ghi(`GET /api/toi có vai trò ${vaiTro}`, toi.vaiTro.some((r) => r.vaiTro === vaiTro), toi.vaiTro.map((r) => r.vaiTro).join(', '));
        g.bang('Cờ tài khoản ngoài đúng với bộ dữ liệu', toi.taiKhoanNgoai, t.taiKhoanNgoai);
        g.bang('Gán toàn công ty hay theo dự án đúng với bộ dữ liệu', laToanCongTy(toi), t.toanCongTy);

        // Phạm vi dự án: toàn công ty thấy mọi dự án; gán theo dự án chỉ thấy đúng các dự án được giao.
        const mine = await duAnCua(token);
        const codes = mine.map((p) => p.code).sort();
        g.quanSat('duAnThayDuoc', codes);
        if (t.toanCongTy) {
          // Vai trò toàn công ty có quyền DU_AN_XEM thì thấy mọi dự án; vai trò không có quyền đó (nhân sự, kế hoạch – đấu thầu,
          // trạm trộn...) thì không thấy dự án nào.
          const xemDuAn = toi.vaiTro.some((r) => r.duAnId === null && r.quyen.includes('DU_AN_XEM'));
          g.bang(xemDuAn ? 'Gán toàn công ty, có quyền xem dự án: thấy đủ mọi dự án' : 'Gán toàn công ty, không có quyền xem dự án: không thấy dự án nào', codes.length, xemDuAn ? all.length : 0);
        } else {
          // Dự án được giao theo máy chủ (vai trò gán ở dự án, kể cả gán theo khu vực đã mở thành từng dự án). Bộ nạp
          // dữ liệu giả lập có thể giao thêm người hiện trường cho dự án đã đóng, nên lấy theo máy chủ làm chuẩn.
          const assigned = [...new Set(toi.vaiTro.map((r) => all.find((p) => p.id === r.duAnId)?.code).filter((c): c is string => Boolean(c)))].sort();
          g.bang('Gán theo dự án: thấy đúng và chỉ các dự án được giao', codes, assigned);
          const missing = t.duAn.filter((c) => !assigned.includes(c));
          g.ghi('Các dự án ghi trong bộ dữ liệu giả lập đều được giao', missing.length === 0, missing.join(', '));
          const extra = assigned.filter((c) => !t.duAn.includes(c));
          if (extra.length) g.quanSat('duAnGiaoThemKhiNap', extra);
        }

        // Đường gọi không gắn dự án.
        for (const p of PHEP_THU_CONG_TY) {
          const expected = t.taiKhoanNgoai && p.chanTaiKhoanNgoai ? false : p.duocPhep(toi);
          const { status } = await goiApi(token, p.path);
          g.ghi(`${p.ten}: ${expected ? 'được phép (200)' : 'bị chặn (403)'}`, expected ? status === 200 : status === 403, `GET ${p.path} → ${status}`);
        }
        // Đường gọi theo dự án: thử trên tối đa hai dự án được giao.
        for (const project of mine.slice(0, 2)) {
          for (const p of PHEP_THU_DU_AN) {
            const expected = p.duocPhep(toi, project.id);
            const { status } = await goiApi(token, p.path.replace('{id}', project.id));
            g.ghi(`${p.ten} ở ${project.code}: ${expected ? 'được phép (200)' : 'bị chặn (403)'}`, expected ? status === 200 : status === 403, `→ ${status}`);
          }
        }
        // Chặn chéo dự án: dự án không được giao thì không đọc được, kể cả biết mã.
        const other = all.find((p) => !mine.some((m) => m.id === p.id));
        if (other) {
          const detail = await goiApi(token, `/du-an/${other.id}`);
          g.ghi(`Không đọc được dự án không được giao (${other.code})`, detail.status === 403 || detail.status === 404, `GET /du-an/:id → ${detail.status}`);
          for (const p of PHEP_THU_DU_AN) {
            const { status } = await goiApi(token, p.path.replace('{id}', other.id));
            g.ghi(`${p.ten} của dự án không được giao (${other.code}) bị chặn`, status === 403 || status === 404, `→ ${status}`);
          }
        }
      }
    });

    test('menu đúng quyền', async ({ browser, batDau }, testInfo) => {
      const dienThoai = testInfo.project.name === 'dien-thoai';
      const g = batDau(vaiTro, tk.tenDangNhap, 'menu');
      const context = await nguCanhDaDangNhap(browser, tk.tenDangNhap, testInfo.project.use as Record<string, unknown>);
      const page = await context.newPage();
      await page.goto('/');
      await choTrang(page);
      const menu = await docMenu(page, dienThoai);
      const labels = menu.map((m) => m.nhan);
      const bar = dienThoai ? await thanhDuoi(page) : undefined;
      g.quanSat('menu', labels);
      if (bar) g.quanSat('thanhDuoi', bar);
      ghiQuanSat(`menu-${vaiTro}-${testInfo.project.name}.json`, { vaiTro, taiKhoan: tk.tenDangNhap, menu: labels, ...(bar ? { thanhDuoi: bar } : {}) });

      g.ghi('Menu có ít nhất một chức năng', labels.length > 0);
      g.ghi('Menu không có mục trùng tên', new Set(labels).size === labels.length, labels.filter((l, i) => labels.indexOf(l) !== i).join(', '));
      if (ngoai) {
        const leaked = labels.filter((l) => MUC_NOI_BO.includes(l));
        g.ghi('Tài khoản ngoài không thấy chức năng nội bộ', leaked.length === 0, leaked.join(', '));
      }
      if (vaiTro !== 'NHA_CUNG_CAP') {
        const wrong = labels.filter((l) => MUC_CHI_NHA_CUNG_CAP.includes(l));
        g.ghi('Không thấy mục chỉ dành cho nhà cung cấp', wrong.length === 0, wrong.join(', '));
      }
      const ky = KY_VONG[vaiTro];
      if (!ky) g.ghi('Có bảng menu kỳ vọng đã duyệt cho vai trò', false, 'Chưa có trong tests/e2e/ky-vong/menu.json — chạy scripts/e2e-cap-nhat-ky-vong.mjs rồi duyệt lại.');
      else {
        const thieu = ky.menu.filter((l) => !labels.includes(l));
        const thua = labels.filter((l) => !ky.menu.includes(l));
        g.ghi('Menu khớp bảng kỳ vọng đã duyệt', thieu.length === 0 && thua.length === 0, `${thieu.length ? `thiếu: ${thieu.join(', ')}` : ''}${thieu.length && thua.length ? '; ' : ''}${thua.length ? `thừa: ${thua.join(', ')}` : ''}`);
        if (bar && ky.thanhDuoi) g.bang('Thanh dưới điện thoại khớp bảng kỳ vọng', bar, ky.thanhDuoi);
      }
      await g.chup(page, 'menu');
      await context.close();
    });

    // KT-VT-6 (issue #53): cả hai khung mở MỌI trang trong menu (trước điện thoại chỉ mở 6 trang đầu); khung máy tính mở thêm
    // từng thẻ (tab) trong mỗi trang. Lệnh gọi bị từ chối 403 khi tải trang được ghi ở phần quan sát để đối chiếu quyền.
    test('mở từng trang và từng thẻ trong menu: không lỗi, không thiếu quyền, nút có tên', async ({ browser, batDau }, testInfo) => {
      test.setTimeout(30 * 60_000);
      const dienThoai = testInfo.project.name === 'dien-thoai';
      const g = batDau(vaiTro, tk.tenDangNhap, 'trang-trong-menu');
      const context = await nguCanhDaDangNhap(browser, tk.tenDangNhap, testInfo.project.use as Record<string, unknown>);
      const page = await context.newPage();
      const td = theoDoi(page);
      await page.goto('/');
      await choTrang(page);
      let menu: MucMenu[] = (await docMenu(page, dienThoai)).filter((m) => !m.sapCo && m.href);
      if (dienThoai) {
        const bar = await thanhDuoi(page);
        menu = [...menu.filter((m) => bar.includes(m.nhan)), ...menu.filter((m) => !bar.includes(m.nhan))];
      }
      const daMo: { nhan: string; trang: string; tranNgang?: number; tuChoi403?: string[]; goiYThieuQuyenThaoTac?: string[] }[] = [];
      /** Kiểm trang đang hiện; trả danh sách lỗi. */
      const kiemTrang = async (): Promise<{ loi: string[]; over: number; thaoTac: string[] }> => {
        const loi: string[] = [];
        if (td.loiTrang.length) loi.push(`lỗi chạy trang: ${td.loiTrang.join(' | ')}`);
        if (td.loiMayChu.length) loi.push(`lỗi máy chủ: ${td.loiMayChu.join(' | ')}`);
        const thieuQuyen = await cauThieuQuyen(page);
        if (thieuQuyen.chanXem) loi.push(`trang báo "${thieuQuyen.chanXem}"`);
        const khongTen = await nutKhongTen(page);
        if (khongTen.length) loi.push(`nút không có tên: ${khongTen.join(', ')}`);
        const over = dienThoai ? await tranNgang(page) : 0;
        if (over > 1) loi.push(`tràn ngang ${over} px`);
        return { loi, over, thaoTac: thieuQuyen.thaoTac };
      };
      let soThe = 0;
      for (const item of menu) {
        td.reset();
        await page.goto(`${BASE_URL}/${item.href}`);
        await choTrang(page);
        const hash = new URL(page.url()).hash;
        const { loi, over, thaoTac } = await kiemTrang();
        daMo.push({ nhan: item.nhan, trang: hash, ...(dienThoai ? { tranNgang: over } : {}), ...(td.biTuChoi.length ? { tuChoi403: [...td.biTuChoi] } : {}), ...(thaoTac.length ? { goiYThieuQuyenThaoTac: thaoTac } : {}) });
        const anh = loi.length ? await g.chup(page, `loi-${item.nhan}`) : undefined;
        g.ghi(`Trang "${item.nhan}" mở được, không lỗi`, loi.length === 0, loi.join('; ') || undefined, anh);
        if (dienThoai) continue;
        // Từng thẻ của trang (khung máy tính).
        for (const the of await docThe(page)) {
          td.reset();
          await moHash(page, the.href);
          soThe += 1;
          const r = await kiemTrang();
          daMo.push({ nhan: `${item.nhan} › ${the.nhan}`, trang: the.href, ...(td.biTuChoi.length ? { tuChoi403: [...td.biTuChoi] } : {}), ...(r.thaoTac.length ? { goiYThieuQuyenThaoTac: r.thaoTac } : {}) });
          const anhThe = r.loi.length ? await g.chup(page, `loi-${item.nhan}-${the.nhan}`) : undefined;
          g.ghi(`Thẻ "${item.nhan} › ${the.nhan}" mở được, không lỗi`, r.loi.length === 0, r.loi.join('; ') || undefined, anhThe);
        }
      }
      g.quanSat('trangDaMo', daMo);
      g.quanSat('soTrang', menu.length);
      if (!dienThoai) g.quanSat('soThe', soThe);
      await context.close();
    });

    test('chuyển dự án, việc làm nhanh và số liệu khớp máy chủ', async ({ browser, batDau }, testInfo) => {
      test.setTimeout(4 * 60_000);
      const g = batDau(vaiTro, tk.tenDangNhap, 'du-an-so-lieu');
      const { token, toi } = await dangNhapApi(tk.tenDangNhap);
      const mine = await duAnCua(token);
      const context = await nguCanhDaDangNhap(browser, tk.tenDangNhap, testInfo.project.use as Record<string, unknown>);
      const page = await context.newPage();
      const td = theoDoi(page);
      await page.goto('/');
      await choTrang(page);

      // Ô chọn dự án liệt kê đúng các dự án máy chủ trả cho người này.
      const select = page.locator('label.bo-cuc-chon-du-an select');
      const values = (await select.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))).filter(Boolean);
      g.quanSat('soDuAnTrongO', values.length);
      g.bang('Ô chọn dự án có đúng số dự án máy chủ trả', values.length, mine.length);
      g.ghi('Ô chọn dự án chỉ có dự án người này được xem', values.every((v) => mine.some((p) => p.id === v)));

      // Đổi dự án: trang chuyển sang dự án vừa chọn, hiện mã dự án; chọn lại dự án đầu thì quay về.
      for (const id of values.slice(0, 2).reverse()) {
        const project = mine.find((p) => p.id === id)!;
        td.reset();
        await select.selectOption(id);
        await choTrang(page);
        const hash = new URL(page.url()).hash;
        const pageText = await page.locator('main').innerText();
        g.ghi(`Chọn ${project.code}: trang chuyển sang dự án đó`, hash.includes(id) || (hash.includes('hom-nay') && (await select.inputValue()) === id), hash);
        g.ghi(`Chọn ${project.code}: nội dung hiện đúng dự án`, pageText.includes(project.code) || pageText.includes(project.name) || hash.includes('hom-nay'), pageText.slice(0, 100));
        g.ghi(`Chọn ${project.code}: không lỗi chạy trang, không lỗi máy chủ`, td.loiTrang.length + td.loiMayChu.length === 0, [...td.loiTrang, ...td.loiMayChu].join(' | '));
      }

      // Việc làm nhanh theo dự án đang chọn: chỉ hiện việc người này có quyền ở dự án đó.
      const current = (await select.inputValue()) || null;
      const quick = page.getByRole('button', { name: 'Mở việc làm nhanh' });
      if (current && !ngoai && (await quick.count()) > 0) {
        await quick.click();
        const actions = await page.locator('[role="group"][aria-label="Việc làm nhanh"] a').evaluateAll((as) => as.map((a) => a.getAttribute('aria-label') ?? a.textContent ?? ''));
        g.quanSat('viecLamNhanh', actions);
        const has = (s: string) => actions.some((a) => a.includes(s));
        g.bang('Việc làm nhanh "Lập nhật ký" đúng quyền NHAT_KY_LAP ở dự án', has('nhật ký'), coTaiDuAn(toi, 'NHAT_KY_LAP', current));
        g.bang('Việc làm nhanh "Yêu cầu nghiệm thu" đúng quyền NGHIEM_THU_LAP ở dự án', has('Yêu cầu nghiệm thu'), coTaiDuAn(toi, 'NGHIEM_THU_LAP', current));
        g.bang('Việc làm nhanh "Đề xuất vật tư" đúng quyền VAT_TU_DE_XUAT ở dự án', has('Đề xuất vật tư'), coTaiDuAn(toi, 'VAT_TU_DE_XUAT', current));
        await quick.click();
      }

      // Mở thẳng địa chỉ của dự án không được giao: không hiện dữ liệu dự án đó.
      const all = await danhSachDuAnDayDu();
      const other = all.find((p) => !mine.some((m) => m.id === p.id));
      if (other) {
        await page.goto(`${BASE_URL}/#/du-an/${other.id}`);
        await choTrang(page);
        const text = await page.locator('main').innerText();
        g.ghi(`Mở thẳng địa chỉ dự án không được giao (${other.code}): không lộ tên dự án`, !text.includes(other.name), text.slice(0, 120));
      }

      // Số liệu Tổng quan khớp máy chủ (nếu vai trò xem được Tổng quan).
      const overview = await goiApi(token, '/tong-quan');
      if (overview.status === 200 && !ngoai) {
        const o = overview.body as { duAn: unknown[]; tong: { soDuAnKhongCong?: Record<string, number> } };
        await page.goto(`${BASE_URL}/#/tong-quan`);
        await choTrang(page);
        const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
        g.ghi('Tổng quan: số dự án đang theo dõi khớp máy chủ', text.includes(`${o.duAn.length} dự án đang theo dõi`), `máy chủ ${o.duAn.length} dự án`);
        const hidden = o.tong.soDuAnKhongCong?.daThu368 ?? 0;
        if (o.duAn.length > 0 && hidden === o.duAn.length) g.ghi('Tổng quan: không có quyền xem tiền thì ô "Đã thu" ghi "không được xem"', /Đã thu\s*—\s*không được xem/.test(text), text.slice(0, 200));
        else if (hidden === 0) g.ghi('Tổng quan: đủ quyền xem tiền thì ô "Đã thu" có số', !/Đã thu\s*—\s*không được xem/.test(text));
        else g.ghi('Tổng quan: xem tiền một phần thì ghi rõ số dự án đã cộng', text.includes(`Đã cộng ${o.duAn.length - hidden}/${o.duAn.length} dự án`), text.slice(0, 200));
        await g.chup(page, 'tong-quan');
      }
      // KT-VT-6: bốn ô chỉ số trang Hôm nay khớp máy chủ (theo dự án đang chọn); bấm ô Quá hạn / Đến hạn hôm nay thì danh sách
      // lọc đúng số việc máy chủ đếm.
      await page.goto(`${BASE_URL}/#/hom-nay`);
      await choTrang(page);
      const duAnHomNay = (await select.count()) ? (await select.inputValue()) || null : null;
      const today = await goiApi(token, `/hom-nay${duAnHomNay ? `?duAnId=${encodeURIComponent(duAnHomNay)}` : ''}`);
      if (today.status === 200 && (await page.locator('main [aria-label^="Quá hạn: "]').count()) > 0) {
        const kpi = (today.body as { kpi: { quaHan: number; denHanHomNay: number; choToiXuLy: number; nhacHanChuaDoc: number } }).kpi;
        const nhan = await page.locator('main [aria-label*=": "]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
        const so = (ten: string) => {
          const m = nhan.map((x) => x.match(new RegExp(`^${ten}: (\\d+)\\.`))).find(Boolean);
          return m ? Number(m[1]) : null;
        };
        g.quanSat('homNay', { mayChu: kpi, manHinh: { quaHan: so('Quá hạn'), denHanHomNay: so('Đến hạn hôm nay'), choToiXuLy: so('Chờ tôi xử lý'), nhacHanChuaDoc: so('Nhắc hạn chưa đọc') } });
        g.bang('Hôm nay: ô "Quá hạn" khớp máy chủ', so('Quá hạn'), kpi.quaHan);
        g.bang('Hôm nay: ô "Đến hạn hôm nay" khớp máy chủ', so('Đến hạn hôm nay'), kpi.denHanHomNay);
        g.bang('Hôm nay: ô "Chờ tôi xử lý" khớp máy chủ', so('Chờ tôi xử lý'), kpi.choToiXuLy);
        g.bang('Hôm nay: ô "Nhắc hạn chưa đọc" khớp máy chủ', so('Nhắc hạn chưa đọc'), kpi.nhacHanChuaDoc);
        for (const [ten, n] of [['Quá hạn', kpi.quaHan], ['Đến hạn hôm nay', kpi.denHanHomNay]] as const) {
          if (n <= 0) continue;
          await page.locator(`main [aria-label^="${ten}: "]`).first().click();
          const status = (await page.locator('main [role="status"]', { hasText: 'Đang lọc' }).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
          const m = status.match(/\((\d+) việc\)/);
          g.bang(`Hôm nay: bấm ô "${ten}" thì danh sách còn đúng ${n} việc`, m ? Number(m[1]) : null, n);
        }
      }

      // Số "Chờ tôi duyệt" ở menu khớp máy chủ.
      const inbox = await goiApi(token, '/cho-toi-duyet');
      if (inbox.status === 200) {
        const tong = (inbox.body as { tong?: number }).tong ?? 0;
        await page.goto(`${BASE_URL}/#/hom-nay`);
        await choTrang(page);
        if (testInfo.project.name === 'may-tinh') {
          const all2 = page.locator('aside button.bo-cuc-menu-nut');
          if ((await all2.count()) > 0 && (await all2.getAttribute('aria-pressed')) !== 'true') await all2.click();
          const badge = page.locator('nav[aria-label="Chức năng chính"] a', { hasText: 'Chờ tôi duyệt' }).locator('.bo-cuc-menu-so');
          const shown = (await badge.count()) ? Number((await badge.innerText()).replace('+', '')) : 0;
          g.ghi('Số "Chờ tôi duyệt" ở menu khớp máy chủ', shown === Math.min(tong, 99) || (tong > 99 && shown === 99) || (await page.locator('nav[aria-label="Chức năng chính"] a', { hasText: 'Chờ tôi duyệt' }).count()) === 0, `menu ${shown}, máy chủ ${tong}`);
        }
      }
      g.quanSat('toi', { vaiTro: toi.vaiTro.map((r) => ({ vaiTro: r.vaiTro, duAn: r.duAnId ? mine.find((p) => p.id === r.duAnId)?.code ?? r.duAnId : 'toàn công ty' })), soQuyen: [...new Set(toi.vaiTro.flatMap((r) => r.quyen))].length });
      await context.close();
    });
  });
}
