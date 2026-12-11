// M9-3 (docs/45 mục 2, 3, 4; STK-04): đề xuất vật tư từ công trường và duyệt.
// - Luồng mặc định: chỉ huy trưởng lập và gửi (VAT_TU_DE_XUAT) → giám đốc dự án duyệt hoặc từ chối (VAT_TU_DE_XUAT_DUYET, người
//   lập không tự duyệt) → phòng vật tư lập đơn mua theo các dòng đã duyệt. Ai giữ quyền nào là cấu hình ở bảng quyền theo vai trò.
// - Đề xuất vượt nhu cầu theo định mức (lũy kế đã đề xuất của một cặp dòng BOQ – vật tư lớn hơn định mức × khối lượng hợp đồng)
//   phải có giải trình mới gửi được; người duyệt thấy rõ dòng vượt. Người duyệt có thể duyệt ít hơn số đề xuất.
// - Đề xuất không có giá (giá nằm ở đơn mua).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { cancelDocumentApproval, decideDocumentApproval, parseBranchDecision, startDocumentApproval } from '../approvals/module-link.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { requisitionReferencePrices } from '../ai/price-anomaly-docs.controller.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { normKey } from '../stock/norm-calc.js';
import { normDemand } from '../stock/norm-queries.js';
import { materialsById } from '../stock/stock-queries.js';
import { conflictException, isUniqueViolation, lineSetKey, zSyncKey } from '../offline/sync-key.js';
import { groupOpenLines } from './purchasing-calc.js';
import { canViewRequisitions, progressByRequisitionLine, requestedByNormKey, requisitionOr404, scaled, type RequisitionRow } from './purchasing-queries.js';

const zPositiveQuantity = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+([.,]\d{1,4})?$/.test(v) && (parseQuantity(v) ?? 0n) > 0n, 'Số lượng phải là số lớn hơn 0, tối đa 4 chữ số lẻ.')
  .transform((v) => parseQuantity(v)!);
const zQuantityOrZero = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+([.,]\d{1,4})?$/.test(v), 'Số lượng duyệt phải là số không âm, tối đa 4 chữ số lẻ.')
  .transform((v) => parseQuantity(v)!);

const RequisitionInput = z.object({
  ngay: zDate,
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  giaiTrinh: z.string().trim().max(1000).nullable().optional(),
  dong: z
    .array(z.object({ vatTuId: zUuid, soLuong: zPositiveQuantity, ngayCan: zDate.nullable().optional(), hangMucId: zUuid.nullable().optional(), dongBoqKey: zUuid.nullable().optional(), ghiChu: z.string().trim().max(500).nullable().optional() }))
    .min(1, 'Đề xuất phải có ít nhất một dòng.')
    .max(300),
  /** docs/71: máy sinh khi lập lúc mất mạng. Gửi lại cùng khóa thì trả đề xuất đã có. */
  khoaDongBo: zSyncKey.optional(),
  /** Người lập chọn giữ cả hai khi đã có đề xuất cùng ngày, cùng các dòng. */
  chapNhanTrung: z.boolean().optional(),
});
const ApproveInput = z.object({ ghiChu: z.string().trim().max(1000).nullable().optional(), dong: z.array(z.object({ id: zUuid, soLuongDuyet: zQuantityOrZero })).optional() });
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) });

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];

@Controller()
export class RequisitionsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/de-xuat-vat-tu')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!canViewRequisitions(me, projectId)) requirePermission(me, 'KHO_XEM', projectId);
    const statuses = ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'TU_CHOI', 'HUY'] as const;
    const rows = await scoped.materialRequisition.findMany({
      where: { projectId, ...(statuses.includes(status as (typeof statuses)[number]) ? { status: status as (typeof statuses)[number] } : {}) },
      orderBy: { seq: 'desc' },
      include: { _count: { select: { lines: true } } },
      take: 1000,
    });
    return rows.map((r) => ({ ...headerView(r), soDong: r._count.lines }));
  }

  /**
   * Các dòng đề xuất đã duyệt còn chưa mua hết, và GỢI Ý GỘP theo vật tư để lập đơn mua (gợi ý theo quy tắc, không gọi dịch vụ AI
   * ngoài; người lập đơn tự quyết).
   */
  @Get('du-an/:projectId/de-xuat-vat-tu/cho-mua')
  async open(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!can(me, 'DON_MUA_LAP', projectId)) requirePermission(me, 'DON_MUA_XEM', projectId);
    const lines = await scoped.materialRequisitionLine.findMany({ where: { projectId, requisition: { status: 'DA_DUYET' } }, include: { requisition: { select: { id: true, number: true, date: true } } }, orderBy: [{ neededDate: 'asc' }, { sortOrder: 'asc' }] });
    const progress = await progressByRequisitionLine(scoped, lines.map((l) => l.id));
    const materials = await materialsById(scoped, lines.map((l) => l.materialId));
    const open = lines
      .map((l) => ({ l, approved: scaled(l.approvedQuantity ?? l.quantity), committed: progress.committed.get(l.id) ?? 0n }))
      .filter((x) => x.approved - x.committed > 0n);
    const name = (materialId: string) => ({ vatTuId: materialId, maVatTu: materials.get(materialId)?.code ?? '', tenVatTu: materials.get(materialId)?.name ?? '', donVi: materials.get(materialId)?.unit ?? '' });
    return {
      dong: open.map(({ l, approved, committed }) => ({
        dongDeXuatId: l.id, deXuatId: l.requisition.id, soDeXuat: l.requisition.number, ngayDeXuat: l.requisition.date, ...name(l.materialId),
        soLuongDuyet: formatQuantity(approved), daDatMua: formatQuantity(committed), conDuocMua: formatQuantity(approved - committed), ngayCan: l.neededDate, hangMucId: l.wbsNodeId, dongBoqKey: l.boqLineKey,
      })),
      goiYGop: groupOpenLines(open.map(({ l, approved, committed }) => ({ lineId: l.id, materialId: l.materialId, remaining: approved - committed, neededDate: l.neededDate })))
        .map((g) => ({ ...name(g.materialId), tongConDuocMua: formatQuantity(g.total), ngayCanSomNhat: g.earliestNeeded, dongDeXuatIds: g.lineIds }))
        .sort((a, b) => a.maVatTu.localeCompare(b.maVatTu)),
    };
  }

  @Get('de-xuat-vat-tu/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await requisitionOr404(scoped, id);
    if (!canViewRequisitions(me, row.projectId)) requirePermission(me, 'KHO_XEM', row.projectId);
    // AI-4b (docs/75 mục AI-4): dòng đề xuất chưa có đơn giá nên không gắn cờ; chỉ hiện giá tham khảo trung vị cho người xem được giá mua.
    const view = await this.view(scoped, row);
    const refs = await requisitionReferencePrices(scoped, this.prisma, me, row);
    return { ...view, dong: view.dong.map((d) => ({ ...d, giaThamKhao: refs.get(d.id) ?? null })) };
  }

  @Post('du-an/:projectId/de-xuat-vat-tu')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'VAT_TU_DE_XUAT', projectId);
    const input = parseInput(RequisitionInput, body);
    if (input.khoaDongBo) {
      const replay = await this.replayRequisition(scoped, input.khoaDongBo, me.userId, projectId);
      if (replay) return replay;
    }
    const lines = await this.prepareLines(scoped, projectId, input);
    if (input.khoaDongBo && !input.chapNhanTrung) {
      const mine = lineSetKey(lines.map((line) => ({ materialId: line.materialId, quantity: line.quantity })));
      const others = await scoped.materialRequisition.findMany({
        where: { projectId, createdById: me.userId, date: input.ngay, status: { in: ['NHAP', 'CHO_DUYET', 'TU_CHOI'] } },
        include: { lines: { select: { materialId: true, quantity: true } } },
        orderBy: { createdAt: 'desc' },
        take: 40,
      });
      const clash = others.find((row) => row.syncKey !== input.khoaDongBo && lineSetKey(row.lines.map((line) => ({ materialId: line.materialId, quantity: formatQuantity(scaled(line.quantity)) }))) === mine);
      if (clash) throw conflictException('Đã có đề xuất cùng ngày và cùng các dòng vật tư. Giữ cả hai (gửi lại) hoặc bỏ bản trong máy.', clash.id);
    }
    let created: { id: string; daCo: boolean };
    try {
      created = await scoped.$transaction(async (tx) => {
        if (input.khoaDongBo) {
          const raced = await tx.materialRequisition.findUnique({ where: { syncKey: input.khoaDongBo }, select: { id: true, createdById: true, projectId: true } });
          if (raced) {
            if (raced.createdById !== me.userId || raced.projectId !== projectId) throw new ConflictException('Khóa đồng bộ này đã gắn với đề xuất khác.');
            return { id: raced.id, daCo: true };
          }
        }
        // Khóa dòng dự án để hai người lập cùng lúc không trùng số.
        await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
        const seq = ((await tx.materialRequisition.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const row = await tx.materialRequisition.create({
          data: { projectId, seq, number: `DX-${String(seq).padStart(4, '0')}`, date: input.ngay, note: input.ghiChu || null, reason: input.giaiTrinh || null, createdById: me.userId, syncKey: input.khoaDongBo ?? null, lines: { create: lines.map((l) => ({ ...l, projectId })) } },
        });
        await writeAudit(tx, { entityType: 'MaterialRequisition', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: { ...row, soDong: lines.length } });
        return { id: row.id, daCo: false };
      });
    } catch (error) {
      if (input.khoaDongBo && isUniqueViolation(error)) {
        const replay = await this.replayRequisition(scoped, input.khoaDongBo, me.userId, projectId);
        if (replay) return replay;
      }
      throw error;
    }
    return { ...(await this.view(scoped, await requisitionOr404(scoped, created.id))), ...(created.daCo ? { daCo: true } : {}) };
  }

  /** Sửa đề xuất còn nháp hoặc bị từ chối (sửa xong về nháp để gửi lại). Chỉ người lập sửa. */
  @Put('de-xuat-vat-tu/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await requisitionOr404(scoped, id);
    requirePermission(me, 'VAT_TU_DE_XUAT', row.projectId);
    this.assertOwner(row, me);
    if (row.status !== 'NHAP' && row.status !== 'TU_CHOI') throw new ConflictException('Chỉ sửa được đề xuất còn nháp hoặc bị từ chối.');
    const input = parseInput(RequisitionInput, body);
    const lines = await this.prepareLines(scoped, row.projectId, input);
    await scoped.$transaction(async (tx) => {
      await tx.materialRequisitionLine.deleteMany({ where: { requisitionId: id } });
      await tx.materialRequisition.update({ where: { id }, data: { status: 'NHAP', date: input.ngay, note: input.ghiChu || null, reason: input.giaiTrinh || null, lines: { create: lines.map((l) => ({ ...l, projectId: row.projectId })) } } });
      await writeAudit(tx, { entityType: 'MaterialRequisition', entityId: id, action: 'SUA', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status, soDong: row.lines.length }, after: { trangThai: 'NHAP', soDong: lines.length } });
    });
    return this.view(scoped, await requisitionOr404(scoped, id));
  }

  @Post('de-xuat-vat-tu/:id/gui')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await requisitionOr404(scoped, id);
    requirePermission(me, 'VAT_TU_DE_XUAT', row.projectId);
    this.assertOwner(row, me);
    if (row.status !== 'NHAP') throw new ConflictException('Chỉ gửi được đề xuất còn nháp.');
    const over = (await this.overDemand(scoped, row)).filter((o) => o.vuot);
    if (over.length && !row.reason) throw new BadRequestException({ message: 'Đề xuất vượt nhu cầu theo định mức: phải ghi giải trình rồi mới gửi được.', chiTiet: over.map((o) => o.noiDung) });
    // M14-2: gửi vào bộ luồng duyệt chung trong cùng giao dịch.
    await scoped.$transaction(async (tx) => {
      await this.transitionIn(tx, me, row, 'GUI', { status: 'CHO_DUYET', submittedAt: new Date(), decidedById: null, decidedAt: null, decisionNote: null });
      await startDocumentApproval(tx, this.prisma, me, 'DE_XUAT_VAT_TU', row.id, requisitionDocInfo(row));
    });
    return this.view(scoped, await requisitionOr404(scoped, id));
  }

  /** Duyệt: mặc định duyệt đủ số đề xuất; gửi `dong` để duyệt ít hơn ở một số dòng (0 = không duyệt dòng đó). */
  @Post('de-xuat-vat-tu/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await requisitionOr404(scoped, id);
    requirePermission(me, 'VAT_TU_DE_XUAT_DUYET', row.projectId);
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Đề xuất không ở trạng thái chờ duyệt.');
    const input = parseInput(ApproveInput, body ?? {});
    const changes = new Map((input.dong ?? []).map((d) => [d.id, d.soLuongDuyet]));
    const problems: string[] = [];
    for (const [lineId, quantity] of changes) {
      const line = row.lines.find((l) => l.id === lineId);
      if (!line) problems.push('Có dòng không thuộc đề xuất này.');
      else if (quantity > scaled(line.quantity)) problems.push('Số lượng duyệt không được lớn hơn số đề xuất.');
    }
    if (problems.length) throw new BadRequestException({ message: 'Số lượng duyệt chưa hợp lệ.', chiTiet: [...new Set(problems)] });
    // M14-2: quyết định qua bộ luồng duyệt chung (tách nhiệm vụ, ủy quyền); đề xuất chỉ sang DA_DUYET khi phiên duyệt xong mọi cấp.
    await scoped.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'DE_XUAT_VAT_TU', row.id, { decision: 'DUYET', comment: input.ghiChu || null, ...parseBranchDecision(body), legacy: { info: requisitionDocInfo(row), submittedById: row.createdById, submittedAt: row.submittedAt } });
      if (result.status !== 'DA_DUYET') return;
      for (const line of row.lines) await tx.materialRequisitionLine.update({ where: { id: line.id }, data: { approvedQuantity: formatQuantity(changes.get(line.id) ?? scaled(line.quantity)) } });
      await this.transitionIn(tx, me, row, 'DUYET', { status: 'DA_DUYET', decidedById: me.userId, decidedAt: new Date(), decisionNote: input.ghiChu || null });
    });
    return this.view(scoped, await requisitionOr404(scoped, id));
  }

  @Post('de-xuat-vat-tu/:id/tu-choi')
  async reject(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await requisitionOr404(scoped, id);
    requirePermission(me, 'VAT_TU_DE_XUAT_DUYET', row.projectId);
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Đề xuất không ở trạng thái chờ duyệt.');
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'DE_XUAT_VAT_TU', row.id, { decision: 'TRA_LAI', comment: lyDo, ...parseBranchDecision(body), legacy: { info: requisitionDocInfo(row), submittedById: row.createdById, submittedAt: row.submittedAt } });
      if (result.status === 'TRA_LAI') await this.transitionIn(tx, me, row, 'TU_CHOI', { status: 'TU_CHOI', decidedById: me.userId, decidedAt: new Date(), decisionNote: lyDo });
    });
    return this.view(scoped, await requisitionOr404(scoped, id));
  }

  /** Hủy đề xuất chưa được duyệt (người lập). Đề xuất đã duyệt không hủy: phần chưa mua cứ để đó, không ai bị buộc phải mua. */
  @Post('de-xuat-vat-tu/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await requisitionOr404(scoped, id);
    requirePermission(me, 'VAT_TU_DE_XUAT', row.projectId);
    this.assertOwner(row, me);
    if (row.status === 'DA_DUYET' || row.status === 'HUY') throw new ConflictException('Đề xuất đã duyệt hoặc đã hủy thì không hủy được.');
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      await this.transitionIn(tx, me, row, 'HUY', { status: 'HUY', decisionNote: lyDo });
      await cancelDocumentApproval(tx, me, 'DE_XUAT_VAT_TU', row.id, lyDo);
    });
    return this.view(scoped, await requisitionOr404(scoped, id));
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    if (!zUuid.safeParse(projectId).success || !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private assertOwner(row: RequisitionRow, me: UserContext): void {
    if (row.createdById !== me.userId) throw new ForbiddenException('Chỉ người lập đề xuất mới sửa, gửi, hủy được đề xuất này.');
  }

  private async transitionIn(tx: Tx, me: UserContext, row: RequisitionRow, action: string, data: Record<string, unknown>): Promise<void> {
    // Chỉ đổi khi trạng thái chưa bị người khác đổi trước (hai người bấm cùng lúc).
    const changed = await tx.materialRequisition.updateMany({ where: { id: row.id, status: row.status }, data });
    if (changed.count !== 1) throw new ConflictException('Đề xuất vừa được người khác xử lý. Hãy tải lại.');
    await writeAudit(tx, { entityType: 'MaterialRequisition', entityId: row.id, action, projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: data.status, ghiChu: data.decisionNote ?? null } });
  }

  private async prepareLines(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof RequisitionInput>) {
    const materials = await materialsById(scoped, input.dong.map((d) => d.vatTuId));
    const wbsIds = [...new Set(input.dong.map((d) => d.hangMucId).filter((v): v is string => Boolean(v)))];
    const wbs = new Set(wbsIds.length ? (await scoped.wbsNode.findMany({ where: { projectId, id: { in: wbsIds } }, select: { id: true } })).map((n) => n.id) : []);
    const keys = [...new Set(input.dong.map((d) => d.dongBoqKey).filter((v): v is string => Boolean(v)))];
    const boq = new Set(keys.length ? (await scoped.boqLine.findMany({ where: { projectId, lineKey: { in: keys } }, select: { lineKey: true }, distinct: ['lineKey'] })).map((b) => b.lineKey) : []);
    const problems: string[] = [];
    const lines = input.dong.map((d, i) => {
      const material = materials.get(d.vatTuId);
      if (!material) problems.push(`Dòng ${i + 1}: không tìm thấy vật tư.`);
      else if (!material.active) problems.push(`Dòng ${i + 1}: vật tư "${material.name}" đã ngừng dùng.`);
      if (d.hangMucId && !wbs.has(d.hangMucId)) problems.push(`Dòng ${i + 1}: không tìm thấy hạng mục trong dự án.`);
      if (d.dongBoqKey && !boq.has(d.dongBoqKey)) problems.push(`Dòng ${i + 1}: không tìm thấy dòng BOQ trong dự án.`);
      if (d.ngayCan && d.ngayCan < input.ngay) problems.push(`Dòng ${i + 1}: ngày cần không được trước ngày đề xuất.`);
      return { materialId: d.vatTuId, quantity: formatQuantity(d.soLuong), approvedQuantity: null, neededDate: d.ngayCan ?? null, wbsNodeId: d.hangMucId ?? null, boqLineKey: d.dongBoqKey ?? null, note: d.ghiChu || null, sortOrder: i };
    });
    if (problems.length) throw new BadRequestException({ message: 'Đề xuất chưa hợp lệ.', chiTiet: problems });
    return lines;
  }

  /**
   * STK-04: với mỗi dòng có gắn dòng BOQ và có định mức — nhu cầu cả hợp đồng, lũy kế đã đề xuất ở các đề xuất khác (chờ duyệt, đã
   * duyệt) và sau khi cộng dòng này; `vuot` khi lũy kế vượt nhu cầu. Dòng không gắn BOQ hoặc chưa có định mức: không xét.
   */
  private async overDemand(scoped: ScopedPrisma, row: RequisitionRow) {
    const keys = [...new Set(row.lines.map((l) => l.boqLineKey).filter((v): v is string => Boolean(v)))];
    if (!keys.length) return [];
    const demand = await normDemand(scoped, row.projectId, row.date, keys);
    const requested = await requestedByNormKey(scoped, row.projectId, keys, row.id);
    const materials = await materialsById(scoped, row.lines.map((l) => l.materialId));
    const counts = row.status === 'CHO_DUYET' || row.status === 'DA_DUYET' || row.status === 'NHAP' || row.status === 'TU_CHOI';
    const result: { dongId: string; nhuCau: string; daDeXuatKhac: string; luyKe: string; conDuocDeXuat: string; vuot: boolean; noiDung: string | null }[] = [];
    for (const line of row.lines) {
      if (!line.boqLineKey) continue;
      const key = normKey(line.boqLineKey, line.materialId);
      const need = demand.get(key);
      if (need === undefined) continue;
      const before = requested.get(key) ?? 0n;
      const mine = counts ? scaled(row.status === 'DA_DUYET' ? (line.approvedQuantity ?? line.quantity) : line.quantity) : 0n;
      const total = before + mine;
      requested.set(key, total);
      const over = total > need;
      result.push({
        dongId: line.id, nhuCau: formatQuantity(need), daDeXuatKhac: formatQuantity(before), luyKe: formatQuantity(total), conDuocDeXuat: formatQuantity(need - total), vuot: over,
        noiDung: over ? `${materials.get(line.materialId)?.name ?? 'Vật tư'}: lũy kế đề xuất ${formatQuantity(total)} vượt nhu cầu theo định mức ${formatQuantity(need)}.` : null,
      });
    }
    return result;
  }

  private async replayRequisition(scoped: ScopedPrisma, syncKey: string, userId: string, projectId: string) {
    const replay = await this.prisma.materialRequisition.findUnique({ where: { syncKey }, select: { id: true, projectId: true, createdById: true } });
    if (!replay) return null;
    if (replay.projectId !== projectId || replay.createdById !== userId) throw new ConflictException('Khóa đồng bộ này đã gắn với đề xuất khác.');
    return { ...(await this.view(scoped, await requisitionOr404(scoped, replay.id))), daCo: true };
  }

  private async view(scoped: ScopedPrisma, row: RequisitionRow) {
    const materials = await materialsById(scoped, row.lines.map((l) => l.materialId));
    const progress = await progressByRequisitionLine(scoped, row.lines.map((l) => l.id));
    const over = new Map((await this.overDemand(scoped, row)).map((o) => [o.dongId, o]));
    return {
      ...headerView(row),
      vuotNhuCau: [...over.values()].some((o) => o.vuot),
      dong: row.lines.map((l) => {
        const m = materials.get(l.materialId);
        const approved = l.approvedQuantity ? scaled(l.approvedQuantity) : null;
        const committed = progress.committed.get(l.id) ?? 0n;
        return {
          id: l.id, vatTuId: l.materialId, maVatTu: m?.code ?? '', tenVatTu: m?.name ?? '', donVi: m?.unit ?? '',
          soLuong: formatQuantity(scaled(l.quantity)), soLuongDuyet: approved === null ? null : formatQuantity(approved),
          ngayCan: l.neededDate, hangMucId: l.wbsNodeId, dongBoqKey: l.boqLineKey, ghiChu: l.note,
          daDatMua: formatQuantity(committed), daNhan: formatQuantity(progress.received.get(l.id) ?? 0n), conDuocMua: approved === null ? null : formatQuantity(approved - committed),
          donMua: (progress.orders.get(l.id) ?? []).map((o) => ({ id: o.id, so: o.number, trangThai: o.status })),
          dinhMuc: over.get(l.id) ?? null,
        };
      }),
    };
  }
}

function headerView(r: Omit<RequisitionRow, 'lines'>) {
  return {
    id: r.id, projectId: r.projectId, so: r.number, trangThai: r.status, ngay: r.date, ghiChu: r.note, giaiTrinh: r.reason, khoaDongBo: r.syncKey,
    nguoiLapId: r.createdById, lapLuc: r.createdAt, guiLuc: r.submittedAt, nguoiQuyetDinhId: r.decidedById, quyetDinhLuc: r.decidedAt, ghiChuQuyetDinh: r.decisionNote,
  };
}

/** M14-2: thông tin đề xuất vật tư đưa cho bộ luồng duyệt chung (không có số tiền). */
function requisitionDocInfo(row: RequisitionRow): DocInfo {
  return { projectId: row.projectId, contractId: null, amount: null, days: null, creatorId: row.createdById, title: `Đề xuất vật tư ${row.number}` };
}
