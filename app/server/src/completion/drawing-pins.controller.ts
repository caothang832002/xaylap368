// docs/70: ghim tồn tại hiện trường hoặc hỏi đáp kỹ thuật lên phiên bản bản vẽ (PDF, ảnh).
// Tọa độ là phần vạn của khung xem. Ảnh đính kèm dùng tệp chung, đối tượng DrawingPin.
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';

const KINDS = ['TON_TAI', 'HOI_DAP'] as const;
const STATUSES = ['MO', 'DANG_XU_LY', 'DONG', 'HUY'] as const;
const zBp = z.number().int().min(0).max(10_000);

const CreateInput = z.object({
  loai: z.enum(KINDS),
  tonTaiId: zUuid.nullable().optional(),
  hoiDapId: zUuid.nullable().optional(),
  xPhanVan: zBp,
  yPhanVan: zBp,
  trang: z.number().int().min(1).max(500).optional(),
  tieuDe: z.string().trim().max(300).optional(),
  ghiChu: z.string().trim().max(2000).nullable().optional(),
  nguoiXuLyId: zUuid.nullable().optional(),
});

const UpdateInput = z.object({
  trangThai: z.enum(STATUSES).optional(),
  nguoiXuLyId: zUuid.nullable().optional(),
  ghiChu: z.string().trim().max(2000).nullable().optional(),
  tieuDe: z.string().trim().min(1).max(300).optional(),
});

function canPin(me: UserContext, projectId: string): boolean {
  return can(me, 'BAN_VE_SUA', projectId) || can(me, 'TON_TAI_MO', projectId) || can(me, 'DE_TRINH_LAP', projectId);
}

@Controller()
export class DrawingPinsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('ban-ve/phien-ban/:revisionId/ghim')
  async list(@CurrentUser() me: UserContext, @Param('revisionId') revisionId: string, @Query('trangThai') status?: string, @Query('loai') kind?: string, @Query('nguoiXuLyId') assigneeId?: string) {
    const scoped = this.prisma.forUser(me);
    const revision = await this.revisionOr404(scoped, revisionId);
    const rows = await scoped.drawingPin.findMany({
      where: {
        revisionId: revision.id,
        ...(STATUSES.includes(status as (typeof STATUSES)[number]) ? { status: status as (typeof STATUSES)[number] } : {}),
        ...(KINDS.includes(kind as (typeof KINDS)[number]) ? { kind: kind as (typeof KINDS)[number] } : {}),
        ...(assigneeId && zUuid.safeParse(assigneeId).success ? { assigneeUserId: assigneeId } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: 1000,
    });
    return this.withCounts(scoped, rows);
  }

  @Post('ban-ve/phien-ban/:revisionId/ghim')
  async create(@CurrentUser() me: UserContext, @Param('revisionId') revisionId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const revision = await this.revisionOr404(scoped, revisionId);
    if (!canPin(me, revision.projectId)) throw new ForbiddenException('Bạn không có quyền ghim lên bản vẽ của dự án này.');
    const input = parseInput(CreateInput, body);
    const target = await this.targetOf(scoped, revision.projectId, input.loai, input.tonTaiId ?? null, input.hoiDapId ?? null);
    if (input.nguoiXuLyId) await this.assigneeOr400(input.nguoiXuLyId);
    const created = await scoped.drawingPin.create({
      data: {
        projectId: revision.projectId,
        drawingId: revision.drawingId,
        revisionId: revision.id,
        xBp: input.xPhanVan,
        yBp: input.yPhanVan,
        page: input.trang ?? 1,
        kind: input.loai,
        siteIssueId: input.loai === 'TON_TAI' ? target.id : null,
        rfiId: input.loai === 'HOI_DAP' ? target.id : null,
        title: input.tieuDe?.trim() || target.title,
        note: input.ghiChu || null,
        assigneeUserId: input.nguoiXuLyId ?? null,
        createdById: me.userId,
      },
    });
    await writeAudit(this.prisma, { entityType: 'DrawingPin', entityId: created.id, action: 'TAO', projectId: revision.projectId, userId: me.userId, after: { loai: input.loai, doiTuongId: target.id, trang: created.page } });
    const [view] = await this.withCounts(scoped, [created]);
    return view;
  }

  @Put('ghim-ban-ve/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const pin = await this.pinOr404(scoped, id);
    const allowed = canPin(me, pin.projectId) || pin.assigneeUserId === me.userId || pin.createdById === me.userId;
    if (!allowed) throw new ForbiddenException('Bạn không có quyền sửa ghim này.');
    const input = parseInput(UpdateInput, body);
    if (input.nguoiXuLyId) await this.assigneeOr400(input.nguoiXuLyId);
    const saved = await scoped.drawingPin.update({
      where: { id: pin.id },
      data: {
        ...(input.trangThai ? { status: input.trangThai } : {}),
        ...(input.tieuDe ? { title: input.tieuDe } : {}),
        ...(input.ghiChu !== undefined ? { note: input.ghiChu || null } : {}),
        ...(input.nguoiXuLyId !== undefined ? { assigneeUserId: input.nguoiXuLyId } : {}),
      },
    });
    await writeAudit(this.prisma, { entityType: 'DrawingPin', entityId: pin.id, action: 'SUA', projectId: pin.projectId, userId: me.userId, before: { trangThai: pin.status }, after: { trangThai: saved.status, nguoiXuLyId: saved.assigneeUserId } });
    const [view] = await this.withCounts(scoped, [saved]);
    return view;
  }

  private async revisionOr404(scoped: ScopedPrisma, id: string) {
    const revision = zUuid.safeParse(id).success ? await scoped.drawingRevision.findUnique({ where: { id }, select: { id: true, projectId: true, drawingId: true } }) : null;
    if (!revision) throw new NotFoundException('Không tìm thấy phiên bản bản vẽ.');
    return revision;
  }

  private async pinOr404(scoped: ScopedPrisma, id: string) {
    const pin = zUuid.safeParse(id).success ? await scoped.drawingPin.findUnique({ where: { id } }) : null;
    if (!pin) throw new NotFoundException('Không tìm thấy ghim.');
    return pin;
  }

  private async targetOf(scoped: ScopedPrisma, projectId: string, kind: (typeof KINDS)[number], issueId: string | null, rfiId: string | null): Promise<{ id: string; title: string }> {
    if (kind === 'TON_TAI') {
      if (!issueId) throw new BadRequestException('Ghim tồn tại thì phải chọn một tồn tại của dự án.');
      const issue = await scoped.siteIssue.findFirst({ where: { id: issueId, projectId }, select: { id: true, number: true, title: true } });
      if (!issue) throw new NotFoundException('Không tìm thấy tồn tại trong dự án này.');
      return { id: issue.id, title: `${issue.number} ${issue.title}` };
    }
    if (!rfiId) throw new BadRequestException('Ghim hỏi đáp thì phải chọn một phiếu hỏi đáp của dự án.');
    const rfi = await scoped.rfi.findFirst({ where: { id: rfiId, projectId }, select: { id: true, number: true, subject: true } });
    if (!rfi) throw new NotFoundException('Không tìm thấy phiếu hỏi đáp trong dự án này.');
    return { id: rfi.id, title: `${rfi.number} ${rfi.subject}` };
  }

  private async assigneeOr400(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { active: true, external: true } });
    if (!user || !user.active || user.external) throw new BadRequestException('Người xử lý phải là tài khoản nội bộ đang dùng.');
  }

  private async withCounts(scoped: ScopedPrisma, rows: { id: string; projectId: string; drawingId: string; revisionId: string; xBp: number; yBp: number; page: number; kind: string; siteIssueId: string | null; rfiId: string | null; status: string; assigneeUserId: string | null; title: string; note: string | null; createdById: string | null; createdAt: Date }[]) {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const files = await scoped.attachment.findMany({ where: { entityType: 'DrawingPin', entityId: { in: ids } }, select: { entityId: true } });
    const count = new Map<string, number>();
    for (const file of files) count.set(file.entityId, (count.get(file.entityId) ?? 0) + 1);
    const userIds = rows.flatMap((row) => [row.assigneeUserId, row.createdById].filter((id): id is string => Boolean(id)));
    const users = userIds.length ? await this.prisma.user.findMany({ where: { id: { in: [...new Set(userIds)] } }, select: { id: true, fullName: true } }) : [];
    const names = new Map(users.map((user) => [user.id, user.fullName]));
    return rows.map((row) => ({
      id: row.id,
      duAnId: row.projectId,
      banVeId: row.drawingId,
      phienBanId: row.revisionId,
      xPhanVan: row.xBp,
      yPhanVan: row.yBp,
      trang: row.page,
      loai: row.kind,
      tonTaiId: row.siteIssueId,
      hoiDapId: row.rfiId,
      trangThai: row.status,
      tieuDe: row.title,
      ghiChu: row.note,
      nguoiXuLyId: row.assigneeUserId,
      nguoiXuLy: row.assigneeUserId ? (names.get(row.assigneeUserId) ?? null) : null,
      nguoiTao: row.createdById ? (names.get(row.createdById) ?? null) : null,
      soAnh: count.get(row.id) ?? 0,
      taoLuc: row.createdAt,
    }));
  }
}
