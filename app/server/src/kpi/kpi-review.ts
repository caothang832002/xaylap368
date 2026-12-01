// M20-6b (docs/53 mục 3.3, 4.6; kiểm thử M20 số 11, 12 phần phân bổ): ba bước đánh giá KPI cá nhân — hàm thuần.
// - Các bước TU_DANH_GIA, QUAN_LY_DANH_GIA, DUYET lưu riêng (KpiPersonalReview), mỗi vòng (mỗi lần chốt kỳ) mỗi bước đúng một bản ghi,
//   không sửa, không ghi đè. Trả lại rồi chốt lại thì sang vòng mới; các bước vòng cũ giữ nguyên để xem.
// - Hạn bước = ngày cuối kỳ + số ngày cấu hình `kpiCaNhan.hanBuoc` (hết ngày theo giờ Việt Nam). Quá hạn chỉ nhắc, không tự chuyển bước.
// - Quản lý đánh giá trước khi nhân viên tự đánh giá: chỉ được khi đã quá hạn bước tự đánh giá (để nhân viên không chặn mãi được quy trình).
// - Tỷ lệ phân bổ xếp loại (`kpiCaNhan.phanBo`) vượt khuyến nghị: chỉ cảnh báo người duyệt, không chặn.
import { addCalendarDays, endOfVnDay } from '../work/work-calendar.js';
import type { KpiCaNhanConfig } from './kpi-personal.js';

export const REVIEW_STEPS = ['TU_DANH_GIA', 'QUAN_LY_DANH_GIA', 'DUYET'] as const;
export type ReviewStep = (typeof REVIEW_STEPS)[number];

export const REVIEW_STEP_LABELS: Record<ReviewStep, string> = {
  TU_DANH_GIA: 'Nhân viên tự đánh giá',
  QUAN_LY_DANH_GIA: 'Quản lý trực tiếp đánh giá',
  DUYET: 'Duyệt',
};

/** Hạn của các bước: hết ngày (giờ Việt Nam) của ngày cuối kỳ + số ngày cấu hình. */
export function stepDeadlines(config: KpiCaNhanConfig, toIso: string): Record<ReviewStep, Date> {
  return {
    TU_DANH_GIA: endOfVnDay(addCalendarDays(toIso, config.hanBuoc.tuDanhGia)),
    QUAN_LY_DANH_GIA: endOfVnDay(addCalendarDays(toIso, config.hanBuoc.quanLy)),
    DUYET: endOfVnDay(addCalendarDays(toIso, config.hanBuoc.duyet)),
  };
}

/**
 * Lý do chưa ghi được bước quản lý (null = được). Có bước tự đánh giá (cấu hình) mà nhân viên chưa làm ở vòng này thì phải chờ đến hết hạn
 * bước tự đánh giá.
 */
export function managerStepBlocked(config: KpiCaNhanConfig, toIso: string, selfDone: boolean, now: Date): string | null {
  if (!config.coTuDanhGia || selfDone) return null;
  const deadline = stepDeadlines(config, toIso).TU_DANH_GIA;
  if (now.getTime() > deadline.getTime()) return null;
  return `Nhân viên chưa tự đánh giá; quản lý đánh giá được sau khi nhân viên tự đánh giá hoặc sau hạn tự đánh giá (${addCalendarDays(toIso, config.hanBuoc.tuDanhGia)}).`;
}

/** Bước đang chờ của một vòng (để nhắc quá hạn và hiện trên màn hình). null = đã xong cả ba bước. */
export function pendingStep(config: KpiCaNhanConfig, done: ReadonlySet<ReviewStep>): ReviewStep | null {
  if (config.coTuDanhGia && !done.has('TU_DANH_GIA') && !done.has('QUAN_LY_DANH_GIA')) return 'TU_DANH_GIA';
  if (!done.has('QUAN_LY_DANH_GIA')) return 'QUAN_LY_DANH_GIA';
  if (!done.has('DUYET')) return 'DUYET';
  return null;
}

/**
 * Cảnh báo tỷ lệ phân bổ xếp loại trong một đơn vị, một kỳ: số người ở một mức × 10.000 vượt (tối đa phần vạn × tổng số người có xếp
 * loại) thì cảnh báo. Người chưa có xếp loại không tính vào tổng. Cấu hình trống thì không kiểm.
 */
export function allocationWarnings(phanBo: KpiCaNhanConfig['phanBo'], grades: readonly (string | null)[]): string[] {
  const graded = grades.filter((g): g is string => g !== null);
  if (!phanBo.length || !graded.length) return [];
  const count = new Map<string, number>();
  for (const g of graded) count.set(g, (count.get(g) ?? 0) + 1);
  const out: string[] = [];
  for (const rule of phanBo) {
    const n = count.get(rule.xepLoai) ?? 0;
    if (n * 10_000 > rule.toiDaPhanVan * graded.length) {
      const pct = (rule.toiDaPhanVan / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
      out.push(`Mức "${rule.xepLoai}": ${n}/${graded.length} người, vượt tỷ lệ khuyến nghị tối đa ${pct}% (chỉ cảnh báo, không chặn).`);
    }
  }
  return out;
}
