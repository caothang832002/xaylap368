// M19-5 (docs/52 mục 3.5): cấu hình lương — khóa AppSetting `luong`. Phần riêng của 368 là cấu hình, không viết cứng (CLAUDE.md).
// Giá trị hỏng hoặc thiếu thì về mặc định của từng trường. Mặc định do phiên tự động đặt để chạy thử, 368 sửa.
import type { PrismaService } from '../prisma/prisma.service.js';

export const LUONG_SETTING_KEY = 'luong';

export interface LuongConfig {
  /** Công chuẩn: THEO_LICH — số ngày làm việc của tháng theo lịch (mặc định); CO_DINH — số cố định 368 nhập. */
  congChuan: 'THEO_LICH' | 'CO_DINH';
  /** Công chuẩn cố định, phần vạn (dùng khi congChuan = CO_DINH). */
  congChuanCoDinhPhanVan: number | null;
  /** Ngày chốt công trong tháng (tham khảo cho lịch nhắc; chưa dùng để chặn). */
  ngayChotCong: number;
  /** Số giờ một công — quy đổi lương theo giờ của hợp đồng sang công (mặc định 8, 368 sửa). */
  soGioMotCong: number;
  /** Mã thành phần mặc định gợi ý khi lập kỳ (để trống = mọi thành phần đang dùng). */
  thanhPhanMacDinh: string[];
  /** Mẫu phiếu lương: null = bố cục riêng của phần mềm. */
  mauPhieuLuong: string | null;
  /**
   * M19-6 (docs/52 mục 4.8): cách ghi chi phí lương vào sổ chi phí M12. CHI_GIAN_TIEP (mặc định): khi chốt kỳ, lương của người không có
   * công từ thẻ M13 trong tháng phân bổ về dự án theo điều động, ghi khoản mục của nguồn BANG_LUONG; KHONG_GHI: không ghi sổ dự án.
   */
  ghiChiPhi: 'CHI_GIAN_TIEP' | 'KHONG_GHI';
}

export const DEFAULT_LUONG_CONFIG: LuongConfig = {
  congChuan: 'THEO_LICH',
  congChuanCoDinhPhanVan: null,
  ngayChotCong: 1,
  soGioMotCong: 8,
  thanhPhanMacDinh: [],
  mauPhieuLuong: null,
  ghiChiPhi: 'CHI_GIAN_TIEP',
};

const intIn = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);

export function luongConfigFrom(value: unknown): LuongConfig {
  const s = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const fixed = intIn(s.congChuanCoDinhPhanVan, 10_000, 31 * 10_000);
  const mode = s.congChuan === 'CO_DINH' && fixed !== null ? 'CO_DINH' : 'THEO_LICH';
  return {
    congChuan: mode,
    congChuanCoDinhPhanVan: fixed,
    ngayChotCong: intIn(s.ngayChotCong, 1, 31) ?? DEFAULT_LUONG_CONFIG.ngayChotCong,
    soGioMotCong: intIn(s.soGioMotCong, 1, 24) ?? DEFAULT_LUONG_CONFIG.soGioMotCong,
    thanhPhanMacDinh: Array.isArray(s.thanhPhanMacDinh) ? s.thanhPhanMacDinh.filter((x): x is string => typeof x === 'string').slice(0, 100) : [],
    mauPhieuLuong: typeof s.mauPhieuLuong === 'string' && s.mauPhieuLuong.trim() ? s.mauPhieuLuong.trim().slice(0, 200) : null,
    ghiChiPhi: s.ghiChiPhi === 'KHONG_GHI' ? 'KHONG_GHI' : 'CHI_GIAN_TIEP',
  };
}

export async function luongConfig(db: Pick<PrismaService, 'appSetting'>): Promise<LuongConfig> {
  const row = await db.appSetting.findUnique({ where: { key: LUONG_SETTING_KEY } });
  return luongConfigFrom(row?.value);
}
