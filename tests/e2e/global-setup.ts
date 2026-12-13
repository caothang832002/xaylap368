// KT-VT-6: kiểm môi trường thử trước khi chạy (không tạo dữ liệu thật, không trỏ máy thật):
//   - máy chủ của môi trường thử trả lời, đúng là bộ dữ liệu giả lập (đăng nhập được bằng tài khoản giả lập);
//   - xóa danh sách chứng từ tự tạo của lần chạy trước trong thư mục báo cáo.
// Môi trường (cơ sở dữ liệu trống, migration, nạp dữ liệu giả lập) do scripts/e2e-moi-truong.sh hoặc workflow dựng.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { BASE_URL, dangNhapApi } from './lib/phien';
import { TAI_KHOAN } from './lib/tai-khoan';

export default async function globalSetup(): Promise<void> {
  rmSync(join(process.env.E2E_THU_MUC_BAO_CAO ?? 'bao-cao-e2e', 'du-lieu-tu-tao.jsonl'), { force: true });
  const health = await fetch(`${BASE_URL}/api/suc-khoe`).catch(() => null);
  if (!health || !health.ok) throw new Error(`Môi trường thử ${BASE_URL} chưa chạy (GET /api/suc-khoe không trả 200). Dựng bằng scripts/e2e-moi-truong.sh.`);
  // Đăng nhập được bằng tài khoản giả lập đầu tiên: dữ liệu giả lập đã nạp và mật khẩu khớp E2E_MAT_KHAU.
  await dangNhapApi(TAI_KHOAN[0].tenDangNhap);
}
