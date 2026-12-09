import { copyFileSync, mkdirSync } from 'node:fs';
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

export default defineConfig({
  plugins: [react(), copyIfcWasm()],
  server: {
    port: 5173,
    host: true,
    // Khi chạy dev, chuyển /api sang máy chủ NestJS.
    proxy: {
      '/api': process.env.API_URL ?? 'http://localhost:3000',
    },
  },
});
