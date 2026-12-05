// M30-11 (docs/63 mục 3.5, 4.7, 4.8; PL-17, PL-45 — CHUA-DOI-CHIEU): cấu hình lịch. Khóa AppSetting `lich`.
// Đồng bộ ra lịch ngoài (Google, Outlook) mặc định TẮT: bật là đưa tiêu đề họp, hạn việc ra máy chủ bên ngoài.
// Mốc nhắc họp nằm ở cấu hình `cuocHop` (M30-8), không lặp lại ở đây.
// Giá trị hỏng hoặc thiếu thì về mặc định của từng trường, không nới quy tắc.
import type { PrismaService } from '../prisma/prisma.service.js';

export const LICH_SETTING_KEY = 'lich';

export const LICH_EXTERNAL_NOTE =
  'Khi bật, tiêu đề cuộc họp và hạn việc của người dùng sẽ được máy chủ của Google hoặc Microsoft đọc định kỳ — là dữ liệu đi ra ngoài công ty (PL-17, PL-45, CHUA-DOI-CHIEU). Chỉ bật sau khi 368 quyết định.';

export interface LichConfig {
  /** Cho phép tạo và đọc đường dẫn iCalendar. Mặc định tắt (PL-45). */
  dongBoRaNgoai: boolean;
  /** Khoảng đưa vào đường dẫn lịch: số ngày trước hôm nay. */
  ngayTruoc: number;
  /** Khoảng đưa vào đường dẫn lịch: số ngày sau hôm nay. */
  ngaySau: number;
  /** Mọi thành viên đơn vị xem được lịch đơn vị (chỉ ghi "Vắng"). Mặc định bật. */
  thanhVienXemLichDonVi: boolean;
}

export const DEFAULT_LICH_CONFIG: LichConfig = {
  dongBoRaNgoai: false,
  ngayTruoc: 30,
  ngaySau: 180,
  thanhVienXemLichDonVi: true,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function intIn(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

/** Đọc cấu hình đã lưu. Chỉ đúng giá trị `true` mới bật đồng bộ ra ngoài. */
export function lichConfigFrom(value: unknown): LichConfig {
  const stored = isRecord(value) ? value : {};
  const base = DEFAULT_LICH_CONFIG;
  return {
    dongBoRaNgoai: stored.dongBoRaNgoai === true,
    ngayTruoc: intIn(stored.ngayTruoc, 0, 366, base.ngayTruoc),
    ngaySau: intIn(stored.ngaySau, 1, 731, base.ngaySau),
    thanhVienXemLichDonVi: typeof stored.thanhVienXemLichDonVi === 'boolean' ? stored.thanhVienXemLichDonVi : base.thanhVienXemLichDonVi,
  };
}

export async function lichConfig(db: Pick<PrismaService, 'appSetting'>): Promise<LichConfig> {
  const row = await db.appSetting.findUnique({ where: { key: LICH_SETTING_KEY } });
  return lichConfigFrom(row?.value);
}
