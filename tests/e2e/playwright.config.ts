// Cấu hình Playwright cho bộ kiểm thử vai trò (docs/60 mục 15.15). Chạy:
//   E2E_MAT_KHAU=... npx playwright test -c tests/e2e/playwright.config.ts
// Môi trường kiểm thử phải đang chạy ở E2E_BASE_URL (mặc định http://127.0.0.1:4173), dữ liệu giả lập đã nạp
// bằng SEED_PASSWORD trùng với E2E_MAT_KHAU. Không trỏ vào máy chủ thật.
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Thư mục báo cáo tính từ thư mục đang chạy lệnh (gốc kho); truyền tiếp cho các tiến trình chạy bài.
const OUT = resolve(process.cwd(), process.env.E2E_THU_MUC_BAO_CAO ?? 'bao-cao-e2e');
process.env.E2E_THU_MUC_BAO_CAO = OUT;
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173';

if (/368\.bonben\.us|xaylap368\.vn/.test(BASE_URL) && process.env.E2E_CHO_PHEP_MAY_THAT !== 'co') {
  throw new Error(`E2E_BASE_URL=${BASE_URL} là máy thật. Bộ kiểm thử vai trò chỉ chạy trên môi trường kiểm thử riêng.`);
}

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts$/,
  outputDir: `${OUT}/ket-qua-tho`,
  // KT-VT-6: kiểm môi trường thử trước khi chạy; dọn chứng từ bộ kiểm thử tự tạo sau khi chạy.
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: Number(process.env.E2E_SO_LUONG ?? 2),
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { outputFolder: `${OUT}/html`, open: 'never' }],
    ['json', { outputFile: `${OUT}/ket-qua.json` }],
    ['./bao-cao-vai-tro.ts', { outputDir: OUT }],
  ],
  use: {
    baseURL: BASE_URL,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    // Ảnh chụp khi lỗi. Không ghi trace, không quay video: trace lưu cả tham số các bước (có ô mật khẩu).
    screenshot: 'only-on-failure',
    trace: 'off',
    video: 'off',
    ...(process.env.E2E_CHROME ? { launchOptions: { executablePath: process.env.E2E_CHROME } } : {}),
  },
  projects: [
    { name: 'may-tinh', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'dien-thoai', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, browserName: 'chromium' } },
  ],
});
