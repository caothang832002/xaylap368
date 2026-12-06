// M31-10 (docs/64 mục 3.7): cấu hình AppSetting khóa `congCu`.
// Nhóm công cụ, tiền tố mã, cho phép cấp phát công nhân không có tài khoản, số ngày nhắc hiệu chuẩn, chu kỳ kiểm kê gợi ý.
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service.js';

export const TOOL_SETTING_KEY = 'congCu';

export interface ToolConfig {
  nhom: string[];
  tienToMaCai: string;
  tienToCapPhat: string;
  tienToThuHoi: string;
  tienToDieuChuyen: string;
  tienToBienBan: string;
  /** M31-11: tiền tố số phiếu kiểm kê (KK-0001). */
  tienToKiemKe: string;
  choPhepCapChoCongNhanKhongTaiKhoan: boolean;
  soNgayNhacHieuChuan: number;
  chuKyKiemKeThang: number | null;
}

export const DEFAULT_TOOL_CONFIG: ToolConfig = {
  nhom: [
    'Dụng cụ cầm tay',
    'Dụng cụ điện cầm tay',
    'Thiết bị đo đạc',
    'Đồ nghề bảo hộ dùng lâu',
    'Cốp pha – đà giáo luân chuyển',
    'Khác',
  ],
  tienToMaCai: 'CC',
  tienToCapPhat: 'CP',
  tienToThuHoi: 'TH',
  tienToDieuChuyen: 'DC',
  tienToBienBan: 'BB',
  tienToKiemKe: 'KK',
  choPhepCapChoCongNhanKhongTaiKhoan: true,
  soNgayNhacHieuChuan: 15,
  chuKyKiemKeThang: 6,
};

const zPrefix = z
  .string()
  .trim()
  .min(1, 'Tiền tố không được để trống.')
  .max(10, 'Tiền tố tối đa 10 ký tự.')
  .regex(/^[A-Z0-9-]+$/, 'Tiền tố chỉ gồm chữ in hoa không dấu, chữ số hoặc dấu gạch ngang.');

export const ToolConfigInput = z.object({
  nhom: z
    .array(z.string().trim().min(1).max(100))
    .min(1, 'Cần ít nhất một nhóm công cụ.')
    .max(50)
    .refine(
      (arr) => new Set(arr.map((s) => s.toLowerCase())).size === arr.length,
      'Tên các nhóm công cụ không được trùng nhau.',
    ),
  tienToMaCai: zPrefix,
  tienToCapPhat: zPrefix,
  tienToThuHoi: zPrefix,
  tienToDieuChuyen: zPrefix,
  tienToBienBan: zPrefix,
  tienToKiemKe: zPrefix.default('KK'),
  choPhepCapChoCongNhanKhongTaiKhoan: z.boolean(),
  soNgayNhacHieuChuan: z.number().int().min(0).max(365),
  chuKyKiemKeThang: z.number().int().min(1).max(60).nullable(),
});

export async function toolConfig(prisma: Pick<PrismaService, 'appSetting'>): Promise<ToolConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: TOOL_SETTING_KEY } });
  if (!row || typeof row.value !== 'object' || row.value === null) return { ...DEFAULT_TOOL_CONFIG, nhom: [...DEFAULT_TOOL_CONFIG.nhom] };
  const parsed = ToolConfigInput.safeParse({ ...DEFAULT_TOOL_CONFIG, ...(row.value as Record<string, unknown>) });
  if (!parsed.success) return { ...DEFAULT_TOOL_CONFIG, nhom: [...DEFAULT_TOOL_CONFIG.nhom] };
  return parsed.data;
}
