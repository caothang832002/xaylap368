// docs/71: tải mô hình IFC, ghim tồn tại hoặc hỏi đáp lên phần tử, gắn phần tử với công việc tiến độ.
// Bộ xem 3D nằm ở giao diện và được tải lười. Máy chủ chỉ lưu tệp và chỉ mục phần tử.
// VC-1c (docs/74; PL-85 CHUA-DOI-CHIEU; PL-07): mô hình có phiên bản theo chuỗi và ghi nhận duyệt theo văn bản như bản vẽ M6-2;
//   vòng đời bốn trạng thái Đang soạn → Chia sẻ → Phát hành → Lưu trữ dùng lại hàm của VC-1 và cấu hình `vongDoiThongTin`.
//   Chỉ bản Phát hành hiện hành của chuỗi mới "được dùng thi công". Không thêm quy tắc chặn pháp lý.
import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { sha256 } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { namingWarning } from '../completion/file-naming-check.js';
import { withNamingWarning } from '../completion/file-naming.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { CDE_SETTING_KEY, cdeConfigFrom } from '../completion/records-calc.js';
import { ReasonInput, userNames, zOptionalText, zText } from '../fieldwork/fieldwork-queries.js';
import { detectContent } from '../doc-store/file-check.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { isIfcBytes, readIfcElements } from './ifc-elements.js';
import { modelLifecycle, modelSelfApprovalBlocked, modelUseStatus, olderThanCurrent } from './model-lifecycle.js';
import { readStoredFile, storeFile } from '../attachments/file-store.js';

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

// VC-1c: trường gửi kèm tệp (multipart nên đều là chữ).
const UploadInput = z.object({
  ten: z.string().trim().max(200).optional(),
  thayChoId: zUuid.optional(),
  kyHieu: z.string().trim().max(50).optional(),
  noiDungThayDoi: z.string().trim().max(2000).optional(),
});
const ShareInput = z.object({ ghiChu: zOptionalText(1000) });
const ApproveInput = z.object({ nguoiDuyet: zText(300, 'Phải ghi người hoặc đơn vị duyệt.'), vanBanDuyet: zText(300, 'Phải ghi số, ký hiệu văn bản duyệt.'), ngayDuyet: zDate });

type ModelRow = NonNullable<Awaited<ReturnType<ScopedPrisma['bimModel']['findUnique']>>>;
const seriesOf = (row: { id: string; seriesId: string | null }) => row.seriesId ?? row.id;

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
    const rows = await scoped.bimModel.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' }, take: 200, omit: { elementIndex: true } });
    // VC-1c: trạng thái vòng đời tính theo cả chuỗi phiên bản (bản hiện hành = bản đã duyệt mới nhất).
    const bySeries = new Map<string, typeof rows>();
    for (const row of rows) bySeries.set(seriesOf(row), [...(bySeries.get(seriesOf(row)) ?? []), row]);
    const use = new Map<string, ReturnType<typeof modelUseStatus> extends Map<string, infer U> ? U : never>();
    for (const versions of bySeries.values()) for (const [id, value] of modelUseStatus(versions)) use.set(id, value);
    return rows.map((row) => ({
      id: row.id, ten: row.name, tep: row.fileName, kichThuoc: row.byteSize, soPhanTu: row.elementCount, luc: row.createdAt,
      chuoiId: seriesOf(row), thuTu: row.seq, kyHieu: row.label, trangThai: row.status, soPhienBanTrongChuoi: bySeries.get(seriesOf(row))!.length,
      ...modelLifecycle(use.get(row.id)!, row.sharedAt),
    }));
  }

  @Post('du-an/:projectId/mo-hinh')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async upload(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!can(me, 'BAN_VE_SUA', projectId)) throw new ForbiddenException('Bạn không có quyền tải mô hình của dự án này.');
    const input = parseInput(UploadInput, body ?? {});
    // VC-1c: tải phiên bản mới của một mô hình đã có (thayChoId là một phiên bản bất kỳ của chuỗi, phải cùng dự án).
    const previous = input.thayChoId ? await scoped.bimModel.findFirst({ where: { id: input.thayChoId, projectId }, select: { id: true, seriesId: true, name: true } }) : null;
    if (input.thayChoId && !previous) throw new BadRequestException('Không tìm thấy mô hình cần thay trong dự án này.');
    if (!file?.buffer?.length) throw new BadRequestException('Chưa gửi tệp IFC (trường "tep").');
    if (detectContent(file.buffer) === 'THUC_THI' || !isIfcBytes(file.buffer)) throw new BadRequestException('Tệp phải là mô hình IFC (ISO-10303-21).');
    const text = file.buffer.toString('utf8');
    const index = readIfcElements(text);
    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await storeFile(storageKey, file.buffer); // SX-12b
    const name = (input.ten || previous?.name || file.originalname || 'Mô hình').slice(0, 200);
    const id = randomUUID();
    const seriesId = previous ? seriesOf(previous) : id;
    const last = previous ? await scoped.bimModel.aggregate({ where: { OR: [{ seriesId }, { id: seriesId }] }, _max: { seq: true } }) : null;
    const seq = (last?._max.seq ?? 0) + 1;
    const saved = await scoped.bimModel.create({
      data: {
        id,
        seriesId,
        seq,
        label: input.kyHieu || null,
        changeNote: input.noiDungThayDoi || null,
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
    await writeAudit(this.prisma, { entityType: 'BimModel', entityId: saved.id, action: 'TAI', projectId, userId: me.userId, after: { ten: name, soPhanTu: index.elements.length, cat: index.truncated, chuoiId: seriesId, thuTu: seq } });
    const created = { id: saved.id, ten: saved.name, soPhanTu: saved.elementCount, cat: index.truncated, chuoiId: seriesId, thuTu: seq, trangThaiVongDoi: 'DANG_SOAN' as const };
    return withNamingWarning(created, await namingWarning(this.prisma, saved.fileName, { projectId }));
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
      ...(await this.lifecycleView(scoped, me, model)),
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
    const bytes = await readStoredFile(model.storageKey);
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

  // ---------------------------------------------------------------- VC-1c: vòng đời thông tin của mô hình

  /** Đang soạn → Chia sẻ: người tải gửi bản nháp đi xem xét; từ lúc này không ghi nhận duyệt bản khác thay được nữa cho tới khi xong. */
  @Post('mo-hinh/:id/chia-se')
  async share(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const model = await this.modelOr404(scoped, id);
    requirePermission(me, 'BAN_VE_SUA', model.projectId);
    if (model.status !== 'NHAP') throw new ConflictException('Chỉ chia sẻ được phiên bản mô hình đang soạn (còn nháp).');
    if (model.sharedAt) throw new ConflictException('Phiên bản mô hình đã ở trạng thái Chia sẻ rồi.');
    if (model.createdById !== me.userId) throw new ForbiddenException('Chỉ người tải phiên bản mô hình mới chia sẻ được.');
    const { ghiChu } = parseInput(ShareInput, body ?? {});
    await scoped.$transaction(async (tx) => {
      const changed = await tx.bimModel.updateMany({ where: { id, status: 'NHAP', sharedAt: null }, data: { sharedAt: new Date(), sharedById: me.userId, shareNote: ghiChu || null } });
      if (changed.count !== 1) throw new ConflictException('Phiên bản mô hình vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'BimModel', entityId: id, action: 'CHIA_SE_PHIEN_BAN', projectId: model.projectId, userId: me.userId, before: { trangThaiVongDoi: 'DANG_SOAN' }, after: { trangThaiVongDoi: 'CHIA_SE', ghiChu: ghiChu || null } });
    });
    return this.lifecycleView(scoped, me, await this.modelOr404(scoped, id));
  }

  /** Chia sẻ → Đang soạn: người tải tự rút về, hoặc người có quyền ghi nhận duyệt trả lại. Phải ghi lý do. */
  @Post('mo-hinh/:id/tra-ve-dang-soan')
  async unshare(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const model = await this.modelOr404(scoped, id);
    if (model.status !== 'NHAP' || !model.sharedAt) throw new ConflictException('Chỉ trả về Đang soạn được phiên bản mô hình đang ở trạng thái Chia sẻ.');
    const isAuthor = model.createdById === me.userId && can(me, 'BAN_VE_SUA', model.projectId);
    if (!isAuthor) requirePermission(me, 'BAN_VE_DUYET', model.projectId);
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      const changed = await tx.bimModel.updateMany({ where: { id, status: 'NHAP', sharedAt: { not: null } }, data: { sharedAt: null, sharedById: null, shareNote: null } });
      if (changed.count !== 1) throw new ConflictException('Phiên bản mô hình vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'BimModel', entityId: id, action: isAuthor ? 'RUT_CHIA_SE_PHIEN_BAN' : 'TRA_LAI_PHIEN_BAN', projectId: model.projectId, userId: me.userId, before: { trangThaiVongDoi: 'CHIA_SE' }, after: { trangThaiVongDoi: 'DANG_SOAN', ghiChu: lyDo } });
    });
    return this.lifecycleView(scoped, me, await this.modelOr404(scoped, id));
  }

  /**
   * Ghi nhận duyệt (Phát hành) theo văn bản như bản vẽ M6-2: người có quyền BAN_VE_DUYET ghi người/đơn vị duyệt, số văn bản, ngày.
   * Bản đã duyệt trước đó của chuỗi thành Lưu trữ (bị thay thế, suy ra). Người tải bản điều chỉnh không tự ghi nhận (PL-07, IAM-02).
   */
  @Post('mo-hinh/:id/ghi-nhan-duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const model = await this.modelOr404(scoped, id);
    requirePermission(me, 'BAN_VE_DUYET', model.projectId);
    if (model.status !== 'NHAP') throw new ConflictException('Chỉ ghi nhận duyệt được phiên bản mô hình còn nháp.');
    if (modelSelfApprovalBlocked(model.seq, model.createdById, me.userId)) throw new ForbiddenException('Người tải phiên bản điều chỉnh của mô hình không tự ghi nhận duyệt cho bản của mình (PL-07, IAM-02). Cần người khác có quyền ghi nhận.');
    const input = parseInput(ApproveInput, body);
    if (!model.sharedAt && cdeConfigFrom((await this.prisma.appSetting.findUnique({ where: { key: CDE_SETTING_KEY } }))?.value).batBuocChiaSeTruocPhatHanh) {
      throw new ConflictException('Phiên bản mô hình còn ở trạng thái Đang soạn. Theo cấu hình của công ty, phải chia sẻ để xem xét trước khi ghi nhận duyệt (Phát hành).');
    }
    const versions = await this.versionsOf(scoped, model);
    if (olderThanCurrent(versions, model.seq)) throw new ConflictException('Chuỗi mô hình đã có phiên bản mới hơn được duyệt; không ghi nhận duyệt bản cũ hơn. Nếu cần dùng lại bản này, hãy tải lên thành phiên bản mới.');
    await scoped.$transaction(async (tx) => {
      const changed = await tx.bimModel.updateMany({ where: { id, status: 'NHAP' }, data: { status: 'DA_DUYET', approverName: input.nguoiDuyet, approvalRef: input.vanBanDuyet, approvedDate: input.ngayDuyet, recordedById: me.userId, recordedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Phiên bản mô hình vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'BimModel', entityId: id, action: 'DUYET_PHIEN_BAN', projectId: model.projectId, userId: me.userId, before: { trangThaiVongDoi: model.sharedAt ? 'CHIA_SE' : 'DANG_SOAN' }, after: { trangThaiVongDoi: 'PHAT_HANH', ghiChu: `${input.nguoiDuyet}, ${input.vanBanDuyet}` } });
    });
    return this.lifecycleView(scoped, me, await this.modelOr404(scoped, id));
  }

  /** Hủy phiên bản mô hình: bản nháp do người tải hủy; bản đã duyệt ghi nhầm do người có quyền ghi nhận duyệt hủy. Phải ghi lý do; tệp vẫn giữ. */
  @Post('mo-hinh/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const model = await this.modelOr404(scoped, id);
    if (model.status === 'HUY') throw new ConflictException('Phiên bản mô hình đã hủy rồi.');
    if (model.status === 'DA_DUYET') requirePermission(me, 'BAN_VE_DUYET', model.projectId);
    else {
      requirePermission(me, 'BAN_VE_SUA', model.projectId);
      if (model.createdById !== me.userId) throw new ForbiddenException('Chỉ người tải phiên bản mô hình mới hủy được bản nháp.');
    }
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      const changed = await tx.bimModel.updateMany({ where: { id, status: model.status }, data: { status: 'HUY', cancelReason: lyDo } });
      if (changed.count !== 1) throw new ConflictException('Phiên bản mô hình vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'BimModel', entityId: id, action: 'HUY_PHIEN_BAN', projectId: model.projectId, userId: me.userId, before: { trangThai: model.status }, after: { trangThai: 'HUY', ghiChu: lyDo } });
    });
    return this.lifecycleView(scoped, me, await this.modelOr404(scoped, id));
  }

  private async versionsOf(scoped: ScopedPrisma, model: ModelRow) {
    const seriesId = seriesOf(model);
    return scoped.bimModel.findMany({
      where: { OR: [{ seriesId }, { id: seriesId }] },
      orderBy: { seq: 'asc' },
      select: { id: true, seq: true, label: true, status: true, sharedAt: true, name: true, createdAt: true, approvedDate: true },
    });
  }

  /** Phần vòng đời của một phiên bản mô hình và danh sách các phiên bản trong chuỗi. */
  private async lifecycleView(scoped: ScopedPrisma, me: UserContext, model: ModelRow) {
    const versions = await this.versionsOf(scoped, model);
    const use = modelUseStatus(versions);
    const names = await userNames(this.prisma, [model.createdById, model.recordedById, model.sharedById]);
    const name = (userId: string | null) => (userId ? (names.get(userId) ?? null) : null);
    return {
      id: model.id,
      chuoiId: seriesOf(model),
      thuTu: model.seq,
      kyHieu: model.label,
      noiDungThayDoi: model.changeNote,
      trangThai: model.status,
      ...modelLifecycle(use.get(model.id)!, model.sharedAt),
      chiaSeLuc: model.sharedAt, nguoiChiaSe: name(model.sharedById), ghiChuChiaSe: model.shareNote,
      nguoiDuyet: model.approverName, vanBanDuyet: model.approvalRef, ngayDuyet: model.approvedDate, nguoiGhiNhanDuyet: name(model.recordedById), ghiNhanLuc: model.recordedAt,
      lyDoHuy: model.cancelReason, nguoiLap: name(model.createdById), nguoiLapId: model.createdById,
      // Người đang xem có bị cấm tự ghi nhận duyệt bản này không — để màn hình báo trước, máy chủ vẫn kiểm tra lại.
      nguoiLapKhongTuDuyet: model.status === 'NHAP' && modelSelfApprovalBlocked(model.seq, model.createdById, me.userId),
      cacPhienBan: versions.map((v) => ({ id: v.id, thuTu: v.seq, kyHieu: v.label, ten: v.name, trangThai: v.status, luc: v.createdAt, ngayDuyet: v.approvedDate, ...modelLifecycle(use.get(v.id)!, v.sharedAt) })),
    };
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
