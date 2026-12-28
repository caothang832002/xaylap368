// M4-1 (docs/43 mục 2, 3, 4; PL-03 chưa đối chiếu bản gốc): kỳ thanh toán — lập kỳ, dòng kỳ theo loại giá, lũy kế.
// Tổng hợp kỳ, trừ tạm ứng và giữ lại, trần thanh toán, duyệt, gửi, chốt (M4-2): payment-workflow.controller.ts; ở đây chỉ
// ghép phần tổng hợp vào kết quả xem kỳ. Bộ hồ sơ, xuất Excel: việc M4-3. Màn hình: việc M4-4. Mọi truy vấn đi qua lớp lọc phạm vi dự án dùng chung; đơn giá, thành tiền của hợp đồng giao thầu
// bị che với người không có quyền xem đơn giá giao thầu (docs/40 mục 5).
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { countsAsAccepted } from '../acceptance/acceptance-calc.js';
import { recordQuantities } from '../acceptance/acceptance-queries.js';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { awaitsDecisionOf } from '../approvals/approval-service.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { effectiveVersionAt } from '../contracts/versioning.js';
import { sumByLine } from '../diary/diary-progress.js';
import { formatQuantity, parseQuantity, roundingRuleOf, sumMoney } from '../money/money.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { basisOf, computeLines, defaultInputs, payableLimit, pendingVariationQuantity, previousTotals, type BoqForPayment, type ComputedLine, type LineInput, type PriorLine } from './payment-calc.js';
import { paidBeforeAmendmentPriors, releasePeriodChanges } from './payment-changes.js';
import { loadSummaries, summaryView } from './payment-summary-queries.js';
import { notAccepted } from './payment-summary.js';
import { syncSuppliedDeductions } from './supplied-deductions.js';
import { assertPeriodsOpen } from '../accounting/management-period.js';

const zQuantity = z.string().transform((value, ctx) => {
  const scaled = parseQuantity(value);
  if (scaled === null) {
    ctx.addIssue({ code: 'custom', message: 'Khối lượng phải là số, gửi dạng chuỗi (ví dụ "12.5").' });
    return z.NEVER;
  }
  return scaled;
});
const zLine = z.object({
  dongBoqKey: zUuid,
  /** Dòng theo khối lượng: khối lượng kỳ này. */
  khoiLuong: zQuantity.nullable().optional(),
  /** Dòng trọn gói: tỷ lệ hoàn thành LŨY KẾ đến hết kỳ này, phần vạn (10000 = 100%). */
  tyLeLuyKe: z.number().int().nullable().optional(),
});
const CreateInput = z.object({ tuNgay: zDate, denNgay: zDate, ghiChu: z.string().trim().nullable().optional() });
const UpdateInput = z.object({ tuNgay: zDate.optional(), denNgay: zDate.optional(), ghiChu: z.string().trim().nullable().optional(), dong: z.array(zLine).max(5000) });

const scaled = (quantity: { toFixed(digits: number): string }) => parseQuantity(quantity.toFixed(4)) ?? 0n;
export type Contract = Awaited<ReturnType<typeof getContractOr404>>;

// M4-3: các hàm xem kỳ tách khỏi lớp điều khiển để phần bộ hồ sơ, xuất Excel, bản in (payment-dossier.controller.ts) dùng chung.
export async function periodOr404(scoped: ScopedPrisma, id: string) {
  const period = zUuid.safeParse(id).success ? await scoped.paymentPeriod.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } }) : null;
  if (!period) throw new NotFoundException('Không tìm thấy kỳ thanh toán.');
  return period;
}

/**
 * Số liệu nền của một kỳ: BOQ của phiên bản hợp đồng hiệu lực tại ngày cuối kỳ (kèm loại giá của phần), lũy kế các kỳ
 * trước (không tính kỳ đã hủy), lũy kế đã nghiệm thu đến ngày cuối kỳ (biên bản chính thức đã ký, đạt hoặc đạt có điều
 * kiện — "đạt có điều kiện có tính không" sẽ là cấu hình hợp đồng, mặc định có, docs/42 mục 3).
 */
export async function periodBasis(scoped: ScopedPrisma, contract: Contract, periodNo: number, toDate: Date) {
  const version = await effectiveVersionAt(scoped, contract.id, toDate);
  if (!version) throw new ConflictException('Hợp đồng chưa có phiên bản hiệu lực tại ngày cuối kỳ nên chưa lập được kỳ thanh toán.');
  const rows = await scoped.boqLine.findMany({
    where: { versionId: version.id },
    orderBy: [{ part: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: { part: { select: { id: true, code: true, name: true, priceType: true } } },
  });
  const boq = rows.map((r): BoqForPayment & { row: (typeof rows)[number] } => ({ lineKey: r.lineKey, priceType: r.part.priceType, description: r.description, quantity: scaled(r.quantity), unitPrice: r.unitPrice, lineValue: r.amount, row: r }));
  const priorRows = await scoped.paymentLine.findMany({ where: { contractId: contract.id, period: { periodNo: { lt: periodNo }, status: { not: 'HUY' } } }, select: { boqLineKey: true, quantity: true, percentBp: true, amount: true, period: { select: { periodNo: true } } } });
  const prior: PriorLine[] = priorRows.map((p) => ({ lineKey: p.boqLineKey, periodNo: p.period.periodNo, quantity: scaled(p.quantity), percentBp: p.percentBp, amount: p.amount }));
  // M11-4 (docs/47 mục 4.5, kiểm thử 5): phát sinh đã trả trước phụ lục, nay phụ lục đã hiệu lực → tính vào lũy kế kỳ trước của dòng BOQ.
  prior.push(...(await paidBeforeAmendmentPriors(scoped, contract.id, periodNo, toDate)));
  const accepted = sumByLine(await recordQuantities(scoped, contract.id, toDate, countsAsAccepted));
  return { version, boq, previous: previousTotals(prior), accepted };
}

/**
 * Kỳ thanh toán kèm bảng dòng: mọi dòng BOQ của phiên bản áp dụng với khối lượng hợp đồng, lũy kế kỳ trước, kỳ này, lũy kế
 * đến kỳ này, đơn giá, thành tiền; tổng theo phần hợp đồng và tổng kỳ. Kỳ còn nháp thì lũy kế kỳ trước, giới hạn theo
 * nghiệm thu được tính lại tại lúc xem.
 */
export async function periodView(scoped: ScopedPrisma, rules: LegalRulesService, me: UserContext, contract: Contract, periodId: string) {
  const period = await periodOr404(scoped, periodId);
  const basis = await periodBasis(scoped, contract, period.periodNo, period.toDate);
  const mine = new Map(period.lines.map((l) => [l.boqLineKey, l]));
  const rows = basis.boq.map((b) => {
    const line = mine.get(b.lineKey);
    const prev = basis.previous.get(b.lineKey) ?? { quantity: 0n, percentBp: 0, amount: 0n };
    const accepted = basis.accepted.get(b.lineKey) ?? 0n;
    const isRate = basisOf(b.priceType) === 'TY_LE';
    const quantity = line ? scaled(line.quantity) : 0n;
    const amount = line?.amount ?? 0n;
    const remaining = payableLimit(b, basis.accepted) - prev.quantity;
    return {
      // projectId, isSubcontract và unitPrice để lớp che trường áp đúng quy tắc đơn giá giao thầu cho cả dòng.
      projectId: contract.projectId,
      isSubcontract: b.row.isSubcontract,
      lineKey: b.lineKey,
      phanId: b.row.part.id,
      loaiGia: b.priceType,
      cachTinh: basisOf(b.priceType),
      maHieu: b.row.code,
      noiDung: b.description,
      donVi: b.row.unit,
      khoiLuongHopDong: formatQuantity(b.quantity),
      luyKeNghiemThu: isRate ? null : formatQuantity(accepted),
      khoiLuongKyTruoc: isRate ? null : formatQuantity(prev.quantity),
      khoiLuongKyNay: isRate ? null : formatQuantity(quantity),
      khoiLuongLuyKe: isRate ? null : formatQuantity(prev.quantity + quantity),
      toiDaKyNay: isRate ? null : formatQuantity(remaining > 0n ? remaining : 0n),
      // TC-PL-018: phần đã nghiệm thu vượt khối lượng hợp đồng — phát sinh chờ duyệt, chưa vào giá trị đề nghị.
      phatSinhChoDuyet: isRate ? null : formatQuantity(pendingVariationQuantity(b, basis.accepted)),
      tyLeKyTruoc: isRate ? prev.percentBp : null,
      tyLeLuyKe: isRate ? (line?.percentBp ?? prev.percentBp) : null,
      unitPrice: b.unitPrice,
      lineValue: b.lineValue,
      previousAmount: prev.amount,
      amount,
      cumulativeAmount: prev.amount + amount,
      coTrongKy: Boolean(line),
    };
  });
  const canSee = canSeeContractPriceTotals(outputContextFor(me), contract);
  const parts = [...new Map(basis.boq.map((b) => [b.row.part.id, b.row.part])).values()];
  const total = (list: typeof rows) => ({ giaTriKyNay: sumMoney(list.map((r) => r.amount)), luyKeKyTruoc: sumMoney(list.map((r) => r.previousAmount)), luyKeDenKyNay: sumMoney(list.map((r) => r.cumulativeAmount)) });
  const { lines: _lines, summarySnapshot: _snapshot, dossier: _dossier, ...header } = period;
  return {
    ...header,
    // M4-2: số nhập tay và số chụp của tổng hợp nằm trong `tongHop`; ở phần đầu chỉ giữ thông tin luồng.
    variationAmount: undefined, priceAdjustmentAmount: undefined, manualRecoveryAmount: undefined, manualRetentionAmount: undefined, proposedAmount: undefined, acceptedAmount: undefined, shortfallReason: undefined,
    phienBan: { id: basis.version.id, seq: basis.version.seq, number: basis.version.number },
    lamTron: { cach: contract.roundingMode, donVi: contract.roundingUnit },
    dong: rows,
    // Số tổng suy ra từ đơn giá: che như đơn giá giao thầu (docs/40 mục 5).
    tong: canSee ? { ...total(rows), theoPhan: parts.map((p) => ({ phanId: p.id, ma: p.code, ten: p.name, loaiGia: p.priceType, ...total(rows.filter((r) => r.phanId === p.id)) })) } : null,
    tongHop: canSee ? await summaryView(scoped, rules, contract, period.id) : null,
    ...(canSee ? {} : { daCheDonGia: true }),
  };
}

@Controller()
export class PaymentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  /** Danh sách kỳ của hợp đồng kèm giá trị kỳ này và lũy kế (che với hợp đồng giao thầu nếu không có quyền). */
  @Get('hop-dong/:id/thanh-toan/ky')
  async list(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    const canSee = canSeeContractPriceTotals(outputContextFor(me), contract);
    const periods = await scoped.paymentPeriod.findMany({ where: { contractId: contract.id }, include: { lines: { select: { amount: true } } }, orderBy: { periodNo: 'asc' } });
    const summaries = canSee ? await loadSummaries(scoped, contract) : new Map();
    let cumulative = 0n;
    return periods.map(({ lines, summarySnapshot: _snapshot, ...p }) => {
      const value = sumMoney(lines.map((l) => l.amount));
      if (p.status !== 'HUY') cumulative += value;
      // M4-2: giá trị đề nghị (sau thuế, trừ tạm ứng, giữ lại, khấu trừ khác) — che cùng với các số tổng.
      // Các cột tiền của tổng hợp (đề nghị, được chấp nhận, số nhập tay) chỉ trả qua `giaTriDeNghi`, `giaTriDuocChapNhan` đã che theo quyền.
      const { variationAmount: _v, priceAdjustmentAmount: _a, manualRecoveryAmount: _r, manualRetentionAmount: _t, proposedAmount: _p, acceptedAmount, shortfallReason, dossier: _d, ...header } = p;
      const proposed = p.status === 'HUY' ? null : (summaries.get(p.id)?.proposed ?? null);
      return { ...header, giaTriDuocChapNhan: canSee ? acceptedAmount : null, soDong: lines.length, giaTriKyNay: canSee ? value : null, luyKeDenKyNay: canSee ? (p.status === 'HUY' ? null : cumulative) : null, giaTriDeNghi: summaries.get(p.id)?.proposed ?? null, chuaDuocChapNhan: canSee ? notAccepted(proposed, acceptedAmount) : null, lyDoKhongChapNhan: canSee ? shortfallReason : null, ...(canSee ? {} : { daCheDonGia: true }) };
    });
  }

  /**
   * Lập kỳ mới (nháp): số kỳ tiếp theo, phiên bản hợp đồng áp dụng là phiên bản hiệu lực tại ngày cuối kỳ. Dòng theo khối
   * lượng mặc định lấy phần đã nghiệm thu (biên bản đã ký, đạt) chưa thanh toán; dòng trọn gói để người lập nhập tỷ lệ.
   */
  @Post('hop-dong/:id/thanh-toan/ky')
  async create(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_LAP', contract.projectId);
    const input = parseInput(CreateInput, body);
    const earlier = await scoped.paymentPeriod.findMany({ where: { contractId: contract.id }, select: { periodNo: true, toDate: true, status: true }, orderBy: { periodNo: 'asc' } });
    this.assertDates(input.tuNgay, input.denNgay, earlier.filter((p) => p.status !== 'HUY'));
    const periodNo = (earlier.at(-1)?.periodNo ?? 0) + 1;
    const basis = await periodBasis(scoped, contract, periodNo, input.denNgay);
    const computed = computeLines(basis.boq, basis.previous, basis.accepted, defaultInputs(basis.boq, basis.previous, basis.accepted), roundingRuleOf(contract));
    const period = await scoped.$transaction(async (tx) => {
      // M15-3 (docs/51 mục M15.4, FIN-03): kỳ có ngày cuối kỳ trong tháng đã khóa kỳ quản trị thì không lập mới.
      await assertPeriodsOpen(tx, [input.denNgay], 'lập');
      const created = await tx.paymentPeriod.create({
        data: {
          projectId: contract.projectId, contractId: contract.id, periodNo, fromDate: input.tuNgay, toDate: input.denNgay, contractVersionId: basis.version.id, note: input.ghiChu || null, createdById: me.userId,
          lines: { create: this.linesData(contract, basis, computed.lines) },
        },
      });
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: created.id, action: 'TAO', projectId: contract.projectId, userId: me.userId, after: { ky: periodNo, tuNgay: input.tuNgay, denNgay: input.denNgay, soDong: computed.lines.length } });
      // M9-4 (docs/45 bài kiểm thử 6): kỳ của hợp đồng giao thầu tự lấy vật tư cấp hộ chưa khấu trừ làm khoản khấu trừ.
      if (contract.direction === 'GIAO_THAU') await syncSuppliedDeductions(tx as unknown as ScopedPrisma, created.id, me.userId);
      return created;
    });
    return periodView(scoped, this.rules, me, contract, period.id);
  }

  @Get('thanh-toan/ky/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const period = await periodOr404(scoped, id);
    const view = await periodView(scoped, this.rules, me, await getContractOr404(scoped, period.contractId), period.id);
    // GY-0042b: giao diện hiện nút duyệt, trả lại đúng lượt. null = chưa có phiên duyệt, theo quyền duyệt kỳ như trước.
    return { ...view, choToiDuyet: period.status === 'CHO_DUYET' ? await awaitsDecisionOf(this.prisma, me, 'KY_THANH_TOAN', period.id) : false };
  }

  /**
   * Sửa kỳ còn nháp: thay toàn bộ dòng kỳ này. Chỉ sửa kỳ MỚI NHẤT của hợp đồng (sửa kỳ cũ sẽ làm lệch lũy kế các kỳ sau).
   * Dòng theo khối lượng gửi `khoiLuong`; dòng trọn gói gửi `tyLeLuyKe` (phần vạn), không gửi khối lượng (PL-03, TC-PL-009).
   */
  @Put('thanh-toan/ky/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.editable(scoped, me, id);
    const contract = await getContractOr404(scoped, before.contractId);
    const input = parseInput(UpdateInput, body);
    const from = input.tuNgay ?? before.fromDate;
    const to = input.denNgay ?? before.toDate;
    const earlier = await scoped.paymentPeriod.findMany({ where: { contractId: contract.id, periodNo: { lt: before.periodNo }, status: { not: 'HUY' } }, select: { periodNo: true, toDate: true }, orderBy: { periodNo: 'asc' } });
    this.assertDates(from, to, earlier);
    const basis = await periodBasis(scoped, contract, before.periodNo, to);
    const inputs: LineInput[] = input.dong.map((l) => ({ lineKey: l.dongBoqKey, quantity: l.khoiLuong ?? null, percentBp: l.tyLeLuyKe ?? null }));
    const computed = computeLines(basis.boq, basis.previous, basis.accepted, inputs, roundingRuleOf(contract));
    if (computed.errors.length) throw new BadRequestException({ message: 'Dòng kỳ thanh toán chưa hợp lệ.', chiTiet: computed.errors });
    await scoped.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [before.toDate, to], 'sửa'); // M15-3
      await tx.paymentLine.deleteMany({ where: { periodId: id } });
      await tx.paymentPeriod.update({
        where: { id },
        data: { fromDate: from, toDate: to, contractVersionId: basis.version.id, note: input.ghiChu === undefined ? before.note : input.ghiChu || null, lines: { create: this.linesData(contract, basis, computed.lines) } },
      });
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: id, action: 'SUA', projectId: contract.projectId, userId: me.userId, before: { soDong: before.lines.length, giaTri: sumMoney(before.lines.map((l) => l.amount)) }, after: { soDong: computed.lines.length, giaTri: sumMoney(computed.lines.map((l) => l.amount)) } });
    });
    return periodView(scoped, this.rules, me, contract, id);
  }

  @Delete('thanh-toan/ky/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.editable(scoped, me, id);
    return scoped.$transaction(async (tx) => {
      await releasePeriodChanges(tx, id);
      await tx.paymentPeriod.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: id, action: 'XOA_NHAP', projectId: before.projectId, userId: me.userId, before: { ky: before.periodNo, soDong: before.lines.length } });
      return { daXoa: true };
    });
  }

  // ------------------------------------------------------------ Hàm dùng chung

  private async editable(scoped: ScopedPrisma, me: UserContext, id: string) {
    const period = await periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_LAP', period.projectId);
    if (period.status !== 'NHAP' || period.lockedAt) throw new ConflictException('Kỳ thanh toán không còn ở trạng thái nháp nên không sửa đè được.');
    const later = await scoped.paymentPeriod.findFirst({ where: { contractId: period.contractId, periodNo: { gt: period.periodNo }, status: { not: 'HUY' } }, select: { periodNo: true } });
    if (later) throw new ConflictException(`Hợp đồng đã có kỳ ${later.periodNo} sau kỳ này; chỉ sửa, xóa được kỳ mới nhất để không làm lệch lũy kế.`);
    return period;
  }

  private assertDates(from: Date, to: Date, earlier: readonly { periodNo: number; toDate: Date }[]): void {
    if (to < from) throw new BadRequestException('Ngày cuối kỳ không được trước ngày đầu kỳ.');
    const last = earlier.at(-1);
    if (last && from <= last.toDate) throw new BadRequestException(`Kỳ mới phải bắt đầu sau ngày cuối của kỳ ${last.periodNo} (${last.toDate.toISOString().slice(0, 10)}).`);
  }

  private linesData(contract: Contract, basis: Awaited<ReturnType<typeof periodBasis>>, lines: readonly ComputedLine[]) {
    const rowOf = new Map(basis.boq.map((b) => [b.lineKey, b.row]));
    return lines.map((l, i) => ({
      projectId: contract.projectId, contractId: contract.id, partId: rowOf.get(l.lineKey)!.partId, boqLineKey: l.lineKey, basis: l.basis, isSubcontract: rowOf.get(l.lineKey)!.isSubcontract,
      unitPrice: l.unitPrice, quantity: formatQuantity(l.quantity), percentBp: l.percentBp, amount: l.amount, sortOrder: i,
    }));
  }


}
