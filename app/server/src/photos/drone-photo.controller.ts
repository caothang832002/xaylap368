// SX-11 (docs/73): nhận ảnh flycam, ảnh toàn tuyến theo đợt, gắn lý trình và ngày, so hai đợt cho công trình tuyến dài.
// Quyền: ai xem được dự án thì xem đợt, xem ảnh và so hai đợt; lập/sửa/xóa đợt và tải/sửa/xóa ảnh cần BAN_VE_SUA hoặc TIEN_DO_SUA.
// Tài khoản ngoài đóng theo mặc định (không gắn @ExternalAllowed).
import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  InternalServerErrorException,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { detectContent } from '../doc-store/file-check.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  batchNameOf,
  compareDroneBatches,
  dayText,
  DEFAULT_COMPARE_TOLERANCE_M,
  DRONE_PHOTO_KINDS,
  droneBatchView,
  dronePhotoView,
  MAX_COMPARE_TOLERANCE_M,
  overlapsChainageRange,
  parseOptionalChainage,
  type DronePhotoKindValue,
} from './drone-survey.js';
import { storePhotoFile } from './photo-file.js';

const MAX_BYTES = 30 * 1024 * 1024;
const BATCH_LIMIT = 200;
const PHOTO_LIMIT = 500;

const CreateBatchInput = z.object({
  ten: z.string().trim().min(1, 'Cần tên đợt chụp (ví dụ: Đợt 1 — Trước đắp nền).').max(120),
  ngayChup: zDate,
  lyTrinhTu: z.string().max(40).nullable().optional(),
  lyTrinhDen: z.string().max(40).nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});

const UpdateBatchInput = z.object({
  ten: z.string().trim().min(1, 'Cần tên đợt chụp.').max(120).optional(),
  ngayChup: zDate.optional(),
  lyTrinhTu: z.string().max(40).nullable().optional(),
  lyTrinhDen: z.string().max(40).nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});

const UploadPhotoFields = z.object({
  loai: z.enum(DRONE_PHOTO_KINDS, { message: 'Loại ảnh phải là FLYCAM hoặc TOAN_TUYEN.' }).default('FLYCAM'),
  lyTrinhTu: z.string().trim().min(1, 'Cần gắn lý trình cho ảnh (ví dụ Km1+250).').max(40),
  lyTrinhDen: z.string().max(40).optional(),
  ngayChup: zDate.optional(),
  tieuDe: z.string().trim().max(200).optional(),
  hangMucId: z.string().trim().optional(),
  doCaoMet: z.string().trim().optional(),
  huongDo: z.string().trim().optional(),
  ghiChu: z.string().trim().max(1000).optional(),
});

const UpdatePhotoInput = z.object({
  loai: z.enum(DRONE_PHOTO_KINDS, { message: 'Loại ảnh phải là FLYCAM hoặc TOAN_TUYEN.' }).optional(),
  lyTrinhTu: z.string().trim().min(1, 'Cần gắn lý trình cho ảnh (ví dụ Km1+250).').max(40).optional(),
  lyTrinhDen: z.string().max(40).nullable().optional(),
  ngayChup: zDate.optional(),
  tieuDe: z.string().trim().max(200).nullable().optional(),
  hangMucId: zUuid.nullable().optional(),
  doCaoMet: z.number().int().min(0, 'Độ cao bay không âm.').max(5000, 'Độ cao bay tối đa 5.000 m.').nullable().optional(),
  huongDo: z.number().int().min(0, 'Hướng chụp từ 0 đến 359 độ.').max(359, 'Hướng chụp từ 0 đến 359 độ.').nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});

function isUnique(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function parseChainageOr400(text: string | null | undefined): number | null {
  const res = parseOptionalChainage(text);
  if (res.error) throw new BadRequestException(res.error);
  return res.value;
}

function assertChainageOrder(fromM: number | null, toM: number | null): void {
  if (toM !== null && fromM === null) throw new BadRequestException('Lý trình đến cần có lý trình từ.');
  if (fromM !== null && toM !== null && toM < fromM) throw new BadRequestException('Lý trình đến phải sau hoặc bằng lý trình từ.');
}

function parseOptionalInt(raw: string | undefined, label: string, min: number, max: number): number | null {
  if (!raw || !raw.trim()) return null;
  if (!/^-?\d+$/.test(raw.trim())) throw new BadRequestException(`${label} phải là số nguyên.`);
  const n = Number.parseInt(raw.trim(), 10);
  if (n < min || n > max) throw new BadRequestException(`${label} phải trong khoảng ${min} đến ${max}.`);
  return n;
}

function cleanText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

@Controller()
export class DronePhotoController {
  constructor(private readonly prisma: PrismaService) {}

  private canManage(me: UserContext, projectId: string): boolean {
    return can(me, 'BAN_VE_SUA', projectId) || can(me, 'TIEN_DO_SUA', projectId);
  }

  private assertManage(me: UserContext, projectId: string): void {
    if (!this.canManage(me, projectId)) {
      throw new ForbiddenException('Bạn không có quyền quản lý ảnh flycam, toàn tuyến của dự án này (cần quyền BAN_VE_SUA hoặc TIEN_DO_SUA).');
    }
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async batchOr404(scoped: ScopedPrisma, batchId: string) {
    const row = zUuid.safeParse(batchId).success ? await scoped.droneSurveyBatch.findUnique({ where: { id: batchId } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy đợt chụp.');
    return row;
  }

  private async photoOr404(scoped: ScopedPrisma, photoId: string) {
    const row = zUuid.safeParse(photoId).success ? await scoped.dronePhoto.findUnique({ where: { id: photoId } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy ảnh flycam / toàn tuyến.');
    return row;
  }

  private async wbsOr400(scoped: ScopedPrisma, projectId: string, wbsNodeId: string | null): Promise<string | null> {
    if (!wbsNodeId) return null;
    if (!zUuid.safeParse(wbsNodeId).success) throw new BadRequestException('Mã hạng mục không đúng dạng UUID.');
    const found = await scoped.wbsNode.findFirst({ where: { id: wbsNodeId, projectId }, select: { id: true } });
    if (!found) throw new BadRequestException('Hạng mục không thuộc dự án này.');
    return found.id;
  }

  private async wbsNameMap(scoped: ScopedPrisma, projectId: string, ids: (string | null)[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (unique.length === 0) return new Map();
    const rows = await scoped.wbsNode.findMany({ where: { id: { in: unique }, projectId }, select: { id: true, name: true } });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  // ---------------------------------------------------------------- danh sách và quản lý đợt chụp

  @Get('du-an/:projectId/anh-tuyen/dot')
  async listBatches(
    @CurrentUser() me: UserContext,
    @Param('projectId') projectId: string,
    @Query('tuNgay') tuNgay?: string,
    @Query('denNgay') denNgay?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const range = parseInput(z.object({ tuNgay: zDate.optional(), denNgay: zDate.optional() }), {
      tuNgay: tuNgay || undefined,
      denNgay: denNgay || undefined,
    });
    if (range.tuNgay && range.denNgay && range.denNgay < range.tuNgay) {
      throw new BadRequestException('Đến ngày phải sau hoặc bằng từ ngày.');
    }
    const batches = await scoped.droneSurveyBatch.findMany({
      where: {
        projectId,
        ...(range.tuNgay || range.denNgay
          ? { capturedOn: { ...(range.tuNgay ? { gte: range.tuNgay } : {}), ...(range.denNgay ? { lte: range.denNgay } : {}) } }
          : {}),
      },
      orderBy: [{ capturedOn: 'desc' }, { createdAt: 'desc' }],
      take: BATCH_LIMIT,
    });
    const photoMeta = batches.length
      ? await scoped.dronePhoto.findMany({
          where: { projectId, batchId: { in: batches.map((b) => b.id) } },
          select: { batchId: true, kind: true, chainageFromM: true, chainageToM: true },
          take: 5000,
        })
      : [];
    const byBatch = new Map<string, { kind: DronePhotoKindValue; chainageFromM: number; chainageToM: number | null }[]>();
    for (const p of photoMeta) {
      const list = byBatch.get(p.batchId) ?? [];
      list.push({ kind: p.kind as DronePhotoKindValue, chainageFromM: p.chainageFromM, chainageToM: p.chainageToM });
      byBatch.set(p.batchId, list);
    }
    return {
      duocSua: this.canManage(me, projectId),
      dot: batches.map((b) => droneBatchView(b, byBatch.get(b.id) ?? [])),
    };
  }

  @Post('du-an/:projectId/anh-tuyen/dot')
  async createBatch(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    this.assertManage(me, projectId);
    const input = parseInput(CreateBatchInput, body);
    const name = batchNameOf(input.ten);
    if (!name) throw new BadRequestException('Cần tên đợt chụp.');
    const fromM = parseChainageOr400(input.lyTrinhTu);
    const toM = parseChainageOr400(input.lyTrinhDen);
    assertChainageOrder(fromM, toM);
    const clash = await scoped.droneSurveyBatch.findFirst({ where: { projectId, name }, select: { id: true } });
    if (clash) throw new ConflictException(`Đợt chụp "${name}" đã có trong dự án này.`);
    try {
      const saved = await scoped.droneSurveyBatch.create({
        data: {
          projectId,
          name,
          capturedOn: input.ngayChup,
          chainageFromM: fromM,
          chainageToM: toM,
          note: cleanText(input.ghiChu),
          createdById: me.userId,
        },
      });
      await writeAudit(this.prisma, {
        entityType: 'DroneSurveyBatch',
        entityId: saved.id,
        action: 'TAO',
        projectId,
        userId: me.userId,
        after: { ten: saved.name, ngayChup: dayText(saved.capturedOn), lyTrinhTuM: fromM, lyTrinhDenM: toM },
      });
      return droneBatchView(saved, []);
    } catch (error) {
      if (isUnique(error)) throw new ConflictException(`Đợt chụp "${name}" đã có trong dự án này.`);
      throw error;
    }
  }

  @Get('anh-tuyen/dot/:batchId')
  async getBatch(
    @CurrentUser() me: UserContext,
    @Param('batchId') batchId: string,
    @Query('loai') loai?: string,
    @Query('lyTrinhTu') lyTrinhTu?: string,
    @Query('lyTrinhDen') lyTrinhDen?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    const batch = await this.batchOr404(scoped, batchId);
    let kindFilter: DronePhotoKindValue | null = null;
    if (loai?.trim()) {
      if (!(DRONE_PHOTO_KINDS as readonly string[]).includes(loai.trim())) {
        throw new BadRequestException('Loại ảnh lọc phải là FLYCAM hoặc TOAN_TUYEN.');
      }
      kindFilter = loai.trim() as DronePhotoKindValue;
    }
    const filterFromM = parseChainageOr400(lyTrinhTu);
    const filterToM = parseChainageOr400(lyTrinhDen);
    if (filterFromM !== null && filterToM !== null && filterToM < filterFromM) {
      throw new BadRequestException('Lý trình đến phải sau hoặc bằng lý trình từ.');
    }

    const allPhotos = await scoped.dronePhoto.findMany({
      where: { batchId: batch.id, projectId: batch.projectId },
      orderBy: [{ chainageFromM: 'asc' }, { capturedOn: 'asc' }, { createdAt: 'asc' }],
      take: PHOTO_LIMIT,
    });
    const wbsNames = await this.wbsNameMap(scoped, batch.projectId, allPhotos.map((p) => p.wbsNodeId));
    const filtered = allPhotos.filter((p) => {
      if (kindFilter && p.kind !== kindFilter) return false;
      return overlapsChainageRange(p.chainageFromM, p.chainageToM, filterFromM, filterToM);
    });
    return {
      duocSua: this.canManage(me, batch.projectId),
      dot: droneBatchView(
        batch,
        allPhotos.map((p) => ({ kind: p.kind as DronePhotoKindValue, chainageFromM: p.chainageFromM, chainageToM: p.chainageToM })),
      ),
      anh: filtered.map((p) => dronePhotoView({ ...p, kind: p.kind as DronePhotoKindValue }, p.wbsNodeId ? (wbsNames.get(p.wbsNodeId) ?? null) : null)),
    };
  }

  @Put('anh-tuyen/dot/:batchId')
  async updateBatch(@CurrentUser() me: UserContext, @Param('batchId') batchId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const batch = await this.batchOr404(scoped, batchId);
    this.assertManage(me, batch.projectId);
    const input = parseInput(UpdateBatchInput, body);
    const name = input.ten === undefined ? batch.name : batchNameOf(input.ten);
    if (!name) throw new BadRequestException('Cần tên đợt chụp.');
    const fromM = input.lyTrinhTu === undefined ? batch.chainageFromM : parseChainageOr400(input.lyTrinhTu);
    const toM = input.lyTrinhDen === undefined ? batch.chainageToM : parseChainageOr400(input.lyTrinhDen);
    assertChainageOrder(fromM, toM);
    if (name !== batch.name) {
      const clash = await scoped.droneSurveyBatch.findFirst({ where: { projectId: batch.projectId, name, id: { not: batch.id } }, select: { id: true } });
      if (clash) throw new ConflictException(`Đợt chụp "${name}" đã có trong dự án này.`);
    }
    try {
      const updated = await scoped.droneSurveyBatch.update({
        where: { id: batch.id },
        data: {
          name,
          capturedOn: input.ngayChup ?? batch.capturedOn,
          chainageFromM: fromM,
          chainageToM: toM,
          note: input.ghiChu === undefined ? batch.note : cleanText(input.ghiChu),
        },
      });
      const photos = await scoped.dronePhoto.findMany({
        where: { batchId: batch.id, projectId: batch.projectId },
        select: { kind: true, chainageFromM: true, chainageToM: true },
      });
      await writeAudit(this.prisma, {
        entityType: 'DroneSurveyBatch',
        entityId: batch.id,
        action: 'SUA',
        projectId: batch.projectId,
        userId: me.userId,
        before: { ten: batch.name, ngayChup: dayText(batch.capturedOn) },
        after: { ten: updated.name, ngayChup: dayText(updated.capturedOn), lyTrinhTuM: fromM, lyTrinhDenM: toM },
      });
      return droneBatchView(
        updated,
        photos.map((p) => ({ kind: p.kind as DronePhotoKindValue, chainageFromM: p.chainageFromM, chainageToM: p.chainageToM })),
      );
    } catch (error) {
      if (isUnique(error)) throw new ConflictException(`Đợt chụp "${name}" đã có trong dự án này.`);
      throw error;
    }
  }

  @Delete('anh-tuyen/dot/:batchId')
  async deleteBatch(@CurrentUser() me: UserContext, @Param('batchId') batchId: string) {
    const scoped = this.prisma.forUser(me);
    const batch = await this.batchOr404(scoped, batchId);
    this.assertManage(me, batch.projectId);
    const photos = await scoped.dronePhoto.findMany({ where: { batchId: batch.id, projectId: batch.projectId }, select: { storageKey: true } });
    await scoped.droneSurveyBatch.delete({ where: { id: batch.id } });
    await writeAudit(this.prisma, {
      entityType: 'DroneSurveyBatch',
      entityId: batch.id,
      action: 'XOA',
      projectId: batch.projectId,
      userId: me.userId,
      before: { ten: batch.name, ngayChup: dayText(batch.capturedOn), soAnh: photos.length },
    });
    for (const p of photos) {
      await unlink(join(uploadDir(), p.storageKey)).catch(() => undefined);
    }
    return { ok: true };
  }

  // ---------------------------------------------------------------- ảnh flycam / toàn tuyến trong đợt

  @Post('anh-tuyen/dot/:batchId/anh')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async uploadPhoto(
    @CurrentUser() me: UserContext,
    @Param('batchId') batchId: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @Body() body: Record<string, string>,
  ) {
    const scoped = this.prisma.forUser(me);
    const batch = await this.batchOr404(scoped, batchId);
    this.assertManage(me, batch.projectId);
    if (!file?.buffer?.length) throw new BadRequestException('Chưa gửi ảnh (trường "tep").');
    const kindByte = detectContent(file.buffer);
    if (kindByte !== 'JPEG' && kindByte !== 'PNG') {
      throw new BadRequestException('Ảnh flycam, toàn tuyến phải là tệp JPEG hoặc PNG.');
    }
    const input = parseInput(UploadPhotoFields, {
      loai: body.loai || 'FLYCAM',
      lyTrinhTu: body.lyTrinhTu ?? '',
      lyTrinhDen: body.lyTrinhDen || undefined,
      ngayChup: body.ngayChup || undefined,
      tieuDe: body.tieuDe || undefined,
      hangMucId: body.hangMucId || undefined,
      doCaoMet: body.doCaoMet || undefined,
      huongDo: body.huongDo || undefined,
      ghiChu: body.ghiChu || undefined,
    });
    const fromM = parseChainageOr400(input.lyTrinhTu);
    if (fromM === null) throw new BadRequestException('Cần gắn lý trình cho ảnh (ví dụ Km1+250).');
    const toM = parseChainageOr400(input.lyTrinhDen);
    assertChainageOrder(fromM, toM);
    const wbsNodeId = await this.wbsOr400(scoped, batch.projectId, input.hangMucId || null);
    const altitudeM = parseOptionalInt(input.doCaoMet, 'Độ cao bay (m)', 0, 5000);
    const headingDeg = parseOptionalInt(input.huongDo, 'Hướng chụp (độ)', 0, 359);
    const capturedOn = input.ngayChup ?? batch.capturedOn;

    const stored = await storePhotoFile(file.buffer, file.originalname || 'anh-flycam.jpg');
    const saved = await scoped.dronePhoto.create({
      data: {
        projectId: batch.projectId,
        batchId: batch.id,
        kind: input.loai,
        title: cleanText(input.tieuDe),
        capturedOn,
        chainageFromM: fromM,
        chainageToM: toM,
        wbsNodeId,
        altitudeM,
        headingDeg,
        fileName: stored.fileName,
        storageKey: stored.storageKey,
        sha256: stored.sha256,
        byteSize: stored.byteSize,
        width: stored.width,
        height: stored.height,
        note: cleanText(input.ghiChu),
        createdById: me.userId,
      },
    });
    await writeAudit(this.prisma, {
      entityType: 'DronePhoto',
      entityId: saved.id,
      action: 'TAI',
      projectId: batch.projectId,
      userId: me.userId,
      after: { dotId: batch.id, loai: saved.kind, ngayChup: dayText(capturedOn), lyTrinhTuM: fromM, lyTrinhDenM: toM },
    });
    const wbsNames = await this.wbsNameMap(scoped, batch.projectId, [wbsNodeId]);
    return dronePhotoView({ ...saved, kind: saved.kind as DronePhotoKindValue }, wbsNodeId ? (wbsNames.get(wbsNodeId) ?? null) : null);
  }

  @Put('anh-tuyen/anh/:photoId')
  async updatePhoto(@CurrentUser() me: UserContext, @Param('photoId') photoId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const photo = await this.photoOr404(scoped, photoId);
    this.assertManage(me, photo.projectId);
    const input = parseInput(UpdatePhotoInput, body);
    const fromM = input.lyTrinhTu === undefined ? photo.chainageFromM : parseChainageOr400(input.lyTrinhTu);
    if (fromM === null) throw new BadRequestException('Cần gắn lý trình cho ảnh (ví dụ Km1+250).');
    const toM = input.lyTrinhDen === undefined ? photo.chainageToM : parseChainageOr400(input.lyTrinhDen);
    assertChainageOrder(fromM, toM);
    const wbsNodeId = input.hangMucId === undefined ? photo.wbsNodeId : await this.wbsOr400(scoped, photo.projectId, input.hangMucId);
    const updated = await scoped.dronePhoto.update({
      where: { id: photo.id },
      data: {
        kind: input.loai ?? photo.kind,
        title: input.tieuDe === undefined ? photo.title : cleanText(input.tieuDe),
        capturedOn: input.ngayChup ?? photo.capturedOn,
        chainageFromM: fromM,
        chainageToM: toM,
        wbsNodeId,
        altitudeM: input.doCaoMet === undefined ? photo.altitudeM : input.doCaoMet,
        headingDeg: input.huongDo === undefined ? photo.headingDeg : input.huongDo,
        note: input.ghiChu === undefined ? photo.note : cleanText(input.ghiChu),
      },
    });
    await writeAudit(this.prisma, {
      entityType: 'DronePhoto',
      entityId: photo.id,
      action: 'SUA',
      projectId: photo.projectId,
      userId: me.userId,
      before: { loai: photo.kind, ngayChup: dayText(photo.capturedOn), lyTrinhTuM: photo.chainageFromM, lyTrinhDenM: photo.chainageToM },
      after: { loai: updated.kind, ngayChup: dayText(updated.capturedOn), lyTrinhTuM: updated.chainageFromM, lyTrinhDenM: updated.chainageToM },
    });
    const wbsNames = await this.wbsNameMap(scoped, photo.projectId, [updated.wbsNodeId]);
    return dronePhotoView({ ...updated, kind: updated.kind as DronePhotoKindValue }, updated.wbsNodeId ? (wbsNames.get(updated.wbsNodeId) ?? null) : null);
  }

  @Delete('anh-tuyen/anh/:photoId')
  async deletePhoto(@CurrentUser() me: UserContext, @Param('photoId') photoId: string) {
    const scoped = this.prisma.forUser(me);
    const photo = await this.photoOr404(scoped, photoId);
    this.assertManage(me, photo.projectId);
    await scoped.dronePhoto.delete({ where: { id: photo.id } });
    await writeAudit(this.prisma, {
      entityType: 'DronePhoto',
      entityId: photo.id,
      action: 'XOA',
      projectId: photo.projectId,
      userId: me.userId,
      before: { dotId: photo.batchId, loai: photo.kind, lyTrinhTuM: photo.chainageFromM, tep: photo.fileName },
    });
    await unlink(join(uploadDir(), photo.storageKey)).catch(() => undefined);
    return { ok: true };
  }

  @Get('anh-tuyen/anh/:photoId/tep')
  async file(@CurrentUser() me: UserContext, @Param('photoId') photoId: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    const row = await this.photoOr404(scoped, photoId);
    const bytes = await readFile(join(uploadDir(), row.storageKey)).catch(() => null);
    if (!bytes) throw new NotFoundException('Không tìm thấy tệp ảnh.');
    if (sha256(bytes) !== row.sha256) {
      throw new InternalServerErrorException('Tệp ảnh không khớp mã băm (lỗi toàn vẹn) — báo quản trị.');
    }
    const type = detectContent(bytes) === 'PNG' ? 'image/png' : 'image/jpeg';
    return new StreamableFile(bytes, { type, disposition: `inline; filename*=UTF-8''${encodeURIComponent(row.fileName)}` });
  }

  // ---------------------------------------------------------------- so hai đợt theo lý trình

  @Get('du-an/:projectId/anh-tuyen/so-sanh')
  async compare(
    @CurrentUser() me: UserContext,
    @Param('projectId') projectId: string,
    @Query() query: Record<string, string>,
  ) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const input = parseInput(
      z.object({
        dotTruoc: zUuid,
        dotSau: zUuid,
        loai: z.enum(DRONE_PHOTO_KINDS).optional(),
        lyTrinhTu: z.string().max(40).optional(),
        lyTrinhDen: z.string().max(40).optional(),
        dungSaiMet: z.coerce.number().int().min(0).max(MAX_COMPARE_TOLERANCE_M).optional(),
      }),
      {
        dotTruoc: query.dotTruoc,
        dotSau: query.dotSau,
        loai: query.loai || undefined,
        lyTrinhTu: query.lyTrinhTu || undefined,
        lyTrinhDen: query.lyTrinhDen || undefined,
        dungSaiMet: query.dungSaiMet !== undefined && query.dungSaiMet !== '' ? query.dungSaiMet : undefined,
      },
    );
    if (input.dotTruoc === input.dotSau) {
      throw new BadRequestException('Hai đợt so sánh phải khác nhau.');
    }
    const filterFromM = parseChainageOr400(input.lyTrinhTu);
    const filterToM = parseChainageOr400(input.lyTrinhDen);
    if (filterFromM !== null && filterToM !== null && filterToM < filterFromM) {
      throw new BadRequestException('Lý trình đến phải sau hoặc bằng lý trình từ.');
    }

    const [leftBatch, rightBatch] = await Promise.all([
      scoped.droneSurveyBatch.findFirst({ where: { id: input.dotTruoc, projectId } }),
      scoped.droneSurveyBatch.findFirst({ where: { id: input.dotSau, projectId } }),
    ]);
    if (!leftBatch || !rightBatch) {
      throw new NotFoundException('Không tìm thấy đợt chụp cần so sánh trong dự án này.');
    }

    const [leftRows, rightRows] = await Promise.all([
      scoped.dronePhoto.findMany({ where: { batchId: leftBatch.id, projectId }, orderBy: [{ chainageFromM: 'asc' }, { createdAt: 'asc' }], take: PHOTO_LIMIT }),
      scoped.dronePhoto.findMany({ where: { batchId: rightBatch.id, projectId }, orderBy: [{ chainageFromM: 'asc' }, { createdAt: 'asc' }], take: PHOTO_LIMIT }),
    ]);

    const wbsNames = await this.wbsNameMap(
      scoped,
      projectId,
      [...leftRows, ...rightRows].map((r) => r.wbsNodeId),
    );
    const leftViews = leftRows.map((p) => dronePhotoView({ ...p, kind: p.kind as DronePhotoKindValue }, p.wbsNodeId ? (wbsNames.get(p.wbsNodeId) ?? null) : null));
    const rightViews = rightRows.map((p) => dronePhotoView({ ...p, kind: p.kind as DronePhotoKindValue }, p.wbsNodeId ? (wbsNames.get(p.wbsNodeId) ?? null) : null));

    const result = compareDroneBatches(leftViews, rightViews, {
      kind: input.loai ?? null,
      fromM: filterFromM,
      toM: filterToM,
      toleranceM: input.dungSaiMet ?? DEFAULT_COMPARE_TOLERANCE_M,
    });

    return {
      dotTruoc: droneBatchView(
        leftBatch,
        leftRows.map((p) => ({ kind: p.kind as DronePhotoKindValue, chainageFromM: p.chainageFromM, chainageToM: p.chainageToM })),
      ),
      dotSau: droneBatchView(
        rightBatch,
        rightRows.map((p) => ({ kind: p.kind as DronePhotoKindValue, chainageFromM: p.chainageFromM, chainageToM: p.chainageToM })),
      ),
      ...result,
    };
  }
}
