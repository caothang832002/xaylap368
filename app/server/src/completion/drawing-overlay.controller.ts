// SX-8 (docs/73): so sánh chồng lớp hai phiên bản bản vẽ PDF (tô chỗ khác theo lớp chữ) và ghi chú, đánh dấu trên bản vẽ.
// Không sửa tệp PDF (PL-07: bản đã duyệt giữ nguyên). Không vẽ trang, không dùng canvas. Quyền đánh dấu dùng lại quyền ghim bản vẽ.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { DRAWING_ATTACHMENT } from './completion-queries.js';
import { extractPdfTextBoxes } from './drawing-pdf-text.js';
import { comparisonNote, compareDrawingPages, markupRejection, type MarkupKind } from './drawing-overlay.js';

const KINDS = ['GHI_CHU', 'KHUNG', 'TO', 'MUI_TEN'] as const;
const COLORS = ['DO', 'VANG', 'XANH', 'XANH_DAM'] as const;
const zBp = z.number().int().min(0).max(10_000);

const CreateInput = z.object({
  loai: z.enum(KINDS),
  mau: z.enum(COLORS).optional(),
  trang: z.number().int().min(1).max(500).optional(),
  xPhanVan: zBp,
  yPhanVan: zBp,
  rongPhanVan: zBp.optional(),
  caoPhanVan: zBp.optional(),
  x2PhanVan: zBp.optional(),
  y2PhanVan: zBp.optional(),
  noiDung: z.string().trim().max(2000).optional(),
});

function canMark(me: UserContext, projectId: string): boolean {
  return can(me, 'BAN_VE_SUA', projectId) || can(me, 'TON_TAI_MO', projectId) || can(me, 'DE_TRINH_LAP', projectId);
}

type MarkupRow = {
  id: string;
  projectId: string;
  drawingId: string;
  revisionId: string;
  page: number;
  kind: string;
  color: string;
  xBp: number;
  yBp: number;
  wBp: number;
  hBp: number;
  x2Bp: number | null;
  y2Bp: number | null;
  text: string | null;
  createdById: string | null;
  createdAt: Date;
};

@Controller()
export class DrawingOverlayController {
  constructor(private readonly prisma: PrismaService) {}

  /** So lớp chữ của tệp PDF đầu tiên trên mỗi phiên bản. Tệp gốc không đổi. */
  @Get('ban-ve/:id/so-sanh-pdf')
  async compare(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('phienA') phienA?: string, @Query('phienB') phienB?: string) {
    const scoped = this.prisma.forUser(me);
    const drawing = await this.drawingOr404(scoped, id);
    const ids = parseInput(z.object({ phienA: zUuid, phienB: zUuid }), { phienA, phienB });
    if (ids.phienA === ids.phienB) throw new BadRequestException('Hãy chọn hai phiên bản khác nhau.');
    const revA = drawing.revisions.find((row) => row.id === ids.phienA);
    const revB = drawing.revisions.find((row) => row.id === ids.phienB);
    if (!revA || !revB) throw new NotFoundException('Phiên bản không thuộc bản vẽ này.');
    const fileA = await this.firstPdf(scoped, revA.id);
    const fileB = await this.firstPdf(scoped, revB.id);
    if (!fileA || !fileB) throw new BadRequestException('Mỗi phiên bản cần một tệp PDF để so sánh chồng lớp. DWG chỉ tải về, không so sánh được.');
    const bytesA = await this.readVerified(fileA);
    const bytesB = await this.readVerified(fileB);
    let diff;
    try {
      diff = compareDrawingPages(await extractPdfTextBoxes(bytesA), await extractPdfTextBoxes(bytesB));
    } catch {
      throw new BadRequestException('Không đọc được lớp chữ của tệp PDF. Tệp gốc không bị sửa.');
    }
    return {
      banVeId: drawing.id,
      phienA: { id: revA.id, kyHieu: revA.label, tepId: fileA.id, tenTep: fileA.fileName },
      phienB: { id: revB.id, kyHieu: revB.label, tepId: fileB.id, tenTep: fileB.fileName },
      coLopChu: diff.hasText,
      khacKichThuoc: diff.sizeDiffers,
      ghiChu: comparisonNote(diff),
      tomTat: { them: diff.added, mat: diff.removed, doi: diff.moved, soTrangA: diff.pageCountA, soTrangB: diff.pageCountB },
      trang: diff.pages.map((page) => ({
        soTrang: page.page,
        rong: page.widthPt,
        cao: page.heightPt,
        khacKichThuoc: page.sizeDiffers,
        vung: page.regions.map((region) => ({
          loai: region.kind,
          chu: region.text,
          xPhanVan: region.xBp,
          yPhanVan: region.yBp,
          rongPhanVan: region.wBp,
          caoPhanVan: region.hBp,
          tuXPhanVan: region.fromXBp,
          tuYPhanVan: region.fromYBp,
        })),
      })),
    };
  }

  @Get('ban-ve/phien-ban/:revisionId/danh-dau')
  async list(@CurrentUser() me: UserContext, @Param('revisionId') revisionId: string, @Query('trang') page?: string) {
    const scoped = this.prisma.forUser(me);
    const revision = await this.revisionOr404(scoped, revisionId);
    const pageNo = page ? Number(page) : null;
    const rows = await scoped.drawingMarkup.findMany({
      where: { revisionId: revision.id, ...(pageNo && Number.isInteger(pageNo) && pageNo >= 1 ? { page: pageNo } : {}) },
      orderBy: { createdAt: 'asc' },
      take: 1000,
    });
    return this.withNames(me, rows);
  }

  @Post('ban-ve/phien-ban/:revisionId/danh-dau')
  async create(@CurrentUser() me: UserContext, @Param('revisionId') revisionId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const revision = await this.revisionOr404(scoped, revisionId);
    if (!canMark(me, revision.projectId)) throw new ForbiddenException('Bạn không có quyền ghi chú hay đánh dấu trên bản vẽ của dự án này.');
    const input = parseInput(CreateInput, body);
    const draft = {
      kind: input.loai,
      xBp: input.xPhanVan,
      yBp: input.yPhanVan,
      wBp: input.loai === 'GHI_CHU' || input.loai === 'MUI_TEN' ? 0 : (input.rongPhanVan ?? 0),
      hBp: input.loai === 'GHI_CHU' || input.loai === 'MUI_TEN' ? 0 : (input.caoPhanVan ?? 0),
      x2Bp: input.loai === 'MUI_TEN' ? (input.x2PhanVan ?? null) : null,
      y2Bp: input.loai === 'MUI_TEN' ? (input.y2PhanVan ?? null) : null,
      text: input.loai === 'GHI_CHU' ? (input.noiDung ?? null) : null,
    };
    const reason = markupRejection(draft);
    if (reason) throw new BadRequestException(reason);
    const created = await scoped.drawingMarkup.create({
      data: {
        projectId: revision.projectId,
        drawingId: revision.drawingId,
        revisionId: revision.id,
        page: input.trang ?? 1,
        kind: draft.kind,
        color: input.mau ?? 'VANG',
        xBp: draft.xBp,
        yBp: draft.yBp,
        wBp: draft.wBp,
        hBp: draft.hBp,
        x2Bp: draft.x2Bp,
        y2Bp: draft.y2Bp,
        text: draft.text,
        createdById: me.userId,
      },
    });
    await writeAudit(this.prisma, {
      entityType: 'DrawingMarkup',
      entityId: created.id,
      action: 'TAO',
      projectId: revision.projectId,
      userId: me.userId,
      after: { loai: draft.kind, phienBanId: revision.id, trang: created.page },
    });
    const [view] = await this.withNames(me, [created]);
    return view;
  }

  @Delete('danh-dau-ban-ve/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await this.markupOr404(scoped, id);
    if (row.createdById !== me.userId && !can(me, 'BAN_VE_DUYET', row.projectId)) throw new ForbiddenException('Chỉ người tạo hoặc người ghi nhận duyệt bản vẽ mới xóa đánh dấu này.');
    await scoped.drawingMarkup.delete({ where: { id: row.id } });
    await writeAudit(this.prisma, {
      entityType: 'DrawingMarkup',
      entityId: row.id,
      action: 'XOA',
      projectId: row.projectId,
      userId: me.userId,
      before: { loai: row.kind, phienBanId: row.revisionId, trang: row.page },
    });
    return { daXoa: true };
  }

  private async drawingOr404(scoped: ScopedPrisma, id: string) {
    const row = zUuid.safeParse(id).success ? await scoped.drawing.findUnique({ where: { id }, include: { revisions: { orderBy: { seq: 'asc' } } } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy bản vẽ.');
    return row;
  }

  private async revisionOr404(scoped: ScopedPrisma, id: string) {
    const revision = zUuid.safeParse(id).success ? await scoped.drawingRevision.findUnique({ where: { id }, select: { id: true, projectId: true, drawingId: true, label: true } }) : null;
    if (!revision) throw new NotFoundException('Không tìm thấy phiên bản bản vẽ.');
    return revision;
  }

  private async markupOr404(scoped: ScopedPrisma, id: string) {
    const row = zUuid.safeParse(id).success ? await scoped.drawingMarkup.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy đánh dấu.');
    return row;
  }

  private async firstPdf(scoped: ScopedPrisma, revisionId: string) {
    const rows = await scoped.attachment.findMany({ where: { entityType: DRAWING_ATTACHMENT, entityId: revisionId }, orderBy: { createdAt: 'asc' }, take: 20 });
    return rows.find((row) => row.mimeType.toLowerCase().startsWith('application/pdf')) ?? null;
  }

  private async readVerified(file: { sha256: string; storageKey: string }): Promise<Buffer> {
    let content: Buffer;
    try {
      content = await readFile(join(uploadDir(), file.storageKey));
    } catch {
      throw new NotFoundException('Không tìm thấy nội dung tệp trong kho lưu trữ.');
    }
    if (createHash('sha256').update(content).digest('hex') !== file.sha256) throw new BadRequestException('Tệp đã bị thay đổi so với lúc tải lên (mã băm không khớp).');
    return content;
  }

  private async withNames(me: UserContext, rows: MarkupRow[]) {
    const userIds = rows.map((row) => row.createdById).filter((id): id is string => Boolean(id));
    const users = userIds.length ? await this.prisma.user.findMany({ where: { id: { in: [...new Set(userIds)] } }, select: { id: true, fullName: true } }) : [];
    const names = new Map(users.map((user) => [user.id, user.fullName]));
    return rows.map((row) => ({
      id: row.id,
      duAnId: row.projectId,
      banVeId: row.drawingId,
      phienBanId: row.revisionId,
      trang: row.page,
      loai: row.kind as MarkupKind,
      mau: row.color,
      xPhanVan: row.xBp,
      yPhanVan: row.yBp,
      rongPhanVan: row.wBp,
      caoPhanVan: row.hBp,
      x2PhanVan: row.x2Bp,
      y2PhanVan: row.y2Bp,
      noiDung: row.text,
      nguoiTaoId: row.createdById,
      nguoiTao: row.createdById ? (names.get(row.createdById) ?? null) : null,
      taoLuc: row.createdAt,
      xoaDuoc: row.createdById === me.userId || can(me, 'BAN_VE_DUYET', row.projectId),
    }));
  }
}
