// M31-1b (docs/64 mục 3.4, 4.1, 4.2, 5): cấu hình AppSetting khóa `chatLuong` — quy trình nội bộ của 368, giá trị mặc định do phiên
// tự động đặt theo đặc tả (chờ 368 chốt — docs/64 mục 9), sửa ở Quản trị → Chất lượng (quyền CHAT_LUONG_MAU).
// - duyetLaiKhiSua: kế hoạch đã HIEU_LUC sửa thì quay về NHAP để trình duyệt lại (mặc định TẮT — sửa thẳng, ghi AuditLog).
// - tuMoNcrKhiKhongDat: phiếu kiểm tra chất lượng KHONG_DAT tự mở NCR (mặc định TẮT; dùng từ M31-2).
// - nhomNguyenNhan: nhóm nguyên nhân của NCR (dùng từ M31-3).
// - hanSuaNgayMacDinh: M31-2 — số ngày (lịch) từ ngày kiểm tra đến hạn sửa của tồn tại chất lượng tự mở từ phiếu KHONG_DAT (mặc định 7,
//   phần mềm tự đặt, chờ 368 chốt).
// - nhomHoSoHoanThanh: M31-4 — các nhóm của hồ sơ chất lượng hạng mục được tính khi tự gom cho mục hồ sơ hoàn thành nguồn
//   HO_SO_CHAT_LUONG (mặc định: chấp thuận điểm dừng, phiếu kiểm tra, thí nghiệm, NCR — phần mềm tự đặt, chờ 368 chốt).
// Không có tham số pháp lý nào ở đây (PL-77 nằm ở bộ quy tắc pháp lý, luôn CANH_BAO).
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_COMPLETION_GROUPS, DOSSIER_GROUPS, type DossierGroup } from './quality-dossier.js';

export const QUALITY_SETTING_KEY = 'chatLuong';

export interface QualityConfig {
  duyetLaiKhiSua: boolean;
  tuMoNcrKhiKhongDat: boolean;
  nhomNguyenNhan: string[];
  hanSuaNgayMacDinh: number;
  nhomHoSoHoanThanh: DossierGroup[];
}

export const DEFAULT_QUALITY_CONFIG: QualityConfig = {
  duyetLaiKhiSua: false,
  tuMoNcrKhiKhongDat: false,
  nhomNguyenNhan: ['Vật liệu', 'Tay nghề', 'Biện pháp thi công', 'Thiết bị', 'Hồ sơ thiết kế', 'Khác'],
  hanSuaNgayMacDinh: 7,
  nhomHoSoHoanThanh: [...DEFAULT_COMPLETION_GROUPS],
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
    nhomHoSoHoanThanh: z
      .array(z.enum(DOSSIER_GROUPS))
      .min(1, 'Chọn ít nhất một nhóm hồ sơ chất lượng cho mục hồ sơ hoàn thành.')
      .max(DOSSIER_GROUPS.length)
      .refine((arr) => new Set(arr).size === arr.length, 'Các nhóm hồ sơ chất lượng không được trùng nhau.')
      // Màn hình cũ chưa gửi trường này: lấy mặc định.
      .default(() => [...DEFAULT_COMPLETION_GROUPS]),
  })
  .strict();

const fresh = (): QualityConfig => ({ ...DEFAULT_QUALITY_CONFIG, nhomNguyenNhan: [...DEFAULT_QUALITY_CONFIG.nhomNguyenNhan], nhomHoSoHoanThanh: [...DEFAULT_QUALITY_CONFIG.nhomHoSoHoanThanh] });

export async function qualityConfig(prisma: Pick<PrismaService, 'appSetting'>): Promise<QualityConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: QUALITY_SETTING_KEY } });
  return qualityConfigFrom(row?.value);
}

/** Đọc giá trị đã lưu; thiếu hoặc sai dạng thì lấy mặc định. */
export function qualityConfigFrom(value: unknown): QualityConfig {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fresh();
  const parsed = QualityConfigInput.safeParse({ ...fresh(), ...(value as Record<string, unknown>) });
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

export interface HoldCheckLine {
  boqLineKey: string | null;
  wbsNodeId: string | null;
  location: string | null;
  hasQuantity: boolean;
}

export interface HoldCheckItem {
  id: string;
  planId: string;
  wbsNodeId: string | null;
  boqLineKey: string | null;
  sortOrder: number;
  pointType: string;
  content: string;
}

/**
 * M31-3b (docs/64 mục 4.1; PL-77 — CANH_BAO, chưa đối chiếu): cảnh báo khi nhật ký có khối lượng của BƯỚC SAU một điểm dừng chưa được
 * tư vấn giám sát chấp thuận ở cùng vị trí/đợt. "Bước sau" = dòng nhật ký có khối lượng, gắn dòng BOQ trùng một mục kế hoạch X;
 * điểm dừng cần chấp thuận = các mục DIEM_DUNG cùng kế hoạch, cùng hạng mục, thứ tự nhỏ hơn X. Dòng không ghi vị trí thì không xét
 * (chấp thuận ghi theo vị trí/đợt). Không bao giờ chặn.
 */
export function holdWarningsForDiary(
  lines: readonly HoldCheckLine[],
  items: readonly HoldCheckItem[],
  holds: readonly { planItemId: string; locationKey: string; result: string; decidedAt: Date; createdAt: Date }[],
): string[] {
  const out = new Set<string>();
  for (const line of lines) {
    if (!line.hasQuantity || !line.boqLineKey || !line.location?.trim()) continue;
    const steps = items.filter((x) => x.boqLineKey === line.boqLineKey && (!line.wbsNodeId || !x.wbsNodeId || x.wbsNodeId === line.wbsNodeId));
    for (const step of steps) {
      const before = items.filter((h) => h.pointType === 'DIEM_DUNG' && h.planId === step.planId && h.wbsNodeId === step.wbsNodeId && h.sortOrder < step.sortOrder && h.id !== step.id);
      for (const h of before) {
        if (holdReleased(holds.filter((r) => r.planItemId === h.id), line.location)) continue;
        out.add(`PL-77 (cảnh báo, chưa đối chiếu): chưa có chấp thuận điểm dừng của tư vấn giám sát cho "${h.content}" tại "${line.location.trim()}" trước khi thi công "${step.content}".`);
      }
    }
  }
  return [...out];
}
