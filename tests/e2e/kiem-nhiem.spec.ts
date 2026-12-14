// KT-VT-6 (issue #53): người kiêm nhiệm — vai trò khác nhau ở các dự án khác nhau (data/gia-lap, mục `kiemNhiem`).
// Với mỗi tài khoản và mỗi dự án được giao, ở cả hai khung:
//   1. Máy chủ: đúng vai trò ở đúng dự án; đường gọi tiền của dự án chỉ được phép ở dự án có quyền (không "mượn" quyền dự án kia).
//   2. Hôm nay: thẻ việc theo vai trò ở ĐÚNG dự án đang chọn (kế toán ở A, đội trưởng ở B...), không có lối tắt tài chính ở dự án
//      không có quyền tài chính.
//   3. Việc làm nhanh (điện thoại): chỉ hiện việc có quyền ở dự án đang chọn.
//   4. Mở từng mục menu khi đứng ở dự án đó: không báo bị chặn xem, không lỗi trang/máy chủ.
// Thẻ việc mong đợi ghi thẳng theo nghiệp vụ (ux/role-menu.ts: vai trò → nhóm việc), không suy từ mã giao diện.
import { test } from './lib/ghi-nhan';
import { BASE_URL, dangNhapApi, goiApi, nguCanhDaDangNhap } from './lib/phien';
import { coTaiDuAn } from './lib/quyen';
import { KIEM_NHIEM } from './lib/tai-khoan';
import { cauThieuQuyen, choTrang, docMenu, thanhDuoi, theoDoi } from './lib/trang';

/** Thẻ việc trên Hôm nay theo vai trò ở dự án đang chọn; null là vai trò không có thẻ riêng. */
const THE_VIEC: Record<string, string | null> = {
  KE_TOAN: 'Việc của kế toán',
  DOI_TRUONG: 'Việc của đội trưởng',
  GIAM_DOC_DU_AN: 'Việc của giám đốc',
  CHI_HUY_TRUONG: 'Việc của chỉ huy trưởng',
  CAN_BO_AN_TOAN: null,
  KY_THUAT_HIEN_TRUONG: null,
};
const MOI_THE = Object.values(THE_VIEC).filter((x): x is string => Boolean(x));

test.describe('Người kiêm nhiệm nhiều vai trò ở các dự án khác nhau', () => {
  test('bộ dữ liệu giả lập có tài khoản kiêm nhiệm', async ({ batDau }, testInfo) => {
    test.skip(testInfo.project.name !== 'may-tinh', 'Kiểm một lần.');
    const g = batDau('KIEM_NHIEM', '-', 'kiem-nhiem');
    g.ghi('Có ít nhất ba tài khoản kiêm nhiệm', KIEM_NHIEM.length >= 3, String(KIEM_NHIEM.length));
    g.ghi('Mỗi tài khoản kiêm nhiệm có ít nhất hai vai trò ở hai dự án khác nhau', KIEM_NHIEM.every((k) => new Set(k.vaiTro.map((r) => r.vaiTro)).size >= 2 && new Set(k.vaiTro.flatMap((r) => r.duAn)).size >= 2));
  });

  for (const k of KIEM_NHIEM) {
    test(`${k.tenDangNhap}: ${k.kichBan}`, async ({ browser, batDau }, testInfo) => {
      test.setTimeout(10 * 60_000);
      const dienThoai = testInfo.project.name === 'dien-thoai';
      const { token, toi } = await dangNhapApi(k.tenDangNhap);
      const duAn = (await goiApi(token, '/du-an')).body as { id: string; code: string; name: string }[];
      const g0 = batDau('KIEM_NHIEM', k.tenDangNhap, 'kiem-nhiem-may-chu');
      g0.bang('Thấy đúng các dự án được giao', duAn.map((p) => p.code).sort(), [...new Set(k.vaiTro.flatMap((r) => r.duAn))].sort());
      g0.quanSat('toi', toi.vaiTro.map((r) => ({ vaiTro: r.vaiTro, duAn: duAn.find((p) => p.id === r.duAnId)?.code ?? r.duAnId })));

      for (const r of k.vaiTro) {
        for (const code of r.duAn) {
          const p = duAn.find((x) => x.code === code);
          const g = batDau('KIEM_NHIEM', k.tenDangNhap, `kiem-nhiem-${r.vaiTro}-${code}`);
          if (!p) {
            g.ghi(`Thấy dự án ${code}`, false);
            continue;
          }
          // 1. Máy chủ: vai trò đúng chỗ; quyền tiền theo đúng dự án.
          g.ghi(`Máy chủ gán ${r.vaiTro} ở ${code}`, toi.vaiTro.some((x) => x.vaiTro === r.vaiTro && x.duAnId === p.id));
          const tien = await goiApi(token, `/du-an/${p.id}/dong-tien/du-bao`);
          const duocTien = coTaiDuAn(toi, 'DONG_TIEN_XEM', p.id);
          g.ghi(`Dự báo dòng tiền ở ${code}: ${duocTien ? 'được xem (200)' : 'bị chặn (403)'}`, duocTien ? tien.status === 200 : tien.status === 403, `→ ${tien.status}`);

          const context = await nguCanhDaDangNhap(browser, k.tenDangNhap, testInfo.project.use as Record<string, unknown>, p.id);
          const page = await context.newPage();
          const td = theoDoi(page);
          await page.goto(`${BASE_URL}/#/hom-nay`);
          await choTrang(page);
          const chon = await page.locator('label.bo-cuc-chon-du-an select').inputValue().catch(() => '');
          g.bang(`Ô chọn dự án đang ở ${code}`, chon, p.id);

          // 2. Thẻ việc theo vai trò ở dự án đang chọn.
          const mongDoi = THE_VIEC[r.vaiTro];
          const thay = await page.locator('main h2, main h3').allInnerTexts();
          const theViec = MOI_THE.filter((t) => thay.some((h) => h.trim() === t));
          g.bang(`Hôm nay ở ${code}: thẻ việc đúng vai trò ${r.vaiTro}`, theViec, mongDoi ? [mongDoi] : []);
          if (!duocTien) {
            // Lối tắt tài chính của thẻ việc (RoleToday) và nút làm nhanh Ghi thu / Ghi chi.
            const theTien = page.locator('main section, main article, main div').filter({ has: page.locator('h2', { hasText: /^Việc của / }) });
            const loiTatTien = (await theTien.getByRole('link', { name: /^(Mở dòng tiền|Hóa đơn, dòng tiền|Kỳ thanh toán)$/ }).count()) + (await page.locator('main [aria-label="Nút làm nhanh"] a', { hasText: /^Ghi (thu|chi)$/ }).count());
            g.bang(`Hôm nay ở ${code}: không có lối tắt tài chính (không có quyền tiền ở dự án này)`, loiTatTien, 0);
          }
          g.ghi(`Hôm nay ở ${code}: không lỗi trang/máy chủ`, td.loiTrang.length + td.loiMayChu.length === 0, [...td.loiTrang, ...td.loiMayChu].join(' | ') || undefined);
          await g.chup(page, `hom-nay-${code}`);

          // 3. Việc làm nhanh (điện thoại).
          const quick = page.getByRole('button', { name: 'Mở việc làm nhanh' });
          if (dienThoai && (await quick.count()) > 0) {
            await quick.click();
            const actions = await page.locator('[role="group"][aria-label="Việc làm nhanh"] a').evaluateAll((as) => as.map((a) => a.getAttribute('aria-label') ?? a.textContent ?? ''));
            g.quanSat(`viecLamNhanh-${code}`, actions);
            const has = (s: string) => actions.some((a) => a.includes(s));
            g.bang(`Việc làm nhanh ở ${code}: "Lập nhật ký" đúng quyền`, has('nhật ký'), coTaiDuAn(toi, 'NHAT_KY_LAP', p.id));
            g.bang(`Việc làm nhanh ở ${code}: "Yêu cầu nghiệm thu" đúng quyền`, has('Yêu cầu nghiệm thu'), coTaiDuAn(toi, 'NGHIEM_THU_LAP', p.id));
            g.bang(`Việc làm nhanh ở ${code}: "Đề xuất vật tư" đúng quyền`, has('Đề xuất vật tư'), coTaiDuAn(toi, 'VAT_TU_DE_XUAT', p.id));
            await quick.click();
          }

          // 3b (KT-VT-7, GPT 14/12): thanh dưới điện thoại theo vai trò ở dự án đang chọn.
          if (dienThoai) {
            const bar = await thanhDuoi(page);
            g.quanSat(`thanhDuoi-${code}`, bar);
            if (!duocTien) g.ghi(`Thanh dưới ở ${code}: không có Dòng tiền (không có quyền tiền ở dự án này)`, !bar.includes('Dòng tiền'), bar.join(', '));
            if (r.vaiTro === 'DOI_TRUONG') g.ghi(`Thanh dưới ở ${code}: có Chấm công của đội trưởng`, bar.includes('Chấm công'), bar.join(', '));
          }
          // 3c (KT-VT-7): ô tìm chung — gõ "Lập nhật ký" rồi Enter chỉ mở trang lập khi có quyền lập ở dự án đang chọn.
          if (!dienThoai) {
            const box = page.getByLabel('Tìm dự án').first();
            await box.fill('Lập nhật ký');
            await box.press('Enter');
            await choTrang(page, 5_000);
            const moLap = new URL(page.url()).hash.includes('/nhat-ky/lap');
            g.bang(`Ô tìm ở ${code}: "Lập nhật ký" ${coTaiDuAn(toi, 'NHAT_KY_LAP', p.id) ? 'mở trang lập' : 'không mở trang lập (thiếu quyền)'}`, moLap, coTaiDuAn(toi, 'NHAT_KY_LAP', p.id));
            await page.goto(`${BASE_URL}/#/hom-nay`);
            await choTrang(page);
          }

          // 4. Mở từng mục menu khi đứng ở dự án này.
          const menu = (await docMenu(page, dienThoai)).filter((m) => !m.sapCo && m.href);
          g.quanSat(`menu-${code}`, menu.map((m) => m.nhan));
          for (const item of menu) {
            td.reset();
            await page.goto(`${BASE_URL}/${item.href}`);
            await choTrang(page);
            const chan = await cauThieuQuyen(page);
            const loi = [...(chan.chanXem ? [`trang báo "${chan.chanXem}"`] : []), ...td.loiTrang, ...td.loiMayChu];
            const anh = loi.length ? await g.chup(page, `loi-${item.nhan}-${code}`) : undefined;
            g.ghi(`Ở ${code}, mục "${item.nhan}" mở được, không lỗi`, loi.length === 0, loi.join('; ') || undefined, anh);
          }
          await context.close();
        }
      }
    });
  }
});
