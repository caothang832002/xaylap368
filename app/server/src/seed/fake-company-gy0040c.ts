// GY-0040c (góp ý GY-0040 ngày 23/12; rà soát tối 23/12): phần nạp bù của bộ công ty giả lập cho máy chạy thử đã dùng hết dữ liệu chờ xử lý.
// Chỉ THÊM, không xóa, không đổi chứng từ đã có. Chỉ dữ liệu GIẢ.
//
// 1. Giai đoạn dự án: dự án giả lập chưa từng ghi giai đoạn nên báo cáo "Tổng hợp sản xuất kinh doanh năm" xếp mọi dự án vào "Công trình
//    khác", nhóm "đang thi công" trống. Ghi giai đoạn theo trường `giaiDoan` của tệp giả lập, CHỈ cho dự án còn để trống.
// 2. Đơn mua: một đề xuất vật tư đã duyệt ở dự án thử, đủ số lượng để lập nhiều đơn ở các mức tiền khác nhau (bài 7).
// 3. Đề xuất vật tư: một đề xuất đang CHỜ DUYỆT ở dự án thử thứ hai (bài duyệt, duyệt một phần).
// 4. Đối chiếu ba chiều: một hóa đơn khớp đang CHỜ DUYỆT TRẢ. Lấy một đơn mua đã duyệt còn hàng chưa về, nhập một phần kho rồi nhập hóa đơn đúng số
//    đã nhập. Không đơn nào còn hàng chưa về thì bỏ qua (không tự duyệt đơn mua thay người có hạn mức).
import type { ApiClient } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

/** Phần nạp bù GY-0040c (một phần toàn công ty). */
export const GY0040C_UNIT = 'bo-sung-gy0040c:cong-ty';

/** Ghi chú của hai đề xuất vật tư — cũng là dấu hiệu đã làm (chạy lại không lập thêm). */
export const GY0040C_NOTES = {
  daDuyet: 'Đề xuất vật tư đã duyệt để thử lập đơn mua ở các mức tiền (giả lập)',
  choDuyet: 'Đề xuất vật tư đang chờ duyệt để thử duyệt (giả lập)',
} as const;

/** Giai đoạn trong tệp giả lập → mã giai đoạn mặc định của phần mềm (projects/setup.ts). Dự án tạm dừng vẫn thuộc giai đoạn thi công. */
export const PHASE_OF_STAGE: Readonly<Record<string, string>> = {
  DU_THAU: 'CHUAN_BI',
  MOI_KY: 'CHUAN_BI',
  DANG_THI_CONG: 'THI_CONG',
  TAM_DUNG: 'THI_CONG',
  HOAN_THANH_BAO_HANH: 'BAO_HANH',
  QUYET_TOAN: 'DA_DONG',
};

/** Dự án cần ghi giai đoạn: có trong tệp, đã có trong cơ sở dữ liệu, còn để trống, và mã giai đoạn có trong danh mục đang dùng. */
export function missingPhases(
  specs: readonly { ma: string; giaiDoan: string }[],
  projects: readonly { id: string; code: string; phaseCode: string | null }[],
  known: ReadonlySet<string>,
  suffix = '',
): { id: string; giaiDoan: string }[] {
  const byCode = new Map(projects.map((p) => [p.code, p]));
  return specs.flatMap((s) => {
    const project = byCode.get(`${s.ma}${suffix}`);
    const phase = PHASE_OF_STAGE[s.giaiDoan];
    return project && !project.phaseCode && phase && known.has(phase) ? [{ id: project.id, giaiDoan: phase }] : [];
  });
}

/** THEM: đã lập, đã gửi (và đã duyệt xong nếu có yêu cầu duyệt); CHO_NGUOI_DUYET: đã gửi nhưng không tài khoản giả lập nào duyệt được cấp đang
 * chờ; DA_CO: đã có từ trước, không phải làm gì. */
export type RequisitionOutcome = 'THEM' | 'CHO_NGUOI_DUYET' | 'DA_CO';

/** Mã người dùng mà phiên duyệt đang chờ (cấp thường và từng nhánh song song), theo phần trả về của `GET /luong-duyet`. */
export function waitingApprovers(flow: Json): string[] {
  const running = ((flow?.lanTrinh ?? []) as Json[]).find((r) => r.trangThai === 'DANG_DUYET');
  const slots = ((running?.cap ?? []) as Json[]).flatMap((c) => [c.dangCho, ...((c.nhanh ?? []) as Json[]).map((n) => n.dangCho)]);
  return [...new Set(slots.flatMap((x) => ((x?.nguoiDuyet ?? []) as { id: string }[]).map((u) => u.id)))];
}

/**
 * Lập một đề xuất vật tư (chỉ huy trưởng lập, gửi). Có `approvers` thì duyệt đến hết các cấp: mỗi cấp hỏi bộ luồng duyệt đang chờ ai rồi đăng
 * nhập đúng người đó, vì máy chạy thử có thể đã đổi bảng hạn mức (bộ cấu hình mẫu 368 để ban điều hành khu vực duyệt, không phải giám đốc
 * dự án). Không đổi bảng hạn mức, không gán thêm vai trò. Đã có đề xuất cùng ghi chú thì không lập thêm, chỉ làm nốt bước còn thiếu.
 */
export async function addRequisition(
  api: ApiClient,
  t: { manager: string; approvers: ((userIds: string[]) => Promise<string[]>) | null },
  s: { projectId: string; today: string; ngayCan: string; ghiChu: string; dong: { vatTuId: string; soLuong: string }[] },
): Promise<RequisitionOutcome> {
  if (!s.dong.length) return 'DA_CO';
  const have = (await api.call('GET', `/du-an/${s.projectId}/de-xuat-vat-tu`, {}, t.manager)) as { id: string; trangThai: string; ghiChu?: string | null }[];
  const old = have.find((r) => r.ghiChu === s.ghiChu);
  if (old && old.trangThai !== 'NHAP' && !(old.trangThai === 'CHO_DUYET' && t.approvers)) return 'DA_CO';
  const req = old ?? await api.call('POST', `/du-an/${s.projectId}/de-xuat-vat-tu`, { ngay: s.today, ghiChu: s.ghiChu, dong: s.dong.map((d) => ({ ...d, ngayCan: s.ngayCan })) }, t.manager);
  if (!old || old.trangThai === 'NHAP') await api.call('POST', `/de-xuat-vat-tu/${req.id}/gui`, {}, t.manager);
  if (!t.approvers) return 'THEM';
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const flow = await api.call('GET', `/luong-duyet?loai=DE_XUAT_VAT_TU&chungTuId=${req.id}`, {}, t.manager);
    let state: string | null = null;
    for (const token of await t.approvers(waitingApprovers(flow))) {
      // Người này bị từ chối (tách nhiệm vụ, thuộc nhiều nhánh…) thì thử người kế tiếp đang được chờ. Lỗi khác (máy chủ, mạng) thì báo hỏng.
      state = await api.call('POST', `/de-xuat-vat-tu/${req.id}/duyet`, {}, token).then((r: Json) => String(r.trangThai), rejectedOnly([400, 403, 409]));
      if (state) break;
    }
    if (!state) return 'CHO_NGUOI_DUYET';
    if (state !== 'CHO_DUYET') return 'THEM';
  }
  return 'CHO_NGUOI_DUYET';
}

/** Bỏ qua khi máy chủ từ chối theo nghiệp vụ với một trong các mã `codes` (trả null); lỗi khác ném tiếp để phần nạp ghi là hỏng, không ghi xong. */
export const rejectedOnly = (codes: readonly number[]) => (error: unknown): null => {
  const status = Number(/ → (\d{3})(?::|$)/.exec(error instanceof Error ? error.message : String(error))?.[1]);
  if (codes.includes(status)) return null;
  throw error;
};

/** Số bước duyệt tối đa cho một đề xuất mẫu (chặn vòng lặp vô hạn; bảng hạn mức thật chỉ có vài cấp). */
const MAX_STEPS = 10;

/** Số lượng nhập cho hóa đơn mẫu: một nửa phần còn lại, tối thiểu một phần nghìn đơn vị; tính bằng số nguyên phần nghìn. */
export function halfRemaining(ordered: string, received: string): string | null {
  const milli = (v: string) => Math.round(Number(v) * 1000);
  const left = milli(ordered) - milli(received);
  if (!(left > 0)) return null;
  return String(Math.max(1, Math.floor(left / 2)) / 1000);
}

/** Một hóa đơn nhà cung cấp khớp ba chiều đang chờ duyệt trả ở dự án. DA_CO: dự án đã có hóa đơn chờ duyệt; KHONG: không có đơn mua phù hợp. */
export async function addPendingInvoice(
  api: ApiClient,
  t: { keeper: string; accountant: string },
  s: { projectId: string; storeId: string; today: string; hanThanhToan: string; so: string; kyHieu: string },
): Promise<'THEM' | 'DA_CO' | 'KHONG'> {
  const invoices = (await api.call('GET', `/du-an/${s.projectId}/hoa-don-nha-cung-cap`, {}, t.accountant)) as { trangThai: string; donMuaId: string }[];
  if (invoices.some((i) => i.trangThai === 'CHO_DUYET')) return 'DA_CO';
  const orders = (await api.call('GET', `/du-an/${s.projectId}/don-mua`, {}, t.accountant)) as { id: string; trangThai: string }[];
  // Phiếu nhập do chính phần này lập ở lượt trước (nhận theo số chứng từ): làm nốt đúng đơn đó. Hàng đã nhận theo phiếu khác thì không đụng tới.
  const soChungTu = `BBGN-${s.so} (giả lập)`;
  const vouchers = (await api.call('GET', `/kho/${s.storeId}/phieu?loai=PHIEU_NHAP`, {}, t.keeper)) as { id: string; trangThai: string; soChungTu: string | null; donMuaId: string | null }[];
  const own = vouchers.find((v) => v.soChungTu === soChungTu && v.donMuaId);
  if (own && invoices.some((i) => i.donMuaId === own.donMuaId)) return 'KHONG';
  if (own?.trangThai === 'NHAP') await api.call('POST', `/phieu-kho/${own.id}/ghi-so`, {}, t.keeper);
  for (const head of orders.filter((o) => (own ? o.id === own.donMuaId : o.trangThai === 'DA_DUYET'))) {
    const order: Json = await api.call('GET', `/don-mua/${head.id}`, {}, t.accountant);
    const lines = order.dong as { id: string; soLuong: string; daNhan: string; donGia: string }[];
    // Đơn đã nhận hàng theo phiếu khác: bỏ qua, nhập thêm sẽ lệch đối chiếu của người đang thử.
    if (!own && lines.some((d) => Number(d.daNhan) > 0)) continue;
    const take = lines.flatMap((d) => {
      const soLuong = own ? (Number(d.daNhan) > 0 ? d.daNhan : null) : halfRemaining(d.soLuong, d.daNhan);
      return soLuong ? [{ dongDonMuaId: d.id, soLuong, donGia: String(d.donGia) }] : [];
    });
    if (!take.length) continue;
    if (!own) {
      const receipt = await api.call('POST', `/kho/${s.storeId}/phieu`, {
        loai: 'PHIEU_NHAP', ngay: s.today, donMuaId: order.id, soChungTu, dong: take.map(({ dongDonMuaId, soLuong }) => ({ dongDonMuaId, soLuong })),
      }, t.keeper);
      await api.call('POST', `/phieu-kho/${receipt.id}/ghi-so`, {}, t.keeper);
    }
    const invoice = await api.call('POST', `/du-an/${s.projectId}/hoa-don-nha-cung-cap`, {
      donMuaId: order.id, so: s.so, kyHieu: s.kyHieu, ngay: s.today, hanThanhToan: s.hanThanhToan, thueSuatPhanVan: order.thueSuatPhanVan ?? null,
      ghiChu: 'Hóa đơn khớp, chờ duyệt trả (giả lập)', dong: take,
    }, t.accountant);
    return invoice.trangThai === 'CHO_DUYET' ? 'THEM' : 'KHONG';
  }
  return 'KHONG';
}
