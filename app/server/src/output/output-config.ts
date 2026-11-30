// M21-1 (docs/54 mục 3.8, 4.2, 4.9): cấu hình dùng chung `sanLuong` trong AppSetting.
// Toàn bộ ngưỡng, cơ sở doanh thu, thước đo hoàn thành kế hoạch, giờ tính giá thành ngày và tầm nhìn huy động là cấu hình
// quản trị nội bộ của 368 (quyền SAN_LUONG_CAU_HINH toàn công ty), không viết cứng vào nghiệp vụ.
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service.js';

export const OUTPUT_SETTING_KEY = 'sanLuong';

/** Cơ sở doanh thu mặc định cho hiệu quả kinh doanh (docs/54 mục 3.8, 4.3). */
export const REVENUE_BASES = ['NGHIEM_THU', 'THANH_TOAN_CHOT', 'NHAT_KY_XAC_NHAN'] as const;
export type RevenueBasis = (typeof REVENUE_BASES)[number];

/** Thước đo sản lượng dùng để tính % hoàn thành kế hoạch (docs/54 mục 4.2). */
export const OUTPUT_MEASURES = ['NHAT_KY', 'NGHIEM_THU', 'THANH_TOAN_CHOT'] as const;
export type OutputMeasure = (typeof OUTPUT_MEASURES)[number];

/** Bộ nhóm khung ví dụ nạp sẵn ở migration (docs/54 mục 3.1). Danh sách loại công việc cụ thể do 368 nhập. */
export const DEFAULT_WORK_TYPE_GROUPS = [
  { code: 'NEN_DUONG', name: 'Nền đường', sortOrder: 1 },
  { code: 'MAT_DUONG', name: 'Mặt đường', sortOrder: 2 },
  { code: 'CAU_MO_TRU', name: 'Cầu — mố trụ', sortOrder: 3 },
  { code: 'CAU_NHIP', name: 'Cầu — kết cấu nhịp', sortOrder: 4 },
  { code: 'CONG', name: 'Cống', sortOrder: 5 },
  { code: 'ATGT', name: 'An toàn giao thông', sortOrder: 6 },
  { code: 'KHAC', name: 'Khác', sortOrder: 7 },
] as const;

const zHourMinute = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ tính giá thành ngày phải theo dạng HH:MM (00:00 đến 23:59).');

export const OutputConfigInput = z
  .object({
    /** Cơ sở doanh thu mặc định cho hiệu quả kinh doanh (mục 3.8, 4.3). */
    coSoDoanhThu: z.enum(REVENUE_BASES),
    /** Thước đo thực hiện dùng để tính % hoàn thành kế hoạch (mục 4.2, mặc định NHAT_KY). */
    thuocDoHoanThanhKeHoach: z.enum(OUTPUT_MEASURES).default('NHAT_KY'),
    /** Giờ tính giá thành ngày hằng ngày theo giờ Việt Nam (mục 3.8, mặc định 20:00). */
    gioTinhGiaThanhNgay: zHourMinute,
    /** Tự tính lại giá thành ngày khi nhật ký xác nhận, thẻ chấm công duyệt hoặc phiếu xuất ghi sổ (mục 3.8). */
    tinhLaiKhiCoSuKien: z.boolean(),
    /** Ngưỡng lệch giá thành ngày màu vàng — phần vạn vượt định mức/dự toán (mặc định 1000 = 10%). */
    nguongLechVangPhanVan: z.number().int().min(1).max(100_000),
    /** Ngưỡng lệch giá thành ngày màu đỏ — phần vạn vượt định mức/dự toán (mặc định 2000 = 20%). */
    nguongLechDoPhanVan: z.number().int().min(1).max(100_000),
    /** Số ngày lệch liên tiếp tối thiểu trước khi tạo nhắc (mục 3.8, mặc định 1). */
    soNgayLechLienTiepBao: z.number().int().min(1).max(30),
    /** Khối lượng tối thiểu để đánh giá lệch — phần vạn của khối lượng bình quân ngày dòng đó (mặc định 500 = 5%). */
    khoiLuongToiThieuPhanVan: z.number().int().min(0).max(10_000),
    /** Ngày trong tháng bắt đầu kiểm tra sản lượng tháng dưới kế hoạch để nhắc (mục 3.8, mặc định ngày 20). */
    ngayNhacSanLuongThang: z.number().int().min(1).max(28),
    /** Ngưỡng % hoàn thành kế hoạch tháng theo nhật ký — phần vạn; dưới mức này thì nhắc (mặc định 5000 = 50%). */
    nguongSanLuongThangPhanVan: z.number().int().min(1).max(10_000),
    /** Tỷ suất lãi gộp tối thiểu để tô màu — phần vạn. Mặc định null (trống — không tô; 368 tự nhập). */
    tySuatLaiGopToiThieuPhanVan: z.number().int().min(-10_000).max(10_000).nullable(),
    /** Tầm nhìn kế hoạch huy động nguồn lực (số tháng, mặc định 3). */
    tamNhinHuyDongThang: z.number().int().min(1).max(24),
    /** Số tuần đầu tiên chia chi tiết theo tuần trong kế hoạch huy động (mặc định 4). */
    soTuanChiaTuanHuyDong: z.number().int().min(1).max(12),
    /** Giờ chạy máy bình quân một ngày làm việc dùng để tính khả năng đáp ứng (mục 4.9, mặc định 8). */
    gioChayMayBinhQuanNgay: z.number().int().min(1).max(24).default(8),
  })
  .strict()
  .refine((v) => v.nguongLechDoPhanVan >= v.nguongLechVangPhanVan, 'Ngưỡng lệch đỏ không được thấp hơn ngưỡng lệch vàng.');

export type OutputConfig = z.infer<typeof OutputConfigInput>;

/** Mặc định theo docs/54 mục 3.8, 4.2, 4.9; quản trị sửa qua PUT /cau-hinh-san-luong. */
export const DEFAULT_OUTPUT_CONFIG: OutputConfig = {
  coSoDoanhThu: 'NGHIEM_THU',
  thuocDoHoanThanhKeHoach: 'NHAT_KY',
  gioTinhGiaThanhNgay: '20:00',
  tinhLaiKhiCoSuKien: true,
  nguongLechVangPhanVan: 1000,
  nguongLechDoPhanVan: 2000,
  soNgayLechLienTiepBao: 1,
  khoiLuongToiThieuPhanVan: 500,
  ngayNhacSanLuongThang: 20,
  nguongSanLuongThangPhanVan: 5000,
  tySuatLaiGopToiThieuPhanVan: null,
  tamNhinHuyDongThang: 3,
  soTuanChiaTuanHuyDong: 4,
  gioChayMayBinhQuanNgay: 8,
};

export function outputConfigOf(stored: unknown): OutputConfig {
  const merged = { ...DEFAULT_OUTPUT_CONFIG, ...(stored && typeof stored === 'object' ? stored : {}) };
  const parsed = OutputConfigInput.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_OUTPUT_CONFIG;
}

export async function outputConfig(prisma: PrismaService): Promise<OutputConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: OUTPUT_SETTING_KEY } });
  return outputConfigOf(row?.value);
}
