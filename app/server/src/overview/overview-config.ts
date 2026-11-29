// TQ-3 (docs/58 mục D.2): cấu hình tổng quan bổ sung, khóa AppSetting `tongQuan`. Trọng số, ngưỡng nhật ký thiếu,
// khoản mục chi phí bắt buộc và thước đo sản lượng là cấu hình của 368 — có mặc định, không viết cứng vào luồng tính.
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service.js';

export const OVERVIEW_SETTING_KEY = 'tongQuan';

/** Cờ "dự án cần chú ý". Cờ của phân hệ chưa có trong phần mềm thì không đưa vào tập đang dùng. */
export const ATTENTION_FLAGS = ['noPhaiThuQuaHan', 'mocNguyCoTre', 'chamTienDoDo', 'chiPhiVuotDo', 'baoLanhQuaHan', 'thayDoiChoQua30Ngay', 'nhatKyThieu'] as const;
export type AttentionFlag = (typeof ATTENTION_FLAGS)[number];

export const FLAG_LABELS: Record<AttentionFlag, string> = {
  noPhaiThuQuaHan: 'Nợ phải thu quá hạn',
  mocNguyCoTre: 'Mốc hợp đồng có nguy cơ trễ',
  chamTienDoDo: 'Chậm tiến độ mức đỏ',
  chiPhiVuotDo: 'Chi phí vượt mức đỏ',
  baoLanhQuaHan: 'Bảo lãnh quá hạn',
  thayDoiChoQua30Ngay: 'Thay đổi hợp đồng chờ chấp thuận quá hạn',
  nhatKyThieu: 'Nhật ký thiếu ngày làm việc',
};

/** Thước đo mẫu số của tỷ lệ đề nghị / sản lượng. Mặc định là nghiệm thu đã chấp nhận (M3). */
export const OUTPUT_MEASURES = ['NGHIEM_THU', 'NHAT_KY_XAC_NHAN', 'THANH_TOAN_CHOT'] as const;
export type OutputMeasure = (typeof OUTPUT_MEASURES)[number];

const Weight = z.number().int().min(0).max(1000);

export const OverviewConfigInput = z.object({
  chuY: z.object({
    noPhaiThuQuaHan: Weight,
    mocNguyCoTre: Weight,
    chamTienDoDo: Weight,
    chiPhiVuotDo: Weight,
    baoLanhQuaHan: Weight,
    thayDoiChoQua30Ngay: Weight,
    nhatKyThieu: Weight,
  }),
  /** Số ngày làm việc liên tiếp không có nhật ký gốc thì nhắc chỉ huy trưởng. */
  nguongThieuNhatKy: z.number().int().min(1).max(60),
  /** Khoản mục bắt buộc khi xét "đủ dữ liệu chi phí" — chỉ tính khoản có dự toán > 0. */
  khoanMucBatBuoc: z.array(z.string().trim().min(1).max(30)).max(30),
  thuocDoSanLuong: z.enum(OUTPUT_MEASURES),
  /** Thay đổi chờ chấp thuận lâu hơn số ngày này thì bật cờ (không tính đúng bằng). */
  soNgayChoThayDoi: z.number().int().min(1).max(3650),
  soDuAnXepHang: z.number().int().min(1).max(50),
});
export type OverviewConfig = z.infer<typeof OverviewConfigInput>;

/** Mặc định docs/58 mục D.2: nợ quá hạn 3, mốc nguy cơ trễ 3, chậm đỏ 2, vượt chi phí đỏ 2, bảo lãnh quá hạn 2, thay đổi chờ quá 30 ngày 1, nhật ký thiếu 1. */
export const DEFAULT_OVERVIEW_CONFIG: OverviewConfig = {
  chuY: {
    noPhaiThuQuaHan: 3,
    mocNguyCoTre: 3,
    chamTienDoDo: 2,
    chiPhiVuotDo: 2,
    baoLanhQuaHan: 2,
    thayDoiChoQua30Ngay: 1,
    nhatKyThieu: 1,
  },
  nguongThieuNhatKy: 2,
  khoanMucBatBuoc: ['VL', 'NC', 'MTC', 'TP'],
  thuocDoSanLuong: 'NGHIEM_THU',
  soNgayChoThayDoi: 30,
  soDuAnXepHang: 5,
};

/** Cấu hình thiếu hoặc hỏng thì dùng mặc định (một giá trị lạ không làm hỏng tổng quan). */
export function overviewConfigOf(stored: unknown): OverviewConfig {
  const value = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  const chuY = value.chuY && typeof value.chuY === 'object' ? (value.chuY as Record<string, unknown>) : {};
  const parsed = OverviewConfigInput.safeParse({
    ...DEFAULT_OVERVIEW_CONFIG,
    ...value,
    chuY: { ...DEFAULT_OVERVIEW_CONFIG.chuY, ...chuY },
  });
  return parsed.success ? parsed.data : DEFAULT_OVERVIEW_CONFIG;
}

export async function overviewConfig(prisma: PrismaService): Promise<OverviewConfig> {
  const setting = await prisma.appSetting.findUnique({ where: { key: OVERVIEW_SETTING_KEY } });
  return overviewConfigOf(setting?.value);
}
