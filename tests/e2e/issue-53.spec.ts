// Issue #53: 34 cặp tài khoản – mục menu GPT đã đối chiếu (ky-vong/cap-issue-53.json), thử ở cả hai khung.
// Với mỗi cặp, trên tối đa hai dự án của tài khoản (đổi dự án rồi thử lại, như cách tái hiện trong issue):
//   - Mục HIỆN trên menu: mở được, không báo bị chặn xem, không lỗi trang/máy chủ, và KHÔNG có lệnh gọi nào bị máy chủ
//     từ chối 403 khi tải trang (chỉ tải dữ liệu đúng quyền).
//   - Mục ẨN: mở thẳng địa chỉ của mục đó vẫn bị chặn (trang báo không có quyền hoặc máy chủ từ chối), tức là ẩn đúng lý do.
//     Mở thẳng mà trang tải trọn không vướng quyền thì là ẩn nhầm.
// Không cấp thêm quyền, không đổi dữ liệu. Dữ liệu giả lập; mật khẩu chỉ từ E2E_MAT_KHAU.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from './lib/ghi-nhan';
import { BASE_URL, dangNhapApi, goiApi, nguCanhDaDangNhap } from './lib/phien';
import { TAI_KHOAN } from './lib/tai-khoan';
import { cauThieuQuyen, choTrang, docMenu, theoDoi } from './lib/trang';

interface Cap {
  taiKhoan: string;
  muc: string[];
}
const CAP: Cap[] = (JSON.parse(readFileSync(fileURLToPath(new URL('./ky-vong/cap-issue-53.json', import.meta.url)), 'utf8')) as { cap: Cap[] }).cap;

/** Địa chỉ của mục (theo app/web/src/layout/menu.ts) để mở thẳng khi mục bị ẩn. */
const DUONG_DAN: Record<string, (duAnId: string | null) => string> = {
  'Công cụ dụng cụ': (id) => (id ? `du-an/${id}/cong-cu` : 'du-an'),
  'Vật tư kho': (id) => (id ? `du-an/${id}/kho` : 'du-an'),
  'Hợp đồng lao động': () => 'nhan-su/hop-dong',
  'Kết nối kế toán': () => 'ke-toan',
  'Bảng lương': () => 'nhan-su/luong',
};
const THEO_DU_AN = new Set(['Công cụ dụng cụ', 'Vật tư kho']);

test.describe('Issue #53: 34 cặp tài khoản – mục menu', () => {
  test('các tổng số khớp bảng trong issue (26 tài khoản, 34 cặp), tài khoản có trong bộ giả lập', async ({ batDau }, testInfo) => {
    test.skip(testInfo.project.name !== 'may-tinh', 'Kiểm một lần.');
    const g = batDau('ISSUE_53', '-', 'cap-issue-53');
    g.bang('Số tài khoản trong bảng', CAP.length, 26);
    g.bang('Số cặp tài khoản – mục', CAP.reduce((n, c) => n + c.muc.length, 0), 34);
    const thieu = CAP.filter((c) => !TAI_KHOAN.some((t) => t.tenDangNhap === c.taiKhoan)).map((c) => c.taiKhoan);
    g.ghi('Mọi tài khoản trong bảng có trong bộ dữ liệu giả lập', thieu.length === 0, thieu.join(', '));
    const khongRo = CAP.flatMap((c) => c.muc).filter((m) => !DUONG_DAN[m]);
    g.ghi('Mọi mục trong bảng đã biết địa chỉ', khongRo.length === 0, khongRo.join(', '));
  });

  for (const cap of CAP) {
    const tk = TAI_KHOAN.find((t) => t.tenDangNhap === cap.taiKhoan);
    test(`${cap.taiKhoan}: ${cap.muc.join(' · ')}`, async ({ browser, batDau }, testInfo) => {
      test.setTimeout(5 * 60_000);
      const dienThoai = testInfo.project.name === 'dien-thoai';
      const g = batDau(tk?.vaiTro ?? 'ISSUE_53', cap.taiKhoan, 'issue-53-cap');
      if (!tk) {
        g.ghi('Tài khoản có trong bộ dữ liệu giả lập', false, cap.taiKhoan);
        return;
      }
      const { token } = await dangNhapApi(tk.tenDangNhap);
      const duAn = (await goiApi(token, '/du-an')).body as { id: string; code: string }[];
      // Thử trên tối đa hai dự án; tài khoản toàn công ty thì dự án đầu và dự án thứ hai trong danh sách.
      const thuTren: ({ id: string; code: string } | null)[] = Array.isArray(duAn) && duAn.length ? duAn.slice(0, 2) : [null];
      const quanSat: Record<string, unknown>[] = [];
      for (const p of thuTren) {
        const context = await nguCanhDaDangNhap(browser, tk.tenDangNhap, testInfo.project.use as Record<string, unknown>, p?.id);
        const page = await context.newPage();
        const td = theoDoi(page);
        await page.goto('/');
        await choTrang(page);
        const menu = await docMenu(page, dienThoai);
        for (const muc of cap.muc) {
          if (!THEO_DU_AN.has(muc) && p !== thuTren[0]) continue; // mục toàn công ty: thử một lần là đủ
          const noi = THEO_DU_AN.has(muc) && p ? ` ở ${p.code}` : '';
          const item = menu.find((m) => m.nhan === muc);
          td.reset();
          if (item?.href) {
            await page.goto(`${BASE_URL}/${item.href}`);
            await choTrang(page);
            const chan = await cauThieuQuyen(page);
            const loi = [
              ...(chan.chanXem ? [`trang báo "${chan.chanXem}"`] : []),
              ...(td.loiTrang.length ? [`lỗi chạy trang: ${td.loiTrang.join(' | ')}`] : []),
              ...(td.loiMayChu.length ? [`lỗi máy chủ: ${td.loiMayChu.join(' | ')}`] : []),
              ...(td.biTuChoi.length ? [`máy chủ từ chối: ${td.biTuChoi.join(', ')}`] : []),
            ];
            quanSat.push({ muc, duAn: p?.code ?? null, hien: true, trang: new URL(page.url()).hash, tuChoi403: [...td.biTuChoi] });
            const anh = await g.chup(page, `${loi.length ? 'loi-' : ''}${muc}${p ? `-${p.code}` : ''}`);
            g.ghi(`"${muc}" hiện trên menu${noi}: mở được, chỉ tải dữ liệu đúng quyền`, loi.length === 0, loi.join('; ') || undefined, anh);
          } else {
            const path = DUONG_DAN[muc]?.(p?.id ?? null) ?? '';
            await page.goto(`${BASE_URL}/#/${path}`);
            await choTrang(page);
            const chan = await cauThieuQuyen(page);
            const hash = new URL(page.url()).hash;
            const biChan = Boolean(chan.chanXem) || td.biTuChoi.length > 0 || !hash.startsWith(`#/${path}`);
            quanSat.push({ muc, duAn: p?.code ?? null, hien: false, moThang: `#/${path}`, trang: hash, chanXem: chan.chanXem, tuChoi403: [...td.biTuChoi] });
            const anh = await g.chup(page, `${biChan ? '' : 'loi-'}an-${muc}${p ? `-${p.code}` : ''}`);
            g.ghi(`"${muc}" ẩn trên menu${noi}: mở thẳng địa chỉ vẫn bị chặn (ẩn đúng lý do)`, biChan, biChan ? undefined : `mở thẳng #/${path} tải trọn trang, không vướng quyền: mục bị ẩn nhầm`, anh);
            g.ghi(`"${muc}" ẩn trên menu${noi}: mở thẳng không gây lỗi trang/máy chủ`, td.loiTrang.length + td.loiMayChu.length === 0, [...td.loiTrang, ...td.loiMayChu].join(' | ') || undefined);
          }
        }
        await context.close();
      }
      g.quanSat('cap', quanSat);
    });
  }
});
