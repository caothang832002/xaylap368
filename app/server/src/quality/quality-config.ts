// M31-1b (docs/64 mục 3.4, 4.1, 4.2, 5): cấu hình AppSetting khóa `chatLuong` — quy trình nội bộ của 368, giá trị mặc định do phiên
// tự động đặt theo đặc tả (chờ 368 chốt — docs/64 mục 9), sửa ở Quản trị → Chất lượng (quyền CHAT_LUONG_MAU).
// - duyetLaiKhiSua: kế hoạch đã HIEU_LUC sửa thì quay về NHAP để trình duyệt lại (mặc định TẮT — sửa thẳng, ghi AuditLog).
// - tuMoNcrKhiKhongDat: phiếu kiểm tra chất lượng KHONG_DAT tự mở NCR (mặc định TẮT; dùng từ M31-2).
// - nhomNguyenNhan: nhóm nguyên nhân của NCR (dùng từ M31-3).
// - hanSuaNgayMacDinh: M31-2 — số ngày (lịch) từ ngày kiểm tra đến hạn sửa của tồn tại chất lượng tự mở từ phiếu KHONG_DAT (mặc định 7,
//   phần mềm tự đặt, chờ 368 chốt).
// Không có tham số pháp lý nào ở đây (PL-77 nằm ở bộ quy tắc pháp lý, luôn CANH_BAO).
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service.js';

export const QUALITY_SETTING_KEY = 'chatLuong';

export interface QualityConfig {
  duyetLaiKhiSua: boolean;
  tuMoNcrKhiKhongDat: boolean;
  nhomNguyenNhan: string[];
  hanSuaNgayMacDinh: number;
}

export const DEFAULT_QUALITY_CONFIG: QualityConfig = {
  duyetLaiKhiSua: false,
  tuMoNcrKhiKhongDat: false,
  nhomNguyenNhan: ['Vật liệu', 'Tay nghề', 'Biện pháp thi công', 'Thiết bị', 'Hồ sơ thiết kế', 'Khác'],
  hanSuaNgayMacDinh: 7,
};

export const QualityConfigInput = z
  .object({
    duyetLaiKhiSua: z.boolean(),
    tuMoNcrKhiKhongDat: z.boolean(),
    nhomNguyenNhan: z
      .array(z.string().trim().min(1, 'Tên nhóm nguyên nhân không được để trống.').max(100))
      .min(1, 'Cần ít nhất một nhóm nguyên nhân.')
      .max(30)
      .refine((arr) => new Set(arr.map((s) => s.toLowerCase())).size === arr.length, 'Tên các nhóm nguyên nhân không được trùng nhau.'),
    hanSuaNgayMacDinh: z.number().int().min(1, 'Hạn sửa ít nhất 1 ngày.').max(365),
  })
  .strict();

const fresh = (): QualityConfig => ({ ...DEFAULT_QUALITY_CONFIG, nhomNguyenNhan: [...DEFAULT_QUALITY_CONFIG.nhomNguyenNhan] });

export async function qualityConfig(prisma: Pick<PrismaService, 'appSetting'>): Promise<QualityConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: QUALITY_SETTING_KEY } });
  if (!row || typeof row.value !== 'object' || row.value === null || Array.isArray(row.value)) return fresh();
  const parsed = QualityConfigInput.safeParse({ ...fresh(), ...(row.value as Record<string, unknown>) });
  return parsed.success ? parsed.data : fresh();
}

/** Khóa so khớp vị trí/đợt của điểm dừng: bỏ khoảng trắng thừa, không phân biệt hoa thường. */
export function holdLocationKey(location: string): string {
  return location.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Điểm dừng đã được chấp thuận ở vị trí/đợt chưa (docs/64 mục 4.1): lấy lần ghi MỚI NHẤT của đúng vị trí; CHAP_THUAN mới tính.
 * Dùng cho cảnh báo PL-77 (CANH_BAO, không chặn) khi lập nhật ký bước sau, phiếu kiểm tra mục kế tiếp — nối ở M31-2, M31-3.
 */
export function holdReleased(rows: readonly { locationKey: string; result: string; decidedAt: Date; createdAt: Date }[], location: string): boolean {
  const key = holdLocationKey(location);
  const mine = rows.filter((r) => r.locationKey === key);
  if (!mine.length) return false;
  const latest = mine.reduce((a, b) => (b.decidedAt > a.decidedAt || (b.decidedAt.getTime() === a.decidedAt.getTime() && b.createdAt > a.createdAt) ? b : a));
  return latest.result === 'CHAP_THUAN';
}
