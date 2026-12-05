// M27-1 (docs/58 mục F): hồ sơ dự án — cây mẫu, thư mục, tài liệu có phiên bản, tìm, tự gom, gói nén.
// Màn hình là việc M27-2. Trạng thái các bên là việc M27-3.
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { ExternalAllowed, BEN_THI_CONG_NGOAI } from '../access/external-access.js';
import { PERMISSIONS } from '../access/permissions.js';
import type { UserContext } from '../access/user-context.js';
import { MAX_BYTES } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import type { DocumentDirection, ProjectDocumentStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { collectFolder, type CollectedItem } from './collect.js';
import {
  acceptedTemplate,
  defaultDossierNodes,
  DOSSIER_TEMPLATE_KEY,
  dossierTemplateNodes,
  seedMissingDossierFolders,
  templateValue,
} from './folder-template.js';
import {
  externalFoldersEnabled,
  folderIsVisible,
  foldersOf,
  moveCreatesCycle,
  permissionAllows,
  visibleFolders,
  type DossierFolderRow,
} from './visibility.js';
import { confidentialityWhere, grantedFolderIds, loadDocAccess } from '../doc-store/access.js';
import { storeUpload, type UploadedBlob } from './store-file.js';
import { docTypes } from '../doc-store/config.js';
import { buildDossierZip } from './zip.js';

const FOLDER_MISSING = 'Không tìm thấy thư mục.';
const DOCUMENT_MISSING = 'Không tìm thấy tài liệu.';
const READ_ONLY_COLLECT = 'Thư mục tự gom chỉ để xem, không tải tệp vào đây.';
const EXTERNAL_CLOSED = 'Dự án chưa mở hồ sơ cho tài khoản ngoài.';
const EXTERNAL_NO_UPLOAD = 'Thư mục này không cho tài khoản ngoài tải tệp lên.';

const directionEnum = z.enum(['DEN', 'DI', 'NOI_BO']);
const roleEnum = z.enum(['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU']);

const CreateFolderInput = z.object({
  ten: z.string().trim().min(1).max(200),
  chaId: zUuid.nullable().optional(),
  thuTu: z.number().int().min(0).max(100_000).optional(),
});

const PatchFolderInput = z.object({
  ten: z.string().trim().min(1).max(200).optional(),
  chaId: zUuid.nullable().optional(),
  thuTu: z.number().int().min(0).max(100_000).optional(),
  vaiTroNgoai: z.array(roleEnum).max(3).optional(),
  quyenXem: z.string().trim().min(1).max(80).nullable().optional(),
  ngoaiDuocTaiLen: z.boolean().optional(),
});

const UploadInput = z.object({
  thuMucId: zUuid,
  ten: z.string().trim().min(1).max(300),
  moTa: z.string().trim().max(2000).optional(),
  soVanBan: z.string().trim().max(100).optional(),
  ngayVanBan: zDate.optional(),
  noiBanHanh: z.string().trim().max(300).optional(),
  chieu: directionEnum.optional(),
  nhan: z.string().max(2000).optional(),
  ghiChu: z.string().trim().max(1000).optional(),
  // M28-1 (docs/61 mục 3.2, 3.3): loại hồ sơ và độ mật nội bộ. Trống = mặc định của thư mục, rồi BINH_THUONG.
  loai: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).optional(),
  doMat: z.enum(['BINH_THUONG', 'HAN_CHE', 'MAT']).optional(),
  trichYeu: z.string().trim().max(2000).optional(),
  nguoiKy: z.string().trim().max(200).optional(),
});

const VersionInput = z.object({ ghiChu: z.string().trim().max(1000).optional() });

const PatchDocumentInput = z.object({
  ten: z.string().trim().min(1).max(300).optional(),
  moTa: z.string().trim().max(2000).nullable().optional(),
  soVanBan: z.string().trim().max(100).nullable().optional(),
  ngayVanBan: zDate.nullable().optional(),
  noiBanHanh: z.string().trim().max(300).nullable().optional(),
  chieu: directionEnum.nullable().optional(),
  nhan: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
});

const CancelInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do hủy.').max(1000) });
const OpenExternalInput = z.object({ bat: z.boolean() });


interface DocumentRow {
  id: string;
  folderId: string;
  name: string;
  description: string | null;
  documentNumber: string | null;
  documentDate: Date | null;
  issuedBy: string | null;
  direction: DocumentDirection | null;
  labels: string[];
  status: ProjectDocumentStatus;
  cancelReason: string | null;
  versions: { id: string; versionNumber: number; changeNote: string | null; uploadedById: string | null; createdAt: Date }[];
}

function uuidOr404(id: string, message: string): void {
  if (!zUuid.safeParse(id).success) throw new NotFoundException(message);
}

function labelsOf(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  const parts = [...new Set(raw.split(',').map((item) => item.trim()).filter(Boolean))];
  if (parts.length > 20) throw new BadRequestException('Tối đa 20 nhãn.');
  if (parts.some((item) => item.length > 50)) throw new BadRequestException('Mỗi nhãn tối đa 50 ký tự.');
  return parts;
}

function blankToUndefined(body: unknown): unknown {
  if (!body || typeof body !== 'object') return body;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    if (typeof value === 'string') {
      if (value.trim()) out[key] = value.trim();
    } else if (value !== undefined) out[key] = value;
  }
  return out;
}

function viewFolder(folder: DossierFolderRow, parentInTree: boolean) {
  return {
    id: folder.id,
    maMau: folder.templateCode,
    ten: folder.name,
    chaId: parentInTree ? folder.parentId : null,
    thuTu: folder.sortOrder,
    loai: folder.kind,
    tuGom: folder.collectKind,
    vaiTroNgoai: folder.externalRoles,
    quyenXem: folder.requiredPermission,
    ngoaiDuocTaiLen: folder.externalUpload,
    chiDoc: folder.kind === 'TU_GOM',
  };
}

function publicCollected(item: CollectedItem) {
  return {
    nguon: item.nguon,
    ten: item.ten,
    lienKet: item.lienKet,
    tep: item.tep.map(({ id, tenTep, sha256: hash, kichThuoc }) => ({ id, tenTep, sha256: hash, kichThuoc })),
  };
}

/** M28-2 (docs/61 mục 4.3): tài liệu đã ban hành, loại có khóa — không thêm phiên bản, không sửa mô tả, không hủy ở nhánh dự án. */
const LOCKED_MESSAGE = 'Tài liệu đã ban hành và khóa — không thêm phiên bản, không sửa, không hủy. Muốn thay thì lập tài liệu mới và đánh dấu thay thế.';

@Controller()
export class DossiersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
  ) {}

  /** M28-2: tài liệu đã ban hành mà loại có khóa (loại không còn trong cấu hình: coi như có khóa). */
  private async isLocked(document: { issuedAt: Date | null; docTypeCode: string | null }): Promise<boolean> {
    if (!document.issuedAt) return false;
    const type = document.docTypeCode ? (await docTypes(this.prisma)).find((item) => item.ma === document.docTypeCode) : undefined;
    return type ? type.khoaKhiBanHanh : true;
  }

  /** M28-1 (docs/61 mục 4.9): lớp 3 — độ mật nội bộ. Lớp 1, 2 (phạm vi dự án, quyền thư mục) kiểm theo cách của M27. */
  private async confidential(me: UserContext, folders: readonly DossierFolderRow[]) {
    const access = await loadDocAccess(this.prisma, me);
    return confidentialityWhere(access, grantedFolderIds(access, folders));
  }

  @Get('cau-hinh/ho-so-du-an/cay-mau')
  async getTemplate() {
    return { nut: await dossierTemplateNodes(this.prisma), macDinh: defaultDossierNodes() };
  }

  @Put('cau-hinh/ho-so-du-an/cay-mau')
  async putTemplate(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'HO_SO_MAU_SUA', null);
    const nodes = acceptedTemplate(body);
    const before = await dossierTemplateNodes(this.prisma);
    const value = templateValue(nodes);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: DOSSIER_TEMPLATE_KEY }, create: { key: DOSSIER_TEMPLATE_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: DOSSIER_TEMPLATE_KEY, action: 'SUA', projectId: null, userId: me.userId, before: { nut: before }, after: value });
    });
    return { nut: nodes };
  }

  private async open(me: UserContext, projectId: string) {
    uuidOr404(projectId, 'Không tìm thấy dự án.');
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const externalOpen = await externalFoldersEnabled(scoped, projectId);
    if (me.external && !externalOpen) throw new ForbiddenException(EXTERNAL_CLOSED);
    return { scoped, externalOpen };
  }

  private async folderOr404(me: UserContext, projectId: string, folderId: string, externalOpen: boolean, folders: DossierFolderRow[]): Promise<DossierFolderRow> {
    uuidOr404(folderId, FOLDER_MISSING);
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const folder = byId.get(folderId);
    if (!folder || folder.projectId !== projectId || !folderIsVisible(me, projectId, folder, byId, externalOpen)) throw new NotFoundException(FOLDER_MISSING);
    return folder;
  }

  private async documentOr404(scoped: ReturnType<PrismaService['forUser']>, me: UserContext, projectId: string, documentId: string, externalOpen: boolean, folders: DossierFolderRow[]) {
    uuidOr404(documentId, DOCUMENT_MISSING);
    const document = await scoped.projectDocument.findFirst({
      where: { id: documentId, projectId, AND: [await this.confidential(me, folders)] },
      include: { versions: { orderBy: { versionNumber: 'asc' } } },
    });
    if (!document) throw new NotFoundException(DOCUMENT_MISSING);
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const folder = byId.get(document.folderId);
    if (!folder || !folderIsVisible(me, projectId, folder, byId, externalOpen)) throw new NotFoundException(DOCUMENT_MISSING);
    return { document, folder };
  }

  /** M27-2: danh sách cần tên người tải và loại tệp để hiện cột "người" và xem trước ảnh, PDF. */
  private shapeDocument(
    document: DocumentRow,
    fileOf: Map<string, { id: string; fileName: string; mimeType: string; sha256: string; size: number }>,
    names: Map<string, string>,
  ) {
    return {
      id: document.id,
      ten: document.name,
      moTa: document.description,
      soVanBan: document.documentNumber,
      ngayVanBan: document.documentDate,
      noiBanHanh: document.issuedBy,
      chieu: document.direction,
      nhan: document.labels,
      trangThai: document.status,
      lyDoHuy: document.cancelReason,
      thuMucId: document.folderId,
      phienBan: document.versions.map((version) => {
        const file = fileOf.get(version.id);
        return {
          id: version.id,
          so: version.versionNumber,
          ghiChu: version.changeNote,
          tep: file ? { id: file.id, tenTep: file.fileName, sha256: file.sha256, kichThuoc: file.size, loaiTep: file.mimeType } : null,
          nguoiTaiId: version.uploadedById,
          nguoi: version.uploadedById ? (names.get(version.uploadedById) ?? null) : null,
          luc: version.createdAt,
        };
      }),
    };
  }

  private async viewDocuments(scoped: ReturnType<PrismaService['forUser']>, documents: DocumentRow[]) {
    const ids = documents.flatMap((document) => document.versions.map((version) => version.id));
    const files = ids.length
      ? await scoped.attachment.findMany({
        where: { entityType: 'ProjectDocumentVersion', entityId: { in: ids } },
        select: { id: true, entityId: true, fileName: true, mimeType: true, sha256: true, size: true },
      })
      : [];
    const fileOf = new Map(files.map((file) => [file.entityId, file]));
    const uploaderIds = [...new Set(documents.flatMap((document) => document.versions.flatMap((version) => (version.uploadedById ? [version.uploadedById] : []))))];
    const people = uploaderIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: uploaderIds } }, select: { id: true, fullName: true } })
      : [];
    const names = new Map(people.map((person) => [person.id, person.fullName]));
    return documents.map((document) => this.shapeDocument(document, fileOf, names));
  }

  private async viewDocument(scoped: ReturnType<PrismaService['forUser']>, document: DocumentRow) {
    const [view] = await this.viewDocuments(scoped, [document]);
    return view!;
  }

  private assertCanUpload(me: UserContext, projectId: string, folder: DossierFolderRow): void {
    if (folder.kind === 'TU_GOM') throw new BadRequestException(READ_ONLY_COLLECT);
    if (me.external) {
      if (!folder.externalUpload) throw new ForbiddenException(EXTERNAL_NO_UPLOAD);
      return;
    }
    requirePermission(me, 'HO_SO_DU_AN_SUA', projectId);
  }

  private async store(file: UploadedBlob | undefined) {
    return storeUpload(file);
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('du-an/:projectId/ho-so/thu-muc')
  async tree(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const { scoped, externalOpen } = await this.open(me, projectId);
    const visible = visibleFolders(me, projectId, await foldersOf(scoped, projectId), externalOpen);
    const ids = new Set(visible.map((folder) => folder.id));
    return visible.map((folder) => viewFolder(folder, folder.parentId != null && ids.has(folder.parentId)));
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('du-an/:projectId/ho-so/thu-muc/:folderId')
  async folder(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('folderId') folderId: string) {
    const { scoped, externalOpen } = await this.open(me, projectId);
    const folders = await foldersOf(scoped, projectId);
    const folder = await this.folderOr404(me, projectId, folderId, externalOpen, folders);
    const documents = await scoped.projectDocument.findMany({
      where: { projectId, folderId: folder.id, AND: [await this.confidential(me, folders)] },
      include: { versions: { orderBy: { versionNumber: 'asc' } } },
      orderBy: { name: 'asc' },
    });
    const collected = folder.kind === 'TU_GOM' ? await collectFolder(scoped, me, projectId, folder) : [];
    return {
      thuMuc: viewFolder(folder, true),
      taiLieu: await this.viewDocuments(scoped, documents),
      tuGom: collected.map(publicCollected),
    };
  }

  @Post('du-an/:projectId/ho-so/thu-muc')
  async createFolder(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const { scoped, externalOpen } = await this.open(me, projectId);
    requirePermission(me, 'HO_SO_DU_AN_SUA', projectId);
    const input = parseInput(CreateFolderInput, body);
    const folders = await foldersOf(scoped, projectId);
    let parentId: string | null = null;
    if (input.chaId) {
      const parent = await this.folderOr404(me, projectId, input.chaId, externalOpen, folders);
      if (parent.kind === 'TU_GOM') throw new BadRequestException('Không tạo thư mục con trong thư mục tự gom.');
      parentId = parent.id;
    }
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.projectFolder.create({
        data: {
          projectId,
          templateCode: null,
          name: input.ten,
          parentId,
          sortOrder: input.thuTu ?? 0,
          kind: 'THUONG',
          collectKind: null,
          externalRoles: [],
          requiredPermission: null,
          externalUpload: false,
          createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'ProjectFolder', entityId: row.id, action: 'TAO', projectId, userId: me.userId, after: { ten: row.name, chaId: parentId } });
      return row;
    });
    return viewFolder(created, parentId != null);
  }

  @Patch('du-an/:projectId/ho-so/thu-muc/:folderId')
  async patchFolder(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('folderId') folderId: string, @Body() body: unknown) {
    const { scoped, externalOpen } = await this.open(me, projectId);
    requirePermission(me, 'HO_SO_DU_AN_QUAN_LY', projectId);
    const input = parseInput(PatchFolderInput, body);
    if (input.quyenXem && !(PERMISSIONS as readonly string[]).includes(input.quyenXem)) {
      throw new BadRequestException(`Quyền xem "${input.quyenXem}" không có trong hệ thống.`);
    }
    const folders = await foldersOf(scoped, projectId);
    const folder = await this.folderOr404(me, projectId, folderId, externalOpen, folders);
    if (folder.kind === 'TU_GOM' && input.ngoaiDuocTaiLen) throw new BadRequestException('Thư mục tự gom không nhận tệp tải lên.');
    let parentId = folder.parentId;
    if (input.chaId !== undefined) {
      if (input.chaId) {
        const parent = folders.find((item) => item.id === input.chaId);
        if (!parent || !folderIsVisible(me, projectId, parent, new Map(folders.map((item) => [item.id, item])), externalOpen)) throw new NotFoundException(FOLDER_MISSING);
        if (parent.kind === 'TU_GOM') throw new BadRequestException('Không đưa thư mục vào thư mục tự gom.');
      }
      if (moveCreatesCycle(folders, folder.id, input.chaId)) throw new BadRequestException('Không chuyển thư mục vào chính nó hoặc thư mục con của nó.');
      parentId = input.chaId;
    }
    const data = {
      name: input.ten,
      parentId,
      sortOrder: input.thuTu,
      externalRoles: input.vaiTroNgoai ? [...new Set(input.vaiTroNgoai)] : undefined,
      requiredPermission: input.quyenXem,
      externalUpload: input.ngoaiDuocTaiLen,
    };
    const updated = await scoped.$transaction(async (tx) => {
      const row = await tx.projectFolder.update({ where: { id: folder.id }, data });
      await writeAudit(tx, { entityType: 'ProjectFolder', entityId: folder.id, action: 'SUA', projectId, userId: me.userId, before: viewFolder(folder, true), after: data });
      return row;
    });
    return viewFolder(updated, true);
  }

  @Post('du-an/:projectId/ho-so/bo-sung-tu-mau')
  async supplement(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const { scoped } = await this.open(me, projectId);
    requirePermission(me, 'HO_SO_DU_AN_QUAN_LY', projectId);
    const added = await scoped.$transaction(async (tx) => {
      const codes = await seedMissingDossierFolders(tx as never, projectId, me.userId);
      await writeAudit(tx, { entityType: 'Project', entityId: projectId, action: 'BO_SUNG_HO_SO_MAU', projectId, userId: me.userId, after: { ma: codes } });
      return codes;
    });
    return { them: added.length, ma: added };
  }

  @Put('du-an/:projectId/ho-so/mo-cho-ngoai')
  async openExternal(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const { scoped } = await this.open(me, projectId);
    requirePermission(me, 'HO_SO_DU_AN_QUAN_LY', projectId);
    const input = parseInput(OpenExternalInput, body);
    await scoped.$transaction(async (tx) => {
      const before = await tx.externalAccessSetting.findUnique({ where: { projectId }, select: { externalFolders: true } });
      await tx.externalAccessSetting.upsert({
        where: { projectId },
        create: { projectId, externalFolders: input.bat, updatedById: me.userId },
        update: { externalFolders: input.bat, updatedById: me.userId },
      });
      await writeAudit(tx, {
        entityType: 'ExternalAccessSetting', entityId: projectId, action: 'MO_HO_SO_NGOAI', projectId, userId: me.userId,
        before: { bat: before?.externalFolders ?? false }, after: { bat: input.bat },
      });
      await tx.accessLog.create({
        data: {
          kind: 'DOI_QUYEN', userId: me.userId, username: me.username, projectId,
          detail: { thaoTac: 'MO_HO_SO_NGOAI', bat: input.bat },
        },
      });
    });
    return { bat: input.bat };
  }

  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Post('du-an/:projectId/ho-so/tai-lieu')
  async upload(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @UploadedFile() file: UploadedBlob | undefined, @Body() body: unknown) {
    const { scoped, externalOpen } = await this.open(me, projectId);
    const input = parseInput(UploadInput, blankToUndefined(body));
    const folders = await foldersOf(scoped, projectId);
    const folder = await this.folderOr404(me, projectId, input.thuMucId, externalOpen, folders);
    this.assertCanUpload(me, projectId, folder);
    const stored = await this.store(file);
    const labels = labelsOf(input.nhan);
    const id = await scoped.$transaction(async (tx) => {
      const document = await tx.projectDocument.create({
        data: {
          projectId,
          folderId: folder.id,
          name: input.ten,
          description: input.moTa ?? null,
          documentNumber: input.soVanBan ?? null,
          documentDate: input.ngayVanBan ?? null,
          issuedBy: input.noiBanHanh ?? null,
          direction: input.chieu ?? null,
          labels,
          createdById: me.userId,
          docTypeCode: input.loai ?? folder.defaultDocType ?? null,
          confidentiality: me.external ? 'BINH_THUONG' : (input.doMat ?? folder.defaultConfidentiality ?? 'BINH_THUONG'),
          summary: input.trichYeu ?? null,
          signerName: input.nguoiKy ?? null,
        },
      });
      const version = await tx.projectDocumentVersion.create({
        data: { projectId, documentId: document.id, versionNumber: 1, changeNote: input.ghiChu ?? null, uploadedById: me.userId },
      });
      await tx.attachment.create({
        data: {
          projectId, entityType: 'ProjectDocumentVersion', entityId: version.id, fileName: stored.fileName,
          mimeType: stored.mimeType, size: stored.size, sha256: stored.hash, storageKey: stored.storageKey, uploadedById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'ProjectDocument', entityId: document.id, action: 'TAI_LEN', projectId, userId: me.userId, after: { ten: input.ten, sha256: stored.hash, thuMucId: folder.id } });
      return document.id;
    });
    const { document } = await this.documentOr404(scoped, me, projectId, id, externalOpen, folders);
    return this.viewDocument(scoped, document);
  }

  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Post('du-an/:projectId/ho-so/tai-lieu/:documentId/phien-ban')
  async addVersion(
    @CurrentUser() me: UserContext,
    @Param('projectId') projectId: string,
    @Param('documentId') documentId: string,
    @UploadedFile() file: UploadedBlob | undefined,
    @Body() body: unknown,
  ) {
    const { scoped, externalOpen } = await this.open(me, projectId);
    const input = parseInput(VersionInput, blankToUndefined(body));
    const folders = await foldersOf(scoped, projectId);
    const { document, folder } = await this.documentOr404(scoped, me, projectId, documentId, externalOpen, folders);
    this.assertCanUpload(me, projectId, folder);
    if (document.status !== 'HIEN_HANH') throw new BadRequestException('Tài liệu không còn hiệu lực, không thêm phiên bản.');
    if (await this.isLocked(document)) throw new BadRequestException(LOCKED_MESSAGE);
    const stored = await this.store(file);
    await scoped.$transaction(async (tx) => {
      const current = await tx.projectDocument.findUnique({ where: { id: document.id }, select: { status: true } });
      if (current?.status !== 'HIEN_HANH') throw new BadRequestException('Tài liệu không còn hiệu lực, không thêm phiên bản.');
      const last = await tx.projectDocumentVersion.aggregate({ where: { documentId: document.id }, _max: { versionNumber: true } });
      const version = await tx.projectDocumentVersion.create({
        data: { projectId, documentId: document.id, versionNumber: (last._max.versionNumber ?? 0) + 1, changeNote: input.ghiChu ?? null, uploadedById: me.userId },
      });
      await tx.attachment.create({
        data: {
          projectId, entityType: 'ProjectDocumentVersion', entityId: version.id, fileName: stored.fileName,
          mimeType: stored.mimeType, size: stored.size, sha256: stored.hash, storageKey: stored.storageKey, uploadedById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'ProjectDocument', entityId: document.id, action: 'THEM_PHIEN_BAN', projectId, userId: me.userId, after: { so: version.versionNumber, sha256: stored.hash } });
    });
    const again = await this.documentOr404(scoped, me, projectId, document.id, externalOpen, folders);
    return this.viewDocument(scoped, again.document);
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('du-an/:projectId/ho-so/tai-lieu/:documentId')
  async getDocument(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('documentId') documentId: string) {
    const { scoped, externalOpen } = await this.open(me, projectId);
    const folders = await foldersOf(scoped, projectId);
    const { document } = await this.documentOr404(scoped, me, projectId, documentId, externalOpen, folders);
    return this.viewDocument(scoped, document);
  }

  @Patch('du-an/:projectId/ho-so/tai-lieu/:documentId')
  async patchDocument(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('documentId') documentId: string, @Body() body: unknown) {
    const { scoped, externalOpen } = await this.open(me, projectId);
    requirePermission(me, 'HO_SO_DU_AN_SUA', projectId);
    const input = parseInput(PatchDocumentInput, body);
    const folders = await foldersOf(scoped, projectId);
    const { document, folder } = await this.documentOr404(scoped, me, projectId, documentId, externalOpen, folders);
    if (!permissionAllows(me, projectId, folder.requiredPermission)) throw new NotFoundException(DOCUMENT_MISSING);
    if (document.status === 'HUY') throw new BadRequestException('Tài liệu đã hủy, không sửa.');
    if (await this.isLocked(document)) throw new BadRequestException(LOCKED_MESSAGE);
    const data = {
      name: input.ten,
      description: input.moTa,
      documentNumber: input.soVanBan,
      documentDate: input.ngayVanBan,
      issuedBy: input.noiBanHanh,
      direction: input.chieu,
      labels: input.nhan ? [...new Set(input.nhan)] : undefined,
    };
    await scoped.$transaction(async (tx) => {
      await tx.projectDocument.update({ where: { id: document.id }, data });
      await writeAudit(tx, { entityType: 'ProjectDocument', entityId: document.id, action: 'SUA', projectId, userId: me.userId, after: data });
    });
    const again = await this.documentOr404(scoped, me, projectId, document.id, externalOpen, folders);
    return this.viewDocument(scoped, again.document);
  }

  @Post('du-an/:projectId/ho-so/tai-lieu/:documentId/thay-the')
  async replaceDocument(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('documentId') documentId: string) {
    const { scoped, externalOpen } = await this.open(me, projectId);
    requirePermission(me, 'HO_SO_DU_AN_SUA', projectId);
    const folders = await foldersOf(scoped, projectId);
    const { document } = await this.documentOr404(scoped, me, projectId, documentId, externalOpen, folders);
    if (document.status !== 'HIEN_HANH') throw new BadRequestException('Chỉ tài liệu đang hiện hành mới đánh dấu đã thay thế.');
    await scoped.$transaction(async (tx) => {
      await tx.projectDocument.update({ where: { id: document.id }, data: { status: 'THAY_THE' } });
      await writeAudit(tx, { entityType: 'ProjectDocument', entityId: document.id, action: 'THAY_THE', projectId, userId: me.userId, after: { trangThai: 'THAY_THE' } });
    });
    const again = await this.documentOr404(scoped, me, projectId, document.id, externalOpen, folders);
    return this.viewDocument(scoped, again.document);
  }

  @Post('du-an/:projectId/ho-so/tai-lieu/:documentId/huy')
  async cancelDocument(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('documentId') documentId: string, @Body() body: unknown) {
    const { scoped, externalOpen } = await this.open(me, projectId);
    requirePermission(me, 'HO_SO_DU_AN_QUAN_LY', projectId);
    const input = parseInput(CancelInput, body);
    const folders = await foldersOf(scoped, projectId);
    const { document } = await this.documentOr404(scoped, me, projectId, documentId, externalOpen, folders);
    if (document.status === 'HUY') throw new BadRequestException('Tài liệu đã hủy.');
    if (await this.isLocked(document)) throw new BadRequestException(LOCKED_MESSAGE);
    await scoped.$transaction(async (tx) => {
      await tx.projectDocument.update({
        where: { id: document.id },
        data: { status: 'HUY', cancelReason: input.lyDo, cancelledAt: new Date(), cancelledById: me.userId },
      });
      await writeAudit(tx, { entityType: 'ProjectDocument', entityId: document.id, action: 'HUY', projectId, userId: me.userId, after: { lyDo: input.lyDo } });
    });
    const again = await this.documentOr404(scoped, me, projectId, document.id, externalOpen, folders);
    return this.viewDocument(scoped, again.document);
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('du-an/:projectId/ho-so/tim')
  async search(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('q') qRaw?: string) {
    const q = qRaw?.trim() ?? '';
    if (!q) throw new BadRequestException('Cần từ khóa tìm (q).');
    if (q.length > 200) throw new BadRequestException('Từ khóa tìm tối đa 200 ký tự.');
    const { scoped, externalOpen } = await this.open(me, projectId);
    const folders = await foldersOf(scoped, projectId);
    const visible = visibleFolders(me, projectId, folders, externalOpen);
    const folderIds = new Set(visible.map((folder) => folder.id));
    const needle = q.toLowerCase();
    const documents = await scoped.projectDocument.findMany({
      where: { projectId, folderId: { in: [...folderIds] }, AND: [await this.confidential(me, folders)] },
      include: { versions: { orderBy: { versionNumber: 'asc' } } },
      orderBy: { name: 'asc' },
    });
    const matched = documents.filter((document) =>
      document.name.toLowerCase().includes(needle)
      || (document.documentNumber ?? '').toLowerCase().includes(needle)
      || document.labels.some((label) => label.toLowerCase().includes(needle)));
    const collected = [];
    for (const folder of visible) {
      if (folder.kind !== 'TU_GOM') continue;
      for (const item of await collectFolder(scoped, me, projectId, folder)) {
        const hit = item.ten.toLowerCase().includes(needle) || item.tep.some((file) => file.tenTep.toLowerCase().includes(needle));
        if (hit) collected.push({ thuMucId: folder.id, ...publicCollected(item) });
      }
    }
    return { taiLieu: await this.viewDocuments(scoped, matched), tuGom: collected };
  }

  @ExternalAllowed(...BEN_THI_CONG_NGOAI)
  @Get('du-an/:projectId/ho-so/thu-muc/:folderId/goi')
  async zip(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('folderId') folderId: string): Promise<StreamableFile> {
    const { scoped, externalOpen } = await this.open(me, projectId);
    const folders = await foldersOf(scoped, projectId);
    const folder = await this.folderOr404(me, projectId, folderId, externalOpen, folders);
    const visible = visibleFolders(me, projectId, folders, externalOpen);
    const built = await buildDossierZip(scoped, me, projectId, folder, visible, await this.confidential(me, folders));
    if (built.sensitive) {
      await this.accessLog.record({
        kind: 'XUAT_NHAY_CAM',
        userId: me.userId,
        username: me.username,
        category: 'DON_GIA',
        projectId,
        method: 'GET',
        path: `/api/du-an/${projectId}/ho-so/thu-muc/${folder.id}/goi`,
        detail: { thuMucId: folder.id, ten: folder.name },
      });
    }
    await writeAudit(this.prisma, {
      entityType: 'ProjectFolder', entityId: folder.id, action: 'XUAT_GOI', projectId, userId: me.userId,
      after: { soDong: built.rows.length, nhayCam: built.sensitive },
    });
    return new StreamableFile(built.buffer, {
      type: 'application/zip',
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent('ho-so.zip')}`,
    });
  }
}
