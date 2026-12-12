// CC-QR-1 (docs/76): mã QR dán ở cổng công trường để người có tài khoản tự quét và chấm vào/ra (mục 1),
// đồng ý chụp ảnh khuôn mặt và ảnh bằng chứng kèm lượt chấm (mục 2; PL-86 — CHUA-DOI-CHIEU).
// Lượt chấm vẫn đi qua POST du-an/:id/cham-cong-vi-tri (site-check.controller.ts) kèm maCong.
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Patch,
  Post,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { sha256 } from '../attachments/attachments.controller.js';
import { readStoredFile, storeFile } from '../attachments/file-store.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { detectImage } from '../camera/camera-image.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { newQrToken } from '../safety/safety-training-calc.js';
import { activeConsent, faceNotice, FACE_PHOTO_LOG_CATEGORY, FACE_PHOTO_MAX_BYTES, FACE_PHOTO_WINDOW_MS, photoDeleteAfter } from './face-photo.js';
import { laborConfig } from './labor.controller.js';

const GateInput = z.object({ ten: z.string().trim().min(1, 'Cần tên cổng.').max(120) });
const GatePatch = z.object({ ten: z.string().trim().min(1).max(120).optional(), dangDung: z.boolean().optional() });
const ConsentInput = z.object({ phienBan: z.string().trim().min(1).max(64) });

interface UploadedBlob {
  buffer: Buffer;
  size: number;
}

type GateRow = { id: string; projectId: string; name: string; qrCode: string; active: boolean; createdAt: Date };

function gateView(row: GateRow, showCode: boolean) {
  return {
    id: row.id,
    duAnId: row.projectId,
    ten: row.name,
    dangDung: row.active,
    lapLuc: row.createdAt,
    // Chỉ người quản lý cổng thấy mã (để in). Đường dẫn tương đối; trình duyệt ghép địa chỉ phần mềm khi in.
    maQr: showCode ? row.qrCode : null,
    duongDan: showCode ? `nhan-qr/${row.qrCode}` : null,
  };
}

/**
 * Quét tem ở GET nhan-qr/:token: mã có phải mã cổng không. null = không phải; 'hidden' = có nhưng người quét không được chấm ở dự án đó
 * (trả 404 như mọi tem ngoài phạm vi). Gọi trước tem vị trí, máy, lô.
 */
export async function readGateScan(prisma: PrismaService, me: UserContext, code: string) {
  const gate = await prisma.siteGateCode.findUnique({ where: { qrCode: code } });
  if (!gate) return null;
  if (!can(me, 'CHAM_CONG_LAP', gate.projectId)) return 'hidden' as const;
  const project = await prisma.forUser(me).project.findUnique({ where: { id: gate.projectId }, select: { id: true, code: true, name: true } });
  if (!project) return 'hidden' as const;
  const notice = faceNotice(await laborConfig(prisma));
  const consent = notice.bat ? await activeConsent(prisma, me.userId, notice) : null;
  return {
    loai: 'CONG_CHAM_CONG' as const,
    congId: gate.id,
    tenCong: gate.name,
    maCong: gate.qrCode,
    dangDung: gate.active,
    duAnId: project.id,
    maDuAn: project.code,
    tenDuAn: project.name,
    anhKhuonMat: { bat: notice.bat, daDongY: Boolean(consent) },
  };
}

@Controller()
export class GateCodesController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Cổng chấm công (docs/76 mục 1)

  @Get('du-an/:projectId/cong-cham-cong')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const manage = can(me, 'CHAM_CONG_DUYET', projectId);
    if (!manage && !can(me, 'CHAM_CONG_XEM', projectId)) throw new ForbiddenException('Bạn không có quyền xem cổng chấm công của dự án này.');
    const rows = await scoped.siteGateCode.findMany({ where: { projectId }, orderBy: [{ active: 'desc' }, { createdAt: 'asc' }] });
    return rows.map((row) => gateView(row, manage));
  }

  @Post('du-an/:projectId/cong-cham-cong')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'CHAM_CONG_DUYET', projectId);
    const { ten } = parseInput(GateInput, body);
    await this.assertNameFree(scoped, projectId, ten, null);
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.siteGateCode.create({ data: { projectId, name: ten, qrCode: newQrToken(), createdById: me.userId } });
      await writeAudit(tx, { entityType: 'SiteGateCode', entityId: row.id, action: 'TAO', projectId, userId: me.userId, after: { ten } });
      return row;
    });
    return gateView(created, true);
  }

  @Patch('cong-cham-cong/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const gate = await this.gateOr404(scoped, id);
    requirePermission(me, 'CHAM_CONG_DUYET', gate.projectId);
    const input = parseInput(GatePatch, body);
    if (input.ten !== undefined) await this.assertNameFree(scoped, gate.projectId, input.ten, gate.id);
    const saved = await scoped.$transaction(async (tx) => {
      const row = await tx.siteGateCode.update({ where: { id: gate.id }, data: { ...(input.ten !== undefined ? { name: input.ten } : {}), ...(input.dangDung !== undefined ? { active: input.dangDung } : {}) } });
      await writeAudit(tx, { entityType: 'SiteGateCode', entityId: gate.id, action: 'SUA', projectId: gate.projectId, userId: me.userId, before: { ten: gate.name, dangDung: gate.active }, after: { ten: row.name, dangDung: row.active } });
      return row;
    });
    return gateView(saved, true);
  }

  /** Đổi mã: mã cũ (tờ đang dán, ảnh chụp tờ mã) hết tác dụng ngay. */
  @Post('cong-cham-cong/:id/doi-ma')
  async reissue(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const gate = await this.gateOr404(scoped, id);
    requirePermission(me, 'CHAM_CONG_DUYET', gate.projectId);
    const saved = await scoped.$transaction(async (tx) => {
      const row = await tx.siteGateCode.update({ where: { id: gate.id }, data: { qrCode: newQrToken() } });
      await writeAudit(tx, { entityType: 'SiteGateCode', entityId: gate.id, action: 'DOI_MA_QR', projectId: gate.projectId, userId: me.userId, after: { daThuHoiMaCu: true } });
      return row;
    });
    return { ...gateView(saved, true), daThuHoiMaCu: true };
  }

  // ---------------------------------------------------------------- Đồng ý chụp ảnh khuôn mặt (docs/76 mục 2)

  @Get('cham-cong-anh-khuon-mat')
  async consentStatus(@CurrentUser() me: UserContext) {
    const notice = faceNotice(await laborConfig(this.prisma));
    const consent = notice.bat ? await activeConsent(this.prisma, me.userId, notice) : null;
    return {
      bat: notice.bat,
      soNgayLuu: notice.soNgayLuu,
      noiDungThongBao: notice.noiDung,
      phienBan: notice.phienBan,
      daDongY: Boolean(consent),
      dongYLuc: consent?.consentedAt ?? null,
      ghiChuPhapLy: 'PL-86 CHUA-DOI-CHIEU: pháp chế 368 cần xem nội dung thông báo và số ngày lưu trước khi dùng trên dữ liệu thật.',
    };
  }

  @Post('cham-cong-anh-khuon-mat/dong-y')
  async consent(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const { phienBan } = parseInput(ConsentInput, body);
    const notice = faceNotice(await laborConfig(this.prisma));
    if (!notice.bat) throw new BadRequestException('Công ty chưa bật chụp ảnh khuôn mặt khi chấm công.');
    if (phienBan !== notice.phienBan) throw new ConflictException('Nội dung thông báo vừa thay đổi. Hãy đọc lại thông báo mới rồi đồng ý.');
    const existing = await activeConsent(this.prisma, me.userId, notice);
    if (existing) return { daDongY: true, dongYLuc: existing.consentedAt };
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.facePhotoConsent.create({ data: { userId: me.userId, noticeVersion: notice.phienBan, noticeText: notice.noiDung } });
      await writeAudit(tx, { entityType: 'FacePhotoConsent', entityId: created.id, action: 'DONG_Y', projectId: null, userId: me.userId, after: { phienBan: notice.phienBan } });
      return created;
    });
    return { daDongY: true, dongYLuc: row.consentedAt };
  }

  /** Rút đồng ý: dừng chụp từ lượt sau. Ảnh đã có xóa theo thời hạn, hoặc ngay khi xử lý yêu cầu xóa dữ liệu cá nhân. */
  @Post('cham-cong-anh-khuon-mat/rut-dong-y')
  async withdraw(@CurrentUser() me: UserContext) {
    const now = new Date();
    const open = await this.prisma.facePhotoConsent.findMany({ where: { userId: me.userId, withdrawnAt: null }, select: { id: true } });
    if (open.length) {
      await this.prisma.$transaction(async (tx) => {
        await tx.facePhotoConsent.updateMany({ where: { id: { in: open.map((row) => row.id) } }, data: { withdrawnAt: now } });
        await writeAudit(tx, { entityType: 'FacePhotoConsent', entityId: open[0]!.id, action: 'RUT_DONG_Y', projectId: null, userId: me.userId, after: { soLan: open.length } });
      });
    }
    return { daDongY: false, rutLuc: now };
  }

  // ---------------------------------------------------------------- Ảnh kèm lượt chấm

  @Post('cham-cong-vi-tri/:id/anh-mat')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: FACE_PHOTO_MAX_BYTES } }))
  async uploadPhoto(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedBlob | undefined) {
    const scoped = this.prisma.forUser(me);
    const row = zUuid.safeParse(id).success ? await scoped.siteCheckIn.findUnique({ where: { id } }) : null;
    if (!row || row.userId !== me.userId) throw new NotFoundException('Không tìm thấy lượt chấm công của bạn.');
    if (!file?.buffer?.length) throw new BadRequestException('Chưa gửi ảnh (trường "tep").');
    const notice = faceNotice(await laborConfig(this.prisma));
    if (!notice.bat || notice.soNgayLuu === null) throw new BadRequestException('Công ty chưa bật chụp ảnh khuôn mặt khi chấm công.');
    const consent = await activeConsent(this.prisma, me.userId, notice);
    if (!consent) throw new ForbiddenException('Bạn chưa đồng ý chụp ảnh khuôn mặt, hoặc thông báo đã đổi. Lượt chấm vẫn được ghi, không kèm ảnh.');
    if (row.photoStorageKey || row.photoDeletedAt) throw new ConflictException('Lượt chấm này đã có ảnh.');
    if (Date.now() - row.createdAt.getTime() > FACE_PHOTO_WINDOW_MS) throw new BadRequestException('Quá 30 phút sau lượt chấm nên không gắn thêm ảnh được.');
    const image = detectImage(file.buffer);
    if (!image) throw new BadRequestException('Tệp không phải ảnh JPEG hoặc PNG.');
    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await storeFile(storageKey, file.buffer, image.mime);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.siteCheckIn.update({
        where: { id: row.id },
        data: { photoStorageKey: storageKey, photoMimeType: image.mime, photoSha256: hash, photoAt: now, photoDeleteAfter: photoDeleteAfter(now, notice.soNgayLuu!), photoConsentId: consent.id },
      });
      await writeAudit(tx, { entityType: 'SiteCheckIn', entityId: row.id, action: 'GAN_ANH_MAT', projectId: row.projectId, userId: me.userId, after: { dongYId: consent.id, soNgayLuu: notice.soNgayLuu } });
    });
    return { id: row.id, coAnhMat: true, anhMatLuc: now, xoaSau: photoDeleteAfter(now, notice.soNgayLuu!) };
  }

  /** Xem ảnh: chính người chấm hoặc chỉ huy (CHAM_CONG_DUYET). Mỗi lần mở ghi nhật ký truy cập nhóm ANH_CHAM_CONG. */
  @Get('cham-cong-vi-tri/:id/anh-mat')
  @Header('Cache-Control', 'no-store')
  async viewPhoto(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = zUuid.safeParse(id).success ? await scoped.siteCheckIn.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy lượt chấm công.');
    if (row.userId !== me.userId && !can(me, 'CHAM_CONG_DUYET', row.projectId)) throw new ForbiddenException('Chỉ người chấm và chỉ huy duyệt chấm công được xem ảnh này.');
    if (!row.photoStorageKey) throw new NotFoundException(row.photoDeletedAt ? 'Ảnh đã xóa theo thời hạn lưu.' : 'Lượt chấm này không có ảnh.');
    let bytes: Buffer;
    try {
      bytes = await readStoredFile(row.photoStorageKey);
    } catch {
      throw new NotFoundException('Tệp ảnh không còn trên máy chủ.');
    }
    await this.prisma.accessLog.create({
      data: { kind: 'XEM_NHAY_CAM', userId: me.userId, username: me.username, category: FACE_PHOTO_LOG_CATEGORY, projectId: row.projectId, method: 'GET', path: `/api/cham-cong-vi-tri/${row.id}/anh-mat`, detail: { luotChamId: row.id, cuaNguoi: row.userId, tuXem: row.userId === me.userId } },
    });
    return new StreamableFile(bytes, { type: row.photoMimeType ?? 'image/jpeg', disposition: 'inline' });
  }

  // ---------------------------------------------------------------- phụ

  private async projectOr404(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    return project;
  }

  private async gateOr404(scoped: ScopedPrisma, id: string) {
    const gate = zUuid.safeParse(id).success ? await scoped.siteGateCode.findUnique({ where: { id } }) : null;
    if (!gate) throw new NotFoundException('Không tìm thấy cổng chấm công.');
    return gate;
  }

  private async assertNameFree(scoped: ScopedPrisma, projectId: string, name: string, exceptId: string | null) {
    const clash = await scoped.siteGateCode.findFirst({ where: { projectId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
    if (clash) throw new ConflictException(`Dự án đã có cổng tên "${name}".`);
  }
}
