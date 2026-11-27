// M11-4 (docs/47 mục 4.5, 5; PL-25, PL-26 — CHUA-DOI-CHIEU; TC-PL-018): đưa phát sinh, điều chỉnh giá theo THAY ĐỔI HỢP ĐỒNG ĐÃ
// CHẤP THUẬN vào kỳ thanh toán (quyền THANH_TOAN_LAP, kỳ còn nháp, kỳ mới nhất).
// - Phát sinh trước phụ lục: chỉ khi hợp đồng bật cờ (mặc định của cấu hình `thayDoi` là tắt); chỉ thay đổi đã chấp thuận chưa vào
//   phụ lục; tổng các kỳ không vượt giá trị chấp thuận (chặn — quy tắc nghiệp vụ, không phải quy tắc pháp lý CHAN).
// - Điều chỉnh giá cách số tiền: mỗi dòng chỉ vào một kỳ. "Cần điều chỉnh" do đơn giá điều chỉnh chấp thuận sau khi kỳ cũ đã chụp số:
//   chọn đưa vào kỳ này. Phần chênh theo đơn giá điều chỉnh thì tự tính theo dòng kỳ (payment-changes.ts), không chọn tay.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Put } from '@nestjs/common';
import { z } from 'zod';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { PAYABLE_CHANGE_STATUSES } from '../changes/changes-calc.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zMoney, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { roundingRuleOf } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { checkVariationPayment } from './payment-changes-calc.js';
import { changeAmountsOf, loadPeriodChangeAmounts, payBeforeAmendmentOf, variationPaidByChange } from './payment-changes.js';

const Input = z.object({
  /** Phát sinh đã chấp thuận chưa vào phụ lục và số tiền đưa vào kỳ này. Gửi thì thay toàn bộ; không gửi thì giữ nguyên. */
  phatSinh: z.array(z.object({ thayDoiId: zUuid, soTien: zMoney })).max(200).optional(),
  /** Mã các dòng điều chỉnh giá cách SỐ TIỀN đưa vào kỳ này. */
  dieuChinhSoTien: z.array(zUuid).max(200).optional(),
  /** Mã các bản ghi "cần điều chỉnh" (do đơn giá điều chỉnh chấp thuận sau khi kỳ cũ đã chụp số) đưa vào kỳ này. */
  dieuChinhKyTruoc: z.array(zUuid).max(200).optional(),
});

@Controller()
export class PaymentChangesController {
  constructor(private readonly prisma: PrismaService) {}

  /** Các khoản theo thay đổi ĐÃ đưa vào kỳ và các khoản CÒN đưa vào được. Có số tiền nên che như đơn giá giao thầu. */
  @Get('thanh-toan/ky/:id/thay-doi')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const period = await this.periodOr404(scoped, id);
    const contract = await getContractOr404(scoped, period.contractId);
    if (!canSeeContractPriceTotals(outputContextFor(me), contract)) throw new ForbiddenException('Cần quyền xem đơn giá giao thầu để xem phát sinh, điều chỉnh giá của kỳ này.');
    return this.view(scoped, contract, id);
  }

  @Put('thanh-toan/ky/:id/thay-doi')
  async put(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const period = await this.periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_LAP', period.projectId);
    if (period.status !== 'NHAP') throw new ConflictException('Kỳ thanh toán không còn ở trạng thái nháp nên không đổi được phát sinh, điều chỉnh giá.');
    const later = await scoped.paymentPeriod.findFirst({ where: { contractId: period.contractId, periodNo: { gt: period.periodNo }, status: { not: 'HUY' } }, select: { periodNo: true } });
    if (later) throw new ConflictException(`Hợp đồng đã có kỳ ${later.periodNo} sau kỳ này; chỉ sửa được kỳ mới nhất để không làm lệch lũy kế.`);
    const contract = await getContractOr404(scoped, period.contractId);
    if (!canSeeContractPriceTotals(outputContextFor(me), contract)) throw new ForbiddenException('Cần quyền xem đơn giá giao thầu để đưa phát sinh, điều chỉnh giá vào kỳ này.');
    const input = parseInput(Input, body);
    if (input.phatSinh?.length && !(await payBeforeAmendmentOf(this.prisma, contract))) {
      throw new ConflictException('Hợp đồng chưa cho thanh toán phát sinh trước khi có phụ lục: phát sinh chỉ thanh toán qua dòng BOQ khi phụ lục có hiệu lực. Muốn thanh toán trước, bật cờ ở cấu hình thay đổi của hợp đồng.');
    }
    const duplicate = (list: readonly string[] | undefined) => !!list && new Set(list).size !== list.length;
    if (duplicate(input.phatSinh?.map((p) => p.thayDoiId)) || duplicate(input.dieuChinhSoTien) || duplicate(input.dieuChinhKyTruoc)) throw new BadRequestException('Mỗi khoản chỉ chọn một lần trong một kỳ.');

    await scoped.$transaction(async (tx) => {
      // Khóa dòng hợp đồng: hai kỳ, hai người không cùng lúc đưa một khoản vào quá số được chấp thuận.
      await tx.$queryRaw`SELECT id FROM "Contract" WHERE id = ${contract.id}::uuid FOR UPDATE`;
      const problems: string[] = [];
      if (input.phatSinh) {
        const changes = new Map((await tx.contractChange.findMany({ where: { id: { in: input.phatSinh.map((p) => p.thayDoiId) }, contractId: contract.id } })).map((c) => [c.id, c]));
        const paid = await variationPaidByChange(tx, contract.id, id);
        for (const item of input.phatSinh) {
          const change = changes.get(item.thayDoiId);
          if (!change) problems.push('Có thay đổi không thuộc hợp đồng này.');
          else problems.push(...checkVariationPayment({ number: change.number, kind: change.kind, status: change.status, approvedAmount: change.approvedAmount, inOtherPeriods: paid.get(change.id) ?? 0n, amount: item.soTien }));
        }
      }
      const livePeriods = new Set((await tx.paymentPeriod.findMany({ where: { contractId: contract.id, status: { not: 'HUY' } }, select: { id: true } })).map((p) => p.id));
      const amountLines = input.dieuChinhSoTien?.length ? await tx.contractChangePriceLine.findMany({ where: { id: { in: input.dieuChinhSoTien }, contractId: contract.id, mode: 'SO_TIEN' }, include: { change: { select: { number: true, status: true } } } }) : [];
      if (input.dieuChinhSoTien && amountLines.length !== input.dieuChinhSoTien.length) problems.push('Có dòng điều chỉnh giá không thuộc hợp đồng này hoặc không phải cách số tiền.');
      for (const line of amountLines) {
        if (!(PAYABLE_CHANGE_STATUSES as readonly string[]).includes(line.change.status) || line.approvedAmount === null) problems.push(`Thay đổi ${line.change.number} chưa được chấp thuận nên dòng "${line.description}" chưa đưa vào kỳ được.`);
        else if (line.approvedAmount === 0n) problems.push(`Dòng "${line.description}" của thay đổi ${line.change.number} không được chấp thuận số tiền nào.`);
        else if (line.paymentPeriodId && line.paymentPeriodId !== id && livePeriods.has(line.paymentPeriodId)) problems.push(`Dòng "${line.description}" của thay đổi ${line.change.number} đã đưa vào một kỳ khác; mỗi dòng chỉ vào một kỳ.`);
      }
      const pendings = input.dieuChinhKyTruoc?.length ? await tx.pendingAdjustment.findMany({ where: { id: { in: input.dieuChinhKyTruoc }, contractId: contract.id, changeId: { not: null } }, include: { period: { select: { periodNo: true } } } }) : [];
      if (input.dieuChinhKyTruoc && pendings.length !== input.dieuChinhKyTruoc.length) problems.push('Có khoản cần điều chỉnh không thuộc hợp đồng này.');
      for (const pending of pendings) {
        if (pending.period.periodNo >= period.periodNo) problems.push(`Khoản cần điều chỉnh của kỳ ${pending.period.periodNo} chỉ đưa vào kỳ SAU kỳ đó.`);
        else if (pending.includedPeriodId && pending.includedPeriodId !== id && livePeriods.has(pending.includedPeriodId)) problems.push(`Khoản cần điều chỉnh của kỳ ${pending.period.periodNo} đã đưa vào một kỳ khác.`);
      }
      if (problems.length) throw new BadRequestException({ message: 'Chưa đưa được phát sinh, điều chỉnh giá vào kỳ.', chiTiet: [...new Set(problems)] });

      if (input.phatSinh) {
        await tx.paymentPeriodChange.deleteMany({ where: { periodId: id } });
        await tx.paymentPeriodChange.createMany({ data: input.phatSinh.map((p) => ({ projectId: period.projectId, periodId: id, contractId: contract.id, changeId: p.thayDoiId, amount: p.soTien, createdById: me.userId })) });
      }
      if (input.dieuChinhSoTien) {
        await tx.contractChangePriceLine.updateMany({ where: { paymentPeriodId: id }, data: { paymentPeriodId: null } });
        await tx.contractChangePriceLine.updateMany({ where: { id: { in: input.dieuChinhSoTien } }, data: { paymentPeriodId: id } });
      }
      if (input.dieuChinhKyTruoc) {
        await tx.pendingAdjustment.updateMany({ where: { includedPeriodId: id }, data: { includedPeriodId: null, resolvedAt: null } });
        await tx.pendingAdjustment.updateMany({ where: { id: { in: input.dieuChinhKyTruoc } }, data: { includedPeriodId: id, resolvedAt: new Date() } });
      }
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: id, action: 'SUA_THAY_DOI_TRONG_KY', projectId: period.projectId, userId: me.userId, after: { phatSinh: input.phatSinh, dieuChinhSoTien: input.dieuChinhSoTien, dieuChinhKyTruoc: input.dieuChinhKyTruoc } });
    });
    return this.view(scoped, contract, id);
  }

  private async periodOr404(scoped: ScopedPrisma, id: string) {
    const period = zUuid.safeParse(id).success ? await scoped.paymentPeriod.findUnique({ where: { id }, include: { lines: true } }) : null;
    if (!period) throw new NotFoundException('Không tìm thấy kỳ thanh toán.');
    return period;
  }

  private async view(scoped: ScopedPrisma, contract: Awaited<ReturnType<typeof getContractOr404>>, periodId: string) {
    const period = await this.periodOr404(scoped, periodId);
    const chosen = changeAmountsOf(await loadPeriodChangeAmounts(scoped, contract.id, [period], roundingRuleOf(contract)), periodId);
    const allowed = await payBeforeAmendmentOf(this.prisma, contract);
    const paid = await variationPaidByChange(scoped, contract.id);
    const livePeriods = new Set((await scoped.paymentPeriod.findMany({ where: { contractId: contract.id, status: { not: 'HUY' } }, select: { id: true } })).map((p) => p.id));
    const variations = await scoped.contractChange.findMany({ where: { contractId: contract.id, kind: 'PHAT_SINH', status: { in: ['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN'] }, approvedAmount: { gt: 0 } }, orderBy: { seq: 'asc' } });
    const amountLines = await scoped.contractChangePriceLine.findMany({ where: { contractId: contract.id, mode: 'SO_TIEN', approvedAmount: { not: null }, change: { status: { in: [...PAYABLE_CHANGE_STATUSES] } } }, include: { change: { select: { number: true, seq: true } } }, orderBy: [{ change: { seq: 'asc' } }, { sortOrder: 'asc' }] });
    const pendings = await scoped.pendingAdjustment.findMany({ where: { contractId: contract.id, changeId: { not: null }, period: { periodNo: { lt: period.periodNo } } }, include: { period: { select: { periodNo: true } } }, orderBy: { createdAt: 'asc' } });
    const free = (linked: string | null) => !linked || linked === periodId || !livePeriods.has(linked);
    return {
      kyId: periodId, trangThai: period.status,
      // TC-PL-018: cờ tắt thì phát sinh chỉ thanh toán qua dòng BOQ khi phụ lục hiệu lực.
      choThanhToanTruocPhuLuc: allowed,
      daDua: { phatSinhTong: chosen.variation, dieuChinhGiaTong: chosen.priceAdjustment, phatSinh: chosen.phatSinh, chenhDonGia: chosen.chenhDonGia, dieuChinhSoTien: chosen.dieuChinhSoTien, dieuChinhKyTruoc: chosen.dieuChinhKyTruoc },
      coTheDua: {
        phatSinh: allowed
          ? variations.map((c) => ({ thayDoiId: c.id, so: c.number, tieuDe: c.title, giaTriChapThuan: c.approvedAmount, daDuaVaoCacKy: paid.get(c.id) ?? 0n, conLai: (c.approvedAmount ?? 0n) - (paid.get(c.id) ?? 0n) })).filter((c) => c.conLai > 0n || chosen.phatSinh.some((p) => p.thayDoiId === c.thayDoiId))
          : [],
        dieuChinhSoTien: amountLines.filter((l) => l.approvedAmount !== 0n && free(l.paymentPeriodId)).map((l) => ({ dongId: l.id, thayDoiId: l.changeId, so: l.change.number, dienGiai: l.description, soTien: l.approvedAmount, daChon: l.paymentPeriodId === periodId })),
        dieuChinhKyTruoc: pendings.filter((p) => free(p.includedPeriodId)).map((p) => ({ id: p.id, thayDoiId: p.changeId, kyBiAnhHuong: p.period.periodNo, lyDo: p.reason, soTien: p.amount, daChon: p.includedPeriodId === periodId })),
      },
    };
  }
}
