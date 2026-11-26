// SUB-01, docs/40 mục 4.5: bảng đối chiếu khối lượng giao thầu với phần việc của 368; đề nghị và duyệt
// giao thầu vượt khối lượng (người đề nghị không tự duyệt, có lưu vết).
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { pickEffectiveVersion, today } from '../contracts/versioning.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { selfQuantities } from './sub01.js';

const OverrideInput = z.object({
  dongChaLineKey: zUuid,
  khoiLuongDuyet: z.union([z.string(), z.number()]).transform((v, ctx) => {
    const q = parseQuantity(String(v));
    if (q === null || q <= 0n) {
      ctx.addIssue({ code: 'custom', message: 'Khối lượng đề nghị phải là số dương.' });
      return z.NEVER;
    }
    return q;
  }),
  lyDo: z.string().min(1, 'Phải ghi lý do.'),
});
const DecisionInput = z.object({ dongY: z.boolean() });

@Controller()
export class SubcontractsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Theo từng dòng của hợp đồng nhận thầu: khối lượng của 368, đã giao thầu, còn lại. */
  @Get('hop-dong/:id/giao-thau')
  async summary(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    if (contract.direction !== 'NHAN_THAU') throw new BadRequestException('Chỉ xem được trên hợp đồng nhận thầu.');
    const { lines: self } = await selfQuantities(scoped, id);
    const subs = await scoped.contract.findMany({ where: { parentContractId: id }, select: { id: true, number: true } });
    const given = new Map<string, bigint>();
    for (const sub of subs) {
      const versions = await scoped.contractVersion.findMany({ where: { contractId: sub.id } });
      const v = pickEffectiveVersion(versions, today());
      if (!v) continue;
      for (const line of await scoped.boqLine.findMany({ where: { versionId: v.id } })) {
        if (!line.parentLineKey) continue;
        given.set(line.parentLineKey, (given.get(line.parentLineKey) ?? 0n) + (parseQuantity(line.quantity.toFixed(4)) ?? 0n));
      }
    }
    return {
      hopDongGiaoThau: subs,
      dong: [...self.entries()].map(([lineKey, info]) => {
        const g = given.get(lineKey) ?? 0n;
        return {
          lineKey,
          noiDung: info.description,
          khoiLuong368: formatQuantity(info.quantity),
          daGiaoThau: formatQuantity(g),
          conLai: formatQuantity(info.quantity - g),
          vuot: g > info.quantity,
        };
      }),
    };
  }

  /** Đề nghị cho giao thầu vượt khối lượng của 368 trên một dòng (tổng giao thầu tối đa được duyệt). */
  @Post('hop-dong/:id/de-nghi-giao-vuot')
  async request(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const sub = await getContractOr404(scoped, id);
    requirePermission(me, 'HOP_DONG_SUA', sub.projectId);
    if (sub.direction !== 'GIAO_THAU' || !sub.parentContractId) throw new BadRequestException('Chỉ áp cho hợp đồng giao thầu.');
    const input = parseInput(OverrideInput, body);
    const { lines } = await selfQuantities(scoped, sub.parentContractId);
    if (!lines.has(input.dongChaLineKey)) throw new BadRequestException('Dòng cha không có trong phiên bản hiệu lực của hợp đồng nhận thầu.');
    return scoped.$transaction(async (tx) => {
      const created = await tx.subcontractOverride.create({
        data: {
          projectId: sub.projectId,
          subcontractId: id,
          parentLineKey: input.dongChaLineKey,
          approvedQuantity: formatQuantity(input.khoiLuongDuyet),
          reason: input.lyDo,
          requestedById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'SubcontractOverride', entityId: created.id, action: 'DE_NGHI', projectId: sub.projectId, userId: me.userId, after: created });
      return created;
    });
  }

  @Post('de-nghi-giao-vuot/:overrideId/quyet-dinh')
  async decide(@CurrentUser() me: UserContext, @Param('overrideId') overrideId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = zUuid.safeParse(overrideId).success
      ? await scoped.subcontractOverride.findUnique({ where: { id: overrideId } })
      : null;
    if (!before) throw new NotFoundException('Không tìm thấy đề nghị.');
    requirePermission(me, 'GIAO_THAU_VUOT_DUYET', before.projectId);
    requireDifferentApprover(before.requestedById, me.userId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException('Đề nghị đã được quyết định.');
    const { dongY } = parseInput(DecisionInput, body);
    return scoped.$transaction(async (tx) => {
      const after = await tx.subcontractOverride.update({
        where: { id: overrideId },
        data: { status: dongY ? 'DA_DUYET' : 'TU_CHOI', decidedById: me.userId, decidedAt: new Date() },
      });
      await writeAudit(tx, { entityType: 'SubcontractOverride', entityId: overrideId, action: dongY ? 'DUYET' : 'TU_CHOI', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }
}
