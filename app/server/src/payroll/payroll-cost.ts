// M19-6 (docs/52 mục 3.5, 4.8; kiểm thử M19 số 13): phân bổ chi phí lương theo điều động và ghi sổ chi phí M12 nguồn BANG_LUONG.
// Quyết định khi đặc tả để ngỏ (ghi lại theo docs/02):
// - Tỷ trọng của một nơi trong tháng = Σ (tỷ lệ thời gian của điều động × số ngày điều động phủ trong tháng) ÷ (10.000 × số ngày của
//   tháng), theo ngày lịch (không theo ngày làm việc). Điều động tính: NHAN_VIEN ở trạng thái XAC_NHAN, DANG_O, KET_THUC (như bảng công
//   ban chỉ huy M19-4). Phần còn lại của tháng về đơn vị của nhân viên (Employee.orgUnitId). Tổng vượt 10.000 (dữ liệu cũ kiêm nhiệm
//   sai) thì chia theo đúng các trọng số, không còn phần đơn vị.
// - Tiền phân bổ của một dòng lương = tổng thu nhập + phần công ty đóng; chia theo trọng số chính xác, MỖI phần làm tròn MỘT lần nửa lên
//   đến đồng (module tiền), phần dư làm tròn dồn vào phần có trọng số lớn nhất (bằng nhau thì phần đứng trước theo mã) — tổng các phần
//   luôn đúng bằng số được chia. Bút toán sổ chi phí của một (kỳ, dự án) = tổng các phần đã làm tròn (chỉ cộng, không làm tròn lại).
// - Người có công từ thẻ chấm công M13 đã duyệt còn hiệu lực trong tháng (Worker nối nhân viên): vẫn có dòng phân bổ (để xem, để báo
//   cáo chênh lệch ở M19-6b) nhưng `timesheetWork` = true và KHÔNG ghi sổ (chi phí nhân công đã ghi theo đơn giá nội bộ M13).
// - Phân bổ lập khi chốt kỳ; hủy chốt thì xóa và sổ được đảo (bút toán ngày hôm nay, sổ chỉ thêm).
import { allocate, type RoundingRule } from '../money/money.js';
import { syncCostDocument } from '../cost/cost-posting.js';
import type { PrismaService } from '../prisma/prisma.service.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export const FULL_SHARE_BP = 10_000;
const SPLIT_ROUNDING: RoundingRule = { mode: 'HALF_UP', unit: 1n };
const COUNTED_STATUSES = ['XAC_NHAN', 'DANG_O', 'KET_THUC'] as const;
const DAY_MS = 86_400_000;

export interface AssignmentSpan {
  projectId: string | null;
  orgUnitId: string | null;
  /** YYYY-MM-DD */
  from: string;
  /** YYYY-MM-DD; null = mở. */
  to: string | null;
  shareBp: number;
}

export interface SplitTarget {
  projectId: string | null;
  orgUnitId: string | null;
  /** Trọng số = tỷ lệ phần vạn × số ngày. */
  weight: bigint;
  /** Tỷ trọng hiển thị, phần vạn (làm tròn). */
  shareBp: number;
}

const utcDay = (s: string) => Date.parse(`${s}T00:00:00.000Z`);

/** Số ngày của tháng (tháng truyền dạng ngày đầu tháng UTC). */
export function daysInMonth(month: Date): number {
  return new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
}

/**
 * Nơi chịu chi phí lương của một người trong tháng theo điều động (hàm thuần). Trả danh sách đã gộp theo nơi, xếp theo khóa (dự án trước,
 * đơn vị sau); phần còn lại của tháng về `homeOrgUnitId`.
 */
export function splitTargets(month: Date, spans: readonly AssignmentSpan[], homeOrgUnitId: string | null): SplitTarget[] {
  const days = daysInMonth(month);
  const first = Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1);
  const last = first + (days - 1) * DAY_MS;
  const byKey = new Map<string, { projectId: string | null; orgUnitId: string | null; weight: bigint }>();
  const add = (projectId: string | null, orgUnitId: string | null, weight: bigint) => {
    if (weight <= 0n) return;
    const key = projectId ? `DA:${projectId}` : `DV:${orgUnitId ?? ''}`;
    const cur = byKey.get(key) ?? { projectId, orgUnitId: projectId ? null : orgUnitId, weight: 0n };
    cur.weight += weight;
    byKey.set(key, cur);
  };
  for (const s of spans) {
    if (!s.projectId && !s.orgUnitId) continue;
    const from = Math.max(first, utcDay(s.from));
    const to = Math.min(last, s.to ? utcDay(s.to) : last);
    if (to < from) continue;
    const overlap = BigInt(Math.round((to - from) / DAY_MS) + 1);
    add(s.projectId, s.projectId ? null : s.orgUnitId, BigInt(Math.max(0, Math.min(FULL_SHARE_BP, s.shareBp))) * overlap);
  }
  const full = BigInt(FULL_SHARE_BP * days);
  const used = [...byKey.values()].reduce((sum, t) => sum + t.weight, 0n);
  if (used < full) add(null, homeOrgUnitId, full - used);
  const denominator = used > full ? used : full;
  return [...byKey.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, t]) => ({ ...t, shareBp: Number((t.weight * BigInt(FULL_SHARE_BP) * 2n + denominator) / (denominator * 2n)) }));
}

/** Chia số tiền theo các nơi: mỗi phần làm tròn một lần nửa lên, phần dư dồn vào phần có trọng số lớn nhất (hàm thuần). */
export function splitAmounts(total: bigint, targets: readonly SplitTarget[]): bigint[] {
  if (!targets.length) return [];
  let largest = 0;
  targets.forEach((t, i) => {
    if (t.weight > targets[largest]!.weight) largest = i;
  });
  if (total === 0n) return targets.map(() => 0n);
  if (total < 0n) return allocate(-total, targets.map((t) => t.weight), largest, SPLIT_ROUNDING).map((x) => -x);
  return allocate(total, targets.map((t) => t.weight), largest, SPLIT_ROUNDING);
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Lập (lại) phân bổ chi phí cho mọi dòng của kỳ — gọi trong giao dịch chốt kỳ. */
export async function buildCostSplits(tx: Db, periodId: string): Promise<number> {
  const period = await tx.payrollPeriod.findUniqueOrThrow({ where: { id: periodId }, select: { id: true, month: true } });
  const month: Date = period.month;
  const end = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0));
  await tx.payrollCostSplit.deleteMany({ where: { periodId } });
  const lines = (await tx.payrollLine.findMany({ where: { periodId }, select: { id: true, employeeId: true, grossIncome: true, employerContribution: true, employee: { select: { orgUnitId: true } } } })) as {
    id: string; employeeId: string; grossIncome: bigint; employerContribution: bigint; employee: { orgUnitId: string | null };
  }[];
  if (!lines.length) return 0;
  const ids = lines.map((l) => l.employeeId);
  const assignments = (await tx.resourceAssignment.findMany({
    where: { kind: 'NHAN_VIEN', employeeId: { in: ids }, status: { in: [...COUNTED_STATUSES] }, fromDate: { lte: end }, OR: [{ toDate: null }, { toDate: { gte: month } }] },
    select: { employeeId: true, projectId: true, orgUnitId: true, fromDate: true, toDate: true, timeShareBp: true },
  })) as { employeeId: string; projectId: string | null; orgUnitId: string | null; fromDate: Date; toDate: Date | null; timeShareBp: number }[];
  const workers = (await tx.worker.findMany({ where: { employeeId: { in: ids } }, select: { id: true, employeeId: true } })) as { id: string; employeeId: string }[];
  const sheetRows = workers.length
    ? ((await tx.timesheetWorker.findMany({ where: { workerId: { in: workers.map((w) => w.id) }, timesheet: { status: 'DA_DUYET', supersededAt: null, date: { gte: month, lte: end } } }, select: { workerId: true } })) as { workerId: string }[])
    : [];
  const owner = new Map(workers.map((w) => [w.id, w.employeeId]));
  const withSheets = new Set(sheetRows.map((r) => owner.get(r.workerId)).filter((x): x is string => Boolean(x)));
  let count = 0;
  for (const l of lines) {
    const spans: AssignmentSpan[] = assignments
      .filter((a) => a.employeeId === l.employeeId)
      .map((a) => ({ projectId: a.projectId, orgUnitId: a.orgUnitId, from: isoDay(a.fromDate), to: a.toDate ? isoDay(a.toDate) : null, shareBp: a.timeShareBp }));
    const targets = splitTargets(month, spans, l.employee.orgUnitId);
    const amounts = splitAmounts(l.grossIncome + l.employerContribution, targets);
    for (let i = 0; i < targets.length; i += 1) {
      const t = targets[i]!;
      await tx.payrollCostSplit.create({ data: { periodId, lineId: l.id, employeeId: l.employeeId, projectId: t.projectId, orgUnitId: t.orgUnitId, shareBp: t.shareBp, amount: amounts[i]!, timesheetWork: withSheets.has(l.employeeId) } });
      count += 1;
    }
  }
  return count;
}

/**
 * Đồng bộ sổ chi phí M12 với một kỳ lương — mọi dự án có phần phân bổ hoặc đã có bút toán BANG_LUONG của kỳ (để đảo khi hủy chốt).
 * Gọi trong cùng giao dịch với chốt, hủy chốt. Trả số bút toán đã ghi.
 */
export async function syncPayrollCost(tx: Db, periodId: string, userId: string | null): Promise<number> {
  const p = tx as PrismaService;
  const [splits, ledger] = await Promise.all([
    p.payrollCostSplit.findMany({ where: { periodId, projectId: { not: null } }, select: { projectId: true }, distinct: ['projectId'] }),
    p.costEntry.findMany({ where: { source: 'BANG_LUONG', sourceId: { startsWith: `${periodId}/` } }, select: { projectId: true }, distinct: ['projectId'] }),
  ]);
  const projects = new Set<string>([...splits.map((s) => s.projectId!), ...ledger.map((e) => e.projectId)]);
  let written = 0;
  for (const projectId of [...projects].sort()) written += await syncCostDocument(tx, 'BANG_LUONG', `${periodId}/${projectId}`, userId);
  return written;
}
