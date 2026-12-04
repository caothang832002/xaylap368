// PL-08 (docs/41 mục 2, 4): lệnh dừng thi công và điều kiện cho thi công lại.
// Lệnh sinh tự động khi gửi nhật ký có sự việc an toàn mức nặng (diary.controller.ts), hoặc chỉ huy trưởng lập tay.
// Hạng mục có lệnh chưa cho thi công lại thì hiện trạng thái dừng (kể cả hạng mục con). Phần mềm chỉ hiển thị và
// cảnh báo; không tự chặn nghiệp vụ khác.
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { pausePermitsForStopOrders } from '../safety/safety-permit-jobs.js';
import { stoppedWbs } from './diary-queries.js';

const zText = z.string().trim().min(1);

const CreateInput = z.object({
  /** Để trống = dừng toàn dự án. */
  hangMucId: zUuid.nullable().optional(),
  lyDo: zText,
  dieuKienThiCongLai: z.string().trim().nullable().optional(),
});
const ConditionsInput = z.object({ dieuKienThiCongLai: z.string().trim().min(1, 'Cần ghi điều kiện cho thi công lại.') });
const ResumeInput = z.object({ chungCu: z.string().trim().min(1, 'Cần chứng cứ các điều kiện cho thi công lại đã được đáp ứng.') });

@Controller()
export class StopOrdersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/lenh-dung')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const filter = status === 'DANG_DUNG' || status === 'DA_CHO_THI_CONG_LAI' ? status : null;
    return scoped.stopWorkOrder.findMany({ where: { projectId, ...(filter ? { status: filter } : {}) }, orderBy: { issuedAt: 'desc' } });
  }

  /** Trạng thái thi công của từng hạng mục: đang dừng hay không, theo lệnh nào. */
  @Get('du-an/:projectId/hang-muc/trang-thai-thi-cong')
  async wbsStatus(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const { nodes, orders, byNode } = await stoppedWbs(scoped, projectId);
    const orderOf = new Map(orders.map((o) => [o.id, o]));
    return {
      dungToanDuAn: orders.some((o) => o.wbsNodeId === null),
      hangMuc: nodes.map((n) => {
        const order = byNode.has(n.id) ? orderOf.get(byNode.get(n.id)!) : undefined;
        return {
          id: n.id,
          ma: n.code,
          ten: n.name,
          nutChaId: n.parentId,
          trangThai: order ? 'DUNG_THI_CONG' : 'DANG_THI_CONG',
          lenhDungId: order?.id ?? null,
          lyDo: order?.reason ?? null,
          dieuKienThiCongLai: order?.resumeConditions ?? null,
        };
      }),
    };
  }

  @Post('du-an/:projectId/lenh-dung')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'LENH_DUNG_SUA', projectId);
    const input = parseInput(CreateInput, body);
    if (input.hangMucId) {
      const node = await scoped.wbsNode.findUnique({ where: { id: input.hangMucId }, select: { projectId: true } });
      if (!node || node.projectId !== projectId) throw new BadRequestException('Hạng mục không thuộc dự án này.');
    }
    return scoped.$transaction(async (tx) => {
      const order = await tx.stopWorkOrder.create({
        data: { projectId, wbsNodeId: input.hangMucId ?? null, reason: input.lyDo, resumeConditions: input.dieuKienThiCongLai || null, issuedById: me.userId },
      });
      await writeAudit(tx, { entityType: 'StopWorkOrder', entityId: order.id, action: 'TAO', projectId, userId: me.userId, after: order });
      // M23-3b (docs/56 mục 4.3, PL-08): lệnh dừng mới phủ hạng mục → giấy phép làm việc đang cấp chuyển TAM_DUNG.
      await pausePermitsForStopOrders(tx, projectId, me.userId);
      return order;
    });
  }

  /** Ghi (hoặc sửa) điều kiện cho thi công lại khi lệnh còn đang dừng. */
  @Patch('lenh-dung/:id')
  async setConditions(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.activeOrder(scoped, me, id);
    const input = parseInput(ConditionsInput, body);
    return scoped.$transaction(async (tx) => {
      const after = await tx.stopWorkOrder.update({ where: { id }, data: { resumeConditions: input.dieuKienThiCongLai } });
      await writeAudit(tx, { entityType: 'StopWorkOrder', entityId: id, action: 'GHI_DIEU_KIEN', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  /** PL-08: cho thi công lại — phải có điều kiện đã ghi và chứng cứ điều kiện đã đáp ứng. */
  @Post('lenh-dung/:id/cho-thi-cong-lai')
  async resume(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.activeOrder(scoped, me, id);
    const input = parseInput(ResumeInput, body);
    if (!before.resumeConditions) throw new ConflictException('Lệnh dừng chưa ghi điều kiện cho thi công lại (PL-08). Hãy ghi điều kiện trước.');
    return scoped.$transaction(async (tx) => {
      const after = await tx.stopWorkOrder.update({ where: { id }, data: { status: 'DA_CHO_THI_CONG_LAI', resumeEvidence: input.chungCu, resumedById: me.userId, resumedAt: new Date() } });
      await writeAudit(tx, { entityType: 'StopWorkOrder', entityId: id, action: 'CHO_THI_CONG_LAI', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string): Promise<void> {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async activeOrder(scoped: ScopedPrisma, me: UserContext, id: string) {
    const order = zUuid.safeParse(id).success ? await scoped.stopWorkOrder.findUnique({ where: { id } }) : null;
    if (!order) throw new NotFoundException('Không tìm thấy lệnh dừng thi công.');
    requirePermission(me, 'LENH_DUNG_SUA', order.projectId);
    if (order.status !== 'DANG_DUNG') throw new ConflictException('Lệnh dừng này đã cho thi công lại.');
    return order;
  }
}
