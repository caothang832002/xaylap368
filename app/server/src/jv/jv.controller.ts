// CON-02, CON-04 (dữ liệu), docs/40 mục 3 và 4.4 — liên danh và báo cáo phần việc của 368.
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zMoney, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { assertVersionEditable, getVersionOr404, pickEffectiveVersion, today } from '../contracts/versioning.js';
import { JvMemberRole } from '../generated/prisma/enums.js';
import { sumMoney } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { jvAllocate, jvBalance, selfShare, type JvMemberLike } from './joint-venture.js';

const MemberInput = z.object({
  doiTacId: zUuid,
  vaiTro: z.enum(Object.values(JvMemberRole) as [JvMemberRole, ...JvMemberRole[]]),
  giaTri: zMoney.refine((v) => v >= 0n, 'Giá trị không được âm.'),
  dauMoiNhanTien: z.string().nullable().optional(),
  thuTu: z.number().int().optional(),
});
const MemberUpdateInput = MemberInput.omit({ doiTacId: true }).partial();
const PendingInput = z.object({ soTien: zMoney, ghiChu: z.string() });
const ScopeInput = z.object({
  thanhVienId: zUuid,
  dongBoq: z.array(zUuid).default([]),
  hangMuc: z.array(zUuid).default([]),
});

/** Giá trị hợp đồng để đối chiếu liên danh: trần hôm nay, chưa có phiên bản hiệu lực thì giá trị ban đầu. */
async function contractValueNow(scoped: ScopedPrisma, contract: { id: string; value: bigint }): Promise<bigint> {
  const versions = await scoped.contractVersion.findMany({ where: { contractId: contract.id } });
  return pickEffectiveVersion(versions, today())?.value ?? contract.value;
}

async function membersOf(scoped: ScopedPrisma, contractId: string) {
  return scoped.jvMember.findMany({
    where: { contractId },
    include: { partner: { select: { id: true, code: true, name: true, isInternal: true } } },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
}

function asLike(members: Awaited<ReturnType<typeof membersOf>>): JvMemberLike[] {
  return members.map((m) => ({ id: m.id, role: m.role, value: m.value, isInternal: m.partner.isInternal }));
}

@Controller()
export class JvController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('hop-dong/:id/lien-danh')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    const members = await membersOf(scoped, id);
    const pending = await scoped.jvPendingAllocation.findUnique({ where: { contractId: id } });
    const value = await contractValueNow(scoped, contract);
    return {
      thanhVien: members,
      choPhanBo: pending,
      doiChieu: jvBalance(value, asLike(members), pending),
      phanCua368: selfShare(value, asLike(members), false),
    };
  }

  @Post('hop-dong/:id/lien-danh/thanh-vien')
  async addMember(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await this.editableContract(scoped, me, id);
    const input = parseInput(MemberInput, body);
    const partner = await this.prisma.partner.findUnique({ where: { id: input.doiTacId } });
    if (!partner || partner.mergedIntoId) throw new BadRequestException('Đối tác không có trong danh mục.');
    if (await scoped.jvMember.findFirst({ where: { contractId: id, partnerId: input.doiTacId } })) {
      throw new ConflictException('Đối tác đã là thành viên liên danh của hợp đồng này.');
    }
    return scoped.$transaction(async (tx) => {
      const member = await tx.jvMember.create({
        data: {
          projectId: contract.projectId,
          contractId: id,
          partnerId: input.doiTacId,
          role: input.vaiTro,
          value: input.giaTri,
          paymentContact: input.dauMoiNhanTien ?? null,
          sortOrder: input.thuTu ?? 0,
        },
      });
      await writeAudit(tx, { entityType: 'JvMember', entityId: member.id, action: 'TAO', projectId: contract.projectId, userId: me.userId, after: member });
      return member;
    });
  }

  @Patch('thanh-vien-lien-danh/:memberId')
  async updateMember(@CurrentUser() me: UserContext, @Param('memberId') memberId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.memberOr404(scoped, memberId);
    await this.editableContract(scoped, me, before.contractId);
    const input = parseInput(MemberUpdateInput, body);
    return scoped.$transaction(async (tx) => {
      const after = await tx.jvMember.update({
        where: { id: memberId },
        data: { role: input.vaiTro, value: input.giaTri, paymentContact: input.dauMoiNhanTien, sortOrder: input.thuTu },
      });
      await writeAudit(tx, { entityType: 'JvMember', entityId: memberId, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  @Delete('thanh-vien-lien-danh/:memberId')
  async removeMember(@CurrentUser() me: UserContext, @Param('memberId') memberId: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.memberOr404(scoped, memberId);
    await this.editableContract(scoped, me, before.contractId);
    if ((await scoped.jvScopeItem.count({ where: { memberId } })) > 0) {
      throw new ConflictException('Thành viên đã có phạm vi việc trong phiên bản hợp đồng; gỡ phạm vi trước.');
    }
    return scoped.$transaction(async (tx) => {
      await tx.jvMember.delete({ where: { id: memberId } });
      await writeAudit(tx, { entityType: 'JvMember', entityId: memberId, action: 'XOA', projectId: before.projectId, userId: me.userId, before });
      return { daXoa: true };
    });
  }

  /** Dòng chênh "chờ phân bổ" có ghi chú (mục 4.4). */
  @Put('hop-dong/:id/lien-danh/cho-phan-bo')
  async setPending(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await this.editableContract(scoped, me, id);
    const input = parseInput(PendingInput, body);
    if (input.soTien !== 0n && !input.ghiChu.trim()) throw new BadRequestException('Dòng chờ phân bổ phải có ghi chú.');
    return scoped.$transaction(async (tx) => {
      const before = await tx.jvPendingAllocation.findUnique({ where: { contractId: id } });
      const after = await tx.jvPendingAllocation.upsert({
        where: { contractId: id },
        create: { projectId: contract.projectId, contractId: id, amount: input.soTien, note: input.ghiChu },
        update: { amount: input.soTien, note: input.ghiChu },
      });
      await writeAudit(tx, { entityType: 'JvPendingAllocation', entityId: after.id, action: 'DAT', projectId: contract.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  /** Phạm vi việc của một thành viên trong một phiên bản (thay toàn bộ). Chỉ sửa trên phiên bản nháp, như BOQ. */
  @Put('phien-ban/:versionId/lien-danh/pham-vi')
  async setScope(@CurrentUser() me: UserContext, @Param('versionId') versionId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const version = await getVersionOr404(scoped, versionId);
    await this.editableContract(scoped, me, version.contractId);
    assertVersionEditable(version);
    const input = parseInput(ScopeInput, body);
    const member = await this.memberOr404(scoped, input.thanhVienId);
    if (member.contractId !== version.contractId) throw new BadRequestException('Thành viên không thuộc hợp đồng này.');
    const lineKeys = new Set((await scoped.boqLine.findMany({ where: { versionId }, select: { lineKey: true } })).map((l) => l.lineKey));
    const unknown = input.dongBoq.filter((k) => !lineKeys.has(k));
    if (unknown.length) throw new BadRequestException(`Dòng BOQ không thuộc phiên bản này: ${unknown.join(', ')}.`);
    return scoped.$transaction(async (tx) => {
      await tx.jvScopeItem.deleteMany({ where: { versionId, memberId: member.id } });
      await tx.jvScopeItem.createMany({
        data: [
          ...input.dongBoq.map((k) => ({ projectId: version.projectId, contractId: version.contractId, versionId, memberId: member.id, boqLineKey: k })),
          ...input.hangMuc.map((w) => ({ projectId: version.projectId, contractId: version.contractId, versionId, memberId: member.id, wbsNodeId: w })),
        ],
      });
      await writeAudit(tx, { entityType: 'JvScopeItem', entityId: member.id, action: 'DAT_PHAM_VI', projectId: version.projectId, userId: me.userId, after: { versionId, ...input } });
      return tx.jvScopeItem.findMany({ where: { versionId, memberId: member.id } });
    });
  }

  @Get('phien-ban/:versionId/lien-danh/pham-vi')
  async getScope(@CurrentUser() me: UserContext, @Param('versionId') versionId: string) {
    const scoped = this.prisma.forUser(me);
    await getVersionOr404(scoped, versionId);
    return scoped.jvScopeItem.findMany({ where: { versionId } });
  }

  /** Xem trước cách chia một khoản tiền theo thành viên (phần lẻ dồn vào thành viên đứng đầu). M5 dùng khi thu hộ, chi hộ. */
  @Get('hop-dong/:id/lien-danh/chia')
  async split(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('soTien') amount?: string) {
    const scoped = this.prisma.forUser(me);
    await getContractOr404(scoped, id);
    const total = parseInput(zMoney, amount ?? '');
    const members = await membersOf(scoped, id);
    const shares = jvAllocate(total, asLike(members));
    return { soTien: total, phan: shares, tong: sumMoney(shares.map((s) => s.amount)) };
  }

  /** Báo cáo giá trị hợp đồng nhận thầu của một dự án: chỉ cộng phần việc của 368. */
  @Get('du-an/:projectId/bao-cao/gia-tri')
  async projectReport(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    return this.report(scoped, { projectId });
  }

  /** Báo cáo toàn bộ dự án người dùng được xem. */
  @Get('bao-cao/gia-tri-368')
  async companyReport(@CurrentUser() me: UserContext) {
    return this.report(this.prisma.forUser(me), {});
  }

  private async report(scoped: ScopedPrisma, where: { projectId?: string }) {
    const contracts = await scoped.contract.findMany({
      where: { ...where, direction: 'NHAN_THAU' },
      include: { partyB: { select: { isInternal: true, name: true } }, project: { select: { code: true, name: true } } },
      orderBy: { signedDate: 'asc' },
    });
    const rows = [];
    for (const c of contracts) {
      const value = await contractValueNow(scoped, c);
      const members = asLike(await membersOf(scoped, c.id));
      rows.push({
        hopDongId: c.id,
        soHopDong: c.number,
        duAn: c.project.code,
        giaTriCaGoi: value,
        laLienDanh: members.length > 0,
        giaTri368: selfShare(value, members, c.partyB.isInternal),
      });
    }
    return {
      dong: rows,
      tongGiaTri368: sumMoney(rows.map((r) => r.giaTri368)),
      ghiChu: 'Chỉ cộng phần việc của 368 (thành viên là pháp nhân 368), không cộng giá trị cả gói liên danh (CON-02).',
    };
  }

  private async editableContract(scoped: ScopedPrisma, me: UserContext, contractId: string) {
    const contract = await getContractOr404(scoped, contractId);
    requirePermission(me, 'HOP_DONG_SUA', contract.projectId);
    if (contract.direction !== 'NHAN_THAU') throw new BadRequestException('Liên danh chỉ áp cho hợp đồng nhận thầu.');
    return contract;
  }

  private async memberOr404(scoped: ScopedPrisma, memberId: string) {
    const member = zUuid.safeParse(memberId).success ? await scoped.jvMember.findUnique({ where: { id: memberId } }) : null;
    if (!member) throw new NotFoundException('Không tìm thấy thành viên liên danh.');
    return member;
  }
}
