// M5-1 (docs/44): truy vấn dùng chung của phân hệ dòng tiền. Mọi truy vấn nhận client đã gắn lớp lọc phạm vi dự án.
import { ForbiddenException } from '@nestjs/common';
import type { Permission } from '../access/permissions.js';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import type { UserContext } from '../access/user-context.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { pickRule, type LegalRuleRow } from '../legal/rules.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { effectiveInvoices, invoiceDueDate, ledgerTotals, obligationStatus, PL10_DUE_RULE_CODE, unallocated, type AllocationRow, type PeriodValue } from './cashflow-calc.js';

export type CashflowContract = Awaited<ReturnType<typeof getContractOr404>>;

/**
 * Hợp đồng cho API dòng tiền: phải thấy được dự án (404 nếu không), có quyền dòng tiền (docs/44 mục 4: chỉ huy trưởng không
 * có), và với hợp đồng giao thầu phải được xem đơn giá giao thầu — vì hóa đơn, tiền chi cho thầu phụ để lộ giá giao thầu.
 */
export async function cashflowContract(scoped: ScopedPrisma, me: UserContext, contractId: string, permission: Permission): Promise<CashflowContract> {
  const contract = await getContractOr404(scoped, contractId);
  requirePermission(me, permission, contract.projectId);
  if (!canSeeContractPriceTotals(outputContextFor(me), contract)) throw new ForbiddenException('Hợp đồng giao thầu: cần quyền xem đơn giá giao thầu để xem hóa đơn, thu chi.');
  return contract;
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002' || (error instanceof Error && /Unique constraint/i.test(error.message));
}

/**
 * PL-10 (TC-PL-008, TC-PL-003): bảo đảm mỗi sự kiện "đã nghiệm thu" còn hiệu lực của hợp đồng NHẬN THẦU có một nghĩa vụ lập hóa
 * đơn. Gọi ngay trong giao dịch ký biên bản, và gọi lại khi mở danh sách (bù cho biên bản ký trước khi có phân hệ này).
 * - Không xét đã thu tiền hay chưa, không xét quy định áp dụng của hợp đồng (PL-13 không chặn hóa đơn).
 * - Hạn lập: quy tắc PL-10-HAN-LAP-HOA-DON hiệu lực TẠI NGÀY PHÁT SINH; lưu mã và phiên bản quy tắc. Không có quy tắc thì để trống hạn.
 * - Biên bản có phiên bản mới được ký: nghĩa vụ chuyển sang sự kiện mới (đổi giá trị, giữ ngày phát sinh và hạn ban đầu).
 *   Phiên bản mới không còn tính là đã nghiệm thu: nghĩa vụ ghi hết căn cứ.
 * - Sự kiện giá trị 0 (ví dụ nghiệm thu hoàn thành không có dòng khối lượng) không sinh nghĩa vụ.
 */
export async function syncInvoiceObligations(
  db: ScopedPrisma,
  contract: { id: string; projectId: string; direction: string; regimeFundingSource: LegalRuleRow['fundingSources'][number] | null },
  userId: string | null,
  options: { tolerateRace: boolean } = { tolerateRace: true },
): Promise<void> {
  if (contract.direction !== 'NHAN_THAU') return;
  const events = await db.acceptanceEvent.findMany({ where: { contractId: contract.id }, orderBy: { createdAt: 'asc' } });
  if (!events.length) return;
  const obligations = await db.invoiceObligation.findMany({ where: { contractId: contract.id } });
  const byEvent = new Map(obligations.map((o) => [o.acceptanceEventId, o]));
  let rules: LegalRuleRow[] | null = null;
  for (const event of events) {
    if (byEvent.has(event.id)) continue;
    const previous = event.replacesEventId ? byEvent.get(event.replacesEventId) : undefined;
    if (previous) {
      const moved = await db.invoiceObligation.update({ where: { id: previous.id }, data: { acceptanceEventId: event.id, recordId: event.recordId, amount: event.amount, supersededAt: null } });
      await writeAudit(db, { entityType: 'InvoiceObligation', entityId: previous.id, action: 'CHUYEN_SU_KIEN', projectId: contract.projectId, userId, before: { acceptanceEventId: previous.acceptanceEventId, amount: previous.amount }, after: { acceptanceEventId: event.id, amount: event.amount } });
      byEvent.delete(previous.acceptanceEventId);
      byEvent.set(event.id, moved);
      continue;
    }
    if (event.supersededAt || event.amount <= 0n) continue;
    rules ??= (await db.legalRule.findMany({ where: { code: PL10_DUE_RULE_CODE, supersededAt: null } })) as LegalRuleRow[];
    const rule = pickRule(rules, PL10_DUE_RULE_CODE, { date: event.acceptedDate, fundingSource: contract.regimeFundingSource, direction: 'NHAN_THAU' });
    try {
      const created = await db.invoiceObligation.create({
        data: {
          projectId: contract.projectId, contractId: contract.id, acceptanceEventId: event.id, recordId: event.recordId, amount: event.amount, arisenDate: event.acceptedDate,
          dueDate: rule ? invoiceDueDate(event.acceptedDate, rule.params) : null, ruleCode: rule?.code ?? null, ruleVersion: rule?.version ?? null,
        },
      });
      await writeAudit(db, { entityType: 'InvoiceObligation', entityId: created.id, action: 'TU_SINH', projectId: contract.projectId, userId, after: created });
      byEvent.set(event.id, created);
    } catch (error) {
      // Hai yêu cầu cùng mở danh sách: yêu cầu kia đã sinh, bỏ qua. Trong giao dịch ký thì không được nuốt lỗi.
      if (!options.tolerateRace || !isUniqueViolation(error)) throw error;
    }
  }
  const eventById = new Map(events.map((e) => [e.id, e]));
  for (const [eventId, obligation] of byEvent) {
    const event = eventById.get(eventId);
    if (!event?.supersededAt || obligation.supersededAt) continue;
    await db.invoiceObligation.update({ where: { id: obligation.id }, data: { supersededAt: event.supersededAt } });
    await writeAudit(db, { entityType: 'InvoiceObligation', entityId: obligation.id, action: 'HET_CAN_CU', projectId: contract.projectId, userId, after: { supersededAt: event.supersededAt } });
  }
}

/** Cập nhật trạng thái lưu của nghĩa vụ theo các hóa đơn còn hiệu lực đang gắn vào. */
export async function refreshObligationStatus(db: ScopedPrisma, obligationId: string | null): Promise<void> {
  if (!obligationId) return;
  const obligation = await db.invoiceObligation.findUnique({ where: { id: obligationId } });
  if (!obligation) return;
  const live = await db.invoice.count({ where: { obligationId, kind: { not: 'DIEU_CHINH' }, cancelledAt: null, replacedById: null } });
  const status = obligationStatus(obligation.status, live);
  if (status !== obligation.status) await db.invoiceObligation.update({ where: { id: obligationId }, data: { status } });
}

/** Giá trị phải thu (trả) của một kỳ để so khi phân bổ: được chấp nhận, chưa có thì đề nghị; nháp hoặc hủy thì chưa có. */
export function periodValueOf(p: { periodNo: number; status: string; proposedAmount: bigint | null; acceptedAmount: bigint | null }): PeriodValue {
  const usable = p.status !== 'NHAP' && p.status !== 'HUY';
  return { periodNo: p.periodNo, value: usable ? (p.acceptedAmount ?? p.proposedAmount) : null };
}

/** Sổ của một hợp đồng: hóa đơn, thu chi kèm phân bổ, kỳ thanh toán, và các số đã phân bổ. */
export async function loadLedger(db: ScopedPrisma, contractId: string) {
  return (await loadLedgers(db, [contractId])).get(contractId)!;
}

/**
 * GL-8g: sổ của NHIỀU hợp đồng một lần — mỗi bảng đọc một lần cho cả danh sách (cùng điều kiện, cùng thứ tự sắp như đọc một hợp
 * đồng) rồi chia về từng hợp đồng; `loadLedger` đi qua đúng hàm này.
 */
export async function loadLedgers(db: ScopedPrisma, contractIds: readonly string[]) {
  const ids = [...new Set(contractIds)];
  const invoicesAll = await db.invoice.findMany({ where: { contractId: { in: ids } }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] });
  const entriesAll = await db.cashEntry.findMany({ where: { contractId: { in: ids } }, include: { allocations: { orderBy: { createdAt: 'asc' } } }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] });
  const periodRowsAll = await db.paymentPeriod.findMany({ where: { contractId: { in: ids } }, select: { id: true, contractId: true, periodNo: true, status: true, proposedAmount: true, acceptedAmount: true, fromDate: true, toDate: true }, orderBy: { periodNo: 'asc' } });
  const invoicesOf = groupByContract(invoicesAll);
  const entriesOf = groupByContract(entriesAll);
  const periodRowsOf = groupByContract(periodRowsAll.map(({ contractId, ...p }) => ({ contractId, row: p })));
  return new Map(
    ids.map((id) => {
      const invoices = invoicesOf.get(id) ?? [];
      const entries = entriesOf.get(id) ?? [];
      const periodRows = (periodRowsOf.get(id) ?? []).map((p) => p.row);
      const periods = new Map(periodRows.map((p) => [p.id, periodValueOf(p)]));
      const liveEntries = entries.filter((e) => !e.cancelledAt);
      const allocations: (AllocationRow & { cashEntryId: string })[] = liveEntries.flatMap((e) => e.allocations);
      return [id, { invoices, entries, liveEntries, periodRows, periods, allocations, effective: effectiveInvoices(invoices), totals: ledgerTotals(invoices, allocations) }] as const;
    }),
  );
}

/** Chia theo hợp đồng, giữ nguyên thứ tự đọc. */
function groupByContract<T extends { contractId: string }>(rows: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(r.contractId);
    if (list) list.push(r);
    else out.set(r.contractId, [r]);
  }
  return out;
}

export type Ledger = Awaited<ReturnType<typeof loadLedger>>;

export function invoiceView(ledger: Ledger, invoice: Ledger['invoices'][number]) {
  const state = invoice.cancelledAt ? 'DA_HUY' : invoice.replacedById ? 'BI_THAY_THE' : 'HIEU_LUC';
  if (invoice.kind === 'DIEU_CHINH') return { ...invoice, trangThai: state };
  const effective = ledger.effective.get(invoice.id)!;
  const allocated = ledger.totals.invoiceAllocated.get(invoice.id) ?? 0n;
  return {
    ...invoice,
    trangThai: state,
    hoaDonDieuChinhIds: effective.adjustmentIds,
    giaTriHieuLuc: { truocThue: effective.beforeTax, thue: effective.vat, tong: effective.total },
    daPhanBo: allocated,
    conLai: effective.total - allocated,
  };
}

export function entryView(entry: Ledger['entries'][number]) {
  const allocated = entry.allocations.reduce((sum, a) => sum + a.amount, 0n);
  return { ...entry, trangThai: entry.cancelledAt ? 'DA_HUY' : 'HIEU_LUC', daPhanBo: allocated, chuaPhanBo: entry.cancelledAt ? 0n : unallocated(entry.amount, entry.allocations) };
}
