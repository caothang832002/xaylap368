// docs/40 mục 3, 4.6, 4.7 — tạm ứng và tiền giữ lại.
// - Số dư tạm ứng = tổng đã cấp (đã duyệt) − tổng đã thu hồi, không được âm.
// - Cấp tạm ứng: người lập không tự duyệt (IAM-02).
// - PL-21: kiểm theo bộ quy tắc (chỉ đầu tư công, PPP), lưu kết quả kèm mã và phiên bản quy tắc; chỉ chặn khi
//   quy tắc là CHAN đã được pháp chế xác nhận.
// - PL-19 (dữ liệu): tiền giữ lại không hoàn trả khi chưa có xác nhận điều kiện hoàn trả.
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { enforceWarrantyGate, warrantyReleaseCheck } from '../deadlines/deadlines-queries.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zRateBp, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { pickEffectiveVersion, today } from '../contracts/versioning.js';
import { AdvanceRecoveryMethod, RetentionReleaseType } from '../generated/prisma/enums.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { blocks, type RuleCheck, type RuleContext } from '../legal/rules.js';
import { roundingRuleOf, sumMoney } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { effectiveGuaranteeStatus } from '../reminders/reminders.js';
import { advanceBalance, projectRecovery, projectRetention, type AdvanceTerms } from './advance-calc.js';
import { checkAdvance, checkFullRecovery, PL21_CODES } from './advance-rules.js';

const zPositiveMoney = zMoney.refine((v) => v > 0n, 'Số tiền phải lớn hơn 0.');

const AdvanceInput = z
  .object({
    giaTri: zPositiveMoney,
    cachThuHoi: z.enum(Object.values(AdvanceRecoveryMethod) as [AdvanceRecoveryMethod, ...AdvanceRecoveryMethod[]]),
    tyLeThuHoiPhanVan: zRateBp.nullable().optional(),
    batDauThuHoiPhanVan: zRateBp.nullable().optional(),
    ketThucThuHoiPhanVan: zRateBp.nullable().optional(),
    ngayBatDauThuHoi: zDate.nullable().optional(),
    ngayKetThucThuHoi: zDate.nullable().optional(),
    cacMoc: z.array(z.object({ ma: z.string().min(1), moTa: z.string().optional(), soTien: zPositiveMoney })).optional(),
    lichNhapTay: z.array(z.object({ ky: z.number().int().positive(), soTien: zPositiveMoney })).optional(),
    baoLanhId: zUuid.nullable().optional(),
    quyetDinhVuotMuc: z.string().nullable().optional(),
    ghiChu: z.string().nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.cachThuHoi === 'THEO_TY_LE' && !v.tyLeThuHoiPhanVan) ctx.addIssue({ code: 'custom', message: 'Thu hồi theo tỷ lệ cần tỷ lệ thu hồi.' });
    if (v.cachThuHoi === 'THEO_MOC' && !v.cacMoc?.length) ctx.addIssue({ code: 'custom', message: 'Thu hồi theo mốc cần danh sách mốc.' });
    if (v.cachThuHoi === 'NHAP_TAY' && !v.lichNhapTay?.length) ctx.addIssue({ code: 'custom', message: 'Thu hồi nhập tay cần lịch thu hồi theo kỳ.' });
    if (v.batDauThuHoiPhanVan != null && v.ketThucThuHoiPhanVan != null && v.ketThucThuHoiPhanVan < v.batDauThuHoiPhanVan) {
      ctx.addIssue({ code: 'custom', message: 'Mốc kết thúc thu hồi phải sau mốc bắt đầu.' });
    }
  });

const DisbursementInput = z.object({ ngay: zDate, soTien: zPositiveMoney, chungTu: z.string().min(1, 'Cần số chứng từ.') });
const DecisionInput = z.object({ dongY: z.boolean() });
const RecoveryInput = z.object({ ngay: zDate, soTien: zPositiveMoney, kyThanhToan: z.string().nullable().optional(), ghiChu: z.string().nullable().optional() });

const RetentionInput = z.object({
  tyLePhanVan: zRateBp,
  tranSoTien: zMoney.nullable().optional(),
  tranTyLePhanVan: zRateBp.nullable().optional(),
  loaiHoanTra: z.enum(Object.values(RetentionReleaseType) as [RetentionReleaseType, ...RetentionReleaseType[]]),
  dieuKienHoanTra: z.string().min(1, 'Ghi rõ điều kiện hoàn trả.'),
});
const ReleaseConfirmInput = z.object({
  chungCu: z.string().min(1, 'Cần chứng cứ (ví dụ biên bản hoàn thành bảo hành).'),
  /** M7-1, PL-19: lý do vẫn xác nhận hoàn trả khi hợp đồng có đợt bảo hành chưa được xác nhận hoàn thành (chỉ cần khi vướng). */
  lyDoChuaXacNhanBaoHanh: z.string().max(1000).nullable().optional(),
});

type AdvanceRow = Awaited<ReturnType<ScopedPrisma['advance']['findUniqueOrThrow']>>;

/** Điều khoản thu hồi của một tạm ứng (M4-2 dùng lại khi trừ thật vào kỳ thanh toán). */
export function termsOf(a: AdvanceRow): AdvanceTerms {
  return {
    recoveryMethod: a.recoveryMethod,
    recoveryRateBp: a.recoveryRateBp,
    recoveryStartBp: a.recoveryStartBp,
    recoveryEndBp: a.recoveryEndBp,
    milestones: ((a.milestones as { ma: string; soTien: string }[] | null) ?? []).map((m) => ({ ma: m.ma, soTien: BigInt(m.soTien) })),
    manualSchedule: ((a.manualSchedule as { ky: number; soTien: string }[] | null) ?? []).map((e) => ({ ky: e.ky, soTien: BigInt(e.soTien) })),
  };
}

@Controller()
export class AdvancesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  @Get('hop-dong/:id/tam-ung')
  async list(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    await getContractOr404(scoped, id);
    const advances = await scoped.advance.findMany({ where: { contractId: id }, include: { disbursements: true, recoveries: true }, orderBy: { createdAt: 'asc' } });
    const checks = await scoped.legalCheckResult.findMany({ where: { entityType: 'Advance', entityId: { in: advances.map((a) => a.id) } }, orderBy: { checkedAt: 'desc' } });
    return advances.map((a) => ({ ...a, ...this.totals(a), kiemTraPhapLy: checks.filter((c) => c.entityId === a.id) }));
  }

  @Post('hop-dong/:id/tam-ung')
  async create(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    requirePermission(me, 'TAM_UNG_SUA', contract.projectId);
    const input = parseInput(AdvanceInput, body);
    const data = this.advanceData(input);
    const checks = await this.runChecks(scoped, contract, { agreedAmount: input.giaTri, guaranteeId: input.baoLanhId ?? null, exceptionDecision: input.quyetDinhVuotMuc ?? null });
    if (blocks(checks)) throw new BadRequestException({ message: 'Tạm ứng vi phạm quy tắc đã được pháp chế xác nhận (CHAN).', kiemTraPhapLy: checks });
    return scoped.$transaction(async (tx) => {
      const advance = await tx.advance.create({ data: { ...data, projectId: contract.projectId, contractId: id, createdById: me.userId } });
      await this.rules.record(tx as unknown as ScopedPrisma, { projectId: contract.projectId, entityType: 'Advance', entityId: advance.id }, checks, me.userId);
      await writeAudit(tx, { entityType: 'Advance', entityId: advance.id, action: 'TAO', projectId: contract.projectId, userId: me.userId, after: advance });
      return { ...advance, canhBao: checks.filter((c) => c.outcome !== 'DAT' && c.outcome !== 'KHONG_AP_DUNG'), kiemTraPhapLy: checks };
    });
  }

  @Patch('tam-ung/:advanceId')
  async update(@CurrentUser() me: UserContext, @Param('advanceId') advanceId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.advanceOr404(scoped, advanceId);
    requirePermission(me, 'TAM_UNG_SUA', before.projectId);
    const input = parseInput(AdvanceInput, body);
    const contract = await getContractOr404(scoped, before.contractId);
    const disbursed = sumMoney((await scoped.advanceDisbursement.findMany({ where: { advanceId, status: 'DA_DUYET' } })).map((d) => d.amount));
    if (input.giaTri < disbursed) throw new BadRequestException('Giá trị tạm ứng không được nhỏ hơn số đã cấp.');
    const checks = await this.runChecks(scoped, contract, { agreedAmount: input.giaTri, guaranteeId: input.baoLanhId ?? null, exceptionDecision: input.quyetDinhVuotMuc ?? null });
    if (blocks(checks)) throw new BadRequestException({ message: 'Tạm ứng vi phạm quy tắc đã được pháp chế xác nhận (CHAN).', kiemTraPhapLy: checks });
    return scoped.$transaction(async (tx) => {
      const after = await tx.advance.update({ where: { id: advanceId }, data: this.advanceData(input) });
      await this.rules.record(tx as unknown as ScopedPrisma, { projectId: before.projectId, entityType: 'Advance', entityId: advanceId }, checks, me.userId);
      await writeAudit(tx, { entityType: 'Advance', entityId: advanceId, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after });
      return { ...after, canhBao: checks.filter((c) => c.outcome !== 'DAT' && c.outcome !== 'KHONG_AP_DUNG'), kiemTraPhapLy: checks };
    });
  }

  /** Lập một lần cấp tạm ứng (chờ duyệt). */
  @Post('tam-ung/:advanceId/cap')
  async disburse(@CurrentUser() me: UserContext, @Param('advanceId') advanceId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const advance = await this.advanceOr404(scoped, advanceId);
    requirePermission(me, 'TAM_UNG_SUA', advance.projectId);
    const input = parseInput(DisbursementInput, body);
    return scoped.$transaction(async (tx) => {
      const created = await tx.advanceDisbursement.create({
        data: { projectId: advance.projectId, advanceId, date: input.ngay, amount: input.soTien, document: input.chungTu, createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'Advance', entityId: advanceId, action: 'LAP_CAP_TAM_UNG', projectId: advance.projectId, userId: me.userId, after: created });
      return created;
    });
  }

  /** Duyệt lần cấp tạm ứng. Người lập không tự duyệt; tổng đã cấp không vượt giá trị tạm ứng. */
  @Post('cap-tam-ung/:disbursementId/quyet-dinh')
  async decide(@CurrentUser() me: UserContext, @Param('disbursementId') disbursementId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = zUuid.safeParse(disbursementId).success
      ? await scoped.advanceDisbursement.findUnique({ where: { id: disbursementId } })
      : null;
    if (!before) throw new NotFoundException('Không tìm thấy lần cấp tạm ứng.');
    requirePermission(me, 'TAM_UNG_DUYET', before.projectId);
    requireDifferentApprover(before.createdById, me.userId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException('Lần cấp này đã được quyết định.');
    const { dongY } = parseInput(DecisionInput, body);
    return scoped.$transaction(async (tx) => {
      if (dongY) {
        const advance = await tx.advance.findUniqueOrThrow({ where: { id: before.advanceId } });
        const approved = sumMoney((await tx.advanceDisbursement.findMany({ where: { advanceId: advance.id, status: 'DA_DUYET' } })).map((d) => d.amount));
        if (approved + before.amount > advance.agreedAmount) {
          throw new BadRequestException('Tổng đã cấp sẽ vượt giá trị tạm ứng theo hợp đồng.');
        }
      }
      const after = await tx.advanceDisbursement.update({
        where: { id: disbursementId },
        data: { status: dongY ? 'DA_DUYET' : 'TU_CHOI', decidedById: me.userId, decidedAt: new Date() },
      });
      await writeAudit(tx, { entityType: 'Advance', entityId: before.advanceId, action: dongY ? 'DUYET_CAP_TAM_UNG' : 'TU_CHOI_CAP_TAM_UNG', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  /** Ghi một lần thu hồi thực tế (M4 sẽ ghi tự động khi chốt kỳ). Số dư không được âm. */
  @Post('tam-ung/:advanceId/thu-hoi')
  async recover(@CurrentUser() me: UserContext, @Param('advanceId') advanceId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const advance = await this.advanceOr404(scoped, advanceId);
    requirePermission(me, 'TAM_UNG_SUA', advance.projectId);
    const input = parseInput(RecoveryInput, body);
    return scoped.$transaction(async (tx) => {
      const full = await tx.advance.findUniqueOrThrow({ where: { id: advanceId }, include: { disbursements: true, recoveries: true } });
      const balance = this.totals(full).soDu;
      if (input.soTien > balance) {
        throw new BadRequestException(`Số thu hồi vượt số dư tạm ứng chưa thu hồi (${balance.toString()} đồng); số dư không được âm.`);
      }
      const created = await tx.advanceRecovery.create({
        data: { projectId: advance.projectId, advanceId, date: input.ngay, amount: input.soTien, periodRef: input.kyThanhToan ?? null, note: input.ghiChu ?? null, createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'Advance', entityId: advanceId, action: 'THU_HOI', projectId: advance.projectId, userId: me.userId, after: created });
      return created;
    });
  }

  /** Thu hồi DỰ KIẾN cho một kỳ có giá trị cho trước (hàm thuần; M4 trừ thật). Kèm cảnh báo mốc thu hồi hết (TC-PL-007). */
  @Get('tam-ung/:advanceId/du-kien-thu-hoi')
  async projection(
    @CurrentUser() me: UserContext,
    @Param('advanceId') advanceId: string,
    @Query('giaTriKy') periodValue?: string,
    @Query('luyKeTruocKy') cumulativeBefore?: string,
    @Query('ky') periodNo?: string,
    @Query('moc') milestones?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    const advance = await scoped.advance.findUnique({ where: { id: advanceId }, include: { disbursements: true, recoveries: true } });
    if (!advance) throw new NotFoundException('Không tìm thấy tạm ứng.');
    const contract = await getContractOr404(scoped, advance.contractId);
    const value = parseInput(zMoney, periodValue ?? '');
    const before = parseInput(zMoney, cumulativeBefore ?? '0');
    const { soDu, daCap } = this.totals(advance);
    const contractValue = await this.contractValue(scoped, contract);
    const result = projectRecovery(
      termsOf(advance),
      {
        periodValue: value,
        cumulativeBefore: before,
        contractValue,
        balance: soDu,
        periodNo: Number.parseInt(periodNo ?? '0', 10),
        reachedMilestones: (milestones ?? '').split(',').map((s) => s.trim()).filter(Boolean),
      },
      roundingRuleOf(contract),
    );
    const ctx = await this.ruleContext(scoped, contract);
    const warnings = checkFullRecovery(await this.rules.currentRules([PL21_CODES.fullRecovery]), ctx, {
      cumulativeAfterInclAdvance: before + value + daCap,
      contractValue,
      balanceAfter: soDu - result.amount,
    });
    return { soDuTruocKy: soDu, thuHoiDuKien: result.amount, lyDo: result.lyDo, soDuSauKy: soDu - result.amount, kiemTraPhapLy: warnings };
  }

  // ---------------------------------------------------------------- Tiền giữ lại

  @Get('hop-dong/:id/giu-lai')
  async getRetention(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    await getContractOr404(scoped, id);
    const retention = await scoped.retention.findUnique({ where: { contractId: id } });
    return retention ? { ...retention, duocHoanTra: retention.releaseConfirmedAt !== null } : null;
  }

  @Put('hop-dong/:id/giu-lai')
  async setRetention(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    if (!can(me, 'TAM_UNG_SUA', contract.projectId)) requirePermission(me, 'HOP_DONG_SUA', contract.projectId);
    const input = parseInput(RetentionInput, body);
    const data = {
      rateBp: input.tyLePhanVan,
      capAmount: input.tranSoTien ?? null,
      capRateBp: input.tranTyLePhanVan ?? null,
      releaseType: input.loaiHoanTra,
      releaseConditionText: input.dieuKienHoanTra,
    };
    return scoped.$transaction(async (tx) => {
      const before = await tx.retention.findUnique({ where: { contractId: id } });
      if (before?.releaseConfirmedAt) throw new ConflictException('Đã xác nhận hoàn trả tiền giữ lại; không sửa điều kiện được nữa.');
      const after = await tx.retention.upsert({ where: { contractId: id }, create: { ...data, projectId: contract.projectId, contractId: id }, update: data });
      await writeAudit(tx, { entityType: 'Retention', entityId: after.id, action: before ? 'SUA' : 'TAO', projectId: contract.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  /** Giữ lại DỰ KIẾN của một kỳ, không vượt trần còn lại (hàm thuần; M4 trừ thật). */
  @Get('hop-dong/:id/giu-lai/du-kien')
  async retentionProjection(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('giaTriKy') periodValue?: string, @Query('daGiuLai') retained?: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    const retention = await scoped.retention.findUnique({ where: { contractId: id } });
    if (!retention) throw new NotFoundException('Hợp đồng chưa khai báo tiền giữ lại.');
    const result = projectRetention(
      { rateBp: retention.rateBp, capAmount: retention.capAmount, capRateBp: retention.capRateBp },
      parseInput(zMoney, periodValue ?? ''),
      parseInput(zMoney, retained ?? '0'),
      await this.contractValue(scoped, contract),
      roundingRuleOf(contract),
    );
    return { giuLaiDuKien: result.amount, tran: result.tran, tranConLai: result.conLai };
  }

  /**
   * PL-19 (dữ liệu): xác nhận điều kiện hoàn trả đã thỏa (ví dụ biên bản hoàn thành bảo hành).
   * Không tự hoàn trả chỉ vì đến hạn; người có quyền duyệt phụ lục (giám đốc dự án) xác nhận kèm chứng cứ.
   */
  @Post('hop-dong/:id/giu-lai/xac-nhan-hoan-tra')
  async confirmRelease(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    requirePermission(me, 'PHU_LUC_DUYET', contract.projectId);
    const { chungCu, lyDoChuaXacNhanBaoHanh } = parseInput(ReleaseConfirmInput, body);
    if (!(await scoped.retention.findUnique({ where: { contractId: id }, select: { id: true } }))) throw new NotFoundException('Hợp đồng chưa khai báo tiền giữ lại.');
    // M7-1, PL-19 (TC-PL-013): hợp đồng có đợt bảo hành chưa được xác nhận hoàn thành (kể cả đã hết hạn) thì không mặc nhiên cho qua.
    const check = await warrantyReleaseCheck(scoped, this.rules, id, today());
    const reason = enforceWarrantyGate(check, lyDoChuaXacNhanBaoHanh, 'xác nhận hoàn trả tiền giữ lại');
    return scoped.$transaction(async (tx) => {
      const before = await tx.retention.findUnique({ where: { contractId: id } });
      if (!before) throw new NotFoundException('Hợp đồng chưa khai báo tiền giữ lại.');
      const after = await tx.retention.update({ where: { contractId: id }, data: { releaseConfirmedById: me.userId, releaseConfirmedAt: new Date(), releaseEvidence: chungCu } });
      if (check) await this.rules.record(tx as unknown as ScopedPrisma, { projectId: contract.projectId, entityType: 'Retention', entityId: after.id }, [check], me.userId);
      await writeAudit(tx, { entityType: 'Retention', entityId: after.id, action: 'XAC_NHAN_HOAN_TRA', projectId: contract.projectId, userId: me.userId, before, after: { ...after, lyDoChuaXacNhanBaoHanh: reason } });
      return { ...after, duocHoanTra: true, kiemTraPhapLy: check ? [check] : [], canhBao: check && check.outcome !== 'DAT' ? [check.message] : [] };
    });
  }

  // ---------------------------------------------------------------- nội bộ

  private totals(a: { agreedAmount: bigint; disbursements: { amount: bigint; status: string }[]; recoveries: { amount: bigint }[] }) {
    const disbursed = a.disbursements.filter((d) => d.status === 'DA_DUYET').map((d) => d.amount);
    const recovered = a.recoveries.map((r) => r.amount);
    return { daCap: sumMoney(disbursed), daThuHoi: sumMoney(recovered), soDu: advanceBalance(disbursed, recovered) };
  }

  private advanceData(input: z.infer<typeof AdvanceInput>) {
    return {
      agreedAmount: input.giaTri,
      recoveryMethod: input.cachThuHoi,
      recoveryRateBp: input.tyLeThuHoiPhanVan ?? null,
      recoveryStartBp: input.batDauThuHoiPhanVan ?? null,
      recoveryEndBp: input.ketThucThuHoiPhanVan ?? null,
      recoveryStartDate: input.ngayBatDauThuHoi ?? null,
      recoveryEndDate: input.ngayKetThucThuHoi ?? null,
      milestones: input.cacMoc ? input.cacMoc.map((m) => ({ ma: m.ma, moTa: m.moTa ?? null, soTien: m.soTien.toString() })) : undefined,
      manualSchedule: input.lichNhapTay ? input.lichNhapTay.map((e) => ({ ky: e.ky, soTien: e.soTien.toString() })) : undefined,
      guaranteeId: input.baoLanhId ?? null,
      exceptionDecision: input.quyetDinhVuotMuc ?? null,
      note: input.ghiChu ?? null,
    };
  }

  private async contractValue(scoped: ScopedPrisma, contract: { id: string; value: bigint }) {
    const versions = await scoped.contractVersion.findMany({ where: { contractId: contract.id } });
    return pickEffectiveVersion(versions, today())?.value ?? contract.value;
  }

  /** Ngữ cảnh tra quy tắc: nguồn vốn của hợp đồng (khối PL-13) hoặc của dự án; ngày ký hợp đồng. */
  private async ruleContext(scoped: ScopedPrisma, contract: { projectId: string; signedDate: Date; direction: 'NHAN_THAU' | 'GIAO_THAU'; regimeFundingSource: RuleContext['fundingSource'] }): Promise<RuleContext> {
    const project = await scoped.project.findUnique({ where: { id: contract.projectId } });
    return {
      date: contract.signedDate,
      fundingSource: contract.regimeFundingSource ?? project?.fundingSource ?? null,
      direction: contract.direction,
      workType: project?.workType ?? null,
    };
  }

  private async runChecks(
    scoped: ScopedPrisma,
    contract: Parameters<AdvancesController['ruleContext']>[1] & { id: string; value: bigint },
    input: { agreedAmount: bigint; guaranteeId: string | null; exceptionDecision: string | null },
  ): Promise<RuleCheck[]> {
    const ctx = await this.ruleContext(scoped, contract);
    const rules = await this.rules.currentRules(Object.values(PL21_CODES));
    return checkAdvance(rules, ctx, {
      agreedAmount: input.agreedAmount,
      contractValue: await this.contractValue(scoped, contract),
      hasAdvanceGuarantee: await this.hasAdvanceGuarantee(scoped, input.guaranteeId),
      exceptionDecision: input.exceptionDecision,
    });
  }

  /** Có bảo lãnh tạm ứng: bảo lãnh liên kết phải đúng loại TAM_UNG và còn hiệu lực thực tế. */
  private async hasAdvanceGuarantee(scoped: ScopedPrisma, guaranteeId: string | null): Promise<boolean> {
    if (!guaranteeId) return false;
    const g = await scoped.guarantee.findUnique({ where: { id: guaranteeId } });
    return !!g && g.type === 'TAM_UNG' && effectiveGuaranteeStatus(g, today()) === 'HIEU_LUC';
  }

  private async advanceOr404(scoped: ScopedPrisma, id: string) {
    const advance = zUuid.safeParse(id).success ? await scoped.advance.findUnique({ where: { id } }) : null;
    if (!advance) throw new NotFoundException('Không tìm thấy tạm ứng.');
    return advance;
  }
}
