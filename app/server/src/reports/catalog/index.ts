// M25-1 (docs/58 mục B.3, B.6): sổ đăng ký trong mã cho các báo cáo dựng sẵn.
// Báo cáo của phân hệ chưa làm thì không đăng ký. Khi làm M25-2, M25-3, M25-4 chỉ cần thêm định nghĩa vào đây.

import type { UserContext } from '../../access/user-context.js';
import { allowedByRoleConfig, type ReportConfig } from '../report-config.js';
import { REPORT_GROUP_LABELS, REPORT_GROUPS, type ReportDefinition, type ReportGroupCode } from '../report-types.js';
import { annualBusinessReport } from './annual-business.report.js';
import { annualPlanReport } from './annual-plan.report.js';
import { contractChangeReport } from './contract-change.report.js';
import { monthlyOutputReport } from './monthly-output.report.js';
import { paymentAdvanceMonthlyReport } from './payment-advance-monthly.report.js';
import { stockPeriodReport } from './stock-period.report.js';
import { subcontractComparisonReport } from './subcontract-comparison.report.js';
import { technicalStockReport } from './technical-stock.report.js';
import { weeklyProjectReport } from './weekly-project.report.js';

const REGISTRY: ReportDefinition[] = [];

/** Đăng ký một báo cáo dựng sẵn vào danh mục trong mã (chặn trùng mã). */
export function registerReport(report: ReportDefinition): void {
  if (REGISTRY.some((r) => r.ma === report.ma)) {
    throw new Error(`Báo cáo mã "${report.ma}" đã được đăng ký.`);
  }
  REGISTRY.push(report);
}

/** Toàn bộ báo cáo đã đăng ký. */
export function allReports(): readonly ReportDefinition[] {
  return REGISTRY;
}

/** Tìm một báo cáo theo mã (không phân biệt hoa thường). */
export function findReport(code: string): ReportDefinition | null {
  const normalized = code.trim().toUpperCase();
  return REGISTRY.find((r) => r.ma === normalized) ?? null;
}

/**
 * Danh sách báo cáo mà `me` được phép thấy và chạy:
 * - Phải thỏa điều kiện quyền của báo cáo ở ít nhất một dự án (`report.coTheChay(me)` — docs/58 mục B.6).
 * - Phải thỏa cấu hình `baoCao.hienTheoVaiTro` nếu quản trị đã cấu hình cho mã báo cáo đó.
 */
export function visibleReportsFor(
  me: UserContext,
  config: ReportConfig,
  filter: { nhom?: ReportGroupCode; tim?: string } = {},
): ReportDefinition[] {
  const q = filter.tim?.trim().toLowerCase();
  return REGISTRY.filter((report) => {
    if (!report.coTheChay(me)) return false;
    if (!allowedByRoleConfig(me, report.ma, config, null)) return false;
    if (filter.nhom && report.nhom !== filter.nhom) return false;
    if (q) {
      const hay = `${report.ma} ${report.ten} ${report.moTa} ${REPORT_GROUP_LABELS[report.nhom]}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** Dựng phản hồi danh mục báo cáo kèm 6 nhóm chuẩn (có số lượng báo cáo hiện được trong từng nhóm). */
export function buildCatalogView(
  me: UserContext,
  config: ReportConfig,
  filter: { nhom?: ReportGroupCode; tim?: string } = {},
) {
  const visibleAll = visibleReportsFor(me, config);
  const filtered = visibleReportsFor(me, config, filter);
  const countByGroup = new Map<ReportGroupCode, number>();
  for (const r of visibleAll) countByGroup.set(r.nhom, (countByGroup.get(r.nhom) ?? 0) + 1);

  return {
    nhom: REPORT_GROUPS.map((g) => ({
      ma: g.ma,
      ten: g.ten,
      thuTu: g.thuTu,
      soBaoCao: countByGroup.get(g.ma) ?? 0,
    })),
    baoCao: filtered.map((r) => ({
      ma: r.ma,
      ten: r.ten,
      nhom: r.nhom,
      tenNhom: REPORT_GROUP_LABELS[r.nhom],
      moTa: r.moTa,
      cachTinh: r.cachTinh,
      thamSo: r.thamSo,
      quyenCan: r.quyenCan,
      coDuLieuNhayCam: r.nhomNhayCam !== null,
      nhomNhayCam: r.nhomNhayCam,
    })),
  };
}

// Đăng ký các báo cáo đã triển khai:
// - M25-1: báo cáo số 5 — Tồn kho trong kỳ (TON_KHO_KY).
// - M25-3: báo cáo số 3 — So sánh khối lượng giao – nhận (SO_SANH_GIAO_NHAN).
// - M25-4: báo cáo số 1 — Báo cáo tuần của dự án (TUAN_DU_AN).
// - M25-2: báo cáo số 2 — Sản lượng thi công tháng (SAN_LUONG_THANG, dùng hàm M21-3) và số 4 — Phát sinh so hợp đồng (PHAT_SINH_SO_HOP_DONG).
registerReport(weeklyProjectReport);
registerReport(monthlyOutputReport);
registerReport(subcontractComparisonReport);
registerReport(contractChangeReport);
registerReport(stockPeriodReport);
// - M32-9 (docs/67 mục 4.5 điểm 1): nhóm MAU_CONG_TY — Tổng hợp sản xuất kinh doanh năm (TONG_HOP_SXKD_NAM).
registerReport(annualBusinessReport);
// M32-10 (docs/67 mục 4.5 điểm 2): nhóm MAU_CONG_TY — Thanh toán và tạm ứng – hoàn ứng theo tháng (THANH_TOAN_TAM_UNG_THANG).
registerReport(paymentAdvanceMonthlyReport);
// M32-14 (docs/67 mục 4.5 điểm 4): nhóm MAU_CONG_TY — Tồn kho vật tư kỹ thuật theo công trình (TON_KHO_VAT_TU_CONG_TRINH).
registerReport(technicalStockReport);
// - M32-11 (docs/67 mục 4.5 điểm 3): nhóm MAU_CONG_TY — Kế hoạch sản xuất kinh doanh năm (KE_HOACH_SXKD_NAM).
registerReport(annualPlanReport);
