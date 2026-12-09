// docs/71: tải mô hình IFC, ghim tồn tại hoặc hỏi đáp lên phần tử, gắn phần tử với công việc tiến độ.
// Bộ xem 3D nằm ở giao diện và được tải lười. Máy chủ chỉ lưu tệp và chỉ mục phần tử.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import { detectContent } from '../doc-store/file-check.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { isIfcBytes, readIfcElements } from './ifc-elements.js';

const MAX_BYTES = 40 * 1024 * 1024;
const KINDS = ['TON_TAI', 'HOI_DAP'] as const;
const STATUSES = ['MO', 'DANG_XU_LY', 'DONG', 'HUY'] as const;

const PinInput = z.object({
  loai: z.enum(KINDS),
  expressId: z.number().int().positive(),
  globalId: z.string().trim().max(22).nullable().optional(),
  tonTaiId: zUuid.nullable().optional(),
  hoiDapId: zUuid.nullable().optional(),
  tieuDe: z.string().trim().max(300).optional(),
  ghiChu: z.string().trim().max(2000).nullable().optional(),
  nguoiXuLyId: zUuid.nullable().optional(),
});
const PinUpdate = z.object({
  trangThai: z.enum(STATUSES).optional(),
  nguoiXuLyId: zUuid.nullable().optional(),
  ghiChu: z.string().trim().max(2000).nullable().optional(),
  tieuDe: z.string().trim().min(1).max(300).optional(),
});
const LinkInput = z.object({
  expressId: z.number().int().positive(),
  globalId: z.string().trim().max(22).nullable().optional(),
  congViecId: zUuid,
});

function canPin(me: UserContext, projectId: string): boolean {
  return can(me, 'BAN_VE_SUA', projectId) || can(me, 'TON_TAI_MO', projectId) || can(me, 'DE_TRINH_LAP', projectId);
}

@Controller()
export class BimController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/mo-hinh')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const rows = await scoped.bimModel.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map((row) => ({ id: row.id, ten: row.name, tep: row.fileName, kichThuoc: row.byteSize, soPhanTu: row.elementCount, luc: row.createdAt }));
  }

  @Post('du-an/:projectId/mo-hinh')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async upload(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined, @Body() body: { ten?: string }) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!can(me, 'BAN_VE_SUA', projectId)) throw new ForbiddenException('Bạn không có quyền tải mô hình của dự án này.');
    if (!file?.buffer?.length) throw new BadRequestException('Chưa gửi tệp IFC (trường "tep").');
    if (detectContent(file.buffer) === 'THUC_THI' || !isIfcBytes(file.buffer)) throw new BadRequestException('Tệp phải là mô hình IFC (ISO-10303-21).');
    const text = file.buffer.toString('utf8');
    const index = readIfcElements(text);
    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);
    const name = (body.ten ?? file.originalname ?? 'Mô hình').toString().slice(0, 200);
    const saved = await scoped.bimModel.create({
      data: {
        projectId,
        name,
        fileName: (file.originalname || 'mo-hinh.ifc').slice(0, 200),
        storageKey,
        sha256: hash,
        byteSize: file.buffer.length,
        elementCount: index.elements.length,
        elementIndex: { phanTu: index.elements, cat: index.truncated } as unknown as Prisma.InputJsonValue,
        createdById: me.userId,
      },
    });
    await writeAudit(this.prisma, { entityType: 'BimModel', entityId: saved.id, action: 'TAI', projectId, userId: me.userId, after: { ten: name, soPhanTu: index.elements.length, cat: index.truncated } });
    return { id: saved.id, ten: saved.name, soPhanTu: saved.elementCount, cat: index.truncated };
  }

  @Get('mo-hinh/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const model = await this.modelOr404(scoped, id);
    const index = model.elementIndex as { phanTu?: { expressId: number; type: string; globalId: string | null; name: string | null }[]; cat?: boolean };
    const pins = await scoped.bimPin.findMany({ where: { modelId: model.id }, orderBy: { createdAt: 'asc' }, take: 1000 });
    const links = await scoped.bimElementTask.findMany({ where: { modelId: model.id }, orderBy: { createdAt: 'asc' }, take: 1000 });
    const taskIds = [...new Set(links.map((link) => link.scheduleTaskId))];
    const tasks = taskIds.length ? await scoped.scheduleTask.findMany({ where: { id: { in: taskIds } }, select: { id: true, name: true, wbsCode: true } }) : [];
    const taskName = new Map(tasks.map((task) => [task.id, task.wbsCode ? `${task.wbsCode} ${task.name}` : task.name]));
    return {
      id: model.id,
      duAnId: model.projectId,
      ten: model.name,
      tep: model.fileName,
      kichThuoc: model.byteSize,
      soPhanTu: model.elementCount,
      cat: index.cat === true,
      phanTu: index.phanTu ?? [],
      ghim: pins.map((pin) => ({ id: pin.id, expressId: pin.expressId, globalId: pin.globalId, loai: pin.kind, trangThai: pin.status, tieuDe: pin.title, tonTaiId: pin.siteIssueId, hoiDapId: pin.rfiId, ghiChu: pin.note })),
      ganTienDo: links.map((link) => ({ id: link.id, expressId: link.expressId, globalId: link.globalId, congViecId: link.scheduleTaskId, tenCongViec: taskName.get(link.scheduleTaskId) ?? 'Công việc không còn' })),
    };
  }

  @Get('mo-hinh/:id/tep')
  async file(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const model = await this.modelOr404(scoped, id);
    const bytes = await readFile(join(uploadDir(), model.storageKey));
    return new StreamableFile(bytes, { type: 'application/octet-stream', disposition: `attachment; filename="mo-hinh.ifc"` });
  }

  @Post('mo-hinh/:id/ghim')
  async pin(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const model = await this.modelOr404(scoped, id);
    if (!canPin(me, model.projectId)) throw new ForbiddenException('Bạn không có quyền ghim trên mô hình của dự án này.');
    const input = parseInput(PinInput, body);
    const target = await this.targetOf(scoped, model.projectId, input.loai, input.tonTaiId ?? null, input.hoiDapId ?? null);
    const created = await scoped.bimPin.create({
      data: {
        projectId: model.projectId,
        modelId: model.id,
        expressId: input.expressId,
        globalId: input.globalId || null,
        kind: input.loai,
        siteIssueId: input.loai === 'TON_TAI' ? target.id : null,
        rfiId: input.loai === 'HOI_DAP' ? target.id : null,
        title: input.tieuDe?.trim() || target.title,
        note: input.ghiChu || null,
        assigneeUserId: input.nguoiXuLyId ?? null,
        createdById: me.userId,
      },
    });
    await writeAudit(this.prisma, { entityType: 'BimPin', entityId: created.id, action: 'TAO', projectId: model.projectId, userId: me.userId, after: { expressId: input.expressId, loai: input.loai } });
    return { id: created.id, expressId: created.expressId, tieuDe: created.title, loai: created.kind };
  }

  @Put('ghim-mo-hinh/:id')
  async updatePin(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const pin = zUuid.safeParse(id).success ? await scoped.bimPin.findUnique({ where: { id } }) : null;
    if (!pin) throw new NotFoundException('Không tìm thấy ghim trên mô hình.');
    if (!canPin(me, pin.projectId) && pin.createdById !== me.userId && pin.assigneeUserId !== me.userId) throw new ForbiddenException('Bạn không có quyền sửa ghim này.');
    const input = parseInput(PinUpdate, body);
    const saved = await scoped.bimPin.update({
      where: { id: pin.id },
      data: {
        ...(input.trangThai ? { status: input.trangThai } : {}),
        ...(input.tieuDe ? { title: input.tieuDe } : {}),
        ...(input.ghiChu !== undefined ? { note: input.ghiChu || null } : {}),
        ...(input.nguoiXuLyId !== undefined ? { assigneeUserId: input.nguoiXuLyId } : {}),
      },
    });
    return { id: saved.id, trangThai: saved.status, tieuDe: saved.title };
  }

  @Post('mo-hinh/:id/gan-tien-do')
  async link(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const model = await this.modelOr404(scoped, id);
    if (!can(me, 'TIEN_DO_SUA', model.projectId) && !can(me, 'BAN_VE_SUA', model.projectId)) throw new ForbiddenException('Bạn không có quyền gắn phần tử với tiến độ.');
    const input = parseInput(LinkInput, body);
    const task = await scoped.scheduleTask.findUnique({ where: { id: input.congViecId }, select: { id: true, projectId: true, name: true } });
    if (!task || task.projectId !== model.projectId) throw new BadRequestException('Công việc tiến độ không thuộc dự án của mô hình.');
    const saved = await scoped.bimElementTask.upsert({
      where: { modelId_expressId_scheduleTaskId: { modelId: model.id, expressId: input.expressId, scheduleTaskId: task.id } },
      create: { projectId: model.projectId, modelId: model.id, expressId: input.expressId, globalId: input.globalId || null, scheduleTaskId: task.id, createdById: me.userId },
      update: { globalId: input.globalId || null },
    });
    await writeAudit(this.prisma, { entityType: 'BimElementTask', entityId: saved.id, action: 'GAN', projectId: model.projectId, userId: me.userId, after: { expressId: input.expressId, congViecId: task.id } });
    return { id: saved.id, expressId: saved.expressId, congViecId: task.id, tenCongViec: task.name };
  }

  @Delete('gan-tien-do-mo-hinh/:id')
  async unlink(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const link = zUuid.safeParse(id).success ? await scoped.bimElementTask.findUnique({ where: { id } }) : null;
    if (!link) throw new NotFoundException('Không tìm thấy gắn tiến độ.');
    if (!can(me, 'TIEN_DO_SUA', link.projectId) && !can(me, 'BAN_VE_SUA', link.projectId)) throw new ForbiddenException('Bạn không có quyền gỡ gắn tiến độ.');
    await scoped.bimElementTask.delete({ where: { id: link.id } });
    return { daXoa: true };
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async modelOr404(scoped: ScopedPrisma, id: string) {
    const model = zUuid.safeParse(id).success ? await scoped.bimModel.findUnique({ where: { id } }) : null;
    if (!model) throw new NotFoundException('Không tìm thấy mô hình.');
    return model;
  }

  private async targetOf(scoped: ScopedPrisma, projectId: string, kind: (typeof KINDS)[number], issueId: string | null, rfiId: string | null) {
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
}
