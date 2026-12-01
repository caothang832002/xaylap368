// M20-1 (docs/53 mục 4.1–4.3, 5): cấu hình giao việc. Khóa AppSetting `giaoViec`.
// Giá trị hỏng hoặc thiếu thì về mặc định, không nới quy tắc.
import type { PrismaService } from '../prisma/prisma.service.js';
import type { WorkCalendar } from './work-calendar.js';

export const GIAO_VIEC_SETTING_KEY = 'giaoViec';

export interface GiaoViecConfig extends WorkCalendar {
  /** Quản lý trực tiếp hoặc chỉ huy / giám đốc dự án giao thì người nhận không phải bấm nhận. */
  tuNhanKhiQuanLyGiao: boolean;
  /** Giờ làm việc chờ nhận trước khi nhắc (M20-2 dùng). */
  gioChoNhan: number;
  /** Ngày làm việc chờ duyệt gia hạn trước khi nhắc (M20-2). Không tự duyệt. */
  ngayChoDuyetGiaHan: number;
  /** N: quá 2N ngày làm việc chưa duyệt kết quả thì tự hoàn thành. */
  ngayChoDuyetKetQua: number;
  tuHoanThanh: boolean;
  /** Mốc nhắc trước hạn, số ngày làm việc (M20-2). */
  mocNhacNgay: number;
  /** M30-3 (docs/63 mục 4.3): việc đang làm chưa báo tiến độ quá bấy nhiêu ngày làm việc thì nhắc. null = không nhắc. */
  nhacBaoTienDoSauNgay: number | null;
}

export const DEFAULT_GIAO_VIEC_CONFIG: GiaoViecConfig = {
  tuNhanKhiQuanLyGiao: true,
  gioChoNhan: 24,
  ngayChoDuyetGiaHan: 2,
  ngayChoDuyetKetQua: 3,
  tuHoanThanh: true,
  mocNhacNgay: 1,
  nhacBaoTienDoSauNgay: null,
  ngayLamViec: [1, 2, 3, 4, 5],
  ngayNghi: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function intIn(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** Thiếu, rỗng, null hoặc không phải số nguyên 1..60 thì không nhắc. */
function reminderDays(value: unknown): number | null {
  if (value == null || value === '') return null;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 60 ? value : null;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Đọc cấu hình đã lưu. Từng trường sai kiểu thì lấy mặc định của trường đó. */
export function giaoViecConfigFrom(value: unknown): GiaoViecConfig {
  const stored = isRecord(value) ? value : {};
  const base = DEFAULT_GIAO_VIEC_CONFIG;
  const days = stored.ngayLamViec;
  const working = Array.isArray(days)
    ? [...new Set(days.filter((day): day is number => typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= 7))]
    : [];
  const holidays = stored.ngayNghi;
  const off = Array.isArray(holidays)
    ? [...new Set(holidays.filter((day): day is string => typeof day === 'string' && ISO_DAY.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00.000Z`)) && new Date(`${day}T00:00:00.000Z`).toISOString().slice(0, 10) === day))]
    : [];
  return {
    tuNhanKhiQuanLyGiao: bool(stored.tuNhanKhiQuanLyGiao, base.tuNhanKhiQuanLyGiao),
    gioChoNhan: intIn(stored.gioChoNhan, 0, 240, base.gioChoNhan),
    ngayChoDuyetGiaHan: intIn(stored.ngayChoDuyetGiaHan, 0, 60, base.ngayChoDuyetGiaHan),
    ngayChoDuyetKetQua: intIn(stored.ngayChoDuyetKetQua, 0, 60, base.ngayChoDuyetKetQua),
    tuHoanThanh: bool(stored.tuHoanThanh, base.tuHoanThanh),
    mocNhacNgay: intIn(stored.mocNhacNgay, 0, 60, base.mocNhacNgay),
    nhacBaoTienDoSauNgay: reminderDays(stored.nhacBaoTienDoSauNgay),
    ngayLamViec: working.length > 0 ? working : [...base.ngayLamViec],
    ngayNghi: off,
  };
}

export async function giaoViecConfig(db: Pick<PrismaService, 'appSetting'>): Promise<GiaoViecConfig> {
  const row = await db.appSetting.findUnique({ where: { key: GIAO_VIEC_SETTING_KEY } });
  return giaoViecConfigFrom(row?.value);
}
