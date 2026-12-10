// docs/73 SX-2: điểm chụp 360 cố định trên mặt bằng, xem theo ngày, so hai ngày cạnh nhau.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '../generated/prisma/client.js';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { detectContent } from '../doc-store/file-check.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { spotKeyOf } from './equirect.js';
import { photoView, storePhotoFile, type PhotoRow } from './photo-file.js';

const MAX_BYTES = 30 * 1024 * 1024;

function dayText(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function isUnique(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

type PointRow = {
  id: string;
  projectId: string;
  drawingId: string;
  revisionId: string;
  nameKey: string;
  xBp: number;
  yBp: number;
  note: string | null;
};

function pointView(row: PointRow, photos: PhotoRow[]) {
  return {
    id: row.id,
    duAnId: row.projectId,
    banVeId: row.drawingId,
    phienBanId: row.revisionId,
    ten: row.nameKey,
    xPhanVan: row.xBp,
    yPhanVan: row.yBp,
    ghiChu: row.note,
    anh: photos.map(photoView),
  };
}

@Controller()
export class CapturePointController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/diem-chup-360')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('phienBanId') revisionId?: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const points = await this.pointsOf(scoped, projectId, revisionId);
    const photos = await this.photosOf(scoped, points.map((point) => point.id));
    return { diem: points.map((point) => pointView(point, photos.filter((photo) => photo.capturePointId === point.id))) };
  }

  @Get('du-an/:projectId/diem-chup-360/theo-ngay')
  async byDay(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query() query: Record<string, string>) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const input = parseInput(z.object({ ngay: zDate, phienBanId: zUuid.optional() }), { ngay: query.ngay, phienBanId: query.phienBanId || undefined });
    const points = await this.pointsOf(scoped, projectId, input.phienBanId);
    const photos = await scoped.sitePhoto360.findMany({
      where: { capturePointId: { in: points.map((point) => point.id) }, capturedOn: input.ngay },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    const byPoint = new Map(photos.map((photo) => [photo.capturePointId, photo]));
    return {
      ngay: dayText(input.ngay),
      diem: points.map((point) => {
        const photo = byPoint.get(point.id) ?? null;
        return {
          id: point.id,
          ten: point.nameKey,
          phienBanId: point.revisionId,
          xPhanVan: point.xBp,
          yPhanVan: point.yBp,
          anh: photo ? photoView(photo) : null,
        };
      }),
    };
  }

  @Post('du-an/:projectId/diem-chup-360')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!can(me, 'BAN_VE_SUA', projectId)) throw new ForbiddenException('Bạn không có quyền ghim điểm chụp trên dự án này.');
    const input = parseInput(
      z.object({
        phienBanId: zUuid,
        ten: z.string().trim().min(1, 'Cần tên điểm chụp.').max(80),
        xPhanVan: z.number().int().min(0).max(10_000),
        yPhanVan: z.number().int().min(0).max(10_000),
        ghiChu: z.string().trim().max(500).optional(),
      }),
      body,
    );
    const revision = await this.revisionOr404(scoped, input.phienBanId);
    if (revision.projectId !== projectId) throw new NotFoundException('Không tìm thấy phiên bản mặt bằng.');
    const nameKey = spotKeyOf(input.ten);
    const clash = await scoped.capturePoint360.findFirst({ where: { projectId, nameKey }, select: { id: true } });
    if (clash) throw new ConflictException(`Điểm "${nameKey}" đã có trên dự án này.`);
    try {
      const saved = await scoped.capturePoint360.create({
        data: {
          projectId,
          drawingId: revision.drawingId,
          revisionId: revision.id,
          nameKey,
          xBp: input.xPhanVan,
          yBp: input.yPhanVan,
          note: input.ghiChu || null,
          createdById: me.userId,
        },
      });
      await writeAudit(this.prisma, { entityType: 'CapturePoint360', entityId: saved.id, action: 'TAO', projectId, userId: me.userId, after: { ten: nameKey, phienBanId: revision.id, xPhanVan: input.xPhanVan, yPhanVan: input.yPhanVan } });
      return pointView(saved, []);
    } catch (error) {
      if (isUnique(error)) throw new ConflictException(`Điểm "${nameKey}" đã có trên dự án này.`);
      throw error;
    }
  }

  @Post('diem-chup-360/:id/anh')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async upload(
    @CurrentUser() me: UserContext,
    @Param('id') id: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @Body() body: Record<string, string>,
  ) {
    const scoped = this.prisma.forUser(me);
    const point = await this.pointOr404(scoped, id);
    if (!can(me, 'BAN_VE_SUA', point.projectId)) throw new ForbiddenException('Bạn không có quyền tải ảnh 360 của dự án này.');
    if (!file?.buffer?.length) throw new BadRequestException('Chưa gửi ảnh (trường "tep").');
    const kind = detectContent(file.buffer);
    if (kind !== 'JPEG' && kind !== 'PNG') throw new BadRequestException('Ảnh 360 phải là JPEG hoặc PNG equirectangular.');
    const input = parseInput(z.object({ ngay: zDate, ghiChu: z.string().trim().max(500).optional() }), body);
    const day = dayText(input.ngay);
    const existing = await scoped.sitePhoto360.findFirst({ where: { capturePointId: point.id, capturedOn: input.ngay }, select: { id: true } });
    if (existing) throw new ConflictException(`Điểm này đã có ảnh ngày ${day}. Mỗi ngày một ảnh.`);
    const stored = await storePhotoFile(file.buffer, file.originalname);
    try {
      const saved = await scoped.sitePhoto360.create({
        data: {
          projectId: point.projectId,
          drawingId: point.drawingId,
          revisionId: point.revisionId,
          xBp: point.xBp,
          yBp: point.yBp,
          spotKey: point.nameKey,
          capturedOn: input.ngay,
          capturePointId: point.id,
          fileName: stored.fileName,
          storageKey: stored.storageKey,
          sha256: stored.sha256,
          byteSize: stored.byteSize,
          width: stored.width,
          height: stored.height,
          ratioNote: stored.ratioNote,
          note: input.ghiChu || null,
          createdById: me.userId,
        },
      });
      await writeAudit(this.prisma, { entityType: 'SitePhoto360', entityId: saved.id, action: 'TAI', projectId: point.projectId, userId: me.userId, after: { diemChupId: point.id, diem: point.nameKey, ngay: day, canhBaoTyLe: stored.ratioNote } });
      return photoView(saved);
    } catch (error) {
      if (isUnique(error)) throw new ConflictException(`Điểm này đã có ảnh ngày ${day}. Mỗi ngày một ảnh.`);
      throw error;
    }
  }

  @Get('diem-chup-360/:id/so')
  async compare(@CurrentUser() me: UserContext, @Param('id') id: string, @Query() query: Record<string, string>) {
    const scoped = this.prisma.forUser(me);
    const point = await this.pointOr404(scoped, id);
    const input = parseInput(z.object({ ngayTrai: zDate, ngayPhai: zDate }), { ngayTrai: query.ngayTrai, ngayPhai: query.ngayPhai });
    if (dayText(input.ngayTrai) === dayText(input.ngayPhai)) throw new BadRequestException('Hai ngày so sánh phải khác nhau.');
    const [left, right] = await Promise.all([
      scoped.sitePhoto360.findFirst({ where: { capturePointId: point.id, capturedOn: input.ngayTrai } }),
      scoped.sitePhoto360.findFirst({ where: { capturePointId: point.id, capturedOn: input.ngayPhai } }),
    ]);
    return {
      diem: pointView(point, []),
      trai: left ? photoView(left) : null,
      phai: right ? photoView(right) : null,
    };
  }

  private async pointsOf(scoped: ScopedPrisma, projectId: string, revisionId?: string) {
    return scoped.capturePoint360.findMany({
      where: { projectId, ...(revisionId && zUuid.safeParse(revisionId).success ? { revisionId } : {}) },
      orderBy: { nameKey: 'asc' },
      take: 500,
    });
  }

  private async photosOf(scoped: ScopedPrisma, pointIds: string[]) {
    if (pointIds.length === 0) return [];
    return scoped.sitePhoto360.findMany({
      where: { capturePointId: { in: pointIds } },
      orderBy: [{ capturedOn: 'asc' }, { createdAt: 'asc' }],
      take: 2000,
    });
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async revisionOr404(scoped: ScopedPrisma, id: string) {
    const revision = zUuid.safeParse(id).success ? await scoped.drawingRevision.findUnique({ where: { id }, select: { id: true, projectId: true, drawingId: true } }) : null;
    if (!revision) throw new NotFoundException('Không tìm thấy phiên bản mặt bằng.');
    return revision;
  }

  private async pointOr404(scoped: ScopedPrisma, id: string) {
    const row = zUuid.safeParse(id).success ? await scoped.capturePoint360.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy điểm chụp.');
    return row;
  }
}
