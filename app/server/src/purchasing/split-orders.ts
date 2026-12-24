// GY-0041b (phiếu góp ý GY-0041, anh Cao Thắng duyệt 24/12/2026; docs/69): cờ đỏ khi một đơn mua có dấu hiệu bị chia nhỏ để né hạn mức duyệt.
// - Cộng đơn đang xem với các đơn khác của CÙNG DỰ ÁN thuộc một trong hai nhóm: (a) cùng một đề xuất vật tư; (b) cùng nhà cung cấp, ngày đơn
//   cách nhau không quá số ngày cấu hình (mặc định 30). Tổng cộng dồn vượt một mức mà riêng đơn này chưa vượt thì bật cờ.
// - Mức so sánh: lấy từ bảng hạn mức duyệt đơn mua đang hiệu lực (các mức tiền làm đơn đổi bậc duyệt), hoặc một mức riêng do quản trị đặt.
// - Chỉ là CẢNH BÁO: không chặn lưu, trình, duyệt; không đổi bậc duyệt. Người gọi đã kiểm quyền DON_MUA_XEM ở dự án của đơn.
import { activeRoleAssignments, docValuesFor, policyAt } from '../approvals/approval-service.js';
import { selectTier, selfDecideEligible, type DocValues, type RoleAssignmentLite, type TierSpec } from '../approvals/approval-calc.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { committedQuantity, orderTotals, type OrderStatus, type PurchasingConfig } from './purchasing-calc.js';
import { purchasingConfig, receivedByOrderLine, scaled } from './purchasing-queries.js';

export const SPLIT_REASONS = ['CUNG_DE_XUAT', 'CUNG_NHA_CUNG_CAP'] as const;
export type SplitReason = (typeof SPLIT_REASONS)[number];

export interface SplitOrder {
  id: string;
  number: string;
  date: Date;
  supplierId: string;
  status: OrderStatus;
  /** Giá trị sau thuế; đơn đã đóng chỉ tính phần đã nhận. */
  value: bigint;
  requisitionIds: readonly string[];
}

export interface SplitFinding<T extends SplitOrder = SplitOrder> {
  lyDo: SplitReason;
  tong: bigint;
  /** Mức cao nhất mà tổng cộng dồn vượt. */
  vuotMuc: bigint;
  donKhac: T[];
}

const DAY = 86_400_000;
const formatMoney = (v: bigint) => v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** Đơn nháp chưa trình và đơn đã hủy không cộng vào (đơn đang xem thì vẫn xét khi còn nháp, để người lập biết trước). */
const COUNTED: readonly OrderStatus[] = ['CHO_DUYET', 'DA_DUYET', 'DA_DONG'];
const sum = (values: readonly bigint[]) => values.reduce((a, b) => a + b, 0n);

/**
 * Các mức tiền làm chứng từ đổi bậc duyệt: giá trị M sao cho đơn M đồng và đơn M + 1 đồng rơi vào hai bậc khác nhau. Mức ghi trong bảng mà không
 * đổi bậc (ví dụ bậc "đội tự quyết" khi người lập không phải đội trưởng) thì bỏ.
 */
export function tierBoundaries(tiers: readonly TierSpec[], values: DocValues): bigint[] {
  const candidates = new Set<bigint>();
  for (const c of tiers.flatMap((t) => t.dieuKien)) {
    if (c.loai !== 'SO_TIEN') continue;
    if (c.den != null) candidates.add(BigInt(c.den));
    if (c.tu != null && BigInt(c.tu) > 0n) candidates.add(BigInt(c.tu) - 1n);
  }
  const tierOf = (amount: bigint) => selectTier(tiers, { ...values, amount })?.bac ?? null;
  return [...candidates].filter((m) => tierOf(m) !== tierOf(m + 1n)).sort((a, b) => (a < b ? -1 : 1));
}

/** Mức cao nhất mà số tiền vượt; null = chưa vượt mức nào. */
const crossed = (amount: bigint, limits: readonly bigint[]) => limits.filter((m) => amount > m).at(-1) ?? null;
const above = (a: bigint | null, b: bigint | null) => a !== null && (b === null || a > b);

/**
 * Xét một nhóm đơn. Đơn khác mà tự nó đã vượt mức đang xét (đã qua đúng cấp duyệt đó) thì không cộng: một đơn lớn duyệt đúng cấp không làm mọi
 * đơn nhỏ sau nó bị nghi. Bỏ dần tới khi ổn định.
 */
export function splitFinding<T extends SplitOrder>(order: SplitOrder, peers: readonly T[], limits: readonly bigint[], lyDo: SplitReason): SplitFinding<T> | null {
  let rest = [...peers];
  while (rest.length) {
    const tong = order.value + sum(rest.map((p) => p.value));
    const vuotMuc = crossed(tong, limits);
    if (vuotMuc === null || !above(vuotMuc, crossed(order.value, limits))) return null;
    const kept = rest.filter((p) => above(vuotMuc, crossed(p.value, limits)));
    if (kept.length === rest.length) return { lyDo, tong, vuotMuc, donKhac: rest };
    rest = kept;
  }
  return null;
}

/** Các dấu hiệu chia nhỏ của một đơn trong danh sách đơn của dự án. */
export function splitFindings<T extends SplitOrder>(order: SplitOrder, all: readonly T[], limits: readonly bigint[], days: number): SplitFinding<T>[] {
  if (order.status === 'HUY' || !limits.length) return [];
  const others = all.filter((o) => o.id !== order.id && COUNTED.includes(o.status) && o.value > 0n);
  const sameRequisition = others.filter((o) => o.requisitionIds.some((r) => order.requisitionIds.includes(r)));
  const sameSupplier = others.filter((o) => o.supplierId === order.supplierId && Math.abs(o.date.getTime() - order.date.getTime()) <= days * DAY);
  return [splitFinding(order, sameRequisition, limits, 'CUNG_DE_XUAT'), splitFinding(order, sameSupplier, limits, 'CUNG_NHA_CUNG_CAP')].filter((f): f is SplitFinding<T> => f !== null);
}

export function describeSplit(f: Pick<SplitFinding, 'lyDo' | 'tong' | 'vuotMuc' | 'donKhac'>, days: number): string {
  const group = f.lyDo === 'CUNG_DE_XUAT' ? 'lấy từ cùng đề xuất vật tư' : `của cùng nhà cung cấp, cách nhau không quá ${days} ngày`;
  return `Cộng với ${f.donKhac.length} đơn khác ${group} là ${formatMoney(f.tong)} đồng, vượt mức duyệt ${formatMoney(f.vuotMuc)} đồng; riêng đơn này chưa vượt.`;
}

export interface SplitContext {
  config: PurchasingConfig;
  orders: SplitOrder[];
  limitsOf: (creatorId: string | null) => bigint[];
}

/** Đọc một lần dữ liệu để xét mọi đơn của dự án; null = quản trị đã tắt cảnh báo. */
export async function splitContext(scoped: ScopedPrisma, prisma: PrismaService, projectId: string): Promise<SplitContext | null> {
  const config = await purchasingConfig(prisma);
  if (!config.canhBaoChiaNho) return null;
  const rows = await scoped.purchaseOrder.findMany({
    where: { projectId, status: { not: 'HUY' } },
    select: { id: true, number: true, date: true, supplierId: true, status: true, total: true, vatRateBp: true, lines: { select: { id: true, quantity: true, unitCost: true, requisitionLineId: true } } },
    orderBy: { seq: 'asc' },
  });
  const requisitionOf = new Map(
    (await scoped.materialRequisitionLine.findMany({ where: { projectId }, select: { id: true, requisitionId: true } })).map((l) => [l.id, l.requisitionId]),
  );
  const received = await receivedByOrderLine(scoped, rows.filter((r) => r.status === 'DA_DONG').flatMap((r) => r.lines.map((l) => l.id)));
  const orders = rows.map((r): SplitOrder => ({
    id: r.id, number: r.number, date: r.date, supplierId: r.supplierId, status: r.status,
    value: r.status === 'DA_DONG' ? orderTotals(r.lines.map((l) => ({ quantity: committedQuantity(r, scaled(l.quantity), received.get(l.id) ?? 0n), unitCost: l.unitCost })), r.vatRateBp).total : r.total,
    requisitionIds: [...new Set(r.lines.map((l) => requisitionOf.get(l.requisitionLineId)).filter((v): v is string => Boolean(v)))],
  }));
  return { config, orders, limitsOf: await limitsReader(scoped, prisma, projectId, config) };
}

/** Mức so sánh theo người lập: đội trưởng có thêm bậc "đội tự quyết" (M32-15) nên bộ mức có thể khác người khác. */
async function limitsReader(scoped: ScopedPrisma, prisma: PrismaService, projectId: string, config: PurchasingConfig): Promise<SplitContext['limitsOf']> {
  if (config.chiaNhoMucTien !== null) {
    const fixed = [BigInt(config.chiaNhoMucTien)];
    return () => fixed;
  }
  const at = new Date();
  const values = await docValuesFor(scoped, { projectId, contractId: null, amount: 0n, days: null }, at);
  const policy = await policyAt(prisma, 'DON_MUA', at, values);
  const roles: RoleAssignmentLite[] = await activeRoleAssignments(prisma);
  const normal = tierBoundaries(policy.bac, { ...values, tuQuyet: false });
  const selfDecide = tierBoundaries(policy.bac, { ...values, tuQuyet: true });
  return (creatorId) => (selfDecideEligible('DON_MUA', creatorId, projectId, roles) ? selfDecide : normal);
}

/** Phần trả về của `GET /don-mua/:id`; null = không có dấu hiệu (hoặc cảnh báo đang tắt). */
export function splitWarningView(ctx: SplitContext | null, orderId: string, creatorId: string | null, suppliers: ReadonlyMap<string, string>) {
  const order = ctx?.orders.find((o) => o.id === orderId);
  if (!ctx || !order) return null;
  const days = ctx.config.chiaNhoSoNgay;
  const found = splitFindings(order, ctx.orders, ctx.limitsOf(creatorId), days);
  if (!found.length) return null;
  return {
    noiDung: 'Cờ đỏ: đơn này có dấu hiệu bị chia nhỏ để né hạn mức duyệt. Chỉ là cảnh báo, không chặn.',
    dauHieu: found.map((f) => ({
      lyDo: f.lyDo, tong: f.tong, vuotMuc: f.vuotMuc, noiDung: describeSplit(f, days),
      donMua: f.donKhac.map((o) => ({ id: o.id, so: o.number, ngay: o.date, nhaCungCap: suppliers.get(o.supplierId) ?? '', trangThai: o.status, giaTri: o.value })),
    })),
  };
}

/** Các đơn có cờ trong danh sách đơn mua của dự án. */
export function flaggedOrderIds(ctx: SplitContext | null, creators: ReadonlyMap<string, string | null>): Set<string> {
  if (!ctx) return new Set();
  return new Set(ctx.orders.filter((o) => splitFindings(o, ctx.orders, ctx.limitsOf(creators.get(o.id) ?? null), ctx.config.chiaNhoSoNgay).length > 0).map((o) => o.id));
}
