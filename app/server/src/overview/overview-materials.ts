// TQ-5 (docs/58 mục D.5): số liệu thẻ Vật tư của tổng quan — chỉ đọc.
// Ngân sách lấy từ dự toán khoản mục VL (và khoản mục con) của phiên bản đã duyệt đang áp dụng (M12).
// Đã mua là tổng sau thuế của đơn mua đã duyệt hoặc đã đóng (M9). Giá mua chỉ trả khi có KHO_XEM_GIA hoặc DON_MUA_XEM.
// Ngân sách chỉ trả khi có CHI_PHI_XEM. Không có thì null, không trả 0.
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { parseInput, zDate } from '../common/validation.js';
import { codeDescendants, effectiveBudgetAt } from '../cost/cost-calc.js';
import { costCodes } from '../cost/cost-queries.js';
import type { Money } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { today } from '../contracts/versioning.js';
import { phaseCodeWhere } from '../projects/setup-queries.js';
import { assembleMaterialOverview, MATERIAL_BUDGET_CODE, type MaterialProjectSlice } from './overview-materials-calc.js';

const PURCHASED_STATUSES = ['DA_DUYET', 'DA_DONG'] as const;
const CONCURRENCY = 4;

const QueryInput = z.object({ ngay: zDate.optional() });

async function mapLimited<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await fn(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}

async function projectSlice(
  scoped: ScopedPrisma,
  me: UserContext,
  project: { id: string; code: string; name: string },
  at: Date,
  budgetCodeIds: ReadonlySet<string>,
): Promise<MaterialProjectSlice> {
  const seesBudget = can(me, 'CHI_PHI_XEM', project.id);
  const seesPurchase = can(me, 'DON_MUA_XEM', project.id) || can(me, 'KHO_XEM_GIA', project.id);
  let duToanVL = 0n;
  if (seesBudget && budgetCodeIds.size) {
    const budgets = await scoped.costBudget.findMany({
      where: { projectId: project.id, status: 'DA_DUYET' },
      select: { id: true, version: true, status: true, effectiveDate: true },
    });
    const budget = effectiveBudgetAt(budgets, at);
    if (budget) {
      const lines = await scoped.costBudgetLine.findMany({
        where: { budgetId: budget.id, costCodeId: { in: [...budgetCodeIds] } },
        select: { amount: true },
      });
      duToanVL = lines.reduce((total, line) => total + line.amount, 0n);
    }
  }
  const vatTu = new Map<string, Money>();
  const nhaCungCap = new Map<string, Money>();
  let daMua = 0n;
  if (seesPurchase) {
    const orders = await scoped.purchaseOrder.findMany({
      where: { projectId: project.id, status: { in: [...PURCHASED_STATUSES] }, date: { lte: at } },
      select: { supplierId: true, total: true, lines: { select: { materialId: true, lineTotal: true } } },
    });
    for (const order of orders) {
      daMua += order.total;
      nhaCungCap.set(order.supplierId, (nhaCungCap.get(order.supplierId) ?? 0n) + order.total);
      for (const line of order.lines) vatTu.set(line.materialId, (vatTu.get(line.materialId) ?? 0n) + line.lineTotal);
    }
  }
  return {
    duAnId: project.id,
    ma: project.code,
    ten: project.name,
    seesBudget,
    seesPurchase,
    duToanVL,
    daMua,
    vatTu: [...vatTu.entries()].map(([vatTuId, soTien]) => ({ vatTuId, ma: '', ten: '', donVi: '', soTien })),
    nhaCungCap: [...nhaCungCap.entries()].map(([doiTacId, soTien]) => ({ doiTacId, ten: '', soTien, duAnIds: [project.id] })),
  };
}

export async function buildOverviewMaterials(prisma: PrismaService, me: UserContext, raw: { ngay?: string; giaiDoan?: string }) {
  const input = parseInput(QueryInput, { ngay: raw.ngay });
  const at = input.ngay ?? today();
  const scoped = prisma.forUser(me);
  const phase = await phaseCodeWhere(prisma, raw.giaiDoan);
  const [projects, codes] = await Promise.all([
    scoped.project.findMany({ where: phase, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    costCodes(prisma),
  ]);
  const root = codes.find((code) => code.code.toUpperCase() === MATERIAL_BUDGET_CODE);
  const budgetCodeIds = new Set<string>();
  if (root) {
    budgetCodeIds.add(root.id);
    for (const id of codeDescendants(codes, root.id)) budgetCodeIds.add(id);
  }
  const slices = await mapLimited(projects, CONCURRENCY, (project) => projectSlice(scoped, me, project, at, budgetCodeIds));
  const materialIds = [...new Set(slices.flatMap((slice) => slice.vatTu.map((item) => item.vatTuId)))];
  const supplierIds = [...new Set(slices.flatMap((slice) => slice.nhaCungCap.map((item) => item.doiTacId)))];
  const [materials, partners] = await Promise.all([
    materialIds.length ? prisma.material.findMany({ where: { id: { in: materialIds } }, select: { id: true, code: true, name: true, unit: true } }) : Promise.resolve([]),
    supplierIds.length ? prisma.partner.findMany({ where: { id: { in: supplierIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const materialById = new Map(materials.map((item) => [item.id, item]));
  const partnerById = new Map(partners.map((item) => [item.id, item.name]));
  for (const slice of slices) {
    slice.vatTu = slice.vatTu.map((item) => {
      const found = materialById.get(item.vatTuId);
      return { ...item, ma: found?.code ?? '', ten: found?.name ?? '', donVi: found?.unit ?? '' };
    });
    slice.nhaCungCap = slice.nhaCungCap.map((item) => ({ ...item, ten: partnerById.get(item.doiTacId) ?? '' }));
  }
  return {
    ngay: at,
    khoanMuc: MATERIAL_BUDGET_CODE,
    coKhoanMuc: root !== undefined,
    ...assembleMaterialOverview(slices),
    ghiChu: [
      'Ngân sách vật tư là tổng dòng dự toán khoản mục VL và các khoản mục con, của phiên bản dự toán đã duyệt đang áp dụng tại ngày xem.',
      'Đã mua là tổng sau thuế của đơn mua đã duyệt hoặc đã đóng đến ngày xem. Đơn nháp, chờ duyệt và đã hủy không tính.',
      'Mười vật tư lớn nhất cộng thành tiền trước thuế của từng dòng đơn mua. Tổng của mười dòng có thể khác số đã mua vì đã mua gồm thuế.',
      'Còn lại = ngân sách − đã mua, chỉ cộng những dự án bạn xem được cả dự toán lẫn giá mua.',
      'Giá mua cần quyền xem giá kho hoặc xem đơn mua. Ngân sách cần quyền xem chi phí. Số để trống là số bạn không được xem.',
    ],
  };
}
