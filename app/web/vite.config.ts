import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const webRoot = dirname(fileURLToPath(import.meta.url));

/** web-ifc.wasm phục vụ tại /web-ifc/ cho bộ xem tải lười. Không đưa vào git. */
function copyIfcWasm() {
  return {
    name: 'copy-web-ifc-wasm',
    buildStart() {
      const from = resolve(webRoot, '../../node_modules/web-ifc/web-ifc.wasm');
      const toDir = resolve(webRoot, 'public/web-ifc');
      mkdirSync(toDir, { recursive: true });
      copyFileSync(from, resolve(toDir, 'web-ifc.wasm'));
    },
  };
}

/** GY-0020b: ghi /phien-ban.json gồm tệp mã và kiểu dáng chính của bản đóng gói, để trang đang mở biết đã có bản mới (src/ux/new-version.ts). */
function versionFile() {
  let content = '';
  return {
    name: 'xl368-phien-ban',
    apply: 'build' as const,
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string) {
        const main = [...html.matchAll(/<(?:script|link rel="stylesheet")[^>]*(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
        content = JSON.stringify({ tep: main });
      },
    },
    writeBundle(options: { dir?: string }) {
      if (options.dir && content) writeFileSync(resolve(options.dir, 'phien-ban.json'), content);
    },
  };
}

export default defineConfig({
  plugins: [react(), copyIfcWasm(), versionFile()],
  resolve: {
    // tsconfig ánh xạ three/web-ifc sang tệp kiểu mỏng để tsc không nạp khai báo khổng lồ.
    // Khi đóng gói phải dùng gói thật, nếu không bộ xem mất hình.
    alias: {
      three: resolve(webRoot, '../../node_modules/three'),
      'web-ifc': resolve(webRoot, '../../node_modules/web-ifc'),
    },
  },
  server: {
    port: 5173,
    host: true,
    // Khi chạy dev, chuyển /api sang máy chủ NestJS.
    proxy: {
      '/api': process.env.API_URL ?? 'http://localhost:3000',
    },
  },
});
