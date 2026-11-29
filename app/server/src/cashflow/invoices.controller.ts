// M5-1 (docs/44 mục 2, 3, 4; PL-10 theo GPT, CHƯA ĐỐI CHIẾU bản gốc): nghĩa vụ lập hóa đơn và sổ hóa đơn.
// - PL-10 (TC-PL-008): nghiệm thu ký xong là có nghĩa vụ lập hóa đơn, dù chưa thu tiền. TC-PL-003: không phụ thuộc quy định áp
//   dụng của hợp đồng (PL-13) — không gọi contractGates để chặn.
// - Quá hạn lập hóa đơn CHỈ CẢNH BÁO; lập hóa đơn sau hạn vẫn cho lập (chặn chỉ làm trễ thêm), lưu kết quả kiểm tra kèm mã và
//   phiên bản quy tắc. Không bao giờ tự bật CHAN.
// - Hóa đơn nhập tay; hóa đơn điều chỉnh, thay thế trỏ về hóa đơn gốc; không sửa, không xóa — nhập sai thì hủy có lý do.
// - Quyền (mục 4): kế toán lập; giám đốc dự án, ban giám đốc xem; chỉ huy trưởng không xem được. Miễn nghĩa vụ: kế toán trưởng.
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { syncAccountingDocument } from '../accounting/accounting-outbox.js';
import { assertPeriodsOpen } from '../accounting/management-period.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zRateBp, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { checkResult, type LegalRuleRow, type RuleCheck } from '../legal/rules.js';
import { roundingRuleOf } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { expectedVat, obligationState, PL10_DUE_RULE_CODE } from './cashflow-calc.js';
import { cashflowContract, invoiceView, loadLedger, refreshObligationStatus, syncInvoiceObligations, type CashflowContract } from './cashflow-queries.js';

const zReason = z.string().trim().min(1, 'Phải ghi lý do.');
const ReasonInput = z.object({ lyDo: zReason });
const InvoiceInput = z.object({
  loai: z.enum(['GOC', 'DIEU_CHINH', 'THAY_THE']).default('GOC'),
  so: z.string().trim().min(1, 'Phải ghi số hóa đơn.').max(50),
  kyHieu: z.string().trim().min(1, 'Phải ghi ký hiệu hóa đơn.').max(50),
  ngay: zDate,
  doiTacId: zUuid.optional(),
  /** Hóa đơn điều chỉnh: số âm là điều chỉnh giảm. */
  giaTriTruocThue: zMoney,
  thueSuatPhanVan: zRateBp.nullable().optional(),
  /** Tiền thuế ghi trên hóa đơn; bỏ trống thì phần mềm tính theo thuế suất. */
  thue: zMoney.optional(),
  kyThanhToanId: zUuid.nullable().optional(),
  nghiaVuId: zUuid.nullable().optional(),
  hoaDonGocId: zUuid.optional(),
  ghiChu: z.string().trim().nullable().optional(),
});

const abs = (v: bigint) => (v < 0n ? -v : v);

@Controller()
export class InvoicesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  // ---------------------------------------------------------------- Nghĩa vụ lập hóa đơn (PL-10)

  /** Nghĩa vụ lập hóa đơn của hợp đồng nhận thầu, kèm trạng thái, hạn lập, cảnh báo quá hạn và hóa đơn đã lập. */
  @Get('hop-dong/:id/nghia-vu-hoa-don')
  async obligations(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await cashflowContract(scoped, me, id, 'DONG_TIEN_XEM');
    await syncInvoiceObligations(scoped, contract, me.userId);
    return this.obligationList(scoped, contract);
  }

  /** Ghi miễn lập hóa đơn cho một nghĩa vụ (phải có lý do). Quyền riêng của kế toán trưởng. */
  @Post('nghia-vu-hoa-don/:id/mien')
  async exempt(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.obligationOr404(scoped, id);
    requirePermission(me, 'NGHIA_VU_HOA_DON_MIEN', before.projectId);
    const { lyDo } = parseInput(ReasonInput, body);
    if (before.status === 'MIEN') throw new ConflictException('Nghĩa vụ này đã được ghi miễn.');
    if (before.status === 'DA_LAP') throw new ConflictException('Nghĩa vụ đã có hóa đơn; hủy hóa đơn trước nếu muốn ghi miễn.');
    await scoped.$transaction(async (tx) => {
      await tx.invoiceObligation.update({ where: { id }, data: { status: 'MIEN', exemptReason: lyDo, exemptById: me.userId, exemptAt: new Date() } });
      await writeAudit(tx, { entityType: 'InvoiceObligation', entityId: id, action: 'MIEN', projectId: before.projectId, userId: me.userId, before: { status: before.status }, after: { status: 'MIEN', lyDo } });
    });
    return this.obligationOne(scoped, id);
  }

  @Post('nghia-vu-hoa-don/:id/bo-mien')
  async unexempt(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.obligationOr404(scoped, id);
    requirePermission(me, 'NGHIA_VU_HOA_DON_MIEN', before.projectId);
    if (before.status !== 'MIEN') throw new ConflictException('Nghĩa vụ này không ở trạng thái miễn.');
    await scoped.$transaction(async (tx) => {
      await tx.invoiceObligation.update({ where: { id }, data: { status: 'CHO_LAP', exemptReason: null, exemptById: null, exemptAt: null } });
      await writeAudit(tx, { entityType: 'InvoiceObligation', entityId: id, action: 'BO_MIEN', projectId: before.projectId, userId: me.userId, before: { status: 'MIEN', lyDo: before.exemptReason }, after: { status: 'CHO_LAP' } });
    });
    return this.obligationOne(scoped, id);
  }

  // ---------------------------------------------------------------- Sổ hóa đơn

  @Get('hop-dong/:id/hoa-don')
  async list(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await cashflowContract(scoped, me, id, 'DONG_TIEN_XEM');
    const ledger = await loadLedger(scoped, contract.id);
    return ledger.invoices.map((i) => invoiceView(ledger, i));
  }

  @Get('hoa-don/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const invoice = await this.invoiceOr404(scoped, id);
    await cashflowContract(scoped, me, invoice.contractId, 'DONG_TIEN_XEM');
    return this.invoiceResult(scoped, id);
  }

  /**
   * Ghi một hóa đơn. Chiều suy từ hợp đồng: nhận thầu → bán ra (368 xuất cho bên giao thầu), giao thầu → mua vào (thầu phụ xuất).
   * Hóa đơn điều chỉnh cộng dồn vào hóa đơn gốc (âm = giảm); hóa đơn thay thế làm hóa đơn gốc hết hiệu lực và nhận phần đã phân bổ.
   */
  @Post('hop-dong/:id/hoa-don')
  async create(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await cashflowContract(scoped, me, id, 'DONG_TIEN_SUA');
    const input = parseInput(InvoiceInput, body);
    const direction = contract.direction === 'NHAN_THAU' ? 'BAN_RA' : 'MUA_VAO';
    const rate = input.thueSuatPhanVan ?? null;
    const computedVat = expectedVat(input.giaTriTruocThue, rate, roundingRuleOf(contract));
    const vat = input.thue ?? computedVat;
    const warnings: string[] = [];

    if (input.loai === 'DIEU_CHINH' ? input.giaTriTruocThue === 0n : input.giaTriTruocThue <= 0n) {
      throw new BadRequestException(input.loai === 'DIEU_CHINH' ? 'Giá trị điều chỉnh phải khác 0 (số âm là điều chỉnh giảm).' : 'Giá trị trước thuế của hóa đơn phải lớn hơn 0.');
    }
    if (vat !== 0n && vat < 0n !== input.giaTriTruocThue < 0n) throw new BadRequestException('Tiền thuế phải cùng dấu với giá trị trước thuế.');
    if (abs(vat) > abs(input.giaTriTruocThue)) throw new BadRequestException('Tiền thuế lớn hơn giá trị trước thuế: hãy kiểm tra lại số nhập.');
    if (rate === null && input.thue === undefined) warnings.push('Hóa đơn không ghi thuế suất nên tiền thuế để 0.');
    if (input.thue !== undefined && rate !== null && input.thue !== computedVat) warnings.push(`Tiền thuế trên hóa đơn (${input.thue} đồng) khác số tính theo thuế suất và cách làm tròn của hợp đồng (${computedVat} đồng).`);
    if ((input.loai === 'GOC') !== (input.hoaDonGocId === undefined)) {
      throw new BadRequestException(input.loai === 'GOC' ? 'Hóa đơn gốc không trỏ về hóa đơn khác.' : 'Hóa đơn điều chỉnh, thay thế phải chỉ ra hóa đơn gốc.');
    }

    const partnerId = input.doiTacId ?? (contract.direction === 'NHAN_THAU' ? contract.partyAId : contract.partyBId);
    if (!(await this.prisma.partner.findUnique({ where: { id: partnerId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy đối tác của hóa đơn.');
    if (await scoped.invoice.findFirst({ where: { contractId: contract.id, direction, series: input.kyHieu, number: input.so }, select: { id: true } })) {
      throw new ConflictException(`Hợp đồng đã có hóa đơn ký hiệu ${input.kyHieu} số ${input.so}.`);
    }

    const ledger = await loadLedger(scoped, contract.id);
    const original = input.hoaDonGocId ? ledger.invoices.find((i) => i.id === input.hoaDonGocId) : undefined;
    let obligationId = input.nghiaVuId ?? null;
    let periodId = input.kyThanhToanId ?? null;
    if (input.loai !== 'GOC') {
      if (!original) throw new BadRequestException('Không tìm thấy hóa đơn gốc trong hợp đồng này.');
      if (original.kind === 'DIEU_CHINH') throw new BadRequestException('Hóa đơn gốc phải là hóa đơn gốc hoặc hóa đơn thay thế, không phải hóa đơn điều chỉnh.');
      if (original.cancelledAt || original.replacedById) throw new ConflictException(`Hóa đơn số ${original.number} đã hủy hoặc đã bị thay thế.`);
      const allocated = ledger.totals.invoiceAllocated.get(original.id) ?? 0n;
      const newTotal = input.loai === 'DIEU_CHINH' ? ledger.effective.get(original.id)!.total + input.giaTriTruocThue + vat : input.giaTriTruocThue + vat;
      if (newTotal < 0n) throw new BadRequestException(`Điều chỉnh giảm vượt giá trị còn hiệu lực của hóa đơn số ${original.number}.`);
      if (newTotal < allocated) throw new ConflictException(`Hóa đơn số ${original.number} đã được phân bổ ${allocated} đồng, lớn hơn giá trị sau khi ${input.loai === 'DIEU_CHINH' ? 'điều chỉnh' : 'thay thế'} (${newTotal} đồng); hãy giảm phân bổ trước.`);
      // Hóa đơn điều chỉnh luôn theo nghĩa vụ và kỳ của hóa đơn gốc; hóa đơn thay thế mặc định kế thừa.
      obligationId = input.loai === 'DIEU_CHINH' ? original.obligationId : (input.nghiaVuId === undefined ? original.obligationId : obligationId);
      periodId = input.loai === 'DIEU_CHINH' ? original.paymentPeriodId : (input.kyThanhToanId === undefined ? original.paymentPeriodId : periodId);
    }

    const obligation = obligationId ? await scoped.invoiceObligation.findUnique({ where: { id: obligationId } }) : null;
    if (obligationId) {
      if (!obligation || obligation.contractId !== contract.id) throw new BadRequestException('Không tìm thấy nghĩa vụ lập hóa đơn của hợp đồng này.');
      if (input.loai !== 'DIEU_CHINH' && obligation.status === 'MIEN') throw new ConflictException('Nghĩa vụ này đang ghi miễn; bỏ miễn trước khi gắn hóa đơn.');
      if (input.loai === 'GOC' && obligation.supersededAt) throw new ConflictException('Biên bản nghiệm thu của nghĩa vụ này đã bị thay thế; không gắn hóa đơn mới vào được.');
    }
    if (periodId && !ledger.periodRows.some((p) => p.id === periodId && p.status !== 'HUY')) throw new BadRequestException('Không tìm thấy kỳ thanh toán (chưa hủy) của hợp đồng này.');

    // PL-10: lập sau hạn thì CẢNH BÁO và lưu kết quả kèm mã, phiên bản quy tắc; không chặn.
    const checks = input.loai === 'GOC' && obligation ? await this.lateCheck(obligation, input.ngay) : [];

    const created = await scoped.$transaction(async (tx) => {
      // M15-3 (docs/51 mục M15.4, FIN-03): hóa đơn có ngày trong tháng đã khóa kỳ quản trị thì không lập; thay thế hóa đơn của tháng đã khóa cũng không.
      await assertPeriodsOpen(tx, [input.ngay, input.loai === 'THAY_THE' ? original?.date : null], 'lập');
      const invoice = await tx.invoice.create({
        data: {
          projectId: contract.projectId, contractId: contract.id, direction, kind: input.loai, number: input.so, series: input.kyHieu, date: input.ngay, partnerId,
          amountBeforeTax: input.giaTriTruocThue, vatRateBp: rate, vatAmount: vat, totalAmount: input.giaTriTruocThue + vat,
          paymentPeriodId: periodId, obligationId, originalInvoiceId: original?.id ?? null, note: input.ghiChu || null, createdById: me.userId,
        },
      });
      if (input.loai === 'THAY_THE' && original) {
        await tx.invoice.update({ where: { id: original.id }, data: { replacedById: invoice.id } });
        await tx.cashAllocation.updateMany({ where: { invoiceId: original.id }, data: { invoiceId: invoice.id } });
      }
      await refreshObligationStatus(tx as unknown as ScopedPrisma, obligationId);
      if (original && original.obligationId !== obligationId) await refreshObligationStatus(tx as unknown as ScopedPrisma, original.obligationId);
      await this.rules.record(tx as unknown as ScopedPrisma, { projectId: contract.projectId, entityType: 'Invoice', entityId: invoice.id }, checks, me.userId);
      // M15-1 (docs/51 mục M15.4): hóa đơn bán ra vào hộp thư đi kế toán trong cùng giao dịch; hóa đơn bị thay thế cần hủy bên kế toán.
      await syncAccountingDocument(tx as unknown as ScopedPrisma, 'HOA_DON', invoice.id, me.userId);
      if (original && input.loai === 'THAY_THE') await syncAccountingDocument(tx as unknown as ScopedPrisma, 'HOA_DON', original.id, me.userId);
      await writeAudit(tx, { entityType: 'Invoice', entityId: invoice.id, action: 'LAP', projectId: contract.projectId, userId: me.userId, after: invoice });
      return invoice;
    });
    return { ...(await this.invoiceResult(scoped, created.id)), canhBao: [...warnings, ...checks.filter((c) => c.outcome !== 'DAT').map((c) => c.message)], kiemTraPhapLy: checks };
  }

  /** Hủy hóa đơn nhập sai (giữ bản ghi). Phải gỡ phân bổ và hủy các hóa đơn điều chỉnh của nó trước. */
  @Post('hoa-don/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const invoice = await this.invoiceOr404(scoped, id);
    const contract = await cashflowContract(scoped, me, invoice.contractId, 'DONG_TIEN_SUA');
    const { lyDo } = parseInput(ReasonInput, body);
    if (invoice.cancelledAt) throw new ConflictException('Hóa đơn này đã hủy.');
    if (invoice.replacedById) throw new ConflictException('Hóa đơn này đã bị thay thế; hãy hủy hóa đơn thay thế trước.');
    const ledger = await loadLedger(scoped, contract.id);
    if (invoice.kind === 'DIEU_CHINH') {
      const root = invoice.originalInvoiceId ? ledger.effective.get(invoice.originalInvoiceId) : undefined;
      const allocated = invoice.originalInvoiceId ? (ledger.totals.invoiceAllocated.get(invoice.originalInvoiceId) ?? 0n) : 0n;
      if (root?.live && root.total - invoice.totalAmount < allocated) throw new ConflictException('Hủy hóa đơn điều chỉnh này làm giá trị hóa đơn gốc thấp hơn số đã phân bổ; hãy giảm phân bổ trước.');
    } else {
      if ((ledger.totals.invoiceAllocated.get(id) ?? 0n) > 0n) throw new ConflictException('Hóa đơn đang có tiền phân bổ; hãy gỡ phân bổ trước khi hủy.');
      if (ledger.effective.get(id)!.adjustmentIds.length) throw new ConflictException('Hóa đơn đang có hóa đơn điều chỉnh; hãy hủy các hóa đơn điều chỉnh trước.');
    }
    await scoped.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [invoice.date], 'hủy'); // M15-3
      await tx.invoice.update({ where: { id }, data: { cancelledAt: new Date(), cancelReason: lyDo, cancelledById: me.userId } });
      // Hủy hóa đơn thay thế: hóa đơn bị thay trở lại hiệu lực.
      if (invoice.kind === 'THAY_THE') await tx.invoice.updateMany({ where: { replacedById: id }, data: { replacedById: null } });
      await refreshObligationStatus(tx as unknown as ScopedPrisma, invoice.obligationId);
      // M15-1: hủy hóa đơn → bản ghi xuất kế toán CAN_HUY (đã xuất) hoặc DA_HUY (chưa xuất); hóa đơn bị thay trở lại hiệu lực thì xuất lại.
      await syncAccountingDocument(tx as unknown as ScopedPrisma, 'HOA_DON', id, me.userId);
      if (invoice.kind === 'THAY_THE' && invoice.originalInvoiceId) await syncAccountingDocument(tx as unknown as ScopedPrisma, 'HOA_DON', invoice.originalInvoiceId, me.userId);
      await writeAudit(tx, { entityType: 'Invoice', entityId: id, action: 'HUY', projectId: invoice.projectId, userId: me.userId, before: { trangThai: 'HIEU_LUC' }, after: { trangThai: 'DA_HUY', lyDo } });
    });
    return this.invoiceResult(scoped, id);
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async obligationOr404(scoped: ScopedPrisma, id: string) {
    const obligation = zUuid.safeParse(id).success ? await scoped.invoiceObligation.findUnique({ where: { id } }) : null;
    if (!obligation) throw new NotFoundException('Không tìm thấy nghĩa vụ lập hóa đơn.');
    return obligation;
  }

  private async invoiceOr404(scoped: ScopedPrisma, id: string) {
    const invoice = zUuid.safeParse(id).success ? await scoped.invoice.findUnique({ where: { id } }) : null;
    if (!invoice) throw new NotFoundException('Không tìm thấy hóa đơn.');
    return invoice;
  }

  private async invoiceResult(scoped: ScopedPrisma, id: string) {
    const invoice = await this.invoiceOr404(scoped, id);
    const ledger = await loadLedger(scoped, invoice.contractId);
    return invoiceView(ledger, ledger.invoices.find((i) => i.id === id)!);
  }

  private async obligationList(scoped: ScopedPrisma, contract: CashflowContract) {
    const obligations = await scoped.invoiceObligation.findMany({ where: { contractId: contract.id }, orderBy: [{ arisenDate: 'asc' }, { createdAt: 'asc' }] });
    const invoices = await scoped.invoice.findMany({ where: { contractId: contract.id } });
    const records = await scoped.acceptanceRecord.findMany({ where: { id: { in: obligations.map((o) => o.recordId) } }, select: { id: true, number: true, version: true } });
    const recordById = new Map(records.map((r) => [r.id, r]));
    const now = today();
    return obligations.map((o) => {
      const state = obligationState(o, invoices, now);
      const record = recordById.get(o.recordId);
      return {
        ...o,
        ...state,
        bienBan: record ? { id: record.id, so: record.number, phienBan: record.version } : null,
        hoaDonIds: invoices.filter((i) => i.obligationId === o.id && !i.cancelledAt).map((i) => i.id),
        canhBao: state.quaHan ? [`Đã quá hạn lập hóa đơn ${state.soNgayQuaHan} ngày (quy tắc ${o.ruleCode} phiên bản ${o.ruleVersion}, chưa đối chiếu bản gốc — chỉ cảnh báo).`] : [],
        ...(o.dueDate ? {} : { ghiChuHan: 'Không có quy tắc hạn lập hóa đơn áp dụng tại ngày phát sinh.' }),
      };
    });
  }

  private async obligationOne(scoped: ScopedPrisma, id: string) {
    const obligation = await this.obligationOr404(scoped, id);
    const contract = await scoped.contract.findUniqueOrThrow({ where: { id: obligation.contractId } });
    return (await this.obligationList(scoped, contract)).find((o) => o.id === id)!;
  }

  /** PL-10: so ngày hóa đơn với hạn lập đã ghi trên nghĩa vụ, theo đúng quy tắc (mã, phiên bản) đã dùng khi sinh nghĩa vụ. */
  private async lateCheck(obligation: { dueDate: Date | null; ruleCode: string | null; ruleVersion: number | null; arisenDate: Date }, invoiceDate: Date): Promise<RuleCheck[]> {
    if (!obligation.dueDate || !obligation.ruleCode || obligation.ruleVersion === null) return [];
    const rule = (await this.prisma.legalRule.findUnique({ where: { code_version: { code: obligation.ruleCode, version: obligation.ruleVersion } } })) as LegalRuleRow | null;
    const late = invoiceDate > obligation.dueDate;
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    return [checkResult(PL10_DUE_RULE_CODE, rule, late, late ? `Hóa đơn lập ngày ${iso(invoiceDate)}, sau hạn lập ${iso(obligation.dueDate)} tính từ ngày nghiệm thu ${iso(obligation.arisenDate)}` : 'Hóa đơn lập trong hạn.', { ngayHoaDon: iso(invoiceDate), hanLap: iso(obligation.dueDate), ngayPhatSinh: iso(obligation.arisenDate) })];
  }
}
