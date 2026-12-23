import react from '@vitejs/plugin-react';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Bài kiểm thử nằm ở thư mục tests/ (xem README). Hai nhóm:
// - server: NestJS, cần SWC để giữ metadata decorator cho dependency injection;
// - web: React, chạy trong jsdom.
// M7-2b: giới hạn mỗi bài 15 giây (mặc định của Vitest là 5 giây). Máy GitHub chậm và chạy nhiều tệp song song nên bài có nhiều
// lượt gọi cơ sở dữ liệu thỉnh thoảng vượt 5 giây dù kết quả đúng. Phải khai ở TỪNG nhóm: giá trị ở cấp gốc không truyền xuống
// các nhóm trong `projects`. Bài nào cần lâu hơn vẫn tự khai giới hạn riêng.
const TEST_TIMEOUT_MS = 15_000;

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [swc.vite({ module: { type: 'es6' } })],
        test: {
          name: 'server',
          testTimeout: TEST_TIMEOUT_MS,
          environment: 'node',
          include: ['tests/server/**/*.test.ts'],
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'web',
          testTimeout: TEST_TIMEOUT_MS,
          environment: 'jsdom',
          include: ['tests/web/**/*.test.{ts,tsx}'],
          setupFiles: ['tests/web/setup.ts'],
        },
      },
    ],
  },
});
