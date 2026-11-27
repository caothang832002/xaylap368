// CON-03, docs/40 mục 3 và 4.3: phiên bản, phụ lục, trần thanh toán.
// - Trần tại ngày X = giá trị phiên bản HIEU_LUC có ngày hiệu lực ≤ X, muộn nhất (versioning.ts).
// - NHAP, CHO_KY, HUY không đổi trần. Hủy phụ lục đã hiệu lực: chuyển HUY, ghi lý do và văn bản, trần tự quay về.
// - Ký lùi ngày (ngày hiệu lực trước ngày ký): cho phép; nếu có kỳ thanh toán đã chốt trong khoảng bị ảnh hưởng
//   thì KHÔNG sửa kỳ cũ, chỉ cảnh báo và ghi "cần điều chỉnh ở kỳ sau" (M4 xử lý).
// - Người lập không tự duyệt (IAM-02). Mọi thay đổi có lưu vết (mục 4.10). Không xóa bản ghi.
import { BadRequestException, Body, ConflictException, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { getContractOr404 } from './contracts.controller.js';
import { syncChangesWithVersion } from '../changes/changes-amendment.js';
import { enforceSub01 } from '../subcontracts/sub01-guard.js';
import { getVersionOr404, pickEffectiveVersion, today } from './versioning.js';

const AmendmentInput = z.object({
  so: z.string().min(1),
  ngayKy: zDate.nullable().optional(),
  ngayHieuLuc: zDate.nullable().optional(),
  giaTri: zMoney.refine((v) => v >= 0n, 'Giá trị không được âm.'),
  ghiChu: z.string().nullable().optional(),
});

const VersionUpdateInput = AmendmentInput.partial();

const ActivateInput = z.object({
  ngayKy: zDate.optional(),
  ngayHieuLuc: zDate.optional(),
});

const CancelInput = z.object({
  lyDo: z.string().min(1, 'Phải ghi lý do hủy.'),
  vanBan: z.string().nullable().optional(),
});

type VersionRow = Awaited<ReturnType<ScopedPrisma['contractVersion']['findMany']>>[number];

/** Trần thanh toán tại ngày `at` (null nếu chưa có phiên bản hiệu lực). Hàm thuần. */
export function ceilingAt(versions: readonly VersionRow[], at: Date): bigint | null {
  return pickEffectiveVersion(versions, at)?.value ?? null;
}

const DAY_MS = 86_400_000;

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];

/** Phiên bản hiệu lực làm nền cho phụ lục mới: phiên bản hiệu lực hôm nay, không có thì phiên bản HIEU_LUC có số thứ tự lớn nhất. */
export function amendmentBase<T extends VersionRow>(versions: readonly T[]): T | null {
  return pickEffectiveVersion(versions, today()) ?? [...versions].filter((v) => v.status === 'HIEU_LUC').sort((a, b) => b.seq - a.seq)[0] ?? null;
}

/**
 * Tạo phiên bản PHU_LUC trạng thái NHAP và chép toàn bộ dòng BOQ, phạm vi việc liên danh của phiên bản nền (giữ lineKey).
 * Dùng chung cho "lập phụ lục" và "tạo phụ lục từ thay đổi đã chấp thuận" (M11-2, docs/47 mục 4.4). Người gọi tự ghi nhật ký.
 */
export async function copyAsAmendment(
  tx: Tx,
  args: { contract: { id: string; projectId: string }; base: { id: string }; seq: number; number: string; signedDate: Date | null; effectiveDate: Date | null; value: bigint; note: string | null; userId: string },
) {
  const version = await tx.contractVersion.create({
    data: {
      projectId: args.contract.projectId,
      contractId: args.contract.id,
      seq: args.seq,
      kind: 'PHU_LUC',
      number: args.number,
      status: 'NHAP',
      signedDate: args.signedDate,
      effectiveDate: args.effectiveDate,
      value: args.value,
      note: args.note,
      basedOnVersionId: args.base.id,
      createdById: args.userId,
    },
  });
  const lines = await tx.boqLine.findMany({ where: { versionId: args.base.id } });
  if (lines.length) {
    await tx.boqLine.createMany({ data: lines.map(({ id: _id, createdAt: _c, versionId: _v, ...line }) => ({ ...line, versionId: version.id })) });
  }
  // Phạm vi việc liên danh gắn theo phiên bản như BOQ: chép sang phiên bản mới.
  const scope = await tx.jvScopeItem.findMany({ where: { versionId: args.base.id } });
  if (scope.length) {
    await tx.jvScopeItem.createMany({ data: scope.map(({ id: _id, createdAt: _c, versionId: _v, ...item }) => ({ ...item, versionId: version.id })) });
  }
  return { version, lines };
}

@Controller()
export class VersionsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Lập phụ lục (phiên bản mới, NHAP): chép toàn bộ dòng BOQ của phiên bản đang hiệu lực, giữ lineKey. */
  @Post('hop-dong/:id/phu-luc')
  async createAmendment(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    requirePermission(me, 'HOP_DONG_SUA', contract.projectId);
    const input = parseInput(AmendmentInput, body);
    const versions = await scoped.contractVersion.findMany({ where: { contractId: id } });
    const base = amendmentBase(versions);
    if (!base) throw new ConflictException('Hợp đồng chưa có phiên bản hiệu lực để lập phụ lục.');
    const seq = Math.max(...versions.map((v) => v.seq)) + 1;

    return scoped.$transaction(async (tx) => {
      const { version, lines } = await copyAsAmendment(tx, { contract, base, seq, number: input.so, signedDate: input.ngayKy ?? null, effectiveDate: input.ngayHieuLuc ?? null, value: input.giaTri, note: input.ghiChu ?? null, userId: me.userId });
      await writeAudit(tx, {
        entityType: 'ContractVersion',
        entityId: version.id,
        action: 'TAO_PHU_LUC',
        projectId: contract.projectId,
        userId: me.userId,
        after: { ...version, soDongBoqChep: lines.length, chepTuPhienBan: base.seq },
      });
      return { ...version, soDongBoqChep: lines.length };
    });
  }

  @Patch('phien-ban/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await getVersionOr404(scoped, id);
    requirePermission(me, 'HOP_DONG_SUA', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ sửa được phiên bản ở trạng thái nháp.');
    const input = parseInput(VersionUpdateInput, body);
    return scoped.$transaction(async (tx) => {
      const after = await tx.contractVersion.update({
        where: { id },
        data: { number: input.so, signedDate: input.ngayKy, effectiveDate: input.ngayHieuLuc, value: input.giaTri, note: input.ghiChu },
      });
      await writeAudit(tx, { entityType: 'ContractVersion', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  @Post('phien-ban/:id/trinh-ky')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await getVersionOr404(scoped, id);
    requirePermission(me, 'HOP_DONG_SUA', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ trình ký được phiên bản nháp.');
    return this.transition(scoped, me, before, 'TRINH_KY', { status: 'CHO_KY' });
  }

  /** Đưa phiên bản vào hiệu lực (duyệt). Người lập không tự duyệt. */
  @Post('phien-ban/:id/hieu-luc')
  async activate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await getVersionOr404(scoped, id);
    requirePermission(me, 'PHU_LUC_DUYET', before.projectId);
    if (before.status !== 'CHO_KY') throw new ConflictException('Chỉ đưa vào hiệu lực phiên bản đang chờ ký.');
    requireDifferentApprover(before.createdById, me.userId);
    const input = parseInput(ActivateInput, body ?? {});
    const signedDate = input.ngayKy ?? before.signedDate;
    const effectiveDate = input.ngayHieuLuc ?? before.effectiveDate;
    if (!signedDate || !effectiveDate) throw new BadRequestException('Cần ngày ký và ngày hiệu lực để đưa phiên bản vào hiệu lực.');

    const warnings: string[] = [];
    const affected: { from: Date; to: Date } | null =
      effectiveDate < signedDate ? { from: effectiveDate, to: new Date(signedDate.getTime() - DAY_MS) } : null;
    if (affected) {
      warnings.push(
        `Phụ lục ký lùi ngày: hiệu lực ${effectiveDate.toISOString().slice(0, 10)} trước ngày ký ${signedDate.toISOString().slice(0, 10)}.`,
      );
    }
    return scoped.$transaction(async (tx) => {
      const after = await tx.contractVersion.update({
        where: { id },
        data: { status: 'HIEU_LUC', signedDate, effectiveDate, approvedById: me.userId, approvedAt: new Date() },
      });
      if (affected) warnings.push(...(await this.flagLockedPeriods(tx, after, affected, 'ký lùi ngày')));
      const contract = await tx.contract.findUniqueOrThrow({ where: { id: before.contractId } });
      await enforceSub01(tx, contract, id, me.userId);
      // M11-2 (docs/47 mục 4.4): phụ lục hiệu lực → các thay đổi gắn với nó chuyển DA_VAO_PHU_LUC.
      await syncChangesWithVersion(tx, after, 'HIEU_LUC', me.userId);
      await writeAudit(tx, {
        entityType: 'ContractVersion',
        entityId: id,
        action: 'HIEU_LUC',
        projectId: before.projectId,
        userId: me.userId,
        before,
        after: { ...after, canhBao: warnings },
      });
      return { ...after, canhBao: warnings };
    });
  }

  /** Hủy phiên bản: chuyển HUY, ghi lý do và văn bản. Phiên bản đã hiệu lực cần quyền duyệt phụ lục. */
  @Post('phien-ban/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await getVersionOr404(scoped, id);
    if (before.kind === 'GOC') throw new ConflictException('Không hủy được bản gốc; chấm dứt hợp đồng là nghiệp vụ khác.');
    if (before.status === 'HUY') throw new ConflictException('Phiên bản đã bị hủy.');
    const input = parseInput(CancelInput, body);
    const wasEffective = before.status === 'HIEU_LUC';
    if (wasEffective) {
      requirePermission(me, 'PHU_LUC_DUYET', before.projectId);
      if (!input.vanBan) throw new BadRequestException('Hủy phụ lục đã hiệu lực phải ghi văn bản hủy.');
    } else {
      requirePermission(me, 'HOP_DONG_SUA', before.projectId);
    }
    return scoped.$transaction(async (tx) => {
      const after = await tx.contractVersion.update({
        where: { id },
        data: { status: 'HUY', cancelledById: me.userId, cancelledAt: new Date(), cancelledReason: input.lyDo, cancelledDocument: input.vanBan ?? null },
      });
      // M11-2 (docs/47 mục 4.4): phụ lục bị hủy → các thay đổi gắn với nó quay về trạng thái đã chấp thuận, gỡ khỏi phụ lục.
      await syncChangesWithVersion(tx, after, 'HUY', me.userId);
      const warnings =
        wasEffective && before.effectiveDate
          ? await this.flagLockedPeriods(tx, after, { from: before.effectiveDate, to: new Date('9999-12-31T00:00:00.000Z') }, 'hủy phụ lục đã hiệu lực')
          : [];
      await writeAudit(tx, {
        entityType: 'ContractVersion',
        entityId: id,
        action: 'HUY',
        projectId: before.projectId,
        userId: me.userId,
        before,
        after: { ...after, canhBao: warnings },
      });
      return { ...after, canhBao: warnings };
    });
  }

  /** Trần thanh toán tại một ngày (mặc định hôm nay). */
  @Get('hop-dong/:id/tran')
  async ceiling(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await getContractOr404(scoped, id);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const versions = await scoped.contractVersion.findMany({ where: { contractId: id } });
    const effective = pickEffectiveVersion(versions, at);
    return { ngay: at, tran: effective?.value ?? null, phienBan: effective ? { id: effective.id, seq: effective.seq, so: effective.number } : null };
  }

  /** Trần trước và sau mỗi phiên bản (kể cả phiên bản đã hủy), để truy vết. */
  @Get('hop-dong/:id/tran/lich-su')
  async ceilingHistory(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    await getContractOr404(scoped, id);
    const versions = await scoped.contractVersion.findMany({ where: { contractId: id }, orderBy: { seq: 'asc' } });
    return versions
      .filter((v) => v.effectiveDate && (v.status === 'HIEU_LUC' || v.status === 'HUY'))
      .map((v) => {
        const others = versions.filter((o) => o.id !== v.id);
        const asIfEffective = versions.map((o) => (o.id === v.id ? { ...o, status: 'HIEU_LUC' as const } : o));
        return {
          phienBanId: v.id,
          seq: v.seq,
          loai: v.kind,
          so: v.number,
          trangThai: v.status,
          ngayHieuLuc: v.effectiveDate,
          tranTruoc: ceilingAt(others, v.effectiveDate!),
          tranSau: ceilingAt(asIfEffective, v.effectiveDate!),
          tranHienTaiTaiNgayDo: ceilingAt(versions, v.effectiveDate!),
          lyDoHuy: v.cancelledReason,
        };
      });
  }

  private async transition(scoped: ScopedPrisma, me: UserContext, before: VersionRow, action: string, data: { status: 'CHO_KY' }) {
    return scoped.$transaction(async (tx) => {
      const after = await tx.contractVersion.update({ where: { id: before.id }, data });
      await writeAudit(tx, { entityType: 'ContractVersion', entityId: before.id, action, projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  /** Kỳ đã chốt giao với khoảng bị ảnh hưởng: không sửa kỳ, ghi cần điều chỉnh ở kỳ sau, trả cảnh báo. */
  private async flagLockedPeriods(
    tx: Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0],
    version: VersionRow,
    range: { from: Date; to: Date },
    cause: string,
  ): Promise<string[]> {
    const periods = await tx.paymentPeriod.findMany({
      where: { contractId: version.contractId, lockedAt: { not: null }, fromDate: { lte: range.to }, toDate: { gte: range.from } },
      orderBy: { periodNo: 'asc' },
    });
    const warnings: string[] = [];
    for (const period of periods) {
      const reason = `Kỳ ${period.periodNo} đã chốt nằm trong khoảng bị ảnh hưởng do ${cause} (phiên bản ${version.number ?? version.seq}); không sửa kỳ cũ, cần điều chỉnh ở kỳ sau.`;
      await tx.pendingAdjustment.create({
        data: { projectId: version.projectId, contractId: version.contractId, versionId: version.id, periodId: period.id, reason },
      });
      warnings.push(reason);
    }
    return warnings;
  }
}
