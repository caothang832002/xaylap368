// M9-4 (docs/45 mục 2, 6 bài 6): vật tư CẤP HỘ thầu phụ sinh khoản khấu trừ cho kỳ thanh toán của hợp đồng giao thầu.
// - Nguồn: phiếu xuất kho ĐÃ GHI SỔ, xuất cho thầu phụ (ghi hợp đồng giao thầu). Giá trị khấu trừ của một phiếu = giá trị xuất
//   kho (giá bình quân của kho lúc xuất) − giá trị thầu phụ đã hoàn lại kho; không cộng thuế, không cộng phí quản lý (chờ 368 chốt).
// - Mỗi phiếu chỉ được khấu trừ MỘT lần: vào kỳ còn nháp đầu tiên của hợp đồng có ngày cuối kỳ ≥ ngày phiếu. Kỳ bị hủy hoặc bị
//   xóa thì phiếu được trả lại để khấu trừ ở kỳ khác.
// - Khoản do hệ thống sinh (stockVoucherId khác null) không sửa, không xóa bằng tay; số tiền chỉ đổi theo sổ kho khi kỳ còn nháp.
//   Kỳ đã trình duyệt thì giữ nguyên số (như các số khác của kỳ).
import { writeAudit } from '../common/audit.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';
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
 * Đồng bộ các khoản khấu trừ vật tư cấp hộ của MỘT kỳ còn nháp theo sổ kho. Gọi trong giao dịch; hàm tự khóa dòng hợp đồng để
 * việc lập kỳ và việc ghi sổ phiếu xuất cùng lúc không đưa một phiếu vào hai kỳ. Kỳ không còn nháp: không làm gì.
 */
export async function syncSuppliedDeductions(db: ScopedPrisma, periodId: string, userId: string | null): Promise<void> {
  const head = await db.paymentPeriod.findUnique({ where: { id: periodId }, select: { contractId: true } });
  if (!head) return;
  await db.$queryRaw`SELECT id FROM "Contract" WHERE id = ${head.contractId}::uuid FOR UPDATE`;
  const period = await db.paymentPeriod.findUnique({ where: { id: periodId }, select: { id: true, projectId: true, contractId: true, toDate: true, status: true } });
  if (!period || period.status !== 'NHAP') return;
  const vouchers = (await suppliedVouchers(db, period.contractId)).filter((v) => v.date <= period.toDate);
  const existing = await db.paymentDeduction.findMany({ where: { periodId, stockVoucherId: { not: null } } });
  if (!vouchers.length && !existing.length) return;
  const elsewhere = new Set(
    (vouchers.length ? await db.paymentDeduction.findMany({ where: { stockVoucherId: { in: vouchers.map((v) => v.id) }, periodId: { not: periodId }, period: { status: { not: 'HUY' } } }, select: { stockVoucherId: true } }) : []).map((d) => d.stockVoucherId),
  );
  const wanted = vouchers.filter((v) => !elsewhere.has(v.id) && v.net > 0n);
  const byVoucher = new Map(existing.map((d) => [d.stockVoucherId!, d]));
  const changes: { phieu: string; truoc: bigint | null; sau: bigint | null }[] = [];
  for (const [i, v] of wanted.entries()) {
    const description = `Vật tư cấp hộ theo phiếu xuất ${v.number} ngày ${isoDate(v.date)}`;
    const current = byVoucher.get(v.id);
    byVoucher.delete(v.id);
    if (!current) {
      await db.paymentDeduction.create({ data: { projectId: period.projectId, periodId, category: SUPPLIED_CATEGORY, description, amount: v.net, sortOrder: SORT_BASE + i, stockVoucherId: v.id } });
      changes.push({ phieu: v.number, truoc: null, sau: v.net });
    } else if (current.amount !== v.net || current.description !== description) {
      await db.paymentDeduction.update({ where: { id: current.id }, data: { amount: v.net, description, sortOrder: SORT_BASE + i } });
      changes.push({ phieu: v.number, truoc: current.amount, sau: v.net });
    }
  }
  for (const stale of byVoucher.values()) {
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
