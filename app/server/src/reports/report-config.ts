// M25-1 (docs/58 mục B.3): cấu hình báo cáo dựng sẵn (AppSetting khóa `baoCao`).
// - `hienTheoVaiTro`: báo cáo nào hiện cho vai trò nào ngoài quyền (mặc định `{}` = theo quyền của báo cáo).
// - `soDongToiDaXuatExcel`: số dòng tối đa cho mỗi lần xuất Excel (mặc định 50.000).
// - `boCuc` (M32-8, docs/67 mục 3.5): mã báo cáo → bố cục Excel; không có thì dùng bố cục mặc định (mọi cột, tiêu đề một tầng).

import { z } from 'zod';
import { EXTERNAL_ROLES } from '../access/external-access.js';
import type { UserContext } from '../access/user-context.js';
import { Role } from '../generated/prisma/enums.js';
import { LayoutInput, parseLayout, type ReportLayout } from './report-layout.js';

export const REPORT_SETTING_KEY = 'baoCao';
export const DEFAULT_MAX_EXCEL_ROWS = 50_000;
export const MAX_ALLOWED_EXCEL_ROWS = 200_000;

const INTERNAL_ROLES = Object.values(Role).filter((r) => !(EXTERNAL_ROLES as readonly string[]).includes(r)) as Role[];
const INTERNAL_ROLE_SET = new Set<string>(INTERNAL_ROLES);

export interface ReportConfig {
  /** Mã báo cáo → danh sách vai trò nội bộ được phép thấy/chạy (không có khóa = mặc định theo quyền báo cáo). */
  hienTheoVaiTro: Record<string, Role[]>;
  /** Số dòng tối đa khi xuất Excel (mặc định 50.000). */
  soDongToiDaXuatExcel: number;
  /** M32-8: bố cục Excel theo mã báo cáo (mã cột lạ đã bị loại khi lưu). */
  boCuc: Record<string, ReportLayout>;
}

export const DEFAULT_REPORT_CONFIG: ReportConfig = {
  hienTheoVaiTro: {},
  soDongToiDaXuatExcel: DEFAULT_MAX_EXCEL_ROWS,
  boCuc: {},
};

export const ReportConfigInput = z.object({
  hienTheoVaiTro: z
    .record(
      z.string().trim().min(1).max(80),
      z.array(z.nativeEnum(Role).refine((r) => INTERNAL_ROLE_SET.has(r), 'Chỉ cấu hình vai trò nội bộ cho báo cáo.')),
    )
    .optional(),
  soDongToiDaXuatExcel: z.number().int().min(1).max(MAX_ALLOWED_EXCEL_ROWS).optional(),
  boCuc: z.record(z.string().trim().min(1).max(80), LayoutInput).optional(),
});

/** Đọc giá trị cấu hình từ AppSetting (trả về bản chuẩn hóa với giá trị mặc định cho phần thiếu). */
export function reportConfigOf(raw: unknown): ReportConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_REPORT_CONFIG, hienTheoVaiTro: {}, boCuc: {} };
  const obj = raw as Record<string, unknown>;
  const hienTheoVaiTro: Record<string, Role[]> = {};
  if (obj.hienTheoVaiTro && typeof obj.hienTheoVaiTro === 'object' && !Array.isArray(obj.hienTheoVaiTro)) {
    for (const [code, list] of Object.entries(obj.hienTheoVaiTro as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      const valid = [...new Set(list.filter((r): r is Role => typeof r === 'string' && INTERNAL_ROLE_SET.has(r)))];
      hienTheoVaiTro[code] = valid;
    }
  }
  const rawMax = obj.soDongToiDaXuatExcel;
  const soDongToiDaXuatExcel =
    typeof rawMax === 'number' && Number.isInteger(rawMax) && rawMax >= 1 && rawMax <= MAX_ALLOWED_EXCEL_ROWS
      ? rawMax
      : DEFAULT_MAX_EXCEL_ROWS;
  const boCuc: Record<string, ReportLayout> = {};
  if (obj.boCuc && typeof obj.boCuc === 'object' && !Array.isArray(obj.boCuc)) {
    for (const [code, value] of Object.entries(obj.boCuc as Record<string, unknown>)) {
      const layout = parseLayout(value);
      if (layout) boCuc[code] = layout;
    }
  }
  return { hienTheoVaiTro, soDongToiDaXuatExcel, boCuc };
}

/**
 * Kiểm tra cấu hình `hienTheoVaiTro` (ngoài quyền nghiệp vụ của báo cáo):
 * - Không khai báo khóa `reportCode` trong `hienTheoVaiTro` → mặc định theo quyền (trả true).
 * - Có khai báo mảng vai trò → người dùng phải giữ ít nhất một vai trò trong mảng đó
 *   (nếu `projectId` được chỉ định thì vai trò toàn công ty hoặc vai trò tại đúng `projectId`).
 */
export function allowedByRoleConfig(
  me: UserContext,
  reportCode: string,
  config: ReportConfig,
  projectId: string | null = null,
): boolean {
  if (!(reportCode in config.hienTheoVaiTro)) return true;
  const allowed = config.hienTheoVaiTro[reportCode];
  if (!allowed.length) return false;
  return me.roles.some((s) => allowed.includes(s.role) && (projectId === null || s.projectId === null || s.projectId === projectId));
}
