// GL-2 (docs/59 mục 2): danh mục ca làm việc là CẤU HÌNH (AppSetting khóa `caLamViec`), dùng chung cho nhật ký (M2) và
// chấm công (M13). Mặc định ba ca: ca 1 (6–14 giờ), ca 2 (14–22 giờ), ca 3 (22–6 giờ).
//
// Tương thích dữ liệu cũ: cột enum `shift` (CA_NGAY | CA_DEM) giữ nguyên, thêm cột `shiftCode` (mã ca của danh mục).
// - Ca có `tuongThich` = CA_NGAY (mặc định ca 1) ứng với dữ liệu ca ngày cũ; ca có `tuongThich` = CA_DEM (mặc định ca 3)
//   ứng với ca đêm cũ. Migration đã điền `shiftCode` cho bản ghi cũ theo đúng quy tắc này.
// - Bản ghi mới: `shiftCode` = mã ca; `shift` = CA_DEM nếu ca là ca đêm, ngược lại CA_NGAY (để các báo cáo cũ còn đọc được).
// - Mọi phép so "cùng ca" (một nhật ký mỗi ngày – ca – người lập, một thẻ mỗi ngày – ca – tổ, trùng giờ công nhân, gợi ý
//   nhật ký từ chấm công) so theo MÃ CA, không theo cột enum — nên ca 1 và ca 2 là hai ca khác nhau.
//
// Hệ số làm đêm (phần vạn) là giá trị cấu hình, mặc định ĐỂ TRỐNG: CHUA-DOI-CHIEU với quy định lao động, phiên tự động
// không tự đặt mức theo trí nhớ (docs/59 mục 2). Hiện chưa có phép tính nào dùng hệ số này.
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import type { DiaryShift } from '../generated/prisma/enums.js';

export const SHIFT_SETTING_KEY = 'caLamViec';
export const SHIFT_LEGAL_NOTE = 'Hệ số làm đêm, giờ ca: CHUA-DOI-CHIEU với quy định lao động — 368 và pháp chế nhập, phần mềm không tự đặt mức.';

const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ ghi dạng HH:MM (00:00–23:59).');

const ShiftItem = z.object({
  ma: z.string().trim().regex(/^[A-Z0-9_]{1,20}$/, 'Mã ca chỉ gồm chữ in hoa không dấu, số, dấu gạch dưới (tối đa 20 ký tự).'),
  ten: z.string().trim().min(1, 'Tên ca không được để trống.').max(50),
  gioBatDau: zTime,
  gioKetThuc: zTime,
  laCaDem: z.boolean(),
  /** Hệ số chi phí làm đêm (phần vạn, 10000 = 1,0); null = chưa nhập (CHUA-DOI-CHIEU). */
  heSoLamDemPhanVan: z.number().int().min(0).max(100_000).nullable(),
  /** Ca ứng với giá trị ca cũ (ca ngày / ca đêm) của dữ liệu trước GL-2. */
  tuongThich: z.enum(['CA_NGAY', 'CA_DEM']).nullable(),
  dangDung: z.boolean(),
});
export type ShiftItem = z.infer<typeof ShiftItem>;

export const ShiftConfigInput = z
  .object({ danhSach: z.array(ShiftItem).min(2, 'Cần ít nhất hai ca (ứng với ca ngày và ca đêm cũ).').max(6, 'Tối đa 6 ca.') })
  .superRefine((value, ctx) => {
    const codes = value.danhSach.map((s) => s.ma);
    if (new Set(codes).size !== codes.length) ctx.addIssue({ code: 'custom', message: 'Mã ca bị trùng.' });
    for (const legacy of ['CA_NGAY', 'CA_DEM'] as const) {
      const hits = value.danhSach.filter((s) => s.tuongThich === legacy);
      if (hits.length !== 1) ctx.addIssue({ code: 'custom', message: `Phải có đúng một ca ứng với ${legacy === 'CA_NGAY' ? 'ca ngày' : 'ca đêm'} của dữ liệu cũ.` });
      else if (hits[0].laCaDem !== (legacy === 'CA_DEM')) ctx.addIssue({ code: 'custom', message: `Ca ứng với ${legacy === 'CA_NGAY' ? 'ca ngày cũ không được là ca đêm' : 'ca đêm cũ phải là ca đêm'}.` });
    }
  });
export type ShiftConfig = z.infer<typeof ShiftConfigInput>;

/** Mặc định hợp lý do phiên tự động đặt (docs/59 mục 2); 368 sửa ở cấu hình. */
export const DEFAULT_SHIFT_CONFIG: ShiftConfig = {
  danhSach: [
    { ma: 'CA_1', ten: 'Ca 1', gioBatDau: '06:00', gioKetThuc: '14:00', laCaDem: false, heSoLamDemPhanVan: null, tuongThich: 'CA_NGAY', dangDung: true },
    { ma: 'CA_2', ten: 'Ca 2', gioBatDau: '14:00', gioKetThuc: '22:00', laCaDem: false, heSoLamDemPhanVan: null, tuongThich: null, dangDung: true },
    { ma: 'CA_3', ten: 'Ca 3', gioBatDau: '22:00', gioKetThuc: '06:00', laCaDem: true, heSoLamDemPhanVan: null, tuongThich: 'CA_DEM', dangDung: true },
  ],
};

/** Đọc cấu hình đã lưu; hỏng hoặc chưa có thì dùng mặc định. */
export function shiftConfigOf(stored: unknown): ShiftConfig {
  const parsed = ShiftConfigInput.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_SHIFT_CONFIG;
}

/** Mã ca của giá trị ca cũ (CA_NGAY / CA_DEM) theo cấu hình. */
export function legacyCode(config: ShiftConfig, legacy: DiaryShift): string {
  return config.danhSach.find((s) => s.tuongThich === legacy)!.ma;
}

/** Mã ca hiệu lực của một bản ghi: cột `shiftCode`, hoặc (bản ghi cũ chưa có mã) ánh xạ từ cột enum. */
export function shiftCodeOf(config: ShiftConfig, row: { shift: DiaryShift; shiftCode?: string | null }): string {
  return row.shiftCode ?? legacyCode(config, row.shift);
}

export function shiftLabel(config: ShiftConfig, row: { shift: DiaryShift; shiftCode?: string | null }): string {
  const code = shiftCodeOf(config, row);
  return config.danhSach.find((s) => s.ma === code)?.ten ?? code;
}

/**
 * Chuyển giá trị ca máy khách gửi lên (mã ca của danh mục, hoặc CA_NGAY / CA_DEM cũ) thành hai cột lưu.
 * Ca đã ngừng dùng thì không nhận cho bản ghi mới.
 */
export function resolveShift(config: ShiftConfig, value: string): { shift: DiaryShift; shiftCode: string } {
  const code = value === 'CA_NGAY' || value === 'CA_DEM' ? legacyCode(config, value) : value;
  const item = config.danhSach.find((s) => s.ma === code);
  if (!item) throw new BadRequestException(`Ca "${value}" không có trong danh mục ca làm việc.`);
  if (!item.dangDung) throw new BadRequestException(`${item.ten} đã ngừng dùng.`);
  return { shift: item.laCaDem ? 'CA_DEM' : 'CA_NGAY', shiftCode: item.ma };
}

/** Điều kiện Prisma "cùng ca" theo mã ca (gồm bản ghi cũ chưa có mã nhưng ứng với ca này qua cột enum). */
export function shiftWhere(config: ShiftConfig, code: string): { OR: ({ shiftCode: string } | { shiftCode: null; shift: DiaryShift })[] } {
  const legacy = config.danhSach.find((s) => s.ma === code)?.tuongThich ?? null;
  return { OR: [{ shiftCode: code }, ...(legacy ? [{ shiftCode: null, shift: legacy }] : [])] };
}

/** Giờ kết thúc ca tính từ 0 giờ của ngày (ca qua nửa đêm thì cộng 24 giờ), theo phút. */
export function shiftEndMinutes(config: ShiftConfig, code: string): number {
  const item = config.danhSach.find((s) => s.ma === code);
  if (!item) return 17 * 60;
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const start = toMin(item.gioBatDau);
  const end = toMin(item.gioKetThuc);
  return end <= start ? end + 24 * 60 : end;
}
