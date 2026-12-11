// AI-4 (docs/75 mục AI-4): cảnh báo đơn giá bất thường ở đơn mua — truy vấn số liệu so sánh, cấu hình, lý do chấp nhận của người duyệt.
// - (a) Lần mua so sánh: dòng của đơn mua KHÁC đã duyệt hoặc đã đóng, cùng vật tư (đơn vị tính là đơn vị chính của vật tư nên cùng
//   vật tư là cùng đơn vị), ngày đơn trong cửa sổ cấu hình (mặc định 12 tháng) tính tới ngày của đơn đang xem.
// - Chỉ dùng các đơn mua thuộc dự án người xem có quyền DON_MUA_XEM: không lộ giá mua của dự án khác qua trung vị hay danh sách
//   chứng từ (docs/75: người không có quyền xem giá không thấy cờ, số liệu so sánh). Vì vậy số lần mua có thể khác nhau giữa người xem.
// - (b) Đơn giá dự toán: dòng đơn mua là vật tư, còn đơn giá dòng BOQ là đơn giá công việc (gồm nhân công, máy) nên không so trực
//   tiếp được; phần (b) dành cho hợp đồng thầu phụ, dự toán (việc AI-4b). Ở đơn mua `soVoiDuToan` luôn null.
// - Cờ chỉ là cảnh báo: không chặn lưu, trình, duyệt.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { activeRoleAssignments, waitingUsers, type ApprovalRequestRow } from '../approvals/approval-service.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { orderOr404 } from '../purchasing/purchasing-queries.js';
import { checkPrice, describeCheck, PRICE_ANOMALY_SETTING_KEY, priceAnomalyConfigFrom, windowStart, type PriceAnomalyConfig, type PriceCheck } from './price-anomaly-calc.js';

export async function priceAnomalyConfig(prisma: PrismaService): Promise<PriceAnomalyConfig> {
  const setting = await prisma.appSetting.findUnique({ where: { key: PRICE_ANOMALY_SETTING_KEY } });
  return priceAnomalyConfigFrom(setting?.value);
}

export interface PurchaseSource {
  donMuaId: string;
  soDonMua: string;
  ngay: Date;
  donGia: bigint;
  projectId: string;
}

export interface LineFlagView {
  muc: 'VANG' | 'DO' | null;
  noiDung: string;
  soVoiTrungVi: PriceCheck<PurchaseSource>['soVoiTrungVi'];
  soVoiDuToan: PriceCheck<PurchaseSource>['soVoiDuToan'];
  chapNhan: { lyDo: string; mucLucChapNhan: string; nguoiChapNhanId: string; luc: Date } | null;
}

/**
 * Cờ đơn giá từng dòng của một đơn mua (khóa = id dòng). Dòng không có gì để so thì không có trong kết quả.
 * `scoped` là client đã lọc phạm vi của người xem; người gọi đã kiểm DON_MUA_XEM ở dự án của đơn.
 */
export async function purchaseOrderPriceFlags(
  scoped: ScopedPrisma,
  prisma: PrismaService,
  me: UserContext,
  order: { id: string; date: Date; lines: readonly { id: string; materialId: string; unitCost: bigint }[] },
): Promise<Map<string, LineFlagView>> {
  const out = new Map<string, LineFlagView>();
  if (order.lines.length === 0) return out;
  const config = await priceAnomalyConfig(prisma);
  const from = windowStart(order.date, config.soThangSoSanh);
  const history = await scoped.purchaseOrderLine.findMany({
    where: { materialId: { in: [...new Set(order.lines.map((l) => l.materialId))] }, orderId: { not: order.id }, order: { status: { in: ['DA_DUYET', 'DA_DONG'] }, date: { gte: from, lte: order.date } } },
    select: { materialId: true, unitCost: true, projectId: true, order: { select: { id: true, number: true, date: true, seq: true } } },
    orderBy: [{ order: { date: 'desc' } }, { order: { seq: 'desc' } }],
  });
  const visible = history.filter((h) => can(me, 'DON_MUA_XEM', h.projectId));
  const accepted = new Map((await scoped.priceFlagAcceptance.findMany({ where: { docType: 'DON_MUA', docId: order.id } })).map((a) => [a.lineId, a]));
  for (const l of order.lines) {
    const samples = visible.filter((h) => h.materialId === l.materialId).map((h) => ({ unitCost: h.unitCost, source: { donMuaId: h.order.id, soDonMua: h.order.number, ngay: h.order.date, donGia: h.unitCost, projectId: h.projectId } }));
    const c = checkPrice(l.unitCost, samples, null, config);
    if (!c) continue;
    const a = accepted.get(l.id);
    out.set(l.id, {
      muc: c.muc,
      noiDung: describeCheck(c, config.soLanMuaToiThieu, config.soThangSoSanh),
      soVoiTrungVi: c.soVoiTrungVi,
      soVoiDuToan: c.soVoiDuToan,
      chapNhan: a ? { lyDo: a.reason, mucLucChapNhan: a.flag, nguoiChapNhanId: a.acceptedById, luc: a.acceptedAt } : null,
    });
  }
  return out;
}

const ConfigInput = z.object({
  nguongVangPhanVan: z.number().int().min(0).max(100_000).optional(),
  nguongDoPhanVan: z.number().int().min(0).max(100_000).optional(),
  soLanMuaToiThieu: z.number().int().min(1).max(1000).optional(),
  soThangSoSanh: z.number().int().min(1).max(120).optional(),
});
const AcceptInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do chấp nhận.').max(1000) });

@Controller()
export class PriceAnomalyController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cau-hinh/canh-bao-don-gia')
  config() {
    return priceAnomalyConfig(this.prisma);
  }

  /** Ngưỡng cờ vàng, đỏ, số lần mua tối thiểu, số tháng so sánh: cấu hình toàn công ty, chỉ quản trị sửa. */
  @Put('cau-hinh/canh-bao-don-gia')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình cảnh báo đơn giá.');
    const input = parseInput(ConfigInput, body);
    const merged = { ...(await priceAnomalyConfig(this.prisma)), ...input };
    if (merged.nguongDoPhanVan < merged.nguongVangPhanVan) throw new BadRequestException('Ngưỡng cờ đỏ phải lớn hơn hoặc bằng ngưỡng cờ vàng.');
    const value = priceAnomalyConfigFrom(merged);
    const before = await this.prisma.appSetting.findUnique({ where: { key: PRICE_ANOMALY_SETTING_KEY } });
    await this.prisma.appSetting.upsert({ where: { key: PRICE_ANOMALY_SETTING_KEY }, create: { key: PRICE_ANOMALY_SETTING_KEY, value: value as object }, update: { value: value as object } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: PRICE_ANOMALY_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before: before?.value ?? null, after: value });
    return value;
  }

  /**
   * Người duyệt (đang được chờ ở cấp hiện tại, trực tiếp hoặc được ủy quyền) ghi lý do chấp nhận cờ đơn giá của một dòng đơn mua
   * đang chờ duyệt. Ghi lại thì thay lý do cũ. Không đổi trạng thái đơn, không thay cho việc bấm duyệt.
   */
  @Post('don-mua/:id/dong/:lineId/chap-nhan-gia')
  async accept(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('lineId') lineId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const order = await orderOr404(scoped, id);
    requirePermission(me, 'DON_MUA_XEM', order.projectId);
    const input = parseInput(AcceptInput, body);
    const line = order.lines.find((l) => l.id === lineId);
    if (!line) throw new NotFoundException('Không tìm thấy dòng đơn mua.');
    if (order.status !== 'CHO_DUYET') throw new ConflictException('Chỉ ghi lý do chấp nhận khi đơn đang chờ duyệt.');
    const request = (await this.prisma.approvalRequest.findFirst({ where: { docType: 'DON_MUA', docId: order.id, status: 'DANG_DUYET' }, include: { steps: true } })) as ApprovalRequestRow | null;
    if (!request) throw new ConflictException('Đơn mua không có phiên duyệt đang chờ.');
    const waiting = await waitingUsers(this.prisma, request, await activeRoleAssignments(this.prisma));
    if (!waiting.direct.includes(me.userId) && !waiting.delegates.some((d) => d.userId === me.userId)) throw new ForbiddenException('Chỉ người đang duyệt đơn mua này ghi được lý do chấp nhận.');
    const flags = await purchaseOrderPriceFlags(scoped, this.prisma, me, order);
    const flag = flags.get(lineId)?.muc ?? null;
    if (!flag) throw new ConflictException('Dòng này không có cờ đơn giá để chấp nhận.');
    await scoped.$transaction(async (tx) => {
      const before = await tx.priceFlagAcceptance.findUnique({ where: { docType_lineId: { docType: 'DON_MUA', lineId } } });
      const data = { flag, reason: input.lyDo, acceptedById: me.userId, acceptedAt: new Date() };
      const saved = await tx.priceFlagAcceptance.upsert({ where: { docType_lineId: { docType: 'DON_MUA', lineId } }, create: { projectId: order.projectId, docType: 'DON_MUA', docId: order.id, lineId, ...data }, update: data });
      await writeAudit(tx, { entityType: 'PurchaseOrder', entityId: order.id, action: 'CHAP_NHAN_GIA', projectId: order.projectId, userId: me.userId, before: before ? { dong: lineId, lyDo: before.reason } : null, after: { dong: lineId, muc: flag, lyDo: saved.reason } });
    });
    return { dongId: lineId, muc: flag, lyDo: input.lyDo, nguoiChapNhanId: me.userId };
  }
}
