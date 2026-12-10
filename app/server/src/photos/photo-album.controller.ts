// SX-5 (docs/73): album ảnh theo đợt chia sẻ cho chủ đầu tư, tư vấn giám sát — dùng lại cách chia sẻ có hạn của M28-8 (docs/61 mục 3.9, 4.9).
//
// Quyết định (phiên tự động, luồng A2, 10/12/2026):
//   - docs/73 ghi "không cần tài khoản", nhưng M28-8 (docs/61 mục 3.9) chốt "Không có liên kết công khai". Ảnh hiện trường có thể có hình người
//     (PL-17 — CHUA-DOI-CHIEU), nên làm theo M28: chỉ chia sẻ cho TÀI KHOẢN NGOÀI (chủ đầu tư, tư vấn giám sát của đúng dự án), có hạn, thu hồi
//     được. Muốn liên kết không cần tài khoản thì chờ anh Cao Thắng quyết (ghi ở docs/01).
//   - Album không chép tệp: mỗi ảnh trỏ tới ảnh 360 (SitePhoto360) hoặc ảnh hiện trường (Attachment ảnh của nhật ký thi công, lỗi hiện trường
//     và ảnh khắc phục). Loại tệp khác (hợp đồng, báo giá, hồ sơ nhân sự…) không đưa vào album được.
//   - Ảnh hiện trường có bản đã in dấu (M22-6) thì người ngoài nhận bản in dấu (không còn siêu dữ liệu, tọa độ của tệp gốc). Không trả tọa độ.
//   - Quyền lập album, thêm bớt ảnh, chia sẻ, thu hồi, xem lượt xem: ALBUM_ANH_CHIA_SE hoặc KHO_HO_SO_CHIA_SE ở dự án. Xem album trong công ty:
//     ai xem được dự án.
//   - Hạn chia sẻ: bắt buộc, không quá khoHoSo.chiaSeToiDaNgay (cấu hình M28, mặc định 30 ngày) — dùng chung hàm kiểm hạn của M28-8.
//   - Lưu vết ai xem: mỗi lần tài khoản ngoài mở album, xem, tải một ảnh → một dòng AccessLog nhóm ALBUM_ANH_CHIA_SE_NGOAI (kèm albumId,
//     chiaSeId, ảnh) và tăng số lần mở. Chia sẻ, thu hồi, thêm bớt ảnh ghi writeAudit.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
import { BEN_GIAM_SAT, ExternalAllowed } from '../access/external-access.js';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { generalConfig } from '../doc-store/config.js';
import { detectContent } from '../doc-store/file-check.js';
import { pickablePeople } from '../doc-store/people.js';
import { shareActive, shareExpiryProblem } from '../doc-store/share.controller.js';
import type { Prisma } from '../generated/prisma/client.js';
import { nextVietnamDay, vietnamDayStart } from '../overview/field-photos.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Loại ảnh đưa vào album được. */
export const ALBUM_SOURCE_TYPES = ['ANH_360', 'ANH_HIEN_TRUONG'] as const;
export type AlbumSourceType = (typeof ALBUM_SOURCE_TYPES)[number];

/** Ảnh hiện trường = tệp ảnh (image/*) đính kèm các đối tượng này. Đối tượng khác (hợp đồng, báo giá, nhân sự…) không vào album. */
// Cùng nhóm nguồn với thư viện ảnh hiện trường TQ-4 (src/overview/field-photos.ts): nhật ký, nghiệm thu, tồn tại. Không lấy ảnh camera
// (quy tắc riêng M24), họp an toàn, phiếu kho.
export const FIELD_PHOTO_OWNERS: readonly string[] = ['SiteDiary', 'AcceptanceRecord', 'SiteIssue', 'SiteIssueFix'];

/** Số ảnh tối đa một album, số ảnh ứng viên tối đa một lần tìm. */
export const ALBUM_MAX_ITEMS = 300;
const CANDIDATE_LIMIT = 300;

const LOG_CATEGORY = 'ALBUM_ANH_CHIA_SE_NGOAI';
const SHARE_DENIED = 'Chia sẻ album không còn hiệu lực (đã hết hạn, đã thu hồi) hoặc không dành cho bạn.';
const ALBUM_MISSING = 'Không tìm thấy album.';
const DAY_MS = 24 * 60 * 60 * 1000;

const AlbumInput = z
  .object({
    ten: z.string().trim().min(1, 'Cần tên album (ví dụ: Giao ban tuần 49).').max(200),
    tuNgay: zDate.optional(),
    denNgay: zDate.optional(),
    ghiChu: z.string().trim().max(1000).optional(),
  })
  .refine((v) => !v.tuNgay || !v.denNgay || v.tuNgay.getTime() <= v.denNgay.getTime(), 'Từ ngày phải trước hoặc bằng đến ngày.');

const AddItemsInput = z.object({
  anh: z
    .array(z.object({ loai: z.enum(ALBUM_SOURCE_TYPES, { message: 'Loại ảnh phải là ANH_360 hoặc ANH_HIEN_TRUONG.' }), id: zUuid, chuThich: z.string().trim().max(500).optional() }))
    .min(1, 'Chọn ít nhất một ảnh.')
    .max(ALBUM_MAX_ITEMS),
});

const ShareInput = z.object({
  nguoiDungId: zUuid,
  choTai: z.boolean().default(false),
  hetHan: z.coerce.date({ message: 'Phải ghi hạn chia sẻ.' }),
  lyDo: z.string().trim().min(1, 'Phải ghi lý do chia sẻ.').max(1000),
});

const RevokeInput = z.object({ lyDo: z.string().trim().max(1000).optional() });

/** Khoảng ngày [từ, đến] của cột ngày (ảnh 360, lưu 00:00 UTC) → điều kiện [từ, đến + 1 ngày). Thuần, để kiểm thử. */
export function dayRange(from?: Date, to?: Date): { gte?: Date; lt?: Date } {
  return { ...(from ? { gte: from } : {}), ...(to ? { lt: new Date(to.getTime() + DAY_MS) } : {}) };
}

/** Khoảng ngày [từ, đến] theo giờ Việt Nam cho cột thời điểm (giờ chụp ảnh hiện trường) — cùng cách TQ-4 chia ngày. */
export function vietnamDayRange(from?: string, to?: string): { gte?: Date; lt?: Date } {
  return { ...(from ? { gte: vietnamDayStart(from) } : {}), ...(to ? { lt: vietnamDayStart(nextVietnamDay(to)) } : {}) };
}

interface ResolvedPhoto {
  loai: AlbumSourceType;
  id: string;
  tenTep: string;
  ngayChup: Date | null;
  moTa: string | null;
  storageKey: string;
  /** Mã băm để kiểm toàn vẹn; null khi phục vụ bản in dấu (bản sao không có mã băm riêng). */
  sha256: string | null;
  mimeType: string | null;
}

type AlbumRow = { id: string; projectId: string; name: string; periodFrom: Date | null; periodTo: Date | null; note: string | null; createdById: string | null; createdAt: Date; updatedAt: Date };
type ItemRow = { id: string; albumId: string; projectId: string; sourceType: string; sourceId: string; caption: string | null; sortOrder: number; createdAt: Date };
type ShareRow = {
  id: string; albumId: string; projectId: string; userId: string; canDownload: boolean; reason: string; expiresAt: Date; sharedById: string;
  revokedAt: Date | null; openCount: number; lastOpenedAt: Date | null; createdAt: Date;
};

function viewAlbum(row: AlbumRow, extra: Record<string, unknown> = {}) {
  return { id: row.id, duAnId: row.projectId, ten: row.name, tuNgay: row.periodFrom, denNgay: row.periodTo, ghiChu: row.note, nguoiLapId: row.createdById, luc: row.createdAt, ...extra };
}

function viewShare(row: ShareRow, extra: Record<string, unknown> = {}) {
  return {
    id: row.id, albumId: row.albumId, nguoiDungId: row.userId, choTai: row.canDownload, lyDo: row.reason, hetHan: row.expiresAt, nguoiChiaSeId: row.sharedById,
    thuHoiLuc: row.revokedAt, soLanMo: row.openCount, moLanCuoi: row.lastOpenedAt, luc: row.createdAt, conHieuLuc: shareActive(row), ...extra,
  };
}

@Controller()
export class PhotoAlbumController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- phía tài khoản ngoài: album được chia sẻ cho mình
  // Khai báo TRƯỚC đường dẫn album-anh/:albumId để "duoc-chia-se" không bị hiểu là mã album.

  /** Chia sẻ của CHÍNH người gọi, còn hiệu lực, người gọi còn là chủ đầu tư/tư vấn giám sát của dự án. Sai một điều → 403 như nhau. */
  private async activeShareOf(me: UserContext, shareId: string): Promise<ShareRow> {
    if (!zUuid.safeParse(shareId).success) throw new ForbiddenException(SHARE_DENIED);
    const row = await this.prisma.photoAlbumShare.findUnique({ where: { id: shareId } });
    if (!row || row.userId !== me.userId || !shareActive(row)) throw new ForbiddenException(SHARE_DENIED);
    const role = await this.prisma.roleAssignment.findFirst({ where: { userId: me.userId, role: { in: [...BEN_GIAM_SAT] }, projectId: row.projectId }, select: { id: true } });
    if (!role) throw new ForbiddenException(SHARE_DENIED);
    return row;
  }

  private async opened(me: UserContext, row: ShareRow, kind: 'XEM_NHAY_CAM' | 'XUAT_NHAY_CAM', path: string, detail: Record<string, unknown>) {
    await this.prisma.$transaction([
      this.prisma.photoAlbumShare.update({ where: { id: row.id }, data: { openCount: { increment: 1 }, lastOpenedAt: new Date() } }),
      this.prisma.accessLog.create({
        data: { kind, userId: me.userId, username: me.username, category: LOG_CATEGORY, projectId: row.projectId, method: 'GET', path, detail: { albumId: row.albumId, chiaSeId: row.id, ...detail } },
      }),
    ]);
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('album-anh/duoc-chia-se')
  async mine(@CurrentUser() me: UserContext) {
    const rows = await this.prisma.photoAlbumShare.findMany({
      where: { userId: me.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      include: { album: { select: { name: true, periodFrom: true, periodTo: true, _count: { select: { items: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({ id: row.id, ten: row.album.name, tuNgay: row.album.periodFrom, denNgay: row.album.periodTo, soAnh: row.album._count.items, choTai: row.canDownload, hetHan: row.expiresAt }));
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('album-anh/duoc-chia-se/:shareId')
  async open(@CurrentUser() me: UserContext, @Param('shareId') shareId: string) {
    const row = await this.activeShareOf(me, shareId);
    const album = await this.prisma.photoAlbum.findUnique({ where: { id: row.albumId } });
    if (!album) throw new ForbiddenException(SHARE_DENIED);
    const entries = (await this.itemsWithPhotos(album)).filter((entry) => entry.photo);
    await this.opened(me, row, 'XEM_NHAY_CAM', `/api/album-anh/duoc-chia-se/${row.id}`, { thaoTac: 'MO_ALBUM', soAnh: entries.length });
    return {
      id: row.id,
      ten: album.name,
      tuNgay: album.periodFrom,
      denNgay: album.periodTo,
      ghiChu: album.note,
      choTai: row.canDownload,
      hetHan: row.expiresAt,
      // Không trả mã nguồn, tọa độ, người chụp: chỉ mã mục trong album, loại, tên tệp, ngày chụp, chú thích.
      anh: entries.map(({ item, photo }) => ({ id: item.id, loai: item.sourceType, tenTep: photo!.tenTep, ngayChup: photo!.ngayChup, chuThich: item.caption, moTa: photo!.moTa })),
    };
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('album-anh/duoc-chia-se/:shareId/anh/:itemId/tep')
  async externalFile(@CurrentUser() me: UserContext, @Param('shareId') shareId: string, @Param('itemId') itemId: string, @Query('xem') xem?: string): Promise<StreamableFile> {
    const row = await this.activeShareOf(me, shareId);
    const inline = xem === '1' || xem === 'true';
    if (!row.canDownload && !inline) throw new ForbiddenException('Chia sẻ này chỉ cho xem, không cho tải ảnh.');
    const item = zUuid.safeParse(itemId).success ? await this.prisma.photoAlbumItem.findFirst({ where: { id: itemId, albumId: row.albumId } }) : null;
    if (!item) throw new NotFoundException('Không tìm thấy ảnh.');
    const photo = (await this.resolve(row.projectId, [item])).get(`${item.sourceType}:${item.sourceId}`);
    if (!photo) throw new NotFoundException('Không tìm thấy ảnh.');
    const { bytes, type } = await this.readPhoto(photo);
    await this.opened(me, row, inline ? 'XEM_NHAY_CAM' : 'XUAT_NHAY_CAM', `/api/album-anh/duoc-chia-se/${row.id}/anh/${item.id}/tep`, { anhId: item.id, thaoTac: inline ? 'XEM_ANH' : 'TAI_ANH' });
    return new StreamableFile(bytes, { type, disposition: `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(photo.tenTep)}` });
  }

  // ---------------------------------------------------------------- tra ảnh nguồn

  /** Ảnh nguồn còn tồn tại, đúng dự án, đúng loại. Ảnh không còn (đã xóa, đổi loại) thì không có trong kết quả. */
  private async resolve(projectId: string, refs: { sourceType: string; sourceId: string }[]): Promise<Map<string, ResolvedPhoto>> {
    const ids360 = refs.filter((ref) => ref.sourceType === 'ANH_360').map((ref) => ref.sourceId);
    const idsField = refs.filter((ref) => ref.sourceType === 'ANH_HIEN_TRUONG').map((ref) => ref.sourceId);
    const out = new Map<string, ResolvedPhoto>();
    if (ids360.length) {
      const rows = await this.prisma.sitePhoto360.findMany({ where: { id: { in: ids360 }, projectId } });
      for (const row of rows) {
        out.set(`ANH_360:${row.id}`, {
          loai: 'ANH_360', id: row.id, tenTep: row.fileName, ngayChup: row.capturedOn, moTa: [`Điểm ${row.spotKey}`, row.note].filter(Boolean).join(' — '),
          storageKey: row.storageKey, sha256: row.sha256, mimeType: null,
        });
      }
    }
    if (idsField.length) {
      const rows = await this.prisma.attachment.findMany({
        where: { id: { in: idsField }, projectId, entityType: { in: [...FIELD_PHOTO_OWNERS] }, mimeType: { startsWith: 'image/' } },
      });
      for (const row of rows) {
        out.set(`ANH_HIEN_TRUONG:${row.id}`, {
          loai: 'ANH_HIEN_TRUONG', id: row.id, tenTep: row.fileName, ngayChup: row.capturedAt ?? row.createdAt, moTa: null,
          storageKey: row.stampedStorageKey ?? row.storageKey, sha256: row.stampedStorageKey ? null : row.sha256, mimeType: row.mimeType,
        });
      }
    }
    return out;
  }

  private async readPhoto(photo: ResolvedPhoto): Promise<{ bytes: Buffer; type: string }> {
    const bytes = await readFile(join(uploadDir(), photo.storageKey)).catch(() => null);
    if (!bytes) throw new NotFoundException('Không tìm thấy tệp ảnh.');
    if (photo.sha256 && sha256(bytes) !== photo.sha256) throw new InternalServerErrorException('Tệp lưu trữ không khớp mã băm (lỗi toàn vẹn) — báo quản trị.');
    const kind = detectContent(bytes);
    const type = kind === 'PNG' ? 'image/png' : kind === 'JPEG' ? 'image/jpeg' : (photo.mimeType ?? 'application/octet-stream');
    return { bytes, type };
  }

  private async itemsWithPhotos(album: AlbumRow) {
    const items = (await this.prisma.photoAlbumItem.findMany({ where: { albumId: album.id }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] })) as ItemRow[];
    const photos = await this.resolve(album.projectId, items);
    return items.map((item) => ({ item, photo: photos.get(`${item.sourceType}:${item.sourceId}`) ?? null }));
  }

  // ---------------------------------------------------------------- phía nội bộ

  private canManage(me: UserContext, projectId: string): boolean {
    return can(me, 'ALBUM_ANH_CHIA_SE', projectId) || can(me, 'KHO_HO_SO_CHIA_SE', projectId);
  }

  private requireManage(me: UserContext, projectId: string): void {
    if (!this.canManage(me, projectId)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền ALBUM_ANH_CHIA_SE).');
  }

  /** Dự án người dùng nội bộ xem được; không thì 404. */
  private async projectOr404(me: UserContext, projectId: string): Promise<void> {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không lập album.');
    const project = zUuid.safeParse(projectId).success ? await this.prisma.forUser(me).project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  /** Album thuộc dự án người dùng nội bộ xem được; không thì 404. */
  private async albumOr404(me: UserContext, albumId: string): Promise<AlbumRow> {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài chỉ mở album được chia sẻ cho mình.');
    const row = zUuid.safeParse(albumId).success ? await this.prisma.forUser(me).photoAlbum.findUnique({ where: { id: albumId } }) : null;
    if (!row) throw new NotFoundException(ALBUM_MISSING);
    return row;
  }

  @Get('du-an/:projectId/album-anh')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    await this.projectOr404(me, projectId);
    const rows = await this.prisma.photoAlbum.findMany({
      where: { projectId },
      include: { _count: { select: { items: true } }, shares: { select: { revokedAt: true, expiresAt: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const now = new Date();
    return {
      duocQuanLy: this.canManage(me, projectId),
      album: rows.map((row) => viewAlbum(row, { soAnh: row._count.items, soChiaSeConHieuLuc: row.shares.filter((share) => shareActive(share, now)).length })),
    };
  }

  @Post('du-an/:projectId/album-anh')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    await this.projectOr404(me, projectId);
    this.requireManage(me, projectId);
    const input = parseInput(AlbumInput, body);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.photoAlbum.create({
        data: { projectId, name: input.ten, periodFrom: input.tuNgay ?? null, periodTo: input.denNgay ?? null, note: input.ghiChu || null, createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'PhotoAlbum', entityId: created.id, action: 'TAO', projectId, userId: me.userId, after: { ten: created.name, tuNgay: input.tuNgay, denNgay: input.denNgay } });
      return created;
    });
    return viewAlbum(row, { soAnh: 0 });
  }

  /** Ảnh ứng viên để chọn vào album: ảnh 360 và ảnh hiện trường của dự án trong khoảng ngày (mặc định khoảng ngày của album nếu có). */
  @Get('du-an/:projectId/album-anh/anh-ung-vien')
  async candidates(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('tu') tu?: string, @Query('den') den?: string) {
    await this.projectOr404(me, projectId);
    this.requireManage(me, projectId);
    const range = parseInput(z.object({ tu: zDate.optional(), den: zDate.optional() }), { tu: tu || undefined, den: den || undefined });
    const window = dayRange(range.tu, range.den);
    const hasWindow = Boolean(window.gte || window.lt);
    const shot = vietnamDayRange(range.tu?.toISOString().slice(0, 10), range.den?.toISOString().slice(0, 10));
    const photos360 = await this.prisma.sitePhoto360.findMany({
      where: { projectId, ...(hasWindow ? { capturedOn: window } : {}) },
      orderBy: [{ capturedOn: 'desc' }, { spotKey: 'asc' }],
      take: CANDIDATE_LIMIT,
    });
    const fieldWhere: Prisma.AttachmentWhereInput = {
      projectId,
      entityType: { in: [...FIELD_PHOTO_OWNERS] },
      mimeType: { startsWith: 'image/' },
      ...(hasWindow ? { OR: [{ capturedAt: shot }, { capturedAt: null, createdAt: shot }] } : {}),
    };
    const field = await this.prisma.attachment.findMany({ where: fieldWhere, orderBy: { createdAt: 'desc' }, take: CANDIDATE_LIMIT });
    return {
      anh: [
        ...photos360.map((row) => ({ loai: 'ANH_360' as const, id: row.id, tenTep: row.fileName, ngayChup: row.capturedOn, moTa: [`Điểm ${row.spotKey}`, row.note].filter(Boolean).join(' — ') })),
        ...field.map((row) => ({ loai: 'ANH_HIEN_TRUONG' as const, id: row.id, tenTep: row.fileName, ngayChup: row.capturedAt ?? row.createdAt, nguon: row.entityType })),
      ],
      gioiHan: CANDIDATE_LIMIT,
    };
  }

  @Get('album-anh/:albumId')
  async detail(@CurrentUser() me: UserContext, @Param('albumId') albumId: string) {
    const album = await this.albumOr404(me, albumId);
    const manage = this.canManage(me, album.projectId);
    const entries = await this.itemsWithPhotos(album);
    const shares = manage ? ((await this.prisma.photoAlbumShare.findMany({ where: { albumId: album.id }, orderBy: { createdAt: 'desc' } })) as ShareRow[]) : [];
    const names = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: [...new Set(shares.map((share) => share.userId))] } }, select: { id: true, fullName: true } })).map((user) => [user.id, user.fullName]),
    );
    return viewAlbum(album, {
      duocQuanLy: manage,
      anh: entries.map(({ item, photo }) => ({
        id: item.id, loai: item.sourceType, nguonId: item.sourceId, chuThich: item.caption, thuTu: item.sortOrder,
        conTep: Boolean(photo), tenTep: photo?.tenTep ?? null, ngayChup: photo?.ngayChup ?? null, moTa: photo?.moTa ?? null,
      })),
      chiaSe: shares.map((share) => viewShare(share, { nguoiDung: names.get(share.userId) ?? null })),
    });
  }

  @Post('album-anh/:albumId/anh')
  async addItems(@CurrentUser() me: UserContext, @Param('albumId') albumId: string, @Body() body: unknown) {
    const album = await this.albumOr404(me, albumId);
    this.requireManage(me, album.projectId);
    const input = parseInput(AddItemsInput, body);
    const refs = input.anh.map((entry) => ({ sourceType: entry.loai, sourceId: entry.id }));
    const found = await this.resolve(album.projectId, refs);
    const missing = input.anh.filter((entry) => !found.has(`${entry.loai}:${entry.id}`));
    if (missing.length) throw new BadRequestException(`Có ${missing.length} ảnh không thuộc dự án này hoặc không phải ảnh 360, ảnh hiện trường.`);
    const existing = await this.prisma.photoAlbumItem.findMany({ where: { albumId: album.id }, select: { sourceType: true, sourceId: true, sortOrder: true } });
    const have = new Set(existing.map((row) => `${row.sourceType}:${row.sourceId}`));
    const fresh = input.anh.filter((entry, index, all) => !have.has(`${entry.loai}:${entry.id}`) && all.findIndex((other) => other.loai === entry.loai && other.id === entry.id) === index);
    if (existing.length + fresh.length > ALBUM_MAX_ITEMS) throw new BadRequestException(`Một album tối đa ${ALBUM_MAX_ITEMS} ảnh.`);
    let order = existing.reduce((max, row) => Math.max(max, row.sortOrder), 0);
    await this.prisma.$transaction(async (tx) => {
      if (fresh.length) {
        await tx.photoAlbumItem.createMany({
          data: fresh.map((entry) => ({ projectId: album.projectId, albumId: album.id, sourceType: entry.loai, sourceId: entry.id, caption: entry.chuThich || null, sortOrder: (order += 1), addedById: me.userId })),
        });
      }
      await writeAudit(tx, { entityType: 'PhotoAlbum', entityId: album.id, action: 'THEM_ANH', projectId: album.projectId, userId: me.userId, after: { anh: fresh.map((entry) => ({ loai: entry.loai, id: entry.id })) } });
    });
    return { daThem: fresh.length, boQuaTrung: input.anh.length - fresh.length };
  }

  @Delete('album-anh/:albumId/anh/:itemId')
  async removeItem(@CurrentUser() me: UserContext, @Param('albumId') albumId: string, @Param('itemId') itemId: string) {
    const album = await this.albumOr404(me, albumId);
    this.requireManage(me, album.projectId);
    const item = zUuid.safeParse(itemId).success ? await this.prisma.photoAlbumItem.findFirst({ where: { id: itemId, albumId: album.id } }) : null;
    if (!item) throw new NotFoundException('Không tìm thấy ảnh trong album.');
    await this.prisma.$transaction(async (tx) => {
      await tx.photoAlbumItem.delete({ where: { id: item.id } });
      await writeAudit(tx, { entityType: 'PhotoAlbum', entityId: album.id, action: 'BO_ANH', projectId: album.projectId, userId: me.userId, before: { loai: item.sourceType, id: item.sourceId } });
    });
    return { ok: true };
  }

  @Get('album-anh/:albumId/anh/:itemId/tep')
  async internalFile(@CurrentUser() me: UserContext, @Param('albumId') albumId: string, @Param('itemId') itemId: string): Promise<StreamableFile> {
    const album = await this.albumOr404(me, albumId);
    const item = zUuid.safeParse(itemId).success ? await this.prisma.photoAlbumItem.findFirst({ where: { id: itemId, albumId: album.id } }) : null;
    if (!item) throw new NotFoundException('Không tìm thấy ảnh trong album.');
    const photo = (await this.resolve(album.projectId, [item])).get(`${item.sourceType}:${item.sourceId}`);
    if (!photo) throw new NotFoundException('Ảnh gốc không còn.');
    const { bytes, type } = await this.readPhoto(photo);
    return new StreamableFile(bytes, { type, disposition: `inline; filename*=UTF-8''${encodeURIComponent(photo.tenTep)}` });
  }

  @Get('album-anh/:albumId/nguoi-nhan')
  async recipients(@CurrentUser() me: UserContext, @Param('albumId') albumId: string, @Query('q') q?: string) {
    const album = await this.albumOr404(me, albumId);
    this.requireManage(me, album.projectId);
    return pickablePeople(this.prisma, { external: true, excludeUserId: me.userId, projectId: album.projectId, roles: BEN_GIAM_SAT, q });
  }

  @Post('album-anh/:albumId/chia-se')
  async share(@CurrentUser() me: UserContext, @Param('albumId') albumId: string, @Body() body: unknown) {
    const album = await this.albumOr404(me, albumId);
    this.requireManage(me, album.projectId);
    const input = parseInput(ShareInput, body);
    const count = await this.prisma.photoAlbumItem.count({ where: { albumId: album.id } });
    if (!count) throw new BadRequestException('Album chưa có ảnh nào để chia sẻ.');
    const config = await generalConfig(this.prisma);
    const problem = shareExpiryProblem(input.hetHan, config.chiaSeToiDaNgay);
    if (problem) throw new BadRequestException(problem);
    const recipient = await this.prisma.user.findUnique({ where: { id: input.nguoiDungId }, select: { id: true, active: true, external: true, fullName: true } });
    if (!recipient || !recipient.active) throw new NotFoundException('Không tìm thấy người dùng.');
    if (!recipient.external) throw new BadRequestException('Album chỉ chia sẻ cho tài khoản ngoài. Người trong công ty xem album ngay trong phần mềm.');
    const role = await this.prisma.roleAssignment.findFirst({ where: { userId: recipient.id, role: { in: [...BEN_GIAM_SAT] }, projectId: album.projectId }, select: { id: true } });
    if (!role) throw new BadRequestException('Chỉ chia sẻ album cho chủ đầu tư, tư vấn giám sát của chính dự án này.');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.photoAlbumShare.create({
        data: { projectId: album.projectId, albumId: album.id, userId: recipient.id, canDownload: input.choTai, reason: input.lyDo, expiresAt: input.hetHan, sharedById: me.userId },
      });
      await writeAudit(tx, {
        entityType: 'PhotoAlbumShare', entityId: created.id, action: 'CHIA_SE_NGOAI', projectId: album.projectId, userId: me.userId,
        after: { albumId: album.id, nguoiDungId: recipient.id, choTai: input.choTai, hetHan: input.hetHan, lyDo: input.lyDo },
      });
      return created;
    });
    return viewShare(row, { nguoiDung: recipient.fullName });
  }

  @Post('album-anh/chia-se/:shareId/thu-hoi')
  async revoke(@CurrentUser() me: UserContext, @Param('shareId') shareId: string, @Body() body: unknown) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không thu hồi được chia sẻ.');
    const input = parseInput(RevokeInput, body ?? {});
    const row = zUuid.safeParse(shareId).success ? await this.prisma.forUser(me).photoAlbumShare.findUnique({ where: { id: shareId } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy chia sẻ.');
    if (row.sharedById !== me.userId && !this.canManage(me, row.projectId)) throw new ForbiddenException('Chỉ người đã chia sẻ hoặc người có quyền ALBUM_ANH_CHIA_SE thu hồi được.');
    if (row.revokedAt) throw new BadRequestException('Chia sẻ đã thu hồi.');
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.photoAlbumShare.update({ where: { id: row.id }, data: { revokedAt: new Date(), revokedById: me.userId } });
      await writeAudit(tx, { entityType: 'PhotoAlbumShare', entityId: row.id, action: 'THU_HOI_CHIA_SE', projectId: row.projectId, userId: me.userId, after: { lyDo: input.lyDo ?? null } });
      return result;
    });
    return viewShare(updated);
  }

  /** Lượt xem của người ngoài: đọc từ nhật ký truy cập (nhóm ALBUM_ANH_CHIA_SE_NGOAI) của album này, mới nhất trước. */
  @Get('album-anh/:albumId/luot-xem')
  async views(@CurrentUser() me: UserContext, @Param('albumId') albumId: string) {
    const album = await this.albumOr404(me, albumId);
    this.requireManage(me, album.projectId);
    const rows = await this.prisma.accessLog.findMany({
      where: { category: LOG_CATEGORY, projectId: album.projectId, detail: { path: ['albumId'], equals: album.id } },
      orderBy: { at: 'desc' },
      take: 500,
    });
    const names = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.userId).filter((id): id is string => Boolean(id)))] } }, select: { id: true, fullName: true } })).map((user) => [user.id, user.fullName]),
    );
    return rows.map((row) => {
      const detail = (row.detail ?? {}) as Record<string, unknown>;
      return { luc: row.at, nguoiDungId: row.userId, nguoiDung: (row.userId && names.get(row.userId)) || row.username, thaoTac: detail.thaoTac ?? null, anhId: detail.anhId ?? null, chiaSeId: detail.chiaSeId ?? null };
    });
  }
}
