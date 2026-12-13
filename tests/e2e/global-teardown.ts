// KT-VT-6: dọn chứng từ bộ kiểm thử tự tạo (lib/don-dep.ts). Đề xuất vật tư còn nháp, chờ duyệt hoặc bị từ chối thì người lập
// hủy (đúng quy trình phần mềm, có ghi vết). Kết quả dọn ghi vào bao-cao-e2e/don-dep.json để người đánh giá đối chiếu.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GHI_CHU_E2E, docDaTao } from './lib/don-dep';
import { dangNhapApi, goiApi } from './lib/phien';

export default async function globalTeardown(): Promise<void> {
  const out: { id: string; truoc: string | null; sau: string | null; ghiChu?: string }[] = [];
  for (const ct of docDaTao()) {
    try {
      const { token } = await dangNhapApi(ct.nguoiLap);
      const read = await goiApi(token, `/de-xuat-vat-tu/${ct.id}`);
      const truoc = (read.body as { trangThai?: string } | null)?.trangThai ?? null;
      if (truoc === 'NHAP' || truoc === 'CHO_DUYET' || truoc === 'TU_CHOI') {
        await goiApi(token, `/de-xuat-vat-tu/${ct.id}/huy`, { method: 'POST', body: { lyDo: `Dọn dữ liệu thử: ${GHI_CHU_E2E}` } });
      }
      const sau = ((await goiApi(token, `/de-xuat-vat-tu/${ct.id}`)).body as { trangThai?: string } | null)?.trangThai ?? null;
      out.push({ id: ct.id, truoc, sau, ...(sau === 'DA_DUYET' ? { ghiChu: 'Đã duyệt: phần mềm không cho xóa, giữ lại kèm ghi chú E2E.' } : {}) });
    } catch (e) {
      out.push({ id: ct.id, truoc: null, sau: null, ghiChu: `Không dọn được: ${String((e as Error).message ?? e).slice(0, 160)}` });
    }
  }
  writeFileSync(join(process.env.E2E_THU_MUC_BAO_CAO ?? 'bao-cao-e2e', 'don-dep.json'), JSON.stringify({ chungTu: out }, null, 2));
}
