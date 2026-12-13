// Quét thư mục báo cáo kiểm thử vai trò, bảo đảm không có mật khẩu (E2E_MAT_KHAU) lọt vào tệp nào.
// Thấy là xóa tệp đó và thoát mã 1 để GitHub Actions báo lỗi. Không in mật khẩu ra.
// Dùng: E2E_MAT_KHAU=... node scripts/e2e-quet-mat-khau.mjs [thư mục]   (mặc định bao-cao-e2e)
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const secret = process.env.E2E_MAT_KHAU;
const root = process.argv[2] ?? 'bao-cao-e2e';
if (!secret) {
  console.error('Thiếu E2E_MAT_KHAU: không quét được.');
  process.exit(1);
}
const needles = [Buffer.from(secret, 'utf8'), Buffer.from(secret, 'utf16le'), Buffer.from(Buffer.from(secret).toString('base64'))];
let files = 0;
const found = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else {
      files++;
      const buf = readFileSync(p);
      if (needles.some((n) => buf.includes(n))) found.push(p);
    }
  }
}
try {
  walk(root);
} catch (e) {
  console.error(`Không đọc được thư mục ${root}: ${e.message}`);
  process.exit(1);
}
if (found.length) {
  for (const p of found) rmSync(p, { force: true });
  console.error(`Phát hiện mật khẩu trong ${found.length} tệp báo cáo; đã xóa các tệp đó: ${found.join(', ')}`);
  process.exit(1);
}
console.log(`Đã quét ${files} tệp trong ${root}: không có mật khẩu.`);
