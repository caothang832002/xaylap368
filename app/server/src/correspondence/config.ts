// M28-3 (docs/61 mục 3.4, 4.5; PL-72 CHUA-DOI-CHIEU): cấu hình văn thư `vanThu`.
// Mọi giá trị ở đây là MẶC ĐỊNH do phần mềm đặt (quy định nội bộ), chờ 368 xác nhận (docs/61 mục 9 số 5, 6):
// độ khẩn và hạn xử lý theo ngày làm việc, cách nhận/gửi, mẫu số và ký hiệu, bộ sổ mặc định.
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import type { DocumentDirection } from '../generated/prisma/enums.js';

export const VAN_THU_KEY = 'vanThu';

export interface UrgencyDef {
  ma: string;
  ten: string;
  /** Hạn xử lý mặc định, số ngày làm việc kể từ ngày đến. Trống = không đặt hạn. */
  hanNgayLamViec: number | null;
}

export interface ChannelDef {
  ma: string;
  ten: string;
}

export interface DefaultBookDef {
  /** Hậu tố mã sổ: mã sổ công ty = hậu tố; mã sổ dự án = "<mã dự án>-<hậu tố>". */
  ma: string;
  ten: string;
  chieu: DocumentDirection;
  mauSo: string;
  loaiVanBan: string[];
}

export interface VanThuConfig {
  doKhan: UrgencyDef[];
  /** Độ khẩn khi không chọn. */
  doKhanMacDinh: string;
  cachNhanGui: ChannelDef[];
  soCongTy: DefaultBookDef[];
  soDuAn: DefaultBookDef[];
  /** M28-4: nơi ban hành ghi vào tài liệu kho khi phát hành văn bản đi, nội bộ (trường mô tả còn trống). */
  noiBanHanh: string;
}

const code = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Mã chỉ gồm chữ, số, gạch, tối đa 40 ký tự.');
/** Mẫu số: bắt buộc có {so}; được dùng {nam}, {ma}. */
export const NumberPattern = z.string().trim().min(1).max(100).refine((value) => value.includes('{so}'), 'Mẫu số phải có {so}.');

const BookDefInput = z.object({
  ma: code,
  ten: z.string().trim().min(1).max(200),
  chieu: z.enum(['DEN', 'DI', 'NOI_BO']),
  mauSo: NumberPattern,
  loaiVanBan: z.array(code).max(50).default([]),
});

export const VanThuInput = z.object({
  doKhan: z.array(z.object({
    ma: code,
    ten: z.string().trim().min(1).max(100),
    hanNgayLamViec: z.number().int().min(0).max(365).nullable(),
  })).min(1).max(20),
  doKhanMacDinh: code,
  cachNhanGui: z.array(z.object({ ma: code, ten: z.string().trim().min(1).max(100) })).min(1).max(30),
  soCongTy: z.array(BookDefInput).max(50),
  soDuAn: z.array(BookDefInput).max(20),
  noiBanHanh: z.string().trim().min(1).max(300).default('Công ty Cổ phần Xây lắp 368'),
});

export function defaultVanThuConfig(): VanThuConfig {
  return {
    // Hỏa tốc 1, Khẩn 3, Thường 7 ngày làm việc — quy định nội bộ do phần mềm đặt, chờ 368 chốt (docs/61 mục 4.5).
    doKhan: [
      { ma: 'THUONG', ten: 'Thường', hanNgayLamViec: 7 },
      { ma: 'KHAN', ten: 'Khẩn', hanNgayLamViec: 3 },
      { ma: 'HOA_TOC', ten: 'Hỏa tốc', hanNgayLamViec: 1 },
    ],
    doKhanMacDinh: 'THUONG',
    cachNhanGui: [
      { ma: 'GIAY', ten: 'Bản giấy' },
      { ma: 'THU_DIEN_TU', ten: 'Thư điện tử' },
      { ma: 'HE_THONG_BEN_GUI', ten: 'Hệ thống của bên gửi' },
      { ma: 'TRUC_TIEP', ten: 'Trực tiếp' },
    ],
    // Mẫu số, ký hiệu tạm đặt, chờ 368 xác nhận (docs/61 mục 9 số 5). Thể thức theo quy định văn thư: PL-72 CHUA-DOI-CHIEU.
    soCongTy: [
      { ma: 'VBDEN', ten: 'Sổ văn bản đến công ty', chieu: 'DEN', mauSo: '{so}', loaiVanBan: [] },
      { ma: 'CVDI', ten: 'Sổ công văn đi công ty', chieu: 'DI', mauSo: '{so}/{nam}/CV-368', loaiVanBan: [] },
      { ma: 'QD', ten: 'Sổ quyết định công ty', chieu: 'NOI_BO', mauSo: '{so}/{nam}/QĐ-368', loaiVanBan: ['QUYET_DINH'] },
    ],
    soDuAn: [
      { ma: 'DEN', ten: 'Sổ văn bản đến', chieu: 'DEN', mauSo: '{so}', loaiVanBan: [] },
      { ma: 'DI', ten: 'Sổ văn bản đi', chieu: 'DI', mauSo: '{so}/{nam}/{ma}', loaiVanBan: [] },
    ],
    noiBanHanh: 'Công ty Cổ phần Xây lắp 368',
  };
}

export function assertVanThu(value: VanThuConfig): void {
  const seen = new Set<string>();
  for (const item of value.doKhan) {
    if (seen.has(item.ma)) throw new BadRequestException(`Độ khẩn "${item.ma}" bị lặp.`);
    seen.add(item.ma);
  }
  if (!seen.has(value.doKhanMacDinh)) throw new BadRequestException('Độ khẩn mặc định phải có trong danh sách độ khẩn.');
  for (const list of [value.soCongTy, value.soDuAn]) {
    const codes = new Set<string>();
    for (const book of list) {
      if (codes.has(book.ma)) throw new BadRequestException(`Mã sổ "${book.ma}" bị lặp.`);
      codes.add(book.ma);
    }
  }
}

type SettingReader = { appSetting: { findUnique(args: { where: { key: string } }): Promise<{ value: unknown } | null> } };

export async function vanThuConfig(db: SettingReader): Promise<VanThuConfig> {
  const row = await db.appSetting.findUnique({ where: { key: VAN_THU_KEY } });
  if (!row) return defaultVanThuConfig();
  const parsed = VanThuInput.safeParse(row.value);
  if (!parsed.success) return defaultVanThuConfig();
  try {
    assertVanThu(parsed.data);
  } catch {
    return defaultVanThuConfig();
  }
  return parsed.data;
}

/** Ký hiệu đầy đủ theo mẫu: {so} số, {nam} năm, {ma} mã sổ (dự án: mã dự án). */
export function formatReference(pattern: string, number: number, year: number, codeText: string): string {
  return pattern.replaceAll('{so}', String(number)).replaceAll('{nam}', String(year)).replaceAll('{ma}', codeText);
}
