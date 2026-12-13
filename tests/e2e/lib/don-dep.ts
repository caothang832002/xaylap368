// KT-VT-6: ghi lại chứng từ bộ kiểm thử TỰ TẠO trong lần chạy, để bước dọn dẹp (global-teardown.ts) trả môi trường về như cũ
// ở mức phần mềm cho phép: chứng từ còn nháp, chờ duyệt hoặc bị từ chối thì người lập hủy. Chứng từ đã duyệt không xóa được
// (phần mềm giữ dấu vết); chúng mang ghi chú "E2E tự động" và môi trường thử được dựng mới ở mỗi lần chạy CI.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const GHI_CHU_E2E = 'E2E tự động (dữ liệu thử, xóa được)';

export interface ChungTuDaTao {
  loai: 'DE_XUAT_VAT_TU';
  id: string;
  /** Tài khoản người lập (người được hủy). */
  nguoiLap: string;
}

function tep(): string {
  const dir = process.env.E2E_THU_MUC_BAO_CAO ?? 'bao-cao-e2e';
  mkdirSync(dir, { recursive: true });
  return join(dir, 'du-lieu-tu-tao.jsonl');
}

export function ghiDaTao(ct: ChungTuDaTao): void {
  appendFileSync(tep(), `${JSON.stringify(ct)}\n`);
}

export function docDaTao(): ChungTuDaTao[] {
  const f = tep();
  if (!existsSync(f)) return [];
  return readFileSync(f, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as ChungTuDaTao);
}
