// M5-1 (docs/44 mục 2, 3, 4): sổ thu chi theo hợp đồng và phân bổ vào hóa đơn hoặc kỳ thanh toán.
// - Hợp đồng nhận thầu ghi THU (tiền bên giao thầu trả), hợp đồng giao thầu ghi CHI (tiền trả thầu phụ).
// - Tiền phân bổ không vượt số tiền của lần thu chi, giá trị còn hiệu lực của hóa đơn, giá trị của kỳ; phần thừa là "thu trước
//   chưa phân bổ" (không mất, không tự gán). Kiểm tra lại trong giao dịch sau khi khóa dòng hợp đồng để hai người cùng phân bổ
//   không làm vượt.
// - Không sửa, không xóa lần thu chi: nhập sai thì hủy có lý do (phân bổ của nó được gỡ, lịch sử giữ vết).
// - Chứng từ chỉ ghi số tham chiếu; không lưu số tài khoản ngân hàng.
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { syncAccountingDocument } from '../accounting/accounting-outbox.js';
import { assertPeriodsOpen } from '../accounting/management-period.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { allocationProblems, obligationState, type AllocationRow } from './cashflow-calc.js';
import { openingAllocationProblems } from '../projects/opening-balance-calc.js';
import { openingAllocated } from '../projects/opening-balances.controller.js';
import { cashflowContract, entryView, invoiceView, loadLedger, syncInvoiceObligations, type CashflowContract } from './cashflow-queries.js';

const zPositive = zMoney.refine((v) => v > 0n, 'Số tiền phải lớn hơn 0.');
// M32-16f: `noDauKyId` = số liệu đầu kỳ (đã duyệt) của dự án — phân bổ tiền thu sau ngày chốt vào nợ trên phiếu giá đầu kỳ.
const AllocationInput = z.object({ hoaDonId: zUuid.optional(), kyThanhToanId: zUuid.optional(), noDauKyId: zUuid.optional(), soTien: zMoney });
const zAllocations = z.array(AllocationInput).max(200);
const CashInput = z.object({
  ngay: zDate,
  soTien: zPositive,
  doiTacId: zUuid.optional(),
  kyThanhToanId: zUuid.nullable().optional(),
  chungTu: z.string().trim().min(1, 'Phải ghi số chứng từ.').max(200),
  ghiChu: z.string().trim().nullable().optional(),
  phanBo: zAllocations.optional(),
});
const AllocateInput = z.object({ phanBo: zAllocations });
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.') });

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
const toRows = (input: z.infer<typeof zAllocations>): AllocationRow[] => input.map((a) => ({ invoiceId: a.hoaDonId ?? null, paymentPeriodId: a.kyThanhToanId ?? null, openingBalanceId: a.noDauKyId ?? null, amount: a.soTien }));
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

@Controller()
export class CashController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('hop-dong/:id/thu-chi')
  async list(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await cashflowContract(scoped, me, id, 'DONG_TIEN_XEM');
    return (await loadLedger(scoped, contract.id)).entries.map(entryView);
  }

  @Get('thu-chi/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const entry = await this.entryOr404(scoped, id);
    await cashflowContract(scoped, me, entry.contractId, 'DONG_TIEN_XEM');
    return this.result(scoped, id);
  }

  /** Ghi một lần thu (hợp đồng nhận thầu) hoặc chi (hợp đồng giao thầu), có thể kèm phân bổ ngay. */
  @Post('hop-dong/:id/thu-chi')
  async create(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await cashflowContract(scoped, me, id, 'DONG_TIEN_SUA');
    const input = parseInput(CashInput, body);
    const partnerId = input.doiTacId ?? (contract.direction === 'NHAN_THAU' ? contract.partyAId : contract.partyBId);
    if (!(await this.prisma.partner.findUnique({ where: { id: partnerId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy đối tác của lần thu chi.');
    const rows = toRows(input.phanBo ?? []);
    const created = await scoped.$transaction(async (tx) => {
      // M15-3 (docs/51 mục M15.4, FIN-03): ngày thu chi trong tháng đã khóa kỳ quản trị thì không ghi.
      await assertPeriodsOpen(tx, [input.ngay], 'ghi');
      await this.lockAndCheck(tx, contract, null, input.soTien, rows, input.kyThanhToanId ?? null, isoDay(input.ngay));
      const entry = await tx.cashEntry.create({
        data: {
          projectId: contract.projectId, contractId: contract.id, direction: contract.direction === 'NHAN_THAU' ? 'THU' : 'CHI', date: input.ngay, amount: input.soTien, partnerId,
          paymentPeriodId: input.kyThanhToanId ?? null, documentRef: input.chungTu, note: input.ghiChu || null, createdById: me.userId,
          allocations: { create: rows.map((r) => ({ projectId: contract.projectId, contractId: contract.id, invoiceId: r.invoiceId, paymentPeriodId: r.paymentPeriodId, openingBalanceId: r.openingBalanceId ?? null, amount: r.amount, createdById: me.userId })) },
        },
      });
      // M15-1 (docs/51 mục M15.4): thu chi vào hộp thư đi kế toán trong cùng giao dịch.
      await syncAccountingDocument(tx as unknown as ScopedPrisma, 'THU_CHI', entry.id, me.userId);
      await writeAudit(tx, { entityType: 'CashEntry', entityId: entry.id, action: 'GHI', projectId: contract.projectId, userId: me.userId, after: { ...entry, phanBo: rows } });
      return entry;
    });
    return this.result(scoped, created.id);
  }

  /** Đặt lại toàn bộ phân bổ của một lần thu chi (gửi danh sách rỗng để gỡ hết). */
  @Put('thu-chi/:id/phan-bo')
  async allocate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const entry = await this.entryOr404(scoped, id);
    const contract = await cashflowContract(scoped, me, entry.contractId, 'DONG_TIEN_SUA');
    if (entry.cancelledAt) throw new ConflictException('Lần thu chi này đã hủy.');
    const rows = toRows(parseInput(AllocateInput, body).phanBo);
    await scoped.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [entry.date], 'sửa phân bổ của'); // M15-3
      await this.lockAndCheck(tx, contract, id, entry.amount, rows, null, isoDay(entry.date));
      const before = await tx.cashAllocation.findMany({ where: { cashEntryId: id } });
      await tx.cashAllocation.deleteMany({ where: { cashEntryId: id } });
      await tx.cashAllocation.createMany({ data: rows.map((r) => ({ projectId: entry.projectId, contractId: entry.contractId, cashEntryId: id, invoiceId: r.invoiceId, paymentPeriodId: r.paymentPeriodId, openingBalanceId: r.openingBalanceId ?? null, amount: r.amount, createdById: me.userId })) });
      await writeAudit(tx, { entityType: 'CashEntry', entityId: id, action: 'PHAN_BO', projectId: entry.projectId, userId: me.userId, before: { phanBo: before.map((b) => ({ invoiceId: b.invoiceId, paymentPeriodId: b.paymentPeriodId, openingBalanceId: b.openingBalanceId, amount: b.amount })) }, after: { phanBo: rows } });
    });
    return this.result(scoped, id);
  }

  /** Hủy lần thu chi nhập sai: gỡ phân bổ, giữ bản ghi và lý do. */
  @Post('thu-chi/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const entry = await this.entryOr404(scoped, id);
    await cashflowContract(scoped, me, entry.contractId, 'DONG_TIEN_SUA');
    const { lyDo } = parseInput(ReasonInput, body);
    if (entry.cancelledAt) throw new ConflictException('Lần thu chi này đã hủy.');
    await scoped.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [entry.date], 'hủy'); // M15-3
      const before = await tx.cashAllocation.findMany({ where: { cashEntryId: id } });
      await tx.cashAllocation.deleteMany({ where: { cashEntryId: id } });
      await tx.cashEntry.update({ where: { id }, data: { cancelledAt: new Date(), cancelReason: lyDo, cancelledById: me.userId } });
      await syncAccountingDocument(tx as unknown as ScopedPrisma, 'THU_CHI', id, me.userId);
      await writeAudit(tx, { entityType: 'CashEntry', entityId: id, action: 'HUY', projectId: entry.projectId, userId: me.userId, before: { trangThai: 'HIEU_LUC', phanBo: before.map((b) => ({ invoiceId: b.invoiceId, paymentPeriodId: b.paymentPeriodId, openingBalanceId: b.openingBalanceId, amount: b.amount })) }, after: { trangThai: 'DA_HUY', lyDo } });
    });
    return this.result(scoped, id);
  }

  /**
   * Tổng hợp dòng tiền của một hợp đồng — ba mốc: đã nghiệm thu, đã xuất hóa đơn, đã thu (chi); và từng kỳ thanh toán còn phải
   * thu (trả) bao nhiêu. Số của cả hợp đồng; phần riêng của 368 trong liên danh, tuổi nợ, nhắc hạn: việc M5-2.
   */
  @Get('hop-dong/:id/dong-tien/tong-hop')
  async summary(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await cashflowContract(scoped, me, id, 'DONG_TIEN_XEM');
    await syncInvoiceObligations(scoped, contract, me.userId);
    const ledger = await loadLedger(scoped, contract.id);
    const events = await scoped.acceptanceEvent.findMany({ where: { contractId: contract.id, supersededAt: null }, select: { amount: true } });
    const obligations = await scoped.invoiceObligation.findMany({ where: { contractId: contract.id, supersededAt: null } });
    const now = today();
    const states = obligations.map((o) => ({ o, s: obligationState(o, ledger.invoices, now) }));
    const live = [...ledger.effective.values()].filter((e) => e.live);
    const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n);
    const cashTotal = sum(ledger.liveEntries.map((e) => e.amount));
    const allocated = sum(ledger.allocations.map((a) => a.amount));
    // M32-16f: nợ trên phiếu giá đầu kỳ của dự án (đích phân bổ tiền thu sau ngày chốt) — chỉ hợp đồng nhận thầu, số đầu kỳ đã duyệt.
    let noDauKy: { id: string; ngayChot: string; noPhieuGia: bigint; daPhanBo: bigint; conLai: bigint } | null = null;
    if (contract.direction === 'NHAN_THAU') {
      const opening = await scoped.projectOpeningBalance.findUnique({ where: { projectId: contract.projectId } });
      if (opening?.status === 'DA_DUYET' && opening.unpaidOnInvoices > 0n) {
        const done = await openingAllocated(scoped, opening.id);
        noDauKy = { id: opening.id, ngayChot: isoDay(opening.cutoffDate), noPhieuGia: opening.unpaidOnInvoices, daPhanBo: done.amount, conLai: opening.unpaidOnInvoices - done.amount };
      }
    }
    return {
      contractId: contract.id,
      chieu: contract.direction === 'NHAN_THAU' ? 'THU' : 'CHI',
      noDauKy,
      daNghiemThu: sum(events.map((e) => e.amount)),
      nghiaVuHoaDon: {
        soChoLap: states.filter((x) => x.s.trangThai === 'CHO_LAP').length,
        giaTriChoLap: sum(states.filter((x) => x.s.trangThai === 'CHO_LAP').map((x) => x.o.amount)),
        soQuaHan: states.filter((x) => x.s.quaHan).length,
        soMien: states.filter((x) => x.s.trangThai === 'MIEN').length,
      },
      hoaDon: { soHoaDon: live.length, truocThue: sum(live.map((e) => e.beforeTax)), thue: sum(live.map((e) => e.vat)), tong: sum(live.map((e) => e.total)) },
      thuChi: { soLan: ledger.liveEntries.length, tong: cashTotal, daPhanBo: allocated, chuaPhanBo: cashTotal - allocated },
      kyThanhToan: ledger.periodRows.filter((p) => p.status !== 'HUY').map((p) => {
        const value = ledger.periods.get(p.id)!.value;
        const paid = ledger.totals.periodPaid.get(p.id) ?? 0n;
        return { id: p.id, periodNo: p.periodNo, status: p.status, fromDate: p.fromDate, toDate: p.toDate, giaTri: value, daThuChi: paid, conLai: value === null ? null : value - paid };
      }),
    };
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async entryOr404(scoped: ScopedPrisma, id: string) {
    const entry = zUuid.safeParse(id).success ? await scoped.cashEntry.findUnique({ where: { id } }) : null;
    if (!entry) throw new NotFoundException('Không tìm thấy lần thu chi.');
    return entry;
  }

  /** Khóa dòng hợp đồng (hai người cùng phân bổ phải xếp hàng), nạp lại sổ rồi kiểm tra bộ phân bổ mới. */
  private async lockAndCheck(tx: Tx, contract: CashflowContract, entryId: string | null, entryAmount: bigint, rows: AllocationRow[], periodRef: string | null, entryDateIso: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "Contract" WHERE id = ${contract.id}::uuid FOR UPDATE`;
    const ledger = await loadLedger(tx as unknown as ScopedPrisma, contract.id);
    if (periodRef && !ledger.periodRows.some((p) => p.id === periodRef && p.status !== 'HUY')) throw new BadRequestException('Không tìm thấy kỳ thanh toán (chưa hủy) của hợp đồng này.');
    const problems = allocationProblems({ entryAmount, proposed: rows, others: ledger.allocations.filter((a) => a.cashEntryId !== entryId), invoices: ledger.invoices, periods: ledger.periods });
    if (!problems.length && rows.some((r) => r.openingBalanceId)) {
      // M32-16f: nợ đầu kỳ là của cả dự án (nhiều hợp đồng cùng trả được) — khóa dòng số đầu kỳ để hai lần phân bổ cùng lúc không vượt nợ.
      await tx.$queryRaw`SELECT id FROM "ProjectOpeningBalance" WHERE "projectId" = ${contract.projectId}::uuid FOR UPDATE`;
      const opening = await tx.projectOpeningBalance.findUnique({ where: { projectId: contract.projectId }, select: { id: true, projectId: true, status: true, cutoffDate: true, unpaidOnInvoices: true } });
      const others = opening ? await openingAllocated(tx, opening.id, entryId ? { excludeEntryId: entryId } : {}) : { amount: 0n };
      problems.push(...openingAllocationProblems({
        rows,
        entry: { projectId: contract.projectId, direction: contract.direction === 'NHAN_THAU' ? 'THU' : 'CHI', dateIso: entryDateIso },
        opening: opening ? { ...opening, cutoffIso: isoDay(opening.cutoffDate) } : null,
        otherAllocated: others.amount,
      }));
    }
    if (problems.length) throw new BadRequestException({ message: 'Phân bổ chưa hợp lệ.', chiTiet: problems });
  }

  private async result(scoped: ScopedPrisma, id: string) {
    const entry = await this.entryOr404(scoped, id);
    const ledger = await loadLedger(scoped, entry.contractId);
    const view = entryView(ledger.entries.find((e) => e.id === id)!);
    const invoiceIds = new Set(view.allocations.map((a) => a.invoiceId).filter((v): v is string => Boolean(v)));
    return { ...view, hoaDonLienQuan: ledger.invoices.filter((i) => invoiceIds.has(i.id)).map((i) => invoiceView(ledger, i)) };
  }
}
