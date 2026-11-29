// M9-4 (docs/45 mục 2, 6 bài 6): vật tư CẤP HỘ thầu phụ sinh khoản khấu trừ cho kỳ thanh toán của hợp đồng giao thầu.
// - Nguồn: phiếu xuất kho ĐÃ GHI SỔ (và từ M16-2: vé giao của trạm trộn giao cho thầu phụ đã nhận — suppliedTickets), xuất cho thầu phụ (ghi hợp đồng giao thầu). Giá trị khấu trừ của một phiếu = giá trị xuất
//   kho (giá bình quân của kho lúc xuất) − giá trị thầu phụ đã hoàn lại kho; không cộng thuế, không cộng phí quản lý (chờ 368 chốt).
// - Mỗi phiếu chỉ được khấu trừ MỘT lần: vào kỳ còn nháp đầu tiên của hợp đồng có ngày cuối kỳ ≥ ngày phiếu. Kỳ bị hủy hoặc bị
//   xóa thì phiếu được trả lại để khấu trừ ở kỳ khác.
// - Khoản do hệ thống sinh (stockVoucherId khác null) không sửa, không xóa bằng tay; số tiền chỉ đổi theo sổ kho khi kỳ còn nháp.
//   Kỳ đã trình duyệt thì giữ nguyên số (như các số khác của kỳ).
import { writeAudit } from '../common/audit.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { deliveryTicketCost } from '../mixing/delivery-cost.js';
import { suppliedDeductionAmount } from '../purchasing/supplier-calc.js';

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
 * M16-2 (docs/51 mục M16.4): vé giao của trạm trộn giao cho thầu phụ (cấp hộ) đã nhận ở công trường — cùng cách khấu trừ như phiếu
 * xuất cấp hộ. Giá trị = khối lượng nhận × đơn giá chuyển nội bộ hiệu lực tại ngày nhận, làm tròn một lần mỗi vé (mixing/delivery-cost.ts).
 * Vé chưa có đơn giá hiệu lực: giá trị 0 (không sinh khoản; đặt đơn giá rồi lấy lại khấu trừ ở kỳ còn nháp).
 */
export async function suppliedTickets(db: ScopedPrisma, contractId: string): Promise<{ id: string; number: string; date: Date; net: bigint }[]> {
  const tickets = await db.deliveryTicket.findMany({ where: { subcontractId: contractId, status: { in: ['DA_NHAN', 'NHAN_THIEU'] } }, orderBy: [{ receivedDay: 'asc' }, { receivedAt: 'asc' }] });
  const out: { id: string; number: string; date: Date; net: bigint }[] = [];
  for (const t of tickets) {
    const cost = await deliveryTicketCost(db as unknown as PrismaService, t);
    if (cost) out.push({ id: t.id, number: t.number, date: cost.day, net: cost.amount ?? 0n });
  }
  return out;
}

interface SuppliedSource {
  kind: 'PHIEU' | 'VE';
  id: string;
  number: string;
  date: Date;
  net: bigint;
}

/**
 * Đồng bộ các khoản khấu trừ vật tư cấp hộ của MỘT kỳ còn nháp theo sổ kho (phiếu xuất cấp hộ) và vé giao cấp hộ của trạm trộn (M16-2).
 * Gọi trong giao dịch; hàm tự khóa dòng hợp đồng để việc lập kỳ và việc ghi sổ phiếu xuất (nhận vé) cùng lúc không đưa một chứng từ vào
 * hai kỳ. Kỳ không còn nháp: không làm gì.
 */
export async function syncSuppliedDeductions(db: ScopedPrisma, periodId: string, userId: string | null): Promise<void> {
  const head = await db.paymentPeriod.findUnique({ where: { id: periodId }, select: { contractId: true } });
  if (!head) return;
  await db.$queryRaw`SELECT id FROM "Contract" WHERE id = ${head.contractId}::uuid FOR UPDATE`;
  const period = await db.paymentPeriod.findUnique({ where: { id: periodId }, select: { id: true, projectId: true, contractId: true, toDate: true, status: true } });
  if (!period || period.status !== 'NHAP') return;
  const sources: SuppliedSource[] = [
    ...(await suppliedVouchers(db, period.contractId)).map((v) => ({ kind: 'PHIEU' as const, id: v.id, number: v.number, date: v.date, net: v.net })),
    ...(await suppliedTickets(db, period.contractId)).map((v) => ({ kind: 'VE' as const, ...v })),
  ].filter((v) => v.date <= period.toDate);
  const existing = await db.paymentDeduction.findMany({ where: { periodId, OR: [{ stockVoucherId: { not: null } }, { deliveryTicketId: { not: null } }] } });
  if (!sources.length && !existing.length) return;
  const voucherIds = sources.filter((v) => v.kind === 'PHIEU').map((v) => v.id);
  const ticketIds = sources.filter((v) => v.kind === 'VE').map((v) => v.id);
  const taken = sources.length
    ? await db.paymentDeduction.findMany({
        where: { OR: [{ stockVoucherId: { in: voucherIds } }, { deliveryTicketId: { in: ticketIds } }], periodId: { not: periodId }, period: { status: { not: 'HUY' } } },
        select: { stockVoucherId: true, deliveryTicketId: true },
      })
    : [];
  const elsewhere = new Set(taken.map((d) => (d.stockVoucherId ? `PHIEU|${d.stockVoucherId}` : `VE|${d.deliveryTicketId}`)));
  const keyOf = (d: { stockVoucherId: string | null; deliveryTicketId: string | null }) => (d.stockVoucherId ? `PHIEU|${d.stockVoucherId}` : `VE|${d.deliveryTicketId}`);
  const wanted = sources.filter((v) => !elsewhere.has(`${v.kind}|${v.id}`) && v.net > 0n);
  const byKey = new Map(existing.map((d) => [keyOf(d), d]));
  const changes: { phieu: string; truoc: bigint | null; sau: bigint | null }[] = [];
  for (const [i, v] of wanted.entries()) {
    const description = v.kind === 'PHIEU' ? `Vật tư cấp hộ theo phiếu xuất ${v.number} ngày ${isoDate(v.date)}` : `Bê tông, cấp phối cấp hộ theo vé giao ${v.number} nhận ngày ${isoDate(v.date)}`;
    const key = `${v.kind}|${v.id}`;
    const current = byKey.get(key);
    byKey.delete(key);
    if (!current) {
      await db.paymentDeduction.create({ data: { projectId: period.projectId, periodId, category: SUPPLIED_CATEGORY, description, amount: v.net, sortOrder: SORT_BASE + i, stockVoucherId: v.kind === 'PHIEU' ? v.id : null, deliveryTicketId: v.kind === 'VE' ? v.id : null } });
      changes.push({ phieu: v.number, truoc: null, sau: v.net });
    } else if (current.amount !== v.net || current.description !== description) {
      await db.paymentDeduction.update({ where: { id: current.id }, data: { amount: v.net, description, sortOrder: SORT_BASE + i } });
      changes.push({ phieu: v.number, truoc: current.amount, sau: v.net });
    }
  }
  for (const stale of byKey.values()) {
    await db.paymentDeduction.delete({ where: { id: stale.id } });
    changes.push({ phieu: stale.description, truoc: stale.amount, sau: null });
  }
  if (changes.length) await writeAudit(db, { entityType: 'PaymentPeriod', entityId: periodId, action: 'KHAU_TRU_CAP_HO', projectId: period.projectId, userId, after: { thayDoi: changes } });
}

/** Đồng bộ mọi kỳ còn nháp của một hợp đồng giao thầu (gọi khi ghi sổ phiếu xuất cấp hộ hoặc phiếu hoàn của nó). */
export async function syncDraftPeriodsOfSubcontract(db: ScopedPrisma, contractId: string, userId: string | null): Promise<void> {
  const drafts = await db.paymentPeriod.findMany({ where: { contractId, status: 'NHAP' }, select: { id: true }, orderBy: { periodNo: 'asc' } });
  for (const d of drafts) await syncSuppliedDeductions(db, d.id, userId);
}
