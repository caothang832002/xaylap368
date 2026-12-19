// docs/73 SX-4: lập, sửa, gắn và thu hồi tem QR vị trí. Quét nằm ở GET nhan-qr/:token (dùng lại tem máy, lô).
// Lập tem: BAN_VE_SUA hoặc TON_TAI_MO. Không thêm quyền, không bật cờ pháp lý CHAN.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { externalGateOpen } from '../access/external-access.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import { canViewDocument } from '../doc-store/access.js';
import { cameraPhotoClass, canReadFieldPhoto, lookupCameraKinds } from '../overview/field-photos.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { newQrToken } from '../safety/safety-training-calc.js';
import { parseChainage } from '../wbs/chainage.js';
import { ACCEPTANCE_GATE, assembleLocationCard, locationHeader, locationNameOf, type LinkKind, type LocationKind, type LocationTagRecord } from './location-tags.js';

const KINDS = ['TRU', 'NHIP', 'LY_TRINH'] as const;
const LINK_KINDS = ['ANH', 'ANH_360', 'BAN_VE', 'HO_SO', 'LOI', 'NGHIEM_THU'] as const;
const ISSUE_GATE = { TU_VAN_GIAM_SAT: null, CHU_DAU_TU: null, THAU_PHU: 'thauPhuXemTonTai' } as const;

const CreateInput = z.object({
  loai: z.enum(KINDS),
  ten: z.string().trim().min(1, 'Cần tên vị trí.').max(120),
  hangMucId: zUuid.nullable().optional(),
  lyTrinhTu: z.string().max(40).nullable().optional(),
  lyTrinhDen: z.string().max(40).nullable().optional(),
  ghiChu: z.string().max(500).nullable().optional(),
}).strict();

const UpdateInput = z.object({
  loai: z.enum(KINDS).optional(),
  ten: z.string().trim().min(1, 'Cần tên vị trí.').max(120).optional(),
  hangMucId: zUuid.nullable().optional(),
  lyTrinhTu: z.string().max(40).nullable().optional(),
  lyTrinhDen: z.string().max(40).nullable().optional(),
  ghiChu: z.string().max(500).nullable().optional(),
  dangDung: z.boolean().optional(),
}).strict();

const LinkInput = z.object({
  loai: z.enum(LINK_KINDS),
  doiTuongId: zUuid,
}).strict();

function isUnique(error: unknown): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function uniqueTarget(error: Prisma.PrismaClientKnownRequestError): string {
  const target = error.meta?.target;
  return Array.isArray(target) ? target.join(' ') : String(target ?? '');
}

function chainageOrNull(text: string | null | undefined): number | null {
  if (text == null) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  const value = parseChainage(trimmed);
  if (value === null) throw new BadRequestException('Lý trình phải có dạng Km1+250.');
  return value;
}

function assertChainage(kind: LocationKind, from: number | null, to: number | null): void {
  if (to !== null && from === null) throw new BadRequestException('Lý trình đến cần có lý trình từ.');
  if (from !== null && to !== null && to < from) throw new BadRequestException('Lý trình đến phải sau lý trình từ.');
  if (kind === 'LY_TRINH' && from === null) throw new BadRequestException('Tem lý trình cần có lý trình từ.');
}

function blank(text: string | null | undefined): string | null {
  if (text == null) return null;
  const trimmed = text.trim();
  return trimmed ? trimmed : null;
}

function assertManage(me: UserContext, projectId: string): void {
  if (!can(me, 'BAN_VE_SUA', projectId) && !can(me, 'TON_TAI_MO', projectId)) {
    throw new ForbiddenException('Bạn không có quyền lập tem vị trí trên dự án này.');
  }
}

@Controller()
export class LocationTagsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/tem-vi-tri')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const rows = await scoped.locationTag.findMany({ where: { projectId }, orderBy: { name: 'asc' }, take: 500 });
    const wbsIds = [...new Set(rows.flatMap((row) => (row.wbsNodeId ? [row.wbsNodeId] : [])))];
    const nodes = wbsIds.length ? await scoped.wbsNode.findMany({ where: { id: { in: wbsIds }, projectId }, select: { id: true, name: true } }) : [];
    const names = new Map(nodes.map((node) => [node.id, node.name]));
    return rows.map((row) => locationHeader(row, row.wbsNodeId ? (names.get(row.wbsNodeId) ?? null) : null));
  }

  @Post('du-an/:projectId/tem-vi-tri')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    assertManage(me, projectId);
    const input = parseInput(CreateInput, body);
    const name = locationNameOf(input.ten);
    if (!name) throw new BadRequestException('Cần tên vị trí.');
    const from = chainageOrNull(input.lyTrinhTu);
    const to = chainageOrNull(input.lyTrinhDen);
    assertChainage(input.loai, from, to);
    const wbsNodeId = await this.wbsOr400(scoped, projectId, input.hangMucId ?? null);
    const clash = await scoped.locationTag.findFirst({ where: { projectId, name }, select: { id: true } });
    if (clash) throw new ConflictException(`Vị trí "${name}" đã có tem trên dự án này.`);
    const token = newQrToken();
    try {
      const saved = await scoped.$transaction(async (tx) => {
        const created = await tx.locationTag.create({
          data: {
            projectId,
            kind: input.loai,
            name,
            qrCode: token,
            wbsNodeId,
            chainageFromM: from,
            chainageToM: to,
            note: blank(input.ghiChu),
            createdById: me.userId,
          },
        });
        await writeAudit(tx, { entityType: 'LocationTag', entityId: created.id, action: 'TAO', projectId, userId: me.userId, after: { ten: name, loai: input.loai } });
        return created;
      });
      return assembleLocationCard(this.prisma, me, saved, true);
    } catch (error) {
      this.rethrowUnique(error, name);
    }
  }

  @Get('tem-vi-tri/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const tag = await this.tagOr404(this.prisma.forUser(me), id);
    return assembleLocationCard(this.prisma, me, tag, true);
  }

  @Put('tem-vi-tri/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const tag = await this.tagOr404(scoped, id);
    assertManage(me, tag.projectId);
    const input = parseInput(UpdateInput, body);
    const kind = input.loai ?? tag.kind;
    const name = input.ten === undefined ? tag.name : locationNameOf(input.ten);
    if (!name) throw new BadRequestException('Cần tên vị trí.');
    const from = input.lyTrinhTu === undefined ? tag.chainageFromM : chainageOrNull(input.lyTrinhTu);
    const to = input.lyTrinhDen === undefined ? tag.chainageToM : chainageOrNull(input.lyTrinhDen);
    assertChainage(kind, from, to);
    const wbsNodeId = input.hangMucId === undefined ? tag.wbsNodeId : await this.wbsOr400(scoped, tag.projectId, input.hangMucId);
    const note = input.ghiChu === undefined ? tag.note : blank(input.ghiChu);
    const active = input.dangDung === undefined ? tag.active : input.dangDung;
    if (name !== tag.name) {
      const clash = await scoped.locationTag.findFirst({ where: { projectId: tag.projectId, name, NOT: { id: tag.id } }, select: { id: true } });
      if (clash) throw new ConflictException(`Vị trí "${name}" đã có tem trên dự án này.`);
    }
    try {
      const saved = await scoped.$transaction(async (tx) => {
        const updated = await tx.locationTag.update({
          where: { id: tag.id },
          data: { kind, name, wbsNodeId, chainageFromM: from, chainageToM: to, note, active },
        });
        await writeAudit(tx, { entityType: 'LocationTag', entityId: tag.id, action: 'SUA', projectId: tag.projectId, userId: me.userId, after: { ten: name, loai: kind, dangDung: active } });
        return updated;
      });
      return assembleLocationCard(this.prisma, me, saved, true);
    } catch (error) {
      this.rethrowUnique(error, name);
    }
  }

  @Post('tem-vi-tri/:id/cap-lai')
  async reissue(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const tag = await this.tagOr404(scoped, id);
    assertManage(me, tag.projectId);
    const token = newQrToken();
    try {
      await scoped.$transaction(async (tx) => {
        await tx.locationTag.update({ where: { id: tag.id }, data: { qrCode: token } });
        await writeAudit(tx, { entityType: 'LocationTag', entityId: tag.id, action: 'DOI_MA_QR', projectId: tag.projectId, userId: me.userId, after: { daThuHoiMaCu: true } });
      });
    } catch (error) {
      if (isUnique(error) && uniqueTarget(error).includes('qrCode')) throw new ConflictException('Không cấp được mã tem. Hãy thử lại.');
      throw error;
    }
    return { maQr: token, duongDan: `nhan-qr/${token}`, daThuHoiMaCu: true };
  }

  @Post('tem-vi-tri/:id/gan')
  async link(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const tag = await this.tagOr404(scoped, id);
    assertManage(me, tag.projectId);
    const input = parseInput(LinkInput, body);
    await this.assertTarget(scoped, me, tag, input.loai, input.doiTuongId);
    const existing = await scoped.locationTagLink.findFirst({ where: { tagId: tag.id, kind: input.loai, targetId: input.doiTuongId }, select: { id: true } });
    if (existing) throw new ConflictException('Đã gắn vào tem này.');
    try {
      await scoped.$transaction(async (tx) => {
        await tx.locationTagLink.create({ data: { tagId: tag.id, projectId: tag.projectId, kind: input.loai, targetId: input.doiTuongId, createdById: me.userId } });
        await writeAudit(tx, { entityType: 'LocationTag', entityId: tag.id, action: 'GAN', projectId: tag.projectId, userId: me.userId, after: { loai: input.loai, doiTuongId: input.doiTuongId } });
      });
    } catch (error) {
      if (isUnique(error)) throw new ConflictException('Đã gắn vào tem này.');
      throw error;
    }
    return { daGan: true };
  }

  @Post('tem-vi-tri/:id/go')
  async unlink(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const tag = await this.tagOr404(scoped, id);
    assertManage(me, tag.projectId);
    const input = parseInput(LinkInput, body);
    const existing = await scoped.locationTagLink.findFirst({ where: { tagId: tag.id, kind: input.loai, targetId: input.doiTuongId }, select: { id: true } });
    if (!existing) throw new NotFoundException('Không thấy mục này trên tem.');
    await scoped.$transaction(async (tx) => {
      await tx.locationTagLink.delete({ where: { id: existing.id } });
      await writeAudit(tx, { entityType: 'LocationTag', entityId: tag.id, action: 'GO', projectId: tag.projectId, userId: me.userId, after: { loai: input.loai, doiTuongId: input.doiTuongId } });
    });
    return { daGo: true };
  }

  private rethrowUnique(error: unknown, name: string): never {
    if (isUnique(error)) {
      if (uniqueTarget(error).includes('qrCode')) throw new ConflictException('Không cấp được mã tem. Hãy thử lại.');
      throw new ConflictException(`Vị trí "${name}" đã có tem trên dự án này.`);
    }
    throw error;
  }

  private async assertTarget(scoped: ScopedPrisma, me: UserContext, tag: LocationTagRecord, kind: LinkKind, targetId: string): Promise<void> {
    if (kind === 'BAN_VE') {
      const row = await scoped.drawing.findFirst({ where: { id: targetId, projectId: tag.projectId }, select: { id: true } });
      if (!row) throw new BadRequestException('Không tìm thấy bản vẽ trong dự án.');
      return;
    }
    if (kind === 'ANH_360') {
      const row = await scoped.sitePhoto360.findFirst({ where: { id: targetId, projectId: tag.projectId }, select: { id: true } });
      if (!row) throw new BadRequestException('Không tìm thấy ảnh 360 trong dự án.');
      return;
    }
    if (kind === 'LOI') {
      if (!externalGateOpen(me, tag.projectId, ISSUE_GATE)) throw new ForbiddenException('Dự án chưa mở phần tồn tại hiện trường cho tài khoản của bạn.');
      const row = await scoped.siteIssue.findFirst({ where: { id: targetId, projectId: tag.projectId }, select: { id: true } });
      if (!row) throw new BadRequestException('Không tìm thấy lỗi trong dự án.');
      return;
    }
    if (kind === 'NGHIEM_THU') {
      if (!externalGateOpen(me, tag.projectId, ACCEPTANCE_GATE)) throw new ForbiddenException('Bạn không có quyền xem biên bản nghiệm thu này.');
      const row = await scoped.acceptanceRecord.findFirst({ where: { id: targetId, projectId: tag.projectId }, select: { id: true } });
      if (!row) throw new BadRequestException('Không tìm thấy biên bản nghiệm thu trong dự án.');
      return;
    }
    if (kind === 'HO_SO') {
      const row = await this.prisma.projectDocument.findUnique({ where: { id: targetId }, select: { id: true, projectId: true } });
      if (!row || row.projectId !== tag.projectId) throw new BadRequestException('Không tìm thấy hồ sơ trong dự án.');
      if (!(await canViewDocument(this.prisma, me, targetId))) throw new ForbiddenException('Bạn không có quyền xem hồ sơ này.');
      return;
    }
    const row = await scoped.attachment.findFirst({
      where: { id: targetId, projectId: tag.projectId },
      select: { id: true, projectId: true, mimeType: true, entityType: true, entityId: true },
    });
    if (!row) throw new BadRequestException('Không tìm thấy ảnh trong dự án.');
    if (!row.mimeType.startsWith('image/')) throw new BadRequestException('Chỉ gắn được tệp ảnh.');
    const kinds = await lookupCameraKinds(this.prisma, row.entityType === 'CameraEvent' ? [row.entityId] : []);
    const cameraClass = cameraPhotoClass(row.entityType, row.entityType === 'CameraEvent' ? (kinds.get(row.entityId) ?? null) : null);
    if (!canReadFieldPhoto(me, row, cameraClass)) throw new ForbiddenException('Bạn không có quyền xem ảnh này.');
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async tagOr404(scoped: ScopedPrisma, id: string): Promise<LocationTagRecord> {
    const row = zUuid.safeParse(id).success ? await scoped.locationTag.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy tem vị trí.');
    return row;
  }

  private async wbsOr400(scoped: ScopedPrisma, projectId: string, id: string | null): Promise<string | null> {
    if (!id) return null;
    const node = await scoped.wbsNode.findFirst({ where: { id, projectId }, select: { id: true } });
    if (!node) throw new BadRequestException('Không tìm thấy hạng mục trong dự án.');
    return node.id;
  }
}
