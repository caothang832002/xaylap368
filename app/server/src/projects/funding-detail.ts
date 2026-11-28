// GL-2 (docs/59 mục 3): nguồn vốn chi tiết là DANH MỤC CẤU HÌNH (AppSetting khóa `nguonVonChiTiet`), mỗi mục gắn với một
// nhóm nguồn vốn đang có (FundingSource: DAU_TU_CONG, PPP, TU_NHAN, HON_HOP). Bộ quy tắc pháp lý vẫn chỉ đọc NHÓM
// (Project.fundingSource) — danh mục chi tiết không đổi quy tắc nào, mọi mục ghi `CHUA-DOI-CHIEU`.
//
// Phiên tự động xếp "vốn nhà nước ngoài đầu tư công" vào nhóm HON_HOP vì mô hình chưa có nhóm riêng — chờ pháp chế đối chiếu.
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { FundingSource } from '../generated/prisma/enums.js';

export const FUNDING_DETAIL_SETTING_KEY = 'nguonVonChiTiet';
export const FUNDING_DETAIL_NOTE = 'Danh mục nguồn vốn chi tiết: CHUA-DOI-CHIEU. Quy tắc pháp lý theo nguồn vốn chỉ đọc nhóm nguồn vốn.';

const Item = z.object({
  ma: z.string().trim().regex(/^[A-Z0-9_]{1,30}$/, 'Mã nguồn vốn chỉ gồm chữ in hoa không dấu, số, dấu gạch dưới (tối đa 30 ký tự).'),
  ten: z.string().trim().min(1, 'Tên nguồn vốn không được để trống.').max(150),
  nhom: z.enum(Object.values(FundingSource) as [FundingSource, ...FundingSource[]]),
  dangDung: z.boolean(),
});
export type FundingDetailItem = z.infer<typeof Item>;

export const FundingDetailConfigInput = z
  .object({ danhSach: z.array(Item).max(100) })
  .refine((v) => new Set(v.danhSach.map((x) => x.ma)).size === v.danhSach.length, 'Mã nguồn vốn chi tiết bị trùng.');
export type FundingDetailConfig = z.infer<typeof FundingDetailConfigInput>;

export const DEFAULT_FUNDING_DETAIL_CONFIG: FundingDetailConfig = {
  danhSach: [
    { ma: 'NSTW', ten: 'Ngân sách trung ương', nhom: 'DAU_TU_CONG', dangDung: true },
    { ma: 'NSDP', ten: 'Ngân sách địa phương', nhom: 'DAU_TU_CONG', dangDung: true },
    { ma: 'ODA', ten: 'Vốn vay ODA, vay ưu đãi nước ngoài', nhom: 'DAU_TU_CONG', dangDung: true },
    { ma: 'PPP_BOT', ten: 'Đối tác công tư — hợp đồng BOT', nhom: 'PPP', dangDung: true },
    { ma: 'NN_NGOAI_DTC', ten: 'Vốn nhà nước ngoài đầu tư công', nhom: 'HON_HOP', dangDung: true },
    { ma: 'TU_NHAN', ten: 'Vốn tư nhân', nhom: 'TU_NHAN', dangDung: true },
    { ma: 'HON_HOP', ten: 'Vốn hỗn hợp nhiều nguồn', nhom: 'HON_HOP', dangDung: true },
  ],
};

export function fundingDetailConfigOf(stored: unknown): FundingDetailConfig {
  const parsed = FundingDetailConfigInput.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_FUNDING_DETAIL_CONFIG;
}

/**
 * Ghép nhóm nguồn vốn và nguồn vốn chi tiết khi lập, sửa dự án.
 * - Chỉ gửi nguồn vốn chi tiết: nhóm lấy theo danh mục.
 * - Gửi cả hai: phải khớp nhóm, lệch thì báo lỗi.
 * - Đổi nhóm mà không gửi chi tiết: bỏ chi tiết cũ nếu không còn thuộc nhóm mới.
 * - `undefined` = không đổi; `null` = xóa.
 */
export function resolveFunding(
  config: FundingDetailConfig,
  input: { nguonVon?: FundingSource | null; nguonVonChiTiet?: string | null },
  current: { fundingSource: FundingSource | null; fundingDetailCode: string | null } | null,
): { fundingSource?: FundingSource | null; fundingDetailCode?: string | null } {
  if (input.nguonVonChiTiet === undefined) {
    if (input.nguonVon === undefined) return {};
    const keep = current?.fundingDetailCode ? config.danhSach.find((x) => x.ma === current.fundingDetailCode) : undefined;
    return { fundingSource: input.nguonVon, ...(keep && keep.nhom !== input.nguonVon ? { fundingDetailCode: null } : {}) };
  }
  if (input.nguonVonChiTiet === null) return { fundingDetailCode: null, ...(input.nguonVon !== undefined ? { fundingSource: input.nguonVon } : {}) };
  const item = config.danhSach.find((x) => x.ma === input.nguonVonChiTiet);
  if (!item) throw new BadRequestException(`Nguồn vốn chi tiết "${input.nguonVonChiTiet}" không có trong danh mục.`);
  if (!item.dangDung && item.ma !== current?.fundingDetailCode) throw new BadRequestException(`Nguồn vốn "${item.ten}" đã ngừng dùng.`);
  if (input.nguonVon !== undefined && input.nguonVon !== null && input.nguonVon !== item.nhom) {
    throw new BadRequestException(`Nguồn vốn chi tiết "${item.ten}" thuộc nhóm ${item.nhom}, không khớp nhóm nguồn vốn đã chọn (${input.nguonVon}).`);
  }
  return { fundingSource: item.nhom, fundingDetailCode: item.ma };
}
