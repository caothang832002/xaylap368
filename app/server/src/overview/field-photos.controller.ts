// TQ-4 (docs/58 D.3, D.6 số 5): thư viện ảnh hiện trường. Chỉ xem và tải. Không có đường dẫn sửa, xóa.
// Tải nén ghi nhật ký truy cập tại đây (PL-17). Đường dẫn không đặt tên xuat-excel và không kết thúc bằng /goi,
// cũng không khai báo trong SENSITIVE_ROUTES, để không ghi nhật ký hai lần.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Query, StreamableFile } from '@nestjs/common';
import JSZip from 'jszip';
import { z } from 'zod';
import { ExternalAllowed, externalAttachmentAllowed, MOI_TAI_KHOAN_NGOAI } from '../access/external-access.js';
import { AccessLogService } from '../access/access-log.service.js';
import type { UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { safeFileName, safePathPart, uniqueName } from '../completion/records-calc.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { ensureThumbnail } from './field-photo-thumbnail.js';
import {
  cameraPhotoClass,
  canReadFieldPhoto,
  entityTypesOf,
  FIELD_PHOTO_NOTE,
  FIELD_PHOTO_SOURCE_KEYS,
  FIELD_PHOTO_SOURCE_LABELS,
  FIELD_PHOTO_SOURCE_SLUG,
  groupByVietnamDay,
  HANG_MUC_ENTITY_TYPES,
  lookupCameraKinds,
  normalizeZipIds,
  pageDays,
  photoStorageKey,
  shotAt,
  shotBounds,
  sourceDocumentLabel,
  sourceDocumentPath,
  sourceOfEntity,
  vietnamDay,
  type CameraClass,
  type DayGroup,
  type FieldPhotoSource,
} from './field-photos.js';

const ListQuery = z.object({
  duAnId: zUuid.optional(),
  tuNgay: zDate.optional(),
  denNgay: zDate.optional(),
  truoc: zDate.optional(),
  nguon: z.enum(['NHAT_KY', 'NGHIEM_THU', 'TON_TAI', 'PHIEU_KHO', 'HOP_AN_TOAN', 'CAMERA']).optional(),
  hangMucId: zUuid.optional(),
  soNgay: z.coerce.number().int().min(1).max(31).default(7),
});

const listSelect = {
  id: true,
  projectId: true,
  entityType: true,
  entityId: true,
  fileName: true,
  mimeType: true,
  capturedAt: true,
  createdAt: true,
} satisfies Prisma.AttachmentSelect;

type ListRow = Prisma.AttachmentGetPayload<{ select: typeof listSelect }>;
type StoredPhoto = ListRow & { sha256: string; storageKey: string };

function cleanQuery(query: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed) out[key] = trimmed;
    } else if (value !== undefined && value !== null) out[key] = value;
  }
  return out;
}

function dayOf(date: Date | undefined): string | undefined {
  return date?.toISOString().slice(0, 10);
}

interface HangMuc {
  id: string;
  ma: string;
  ten: string;
}

@Controller()
export class FieldPhotosController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
  ) {}

  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Get('anh-hien-truong')
  async list(@CurrentUser() me: UserContext, @Query() query: Record<string, unknown>) {
    const parsed = parseInput(ListQuery, cleanQuery(query));
    const tuNgay = dayOf(parsed.tuNgay);
    const denNgay = dayOf(parsed.denNgay);
    const truoc = dayOf(parsed.truoc) ?? null;
    if (tuNgay && denNgay && tuNgay > denNgay) throw new BadRequestException('Khoảng ngày không hợp lệ.');
    const scoped = this.prisma.forUser(me);
    if (parsed.duAnId) {
      const project = await scoped.project.findUnique({ where: { id: parsed.duAnId }, select: { id: true } });
      if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    }
    const empty = { soNgay: parsed.soNgay, truoc, trangSau: null, ghiChu: FIELD_PHOTO_NOTE, ngay: [] as unknown[] };
    let types = entityTypesOf(parsed.nguon as FieldPhotoSource | undefined);
    let entityIds: string[] | undefined;
    if (parsed.hangMucId) {
      const node = await scoped.wbsNode.findUnique({ where: { id: parsed.hangMucId }, select: { id: true, projectId: true } });
      if (!node) throw new NotFoundException('Không tìm thấy hạng mục.');
      if (parsed.duAnId && node.projectId !== parsed.duAnId) throw new BadRequestException('Hạng mục không thuộc dự án đã chọn.');
      const hangTypes = types.filter((type) => (HANG_MUC_ENTITY_TYPES as readonly string[]).includes(type));
      if (hangTypes.length === 0) return empty;
      entityIds = await this.entityIdsForHangMuc(scoped, parsed.hangMucId, hangTypes);
      if (entityIds.length === 0) return empty;
      types = hangTypes;
    }
    const bounds = shotBounds({ tuNgay, denNgay, truoc: truoc ?? undefined });
    const where: Prisma.AttachmentWhereInput = {
      AND: [
        { mimeType: { startsWith: 'image/' } },
        { entityType: { in: types } },
        ...(parsed.duAnId ? [{ projectId: parsed.duAnId }] : []),
        ...(entityIds ? [{ entityId: { in: entityIds } }] : []),
        shotBoundsFilter(bounds),
      ],
    };
    const rows = await scoped.attachment.findMany({ where, select: listSelect });
    const { rows: visible, classes } = await this.keepReadable(me, scoped, rows);
    const paged = pageDays(groupByVietnamDay(visible.map((row) => ({ ...row, shotAt: shotAt(row) }))), parsed.soNgay);
    return { soNgay: parsed.soNgay, truoc, trangSau: paged.trangSau, ghiChu: FIELD_PHOTO_NOTE, ngay: await this.decorate(scoped, paged.groups, classes) };
  }

  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Get('anh-hien-truong/:id/thu-nho')
  async thumbnail(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const { row } = await this.loadPhoto(me, id);
    const content = await this.readChecked(row);
    const thumb = await ensureThumbnail(row.storageKey, content, row.mimeType);
    return new StreamableFile(thumb, { type: 'image/jpeg', disposition: 'inline' });
  }

  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Get('anh-hien-truong/:id/anh')
  async image(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const { row, cameraClass } = await this.loadPhoto(me, id);
    const content = await this.readChecked(row);
    await this.logCameraView(me, row, cameraClass);
    return new StreamableFile(content, {
      type: row.mimeType,
      disposition: `inline; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
    });
  }

  @HttpCode(200)
  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Post('anh-hien-truong/tai-nen')
  async zip(@CurrentUser() me: UserContext, @Body() body: unknown): Promise<StreamableFile> {
    const normalized = normalizeZipIds(body);
    if ('error' in normalized) throw new BadRequestException(normalized.error);
    const scoped = this.prisma.forUser(me);
    const found = await scoped.attachment.findMany({ where: { id: { in: normalized.ids } } });
    if (found.length !== normalized.ids.length || found.some((row) => !entityTypesOf().includes(row.entityType))) {
      throw new NotFoundException('Không tìm thấy ảnh.');
    }
    const { rows, classes } = await this.keepReadable(me, scoped, found);
    if (rows.length !== normalized.ids.length) throw new NotFoundException('Không tìm thấy ảnh.');
    const byId = new Map(rows.map((row) => [row.id, row]));
    const ordered = normalized.ids.map((id) => byId.get(id)!);
    if (ordered.some((row) => !row.mimeType.startsWith('image/'))) throw new BadRequestException('Chỉ nén được tệp ảnh.');
    const files: { row: StoredPhoto; content: Buffer }[] = [];
    for (const row of ordered) files.push({ row, content: await this.readChecked(row) });
    const projectIds = [...new Set(ordered.map((row) => row.projectId).filter((id): id is string => Boolean(id)))];
    const projects = await scoped.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true } });
    const codeOf = new Map(projects.map((project) => [project.id, project.code]));
    const zip = new JSZip();
    const used = new Map<string, Set<string>>();
    for (const file of files) {
      const day = vietnamDay(shotAt(file.row));
      const folder = `${day}/${safePathPart((file.row.projectId ? codeOf.get(file.row.projectId) : undefined) ?? 'du-an')}`;
      const names = used.get(folder) ?? new Set<string>();
      used.set(folder, names);
      const source = sourceOfEntity(file.row.entityType);
      const slug = source ? FIELD_PHOTO_SOURCE_SLUG[source] : 'anh';
      zip.file(`${folder}/${uniqueName(`${slug}-${safeFileName(file.row.fileName)}`, names)}`, file.content);
    }
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const oneProject = projectIds.length === 1 ? projectIds[0] : null;
    await this.accessLog.record({
      kind: 'XUAT_NHAY_CAM',
      userId: me.userId,
      username: me.username,
      category: 'ANH_HIEN_TRUONG',
      projectId: oneProject,
      method: 'POST',
      path: '/api/anh-hien-truong/tai-nen',
      detail: {
        soAnh: ordered.length,
        anhIds: ordered.map((row) => row.id),
        duAnIds: projectIds,
        coAnhCamera: ordered.some((row) => classes.get(row.id) === 'ANH_CAMERA'),
        pl: 'PL-17',
      },
    });
    return new StreamableFile(buffer, { type: 'application/zip', disposition: 'attachment; filename="anh-hien-truong.zip"' });
  }

  private async entityIdsForHangMuc(scoped: ScopedPrisma, hangMucId: string, types: string[]): Promise<string[]> {
    const wanted = new Set(types);
    const [acceptances, issues, vouchers, lines] = await Promise.all([
      wanted.has('AcceptanceRecord') ? scoped.acceptanceRecord.findMany({ where: { wbsNodeId: hangMucId }, select: { id: true } }) : [],
      wanted.has('SiteIssue') || wanted.has('SiteIssueFix') ? scoped.siteIssue.findMany({ where: { wbsNodeId: hangMucId }, select: { id: true } }) : [],
      wanted.has('StockVoucher') ? scoped.stockVoucher.findMany({ where: { wbsNodeId: hangMucId }, select: { id: true } }) : [],
      wanted.has('SiteDiary') ? scoped.siteDiaryWorkLine.findMany({ where: { wbsNodeId: hangMucId }, select: { diaryId: true } }) : [],
    ]);
    return [...new Set([...acceptances.map((row) => row.id), ...issues.map((row) => row.id), ...vouchers.map((row) => row.id), ...lines.map((row) => row.diaryId)])];
  }

  private async keepReadable<T extends { id: string; projectId: string | null; entityType: string; entityId: string }>(
    me: UserContext,
    scoped: ScopedPrisma,
    rows: T[],
  ): Promise<{ rows: T[]; classes: Map<string, CameraClass | null> }> {
    const eventIds = [...new Set(rows.filter((row) => row.entityType === 'CameraEvent').map((row) => row.entityId))];
    const kinds = await lookupCameraKinds(this.prisma, eventIds);
    const parents = await externalVisibleKeys(scoped, me, rows);
    const classes = new Map<string, CameraClass | null>();
    const kept: T[] = [];
    for (const row of rows) {
      const cameraClass = cameraPhotoClass(row.entityType, row.entityType === 'CameraEvent' ? (kinds.get(row.entityId) ?? null) : null);
      classes.set(row.id, cameraClass);
      if (!canReadFieldPhoto(me, row, cameraClass)) continue;
      if (parents && !parents.has(`${row.entityType}:${row.entityId}`)) continue;
      kept.push(row);
    }
    return { rows: kept, classes };
  }

  private async loadPhoto(me: UserContext, id: string): Promise<{ row: StoredPhoto; cameraClass: CameraClass | null }> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy ảnh.');
    const scoped = this.prisma.forUser(me);
    const row = await scoped.attachment.findUnique({ where: { id } });
    if (!row || !entityTypesOf().includes(row.entityType)) throw new NotFoundException('Không tìm thấy ảnh.');
    const { rows, classes } = await this.keepReadable(me, scoped, [row]);
    if (rows.length === 0) throw new NotFoundException('Không tìm thấy ảnh.');
    return { row, cameraClass: classes.get(row.id) ?? null };
  }

  private async readChecked(row: { storageKey: string; sha256: string }): Promise<Buffer> {
    let content: Buffer;
    try {
      content = await readFile(join(uploadDir(), photoStorageKey(row)));
    } catch {
      throw new NotFoundException('Không tìm thấy nội dung tệp trong kho lưu trữ.');
    }
    if (sha256(content) !== row.sha256) throw new BadRequestException('Tệp đã bị thay đổi so với lúc tải lên (mã băm không khớp).');
    return content;
  }

  /** Xem ảnh camera có người: ghi nhật ký trước khi trả byte. Ghi lỗi thì không trả ảnh. */
  private async logCameraView(me: UserContext, row: { id: string; projectId: string | null }, cameraClass: CameraClass | null): Promise<void> {
    if (cameraClass !== 'ANH_CAMERA') return;
    await this.accessLog.record({
      kind: 'XEM_NHAY_CAM',
      userId: me.userId,
      username: me.username,
      category: 'ANH_CAMERA',
      projectId: row.projectId,
      method: 'GET',
      path: `/api/anh-hien-truong/${row.id}/anh`,
      detail: { anhId: row.id, nhom: 'ANH_CAMERA', pl: 'PL-17' },
    });
  }

  private async decorate(scoped: ScopedPrisma, groups: DayGroup<ListRow & { shotAt: Date }>[], classes: Map<string, CameraClass | null>) {
    const photos = groups.flatMap((group) => group.anh);
    const idsOf = (type: string) => [...new Set(photos.filter((photo) => photo.entityType === type).map((photo) => photo.entityId))];
    const diaryIds = idsOf('SiteDiary');
    const issueIds = [...new Set(photos.filter((photo) => photo.entityType === 'SiteIssue' || photo.entityType === 'SiteIssueFix').map((photo) => photo.entityId))];
    const acceptanceIds = idsOf('AcceptanceRecord');
    const voucherIds = idsOf('StockVoucher');
    const projectIds = [...new Set(photos.map((photo) => photo.projectId).filter((id): id is string => Boolean(id)))];
    const [diaries, issues, acceptances, vouchers, lines, projects] = await Promise.all([
      diaryIds.length ? scoped.siteDiary.findMany({ where: { id: { in: diaryIds } }, select: { id: true, date: true } }) : [],
      issueIds.length ? scoped.siteIssue.findMany({ where: { id: { in: issueIds } }, select: { id: true, number: true, wbsNodeId: true } }) : [],
      acceptanceIds.length ? scoped.acceptanceRecord.findMany({ where: { id: { in: acceptanceIds } }, select: { id: true, number: true, wbsNodeId: true } }) : [],
      voucherIds.length ? scoped.stockVoucher.findMany({ where: { id: { in: voucherIds } }, select: { id: true, number: true, wbsNodeId: true } }) : [],
      diaryIds.length ? scoped.siteDiaryWorkLine.findMany({ where: { diaryId: { in: diaryIds }, NOT: { wbsNodeId: null } }, select: { diaryId: true, wbsNodeId: true } }) : [],
      projectIds.length ? scoped.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } }) : [],
    ]);
    const wbsIds = new Set<string>();
    for (const line of lines) if (line.wbsNodeId) wbsIds.add(line.wbsNodeId);
    for (const row of [...issues, ...acceptances, ...vouchers]) if (row.wbsNodeId) wbsIds.add(row.wbsNodeId);
    const nodes = wbsIds.size ? await scoped.wbsNode.findMany({ where: { id: { in: [...wbsIds] } }, select: { id: true, code: true, name: true } }) : [];
    const nodeOf = new Map(nodes.map((node) => [node.id, { id: node.id, ma: node.code, ten: node.name } satisfies HangMuc]));
    const hangOfDiary = new Map<string, HangMuc[]>();
    for (const line of lines) {
      if (!line.wbsNodeId) continue;
      const node = nodeOf.get(line.wbsNodeId);
      if (!node) continue;
      const list = hangOfDiary.get(line.diaryId) ?? [];
      if (!list.some((item) => item.id === node.id)) list.push(node);
      hangOfDiary.set(line.diaryId, list);
    }
    const diaryOf = new Map(diaries.map((row) => [row.id, row]));
    const issueOf = new Map(issues.map((row) => [row.id, row]));
    const acceptanceOf = new Map(acceptances.map((row) => [row.id, row]));
    const voucherOf = new Map(vouchers.map((row) => [row.id, row]));
    const projectOf = new Map(projects.map((row) => [row.id, row]));
    const hangOf = (photo: ListRow): HangMuc[] => {
      const one = (id: string | null | undefined) => (id && nodeOf.get(id) ? [nodeOf.get(id)!] : []);
      if (photo.entityType === 'SiteDiary') return [...(hangOfDiary.get(photo.entityId) ?? [])].sort((a, b) => a.ma.localeCompare(b.ma, 'vi'));
      if (photo.entityType === 'SiteIssue' || photo.entityType === 'SiteIssueFix') return one(issueOf.get(photo.entityId)?.wbsNodeId);
      if (photo.entityType === 'AcceptanceRecord') return one(acceptanceOf.get(photo.entityId)?.wbsNodeId);
      if (photo.entityType === 'StockVoucher') return one(voucherOf.get(photo.entityId)?.wbsNodeId);
      return [];
    };
    const view = (photo: ListRow) => {
      const source = sourceOfEntity(photo.entityType) ?? FIELD_PHOTO_SOURCE_KEYS[0];
      const cameraClass = classes.get(photo.id) ?? null;
      const project = photo.projectId ? projectOf.get(photo.projectId) : undefined;
      const info = photo.entityType === 'SiteDiary'
        ? { date: diaryOf.get(photo.entityId)?.date ?? null }
        : photo.entityType === 'AcceptanceRecord'
          ? { number: acceptanceOf.get(photo.entityId)?.number ?? null }
          : photo.entityType === 'SiteIssue' || photo.entityType === 'SiteIssueFix'
            ? { number: issueOf.get(photo.entityId)?.number ?? null }
            : photo.entityType === 'StockVoucher'
              ? { number: voucherOf.get(photo.entityId)?.number ?? null }
              : {};
      return {
        id: photo.id,
        tenTep: photo.fileName,
        loaiMime: photo.mimeType,
        nguon: source,
        tenNguon: FIELD_PHOTO_SOURCE_LABELS[source],
        duAnId: photo.projectId,
        maDuAn: project?.code ?? '',
        tenDuAn: project?.name ?? '',
        hangMuc: hangOf(photo),
        thoiDiemChup: photo.capturedAt ? photo.capturedAt.toISOString() : null,
        lucTai: photo.createdAt.toISOString(),
        thuNho: `/anh-hien-truong/${photo.id}/thu-nho`,
        anh: `/anh-hien-truong/${photo.id}/anh`,
        chungTu: {
          loai: source,
          id: photo.entityId,
          duongDan: photo.projectId ? sourceDocumentPath(photo.entityType, photo.entityId, photo.projectId) : null,
          nhan: sourceDocumentLabel(photo.entityType, { ...info, cameraClass }),
        },
        nhomCamera: cameraClass,
      };
    };
    return groups.map((group) => ({ ngay: group.ngay, anh: group.anh.map(view) }));
  }
}

function shotBoundsFilter(bounds: { gte?: Date; lt?: Date }): Prisma.AttachmentWhereInput {
  const range: Prisma.DateTimeFilter = {};
  if (bounds.gte) range.gte = bounds.gte;
  if (bounds.lt) range.lt = bounds.lt;
  if (!bounds.gte && !bounds.lt) return {};
  return { OR: [{ capturedAt: range }, { AND: [{ capturedAt: null }, { createdAt: range }] }] };
}

/** null = người trong công ty, không lọc thêm. Tập khóa "loại:mã" chứng từ tài khoản ngoài còn thấy được. */
async function externalVisibleKeys(scoped: ScopedPrisma, ctx: UserContext, rows: { entityType: string; entityId: string }[]): Promise<Set<string> | null> {
  if (!ctx.external) return null;
  const visible = new Set<string>();
  const ids = (types: string[]) => [...new Set(rows.filter((row) => types.includes(row.entityType) && externalAttachmentAllowed(ctx, row.entityType, 'read')).map((row) => row.entityId))];
  const diaryIds = ids(['SiteDiary']);
  if (diaryIds.length) {
    const found = await scoped.siteDiary.findMany({ where: { id: { in: diaryIds } }, select: { id: true } });
    for (const row of found) visible.add(`SiteDiary:${row.id}`);
  }
  const acceptanceIds = ids(['AcceptanceRecord']);
  if (acceptanceIds.length) {
    const found = await scoped.acceptanceRecord.findMany({ where: { id: { in: acceptanceIds } }, select: { id: true } });
    for (const row of found) visible.add(`AcceptanceRecord:${row.id}`);
  }
  const issueIds = ids(['SiteIssue', 'SiteIssueFix']);
  if (issueIds.length) {
    const found = await scoped.siteIssue.findMany({ where: { id: { in: issueIds } }, select: { id: true } });
    const ok = new Set(found.map((row) => row.id));
    for (const row of rows) {
      if ((row.entityType === 'SiteIssue' || row.entityType === 'SiteIssueFix') && ok.has(row.entityId) && externalAttachmentAllowed(ctx, row.entityType, 'read')) {
        visible.add(`${row.entityType}:${row.entityId}`);
      }
    }
  }
  const stockIds = ids(['StockVoucher']);
  if (stockIds.length) {
    const found = await scoped.stockVoucher.findMany({ where: { id: { in: stockIds } }, select: { id: true } });
    for (const row of found) visible.add(`StockVoucher:${row.id}`);
  }
  return visible;
}
