// M9-3 (docs/45): truy vấn dùng chung của đề xuất vật tư và đơn mua. Mọi truy vấn nhận client đã gắn lớp lọc phạm vi dự án.
import { NotFoundException } from '@nestjs/common';
import { can, type UserContext } from '../access/user-context.js';
import { zUuid } from '../common/validation.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { normKey } from '../stock/norm-calc.js';
import { committedQuantity, maxReceivable, PURCHASING_SETTING_KEY, purchasingConfigFrom, type PurchasingConfig } from './purchasing-calc.js';

export const scaled = (quantity: { toFixed(digits: number): string } | null | undefined): bigint => (quantity ? (parseQuantity(quantity.toFixed(4)) ?? 0n) : 0n);

export async function purchasingConfig(prisma: PrismaService): Promise<PurchasingConfig> {
  const setting = await prisma.appSetting.findUnique({ where: { key: PURCHASING_SETTING_KEY } });
  return purchasingConfigFrom(setting?.value);
}

/** Xem đề xuất vật tư: người xem kho, người đề xuất, người xem đơn mua của dự án. */
export function canViewRequisitions(me: UserContext, projectId: string): boolean {
  return can(me, 'KHO_XEM', projectId) || can(me, 'VAT_TU_DE_XUAT', projectId) || can(me, 'DON_MUA_XEM', projectId) || can(me, 'VAT_TU_DE_XUAT_DUYET', projectId);
}

export function loadRequisition(db: ScopedPrisma, id: string) {
  return db.materialRequisition.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
}
export type RequisitionRow = NonNullable<Awaited<ReturnType<typeof loadRequisition>>>;

export async function requisitionOr404(scoped: ScopedPrisma, id: string): Promise<RequisitionRow> {
  const row = zUuid.safeParse(id).success ? await loadRequisition(scoped, id) : null;
  if (!row) throw new NotFoundException('Không tìm thấy đề xuất vật tư.');
  return row;
}

export function loadOrder(db: ScopedPrisma, id: string) {
  return db.purchaseOrder.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
}
export type OrderRow = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;

export async function orderOr404(scoped: ScopedPrisma, id: string): Promise<OrderRow> {
  const row = zUuid.safeParse(id).success ? await loadOrder(scoped, id) : null;
  if (!row) throw new NotFoundException('Không tìm thấy đơn mua.');
  return row;
}

/** Số đã nhận (phiếu nhập đã ghi sổ) theo dòng đơn mua. */
export async function receivedByOrderLine(db: ScopedPrisma, orderLineIds: readonly string[]): Promise<Map<string, bigint>> {
  const totals = new Map<string, bigint>();
  if (!orderLineIds.length) return totals;
  const lines = await db.stockVoucherLine.findMany({
    where: { purchaseOrderLineId: { in: [...orderLineIds] }, voucher: { kind: 'PHIEU_NHAP', status: 'DA_GHI_SO' } },
    select: { purchaseOrderLineId: true, quantity: true },
  });
  for (const l of lines) totals.set(l.purchaseOrderLineId!, (totals.get(l.purchaseOrderLineId!) ?? 0n) + scaled(l.quantity));
  // M12-6b (docs/48 mục 10, 17): dòng hàng giao thẳng không nhập kho — số đã nhận là số trên biên bản giao nhận ĐÃ XÁC NHẬN.
  // Một dòng đơn mua chỉ là nhập kho hoặc giao thẳng, nên hai nguồn không cộng trùng.
  const delivered = await db.deliveryNoteLine.findMany({ where: { purchaseOrderLineId: { in: [...orderLineIds] }, deliveryNote: { status: 'DA_XAC_NHAN' } }, select: { purchaseOrderLineId: true, quantity: true } });
  for (const l of delivered) totals.set(l.purchaseOrderLineId, (totals.get(l.purchaseOrderLineId) ?? 0n) + scaled(l.quantity));
  return totals;
}

/** Theo dòng đề xuất: số đã đưa vào đơn mua (xem committedQuantity) và số đã nhận về kho. Bỏ qua đơn `excludeOrderId`. */
export async function progressByRequisitionLine(db: ScopedPrisma, requisitionLineIds: readonly string[], excludeOrderId?: string) {
  const committed = new Map<string, bigint>();
  const received = new Map<string, bigint>();
  const orders = new Map<string, { id: string; number: string; status: string }[]>();
  if (!requisitionLineIds.length) return { committed, received, orders };
  const lines = await db.purchaseOrderLine.findMany({
    where: { requisitionLineId: { in: [...requisitionLineIds] }, ...(excludeOrderId ? { orderId: { not: excludeOrderId } } : {}) },
    select: { id: true, requisitionLineId: true, quantity: true, order: { select: { id: true, number: true, status: true } } },
  });
  const got = await receivedByOrderLine(db, lines.map((l) => l.id));
  for (const l of lines) {
    const r = got.get(l.id) ?? 0n;
    committed.set(l.requisitionLineId, (committed.get(l.requisitionLineId) ?? 0n) + committedQuantity(l.order, scaled(l.quantity), r));
    received.set(l.requisitionLineId, (received.get(l.requisitionLineId) ?? 0n) + r);
    if (l.order.status !== 'HUY') orders.set(l.requisitionLineId, [...(orders.get(l.requisitionLineId) ?? []).filter((o) => o.id !== l.order.id), l.order]);
  }
  return { committed, received, orders };
}

/** STK-04: lũy kế đã đề xuất (đề xuất đang chờ duyệt hoặc đã duyệt) theo cặp dòng BOQ – vật tư. Bỏ qua đề xuất `excludeId`. */
export async function requestedByNormKey(db: ScopedPrisma, projectId: string, lineKeys: readonly string[], excludeId?: string): Promise<Map<string, bigint>> {
  const totals = new Map<string, bigint>();
  if (!lineKeys.length) return totals;
  const lines = await db.materialRequisitionLine.findMany({
    where: { projectId, boqLineKey: { in: [...lineKeys] }, requisition: { status: { in: ['CHO_DUYET', 'DA_DUYET'] }, ...(excludeId ? { id: { not: excludeId } } : {}) } },
    select: { boqLineKey: true, materialId: true, quantity: true, approvedQuantity: true, requisition: { select: { status: true } } },
  });
  for (const l of lines) {
    const key = normKey(l.boqLineKey!, l.materialId);
    totals.set(key, (totals.get(key) ?? 0n) + scaled(l.requisition.status === 'DA_DUYET' ? (l.approvedQuantity ?? l.quantity) : l.quantity));
  }
  return totals;
}

/**
 * Kiểm tra phiếu nhập theo đơn mua lúc GHI SỔ (gọi trong giao dịch, sau khi khóa dòng đơn mua): đơn phải đang ở trạng thái đã
 * duyệt; lũy kế nhận của từng dòng đơn (tính cả phiếu này) không vượt số đặt cộng dung sai cấu hình.
 */
export async function receiptProblems(db: ScopedPrisma, config: PurchasingConfig, voucher: { purchaseOrderId: string | null; lines: { purchaseOrderLineId: string | null; quantity: { toFixed(d: number): string } }[] }, materialName: (orderLine: { materialId: string }) => string): Promise<string[]> {
  if (!voucher.purchaseOrderId) return [];
  const order = await loadOrder(db, voucher.purchaseOrderId);
  if (!order || order.status !== 'DA_DUYET') return ['Đơn mua của phiếu nhập này không còn ở trạng thái đã duyệt (đã đóng hoặc đã hủy).'];
  const received = await receivedByOrderLine(db, order.lines.map((l) => l.id));
  const problems: string[] = [];
  const adding = new Map<string, bigint>();
  for (const l of voucher.lines) if (l.purchaseOrderLineId) adding.set(l.purchaseOrderLineId, (adding.get(l.purchaseOrderLineId) ?? 0n) + scaled(l.quantity));
  for (const [lineId, quantity] of adding) {
    const orderLine = order.lines.find((l) => l.id === lineId);
    if (!orderLine) {
      problems.push('Có dòng nhập không thuộc đơn mua của phiếu.');
      continue;
    }
    // M12-6 (docs/48 mục 10): dòng giao thẳng công trình không nhập kho (chi phí ghi khi hóa đơn được duyệt trả).
    if (orderLine.directDelivery) {
      problems.push(`${materialName(orderLine)}: dòng của đơn ${order.number} là hàng giao thẳng công trình, không nhập kho.`);
      continue;
    }
    const max = maxReceivable(scaled(orderLine.quantity), config.dungSaiNhanVuotPhanVan);
    const before = received.get(lineId) ?? 0n;
    if (before + quantity > max) problems.push(`${materialName(orderLine)}: đơn ${order.number} đặt ${formatQuantity(scaled(orderLine.quantity))}, đã nhận ${formatQuantity(before)}, chỉ còn nhận được ${formatQuantity(max - before > 0n ? max - before : 0n)}.`);
  }
  return problems;
}
