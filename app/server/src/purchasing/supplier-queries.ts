// M9-4 (docs/45): truy vấn dùng chung của hóa đơn nhà cung cấp, tiền chi và công nợ nhà cung cấp.
// Mọi truy vấn nhận client đã gắn lớp lọc phạm vi dự án.
import { NotFoundException } from '@nestjs/common';
import { zUuid } from '../common/validation.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { materialsById } from '../stock/stock-queries.js';
import { lineAmount } from '../money/money.js';
import type { PurchasingConfig } from './purchasing-calc.js';
import { loadOrder, receivedByOrderLine, scaled } from './purchasing-queries.js';
import { threeWayMatch, type DebtInvoice, type MatchResult } from './supplier-calc.js';

export function loadSupplierInvoice(db: ScopedPrisma, id: string) {
  return db.supplierInvoice.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
}
export type SupplierInvoiceRow = NonNullable<Awaited<ReturnType<typeof loadSupplierInvoice>>>;

export async function supplierInvoiceOr404(scoped: ScopedPrisma, id: string): Promise<SupplierInvoiceRow> {
  const row = zUuid.safeParse(id).success ? await loadSupplierInvoice(scoped, id) : null;
  if (!row) throw new NotFoundException('Không tìm thấy hóa đơn nhà cung cấp.');
  return row;
}

export function loadSupplierPayment(db: ScopedPrisma, id: string) {
  return db.supplierPayment.findUnique({ where: { id }, include: { allocations: { orderBy: { createdAt: 'asc' } } } });
}
export type SupplierPaymentRow = NonNullable<Awaited<ReturnType<typeof loadSupplierPayment>>>;

export async function supplierPaymentOr404(scoped: ScopedPrisma, id: string): Promise<SupplierPaymentRow> {
  const row = zUuid.safeParse(id).success ? await loadSupplierPayment(scoped, id) : null;
  if (!row) throw new NotFoundException('Không tìm thấy lần chi cho nhà cung cấp.');
  return row;
}

/** Chỉ lấy tên đối tác (không lấy kèm dữ liệu dự án). */
export async function partnerNames(prisma: PrismaService, ids: readonly string[]): Promise<Map<string, string>> {
  const rows = ids.length ? await prisma.partner.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } }) : [];
  return new Map(rows.map((p) => [p.id, p.name]));
}

/**
 * Đối chiếu ba chiều một hóa đơn (đã lưu, hoặc sắp lưu với `invoiceId` = null) với đơn mua và các phiếu nhập đã ghi sổ.
 * "Đã lên hóa đơn khác" chỉ tính hóa đơn đã khớp (chờ duyệt, đã duyệt): hóa đơn đang bị giữ không chiếm chỗ của hóa đơn khác.
 * Gọi trong giao dịch đã khóa dòng đơn mua khi kết quả dùng để đổi trạng thái.
 */
export async function matchInvoice(
  db: ScopedPrisma,
  config: PurchasingConfig,
  invoice: { id: string | null; purchaseOrderId: string; lines: readonly { id: string; purchaseOrderLineId: string; quantity: bigint; unitPrice: bigint }[] },
): Promise<MatchResult> {
  const order = await loadOrder(db, invoice.purchaseOrderId);
  const orderLines = new Map((order?.lines ?? []).map((l) => [l.id, l]));
  const received = await receivedByOrderLine(db, [...orderLines.keys()]);
  const others = await db.supplierInvoiceLine.findMany({
    where: { purchaseOrderLineId: { in: [...orderLines.keys()] }, invoice: { status: { in: ['CHO_DUYET', 'DA_DUYET'] }, ...(invoice.id ? { id: { not: invoice.id } } : {}) } },
    select: { purchaseOrderLineId: true, quantity: true },
  });
  const invoicedOther = new Map<string, bigint>();
  for (const o of others) invoicedOther.set(o.purchaseOrderLineId, (invoicedOther.get(o.purchaseOrderLineId) ?? 0n) + scaled(o.quantity));
  const materials = await materialsById(db, [...orderLines.values()].map((l) => l.materialId));
  return threeWayMatch(
    invoice.lines.map((l) => {
      const orderLine = orderLines.get(l.purchaseOrderLineId);
      return {
        lineId: l.id, orderLineId: l.purchaseOrderLineId, materialName: (orderLine && materials.get(orderLine.materialId)?.name) || 'Vật tư', quantity: l.quantity, unitPrice: l.unitPrice,
        ordered: scaled(orderLine?.quantity), orderUnitCost: orderLine?.unitCost ?? 0n,
        // M12-6 (docs/48 mục 10): hàng giao thẳng không có phiếu nhập — tạm đối chiếu hai chiều (hóa đơn – đơn mua): coi như đã nhận
        // đủ số đặt. Biên bản giao nhận tại công trình thay phiếu nhập: việc M12-6b.
        received: orderLine?.directDelivery ? scaled(orderLine.quantity) : (received.get(l.purchaseOrderLineId) ?? 0n), invoicedOther: invoicedOther.get(l.purchaseOrderLineId) ?? 0n,
      };
    }),
    { quantityBp: config.dungSaiHoaDonSoLuongPhanVan, priceBp: config.dungSaiHoaDonGiaPhanVan },
  );
}

/** Tổng các lần chi chưa hủy đã phân bổ vào từng hóa đơn. Bỏ qua lần chi `excludePaymentId`. */
export async function paidByInvoice(db: ScopedPrisma, invoiceIds: readonly string[], excludePaymentId?: string): Promise<Map<string, bigint>> {
  const totals = new Map<string, bigint>();
  if (!invoiceIds.length) return totals;
  const rows = await db.supplierPaymentAllocation.findMany({
    where: { invoiceId: { in: [...invoiceIds] }, payment: { cancelledAt: null, ...(excludePaymentId ? { id: { not: excludePaymentId } } : {}) } },
    select: { invoiceId: true, amount: true },
  });
  for (const r of rows) totals.set(r.invoiceId, (totals.get(r.invoiceId) ?? 0n) + r.amount);
  return totals;
}

export interface SupplierLedger {
  supplierId: string;
  receivedValue: bigint;
  orderedTotal: bigint;
  invoices: DebtInvoice[];
  paid: bigint;
  allocated: bigint;
  projectIds: Set<string>;
}

/**
 * Số liệu công nợ theo nhà cung cấp của các dự án `projectIds`: giá trị đơn đã duyệt, hàng đã nhập (theo giá đơn mua, chưa thuế),
 * hóa đơn, tiền đã chi và đã phân bổ.
 */
export async function supplierLedgers(db: ScopedPrisma, projectIds: readonly string[]): Promise<Map<string, SupplierLedger>> {
  const ledgers = new Map<string, SupplierLedger>();
  if (!projectIds.length) return ledgers;
  const of = (supplierId: string, projectId: string) => {
    const l = ledgers.get(supplierId) ?? { supplierId, receivedValue: 0n, orderedTotal: 0n, invoices: [], paid: 0n, allocated: 0n, projectIds: new Set<string>() };
    l.projectIds.add(projectId);
    ledgers.set(supplierId, l);
    return l;
  };
  const inProjects = { projectId: { in: [...projectIds] } };
  const orders = await db.purchaseOrder.findMany({ where: { ...inProjects, status: { in: ['DA_DUYET', 'DA_DONG'] } }, include: { lines: true } });
  const received = await receivedByOrderLine(db, orders.flatMap((o) => o.lines.map((l) => l.id)));
  for (const o of orders) {
    const ledger = of(o.supplierId, o.projectId);
    ledger.orderedTotal += o.total;
    for (const l of o.lines) ledger.receivedValue += lineAmount(received.get(l.id) ?? 0n, l.unitCost);
  }
  const invoices = await db.supplierInvoice.findMany({ where: inProjects });
  const paid = await paidByInvoice(db, invoices.map((i) => i.id));
  for (const i of invoices) of(i.supplierId, i.projectId).invoices.push({ status: i.status, amountBeforeTax: i.amountBeforeTax, totalAmount: i.totalAmount, dueDate: i.dueDate, paid: paid.get(i.id) ?? 0n });
  const payments = await db.supplierPayment.findMany({ where: { ...inProjects, cancelledAt: null }, include: { allocations: { select: { amount: true } } } });
  for (const p of payments) {
    const ledger = of(p.supplierId, p.projectId);
    ledger.paid += p.amount;
    ledger.allocated += p.allocations.reduce((a, x) => a + x.amount, 0n);
  }
  return ledgers;
}
