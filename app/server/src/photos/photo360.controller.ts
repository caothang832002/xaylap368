// docs/71: ảnh 360 equirectangular đặt tay lên phiên bản bản vẽ, xem và so cùng một điểm qua các ngày.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { detectContent } from '../doc-store/file-check.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { imageSize, ratioNote, spotKeyOf } from './equirect.js';

const MAX_BYTES = 30 * 1024 * 1024;

function view(row: { id: string; projectId: string; drawingId: string; revisionId: string; xBp: number; yBp: number; spotKey: string; capturedOn: Date; fileName: string; byteSize: number; width: number | null; height: number | null; ratioNote: string | null; note: string | null; createdAt: Date }) {
  return {
    id: row.id,
    duAnId: row.projectId,
    banVeId: row.drawingId,
    phienBanId: row.revisionId,
    xPhanVan: row.xBp,
    yPhanVan: row.yBp,
    diem: row.spotKey,
    ngay: row.capturedOn,
    tep: row.fileName,
    kichThuoc: row.byteSize,
    rong: row.width,
    cao: row.height,
    canhBaoTyLe: row.ratioNote,
    ghiChu: row.note,
    luc: row.createdAt,
  };
}

@Controller()
export class Photo360Controller {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/anh-360')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('phienBanId') revisionId?: string, @Query('diem') spot?: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const rows = await scoped.sitePhoto360.findMany({
      where: {
        projectId,
        ...(revisionId && zUuid.safeParse(revisionId).success ? { revisionId } : {}),
        ...(spot?.trim() ? { spotKey: spotKeyOf(spot) } : {}),
      },
      orderBy: [{ spotKey: 'asc' }, { capturedOn: 'asc' }],
      take: 500,
    });
    const groups = new Map<string, ReturnType<typeof view>[]>();
    for (const row of rows) {
      const item = view(row);
      const list = groups.get(row.spotKey) ?? [];
      list.push(item);
      groups.set(row.spotKey, list);
    }
    return { anh: rows.map(view), diem: [...groups.entries()].map(([ten, anh]) => ({ ten, anh })) };
  }

  @Post('ban-ve/phien-ban/:revisionId/anh-360')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async upload(
    @CurrentUser() me: UserContext,
    @Param('revisionId') revisionId: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @Body() body: Record<string, string>,
  ) {
    const scoped = this.prisma.forUser(me);
    const revision = await this.revisionOr404(scoped, revisionId);
    if (!can(me, 'BAN_VE_SUA', revision.projectId)) throw new ForbiddenException('Bạn không có quyền đặt ảnh 360 trên bản vẽ của dự án này.');
    if (!file?.buffer?.length) throw new BadRequestException('Chưa gửi ảnh (trường "tep").');
    const kind = detectContent(file.buffer);
    if (kind !== 'JPEG' && kind !== 'PNG') throw new BadRequestException('Ảnh 360 phải là JPEG hoặc PNG equirectangular.');
    const input = parseInput(
      z.object({
        diem: z.string().trim().min(1, 'Cần tên điểm chụp.').max(80),
        xPhanVan: z.coerce.number().int().min(0).max(10_000),
        yPhanVan: z.coerce.number().int().min(0).max(10_000),
        ngay: zDate,
        ghiChu: z.string().trim().max(500).optional(),
      }),
      body,
    );
    const size = imageSize(file.buffer);
    const note = ratioNote(size?.width ?? null, size?.height ?? null);
    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);
    const saved = await scoped.sitePhoto360.create({
      data: {
        projectId: revision.projectId,
        drawingId: revision.drawingId,
        revisionId: revision.id,
        xBp: input.xPhanVan,
        yBp: input.yPhanVan,
        spotKey: spotKeyOf(input.diem),
        capturedOn: input.ngay,
        fileName: (file.originalname || 'anh-360.jpg').slice(0, 200),
        storageKey,
        sha256: hash,
        byteSize: file.buffer.length,
        width: size?.width ?? null,
        height: size?.height ?? null,
        ratioNote: note,
        note: input.ghiChu || null,
        createdById: me.userId,
      },
    });
    await writeAudit(this.prisma, { entityType: 'SitePhoto360', entityId: saved.id, action: 'TAI', projectId: revision.projectId, userId: me.userId, after: { diem: saved.spotKey, ngay: input.ngay, canhBaoTyLe: note } });
    return view(saved);
  }

  @Get('anh-360/:id/tep')
  async file(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await this.photoOr404(scoped, id);
    const bytes = await readFile(join(uploadDir(), row.storageKey));
    const type = detectContent(bytes) === 'PNG' ? 'image/png' : 'image/jpeg';
    return new StreamableFile(bytes, { type, disposition: 'inline; filename="anh-360.jpg"' });
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async revisionOr404(scoped: ScopedPrisma, id: string) {
    const revision = zUuid.safeParse(id).success ? await scoped.drawingRevision.findUnique({ where: { id }, select: { id: true, projectId: true, drawingId: true } }) : null;
    if (!revision) throw new NotFoundException('Không tìm thấy phiên bản bản vẽ.');
    return revision;
  }

  private async photoOr404(scoped: ScopedPrisma, id: string) {
    const row = zUuid.safeParse(id).success ? await scoped.sitePhoto360.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy ảnh 360.');
    return row;
  }
}
