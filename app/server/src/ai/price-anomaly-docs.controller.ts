// AI-4b (docs/75 mục AI-4): cảnh báo đơn giá bất thường — phần còn lại sau đơn mua (AI-4):
// - Hợp đồng giao thầu (thầu phụ): đơn giá dòng giao thầu so với đơn giá dòng BOQ cha (dòng của hợp đồng nhận thầu, phiên bản hiệu lực
//   hôm nay — cùng cách chọn với SUB-01). Đây là phép so (b) "đơn giá dự toán của dòng BOQ đã gắn". Không so trung vị lần mua: dòng
//   giao thầu là đơn giá công việc, không phải giá một vật tư.
// - Dự toán chi phí nội bộ (M12-5): đơn giá nội bộ của dòng so với đơn giá dòng BOQ đã gắn (`boqLineKey`, phiên bản hiệu lực hôm nay
//   của hợp đồng chứa dòng đó).
// - Đề nghị mua (đề xuất vật tư): dòng chưa có đơn giá nên KHÔNG gắn cờ; chỉ hiện giá tham khảo trung vị các lần mua (cùng cửa sổ, cùng
//   số lần tối thiểu của cấu hình `CANH_BAO_DON_GIA`) cho người có quyền xem giá mua (DON_MUA_XEM ở dự án của đề xuất).
// - Người không có quyền xem giá không thấy cờ, số liệu so sánh: giao thầu cần XEM_DON_GIA_GIAO_THAU; dự toán cần quyền xem số tiền dự
//   toán (costVisibility().budget), và nếu dòng BOQ gắn là dòng giao thầu thì cần thêm XEM_DON_GIA_GIAO_THAU; người ngoài công ty không
//   thấy cờ.
// - Người duyệt ghi lý do chấp nhận (bảng PriceFlagAcceptance, có lưu vết): giao thầu — phiên bản đang CHO_KY, người có PHU_LUC_DUYET và
//   không phải người lập (IAM-02, giống bước đưa vào hiệu lực); dự toán — phiên bản CHO_DUYET, người đang được chờ ở cấp duyệt hiện
//   tại của bộ luồng duyệt chung (DU_TOAN_NOI_BO), trực tiếp hoặc được ủy quyền.
// - Chỉ cảnh báo: không chặn lưu, trình, ký, duyệt. Tiền là số nguyên đồng; lệch là phần vạn (price-anomaly-calc.ts).
import { Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { activeRoleAssignments, waitingUsers, type ApprovalRequestRow } from '../approvals/approval-service.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { costBudgetOr404, costVisibility } from '../cost/cost-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { currentVersionId } from '../subcontracts/sub01.js';
import { checkPrice, describeCheck, medianPrice, windowStart, type FlagLevel, type PriceCheck } from './price-anomaly-calc.js';
import { priceAnomalyConfig, type LineFlagView } from './price-anomaly.js';

export const DOC_SUBCONTRACT = 'HOP_DONG_GIAO_THAU';
export const DOC_COST_BUDGET = 'DU_TOAN_NOI_BO';

export interface EstimateFlagView {
  muc: FlagLevel | null;
  noiDung: string;
  soVoiDuToan: PriceCheck['soVoiDuToan'];
  /** Dòng BOQ đem so (để người duyệt mở xem). */
  dongBoq: { lineKey: string; ma: string | null; noiDung: string; hopDongId: string };
  chapNhan: LineFlagView['chapNhan'];
}

type AcceptanceRow = { lineId: string; reason: string; flag: string; acceptedById: string; acceptedAt: Date };
const acceptanceView = (a: AcceptanceRow | undefined): LineFlagView['chapNhan'] => (a ? { lyDo: a.reason, mucLucChapNhan: a.flag, nguoiChapNhanId: a.acceptedById, luc: a.acceptedAt } : null);

/** Câu giải thích cho phép so với đơn giá dòng BOQ (không có phần trung vị). */
function describeEstimate(c: PriceCheck, what: string): string {
  return describeCheck(c, 0, 0).replace('so với đơn giá dự toán', `so với đơn giá ${what}`);
}

/**
 * AI-4b: cờ đơn giá các dòng giao thầu của một phiên bản hợp đồng giao thầu (khóa = id dòng BOQ). Hợp đồng không phải giao thầu, người
 * xem không có quyền xem đơn giá giao thầu, hoặc dòng không trỏ dòng cha có đơn giá dương → không có cờ.
 */
export async function subcontractVersionPriceFlags(scoped: ScopedPrisma, prisma: PrismaService, me: UserContext, version: { id: string; contractId: string; projectId: string }): Promise<Map<string, EstimateFlagView>> {
  const out = new Map<string, EstimateFlagView>();
  if (me.external || !can(me, 'XEM_DON_GIA_GIAO_THAU', version.projectId)) return out;
  const contract = await scoped.contract.findUnique({ where: { id: version.contractId }, select: { direction: true, parentContractId: true } });
  if (!contract || contract.direction !== 'GIAO_THAU' || !contract.parentContractId) return out;
  const lines = await scoped.boqLine.findMany({ where: { versionId: version.id, parentLineKey: { not: null } }, select: { id: true, unitPrice: true, parentLineKey: true } });
  if (lines.length === 0) return out;
  const parentVersionId = await currentVersionId(scoped, contract.parentContractId);
  if (!parentVersionId) return out;
  const parents = new Map((await scoped.boqLine.findMany({ where: { versionId: parentVersionId, lineKey: { in: [...new Set(lines.map((l) => l.parentLineKey as string))] } }, select: { lineKey: true, code: true, description: true, unitPrice: true } })).map((p) => [p.lineKey, p]));
  const config = await priceAnomalyConfig(prisma);
  const accepted = new Map((await scoped.priceFlagAcceptance.findMany({ where: { docType: DOC_SUBCONTRACT, docId: version.id } })).map((a) => [a.lineId, a]));
  for (const l of lines) {
    const p = parents.get(l.parentLineKey as string);
    if (!p || p.unitPrice <= 0n) continue;
    const c = checkPrice(l.unitPrice, [], p.unitPrice, config);
    if (!c) continue;
    out.set(l.id, {
      muc: c.muc, noiDung: describeEstimate(c, 'dòng BOQ của hợp đồng nhận thầu'), soVoiDuToan: c.soVoiDuToan,
      dongBoq: { lineKey: p.lineKey, ma: p.code, noiDung: p.description, hopDongId: contract.parentContractId }, chapNhan: acceptanceView(accepted.get(l.id)),
    });
  }
  return out;
}

/**
 * AI-4b: cờ đơn giá nội bộ các dòng của một phiên bản dự toán chi phí nội bộ (khóa = id dòng). Chỉ dòng có cả `boqLineKey` và đơn giá
 * nội bộ. Dòng BOQ lấy ở phiên bản hiệu lực hôm nay của hợp đồng chứa dòng đó (cùng dự án).
 */
export async function costBudgetPriceFlags(scoped: ScopedPrisma, prisma: PrismaService, me: UserContext, budget: { id: string; projectId: string }, lines: readonly { id: string; boqLineKey: string | null; internalUnitPrice: bigint | null }[]): Promise<Map<string, EstimateFlagView>> {
  const out = new Map<string, EstimateFlagView>();
  if (me.external || !costVisibility(me, budget.projectId).budget) return out;
  const wanted = lines.filter((l): l is { id: string; boqLineKey: string; internalUnitPrice: bigint } => l.boqLineKey !== null && l.internalUnitPrice !== null);
  if (wanted.length === 0) return out;
  const candidates = await scoped.boqLine.findMany({
    where: { projectId: budget.projectId, lineKey: { in: [...new Set(wanted.map((l) => l.boqLineKey))] } },
    select: { lineKey: true, versionId: true, contractId: true, code: true, description: true, unitPrice: true, isSubcontract: true },
  });
  const current = new Map<string, string | null>();
  for (const contractId of new Set(candidates.map((c) => c.contractId))) current.set(contractId, await currentVersionId(scoped, contractId));
  const boq = new Map(candidates.filter((c) => current.get(c.contractId) === c.versionId).map((c) => [c.lineKey, c]));
  const seeSub = can(me, 'XEM_DON_GIA_GIAO_THAU', budget.projectId);
  const config = await priceAnomalyConfig(prisma);
  const accepted = new Map((await scoped.priceFlagAcceptance.findMany({ where: { docType: DOC_COST_BUDGET, docId: budget.id } })).map((a) => [a.lineId, a]));
  for (const l of wanted) {
    const b = boq.get(l.boqLineKey);
    if (!b || b.unitPrice <= 0n || (b.isSubcontract && !seeSub)) continue;
    const c = checkPrice(l.internalUnitPrice, [], b.unitPrice, config);
    if (!c) continue;
    out.set(l.id, {
      muc: c.muc, noiDung: describeEstimate(c, 'dòng BOQ đã gắn'), soVoiDuToan: c.soVoiDuToan,
      dongBoq: { lineKey: b.lineKey, ma: b.code, noiDung: b.description, hopDongId: b.contractId }, chapNhan: acceptanceView(accepted.get(l.id)),
    });
  }
  return out;
}

export interface ReferencePriceView {
  soLanMua: number;
  /** Trung vị đơn giá (đồng); null khi chưa đủ số lần mua tối thiểu. */
  trungVi: bigint | null;
  noiDung: string;
  chungTu: { donMuaId: string; soDonMua: string; ngay: Date; donGia: bigint; projectId: string }[];
}

/**
 * AI-4b: giá tham khảo cho các dòng đề xuất vật tư (khóa = id dòng). Người không có DON_MUA_XEM ở dự án của đề xuất → rỗng. Chỉ lấy
 * đơn mua đã duyệt, đã đóng ở dự án người xem có DON_MUA_XEM, trong cửa sổ cấu hình tính tới ngày đề xuất.
 */
export async function requisitionReferencePrices(scoped: ScopedPrisma, prisma: PrismaService, me: UserContext, requisition: { projectId: string; date: Date; lines: readonly { id: string; materialId: string }[] }): Promise<Map<string, ReferencePriceView>> {
  const out = new Map<string, ReferencePriceView>();
  if (me.external || !can(me, 'DON_MUA_XEM', requisition.projectId) || requisition.lines.length === 0) return out;
  const config = await priceAnomalyConfig(prisma);
  const from = windowStart(requisition.date, config.soThangSoSanh);
  const history = await scoped.purchaseOrderLine.findMany({
    where: { materialId: { in: [...new Set(requisition.lines.map((l) => l.materialId))] }, order: { status: { in: ['DA_DUYET', 'DA_DONG'] }, date: { gte: from, lte: requisition.date } } },
    select: { materialId: true, unitCost: true, projectId: true, order: { select: { id: true, number: true, date: true } } },
    orderBy: [{ order: { date: 'desc' } }, { order: { seq: 'desc' } }],
  });
  const visible = history.filter((h) => can(me, 'DON_MUA_XEM', h.projectId));
  for (const l of requisition.lines) {
    const samples = visible.filter((h) => h.materialId === l.materialId);
    if (samples.length === 0) continue;
    const median = samples.length >= config.soLanMuaToiThieu ? medianPrice(samples.map((s) => s.unitCost)) : null;
    out.set(l.id, {
      soLanMua: samples.length,
      trungVi: median,
      noiDung: median === null
        ? `Mới có ${samples.length} lần mua trong ${config.soThangSoSanh} tháng, cần ít nhất ${config.soLanMuaToiThieu} lần để tính giá tham khảo.`
        : `Giá tham khảo: trung vị ${samples.length} lần mua trong ${config.soThangSoSanh} tháng. Chỉ để tham khảo khi đặt mua.`,
      chungTu: samples.map((s) => ({ donMuaId: s.order.id, soDonMua: s.order.number, ngay: s.order.date, donGia: s.unitCost, projectId: s.projectId })),
    });
  }
  return out;
}

const AcceptInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do chấp nhận.').max(1000) });

async function saveAcceptance(scoped: ScopedPrisma, me: UserContext, doc: { docType: string; docId: string; projectId: string; entityType: string }, lineId: string, flag: FlagLevel, reason: string) {
  await scoped.$transaction(async (tx) => {
    const key = { docType_lineId: { docType: doc.docType, lineId } };
    const before = await tx.priceFlagAcceptance.findUnique({ where: key });
    const data = { flag, reason, acceptedById: me.userId, acceptedAt: new Date() };
    await tx.priceFlagAcceptance.upsert({ where: key, create: { projectId: doc.projectId, docType: doc.docType, docId: doc.docId, lineId, ...data }, update: data });
    await writeAudit(tx, { entityType: doc.entityType, entityId: doc.docId, action: 'CHAP_NHAN_GIA', projectId: doc.projectId, userId: me.userId, before: before ? { dong: lineId, lyDo: before.reason } : null, after: { dong: lineId, muc: flag, lyDo: reason } });
  });
  return { dongId: lineId, muc: flag, lyDo: reason, nguoiChapNhanId: me.userId };
}

@Controller()
export class PriceAnomalyDocsController {
  constructor(private readonly prisma: PrismaService) {}

  /** AI-4b: cờ đơn giá các dòng giao thầu của một phiên bản hợp đồng (rỗng nếu không phải giao thầu hoặc không được xem đơn giá). */
  @Get('phien-ban/:id/canh-bao-don-gia')
  async subcontractFlags(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const version = await this.versionOr404(scoped, id);
    const flags = await subcontractVersionPriceFlags(scoped, this.prisma, me, version);
    return { phienBanId: version.id, dong: [...flags.entries()].map(([dongId, f]) => ({ dongId, ...f })) };
  }

  /** AI-4b: người duyệt phiên bản giao thầu (đang chờ ký, có PHU_LUC_DUYET, không phải người lập) ghi lý do chấp nhận cờ của một dòng. */
  @Post('phien-ban/:id/dong/:lineId/chap-nhan-gia')
  async acceptSubcontract(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('lineId') lineId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const version = await this.versionOr404(scoped, id);
    requirePermission(me, 'PHU_LUC_DUYET', version.projectId);
    const input = parseInput(AcceptInput, body);
    if (version.status !== 'CHO_KY') throw new ConflictException('Chỉ ghi lý do chấp nhận khi phiên bản đang chờ ký.');
    requireDifferentApprover(version.createdById, me.userId);
    const flag = (await subcontractVersionPriceFlags(scoped, this.prisma, me, version)).get(lineId)?.muc ?? null;
    if (!flag) throw new ConflictException('Dòng này không có cờ đơn giá để chấp nhận.');
    return saveAcceptance(scoped, me, { docType: DOC_SUBCONTRACT, docId: version.id, projectId: version.projectId, entityType: 'ContractVersion' }, lineId, flag, input.lyDo);
  }

  /** AI-4b: người đang duyệt phiên bản dự toán nội bộ (cấp hiện tại, trực tiếp hoặc ủy quyền) ghi lý do chấp nhận cờ của một dòng. */
  @Post('du-toan-chi-phi/:id/dong/:lineId/chap-nhan-gia')
  async acceptCostBudget(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('lineId') lineId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const budget = await costBudgetOr404(scoped, id);
    requirePermission(me, 'CHI_PHI_DU_TOAN_DUYET', budget.projectId);
    const input = parseInput(AcceptInput, body);
    if (budget.status !== 'CHO_DUYET') throw new ConflictException('Chỉ ghi lý do chấp nhận khi phiên bản dự toán đang chờ duyệt.');
    const request = (await this.prisma.approvalRequest.findFirst({ where: { docType: DOC_COST_BUDGET, docId: budget.id, status: 'DANG_DUYET' }, include: { steps: true } })) as ApprovalRequestRow | null;
    if (!request) throw new ConflictException('Phiên bản dự toán không có phiên duyệt đang chờ.');
    const waiting = await waitingUsers(this.prisma, request, await activeRoleAssignments(this.prisma));
    if (!waiting.direct.includes(me.userId) && !waiting.delegates.some((d) => d.userId === me.userId)) throw new ForbiddenException('Chỉ người đang duyệt phiên bản dự toán này ghi được lý do chấp nhận.');
    const lines = await scoped.costBudgetLine.findMany({ where: { budgetId: budget.id }, select: { id: true, boqLineKey: true, internalUnitPrice: true } });
    if (!lines.some((l) => l.id === lineId)) throw new NotFoundException('Không tìm thấy dòng dự toán.');
    const flag = (await costBudgetPriceFlags(scoped, this.prisma, me, budget, lines)).get(lineId)?.muc ?? null;
    if (!flag) throw new ConflictException('Dòng này không có cờ đơn giá để chấp nhận.');
    return saveAcceptance(scoped, me, { docType: DOC_COST_BUDGET, docId: budget.id, projectId: budget.projectId, entityType: 'CostBudget' }, lineId, flag, input.lyDo);
  }

  private async versionOr404(scoped: ScopedPrisma, id: string) {
    const version = zUuid.safeParse(id).success ? await scoped.contractVersion.findUnique({ where: { id } }) : null;
    if (!version) throw new NotFoundException('Không tìm thấy phiên bản hợp đồng.');
    return version;
  }
}
