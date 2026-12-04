// M6-2 (docs/46 mục M6; PL-07): bản vẽ — loại (thiết kế, điều chỉnh đã duyệt, hoàn công), phiên bản, người duyệt.
// - Mỗi bản vẽ (theo số hiệu) có nhiều phiên bản. Bản cũ giữ nguyên: phiên bản đã duyệt không sửa, không thêm bớt tệp.
// - Bản hiện hành rõ ràng: bản thiết kế hoặc điều chỉnh ĐÃ DUYỆT mới nhất. Bản điều chỉnh chưa duyệt KHÔNG thành bản hiện hành.
// - Ghi nhận duyệt phải có tên người (đơn vị) duyệt và số văn bản duyệt; người lập bản điều chỉnh, hoàn công không tự ghi nhận
//   (PL-07: không để cán bộ thi công tự hợp thức hóa thay đổi thiết kế; IAM-02).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { historyOf, projectOr404, ReasonInput, userNames, zOptionalText, zText } from '../fieldwork/fieldwork-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { DRAWING_ATTACHMENT } from './completion-queries.js';
import { drawingConfig, drawingRecipients, recordRevisionNotices, USE_STATUS_LABELS } from './drawing-tracking.js';
import { canAddRevision, currentRevisions, DRAWING_KINDS, drawingUseStatus, selfApprovalBlocked } from './records-calc.js';

const DrawingInput = z.object({ soHieu: zText(100, 'Phải ghi số hiệu bản vẽ.'), ten: zText(300, 'Phải ghi tên bản vẽ.'), boMon: zOptionalText(100), hangMucId: zUuid.nullable().optional() });
const RevisionInput = z.object({ kyHieu: zText(50, 'Phải ghi ký hiệu phiên bản.'), loai: z.enum(DRAWING_KINDS), noiDungThayDoi: zOptionalText(2000) });
const RevisionUpdate = RevisionInput.omit({ loai: true });
const ApproveInput = z.object({ nguoiDuyet: zText(300, 'Phải ghi người hoặc đơn vị duyệt.'), vanBanDuyet: zText(300, 'Phải ghi số, ký hiệu văn bản duyệt.'), ngayDuyet: zDate });

async function drawingOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.drawing.findUnique({ where: { id }, include: { revisions: { orderBy: { seq: 'asc' } } } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy bản vẽ.');
  return row;
}
type DrawingRow = Awaited<ReturnType<typeof drawingOr404>>;
type RevisionRow = DrawingRow['revisions'][number];

async function revisionOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.drawingRevision.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy phiên bản bản vẽ.');
  return row;
}

@Controller()
export class DrawingsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/ban-ve')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const rows = await scoped.drawing.findMany({ where: { projectId }, include: { revisions: { orderBy: { seq: 'asc' } } }, orderBy: { number: 'asc' }, take: 5000 });
    return rows.map(headerView);
  }

  @Get('ban-ve/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    return this.view(scoped, me, await drawingOr404(scoped, id));
  }

  @Post('du-an/:projectId/ban-ve')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'BAN_VE_SUA', projectId);
    const input = parseInput(DrawingInput, body);
    await this.assertInput(scoped, projectId, input, null);
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.drawing.create({ data: { projectId, number: input.soHieu, title: input.ten, discipline: input.boMon || null, wbsNodeId: input.hangMucId ?? null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'Drawing', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: row });
      return row;
    });
    return this.view(scoped, me, await drawingOr404(scoped, created.id));
  }

  /** Sửa số hiệu, tên, bộ môn, hạng mục của bản vẽ (không đụng tới các phiên bản). */
  @Put('ban-ve/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await drawingOr404(scoped, id);
    requirePermission(me, 'BAN_VE_SUA', row.projectId);
    const input = parseInput(DrawingInput, body);
    await this.assertInput(scoped, row.projectId, input, id);
    await scoped.$transaction(async (tx) => {
      const saved = await tx.drawing.update({ where: { id }, data: { number: input.soHieu, title: input.ten, discipline: input.boMon || null, wbsNodeId: input.hangMucId ?? null } });
      await writeAudit(tx, { entityType: 'Drawing', entityId: id, action: 'SUA', projectId: row.projectId, userId: me.userId, before: { number: row.number, title: row.title, discipline: row.discipline, wbsNodeId: row.wbsNodeId }, after: saved });
    });
    return this.view(scoped, me, await drawingOr404(scoped, id));
  }

  /** Thêm phiên bản (nháp). Bản điều chỉnh chỉ thêm được khi đã có bản thiết kế được duyệt. */
  @Post('ban-ve/:id/phien-ban')
  async addRevision(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const drawing = await drawingOr404(scoped, id);
    requirePermission(me, 'BAN_VE_SUA', drawing.projectId);
    const input = parseInput(RevisionInput, body);
    if (!canAddRevision(input.loai, drawing.revisions)) throw new ConflictException('Bản vẽ chưa có bản thiết kế được duyệt nên chưa lập bản điều chỉnh được.');
    if (drawing.revisions.some((r) => r.status !== 'HUY' && r.kind === input.loai && r.label.toLowerCase() === input.kyHieu.toLowerCase())) throw new ConflictException(`Ký hiệu phiên bản "${input.kyHieu}" đã có ở bản vẽ này.`);
    await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Drawing" WHERE id = ${id}::uuid FOR UPDATE`;
      const seq = ((await tx.drawingRevision.aggregate({ where: { drawingId: id }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const row = await tx.drawingRevision.create({ data: { projectId: drawing.projectId, drawingId: id, seq, label: input.kyHieu, kind: input.loai, changeNote: input.noiDungThayDoi || null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'Drawing', entityId: id, action: 'THEM_PHIEN_BAN', projectId: drawing.projectId, userId: me.userId, after: { phienBanId: row.id, ghiChu: `${input.loai} ${input.kyHieu}` } });
    });
    return this.view(scoped, me, await drawingOr404(scoped, id));
  }

  /** Sửa ký hiệu, nội dung thay đổi của phiên bản còn nháp (người lập). Bản đã duyệt giữ nguyên. */
  @Put('ban-ve/phien-ban/:id')
  async updateRevision(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await revisionOr404(scoped, id);
    requirePermission(me, 'BAN_VE_SUA', row.projectId);
    if (row.status !== 'NHAP') throw new ConflictException('Phiên bản đã duyệt hoặc đã hủy thì giữ nguyên, không sửa được. Hãy lập phiên bản mới.');
    if (row.createdById !== me.userId) throw new ForbiddenException('Chỉ người lập phiên bản mới sửa được.');
    const input = parseInput(RevisionUpdate, body);
    await scoped.$transaction(async (tx) => {
      await tx.drawingRevision.update({ where: { id }, data: { label: input.kyHieu, changeNote: input.noiDungThayDoi || null } });
      await writeAudit(tx, { entityType: 'Drawing', entityId: row.drawingId, action: 'SUA_PHIEN_BAN', projectId: row.projectId, userId: me.userId, before: { label: row.label, changeNote: row.changeNote }, after: { phienBanId: id, ghiChu: input.kyHieu } });
    });
    return this.view(scoped, me, await drawingOr404(scoped, row.drawingId));
  }

  /**
   * Ghi nhận phiên bản đã được duyệt theo văn bản duyệt: phải có tệp bản vẽ, tên người (đơn vị) duyệt, số văn bản và ngày duyệt.
   * Từ lúc này phiên bản thành bản hiện hành (nếu là bản đã duyệt mới nhất) và không sửa được nữa.
   */
  @Post('ban-ve/phien-ban/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await revisionOr404(scoped, id);
    requirePermission(me, 'BAN_VE_DUYET', row.projectId);
    if (row.status !== 'NHAP') throw new ConflictException('Chỉ ghi nhận duyệt được phiên bản còn nháp.');
    if (selfApprovalBlocked(row.kind, row.createdById, me.userId)) throw new ForbiddenException('Người lập bản điều chỉnh, bản hoàn công không tự ghi nhận duyệt cho bản của mình (PL-07, IAM-02). Cần người khác có quyền ghi nhận.');
    const input = parseInput(ApproveInput, body);
    if ((await scoped.attachment.count({ where: { entityType: DRAWING_ATTACHMENT, entityId: id } })) === 0) throw new BadRequestException('Phải đính kèm tệp bản vẽ trước khi ghi nhận duyệt.');
    // M28-5 (docs/61 mục 4.6): duyệt phiên bản làm bản đã duyệt trước đó thành BI_THAY_THE (suy ra) thì báo người theo dõi và ghi dòng chờ xác nhận.
    const siblings = await scoped.drawingRevision.findMany({ where: { drawingId: row.drawingId }, select: { id: true, seq: true, kind: true, status: true, label: true } });
    const before = drawingUseStatus(siblings);
    const after = drawingUseStatus(siblings.map((r) => (r.id === id ? { ...r, status: 'DA_DUYET' as const } : r)));
    const replaced = siblings.filter((r) => r.id !== id && ['DANG_THI_CONG', 'HOAN_CONG'].includes(before.get(r.id)?.trangThai ?? '') && after.get(r.id)?.trangThai === 'BI_THAY_THE');
    const drawing = await scoped.drawing.findUniqueOrThrow({ where: { id: row.drawingId }, select: { id: true, projectId: true, number: true, wbsNodeId: true } });
    const config = await drawingConfig(this.prisma);
    const recipientIds = replaced.length ? await drawingRecipients(this.prisma, drawing, config) : [];
    await scoped.$transaction(async (tx) => {
      const changed = await tx.drawingRevision.updateMany({ where: { id, status: 'NHAP' }, data: { status: 'DA_DUYET', approverName: input.nguoiDuyet, approvalRef: input.vanBanDuyet, approvedDate: input.ngayDuyet, recordedById: me.userId, recordedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Phiên bản vừa được người khác thay đổi. Hãy tải lại.');
      if (replaced.length) await recordRevisionNotices(tx as never, { projectId: row.projectId, drawing, revision: { id, label: row.label }, replacedLabels: replaced.map((r) => r.label), recipientIds, actorId: me.userId, config, at: new Date() });
      await writeAudit(tx, { entityType: 'Drawing', entityId: row.drawingId, action: 'DUYET_PHIEN_BAN', projectId: row.projectId, userId: me.userId, after: { phienBanId: id, ghiChu: `${row.label}: ${input.nguoiDuyet}, ${input.vanBanDuyet}` } });
    });
    return this.view(scoped, me, await drawingOr404(scoped, row.drawingId));
  }

  /** Hủy phiên bản: bản nháp do người lập hủy; bản đã duyệt ghi nhầm do người có quyền ghi nhận duyệt hủy. Phải ghi lý do; bản ghi và tệp vẫn giữ. */
  @Post('ban-ve/phien-ban/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await revisionOr404(scoped, id);
    if (row.status === 'HUY') throw new ConflictException('Phiên bản đã hủy rồi.');
    if (row.status === 'DA_DUYET') requirePermission(me, 'BAN_VE_DUYET', row.projectId);
    else {
      requirePermission(me, 'BAN_VE_SUA', row.projectId);
      if (row.createdById !== me.userId) throw new ForbiddenException('Chỉ người lập phiên bản mới hủy được bản nháp.');
    }
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      const changed = await tx.drawingRevision.updateMany({ where: { id, status: row.status }, data: { status: 'HUY', cancelReason: lyDo } });
      if (changed.count !== 1) throw new ConflictException('Phiên bản vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'Drawing', entityId: row.drawingId, action: 'HUY_PHIEN_BAN', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { phienBanId: id, ghiChu: `${row.label}: ${lyDo}` } });
    });
    return this.view(scoped, me, await drawingOr404(scoped, row.drawingId));
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async assertInput(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof DrawingInput>, selfId: string | null): Promise<void> {
    if (input.hangMucId && !(await scoped.wbsNode.findFirst({ where: { id: input.hangMucId, projectId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy hạng mục trong dự án.');
    const clash = await scoped.drawing.findFirst({ where: { projectId, number: input.soHieu, ...(selfId ? { id: { not: selfId } } : {}) }, select: { id: true } });
    if (clash) throw new ConflictException(`Số hiệu bản vẽ "${input.soHieu}" đã có trong dự án.`);
  }

  private async view(scoped: ScopedPrisma, me: UserContext, row: DrawingRow) {
    const names = await userNames(this.prisma, [row.createdById, ...row.revisions.flatMap((r) => [r.createdById, r.recordedById])]);
    const name = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    const files = await scoped.attachment.groupBy({ by: ['entityId'], where: { entityType: DRAWING_ATTACHMENT, entityId: { in: row.revisions.map((r) => r.id) } }, _count: { _all: true } });
    const fileCount = new Map(files.map((f) => [f.entityId, f._count._all]));
    const current = currentRevisions(row.revisions);
    const useStatus = drawingUseStatus(row.revisions);
    const byId = new Map(row.revisions.map((r) => [r.id, r]));
    return {
      ...headerView(row),
      nguoiLap: name(row.createdById),
      phienBan: row.revisions.map((r) => ({
        ...revisionView(r),
        nguoiLap: name(r.createdById), nguoiGhiNhanDuyet: name(r.recordedById), ghiNhanLuc: r.recordedAt, soTep: fileCount.get(r.id) ?? 0,
        laBanHienHanh: current.thiCong?.id === r.id, laBanHoanCongHienHanh: current.hoanCong?.id === r.id,
        // M28-5: trạng thái sử dụng SUY RA (không lưu cột) và phiên bản thay thế khi bị thay.
        trangThaiSuDung: useStatus.get(r.id)!.trangThai, nhanTrangThaiSuDung: USE_STATUS_LABELS[useStatus.get(r.id)!.trangThai],
        thayBoi: useStatus.get(r.id)!.thayBoiId ? { id: useStatus.get(r.id)!.thayBoiId, kyHieu: byId.get(useStatus.get(r.id)!.thayBoiId!)?.label ?? null, ngayDuyet: byId.get(useStatus.get(r.id)!.thayBoiId!)?.approvedDate ?? null } : null,
        // Người đang xem có bị cấm tự ghi nhận duyệt bản này không — để màn hình báo trước, máy chủ vẫn kiểm tra lại khi ghi nhận.
        nguoiLapKhongTuDuyet: r.status === 'NHAP' && selfApprovalBlocked(r.kind, r.createdById, me.userId),
      })),
      lichSu: await historyOf(scoped, this.prisma, 'Drawing', row.id),
    };
  }
}

function revisionView(r: RevisionRow) {
  return {
    id: r.id, thuTu: r.seq, kyHieu: r.label, loai: r.kind, trangThai: r.status, noiDungThayDoi: r.changeNote,
    nguoiDuyet: r.approverName, vanBanDuyet: r.approvalRef, ngayDuyet: r.approvedDate, lyDoHuy: r.cancelReason, nguoiLapId: r.createdById, lapLuc: r.createdAt,
  };
}

function headerView(row: DrawingRow) {
  const current = currentRevisions(row.revisions);
  return {
    id: row.id, projectId: row.projectId, soHieu: row.number, ten: row.title, boMon: row.discipline, hangMucId: row.wbsNodeId,
    soPhienBan: row.revisions.filter((r) => r.status !== 'HUY').length,
    // Bản hiện hành để thi công: bản thiết kế hoặc điều chỉnh ĐÃ DUYỆT mới nhất (PL-07). Chưa có bản nào được duyệt thì trống.
    banHienHanh: current.thiCong ? revisionView(current.thiCong) : null,
    banHoanCong: current.hoanCong ? revisionView(current.hoanCong) : null,
    // Có bản đang chờ ghi nhận duyệt — chưa được dùng làm bản hiện hành.
    soBanChoDuyet: row.revisions.filter((r) => r.status === 'NHAP').length,
  };
}
