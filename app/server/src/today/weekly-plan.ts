// M26-1 (docs/58 mục C.1, A.4.5): khối kế hoạch tuần này trên trang Hôm nay.
// M12-13 chưa có bảng PeriodPlan. Chưa đăng ký hàm thì trả rỗng kèm ghi chú, không bịa số từ tiến độ.
// Khi M12-13 có: chỉ kế hoạch trạng thái DA_GIAO, của dự án người dùng có vai trò, mới được đưa vào đây.
import type { SourceContext } from './task-sources.js';
import { currentWeek } from './task-item.js';

export interface WeekPlanItem {
  projectId: string;
  contractId: string;
  title: string;
}

type WeekPlanLoader = (ctx: SourceContext) => Promise<WeekPlanItem[]>;

let loader: WeekPlanLoader | null = null;

/** M12-13 gọi khi phân hệ kế hoạch kỳ đã có. Truyền null để gỡ. */
export function registerWeeklyPlanLoader(next: WeekPlanLoader | null): void {
  loader = next;
}

export async function loadWeeklyPlan(ctx: SourceContext): Promise<{ coPhanHe: boolean; ghiChu: string | null; tu: Date; den: Date; keHoach: { duAnId: string; hopDongId: string; tieuDe: string }[] }> {
  const week = currentWeek(ctx.today);
  if (!loader) {
    return { coPhanHe: false, ghiChu: 'Phân hệ kế hoạch kỳ chưa có.', tu: week.from, den: week.to, keHoach: [] };
  }
  try {
    const plans = await loader(ctx);
    return {
      coPhanHe: true,
      ghiChu: null,
      tu: week.from,
      den: week.to,
      keHoach: plans.map((plan) => ({ duAnId: plan.projectId, hopDongId: plan.contractId, tieuDe: plan.title })),
    };
  } catch {
    return { coPhanHe: true, ghiChu: 'Không tải được kế hoạch tuần.', tu: week.from, den: week.to, keHoach: [] };
  }
}
