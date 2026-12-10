// M28-8 (docs/61 mục 3.9, 4.9, 4.10): chia sẻ tài liệu kho hồ sơ cho tài khoản ngoài — có hạn, có lý do, thu hồi được, không có liên kết công khai.
//
// Người chia sẻ (nội bộ):
//   - Tài liệu BINH_THUONG, thư mục: KHO_HO_SO_CHIA_SE (dự án: ở dự án đó; công ty, đơn vị: vai trò toàn công ty) hoặc quyền quản lý kho.
//   - Tài liệu HAN_CHE: chỉ người có KHO_HO_SO_QUAN_LY (dự án: hoặc HO_SO_DU_AN_QUAN_LY). Tài liệu MAT: không bao giờ chia sẻ ra ngoài.
//   - Phải xem được tài liệu/thư mục; chia sẻ cho tải chỉ khi chính mình được tải.
//   - Hạn bắt buộc, sau hiện tại, không quá khoHoSo.chiaSeToiDaNgay (mặc định 30) ngày.
//   - Người nhận: tài khoản ngoài đang hoạt động, có vai trò tư vấn giám sát, chủ đầu tư hoặc thầu phụ (BEN_THI_CONG_NGOAI — nhà cung cấp chỉ
//     dùng cổng nhà cung cấp, M8-10); tài liệu dự án thì vai trò đó phải ở chính dự án của tài liệu.
// Chia sẻ THƯ MỤC chỉ mở tài liệu BINH_THUONG trong thư mục và thư mục con thường (không mở HAN_CHE, MAT, thư mục tự gom).
// Độ mật được kiểm lại MỖI LẦN MỞ: tài liệu đổi sang MAT sau khi chia sẻ thì không mở được nữa.
//
// Tài khoản ngoài (người nhận) chỉ dùng ba đường dẫn `kho-ho-so/duoc-chia-se*` (khai @ExternalAllowed, lớp 1 của M8-2); mọi đường dẫn khác của
// kho, sổ văn thư, tìm hồ sơ vẫn đóng với họ. Lớp 2 (lọc dòng): chỉ dòng DocumentShare của chính họ, còn hạn, chưa thu hồi; sai một điều → 403.
// Mỗi lần mở, tải: ghi AccessLog nhóm HO_SO_CHIA_SE_NGOAI kèm mã tài liệu và tăng số lần mở.
// Thao tác chia sẻ, thu hồi ghi writeAudit (docs/61 mục 4.10). Chưa có: thông báo M7-2 "chia sẻ sắp hết hạn" (mục 4.11) — để việc sau.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  InternalServerErrorException,
  NotFoundException,
  Param,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { z } from 'zod';
import { BEN_THI_CONG_NGOAI, ExternalAllowed } from '../access/external-access.js';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import type { DocStoreScope } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { descendantIds } from '../dossiers/zip.js';
import { documentVisibility, foldersOfScope, loadDocAccess, visibleStoreFolders } from './access.js';
import { generalConfig } from './config.js';
import { pickablePeople } from './people.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const SHARE_DENIED = 'Chia sẻ không còn hiệu lực (đã hết hạn, đã thu hồi) hoặc không dành cho bạn.';
const SHARE_MISSING = 'Không tìm thấy chia sẻ.';

const ShareInput = z
  .object({
    taiLieuId: zUuid.optional(),
    thuMucId: zUuid.optional(),
    nguoiDungId: zUuid,
    choTai: z.boolean().default(false),
    hetHan: z.coerce.date({ message: 'Phải ghi hạn chia sẻ.' }),
    lyDo: z.string().trim().min(1, 'Phải ghi lý do chia sẻ.').max(1000),
  })
  .refine((v) => Boolean(v.taiLieuId) !== Boolean(v.thuMucId), 'Chia sẻ đúng một tài liệu hoặc một thư mục.');

const RevokeInput = z.object({ lyDo: z.string().trim().max(1000).optional() });

interface Target {
  kind: 'document' | 'folder';
  id: string;
  name: string;
  scope: DocStoreScope;
  projectId: string | null;
  confidentiality: string | null;
}

type ShareRow = {
  id: string; documentId: string | null; folderId: string | null; userId: string; canDownload: boolean; reason: string; expiresAt: Date;
  sharedById: string; revokedAt: Date | null; openCount: number; lastOpenedAt: Date | null; createdAt: Date;
};

export function shareActive(row: { revokedAt: Date | null; expiresAt: Date }, now = new Date()): boolean {
  return !row.revokedAt && row.expiresAt.getTime() > now.getTime();
}

/** Kiểm hạn chia sẻ (thuần): sau hiện tại, không quá `maxDays` ngày. Trả lời lỗi hoặc null. */
export function shareExpiryProblem(expiresAt: Date, maxDays: number, now = new Date()): string | null {
  if (Number.isNaN(expiresAt.getTime())) return 'Hạn chia sẻ không hợp lệ.';
  if (expiresAt.getTime() <= now.getTime()) return 'Hạn chia sẻ phải sau thời điểm hiện tại.';
  if (expiresAt.getTime() > now.getTime() + maxDays * DAY_MS) return `Hạn chia sẻ tối đa ${maxDays} ngày (cấu hình kho hồ sơ).`;
  return null;
}

/** Quyền quản lý kho ở phạm vi của tài liệu (dự án: KHO_HO_SO_QUAN_LY hoặc HO_SO_DU_AN_QUAN_LY ở dự án đó). Dùng chung với VC-3. */
export function canManageShares(me: UserContext, target: { scope: DocStoreScope; projectId: string | null }): boolean {
  if (target.scope === 'DU_AN') return can(me, 'KHO_HO_SO_QUAN_LY', target.projectId) || can(me, 'HO_SO_DU_AN_QUAN_LY', target.projectId);
  return can(me, 'KHO_HO_SO_QUAN_LY', null);
}

/** Quyền chia sẻ ra ngoài: KHO_HO_SO_CHIA_SE (dự án: ở dự án đó; công ty, đơn vị: toàn công ty) hoặc quyền quản lý kho. Dùng chung với VC-3. */
export function canShareOut(me: UserContext, target: { scope: DocStoreScope; projectId: string | null }): boolean {
  return can(me, 'KHO_HO_SO_CHIA_SE', target.scope === 'DU_AN' ? target.projectId : null) || canManageShares(me, target);
}

/**
 * Người nhận chia sẻ: tài khoản ngoài đang hoạt động, vai trò tư vấn giám sát, chủ đầu tư, thầu phụ (tài liệu dự án: ở chính dự án đó).
 * Sai một điều → lỗi. Dùng chung với phiếu chuyển giao VC-3.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function externalRecipient(prisma: any, userId: string, target: { scope: DocStoreScope; projectId: string | null }): Promise<{ id: string; fullName: string }> {
  const recipient = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, active: true, external: true, fullName: true } });
  if (!recipient || !recipient.active) throw new NotFoundException('Không tìm thấy người dùng.');
  if (!recipient.external) throw new BadRequestException('Chỉ chia sẻ cho tài khoản ngoài. Người trong công ty dùng chỉ định người xem.');
  const role = await prisma.roleAssignment.findFirst({
    where: { userId: recipient.id, role: { in: [...BEN_THI_CONG_NGOAI] }, ...(target.scope === 'DU_AN' ? { projectId: target.projectId } : {}) },
    select: { id: true },
  });
  if (!role) {
    throw new BadRequestException(target.scope === 'DU_AN'
      ? 'Tài khoản ngoài này không thuộc dự án của tài liệu.'
      : 'Chỉ chia sẻ cho tư vấn giám sát, chủ đầu tư, thầu phụ (nhà cung cấp dùng cổng nhà cung cấp).');
  }
  return { id: recipient.id, fullName: recipient.fullName };
}

function viewShare(row: ShareRow, extra: Record<string, unknown> = {}) {
  return {
    id: row.id, taiLieuId: row.documentId, thuMucId: row.folderId, nguoiDungId: row.userId, choTai: row.canDownload, lyDo: row.reason,
    hetHan: row.expiresAt, nguoiChiaSeId: row.sharedById, thuHoiLuc: row.revokedAt, soLanMo: row.openCount, moLanCuoi: row.lastOpenedAt,
    luc: row.createdAt, conHieuLuc: shareActive(row), ...extra,
  };
}

@Controller()
export class DocShareController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- phía nội bộ: chia sẻ, xem danh sách, thu hồi

  private canManage(me: UserContext, target: { scope: DocStoreScope; projectId: string | null }): boolean {
    return canManageShares(me, target);
  }

  private canShare(me: UserContext, target: { scope: DocStoreScope; projectId: string | null }): boolean {
    return canShareOut(me, target);
  }

  /** Tài liệu, thư mục người dùng nội bộ xem được; không xem được → 404 như không có. */
  private async targetOf(me: UserContext, input: { taiLieuId?: string; thuMucId?: string }): Promise<Target & { download: boolean }> {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không chia sẻ được tài liệu.');
    if (input.taiLieuId) {
      const seen = await documentVisibility(this.prisma, me, input.taiLieuId);
      const row = seen.visible ? await this.prisma.projectDocument.findUnique({ where: { id: input.taiLieuId } }) : null;
      if (!row) throw new NotFoundException('Không tìm thấy tài liệu.');
      return { kind: 'document', id: row.id, name: row.name, scope: row.scope, projectId: row.projectId, confidentiality: row.confidentiality, download: seen.download };
    }
    const folder = await this.prisma.projectFolder.findUnique({ where: { id: input.thuMucId! } });
    if (!folder) throw new NotFoundException('Không tìm thấy thư mục.');
    const access = await loadDocAccess(this.prisma, me);
    const folders = await foldersOfScope(this.prisma, folder.scope, folder);
    if (!visibleStoreFolders(access, folders).some((item) => item.id === folder.id)) throw new NotFoundException('Không tìm thấy thư mục.');
    return { kind: 'folder', id: folder.id, name: folder.name, scope: folder.scope, projectId: folder.projectId, confidentiality: null, download: true };
  }

  @Post('kho-ho-so/chia-se')
  async share(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(ShareInput, body);
    const target = await this.targetOf(me, input);
    if (target.confidentiality === 'MAT') throw new BadRequestException('Tài liệu mật không chia sẻ ra ngoài được.');
    if (target.confidentiality === 'HAN_CHE') {
      if (!this.canManage(me, target)) throw new ForbiddenException('Chia sẻ tài liệu hạn chế cần quyền KHO_HO_SO_QUAN_LY.');
    } else if (!this.canShare(me, target)) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_CHIA_SE).');
    }
    if (input.choTai && !target.download) throw new ForbiddenException('Bạn chỉ được xem tài liệu này nên không chia sẻ cho tải được.');
    const config = await generalConfig(this.prisma);
    const problem = shareExpiryProblem(input.hetHan, config.chiaSeToiDaNgay);
    if (problem) throw new BadRequestException(problem);
    const recipient = await externalRecipient(this.prisma, input.nguoiDungId, target);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.documentShare.create({
        data: {
          documentId: target.kind === 'document' ? target.id : null,
          folderId: target.kind === 'folder' ? target.id : null,
          userId: recipient.id, canDownload: input.choTai, reason: input.lyDo, expiresAt: input.hetHan, sharedById: me.userId,
        },
      });
      await writeAudit(tx, {
        entityType: 'DocumentShare', entityId: created.id, action: 'CHIA_SE_NGOAI', projectId: target.projectId, userId: me.userId,
        after: { taiLieuId: created.documentId, thuMucId: created.folderId, nguoiDungId: recipient.id, choTai: input.choTai, hetHan: input.hetHan, lyDo: input.lyDo },
      });
      return created;
    });
    return viewShare(row, { nguoiDung: recipient.fullName });
  }

  /**
   * M28-9b (docs/61 mục 3.9, 4.9): tài khoản ngoài nhận chia sẻ được — cho ô chọn ở hộp Chia sẻ ra ngoài. Cùng điều kiện như tạo chia sẻ:
   * tài liệu MAT không chia sẻ (trả rỗng), HAN_CHE cần KHO_HO_SO_QUAN_LY, còn lại KHO_HO_SO_CHIA_SE; chỉ tài khoản ngoài còn hoạt động,
   * chưa hết hạn mời, vai trò tư vấn giám sát, chủ đầu tư, thầu phụ (của đúng dự án khi tài liệu thuộc dự án).
   */
  @Get('kho-ho-so/nguoi-nhan-chia-se')
  async recipients(@CurrentUser() me: UserContext, @Query('taiLieuId') taiLieuId?: string, @Query('thuMucId') thuMucId?: string, @Query('q') q?: string) {
    if (Boolean(taiLieuId) === Boolean(thuMucId)) throw new BadRequestException('Cần đúng một trong taiLieuId, thuMucId.');
    if (!zUuid.safeParse(taiLieuId ?? thuMucId).success) throw new NotFoundException('Không tìm thấy tài liệu.');
    const target = await this.targetOf(me, { taiLieuId, thuMucId });
    if (target.confidentiality === 'MAT') return [];
    if (target.confidentiality === 'HAN_CHE') {
      if (!this.canManage(me, target)) throw new ForbiddenException('Chia sẻ tài liệu hạn chế cần quyền KHO_HO_SO_QUAN_LY.');
    } else if (!this.canShare(me, target)) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_CHIA_SE).');
    }
    return pickablePeople(this.prisma, {
      external: true,
      excludeUserId: me.userId,
      projectId: target.scope === 'DU_AN' ? target.projectId : null,
      roles: BEN_THI_CONG_NGOAI,
      q,
    });
  }

  @Get('kho-ho-so/chia-se')
  async list(@CurrentUser() me: UserContext, @Query('taiLieuId') taiLieuId?: string, @Query('thuMucId') thuMucId?: string) {
    if (Boolean(taiLieuId) === Boolean(thuMucId)) throw new BadRequestException('Cần đúng một trong taiLieuId, thuMucId.');
    if (!zUuid.safeParse(taiLieuId ?? thuMucId).success) throw new NotFoundException(SHARE_MISSING);
    const target = await this.targetOf(me, { taiLieuId, thuMucId });
    if (!this.canShare(me, target)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_CHIA_SE).');
    const rows = await this.prisma.documentShare.findMany({
      where: target.kind === 'document' ? { documentId: target.id } : { folderId: target.id },
      orderBy: { createdAt: 'desc' },
    });
    const names = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.userId))] } }, select: { id: true, fullName: true } })).map((user) => [user.id, user.fullName]),
    );
    return rows.map((row) => viewShare(row, { nguoiDung: names.get(row.userId) ?? null }));
  }

  @Post('kho-ho-so/chia-se/:shareId/thu-hoi')
  async revoke(@CurrentUser() me: UserContext, @Param('shareId') shareId: string, @Body() body: unknown) {
    if (!zUuid.safeParse(shareId).success) throw new NotFoundException(SHARE_MISSING);
    const input = parseInput(RevokeInput, body ?? {});
    const row = await this.prisma.documentShare.findUnique({ where: { id: shareId } });
    if (!row) throw new NotFoundException(SHARE_MISSING);
    const target = await this.targetOf(me, { taiLieuId: row.documentId ?? undefined, thuMucId: row.folderId ?? undefined }).catch(() => null);
    if (!target) throw new NotFoundException(SHARE_MISSING);
    // Người đã chia sẻ thu hồi được chia sẻ của mình; người quản lý kho thu hồi được mọi chia sẻ.
    if (row.sharedById !== me.userId && !this.canManage(me, target)) {
      throw new ForbiddenException('Chỉ người đã chia sẻ hoặc người quản lý kho thu hồi được.');
    }
    if (row.revokedAt) throw new BadRequestException('Chia sẻ đã thu hồi.');
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.documentShare.update({ where: { id: row.id }, data: { revokedAt: new Date(), revokedById: me.userId } });
      await writeAudit(tx, { entityType: 'DocumentShare', entityId: row.id, action: 'THU_HOI_CHIA_SE', projectId: target.projectId, userId: me.userId, after: { lyDo: input.lyDo ?? null } });
      return result;
    });
    return viewShare(updated);
  }

  // ---------------------------------------------------------------- phía tài khoản ngoài: tài liệu được chia sẻ cho mình

  /** Chia sẻ của CHÍNH người gọi, còn hiệu lực. Không thì 403 (không phân biệt không có, hết hạn, thu hồi, của người khác). */
  private async activeShareOf(me: UserContext, shareId: string) {
    if (!zUuid.safeParse(shareId).success) throw new ForbiddenException(SHARE_DENIED);
    const row = await this.prisma.documentShare.findUnique({ where: { id: shareId } });
    if (!row || row.userId !== me.userId || !shareActive(row)) throw new ForbiddenException(SHARE_DENIED);
    return row;
  }

  /** Tài liệu mở được qua một chia sẻ: chia sẻ tài liệu — tài liệu đó (không MAT); chia sẻ thư mục — tài liệu BINH_THUONG trong cây thư mục thường. */
  private async sharedDocuments(row: ShareRow) {
    if (row.documentId) {
      const document = await this.prisma.projectDocument.findUnique({ where: { id: row.documentId }, include: { versions: { orderBy: { versionNumber: 'asc' } } } });
      if (!document || document.confidentiality === 'MAT' || document.status === 'HUY') return [];
      return [document];
    }
    const folder = await this.prisma.projectFolder.findUnique({ where: { id: row.folderId! } });
    if (!folder) return [];
    const folders = await foldersOfScope(this.prisma, folder.scope, folder);
    const ids = descendantIds(folders, folder.id);
    const normal = folders.filter((item) => ids.has(item.id) && item.kind === 'THUONG').map((item) => item.id);
    if (!normal.length) return [];
    return this.prisma.projectDocument.findMany({
      where: { folderId: { in: normal }, confidentiality: 'BINH_THUONG', status: { not: 'HUY' } },
      include: { versions: { orderBy: { versionNumber: 'asc' } } },
      orderBy: { name: 'asc' },
    });
  }

  private async opened(me: UserContext, row: ShareRow, kind: 'XEM_NHAY_CAM' | 'XUAT_NHAY_CAM', path: string, detail: Record<string, unknown>, projectId: string | null) {
    await this.prisma.$transaction([
      this.prisma.documentShare.update({ where: { id: row.id }, data: { openCount: { increment: 1 }, lastOpenedAt: new Date() } }),
      this.prisma.accessLog.create({
        data: { kind, userId: me.userId, username: me.username, category: 'HO_SO_CHIA_SE_NGOAI', projectId, method: 'GET', path, detail: { chiaSeId: row.id, ...detail } },
      }),
    ]);
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('kho-ho-so/duoc-chia-se')
  async mine(@CurrentUser() me: UserContext) {
    const now = new Date();
    const rows = await this.prisma.documentShare.findMany({
      where: { userId: me.userId, revokedAt: null, expiresAt: { gt: now } },
      include: { document: { select: { name: true, confidentiality: true, status: true } }, folder: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows
      .filter((row) => !row.document || (row.document.confidentiality !== 'MAT' && row.document.status !== 'HUY'))
      .map((row) => ({ id: row.id, loai: row.documentId ? 'TAI_LIEU' : 'THU_MUC', ten: row.document?.name ?? row.folder?.name ?? '', choTai: row.canDownload, hetHan: row.expiresAt }));
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('kho-ho-so/duoc-chia-se/:shareId')
  async open(@CurrentUser() me: UserContext, @Param('shareId') shareId: string) {
    const row = await this.activeShareOf(me, shareId);
    const documents = await this.sharedDocuments(row);
    if (row.documentId && !documents.length) throw new ForbiddenException(SHARE_DENIED);
    const versionIds = documents.flatMap((document) => document.versions.map((version) => version.id));
    const files = versionIds.length
      ? await this.prisma.attachment.findMany({ where: { entityType: 'ProjectDocumentVersion', entityId: { in: versionIds } }, select: { entityId: true, fileName: true, size: true, mimeType: true } })
      : [];
    const fileOf = new Map(files.map((file) => [file.entityId, file]));
    await this.opened(me, row, 'XEM_NHAY_CAM', `/api/kho-ho-so/duoc-chia-se/${row.id}`, { taiLieuIds: documents.map((document) => document.id) }, documents[0]?.projectId ?? null);
    return {
      id: row.id,
      loai: row.documentId ? 'TAI_LIEU' : 'THU_MUC',
      choTai: row.canDownload,
      hetHan: row.expiresAt,
      taiLieu: documents.map((document) => ({
        id: document.id, ten: document.name, soVanBan: document.documentNumber, ngayVanBan: document.documentDate, trichYeu: document.summary,
        daHuyTep: document.disposalStatus === 'DA_HUY_TEP',
        phienBan: document.versions.map((version) => {
          const file = fileOf.get(version.id);
          return { id: version.id, so: version.versionNumber, tenTep: file?.fileName ?? null, kichThuoc: file?.size ?? null, loaiTep: file?.mimeType ?? null };
        }),
      })),
    };
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('kho-ho-so/duoc-chia-se/:shareId/phien-ban/:versionId/tep')
  async download(@CurrentUser() me: UserContext, @Param('shareId') shareId: string, @Param('versionId') versionId: string, @Query('xem') xem?: string): Promise<StreamableFile> {
    const row = await this.activeShareOf(me, shareId);
    const inline = xem === '1' || xem === 'true';
    if (!row.canDownload && !inline) throw new ForbiddenException('Chia sẻ này chỉ cho xem, không cho tải tệp.');
    if (!zUuid.safeParse(versionId).success) throw new NotFoundException('Không tìm thấy tệp.');
    const documents = await this.sharedDocuments(row);
    const document = documents.find((item) => item.versions.some((version) => version.id === versionId));
    if (!document) throw new NotFoundException('Không tìm thấy tệp.');
    if (document.disposalStatus === 'DA_HUY_TEP') throw new BadRequestException('Tệp đã hủy theo biên bản.');
    const file = await this.prisma.attachment.findFirst({ where: { entityType: 'ProjectDocumentVersion', entityId: versionId } });
    if (!file) throw new NotFoundException('Không tìm thấy tệp.');
    const bytes = await readFile(join(uploadDir(), file.storageKey)).catch(() => null);
    if (!bytes || sha256(bytes) !== file.sha256) throw new InternalServerErrorException('Tệp lưu trữ không khớp mã băm (lỗi toàn vẹn) — báo quản trị.');
    await this.opened(
      me, row, inline ? 'XEM_NHAY_CAM' : 'XUAT_NHAY_CAM', `/api/kho-ho-so/duoc-chia-se/${row.id}/phien-ban/${versionId}/tep`,
      { taiLieuId: document.id, phienBanId: versionId, thaoTac: inline ? 'XEM_TRUC_TUYEN' : 'TAI_TEP' }, document.projectId,
    );
    return new StreamableFile(bytes, { type: file.mimeType, disposition: `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}` });
  }
}
