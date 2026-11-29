// CASH-03 (phần bảo lãnh), docs/40 mục 3, 4.8 — sổ bảo lãnh, gia hạn/điều chỉnh, thu hồi, hạn mức ngân hàng.
// - Sổ bảo lãnh đi qua lớp lọc phạm vi: ban giám đốc, kế toán trưởng, quản trị thấy toàn công ty; người khác
//   chỉ thấy dự án được giao (mục 5).
// - Thu hồi (hoặc hết hạn) bảo lãnh làm giảm số hạn mức đã dùng tại ngân hàng tương ứng.
// - Bảo lãnh tạm ứng: cảnh báo khi giá trị thấp hơn số dư tạm ứng chưa thu hồi.
// - M17-2 (docs/51 mục 8): bảo lãnh dự thầu lập ở cơ hội dự thầu (src/bidding/bids.controller.ts) có thể chưa có dự án (projectId trống);
//   vẫn chiếm hạn mức ngân hàng. Điều chỉnh, thu hồi bảo lãnh chưa có dự án cần BAO_LANH_SUA ở vai trò toàn công ty.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, seesAllSharedData, type UserContext } from '../access/user-context.js';
import { advanceBalance } from '../advances/advance-calc.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { enforceWarrantyGate, warrantyReleaseCheck } from '../deadlines/deadlines-queries.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { GuaranteeType } from '../generated/prisma/enums.js';
import { sumMoney } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { advanceGuaranteeShortfall, effectiveGuaranteeStatus, usesCreditLine } from '../reminders/reminders.js';

const zPositive = zMoney.refine((v) => v > 0n, 'Giá trị phải lớn hơn 0.');

const GuaranteeInput = z.object({
  duAnId: zUuid,
  hopDongId: zUuid.nullable().optional(),
  loai: z.enum(Object.values(GuaranteeType) as [GuaranteeType, ...GuaranteeType[]]),
  nganHangId: zUuid,
  soThu: z.string().min(1),
  benNhanId: zUuid,
  giaTri: zPositive,
  ngayPhatHanh: zDate,
  ngayHetHan: zDate,
  ghiChu: z.string().nullable().optional(),
});
const AmendInput = z
  .object({ ngay: zDate, ngayHetHanMoi: zDate.nullable().optional(), giaTriMoi: zPositive.nullable().optional(), vanBan: z.string().min(1) })
  .refine((v) => v.ngayHetHanMoi || v.giaTriMoi, 'Cần ngày hết hạn mới hoặc giá trị mới.');
const RevokeInput = z.object({
  ngay: zDate,
  vanBan: z.string().min(1, 'Cần văn bản thu hồi (giải tỏa) bảo lãnh.'),
  /** M7-1, PL-19: lý do vẫn giải tỏa bảo lãnh bảo hành khi hợp đồng có đợt bảo hành chưa được xác nhận hoàn thành (chỉ cần khi vướng). */
  lyDoChuaXacNhanBaoHanh: z.string().max(1000).nullable().optional(),
});
const CreditLineInput = z.object({ hanMuc: zMoney.refine((v) => v >= 0n, 'Hạn mức không được âm.'), ghiChu: z.string().nullable().optional() });

type GuaranteeRow = Awaited<ReturnType<ScopedPrisma['guarantee']['findMany']>>[number];

@Controller()
export class GuaranteesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  /** Sổ bảo lãnh: lọc theo hạn (hết hạn trước ngày), ngân hàng, loại, dự án. */
  @Get('bao-lanh')
  async book(
    @CurrentUser() me: UserContext,
    @Query('hetHanTruoc') expiresBefore?: string,
    @Query('nganHangId') bankId?: string,
    @Query('loai') type?: string,
    @Query('duAnId') projectId?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    const rows = await scoped.guarantee.findMany({
      where: {
        ...(expiresBefore ? { expiryDate: { lte: parseInput(zDate, expiresBefore) } } : {}),
        ...(bankId && zUuid.safeParse(bankId).success ? { bankId } : {}),
        ...(type && (Object.values(GuaranteeType) as string[]).includes(type) ? { type: type as GuaranteeType } : {}),
        ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
      },
      include: { bank: { select: { id: true, name: true } }, beneficiary: { select: { id: true, name: true } } },
      orderBy: { expiryDate: 'asc' },
    });
    const warnings = await this.advanceWarnings(scoped, rows);
    const now = today();
    return rows.map((g) => ({ ...g, trangThaiThucTe: effectiveGuaranteeStatus(g, now), canhBao: warnings.get(g.id) ?? [] }));
  }

  @Get('bao-lanh/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const g = await this.guaranteeOr404(scoped, id);
    const amendments = await scoped.guaranteeAmendment.findMany({ where: { guaranteeId: id }, orderBy: { date: 'asc' } });
    const warnings = await this.advanceWarnings(scoped, [g]);
    return { ...g, trangThaiThucTe: effectiveGuaranteeStatus(g, today()), lichSuDieuChinh: amendments, canhBao: warnings.get(id) ?? [] };
  }

  @Post('bao-lanh')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(GuaranteeInput, body);
    const scoped = this.prisma.forUser(me);
    const project = await scoped.project.findUnique({ where: { id: input.duAnId }, select: { id: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    requirePermission(me, 'BAO_LANH_SUA', input.duAnId);
    if (input.ngayHetHan < input.ngayPhatHanh) throw new BadRequestException('Ngày hết hạn phải sau ngày phát hành.');
    const bank = await this.prisma.partner.findUnique({ where: { id: input.nganHangId } });
    if (!bank || !bank.roles.includes('NGAN_HANG')) throw new BadRequestException('Ngân hàng phát hành phải là đối tác có vai trò ngân hàng.');
    if (!(await this.prisma.partner.findUnique({ where: { id: input.benNhanId } }))) throw new BadRequestException('Bên nhận bảo lãnh không có trong danh mục.');
    if (input.hopDongId) {
      const contract = await scoped.contract.findUnique({ where: { id: input.hopDongId } });
      if (!contract || contract.projectId !== input.duAnId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    }
    return scoped.$transaction(async (tx) => {
      const g = await tx.guarantee.create({
        data: {
          projectId: input.duAnId,
          contractId: input.hopDongId ?? null,
          type: input.loai,
          bankId: input.nganHangId,
          letterNumber: input.soThu,
          beneficiaryId: input.benNhanId,
          amount: input.giaTri,
          issueDate: input.ngayPhatHanh,
          expiryDate: input.ngayHetHan,
          note: input.ghiChu ?? null,
          createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'Guarantee', entityId: g.id, action: 'TAO', projectId: g.projectId, userId: me.userId, after: g });
      return g;
    });
  }

  /** Gia hạn hoặc điều chỉnh giá trị: ghi lịch sử, cập nhật giá trị và hạn hiện hành. */
  @Post('bao-lanh/:id/dieu-chinh')
  async amend(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.guaranteeOr404(scoped, id);
    requirePermission(me, 'BAO_LANH_SUA', before.projectId);
    if (before.status === 'DA_THU_HOI') throw new ConflictException('Bảo lãnh đã thu hồi, không điều chỉnh được.');
    const input = parseInput(AmendInput, body);
    if (input.ngayHetHanMoi && input.ngayHetHanMoi < before.issueDate) throw new BadRequestException('Ngày hết hạn mới phải sau ngày phát hành.');
    return scoped.$transaction(async (tx) => {
      await tx.guaranteeAmendment.create({
        data: {
          projectId: before.projectId,
          guaranteeId: id,
          date: input.ngay,
          oldExpiryDate: before.expiryDate,
          newExpiryDate: input.ngayHetHanMoi ?? null,
          oldAmount: before.amount,
          newAmount: input.giaTriMoi ?? null,
          document: input.vanBan,
          createdById: me.userId,
        },
      });
      const after = await tx.guarantee.update({
        where: { id },
        data: { expiryDate: input.ngayHetHanMoi ?? undefined, amount: input.giaTriMoi ?? undefined, status: 'HIEU_LUC' },
      });
      await writeAudit(tx, { entityType: 'Guarantee', entityId: id, action: 'DIEU_CHINH', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  /** Thu hồi (giải tỏa) bảo lãnh: không còn chiếm hạn mức ngân hàng. */
  @Post('bao-lanh/:id/thu-hoi')
  async revoke(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.guaranteeOr404(scoped, id);
    requirePermission(me, 'BAO_LANH_SUA', before.projectId);
    if (before.status === 'DA_THU_HOI') throw new ConflictException('Bảo lãnh đã được thu hồi.');
    const input = parseInput(RevokeInput, body);
    // M7-1, PL-19 (TC-PL-013): bảo lãnh bảo hành của hợp đồng có đợt bảo hành chưa được xác nhận hoàn thành (kể cả đã hết hạn)
    // thì không mặc nhiên cho giải tỏa.
    const check = before.type === 'BAO_HANH' && before.contractId ? await warrantyReleaseCheck(scoped, this.rules, before.contractId, today()) : null;
    const reason = enforceWarrantyGate(check, input.lyDoChuaXacNhanBaoHanh, 'giải tỏa bảo lãnh bảo hành');
    return scoped.$transaction(async (tx) => {
      const after = await tx.guarantee.update({ where: { id }, data: { status: 'DA_THU_HOI', revokedAt: input.ngay, revokeDocument: input.vanBan } });
      // Kiểm tra PL-19 chỉ có với bảo lãnh bảo hành (luôn thuộc dự án); bảo lãnh dự thầu chưa có dự án (M17-2) không vào đây.
      if (check && before.projectId) await this.rules.record(tx as unknown as ScopedPrisma, { projectId: before.projectId, entityType: 'Guarantee', entityId: id }, [check], me.userId);
      await writeAudit(tx, { entityType: 'Guarantee', entityId: id, action: 'THU_HOI', projectId: before.projectId, userId: me.userId, before, after: { ...after, lyDoChuaXacNhanBaoHanh: reason } });
      return { ...after, kiemTraPhapLy: check ? [check] : [], canhBao: check && check.outcome !== 'DAT' ? [check.message] : [] };
    });
  }

  /**
   * Hạn mức bảo lãnh theo ngân hàng: hạn mức, đã dùng (bảo lãnh còn hiệu lực ở MỌI dự án), còn lại.
   * Là dữ liệu dùng chung toàn công ty nên chỉ ban giám đốc, kế toán trưởng, quản trị xem được (mục 5).
   */
  @Get('ngan-hang/han-muc')
  async creditLines(@CurrentUser() me: UserContext) {
    if (!seesAllSharedData(me)) throw new ForbiddenException('Chỉ ban giám đốc, kế toán trưởng, quản trị xem được hạn mức ngân hàng.');
    const banks = await this.prisma.partner.findMany({ where: { roles: { has: 'NGAN_HANG' }, mergedIntoId: null }, include: { creditLine: true } });
    const guarantees = await this.prisma.guarantee.findMany({ where: { status: 'HIEU_LUC' } });
    const now = today();
    return banks.map((b) => {
      const used = sumMoney(guarantees.filter((g) => g.bankId === b.id && usesCreditLine(g, now)).map((g) => g.amount));
      const limit = b.creditLine?.limitAmount ?? null;
      return { nganHangId: b.id, ten: b.name, hanMuc: limit, daDung: used, conLai: limit === null ? null : limit - used };
    });
  }

  @Put('ngan-hang/:bankId/han-muc')
  async setCreditLine(@CurrentUser() me: UserContext, @Param('bankId') bankId: string, @Body() body: unknown) {
    if (!can(me, 'BAO_LANH_SUA', null)) throw new ForbiddenException('Chỉ kế toán trưởng hoặc quản trị đặt hạn mức ngân hàng.');
    const input = parseInput(CreditLineInput, body);
    const bank = zUuid.safeParse(bankId).success ? await this.prisma.partner.findUnique({ where: { id: bankId } }) : null;
    if (!bank || !bank.roles.includes('NGAN_HANG')) throw new NotFoundException('Không tìm thấy ngân hàng.');
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.bankCreditLine.findUnique({ where: { bankId } });
      const after = await tx.bankCreditLine.upsert({
        where: { bankId },
        create: { bankId, limitAmount: input.hanMuc, note: input.ghiChu ?? null },
        update: { limitAmount: input.hanMuc, note: input.ghiChu ?? null },
      });
      await writeAudit(tx, { entityType: 'BankCreditLine', entityId: after.id, action: 'DAT_HAN_MUC', projectId: null, userId: me.userId, before, after });
      return after;
    });
  }

  /** Mục 4.8: bảo lãnh tạm ứng có giá trị thấp hơn số dư tạm ứng chưa thu hồi của các tạm ứng liên kết. */
  private async advanceWarnings(scoped: ScopedPrisma, rows: GuaranteeRow[]): Promise<Map<string, string[]>> {
    const ids = rows.filter((g) => g.type === 'TAM_UNG').map((g) => g.id);
    const result = new Map<string, string[]>();
    if (ids.length === 0) return result;
    const advances = await scoped.advance.findMany({ where: { guaranteeId: { in: ids } }, include: { disbursements: true, recoveries: true } });
    for (const g of rows) {
      const linked = advances.filter((a) => a.guaranteeId === g.id);
      if (!linked.length) continue;
      const balance = sumMoney(
        linked.map((a) => advanceBalance(a.disbursements.filter((d) => d.status === 'DA_DUYET').map((d) => d.amount), a.recoveries.map((r) => r.amount))),
      );
      const warning = advanceGuaranteeShortfall(g.amount, balance);
      if (warning) result.set(g.id, [warning]);
    }
    return result;
  }

  private async guaranteeOr404(scoped: ScopedPrisma, id: string) {
    const g = zUuid.safeParse(id).success ? await scoped.guarantee.findUnique({ where: { id } }) : null;
    if (!g) throw new NotFoundException('Không tìm thấy bảo lãnh.');
    return g;
  }
}
