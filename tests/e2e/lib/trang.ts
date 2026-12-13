// Các phép kiểm trên một trang của giao diện: lỗi chạy trang, lỗi máy chủ, tràn ngang, nút không có tên, menu.
import type { Page, Response } from '@playwright/test';

export interface TheoDoi {
  loiTrang: string[];
  loiMayChu: string[];
  /** Đường gọi API bị từ chối 403 khi đang ở trang (để đối chiếu: trang trong menu không được vướng quyền). */
  biTuChoi: string[];
  reset(): void;
}

/** Theo dõi lỗi chạy trang (JS) và phản hồi 5xx/403 của API suốt thời gian dùng trang. */
export function theoDoi(page: Page): TheoDoi {
  const t: TheoDoi = {
    loiTrang: [],
    loiMayChu: [],
    biTuChoi: [],
    reset() {
      this.loiTrang.length = 0;
      this.loiMayChu.length = 0;
      this.biTuChoi.length = 0;
    },
  };
  page.on('pageerror', (e) => t.loiTrang.push(e.message.slice(0, 200)));
  page.on('response', (r: Response) => {
    const url = r.url();
    if (!url.includes('/api/')) return;
    const path = new URL(url).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id');
    if (r.status() >= 500) t.loiMayChu.push(`${r.request().method()} ${path} → ${r.status()}`);
    else if (r.status() === 403) t.biTuChoi.push(`${r.request().method()} ${path}`);
  });
  return t;
}

/** Chờ trang ổn định: tải xong, hết khung chờ (skeleton) hoặc quá thời gian. */
export async function choTrang(page: Page, ms = 12_000): Promise<void> {
  await page.waitForLoadState('load');
  await page
    .waitForFunction(() => document.querySelector('main') !== null && document.querySelector('main [aria-busy="true"], main .ui-khung-tai, main .ui-khung-cho') === null, null, { timeout: ms })
    .catch(() => undefined);
  await page.waitForTimeout(600);
}

/** Số điểm ảnh trang rộng hơn khung nhìn (0 là không tràn). */
export async function tranNgang(page: Page): Promise<number> {
  return page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
}

/** Nút, đường dẫn đang hiện mà không có tên đọc được (trình đọc màn hình không đọc được, người dùng không biết bấm gì). */
export async function nutKhongTen(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement | SVGElement>('button, a[href], [role="button"]'))) {
      // Chỉ xét phần người dùng đang thấy (trang ẩn được giữ lại, khung đóng, ngăn menu đóng thì bỏ qua).
      const visible = typeof (el as HTMLElement).checkVisibility === 'function' ? (el as HTMLElement).checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : el.getBoundingClientRect().width > 0;
      if (!visible || el.closest('[hidden], details:not([open]) > :not(summary), dialog:not([open]), [aria-hidden="true"]')) continue;
      const labelledBy = el.getAttribute('aria-labelledby');
      const name = (
        el.getAttribute('aria-label') ||
        (labelledBy ? labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '') ||
        el.getAttribute('title') ||
        el.textContent ||
        el.querySelector('img')?.getAttribute('alt') ||
        el.querySelector('svg[aria-label]')?.getAttribute('aria-label') ||
        ''
      ).trim();
      if (!name) {
        const cls = typeof el.className === 'string' ? el.className : el.getAttribute('class') ?? '';
        out.push(`${el.tagName.toLowerCase()}.${cls.slice(0, 40)} trong ${el.parentElement?.tagName.toLowerCase() ?? '?'}`);
      }
    }
    return out.slice(0, 10);
  });
}

/**
 * Câu báo bị chặn XEM trên trang (trang có trong menu thì không được có câu này ở nội dung chính). Câu báo thiếu quyền cho
 * một thao tác trong trang (ví dụ "không có quyền lập buổi họp…") là gợi ý bình thường, trả ở `thaoTac`, không tính là lỗi.
 */
export async function cauThieuQuyen(page: Page): Promise<{ chanXem: string | null; thaoTac: string[] }> {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    if (!main) return { chanXem: null, thaoTac: [] };
    const all = main.innerText.match(/Bạn không có quyền[^\n.]{0,140}/g) ?? [];
    const chan = all.find((m) => /^Bạn không có quyền (xem|thực hiện thao tác này|dùng|truy cập|mở)/.test(m)) ?? null;
    return { chanXem: chan, thaoTac: all.filter((m) => m !== chan).slice(0, 5) };
  });
}

export interface MucMenu {
  nhan: string;
  href: string | null;
  sapCo: boolean;
}

/**
 * Đọc toàn bộ menu chức năng (bấm "Tất cả chức năng" nếu đang chỉ hiện "Việc của bạn").
 * Điện thoại: mở ngăn menu bằng nút "Thêm" ở thanh dưới, đọc xong thì đóng lại.
 */
export async function docMenu(page: Page, dienThoai: boolean): Promise<MucMenu[]> {
  if (dienThoai) {
    await page.locator('nav[aria-label="Chức năng chính trên điện thoại"] button', { hasText: 'Thêm' }).click();
    await page.locator('aside.bo-cuc-menu-mo').waitFor({ timeout: 5_000 });
  }
  const all = page.locator('aside button.bo-cuc-menu-nut');
  if ((await all.count()) > 0 && (await all.getAttribute('aria-pressed')) !== 'true') await all.click();
  const items = await page.evaluate(() =>
    Array.from(document.querySelectorAll('nav[aria-label="Chức năng chính"] li')).map((li) => {
      const a = li.querySelector('a.bo-cuc-menu-muc');
      const label = li.querySelector('.bo-cuc-menu-chu')?.textContent?.trim() ?? '';
      return { nhan: label, href: a ? a.getAttribute('href') : null, sapCo: li.querySelector('.bo-cuc-menu-sap-co') !== null };
    }),
  );
  if (dienThoai) await page.getByRole('button', { name: 'Đóng menu' }).click();
  return items;
}

/** Nhãn các mục ở thanh dưới của điện thoại (không gồm nút "Thêm"). */
export async function thanhDuoi(page: Page): Promise<string[]> {
  return page.locator('nav[aria-label="Chức năng chính trên điện thoại"] a span').allInnerTexts();
}

/** Thẻ (tab) trong nội dung chính của trang đang mở: nhãn và địa chỉ, bỏ thẻ đang chọn. KT-VT-6: mở từng thẻ để kiểm. */
export async function docThe(page: Page): Promise<{ nhan: string; href: string }[]> {
  return page.evaluate(() => {
    const seen = new Set<string>();
    const out: { nhan: string; href: string }[] = [];
    for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('main nav.ui-the-chon a[href]'))) {
      const href = a.getAttribute('href') ?? '';
      if (!href.startsWith('#/') || a.getAttribute('aria-current') === 'page' || seen.has(href)) continue;
      seen.add(href);
      out.push({ nhan: (a.textContent ?? '').trim(), href });
    }
    return out;
  });
}

/** Đổi địa chỉ trong trang (không tải lại toàn trang) rồi chờ trang ổn định. Nhanh hơn page.goto cho từng thẻ. */
export async function moHash(page: Page, hash: string, ms = 10_000): Promise<void> {
  await page.evaluate((h) => {
    window.location.hash = h.replace(/^#/, '');
  }, hash);
  await choTrang(page, ms);
}
