// TQ-3 (docs/58 mục D.2): đủ dữ liệu chi phí của một dự án trong một tháng. M12, M21, M22 gọi hàm này trước khi hiện lãi.
// Chưa đủ thì không hiện số lãi, hiện nhãn "chưa đủ dữ liệu chi phí" và các khoản mục còn thiếu.
// Việc M21-11 (màn hiệu quả) và trung tâm điều hành M22 chưa làm — hàm nằm ở đây để hai việc đó gọi, không viết công thức thứ hai.
// Tiền dự toán là số nguyên đồng. Không có phép chia.
import { BadRequestException } from '@nestjs/common';
import { overviewConfig } from '../overview/overview-config.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { codeDescendants, effectiveBudgetAt } from './cost-calc.js';
import { costCodes } from './cost-queries.js';

export const COST_INCOMPLETE_LABEL = 'chưa đủ dữ liệu chi phí';

export type CostCompletenessReason = 'DU' | 'THIEU_KHOAN_MUC' | 'CHUA_CO_DU_TOAN' | 'DA_CHOT';

export interface CostCompleteness {
  du: boolean;
  /** Null khi đủ dữ liệu. */
  nhan: string | null;
  lyDo: CostCompletenessReason;
  khoanMucThieu: { ma: string; ten: string }[];
}

export interface RequiredCostItem {
  ma: string;
  ten: string;
  coDuToan: boolean;
  coButToan: boolean;
}

/**
 * Đủ khi có dự toán đã duyệt và (tháng đã chốt, hoặc mọi khoản mục bắt buộc có dự toán > 0 đều có ít nhất một bút toán).
 * Không có dự toán đã duyệt thì luôn chưa đủ, kể cả khi tháng đã chốt. Chốt tháng không thay được việc chưa có dự toán.
 */
export function judgeCostCompleteness(input: { coDuToanDaDuyet: boolean; daChotThang: boolean; khoanMuc: readonly RequiredCostItem[] }): CostCompleteness {
  if (!input.coDuToanDaDuyet) return { du: false, lyDo: 'CHUA_CO_DU_TOAN', nhan: COST_INCOMPLETE_LABEL, khoanMucThieu: [] };
  if (input.daChotThang) return { du: true, lyDo: 'DA_CHOT', nhan: null, khoanMucThieu: [] };
  const missing = input.khoanMuc.filter((item) => item.coDuToan && !item.coButToan).map((item) => ({ ma: item.ma, ten: item.ten }));
  if (missing.length) return { du: false, lyDo: 'THIEU_KHOAN_MUC', nhan: COST_INCOMPLETE_LABEL, khoanMucThieu: missing };
  return { du: true, lyDo: 'DU', nhan: null, khoanMucThieu: [] };
}

function monthBounds(month: string): { start: Date; end: Date } {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new BadRequestException('Tháng phải có dạng YYYY-MM.');
  const start = new Date(`${month}-01T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 7) !== month) throw new BadRequestException('Tháng không tồn tại.');
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  return { start, end };
}

/**
 * `month` dạng YYYY-MM. Dự toán hiệu lực lấy tại ngày cuối tháng (cùng cách chọn phiên bản của M12).
 * Bút toán tính cả khoản mục con. Tháng đã chốt khi có bản ghi ProfitSnapshot trạng thái DA_CHOT (việc M21-4 sẽ bổ sung dòng và người chốt).
 */
export async function costDataCompleteness(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, month: string): Promise<CostCompleteness> {
  const { start, end } = monthBounds(month);
  const [config, codes, budgets, entries, snapshot] = await Promise.all([
    overviewConfig(prisma),
    costCodes(prisma),
    scoped.costBudget.findMany({ where: { projectId, status: 'DA_DUYET' }, select: { id: true, version: true, status: true, effectiveDate: true } }),
    scoped.costEntry.findMany({ where: { projectId, entryDate: { gte: start, lte: end } }, select: { costCodeId: true } }),
    scoped.profitSnapshot.findFirst({ where: { projectId, month: start, status: 'DA_CHOT' }, select: { id: true } }),
  ]);
  const budget = effectiveBudgetAt(budgets, end);
  const lines = budget ? await scoped.costBudgetLine.findMany({ where: { budgetId: budget.id }, select: { costCodeId: true, amount: true } }) : [];
  const budgetByCode = new Map<string, bigint>();
  for (const line of lines) budgetByCode.set(line.costCodeId, (budgetByCode.get(line.costCodeId) ?? 0n) + line.amount);
  const entryCodes = new Set(entries.map((entry) => entry.costCodeId));
  const nodes = codes.map((code) => ({ id: code.id, parentId: code.parentId, sortOrder: code.sortOrder, code: code.code }));

  const khoanMuc = config.khoanMucBatBuoc.map((ma) => {
    const node = codes.find((code) => code.code.toUpperCase() === ma.toUpperCase());
    if (!node) return { ma, ten: ma, coDuToan: false, coButToan: false };
    const family = codeDescendants(nodes, node.id);
    family.add(node.id);
    let budgetSum = 0n;
    let hasEntry = false;
    for (const id of family) {
      budgetSum += budgetByCode.get(id) ?? 0n;
      if (entryCodes.has(id)) hasEntry = true;
    }
    return { ma: node.code, ten: node.name, coDuToan: budgetSum > 0n, coButToan: hasEntry };
  });
  return judgeCostCompleteness({ coDuToanDaDuyet: budget !== null, daChotThang: snapshot !== null, khoanMuc });
}
