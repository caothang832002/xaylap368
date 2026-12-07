// Nhập danh sách công trình từ tệp JSON NẰM NGOÀI KHO (07/12/2026, chủ dự án yêu cầu nhập 18 công trình theo bảng "Danh sách dự án"
// 368 gửi, 368 đã đồng ý dùng trong phần mềm thử). Số liệu thật KHÔNG bao giờ vào kho mã: kho chỉ có mã nhập; tệp số liệu nằm ở máy chạy
// thử (thư mục cấu hình), lệnh từ chối tệp nằm trong thư mục kho.
// Đi qua API như phần nạp giả lập: quản trị tạo chủ đầu tư, dự án; tài khoản nhập hợp đồng (Phòng hợp đồng của dự án) lập hợp đồng nhận
// thầu và trình ký; tài khoản duyệt (Giám đốc dự án) đưa vào hiệu lực — người lập không tự duyệt.
// Giai đoạn này chỉ nhập: mã, tên, chủ đầu tư, ngày bắt đầu – kết thúc, giá trị xây lắp hợp đồng (đã gồm thuế, như báo cáo 368).
// Sản lượng, doanh thu, tạm ứng lũy kế cần chức năng số liệu đầu kỳ (việc riêng), chưa nhập ở đây.
import { z } from 'zod';
import type { ApiClient } from './fake-data-loader.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const zIsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày dạng yyyy-mm-dd.');

export const ImportFile = z.object({
  nguon: z.string().min(1).max(300),
  congTrinh: z
    .array(
      z.object({
        ma: z.string().trim().min(1).max(50),
        ten: z.string().trim().min(1).max(300),
        chuDauTu: z.string().trim().min(1).max(200),
        batDau: zIsoDate.nullable(),
        ketThuc: zIsoDate.nullable(),
        /** Giá trị xây lắp hợp đồng, đồng, chuỗi số nguyên. null = chưa có hợp đồng (chỉ tạo dự án). */
        giaTriHopDong: z.string().regex(/^\d{1,16}$/).nullable(),
      }),
    )
    .min(1)
    .max(500),
});
export type ImportFile = z.infer<typeof ImportFile>;

export interface ImportActors {
  admin: string;
  contractEditor: { id: string; token: string };
  contractApprover: { id: string; token: string };
}

export interface ImportRow {
  ma: string;
  ketQua: 'DA_TAO' | 'DA_CO';
  hopDong: 'DA_HIEU_LUC' | 'KHONG_CO_GIA_TRI' | 'DA_CO';
}

export function daysBetween(from: string, to: string): number | null {
  const d = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
  return d > 0 ? d : null;
}

/** Mã đối tác chủ đầu tư sinh từ tên (bỏ dấu, chữ hoa, tối đa 40 ký tự), thêm tiền tố để không trùng mã giả lập. */
export function investorCode(name: string): string {
  const folded = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `CDT-${folded}`.slice(0, 50);
}

export async function importProjects(api: ApiClient, actors: ImportActors, file: ImportFile): Promise<ImportRow[]> {
  const partners = (await api.call('GET', '/doi-tac', undefined, actors.admin)) as { id: string; code: string; name: string; isInternal?: boolean }[];
  const self = partners.find((p) => p.isInternal);
  if (!self) throw new Error('Chưa có đối tác pháp nhân 368 (bên nhận thầu) trong danh mục đối tác.');
  const byCode = new Map(partners.map((p) => [p.code, p.id]));
  const projects = (await api.call('GET', '/du-an', undefined, actors.admin)) as { id: string; code: string }[];
  const existing = new Map(projects.map((p) => [p.code, p.id]));
  const out: ImportRow[] = [];

  for (const c of file.congTrinh) {
    if (existing.has(c.ma)) {
      out.push({ ma: c.ma, ketQua: 'DA_CO', hopDong: 'DA_CO' });
      continue;
    }
    const code = investorCode(c.chuDauTu);
    let investorId = byCode.get(code);
    if (!investorId) {
      const created = (await api.call('POST', '/doi-tac', { ma: code, ten: c.chuDauTu, vaiTro: ['CHU_DAU_TU'] }, actors.admin)) as { id: string };
      investorId = created.id;
      byCode.set(code, investorId);
    }
    const project = (await api.call('POST', '/du-an', { ma: c.ma, ten: c.ten, chuDauTuId: investorId }, actors.admin)) as { id: string };
    existing.set(c.ma, project.id);
    if (!c.giaTriHopDong || !c.batDau) {
      out.push({ ma: c.ma, ketQua: 'DA_TAO', hopDong: 'KHONG_CO_GIA_TRI' });
      continue;
    }
    // Vai trò ở dự án mới cho hai tài khoản nhập (quản trị không tự lập rồi tự duyệt hợp đồng).
    await api.call('POST', `/nguoi-dung/${actors.contractEditor.id}/vai-tro`, { vaiTro: 'PHONG_HOP_DONG', duAnId: project.id }, actors.admin);
    await api.call('POST', `/nguoi-dung/${actors.contractApprover.id}/vai-tro`, { vaiTro: 'GIAM_DOC_DU_AN', duAnId: project.id }, actors.admin);
    const contract = (await api.call(
      'POST',
      `/du-an/${project.id}/hop-dong`,
      {
        chieu: 'NHAN_THAU',
        so: `${c.ma}/HĐXL`,
        tieuDe: `Hợp đồng xây lắp ${c.ten} (nhập theo ${file.nguon})`,
        ngayKy: c.batDau,
        ngayHieuLuc: c.batDau,
        benGiaoId: investorId,
        benNhanId: self.id,
        giaTri: c.giaTriHopDong,
        thoiHanNgay: c.ketThuc ? daysBetween(c.batDau, c.ketThuc) : null,
        phan: [{ ma: 'P1', ten: 'Giá trị xây lắp theo hợp đồng', loaiGia: 'DON_GIA_DIEU_CHINH', thuTu: 0 }],
      },
      actors.contractEditor.token,
    )) as Json;
    const v0 = contract.versions[0].id as string;
    await api.call('POST', `/phien-ban/${v0}/trinh-ky`, {}, actors.contractEditor.token);
    await api.call('POST', `/phien-ban/${v0}/hieu-luc`, { ngayHieuLuc: c.batDau }, actors.contractApprover.token);
    out.push({ ma: c.ma, ketQua: 'DA_TAO', hopDong: 'DA_HIEU_LUC' });
  }
  return out;
}
