// M8-10 (docs/58 mục G.2; kiểm thử G.4 số 3): phòng vật tư xem và xử lý lịch giao do nhà cung cấp đề xuất trên cổng.
// - Đề xuất (DE_XUAT) KHÔNG đổi ngày giao dự kiến của đơn mua.
// - Chấp nhận: ngày giao dự kiến của đơn = ngày MUỘN NHẤT trong các đợt đã chấp nhận (đơn giao đủ vào ngày đó; chỉ số giao đúng hạn của
//   M9-10 so với ngày này). Từ chối: bắt buộc lý do, ngày giao của đơn giữ nguyên. Đã xử lý thì không đổi lại; nhà cung cấp đề xuất đợt mới.
// Quyền: xem DON_MUA_XEM, xử lý DON_MUA_LAP (phòng vật tư). Đường dẫn không mở cho tài khoản ngoài.
import { Body, ConflictException, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { formatQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { orderOr404, scaled } from './purchasing-queries.js';

const NoteInput = z.object({ ghiChu: z.string().trim().max(1000).nullable().optional() });
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do từ chối.').max(1000) });

/** Ngày giao dự kiến của đơn sau khi chấp nhận: ngày muộn nhất trong các đợt đã chấp nhận. */
export function expectedDateFromPlans(plans: readonly { status: string; date: Date }[]): Date | null {
  const accepted = plans.filter((p) => p.status === 'CHAP_NHAN').map((p) => p.date.getTime());
  return accepted.length ? new Date(Math.max(...accepted)) : null;
}

@Controller()
export class DeliveryPlansController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('don-mua/:id/lich-giao')
  async list(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const order = await orderOr404(scoped, id);
    requirePermission(me, 'DON_MUA_XEM', order.projectId);
    return this.view(scoped, order.id);
  }

  @Post('don-mua/lich-giao/:planId/chap-nhan')
  async accept(@CurrentUser() me: UserContext, @Param('planId') planId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const plan = await this.planOr404(scoped, planId);
    requirePermission(me, 'DON_MUA_LAP', plan.projectId);
    const { ghiChu } = parseInput(NoteInput, body ?? {});
    await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${plan.orderId}::uuid FOR UPDATE`;
      const order = await tx.purchaseOrder.findUnique({ where: { id: plan.orderId }, select: { status: true, expectedDate: true } });
      if (!order || order.status !== 'DA_DUYET') throw new ConflictException('Chỉ chấp nhận lịch giao của đơn mua đang thực hiện (đã duyệt).');
      const changed = await tx.purchaseOrderDeliveryPlan.updateMany({ where: { id: plan.id, status: 'DE_XUAT' }, data: { status: 'CHAP_NHAN', decidedById: me.userId, decidedAt: new Date(), decisionNote: ghiChu || null } });
      if (changed.count !== 1) throw new ConflictException('Đợt giao này đã được xử lý.');
      const all = await tx.purchaseOrderDeliveryPlan.findMany({ where: { orderId: plan.orderId }, select: { status: true, date: true } });
      const expectedDate = expectedDateFromPlans(all);
      await tx.purchaseOrder.update({ where: { id: plan.orderId }, data: { expectedDate } });
      await writeAudit(tx, {
        entityType: 'PurchaseOrderDeliveryPlan', entityId: plan.id, action: 'CHAP_NHAN_LICH_GIAO', projectId: plan.projectId, userId: me.userId,
        before: { trangThai: plan.status, ngayGiaoDuKienCuaDon: order.expectedDate }, after: { trangThai: 'CHAP_NHAN', ngayGiaoDuKienCuaDon: expectedDate, ghiChu: ghiChu || null },
      });
    });
    return this.view(scoped, plan.orderId);
  }

  @Post('don-mua/lich-giao/:planId/tu-choi')
  async reject(@CurrentUser() me: UserContext, @Param('planId') planId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const plan = await this.planOr404(scoped, planId);
    requirePermission(me, 'DON_MUA_LAP', plan.projectId);
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      const changed = await tx.purchaseOrderDeliveryPlan.updateMany({ where: { id: plan.id, status: 'DE_XUAT' }, data: { status: 'TU_CHOI', decidedById: me.userId, decidedAt: new Date(), decisionNote: lyDo } });
      if (changed.count !== 1) throw new ConflictException('Đợt giao này đã được xử lý.');
      await writeAudit(tx, { entityType: 'PurchaseOrderDeliveryPlan', entityId: plan.id, action: 'TU_CHOI_LICH_GIAO', projectId: plan.projectId, userId: me.userId, before: { trangThai: plan.status }, after: { trangThai: 'TU_CHOI', lyDo } });
    });
    return this.view(scoped, plan.orderId);
  }

  private async planOr404(scoped: ScopedPrisma, id: string) {
    const plan = zUuid.safeParse(id).success ? await scoped.purchaseOrderDeliveryPlan.findUnique({ where: { id } }) : null;
    if (!plan) throw new NotFoundException('Không tìm thấy đợt giao.');
    return plan;
  }

  private async view(scoped: ScopedPrisma, orderId: string) {
    const order = await orderOr404(scoped, orderId);
    const plans = await scoped.purchaseOrderDeliveryPlan.findMany({ where: { orderId }, include: { lines: true }, orderBy: { seq: 'asc' } });
    return {
      donMuaId: order.id, soDonMua: order.number, ngayGiaoDuKien: order.expectedDate,
      daXacNhan: Boolean(order.supplierConfirmedAt), xacNhanLuc: order.supplierConfirmedAt, ghiChuXacNhan: order.supplierConfirmNote,
      lichGiao: plans.map((p) => ({
        id: p.id, dot: p.seq, ngay: p.date, trangThai: p.status, ghiChu: p.note, deXuatLuc: p.proposedAt, xuLyLuc: p.decidedAt, ghiChuXuLy: p.decisionNote,
        dong: p.lines.map((l) => ({ dongDonMuaId: l.orderLineId, soLuong: formatQuantity(scaled(l.quantity)) })),
      })),
    };
  }
}
