// Cập nhật bảng menu kỳ vọng của bộ kiểm thử vai trò (tests/e2e/ky-vong/menu.json) từ menu quan sát được ở lần chạy gần nhất
// (bao-cao-e2e/quan-sat/menu-<VAI_TRO>-<khung>.json). Chỉ chạy khi menu đổi CÓ CHỦ ĐÍCH; sau đó đọc lại phần thay đổi
// (git diff) và ghi lý do trong commit. Menu máy tính và điện thoại phải giống nhau; khác thì báo, không ghi.
// Dùng: node scripts/e2e-cap-nhat-ky-vong.mjs [thư mục báo cáo] [VAI_TRO ...]
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(process.argv[2] ?? 'bao-cao-e2e', 'quan-sat');
const only = new Set(process.argv.slice(3));
const target = 'tests/e2e/ky-vong/menu.json';
const current = existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) : {};
const seen = {};
for (const f of readdirSync(dir).filter((n) => n.startsWith('menu-') && n.endsWith('.json'))) {
  const o = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const khung = f.endsWith('-dien-thoai.json') ? 'dien-thoai' : 'may-tinh';
  (seen[o.vaiTro] ??= {})[khung] = o;
}
let changed = 0;
let problems = 0;
for (const [vaiTro, v] of Object.entries(seen).sort()) {
  if (only.size && !only.has(vaiTro)) continue;
  const desk = v['may-tinh'];
  const phone = v['dien-thoai'];
  if (desk && phone && JSON.stringify([...desk.menu].sort()) !== JSON.stringify([...phone.menu].sort())) {
    console.error(`${vaiTro}: menu máy tính và điện thoại khác nhau, không ghi. Máy tính: ${desk.menu.join(', ')} / Điện thoại: ${phone.menu.join(', ')}`);
    problems++;
    continue;
  }
  const next = { taiKhoan: (desk ?? phone).taiKhoan, menu: (desk ?? phone).menu, ...(phone?.thanhDuoi ? { thanhDuoi: phone.thanhDuoi } : current[vaiTro]?.thanhDuoi ? { thanhDuoi: current[vaiTro].thanhDuoi } : {}) };
  if (JSON.stringify(current[vaiTro]) !== JSON.stringify(next)) {
    const before = new Set(current[vaiTro]?.menu ?? []);
    const after = new Set(next.menu);
    const added = [...after].filter((x) => !before.has(x));
    const removed = [...before].filter((x) => !after.has(x));
    console.log(`${vaiTro}: ${current[vaiTro] ? `thêm [${added.join(', ')}], bỏ [${removed.join(', ')}]` : `mới, ${next.menu.length} mục`}`);
    current[vaiTro] = next;
    changed++;
  }
}
mkdirSync('tests/e2e/ky-vong', { recursive: true });
const sorted = Object.fromEntries(Object.entries(current).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(target, JSON.stringify(sorted, null, 2) + '\n');
console.log(`Đã cập nhật ${changed} vai trò vào ${target}.${problems ? ` ${problems} vai trò có lỗi, chưa ghi.` : ''}`);
process.exit(problems ? 1 : 0);
