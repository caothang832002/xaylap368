// M9-4 (docs/45 mục 2, 6 bài 6): vật tư CẤP HỘ thầu phụ sinh khoản khấu trừ cho kỳ thanh toán của hợp đồng giao thầu.
// - Nguồn: phiếu xuất kho ĐÃ GHI SỔ, xuất cho thầu phụ (ghi hợp đồng giao thầu). Giá trị khấu trừ của một phiếu = giá trị xuất
//   kho (giá bình quân của kho lúc xuất) − giá trị thầu phụ đã hoàn lại kho; không cộng thuế, không cộng phí quản lý (chờ 368 chốt).
// - Mỗi phiếu chỉ được khấu trừ MỘT lần: vào kỳ còn nháp đầu tiên của hợp đồng có ngày cuối kỳ ≥ ngày phiếu. Kỳ bị hủy hoặc bị
//   xóa thì phiếu được trả lại để khấu trừ ở kỳ khác.
// - Khoản do hệ thống sinh (stockVoucherId hoặc deliveryTicketId khác null — M16-2) không sửa, không xóa bằng tay; số tiền chỉ đổi theo sổ kho khi kỳ còn nháp.
//   Kỳ đã trình duyệt thì giữ nguyên số (như các số khác của kỳ).
import { writeAudit } from '../common/audit.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { suppliedDeductionAmount } from '../purchasing/supplier-calc.js';
import { transferPriceAt } from '../mixing/mixing-calc.js';
import { lineAmount } from '../money/money.js';

export const SUPPLIED_CATEGORY = 'VAT_TU_CAP_HO';
/** Khoản tự sinh xếp sau các khoản nhập tay. */
const SORT_BASE = 10_000;

export interface SuppliedVoucher {
  id: string;
  number: string;
  date: Date;
  warehouseId: string;
  issued: bigint;
  returned: bigint;
  net: bigint;
}

/** Các phiếu xuất cấp hộ đã ghi sổ của một hợp đồng giao thầu, kèm giá trị xuất và giá trị đã hoàn. */
export async function suppliedVouchers(db: ScopedPrisma, contractId: string): Promise<SuppliedVoucher[]> {
  const vouchers = await db.stockVoucher.findMany({
    where: { kind: 'PHIEU_XUAT', status: 'DA_GHI_SO', issueTarget: 'THAU_PHU', subcontractId: contractId },
    select: { id: true, number: true, date: true, warehouseId: true, postedAt: true, lines: { select: { value: true } } },
    orderBy: [{ date: 'asc' }, { postedAt: 'asc' }],
  });
  if (!vouchers.length) return [];
  const returns = await db.stockVoucher.findMany({
    where: { kind: 'PHIEU_HOAN', status: 'DA_GHI_SO', sourceVoucherId: { in: vouchers.map((v) => v.id) } },
    select: { sourceVoucherId: true, lines: { select: { value: true } } },
  });
  const returned = new Map<string, bigint>();
  for (const r of returns) returned.set(r.sourceVoucherId!, (returned.get(r.sourceVoucherId!) ?? 0n) + r.lines.reduce((a, l) => a + (l.value ?? 0n), 0n));
  return vouchers.map((v) => {
    const issued = v.lines.reduce((a, l) => a + (l.value ?? 0n), 0n);
    const back = returned.get(v.id) ?? 0n;
    return { id: v.id, number: v.number, date: v.date, warehouseId: v.warehouseId, issued, returned: back, net: suppliedDeductionAmount(issued, back) };
  });
}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/**
 * M16-2 (docs/51 mục M16.4): vé giao của trạm trộn giao cho thầu phụ (đã nhận ở công trường) cũng là vật tư cấp hộ — khấu trừ ở kỳ
 * thầu phụ bằng CÙNG hàm đồng bộ này. Giá trị = khối lượng nhận × đơn giá chuyển nội bộ hiệu lực tại ngày nhận, làm tròn một lần mỗi
 * vé, nửa lên đến đồng (`lineAmount` của module tiền). Chưa có đơn giá thì chưa sinh khoản (giá trị null).
 */
export interface SuppliedTicket {
  id: string;
  number: string;
  date: Date;
  net: bigint | null;
}

export async function suppliedTickets(db: ScopedPrisma, contractId: string): Promise<SuppliedTicket[]> {
  const tickets = await db.deliveryTicket.findMany({
    where: { subcontractId: contractId, status: { in: ['DA_NHAN', 'NHAN_THIEU'] } },
    select: { id: true, number: true, plantId: true, designCode: true, receivedDay: true, receivedQuantity: true, receivedAt: true },
    orderBy: [{ receivedDay: 'asc' }, { receivedAt: 'asc' }],
  });
  if (!tickets.length) return [];
  const prices = await db.mixTransferPrice.findMany({ where: { plantId: { in: [...new Set(tickets.map((t) => t.plantId))] } } });
  return tickets.map((t) => {
    const price = transferPriceAt(prices.filter((p) => p.plantId === t.plantId && p.designCode === t.designCode), t.receivedDay!);
    const received = BigInt(t.receivedQuantity!.toFixed(4).replace('.', ''));
    return { id: t.id, number: t.number, date: t.receivedDay!, net: price ? lineAmount(received, price.unitPrice) : null };
  });
}

interface SuppliedItem {
  /** Cột liên kết của khoản khấu trừ. */
  field: 'stockVoucherId' | 'deliveryTicketId';
  id: string;
  label: string;
  description: string;
  net: bigint;
}

/**
 * Đồng bộ các khoản khấu trừ vật tư cấp hộ của MỘT kỳ còn nháp theo sổ kho (phiếu xuất cấp hộ) và vé giao trạm trộn cho thầu phụ.
 * Gọi trong giao dịch; hàm tự khóa dòng hợp đồng để việc lập kỳ và việc ghi sổ phiếu xuất (nhận vé) cùng lúc không đưa một chứng từ
 * vào hai kỳ. Kỳ không còn nháp: không làm gì.
 */
export async function syncSuppliedDeductions(db: ScopedPrisma, periodId: string, userId: string | null): Promise<void> {
  const head = await db.paymentPeriod.findUnique({ where: { id: periodId }, select: { contractId: true } });
  if (!head) return;
  await db.$queryRaw`SELECT id FROM "Contract" WHERE id = ${head.contractId}::uuid FOR UPDATE`;
  const period = await db.paymentPeriod.findUnique({ where: { id: periodId }, select: { id: true, projectId: true, contractId: true, toDate: true, status: true } });
  if (!period || period.status !== 'NHAP') return;
  const vouchers = (await suppliedVouchers(db, period.contractId)).filter((v) => v.date <= period.toDate);
  const tickets = (await suppliedTickets(db, period.contractId)).filter((t) => t.date <= period.toDate);
  const existing = await db.paymentDeduction.findMany({ where: { periodId, OR: [{ stockVoucherId: { not: null } }, { deliveryTicketId: { not: null } }] } });
  if (!vouchers.length && !tickets.length && !existing.length) return;
  const elsewhere = new Set<string>();
  if (vouchers.length) {
    for (const d of await db.paymentDeduction.findMany({ where: { stockVoucherId: { in: vouchers.map((v) => v.id) }, periodId: { not: periodId }, period: { status: { not: 'HUY' } } }, select: { stockVoucherId: true } })) elsewhere.add(d.stockVoucherId!);
  }
  if (tickets.length) {
    for (const d of await db.paymentDeduction.findMany({ where: { deliveryTicketId: { in: tickets.map((t) => t.id) }, periodId: { not: periodId }, period: { status: { not: 'HUY' } } }, select: { deliveryTicketId: true } })) elsewhere.add(d.deliveryTicketId!);
  }
  const wanted: SuppliedItem[] = [
    ...vouchers.filter((v) => !elsewhere.has(v.id) && v.net > 0n).map((v): SuppliedItem => ({ field: 'stockVoucherId', id: v.id, label: v.number, description: `Vật tư cấp hộ theo phiếu xuất ${v.number} ngày ${isoDate(v.date)}`, net: v.net })),
    ...tickets
      .filter((t) => !elsewhere.has(t.id) && t.net !== null && t.net > 0n)
      .map((t): SuppliedItem => ({ field: 'deliveryTicketId', id: t.id, label: t.number, description: `Vật tư cấp hộ theo vé giao trạm trộn ${t.number} nhận ngày ${isoDate(t.date)}`, net: t.net! })),
  ];
  const keyOf = (d: { stockVoucherId: string | null; deliveryTicketId: string | null }) => (d.stockVoucherId ? `stockVoucherId|${d.stockVoucherId}` : `deliveryTicketId|${d.deliveryTicketId}`);
  const byKey = new Map(existing.map((d) => [keyOf(d), d]));
  const changes: { phieu: string; truoc: bigint | null; sau: bigint | null }[] = [];
  for (const [i, item] of wanted.entries()) {
    const key = `${item.field}|${item.id}`;
    const current = byKey.get(key);
    byKey.delete(key);
    if (!current) {
      await db.paymentDeduction.create({ data: { projectId: period.projectId, periodId, category: SUPPLIED_CATEGORY, description: item.description, amount: item.net, sortOrder: SORT_BASE + i, [item.field]: item.id } });
      changes.push({ phieu: item.label, truoc: null, sau: item.net });
    } else if (current.amount !== item.net || current.description !== item.description) {
      await db.paymentDeduction.update({ where: { id: current.id }, data: { amount: item.net, description: item.description, sortOrder: SORT_BASE + i } });
      changes.push({ phieu: item.label, truoc: current.amount, sau: item.net });
    }
  }
  for (const stale of byKey.values()) {
    await db.paymentDeduction.delete({ where: { id: stale.id } });
    changes.push({ phieu: stale.description, truoc: stale.amount, sau: null });
  }
  if (changes.length) await writeAudit(db, { entityType: 'PaymentPeriod', entityId: periodId, action: 'KHAU_TRU_CAP_HO', projectId: period.projectId, userId, after: { thayDoi: changes } });
}

/** Đồng bộ mọi kỳ còn nháp của một hợp đồng giao thầu (gọi khi ghi sổ phiếu xuất cấp hộ, phiếu hoàn của nó, khi nhận vé giao cấp hộ). */
export async function syncDraftPeriodsOfSubcontract(db: ScopedPrisma, contractId: string, userId: string | null): Promise<void> {
  const drafts = await db.paymentPeriod.findMany({ where: { contractId, status: 'NHAP' }, select: { id: true }, orderBy: { periodNo: 'asc' } });
  for (const d of drafts) await syncSuppliedDeductions(db, d.id, userId);
}
