// Đăng nhập cho bộ kiểm thử vai trò. Mật khẩu chỉ lấy từ biến môi trường E2E_MAT_KHAU:
// - không ghi vào kho, không in ra nhật ký, không đưa vào báo cáo;
// - gọi máy chủ bằng fetch của Node (không đi qua trình ghi bước của Playwright);
// - ô mật khẩu trên giao diện được điền bằng evaluate để tên bước trong báo cáo không chứa giá trị.
// Sau khi chạy, scripts/e2e-quet-mat-khau.mjs quét toàn bộ thư mục báo cáo; thấy mật khẩu là báo lỗi.
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

export const BASE_URL = (process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173').replace(/\/$/, '');
export const TOKEN_KEY = 'xaylap368.token';
const ONBOARDING_KEY = 'xaylap368.huong-dan';

export function matKhau(): string {
  const value = process.env.E2E_MAT_KHAU;
  if (!value) {
    throw new Error('Thiếu biến môi trường E2E_MAT_KHAU (mật khẩu của tài khoản giả lập trên môi trường kiểm thử). Không ghi mật khẩu vào mã nguồn.');
  }
  return value;
}

export interface VaiTroGan {
  vaiTro: string;
  duAnId: string | null;
  quyen: string[];
}

export interface Toi {
  id: string;
  tenDangNhap: string;
  hoTen: string;
  vaiTro: VaiTroGan[];
  quyenCapRieng: { quyen?: string; permission?: string; duAnId?: string; projectId?: string }[];
  taiKhoanNgoai: boolean;
}

export interface Phien {
  token: string;
  toi: Toi;
}

/** Gọi API của môi trường kiểm thử bằng mã phiên. Trả mã trạng thái và thân (JSON nếu đọc được). */
export async function goiApi(token: string | null, path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${BASE_URL}/api${path}`, {
    method: init.method ?? 'GET',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // giữ nguyên chữ
  }
  return { status: res.status, body };
}

const cache = new Map<string, Promise<Phien>>();

/** Đăng nhập qua API (không qua giao diện), lấy mã phiên và thông tin quyền từ GET /api/toi. Mỗi tài khoản một lần mỗi tiến trình. */
export function dangNhapApi(tenDangNhap: string): Promise<Phien> {
  let p = cache.get(tenDangNhap);
  if (!p) {
    p = (async () => {
      const res = await fetch(`${BASE_URL}/api/dang-nhap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenDangNhap, matKhau: matKhau() }),
      });
      if (res.status !== 200) throw new Error(`Đăng nhập ${tenDangNhap} không thành công: HTTP ${res.status}.`);
      const data = (await res.json()) as { token?: string; canMaHaiLop?: boolean };
      if (!data.token) throw new Error(`Đăng nhập ${tenDangNhap} không trả mã phiên (có thể đang bật hai lớp).`);
      const toi = await goiApi(data.token, '/toi');
      if (toi.status !== 200) throw new Error(`GET /api/toi của ${tenDangNhap} trả HTTP ${toi.status}.`);
      return { token: data.token, toi: toi.body as Toi };
    })();
    cache.set(tenDangNhap, p);
    p.catch(() => cache.delete(tenDangNhap));
  }
  return p;
}

/** Mở ngữ cảnh trình duyệt đã đăng nhập sẵn (đặt mã phiên vào localStorage, bỏ qua lớp hướng dẫn lần đầu). */
/** Khóa lưu dự án đang làm của giao diện (AppShell). Đặt trước khi mở trang để vào thẳng dự án cần thử. */
export const DU_AN_DANG_LAM_KEY = 'xaylap368.du-an-dang-lam';

export async function nguCanhDaDangNhap(browser: Browser, tenDangNhap: string, use: Record<string, unknown> = {}, duAnDangLam?: string): Promise<BrowserContext> {
  const { token } = await dangNhapApi(tenDangNhap);
  // Chỉ lấy các tùy chọn khung nhìn của dự án Playwright đang chạy (máy tính hoặc điện thoại).
  const keys = ['viewport', 'userAgent', 'deviceScaleFactor', 'isMobile', 'hasTouch', 'locale', 'timezoneId', 'baseURL'] as const;
  const options = Object.fromEntries(keys.filter((k) => use[k] !== undefined).map((k) => [k, use[k]]));
  const context = await browser.newContext({
    ...options,
    storageState: {
      cookies: [],
      origins: [{ origin: BASE_URL, localStorage: [{ name: TOKEN_KEY, value: token }, { name: ONBOARDING_KEY, value: 'xong' }, ...(duAnDangLam ? [{ name: DU_AN_DANG_LAM_KEY, value: duAnDangLam }] : [])] }],
    },
  });
  return context;
}

/** Đăng nhập bằng biểu mẫu trên giao diện, như người dùng thật. */
export async function dangNhapGiaoDien(page: Page, tenDangNhap: string): Promise<void> {
  await page.addInitScript((key) => {
    try {
      localStorage.setItem(key, 'xong');
    } catch {
      // trình duyệt chặn bộ nhớ: lớp hướng dẫn sẽ hiện, phép kiểm vẫn chạy
    }
  }, ONBOARDING_KEY);
  await page.goto('/');
  await page.getByLabel('Tên đăng nhập').fill(tenDangNhap);
  const password = page.getByLabel('Mật khẩu');
  await password.evaluate((el, value) => {
    const input = el as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, matKhau());
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.locator('.bo-cuc-nguoi-dung')).toBeVisible({ timeout: 20_000 });
}
