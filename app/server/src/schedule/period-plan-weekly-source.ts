// M12-13 (docs/58 mục A.4.5, C.1): nối kế hoạch tuần đã giao (`DA_GIAO`) vào khối "Kế hoạch tuần này" của trang Hôm nay (M26-1).
// Chỉ kế hoạch loại TUAN, trạng thái DA_GIAO, giao với tuần hiện tại và thuộc dự án người dùng được xem (qua ctx.scoped).
import { currentWeek } from '../today/task-item.js';
import { registerWeeklyPlanLoader, type WeekPlanItem } from '../today/weekly-plan.js';

const vnDate = (date: Date) => `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;

registerWeeklyPlanLoader(async (ctx): Promise<WeekPlanItem[]> => {
  const week = currentWeek(ctx.today);
  const plans = await ctx.scoped.periodPlan.findMany({
    where: {
      kind: 'TUAN',
      status: 'DA_GIAO',
      fromDate: { lte: week.to },
      toDate: { gte: week.from },
    },
    select: {
      id: true,
      projectId: true,
      contractId: true,
      fromDate: true,
      toDate: true,
      version: true,
      _count: { select: { lines: true } },
    },
    orderBy: [{ fromDate: 'asc' }, { version: 'desc' }],
    take: 50,
  });
  if (!plans.length) return [];
  const contracts = await ctx.scoped.contract.findMany({
    where: { id: { in: [...new Set(plans.map((p) => p.contractId))] } },
    select: { id: true, number: true },
  });
  const contractNo = new Map(contracts.map((c) => [c.id, c.number]));
  return plans.map((p) => {
    const soHd = contractNo.get(p.contractId);
    const title = `Kế hoạch tuần ${vnDate(p.fromDate)} – ${vnDate(p.toDate)}${soHd ? ` (${soHd})` : ''} — pb ${p.version} (${p._count.lines} dòng)`;
    return { projectId: p.projectId, contractId: p.contractId, title };
  });
});
