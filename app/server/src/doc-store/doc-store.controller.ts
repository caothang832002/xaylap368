// M28-1 (docs/61 mục 3.1–3.3, 4.1, 4.9, 5): kho hồ sơ toàn công ty — dữ liệu và quyền.
// Cấu hình (cây mẫu công ty, đơn vị, loại hồ sơ, thời hạn lưu, cấu hình chung); bật kho công ty, đơn vị; thư mục và tài liệu
// phạm vi CONG_TY, DON_VI; chỉ định người xem; số tài liệu mật theo thư mục cho quản trị.
// Nhánh dự án (DU_AN) vẫn đi qua API hồ sơ dự án của M27 (src/dossiers); xem chi tiết, tải tệp, chỉ định ở đây dùng được cho mọi phạm vi.
// M28-2: kiểm loại tệp theo chữ ký đầu tệp, chống trùng, lưu một lần, mục lục ZIP, ban hành – khóa – thay thế, sửa sau ban hành,
// giữ hồ sơ, đến hạn lưu trữ (file-check.ts, lifecycle.ts). M28-2b: đề nghị hủy, hủy tệp (disposal.controller.ts). M28-2c: gói nén thư mục
// kho công ty, đơn vị (store-zip.ts); nhánh dự án M27 dùng chung kiểm tệp, chống trùng, lưu một lần; mốc kết thúc dự án (lifecycle.ts). Chưa có: văn thư (M28-3, M28-4);
// trích chữ (M28-6). M28-8: xem chi tiết, xem trực tuyến, tải tài liệu HAN_CHE/MAT ghi AccessLog HO_SO_MAT (access-log.ts); chia sẻ ra
// ngoài ở share.controller.ts. Tài khoản ngoài không dùng được đường dẫn nào ở đây (chỉ đường dẫn kho-ho-so/duoc-chia-se của share.controller).
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  InternalServerErrorException,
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
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PERMISSIONS } from '../access/permissions.js';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { sha256 } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { namingWarning } from '../completion/file-naming-check.js';
import { withNamingWarning } from '../completion/file-naming.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { DocStoreScope } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UploadedBlob } from '../dossiers/store-file.js';
import { readArchiveIndex, type ArchiveIndex, type ContentKind } from './file-check.js';
import { CDE_SETTING_KEY, cdeConfigFrom, cdeState, CDE_STATE_LABELS, documentUseStatus, usableForConstruction, type CdeConfig } from '../completion/records-calc.js';
import { checkStoreFile, computeRetentionUntil, markDueDocuments, retentionAnchors, sameInfoDocuments, storeOnce, visibleDuplicates, type StoredBlob } from './lifecycle.js';
import { buildStoreZip } from './store-zip.js';
import { INTERNAL_ROLES, pickablePeople } from './people.js';
import { DEFAULT_TRICH_CHU_CONFIG, trichChuConfig } from './text-extract/config.js';
import { DEFAULT_TIM_THEO_NGHIA, timTheoNghiaConfig } from './semantic/config.js';
import { logConfidentialDocument } from './access-log.js';
import { defaultSearchDictionary, searchDictionary } from './search/dictionary.js';
import { collectCorrespondence, storeFolderCorrespondenceWhere } from '../correspondence/collect.js';
import {
  documentVisibility,
  downloadableDocumentsWhere,
  foldersOfScope,
  loadDocAccess,
  visibleDocumentsWhere,
  visibleStoreFolders,
  type DocAccess,
  type StoreFolderRow,
} from './access.js';
import {
  acceptedConfig,
  companyTemplate,
  CONFIG_PARTS,
  defaultCompanyNodes,
  defaultDocTypes,
  defaultGeneralConfig,
  defaultRetentionGroups,
  defaultUnitNodes,
  docTypes,
  GENERAL_KEY,
  generalConfig,
  parentsFirst,
  retentionGroups,
  unitTemplate,
  type ConfigPart,
  type StoreTemplateNode,
} from './config.js';
import { readStoredFile } from '../attachments/file-store.js';

const FOLDER_MISSING = 'Không tìm thấy thư mục.';
const DOCUMENT_MISSING = 'Không tìm thấy tài liệu.';
const UNIT_KINDS = new Set(['PHONG', 'CHI_NHANH']);
/** PL-74 (CHUA-DOI-CHIEU): dòng nhắc cố định ở màn hình tải lên (docs/61 mục 4.12). */
export const STATE_SECRET_NOTICE = 'Không tải tài liệu thuộc bí mật nhà nước lên phần mềm. Độ mật ở đây là phân loại nội bộ của công ty.';
/** PL-16 (CHUA-DOI-CHIEU): phần mềm chưa kiểm chữ ký số. */
export const SIGNATURE_NOTICE = 'Ban hành trong phần mềm khác với văn bản đã ký số có giá trị pháp lý — phần mềm chưa kiểm chữ ký số.';

const confidentialityEnum = z.enum(['BINH_THUONG', 'HAN_CHE', 'MAT']);
const codeRule = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Mã không hợp lệ.');

const ScopeQuery = z.object({
  phamVi: z.enum(['CONG_TY', 'DON_VI']),
  donViId: zUuid.optional(),
});

// VC-1d (docs/74; PL-85 CHUA-DOI-CHIEU): chia sẻ để xem xét và trả về Đang soạn cho tài liệu hồ sơ thiết kế.
const CdeShareInput = z.object({ ghiChu: z.string().trim().max(1000).optional() });
const CdeReasonInput = z.object({ lyDo: z.string({ message: 'Phải ghi lý do.' }).trim().min(1, 'Phải ghi lý do.').max(1000) });

/** VC-1d: tài liệu thuộc loại hồ sơ thiết kế theo cấu hình `vongDoiThongTin.loaiHoSoThietKe`. */
export function isDesignDocument(document: { docTypeCode: string | null }, cde: CdeConfig): boolean {
  return Boolean(document.docTypeCode) && cde.loaiHoSoThietKe.includes(document.docTypeCode!);
}

/** VC-1d: phần vòng đời của tài liệu hồ sơ thiết kế; tài liệu loại khác trả null (không áp vòng đời). VC-1f: thêm `nguoiChiaSeId` để màn hình biết ai được rút về. */
export function documentLifecycle(
  document: { docTypeCode: string | null; status: 'HIEN_HANH' | 'THAY_THE' | 'HUY'; issuedAt: Date | null; sharedAt: Date | null; shareNote: string | null; sharedById?: string | null },
  cde: CdeConfig,
) {
  if (!isDesignDocument(document, cde)) return null;
  const use = documentUseStatus(document);
  const state = cdeState(use, document.sharedAt);
  return { trangThai: state, nhan: CDE_STATE_LABELS[state], duocDungThiCong: usableForConstruction(use), chiaSeLuc: document.sharedAt, ghiChuChiaSe: document.shareNote, nguoiChiaSeId: document.sharedById ?? null };
}

const CreateFolderInput = z.object({
  phamVi: z.enum(['CONG_TY', 'DON_VI']),
  donViId: zUuid.optional(),
  ten: z.string().trim().min(1).max(200),
  chaId: zUuid.nullable().optional(),
  thuTu: z.number().int().min(0).max(100_000).optional(),
});

const PatchFolderInput = z.object({
  ten: z.string().trim().min(1).max(200).optional(),
  chaId: zUuid.nullable().optional(),
  thuTu: z.number().int().min(0).max(100_000).optional(),
  quyenXem: z.string().trim().min(1).max(80).nullable().optional(),
  loaiMacDinh: codeRule.nullable().optional(),
  doMatMacDinh: confidentialityEnum.nullable().optional(),
  vaiTroTaiLen: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
});

const UploadInput = z.object({
  thuMucId: zUuid,
  ten: z.string().trim().min(1).max(300),
  loai: codeRule.optional(),
  doMat: confidentialityEnum.optional(),
  moTa: z.string().trim().max(2000).optional(),
  trichYeu: z.string().trim().max(2000).optional(),
  nguoiKy: z.string().trim().max(200).optional(),
  soVanBan: z.string().trim().max(100).optional(),
  ngayVanBan: zDate.optional(),
  noiBanHanh: z.string().trim().max(300).optional(),
  chieu: z.enum(['DEN', 'DI', 'NOI_BO']).optional(),
  nhan: z.string().max(2000).optional(),
  coBanGiay: z.enum(['true', 'false']).optional(),
  noiGiuBanGiay: z.string().trim().max(300).optional(),
  ghiChu: z.string().trim().max(1000).optional(),
  /** M28-2: cách xử lý khi tệp trùng tài liệu người tải xem được. */
  xuLyTrung: z.enum(['TAI_LIEU_MOI', 'PHIEN_BAN']).optional(),
  taiLieuTrungId: zUuid.optional(),
  lyDoTrung: z.string().trim().max(1000).optional(),
});

const VersionInput = z.object({ ghiChu: z.string().trim().max(1000).optional() });

/** Giới hạn cứng của bộ nhận tệp; giới hạn thật theo cấu hình khoHoSo.kichThuocToiDaMb (tối đa 2048 MB). */
const STORE_UPLOAD_LIMIT = 2048 * 1024 * 1024;

const ReplaceInput = z.object({ taiLieuMoiId: zUuid, lyDo: z.string().trim().max(1000).optional() });
const LegalHoldInput = z.object({ giu: z.boolean(), lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) });

const PatchDocumentInput = z.object({
  ten: z.string().trim().min(1).max(300).optional(),
  loai: codeRule.nullable().optional(),
  doMat: confidentialityEnum.optional(),
  moTa: z.string().trim().max(2000).nullable().optional(),
  trichYeu: z.string().trim().max(2000).nullable().optional(),
  nguoiKy: z.string().trim().max(200).nullable().optional(),
  soVanBan: z.string().trim().max(100).nullable().optional(),
  ngayVanBan: zDate.nullable().optional(),
  noiBanHanh: z.string().trim().max(300).nullable().optional(),
  nhan: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  coBanGiay: z.boolean().optional(),
  noiGiuBanGiay: z.string().trim().max(300).nullable().optional(),
});

const CorrectInput = PatchDocumentInput.omit({ doMat: true, nhan: true }).extend({
  lyDo: z.string().trim().min(1, 'Phải ghi lý do sửa sau ban hành.').max(1000),
});

const GrantInput = z
  .object({
    taiLieuId: zUuid.optional(),
    thuMucId: zUuid.optional(),
    nguoiDungId: zUuid,
    quyen: z.enum(['XEM', 'XEM_TAI']).default('XEM'),
    lyDo: z.string().trim().min(1, 'Phải ghi lý do chỉ định.').max(1000),
    hetHan: z.coerce.date().optional(),
  })
  .refine((v) => Boolean(v.taiLieuId) !== Boolean(v.thuMucId), 'Chỉ định cho đúng một tài liệu hoặc một thư mục.');

const RevokeInput = z.object({ lyDo: z.string().trim().max(1000).optional() });

function uuidOr404(id: string, message: string): void {
  if (!zUuid.safeParse(id).success) throw new NotFoundException(message);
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

function labelsOf(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  const parts = [...new Set(raw.split(',').map((item) => item.trim()).filter(Boolean))];
  if (parts.length > 20) throw new BadRequestException('Tối đa 20 nhãn.');
  if (parts.some((item) => item.length > 50)) throw new BadRequestException('Mỗi nhãn tối đa 50 ký tự.');
  return parts;
}

function viewFolder(folder: StoreFolderRow & { defaultDocType?: string | null; defaultConfidentiality?: string | null; uploadRoles?: string[] }, parentShown: boolean) {
  return {
    id: folder.id,
    phamVi: folder.scope,
    duAnId: folder.projectId,
    donViId: folder.orgUnitId,
    maMau: folder.templateCode,
    ten: folder.name,
    chaId: parentShown ? folder.parentId : null,
    thuTu: folder.sortOrder,
    loai: folder.kind,
    tuGom: folder.collectKind,
    quyenXem: folder.requiredPermission,
    loaiMacDinh: folder.defaultDocType ?? null,
    doMatMacDinh: folder.defaultConfidentiality ?? null,
    vaiTroTaiLen: folder.uploadRoles ?? [],
    chiDoc: folder.kind === 'TU_GOM',
  };
}

type DocumentRow = Prisma.ProjectDocumentGetPayload<{ include: { versions: true } }>;

/** Thêm vào cây công ty hoặc một đơn vị những mã mẫu chưa có. Không đổi thư mục đã có (docs/61 mục 4.1). */
async function seedStoreFolders(
  tx: Prisma.TransactionClient,
  scope: 'CONG_TY' | 'DON_VI',
  orgUnitId: string | null,
  nodes: readonly StoreTemplateNode[],
  userId: string,
): Promise<string[]> {
  const existing = await tx.projectFolder.findMany({
    where: scope === 'CONG_TY' ? { scope } : { scope, orgUnitId },
    select: { id: true, templateCode: true },
  });
  const ids = new Map<string, string>();
  for (const folder of existing) if (folder.templateCode) ids.set(folder.templateCode, folder.id);
  const added: string[] = [];
  for (const node of parentsFirst(nodes)) {
    if (ids.has(node.ma)) continue;
    const id = randomUUID();
    await tx.projectFolder.create({
      data: {
        id,
        scope,
        projectId: null,
        orgUnitId,
        templateCode: node.ma,
        name: node.ten,
        parentId: node.maCha ? ids.get(node.maCha) ?? null : null,
        sortOrder: node.thuTu,
        kind: node.tuGom ? 'TU_GOM' : 'THUONG',
        collectKind: node.tuGom,
        externalRoles: [],
        requiredPermission: node.quyenXem,
        externalUpload: false,
        defaultDocType: node.loaiMacDinh,
        defaultConfidentiality: node.doMatMacDinh,
        createdById: userId,
      },
    });
    ids.set(node.ma, id);
    added.push(node.ma);
  }
  return added;
}

@Controller()
export class DocStoreController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- cấu hình

  @Get('cau-hinh/kho-ho-so')
  async getConfig(@CurrentUser() me: UserContext) {
    if (!canAnywhere(me, 'KHO_HO_SO_XEM')) throw new ForbiddenException('Bạn không có quyền xem kho hồ sơ (cần quyền KHO_HO_SO_XEM).');
    return {
      cayMauCongTy: await companyTemplate(this.prisma),
      cayMauDonVi: await unitTemplate(this.prisma),
      loaiHoSo: await docTypes(this.prisma),
      thoiHanLuu: await retentionGroups(this.prisma),
      chung: await generalConfig(this.prisma),
      trichChu: await trichChuConfig(this.prisma),
      tuDienTim: await searchDictionary(this.prisma),
      timTheoNghia: await timTheoNghiaConfig(this.prisma),
      macDinh: {
        cayMauCongTy: defaultCompanyNodes(),
        cayMauDonVi: defaultUnitNodes(),
        loaiHoSo: defaultDocTypes(),
        thoiHanLuu: defaultRetentionGroups(),
        chung: defaultGeneralConfig(),
        trichChu: DEFAULT_TRICH_CHU_CONFIG,
        tuDienTim: defaultSearchDictionary(),
        timTheoNghia: DEFAULT_TIM_THEO_NGHIA,
      },
      phapLy: { thoiHanLuu: 'CHUA-DOI-CHIEU', nhacBiMatNhaNuoc: STATE_SECRET_NOTICE, nhacKySo: SIGNATURE_NOTICE },
    };
  }

  @Put('cau-hinh/kho-ho-so/:phan')
  async putConfig(@CurrentUser() me: UserContext, @Param('phan') phan: string, @Body() body: unknown) {
    requirePermission(me, 'KHO_HO_SO_CAU_HINH', null);
    if (!(phan in CONFIG_PARTS)) throw new NotFoundException('Không có phần cấu hình này.');
    const key = CONFIG_PARTS[phan as ConfigPart];
    let value = await acceptedConfig(phan as ConfigPart, body, this.prisma);
    if (phan === 'chung') {
      // Danh sách đơn vị đã bật chỉ đổi qua đường bật kho đơn vị (có sinh cây); giữ nguyên ở đây.
      const current = await generalConfig(this.prisma);
      value = { ...(value as Record<string, unknown>), donViBat: current.donViBat } as Prisma.InputJsonValue;
    }
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.appSetting.findUnique({ where: { key } });
      await tx.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: key, action: 'SUA', projectId: null, userId: me.userId, before: before?.value ?? null, after: value });
    });
    return { khoa: key, giaTri: value };
  }

  // ---------------------------------------------------------------- bật kho

  @Post('kho-ho-so/cong-ty/bo-sung-tu-mau')
  async seedCompany(@CurrentUser() me: UserContext) {
    requirePermission(me, 'KHO_HO_SO_QUAN_LY', null);
    const nodes = await companyTemplate(this.prisma);
    const added = await this.prisma.$transaction(async (tx) => {
      const codes = await seedStoreFolders(tx, 'CONG_TY', null, nodes, me.userId);
      await writeAudit(tx, { entityType: 'ProjectFolder', entityId: 'CONG_TY', action: 'BO_SUNG_KHO_HO_SO_MAU', projectId: null, userId: me.userId, after: { ma: codes } });
      return codes;
    });
    return { them: added.length, ma: added };
  }

  @Post('kho-ho-so/don-vi/:orgUnitId/bat')
  async enableUnit(@CurrentUser() me: UserContext, @Param('orgUnitId') orgUnitId: string) {
    requirePermission(me, 'KHO_HO_SO_QUAN_LY', null);
    uuidOr404(orgUnitId, 'Không tìm thấy đơn vị.');
    const unit = await this.prisma.orgUnit.findUnique({ where: { id: orgUnitId }, select: { id: true, type: true, name: true } });
    if (!unit) throw new NotFoundException('Không tìm thấy đơn vị.');
    if (!UNIT_KINDS.has(unit.type)) throw new BadRequestException('Chỉ bật kho riêng cho phòng ban, chi nhánh.');
    const nodes = await unitTemplate(this.prisma);
    const added = await this.prisma.$transaction(async (tx) => {
      const config = await generalConfig(tx);
      if (!config.donViBat.includes(unit.id)) {
        const value = { ...config, donViBat: [...config.donViBat, unit.id] } as unknown as Prisma.InputJsonValue;
        await tx.appSetting.upsert({ where: { key: GENERAL_KEY }, create: { key: GENERAL_KEY, value }, update: { value } });
      }
      const codes = await seedStoreFolders(tx, 'DON_VI', unit.id, nodes, me.userId);
      await writeAudit(tx, { entityType: 'OrgUnit', entityId: unit.id, action: 'BAT_KHO_HO_SO', projectId: null, userId: me.userId, after: { ma: codes } });
      return codes;
    });
    return { donViId: unit.id, them: added.length, ma: added };
  }

  // ---------------------------------------------------------------- phạm vi, cây

  /** Các phạm vi người dùng mở được: công ty, đơn vị đã bật kho, dự án được xem (docs/61 mục 6 số 1 — chọn phạm vi). */
  @Get('kho-ho-so/pham-vi')
  async scopes(@CurrentUser() me: UserContext) {
    const access = await loadDocAccess(this.prisma, me);
    const config = await generalConfig(this.prisma);
    const grantedUnits = await this.grantedUnitIds(access);
    const unitIds = config.donViBat.filter((id) => access.allUnits || access.memberUnitIds.has(id) || grantedUnits.has(id));
    const units = unitIds.length
      ? await this.prisma.orgUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } })
      : [];
    const projects = await this.prisma.forUser(me).project.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
    const companyGranted = access.company || (await this.hasCompanyGrant(access));
    return {
      congTy: companyGranted,
      donVi: units.map((unit) => ({ id: unit.id, ma: unit.code, ten: unit.name })),
      duAn: projects.map((project) => ({ id: project.id, ma: project.code, ten: project.name })),
    };
  }

  private async grantedTargets(access: DocAccess) {
    const docIds = [...access.grantedDocuments.keys()];
    const folderIds = [...access.grantedFolders.keys()];
    const [docs, folders] = await Promise.all([
      docIds.length ? this.prisma.projectDocument.findMany({ where: { id: { in: docIds } }, select: { scope: true, orgUnitId: true, folderId: true } }) : [],
      folderIds.length ? this.prisma.projectFolder.findMany({ where: { id: { in: folderIds } }, select: { scope: true, orgUnitId: true } }) : [],
    ]);
    return { docs, folders };
  }

  private async grantedUnitIds(access: DocAccess): Promise<Set<string>> {
    const { docs, folders } = await this.grantedTargets(access);
    return new Set([...docs, ...folders].flatMap((row) => (row.scope === 'DON_VI' && row.orgUnitId ? [row.orgUnitId] : [])));
  }

  private async hasCompanyGrant(access: DocAccess): Promise<boolean> {
    const { docs, folders } = await this.grantedTargets(access);
    return [...docs, ...folders].some((row) => row.scope === 'CONG_TY');
  }

  private async scopeFolders(me: UserContext, phamVi: 'CONG_TY' | 'DON_VI', donViId: string | undefined) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng kho hồ sơ công ty.');
    if (phamVi === 'DON_VI') {
      if (!donViId) throw new BadRequestException('Cần mã đơn vị (donViId).');
      const config = await generalConfig(this.prisma);
      if (!config.donViBat.includes(donViId)) throw new NotFoundException('Đơn vị chưa bật kho hồ sơ.');
    }
    const scope: DocStoreScope = phamVi;
    return { scope, folders: await foldersOfScope(this.prisma, scope, { orgUnitId: donViId ?? null }) };
  }

  /** Thư mục chứa tài liệu được chỉ định riêng (để hiện đường đi tới tài liệu đó). */
  private async grantedDocFolders(access: DocAccess): Promise<Set<string>> {
    const { docs } = await this.grantedTargets(access);
    return new Set(docs.map((row) => row.folderId));
  }

  @Get('kho-ho-so/thu-muc')
  async tree(@CurrentUser() me: UserContext, @Query() query: unknown) {
    const input = parseInput(ScopeQuery, query);
    const { folders } = await this.scopeFolders(me, input.phamVi, input.donViId);
    const access = await loadDocAccess(this.prisma, me);
    const visible = visibleStoreFolders(access, folders, await this.grantedDocFolders(access));
    if (visible.length === 0 && !this.scopePasses(access, input.phamVi, input.donViId)) {
      throw new ForbiddenException('Bạn không có quyền xem kho hồ sơ phạm vi này.');
    }
    const ids = new Set(visible.map((folder) => folder.id));
    return visible.map((folder) => viewFolder(folder, folder.parentId != null && ids.has(folder.parentId)));
  }

  private scopePasses(access: DocAccess, phamVi: 'CONG_TY' | 'DON_VI', donViId: string | undefined): boolean {
    if (phamVi === 'CONG_TY') return access.company;
    return Boolean(donViId) && (access.allUnits || access.memberUnitIds.has(donViId!));
  }

  /** Thư mục (mọi phạm vi trừ dự án — nhánh dự án dùng API M27) người dùng thấy được, kèm cây của phạm vi đó. */
  private async folderContext(me: UserContext, folderId: string) {
    uuidOr404(folderId, FOLDER_MISSING);
    if (me.external) throw new NotFoundException(FOLDER_MISSING);
    const row = await this.prisma.projectFolder.findUnique({ where: { id: folderId } });
    if (!row || row.scope === 'DU_AN') throw new NotFoundException(FOLDER_MISSING);
    if (row.scope === 'DON_VI' && !(await generalConfig(this.prisma)).donViBat.includes(row.orgUnitId ?? '')) throw new NotFoundException(FOLDER_MISSING);
    const folders = await foldersOfScope(this.prisma, row.scope, row);
    const access = await loadDocAccess(this.prisma, me);
    const visible = visibleStoreFolders(access, folders, await this.grantedDocFolders(access));
    const folder = visible.find((item) => item.id === row.id);
    if (!folder) throw new NotFoundException(FOLDER_MISSING);
    return { folder: row, folders, visible, access };
  }

  @Get('kho-ho-so/thu-muc/:folderId')
  async folder(@CurrentUser() me: UserContext, @Param('folderId') folderId: string) {
    const { folder, folders, access } = await this.folderContext(me, folderId);
    const documents = await this.prisma.projectDocument.findMany({
      where: { folderId: folder.id, AND: [visibleDocumentsWhere(access, folders)] },
      include: { versions: { orderBy: { versionNumber: 'asc' } } },
      orderBy: { name: 'asc' },
    });
    return {
      thuMuc: viewFolder(folder, true),
      taiLieu: await this.viewDocuments(documents),
      // M28-3: thư mục văn bản đến / đi / nội bộ gom mục sổ văn thư cùng phạm vi (lọc theo quyền xem mục sổ). Nhân sự, đấu thầu, máy,
      // an toàn, lưu trữ dự án chưa có nội dung tự gom.
      tuGom: await this.collected(me, folder),
    };
  }

  private async collected(me: UserContext, folder: { kind: string; scope: string; orgUnitId: string | null; collectKind: string | null }) {
    if (folder.kind !== 'TU_GOM') return [];
    const where = storeFolderCorrespondenceWhere(folder);
    if (!where) return [];
    // Không trả khóa lưu tệp ra ngoài (như M27): tải tệp qua đường dẫn tài liệu kho.
    return (await collectCorrespondence(this.prisma, me, where)).map((item) => ({
      nguon: item.nguon, ten: item.ten, lienKet: item.lienKet,
      tep: item.tep.map((file) => ({ id: file.id, tenTep: file.tenTep, sha256: file.sha256, kichThuoc: file.kichThuoc })),
    }));
  }

  /** Quyền sửa (tải lên, thư mục mới) ở phạm vi công ty, đơn vị (docs/61 mục 5). */
  private assertCanEditScope(access: DocAccess, scope: DocStoreScope, orgUnitId: string | null): void {
    const me = access.me;
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không sửa kho hồ sơ công ty.');
    if (!canAnywhere(me, 'KHO_HO_SO_SUA')) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_SUA).');
    if (scope === 'DON_VI' && !can(me, 'KHO_HO_SO_SUA', null) && !(orgUnitId && access.memberUnitIds.has(orgUnitId))) {
      throw new ForbiddenException('Chỉ thành viên đơn vị sửa được kho của đơn vị.');
    }
  }

  private assertUploadRole(me: UserContext, folder: { uploadRoles: string[]; kind: string }): void {
    if (folder.kind === 'TU_GOM') throw new BadRequestException('Thư mục tự gom chỉ để xem, không tải tệp vào đây.');
    if (folder.uploadRoles.length && !me.roles.some((role) => folder.uploadRoles.includes(role.role))) {
      throw new ForbiddenException('Vai trò của bạn không được tải tệp vào thư mục này.');
    }
  }

  @Post('kho-ho-so/thu-muc')
  async createFolder(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(CreateFolderInput, body);
    const { scope, folders } = await this.scopeFolders(me, input.phamVi, input.donViId);
    const access = await loadDocAccess(this.prisma, me);
    const orgUnitId = scope === 'DON_VI' ? input.donViId! : null;
    this.assertCanEditScope(access, scope, orgUnitId);
    let parentId: string | null = null;
    if (input.chaId) {
      const visible = visibleStoreFolders(access, folders);
      const parent = visible.find((folder) => folder.id === input.chaId);
      if (!parent) throw new NotFoundException(FOLDER_MISSING);
      if (parent.kind === 'TU_GOM') throw new BadRequestException('Không tạo thư mục con trong thư mục tự gom.');
      parentId = parent.id;
    } else {
      // Thư mục gốc mới của phạm vi chỉ người quản lý kho tạo.
      requirePermission(me, 'KHO_HO_SO_QUAN_LY', null);
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.projectFolder.create({
        data: {
          scope, projectId: null, orgUnitId, templateCode: null, name: input.ten, parentId, sortOrder: input.thuTu ?? 0,
          kind: 'THUONG', collectKind: null, externalRoles: [], requiredPermission: null, externalUpload: false, createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'ProjectFolder', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: { phamVi: scope, donViId: orgUnitId, ten: row.name, chaId: parentId } });
      return row;
    });
    return viewFolder(created, parentId != null);
  }

  @Patch('kho-ho-so/thu-muc/:folderId')
  async patchFolder(@CurrentUser() me: UserContext, @Param('folderId') folderId: string, @Body() body: unknown) {
    requirePermission(me, 'KHO_HO_SO_QUAN_LY', null);
    const input = parseInput(PatchFolderInput, body);
    if (input.quyenXem && !(PERMISSIONS as readonly string[]).includes(input.quyenXem)) {
      throw new BadRequestException(`Quyền xem "${input.quyenXem}" không có trong hệ thống.`);
    }
    const { folder, folders } = await this.folderContext(me, folderId);
    let parentId = folder.parentId;
    if (input.chaId !== undefined) {
      if (input.chaId === null && folder.parentId !== null && folder.templateCode === null) {
        parentId = null;
      } else if (input.chaId) {
        const parent = folders.find((item) => item.id === input.chaId);
        if (!parent) throw new NotFoundException(FOLDER_MISSING);
        if (parent.kind === 'TU_GOM') throw new BadRequestException('Không đưa thư mục vào thư mục tự gom.');
        const byId = new Map(folders.map((item) => [item.id, item]));
        let current: StoreFolderRow | undefined = parent;
        while (current) {
          if (current.id === folder.id) throw new BadRequestException('Không chuyển thư mục vào chính nó hoặc thư mục con của nó.');
          current = current.parentId ? byId.get(current.parentId) : undefined;
        }
        parentId = parent.id;
      } else if (folder.parentId === null) {
        parentId = null;
      }
      // Thư mục gốc của phạm vi (có mã mẫu, không cha) không chuyển đi (docs/61 mục 4.1).
      if (folder.parentId === null && folder.templateCode && parentId !== null) throw new BadRequestException('Thư mục gốc của kho không chuyển được.');
    }
    const data = {
      name: input.ten,
      parentId,
      sortOrder: input.thuTu,
      requiredPermission: input.quyenXem,
      defaultDocType: input.loaiMacDinh,
      defaultConfidentiality: input.doMatMacDinh,
      uploadRoles: input.vaiTroTaiLen ? [...new Set(input.vaiTroTaiLen)] : undefined,
    };
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.projectFolder.update({ where: { id: folder.id }, data });
      await writeAudit(tx, { entityType: 'ProjectFolder', entityId: folder.id, action: 'SUA', projectId: null, userId: me.userId, before: viewFolder(folder, true), after: data });
      return row;
    });
    return viewFolder(updated, true);
  }

  // ---------------------------------------------------------------- tài liệu

  private async viewDocuments(documents: DocumentRow[]) {
    const ids = documents.flatMap((document) => document.versions.map((version) => version.id));
    const files = ids.length
      ? await this.prisma.attachment.findMany({
        where: { entityType: 'ProjectDocumentVersion', entityId: { in: ids } },
        select: { id: true, entityId: true, fileName: true, mimeType: true, sha256: true, size: true },
      })
      : [];
    const fileOf = new Map(files.map((file) => [file.entityId, file]));
    const people = [...new Set(documents.flatMap((document) => document.versions.flatMap((version) => (version.uploadedById ? [version.uploadedById] : []))))];
    const names = new Map(
      (people.length ? await this.prisma.user.findMany({ where: { id: { in: people } }, select: { id: true, fullName: true } }) : []).map((user) => [user.id, user.fullName]),
    );
    const cde = await this.cdeConfig();
    return documents.map((document) => ({
      id: document.id,
      phamVi: document.scope,
      duAnId: document.projectId,
      donViId: document.orgUnitId,
      thuMucId: document.folderId,
      ten: document.name,
      loai: document.docTypeCode,
      doMat: document.confidentiality,
      moTa: document.description,
      trichYeu: document.summary,
      nguoiKy: document.signerName,
      soVanBan: document.documentNumber,
      ngayVanBan: document.documentDate,
      noiBanHanh: document.issuedBy,
      chieu: document.direction,
      nhan: document.labels,
      trangThai: document.status,
      banHanhLuc: document.issuedAt,
      nhomThoiHan: document.retentionGroup,
      hanLuu: document.retentionUntil,
      giuHoSo: document.legalHold,
      trangThaiHuy: document.disposalStatus,
      trangThaiChu: document.textStatus,
      coBanGiay: document.hasPaperOriginal,
      noiGiuBanGiay: document.paperLocation,
      thayTheBoi: document.replacedById,
      nguoiTaoId: document.createdById,
      // VC-1d (docs/74; PL-85 CHUA-DOI-CHIEU): vòng đời bốn trạng thái — chỉ tài liệu loại hồ sơ thiết kế (cấu hình vongDoiThongTin.loaiHoSoThietKe).
      vongDoi: documentLifecycle(document, cde),
      phienBan: document.versions.map((version) => {
        const file = fileOf.get(version.id);
        return {
          id: version.id,
          so: version.versionNumber,
          ghiChu: version.changeNote,
          mucLucNen: version.archiveIndex,
          tep: file ? { id: file.id, tenTep: file.fileName, sha256: file.sha256, kichThuoc: file.size, loaiTep: file.mimeType } : null,
          nguoi: version.uploadedById ? (names.get(version.uploadedById) ?? null) : null,
          luc: version.createdAt,
        };
      }),
    }));
  }

  /** VC-1d: cấu hình vòng đời thông tin dùng chung với bản vẽ (VC-1) và mô hình (VC-1c). */
  private async cdeConfig(): Promise<CdeConfig> {
    return cdeConfigFrom((await this.prisma.appSetting.findUnique({ where: { key: CDE_SETTING_KEY } }))?.value);
  }

  /** VC-1d: tài liệu hồ sơ thiết kế đang ở trạng thái Chia sẻ thì khóa sửa mô tả và thêm phiên bản (rút về Đang soạn mới sửa được). */
  private async assertNotShared(document: { sharedAt: Date | null; issuedAt: Date | null; docTypeCode: string | null }): Promise<void> {
    if (document.sharedAt && !document.issuedAt && isDesignDocument(document, await this.cdeConfig())) {
      throw new ConflictException('Tài liệu hồ sơ thiết kế đang ở trạng thái Chia sẻ để xem xét nên không sửa, không thêm phiên bản được. Hãy rút về Đang soạn rồi sửa (VC-1d).');
    }
  }

  private async documentOr404(me: UserContext, documentId: string) {
    uuidOr404(documentId, DOCUMENT_MISSING);
    const access = await loadDocAccess(this.prisma, me);
    const seen = await documentVisibility(this.prisma, me, documentId, access);
    if (!seen.visible) throw new NotFoundException(DOCUMENT_MISSING);
    const document = await this.prisma.projectDocument.findUnique({ where: { id: documentId }, include: { versions: { orderBy: { versionNumber: 'asc' } } } });
    if (!document) throw new NotFoundException(DOCUMENT_MISSING);
    return { document, access, download: seen.download };
  }

  /**
   * Tải lên (docs/61 mục 4.2, M28-2): kiểm đuôi, chữ ký đầu tệp, kích thước theo cấu hình; tính SHA-256; trùng ở tài liệu người tải
   * xem được → 409 kèm chỗ đã có, người tải chọn `xuLyTrung`: TAI_LIEU_MOI (bắt buộc `lyDoTrung`) hoặc PHIEN_BAN (`taiLieuTrungId`).
   * Trùng ở chỗ người tải không xem được → lưu bình thường, không báo. Tệp vật lý lưu một lần. ZIP: đọc mục lục.
   */
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: STORE_UPLOAD_LIMIT } }))
  @Post('kho-ho-so/tai-lieu')
  async upload(@CurrentUser() me: UserContext, @UploadedFile() file: UploadedBlob | undefined, @Body() body: unknown) {
    const input = parseInput(UploadInput, blankToUndefined(body));
    const { folder, access } = await this.folderContext(me, input.thuMucId);
    const scope = folder.scope as 'CONG_TY' | 'DON_VI';
    this.assertCanEditScope(access, scope, folder.orgUnitId);
    this.assertUploadRole(me, folder);
    const types = await docTypes(this.prisma);
    const typeCode = input.loai ?? folder.defaultDocType ?? null;
    const type = typeCode ? types.find((item) => item.ma === typeCode) : undefined;
    if (typeCode && !type) throw new BadRequestException(`Loại hồ sơ "${typeCode}" không có trong cấu hình.`);
    const confidentiality = input.doMat ?? folder.defaultConfidentiality ?? type?.doMatMacDinh ?? 'BINH_THUONG';
    const checked = await this.checkedFile(file);
    const duplicates = await visibleDuplicates(this.prisma, me, access, checked.hash);
    if (duplicates.length && !input.xuLyTrung) {
      throw new ConflictException({
        statusCode: 409,
        message: `Tệp này đã có ở: ${duplicates.map((item) => `${item.thuMuc ?? ''} / ${item.ten}`).join('; ')}`,
        trung: duplicates,
        luaChon: ['MO_TAI_LIEU_DA_CO', 'PHIEN_BAN', 'TAI_LIEU_MOI'],
      });
    }
    if (input.xuLyTrung === 'PHIEN_BAN') {
      if (!input.taiLieuTrungId || !duplicates.some((item) => item.taiLieuId === input.taiLieuTrungId)) {
        throw new BadRequestException('Chọn tài liệu đã có tệp trùng để thêm phiên bản.');
      }
      return this.addVersionFrom(me, input.taiLieuTrungId, file!, checked, input.ghiChu ?? 'Thêm làm phiên bản từ tệp trùng');
    }
    if (input.xuLyTrung === 'TAI_LIEU_MOI' && duplicates.length && !input.lyDoTrung) {
      throw new BadRequestException('Phải ghi lý do khi vẫn lưu tệp trùng thành tài liệu mới.');
    }
    const stored = await storeOnce(this.prisma, file!, checked.hash);
    const archive = await readArchiveIndex(stored.fileName, checked.kind, file!.buffer);
    const labels = labelsOf(input.nhan);
    const id = await this.prisma.$transaction(async (tx) => {
      const document = await tx.projectDocument.create({
        data: {
          scope, projectId: null, orgUnitId: folder.orgUnitId, folderId: folder.id, name: input.ten, description: input.moTa ?? null,
          documentNumber: input.soVanBan ?? null, documentDate: input.ngayVanBan ?? null, issuedBy: input.noiBanHanh ?? null,
          direction: input.chieu ?? null, labels, createdById: me.userId, docTypeCode: typeCode, confidentiality,
          summary: input.trichYeu ?? null, signerName: input.nguoiKy ?? null, retentionGroup: type?.nhomThoiHan ?? null,
          hasPaperOriginal: input.coBanGiay === 'true', paperLocation: input.noiGiuBanGiay ?? null,
          textStatus: type && !type.canOcr ? 'KHONG_AP_DUNG' : 'CHUA',
        },
      });
      await this.createVersionRow(tx, me, document.id, null, 1, input.ghiChu ?? null, stored, archive);
      await writeAudit(tx, {
        entityType: 'ProjectDocument', entityId: document.id, action: 'TAI_LEN', projectId: null, userId: me.userId,
        after: {
          phamVi: scope, ten: input.ten, sha256: stored.hash, thuMucId: folder.id, doMat: confidentiality, dungLaiTep: stored.reused,
          ...(duplicates.length ? { trungVoi: duplicates.map((item) => item.taiLieuId), lyDoTrung: input.lyDoTrung } : {}),
        },
      });
      return document.id;
    });
    const { document } = await this.documentOr404(me, id);
    const [view] = await this.viewDocuments([document]);
    const sameInfo = await sameInfoDocuments(this.prisma, me, access, document, document.id);
    const savedView = { ...view!, canhBao: sameInfo.length ? { trungThongTin: sameInfo, thongBao: 'Có tài liệu cùng loại, số, ngày, nơi ban hành trong phạm vi này.' } : null };
    return withNamingWarning(savedView, await namingWarning(this.prisma, stored.fileName, { projectId: document.projectId }));
  }

  /** Kiểm tệp theo cấu hình kho (đuôi, chữ ký đầu tệp, kích thước) và tính mã băm. */
  private async checkedFile(file: UploadedBlob | undefined): Promise<{ hash: string; kind: ContentKind }> {
    return checkStoreFile(this.prisma, file);
  }

  private async createVersionRow(
    tx: Prisma.TransactionClient,
    me: UserContext,
    documentId: string,
    projectId: string | null,
    versionNumber: number,
    note: string | null,
    stored: StoredBlob,
    archive: ArchiveIndex | null,
  ) {
    const version = await tx.projectDocumentVersion.create({
      data: { projectId, documentId, versionNumber, changeNote: note, uploadedById: me.userId, archiveIndex: archive?.status ?? null },
    });
    await tx.attachment.create({
      data: {
        projectId, entityType: 'ProjectDocumentVersion', entityId: version.id, fileName: stored.fileName,
        mimeType: stored.mimeType, size: stored.size, sha256: stored.hash, storageKey: stored.storageKey, uploadedById: me.userId,
      },
    });
    if (archive?.entries.length) {
      await tx.archiveEntry.createMany({ data: archive.entries.map((entry) => ({ versionId: version.id, path: entry.path, size: entry.size })) });
    }
    return version;
  }

  /** Loại hồ sơ có khóa khi ban hành và tài liệu đã ban hành → khóa (docs/61 mục 4.3). Loại không còn trong cấu hình: coi như có khóa. */
  private async isLocked(document: { issuedAt: Date | null; docTypeCode: string | null }): Promise<boolean> {
    if (!document.issuedAt) return false;
    const type = document.docTypeCode ? (await docTypes(this.prisma)).find((item) => item.ma === document.docTypeCode) : undefined;
    return type ? type.khoaKhiBanHanh : true;
  }

  private async addVersionFrom(me: UserContext, documentId: string, file: UploadedBlob, checked: { hash: string; kind: ContentKind }, note: string | null) {
    const { document, access } = await this.documentOr404(me, documentId);
    this.assertCanEditDocument(access, document);
    if (document.status !== 'HIEN_HANH') throw new BadRequestException('Chỉ thêm phiên bản cho tài liệu đang hiện hành.');
    if (await this.isLocked(document)) throw new BadRequestException('Tài liệu đã ban hành và khóa — không thêm phiên bản. Muốn thay thì lập tài liệu mới và đánh dấu thay thế.');
    await this.assertNotShared(document);
    const stored = await storeOnce(this.prisma, file, checked.hash);
    const archive = await readArchiveIndex(stored.fileName, checked.kind, file.buffer);
    await this.prisma.$transaction(async (tx) => {
      const last = await tx.projectDocumentVersion.aggregate({ where: { documentId: document.id }, _max: { versionNumber: true } });
      const version = await this.createVersionRow(tx, me, document.id, document.projectId, (last._max.versionNumber ?? 0) + 1, note, stored, archive);
      await tx.projectDocument.update({ where: { id: document.id }, data: { updatedAt: new Date() } });
      await writeAudit(tx, {
        entityType: 'ProjectDocument', entityId: document.id, action: 'THEM_PHIEN_BAN', projectId: document.projectId, userId: me.userId,
        after: { phienBanId: version.id, so: version.versionNumber, sha256: stored.hash, dungLaiTep: stored.reused },
      });
    });
    const again = await this.documentOr404(me, document.id);
    const [view] = await this.viewDocuments([again.document]);
    return withNamingWarning(view!, await namingWarning(this.prisma, stored.fileName, { projectId: document.projectId }));
  }

  /** Thêm phiên bản (mọi phạm vi; dự án: HO_SO_DU_AN_SUA). Không thêm khi tài liệu đã ban hành và loại có khóa. */
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: STORE_UPLOAD_LIMIT } }))
  @Post('kho-ho-so/tai-lieu/:documentId/phien-ban')
  async addVersion(@CurrentUser() me: UserContext, @Param('documentId') documentId: string, @UploadedFile() file: UploadedBlob | undefined, @Body() body: unknown) {
    const input = parseInput(VersionInput, blankToUndefined(body ?? {}));
    await this.documentOr404(me, documentId);
    const checked = await this.checkedFile(file);
    return this.addVersionFrom(me, documentId, file!, checked, input.ghiChu ?? null);
  }

  /** Mục lục tệp nén của một phiên bản (docs/61 mục 3.3). */
  @Get('kho-ho-so/tai-lieu/:documentId/phien-ban/:versionId/muc-luc')
  async archiveEntries(@CurrentUser() me: UserContext, @Param('documentId') documentId: string, @Param('versionId') versionId: string) {
    const { document } = await this.documentOr404(me, documentId);
    uuidOr404(versionId, 'Không tìm thấy tệp.');
    const version = document.versions.find((item) => item.id === versionId);
    if (!version) throw new NotFoundException('Không tìm thấy tệp.');
    const rows = await this.prisma.archiveEntry.findMany({ where: { versionId }, orderBy: { path: 'asc' } });
    return {
      trangThai: version.archiveIndex,
      thongBao: version.archiveIndex === 'KHONG_DOC_DUOC' ? 'Không đọc được mục lục (gói hỏng, có mật khẩu, hoặc RAR, 7z chỉ lưu).' : null,
      tep: rows.map((row) => ({ duongDan: row.path, kichThuoc: row.size })),
    };
  }

  @Get('kho-ho-so/tai-lieu/:documentId')
  async getDocument(@CurrentUser() me: UserContext, @Param('documentId') documentId: string) {
    const { document, download } = await this.documentOr404(me, documentId);
    // M28-8 (docs/61 mục 4.10): xem tài liệu HAN_CHE/MAT ghi nhật ký truy cập.
    await logConfidentialDocument(this.prisma, me, document, { kind: 'XEM_NHAY_CAM', path: `/api/kho-ho-so/tai-lieu/${document.id}`, action: 'XEM_CHI_TIET' });
    const [view] = await this.viewDocuments([document]);
    return { ...view!, duocTai: download };
  }

  /** Quyền sửa mô tả của một tài liệu theo phạm vi (dự án: HO_SO_DU_AN_SUA của M27). */
  private assertCanEditDocument(access: DocAccess, document: { scope: DocStoreScope; projectId: string | null; orgUnitId: string | null }): void {
    if (document.scope === 'DU_AN') {
      requirePermission(access.me, 'HO_SO_DU_AN_SUA', document.projectId);
      return;
    }
    this.assertCanEditScope(access, document.scope, document.orgUnitId);
  }

  private canManage(me: UserContext, document: { scope: DocStoreScope; projectId: string | null }): boolean {
    if (document.scope === 'DU_AN') return can(me, 'KHO_HO_SO_QUAN_LY', document.projectId) || can(me, 'HO_SO_DU_AN_QUAN_LY', document.projectId);
    return can(me, 'KHO_HO_SO_QUAN_LY', null);
  }

  @Patch('kho-ho-so/tai-lieu/:documentId')
  async patchDocument(@CurrentUser() me: UserContext, @Param('documentId') documentId: string, @Body() body: unknown) {
    const input = parseInput(PatchDocumentInput, body);
    const { document, access } = await this.documentOr404(me, documentId);
    this.assertCanEditDocument(access, document);
    if (document.status === 'HUY') throw new BadRequestException('Tài liệu đã hủy, không sửa.');
    // Sau ban hành, loại có khóa: chỉ sửa qua "sửa sau ban hành" (KHO_HO_SO_QUAN_LY, có lý do, có lịch sử) — docs/61 mục 4.3.
    if (await this.isLocked(document)) throw new BadRequestException('Tài liệu đã ban hành và khóa — sửa mô tả cần quyền quản lý kho, có lý do (sửa sau ban hành).');
    await this.assertNotShared(document);
    if (input.doMat && input.doMat !== document.confidentiality && document.createdById !== me.userId && !this.canManage(me, document)) {
      throw new ForbiddenException('Chỉ người tạo hoặc người quản lý kho đổi được độ mật.');
    }
    if (input.loai) {
      const types = await docTypes(this.prisma);
      if (!types.some((item) => item.ma === input.loai)) throw new BadRequestException(`Loại hồ sơ "${input.loai}" không có trong cấu hình.`);
    }
    const data: Prisma.ProjectDocumentUpdateInput = {
      name: input.ten,
      docTypeCode: input.loai,
      confidentiality: input.doMat,
      description: input.moTa,
      summary: input.trichYeu,
      signerName: input.nguoiKy,
      documentNumber: input.soVanBan,
      documentDate: input.ngayVanBan,
      issuedBy: input.noiBanHanh,
      labels: input.nhan ? [...new Set(input.nhan)] : undefined,
      hasPaperOriginal: input.coBanGiay,
      paperLocation: input.noiGiuBanGiay,
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.projectDocument.update({ where: { id: document.id }, data });
      await writeAudit(tx, {
        entityType: 'ProjectDocument', entityId: document.id, action: 'SUA', projectId: document.projectId, userId: me.userId,
        before: { doMat: document.confidentiality, loai: document.docTypeCode }, after: input,
      });
    });
    const again = await this.documentOr404(me, document.id);
    const [view] = await this.viewDocuments([again.document]);
    return view!;
  }

  /**
   * Tải tệp một phiên bản. Mọi phạm vi. Chỉ định mức XEM không tải được. Mã băm lệch → lỗi toàn vẹn.
   * M28-8: `?xem=1` trả tệp để xem trực tuyến (inline). Tài liệu HAN_CHE/MAT: xem ghi XEM_NHAY_CAM, tải ghi XUAT_NHAY_CAM nhóm HO_SO_MAT.
   */
  @Get('kho-ho-so/tai-lieu/:documentId/phien-ban/:versionId/tep')
  async downloadVersion(
    @CurrentUser() me: UserContext,
    @Param('documentId') documentId: string,
    @Param('versionId') versionId: string,
    @Query('xem') xem?: string,
  ): Promise<StreamableFile> {
    const { document, download } = await this.documentOr404(me, documentId);
    uuidOr404(versionId, 'Không tìm thấy tệp.');
    const version = document.versions.find((item) => item.id === versionId);
    if (!version) throw new NotFoundException('Không tìm thấy tệp.');
    if (!download) throw new ForbiddenException('Bạn chỉ được chỉ định xem, không được tải tệp này.');
    const file = await this.prisma.attachment.findFirst({ where: { entityType: 'ProjectDocumentVersion', entityId: version.id } });
    if (!file) throw new NotFoundException('Không tìm thấy tệp.');
    if (document.disposalStatus === 'DA_HUY_TEP') throw new BadRequestException('Tệp đã hủy theo biên bản; chỉ còn bản ghi và mã băm.');
    const bytes = await readStoredFile(file.storageKey).catch(() => null);
    if (!bytes || sha256(bytes) !== file.sha256) {
      // Lỗi toàn vẹn (docs/61 mục 4.3, như M22-6): ghi nhật ký truy cập rồi báo lỗi, không trả tệp.
      await this.prisma.accessLog.create({
        data: {
          kind: 'XEM_NHAY_CAM', userId: me.userId, username: me.username, category: 'LOI_TOAN_VEN', projectId: document.projectId, method: 'GET',
          path: `/api/kho-ho-so/tai-lieu/${document.id}/phien-ban/${version.id}/tep`,
          detail: { taiLieuId: document.id, phienBanId: version.id, sha256: file.sha256, loi: bytes ? 'LECH_MA_BAM' : 'MAT_TEP' },
        },
      });
      throw new InternalServerErrorException('Tệp lưu trữ không khớp mã băm (lỗi toàn vẹn) — báo quản trị.');
    }
    const inline = xem === '1' || xem === 'true';
    await logConfidentialDocument(this.prisma, me, document, {
      kind: inline ? 'XEM_NHAY_CAM' : 'XUAT_NHAY_CAM', path: `/api/kho-ho-so/tai-lieu/${document.id}/phien-ban/${version.id}/tep`,
      versionId: version.id, action: inline ? 'XEM_TRUC_TUYEN' : 'TAI_TEP',
    });
    return new StreamableFile(bytes, {
      type: file.mimeType,
      disposition: `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    });
  }

  /**
   * Gói nén một thư mục kho công ty, đơn vị (M28-2c, docs/61 mục 4.1, 4.10): thư mục con người xuất thấy, chỉ tài liệu người xuất
   * được tải. Gói có tài liệu HAN_CHE hoặc MAT → ghi AccessLog XUAT_NHAY_CAM nhóm HO_SO_MAT kèm mã tài liệu trước khi trả byte.
   * Nhánh dự án dùng gói của M27 (du-an/:projectId/ho-so/thu-muc/:folderId/goi).
   */
  @Get('kho-ho-so/thu-muc/:folderId/goi')
  async zip(@CurrentUser() me: UserContext, @Param('folderId') folderId: string): Promise<StreamableFile> {
    const { folder, folders, visible, access } = await this.folderContext(me, folderId);
    const root = visible.find((item) => item.id === folder.id)!;
    const built = await buildStoreZip(this.prisma, root, visible, downloadableDocumentsWhere(access, folders));
    const path = `/api/kho-ho-so/thu-muc/${folder.id}/goi`;
    if (built.confidentialIds.length) {
      await this.prisma.accessLog.create({
        data: {
          kind: 'XUAT_NHAY_CAM', userId: me.userId, username: me.username, category: 'HO_SO_MAT', projectId: null, method: 'GET', path,
          detail: { thuMucId: folder.id, ten: folder.name, phamVi: folder.scope, taiLieuIds: built.confidentialIds },
        },
      });
    }
    await writeAudit(this.prisma, {
      entityType: 'ProjectFolder', entityId: folder.id, action: 'XUAT_GOI', projectId: null, userId: me.userId,
      after: { phamVi: folder.scope, soDong: built.rows.length, soTaiLieuHanCheMat: built.confidentialIds.length },
    });
    return new StreamableFile(built.buffer, {
      type: 'application/zip',
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent('kho-ho-so.zip')}`,
    });
  }

  // ---------------------------------------------------------------- vòng đời: ban hành, thay thế, sửa sau ban hành, giữ hồ sơ, đến hạn (M28-2)

  private canIssue(me: UserContext, document: { projectId: string | null }): boolean {
    return can(me, 'KHO_HO_SO_BAN_HANH', document.projectId ?? null);
  }

  /**
   * Ban hành (docs/61 mục 4.3, PL-16 CHUA-DOI-CHIEU): kiểm trường mô tả bắt buộc của loại, ghi issuedAt, tính hạn lưu theo nhóm.
   * Loại có khóa: sau đó không thêm phiên bản, không sửa mô tả (trừ sửa sau ban hành), không hủy. Ban hành trong phần mềm khác ký số.
   */
  @Post('kho-ho-so/tai-lieu/:documentId/ban-hanh')
  async issue(@CurrentUser() me: UserContext, @Param('documentId') documentId: string) {
    const { document } = await this.documentOr404(me, documentId);
    if (!this.canIssue(me, document)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_BAN_HANH).');
    if (document.status !== 'HIEN_HANH') throw new BadRequestException('Chỉ ban hành tài liệu đang hiện hành.');
    if (document.issuedAt) throw new BadRequestException('Tài liệu đã ban hành.');
    const types = await docTypes(this.prisma);
    const type = document.docTypeCode ? types.find((item) => item.ma === document.docTypeCode) : undefined;
    if (!type) throw new BadRequestException('Chọn loại hồ sơ trước khi ban hành.');
    // VC-1d: hồ sơ thiết kế — 368 bật cấu hình thì phải qua Chia sẻ trước khi Phát hành (ban hành).
    const cde = await this.cdeConfig();
    if (isDesignDocument(document, cde) && cde.batBuocChiaSeTruocPhatHanh && !document.sharedAt) {
      throw new ConflictException('Hồ sơ thiết kế còn ở trạng thái Đang soạn. Theo cấu hình của công ty, phải chia sẻ để xem xét trước khi ban hành (Phát hành).');
    }
    const values: Record<(typeof type.truongBatBuoc)[number], unknown> = {
      soVanBan: document.documentNumber, ngayVanBan: document.documentDate, noiBanHanh: document.issuedBy, trichYeu: document.summary, nguoiKy: document.signerName,
    };
    const missing = type.truongBatBuoc.filter((field) => values[field] === null || values[field] === undefined || values[field] === '');
    if (missing.length) throw new BadRequestException({ statusCode: 400, message: `Thiếu thông tin bắt buộc của loại "${type.ten}": ${missing.join(', ')}.`, thieu: missing });
    const now = new Date();
    const group = (await retentionGroups(this.prisma)).find((item) => item.ma === (document.retentionGroup ?? type.nhomThoiHan));
    // M28-2d: mốc KET_THUC_DU_AN, KET_THUC_HOP_DONG đã xảy ra trước khi ban hành thì tính ngay.
    const retentionUntil = computeRetentionUntil(group, { documentDate: document.documentDate, issuedAt: now, ...(await retentionAnchors(this.prisma, document)) });
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.projectDocument.updateMany({
        where: { id: document.id, issuedAt: null, status: 'HIEN_HANH' },
        data: { issuedAt: now, issuedById: me.userId, retentionGroup: group?.ma ?? document.retentionGroup, retentionUntil },
      });
      if (!r.count) throw new ConflictException('Tài liệu vừa được ban hành hoặc đổi trạng thái — tải lại.');
      await writeAudit(tx, {
        entityType: 'ProjectDocument', entityId: document.id, action: 'BAN_HANH', projectId: document.projectId, userId: me.userId,
        after: { banHanhLuc: now, khoa: type.khoaKhiBanHanh, nhomThoiHan: group?.ma ?? null, hanLuu: retentionUntil },
      });
    });
    const again = await this.documentOr404(me, document.id);
    const [view] = await this.viewDocuments([again.document]);
    return { ...view!, khoa: type.khoaKhiBanHanh, ghiChuKySo: SIGNATURE_NOTICE };
  }

  /**
   * VC-1d: Đang soạn → Chia sẻ cho tài liệu hồ sơ thiết kế chưa ban hành. Người có quyền sửa tài liệu gửi đi xem xét (phải có tệp);
   * từ lúc này khóa sửa mô tả và thêm phiên bản cho tới khi ban hành (Phát hành) hoặc bị trả về Đang soạn.
   */
  @Post('kho-ho-so/tai-lieu/:documentId/chia-se')
  async shareForReview(@CurrentUser() me: UserContext, @Param('documentId') documentId: string, @Body() body: unknown) {
    const { ghiChu } = parseInput(CdeShareInput, body ?? {});
    const { document, access } = await this.documentOr404(me, documentId);
    this.assertCanEditDocument(access, document);
    if (!isDesignDocument(document, await this.cdeConfig())) throw new BadRequestException('Chỉ tài liệu loại hồ sơ thiết kế (theo cấu hình vòng đời thông tin) mới chia sẻ để xem xét được.');
    if (document.status !== 'HIEN_HANH' || document.issuedAt) throw new ConflictException('Chỉ chia sẻ được tài liệu đang soạn (chưa ban hành, chưa thay thế, chưa hủy).');
    if (document.sharedAt) throw new ConflictException('Tài liệu đã ở trạng thái Chia sẻ rồi.');
    if (!document.versions.length) throw new BadRequestException('Phải có tệp trước khi chia sẻ để xem xét.');
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.projectDocument.updateMany({ where: { id: document.id, status: 'HIEN_HANH', issuedAt: null, sharedAt: null }, data: { sharedAt: new Date(), sharedById: me.userId, shareNote: ghiChu ?? null } });
      if (!r.count) throw new ConflictException('Tài liệu vừa được người khác thay đổi — tải lại.');
      await writeAudit(tx, { entityType: 'ProjectDocument', entityId: document.id, action: 'CHIA_SE_XEM_XET', projectId: document.projectId, userId: me.userId, before: { trangThaiVongDoi: 'DANG_SOAN' }, after: { trangThaiVongDoi: 'CHIA_SE', ghiChu: ghiChu ?? null } });
    });
    const again = await this.documentOr404(me, document.id);
    const [view] = await this.viewDocuments([again.document]);
    return view!;
  }

  /** VC-1d: Chia sẻ → Đang soạn. Người chia sẻ hoặc người tạo tự rút về, hoặc người có quyền ban hành trả lại. Phải ghi lý do. */
  @Post('kho-ho-so/tai-lieu/:documentId/tra-ve-dang-soan')
  async backToDraft(@CurrentUser() me: UserContext, @Param('documentId') documentId: string, @Body() body: unknown) {
    const { lyDo } = parseInput(CdeReasonInput, body ?? {});
    const { document, access } = await this.documentOr404(me, documentId);
    if (document.status !== 'HIEN_HANH' || document.issuedAt || !document.sharedAt) throw new ConflictException('Chỉ trả về Đang soạn được tài liệu đang ở trạng thái Chia sẻ.');
    const isAuthor = document.sharedById === me.userId || document.createdById === me.userId;
    if (isAuthor) this.assertCanEditDocument(access, document);
    else if (!this.canIssue(me, document)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_BAN_HANH).');
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.projectDocument.updateMany({ where: { id: document.id, status: 'HIEN_HANH', issuedAt: null, sharedAt: { not: null } }, data: { sharedAt: null, sharedById: null, shareNote: null } });
      if (!r.count) throw new ConflictException('Tài liệu vừa được người khác thay đổi — tải lại.');
      await writeAudit(tx, { entityType: 'ProjectDocument', entityId: document.id, action: isAuthor ? 'RUT_CHIA_SE' : 'TRA_LAI_DANG_SOAN', projectId: document.projectId, userId: me.userId, before: { trangThaiVongDoi: 'CHIA_SE' }, after: { trangThaiVongDoi: 'DANG_SOAN', lyDo } });
    });
    const again = await this.documentOr404(me, document.id);
    const [view] = await this.viewDocuments([again.document]);
    return view!;
  }

  /** Đánh dấu tài liệu mới thay thế tài liệu này (docs/61 mục 4.3): cũ chuyển THAY_THE, vẫn xem được, có nhãn trỏ sang tài liệu mới. */
  @Post('kho-ho-so/tai-lieu/:documentId/thay-the')
  async replace(@CurrentUser() me: UserContext, @Param('documentId') documentId: string, @Body() body: unknown) {
    const input = parseInput(ReplaceInput, body);
    const { document, access } = await this.documentOr404(me, documentId);
    if (document.issuedAt ? !this.canIssue(me, document) : false) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_BAN_HANH).');
    if (!document.issuedAt) this.assertCanEditDocument(access, document);
    if (document.status !== 'HIEN_HANH') throw new BadRequestException('Chỉ tài liệu đang hiện hành mới đánh dấu đã thay thế.');
    if (input.taiLieuMoiId === document.id) throw new BadRequestException('Tài liệu không thay thế chính nó.');
    const { document: newer } = await this.documentOr404(me, input.taiLieuMoiId);
    if (newer.status !== 'HIEN_HANH') throw new BadRequestException('Tài liệu thay thế phải đang hiện hành.');
    if (newer.scope !== document.scope || newer.projectId !== document.projectId || newer.orgUnitId !== document.orgUnitId) {
      throw new BadRequestException('Tài liệu thay thế phải cùng phạm vi.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.projectDocument.update({ where: { id: document.id }, data: { status: 'THAY_THE', replacedById: newer.id } });
      await writeAudit(tx, {
        entityType: 'ProjectDocument', entityId: document.id, action: 'THAY_THE', projectId: document.projectId, userId: me.userId,
        after: { trangThai: 'THAY_THE', thayTheBoi: newer.id, lyDo: input.lyDo ?? null },
      });
    });
    const again = await this.documentOr404(me, document.id);
    const [view] = await this.viewDocuments([again.document]);
    return view!;
  }

  /** Sửa lỗi mô tả sau ban hành (docs/61 mục 4.3): chỉ KHO_HO_SO_QUAN_LY, bắt buộc lý do, ghi giá trị cũ – mới. Tệp không bao giờ đổi. */
  @Post('kho-ho-so/tai-lieu/:documentId/sua-sau-ban-hanh')
  async correctAfterIssue(@CurrentUser() me: UserContext, @Param('documentId') documentId: string, @Body() body: unknown) {
    const input = parseInput(CorrectInput, body);
    const { document } = await this.documentOr404(me, documentId);
    if (!document.issuedAt) throw new BadRequestException('Tài liệu chưa ban hành — sửa mô tả bình thường.');
    if (!this.canManage(me, document)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_QUAN_LY).');
    if (input.loai) {
      const types = await docTypes(this.prisma);
      if (!types.some((item) => item.ma === input.loai)) throw new BadRequestException(`Loại hồ sơ "${input.loai}" không có trong cấu hình.`);
    }
    const fields: [keyof typeof input, keyof typeof document][] = [
      ['ten', 'name'], ['loai', 'docTypeCode'], ['moTa', 'description'], ['trichYeu', 'summary'], ['nguoiKy', 'signerName'],
      ['soVanBan', 'documentNumber'], ['ngayVanBan', 'documentDate'], ['noiBanHanh', 'issuedBy'], ['coBanGiay', 'hasPaperOriginal'], ['noiGiuBanGiay', 'paperLocation'],
    ];
    const norm = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : (v ?? null));
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const data: Record<string, unknown> = {};
    for (const [key, column] of fields) {
      if (input[key] === undefined) continue;
      if (norm(input[key]) === norm(document[column])) continue;
      before[key] = norm(document[column]);
      after[key] = norm(input[key]);
      data[column] = input[key];
    }
    if (!Object.keys(data).length) throw new BadRequestException('Không có thông tin nào thay đổi.');
    await this.prisma.$transaction(async (tx) => {
      await tx.projectDocument.update({ where: { id: document.id }, data: data as Prisma.ProjectDocumentUpdateInput });
      await writeAudit(tx, { entityType: 'ProjectDocument', entityId: document.id, action: 'SUA_SAU_BAN_HANH', projectId: document.projectId, userId: me.userId, before, after: { ...after, lyDo: input.lyDo } });
    });
    const again = await this.documentOr404(me, document.id);
    const [view] = await this.viewDocuments([again.document]);
    return view!;
  }

  /** Lịch sử của tài liệu (tải lên, phiên bản, ban hành, sửa sau ban hành có giá trị cũ – mới, thay thế, giữ hồ sơ, đến hạn). */
  @Get('kho-ho-so/tai-lieu/:documentId/lich-su')
  async history(@CurrentUser() me: UserContext, @Param('documentId') documentId: string) {
    const { document } = await this.documentOr404(me, documentId);
    const rows = await this.prisma.auditLog.findMany({ where: { entityType: 'ProjectDocument', entityId: document.id }, orderBy: { at: 'asc' }, take: 500 });
    const people = [...new Set(rows.flatMap((row) => (row.userId ? [row.userId] : [])))];
    const names = new Map((people.length ? await this.prisma.user.findMany({ where: { id: { in: people } }, select: { id: true, fullName: true } }) : []).map((u) => [u.id, u.fullName]));
    return rows.map((row) => ({ hanhDong: row.action, luc: row.at, nguoi: row.userId ? (names.get(row.userId) ?? null) : null, truoc: row.before, sau: row.after }));
  }

  /** Đặt hoặc gỡ giữ hồ sơ (docs/61 mục 4.4): KHO_HO_SO_QUAN_LY, có lý do. Đang giữ thì không đến hạn, không đề nghị hủy được. */
  @Post('kho-ho-so/tai-lieu/:documentId/giu-ho-so')
  async legalHold(@CurrentUser() me: UserContext, @Param('documentId') documentId: string, @Body() body: unknown) {
    const input = parseInput(LegalHoldInput, body);
    const { document } = await this.documentOr404(me, documentId);
    if (!this.canManage(me, document)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_QUAN_LY).');
    if (document.legalHold === input.giu) throw new BadRequestException(input.giu ? 'Tài liệu đang được giữ.' : 'Tài liệu không ở trạng thái giữ.');
    if (input.giu && document.disposalStatus === 'DA_HUY_TEP') throw new BadRequestException('Tệp đã hủy.');
    await this.prisma.$transaction(async (tx) => {
      await tx.projectDocument.update({
        where: { id: document.id },
        data: input.giu
          ? { legalHold: true, legalHoldReason: input.lyDo, legalHoldById: me.userId, legalHoldAt: new Date(), ...(document.disposalStatus === 'DEN_HAN' ? { disposalStatus: 'KHONG' as const } : {}) }
          : { legalHold: false, legalHoldReason: null, legalHoldById: null, legalHoldAt: null },
      });
      await writeAudit(tx, {
        entityType: 'ProjectDocument', entityId: document.id, action: input.giu ? 'GIU_HO_SO' : 'GO_GIU_HO_SO', projectId: document.projectId, userId: me.userId,
        before: { giuHoSo: document.legalHold, trangThaiHuy: document.disposalStatus }, after: { giuHoSo: input.giu, lyDo: input.lyDo },
      });
    });
    const again = await this.documentOr404(me, document.id);
    const [view] = await this.viewDocuments([again.document]);
    return view!;
  }

  /** Danh sách "Đến hạn xem xét" (docs/61 mục 4.4): chạy đánh dấu đến hạn rồi trả tài liệu DEN_HAN người hỏi quản lý được. Không xóa gì. */
  @Get('kho-ho-so/den-han')
  async due(@CurrentUser() me: UserContext) {
    if (!canAnywhere(me, 'KHO_HO_SO_QUAN_LY') && !canAnywhere(me, 'HO_SO_DU_AN_QUAN_LY')) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_QUAN_LY).');
    }
    await markDueDocuments(this.prisma, new Date());
    const rows = await this.prisma.projectDocument.findMany({
      where: { disposalStatus: 'DEN_HAN', legalHold: false },
      include: { versions: { orderBy: { versionNumber: 'asc' } } },
      orderBy: { retentionUntil: 'asc' },
      take: 500,
    });
    const access = await loadDocAccess(this.prisma, me);
    const mine: DocumentRow[] = [];
    for (const row of rows) {
      if (!this.canManage(me, row)) continue;
      if ((await documentVisibility(this.prisma, me, row.id, access)).visible) mine.push(row);
    }
    return this.viewDocuments(mine);
  }

  // ---------------------------------------------------------------- chỉ định người xem

  private async targetOf(me: UserContext, input: { taiLieuId?: string; thuMucId?: string }) {
    if (input.taiLieuId) {
      const { document } = await this.documentOr404(me, input.taiLieuId);
      return { kind: 'document' as const, scope: document.scope, projectId: document.projectId, confidentiality: document.confidentiality, id: document.id };
    }
    const row = await this.prisma.projectFolder.findUnique({ where: { id: input.thuMucId! } });
    if (!row) throw new NotFoundException(FOLDER_MISSING);
    if (row.scope === 'DU_AN') {
      if (!row.projectId || !can(me, 'DU_AN_XEM', row.projectId)) throw new NotFoundException(FOLDER_MISSING);
    } else {
      await this.folderContext(me, row.id);
    }
    return { kind: 'folder' as const, scope: row.scope, projectId: row.projectId, confidentiality: null, id: row.id };
  }

  @Post('kho-ho-so/chi-dinh')
  async grant(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(GrantInput, body);
    const target = await this.targetOf(me, input);
    if (!this.canManage(me, target)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_QUAN_LY).');
    if (input.nguoiDungId === me.userId) throw new BadRequestException('Không tự chỉ định cho chính mình.');
    if (input.hetHan && input.hetHan.getTime() <= Date.now()) throw new BadRequestException('Hạn chỉ định phải sau thời điểm hiện tại.');
    const grantee = await this.prisma.user.findUnique({ where: { id: input.nguoiDungId }, select: { id: true, active: true, external: true } });
    if (!grantee || !grantee.active) throw new NotFoundException('Không tìm thấy người dùng.');
    // Tài khoản ngoài chỉ qua chia sẻ có hạn (M28-8), không qua chỉ định.
    if (grantee.external) throw new BadRequestException('Tài khoản ngoài không chỉ định được — dùng chia sẻ có hạn.');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.documentAccessGrant.create({
        data: {
          documentId: target.kind === 'document' ? target.id : null,
          folderId: target.kind === 'folder' ? target.id : null,
          userId: grantee.id, level: input.quyen, reason: input.lyDo, grantedById: me.userId, expiresAt: input.hetHan ?? null,
        },
      });
      await writeAudit(tx, {
        entityType: 'DocumentAccessGrant', entityId: created.id, action: 'CHI_DINH_XEM', projectId: target.projectId, userId: me.userId,
        after: { taiLieuId: created.documentId, thuMucId: created.folderId, nguoiDungId: grantee.id, quyen: input.quyen, lyDo: input.lyDo, hetHan: input.hetHan ?? null },
      });
      return created;
    });
    return this.viewGrant(row);
  }

  private viewGrant(row: { id: string; documentId: string | null; folderId: string | null; userId: string; level: string; reason: string; grantedById: string | null; expiresAt: Date | null; revokedAt: Date | null; createdAt: Date }) {
    return {
      id: row.id, taiLieuId: row.documentId, thuMucId: row.folderId, nguoiDungId: row.userId, quyen: row.level, lyDo: row.reason,
      nguoiCapId: row.grantedById, hetHan: row.expiresAt, thuHoiLuc: row.revokedAt, luc: row.createdAt,
      conHieuLuc: !row.revokedAt && (!row.expiresAt || row.expiresAt.getTime() > Date.now()),
    };
  }

  @Get('kho-ho-so/chi-dinh')
  async grants(@CurrentUser() me: UserContext, @Query('taiLieuId') taiLieuId?: string, @Query('thuMucId') thuMucId?: string) {
    if (Boolean(taiLieuId) === Boolean(thuMucId)) throw new BadRequestException('Cần đúng một trong taiLieuId, thuMucId.');
    if (taiLieuId) uuidOr404(taiLieuId, DOCUMENT_MISSING);
    if (thuMucId) uuidOr404(thuMucId, FOLDER_MISSING);
    const target = await this.targetOf(me, { taiLieuId, thuMucId });
    if (!this.canManage(me, target)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_QUAN_LY).');
    const rows = await this.prisma.documentAccessGrant.findMany({
      where: target.kind === 'document' ? { documentId: target.id } : { folderId: target.id },
      orderBy: { createdAt: 'desc' },
    });
    const names = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: rows.map((row) => row.userId) } }, select: { id: true, fullName: true } })).map((user) => [user.id, user.fullName]),
    );
    return rows.map((row) => ({ ...this.viewGrant(row), nguoiDung: names.get(row.userId) ?? null }));
  }

  @Post('kho-ho-so/chi-dinh/:grantId/thu-hoi')
  async revoke(@CurrentUser() me: UserContext, @Param('grantId') grantId: string, @Body() body: unknown) {
    uuidOr404(grantId, 'Không tìm thấy chỉ định.');
    const input = parseInput(RevokeInput, body ?? {});
    const row = await this.prisma.documentAccessGrant.findUnique({ where: { id: grantId } });
    if (!row) throw new NotFoundException('Không tìm thấy chỉ định.');
    const target = await this.targetOf(me, { taiLieuId: row.documentId ?? undefined, thuMucId: row.folderId ?? undefined }).catch(() => null);
    if (!target) throw new NotFoundException('Không tìm thấy chỉ định.');
    if (!this.canManage(me, target)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_QUAN_LY).');
    if (row.revokedAt) throw new BadRequestException('Chỉ định đã thu hồi.');
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.documentAccessGrant.update({ where: { id: row.id }, data: { revokedAt: new Date(), revokedById: me.userId } });
      await writeAudit(tx, { entityType: 'DocumentAccessGrant', entityId: row.id, action: 'THU_HOI_CHI_DINH', projectId: target.projectId, userId: me.userId, after: { lyDo: input.lyDo ?? null } });
      return result;
    });
    return this.viewGrant(updated);
  }

  /**
   * M28-9b (docs/61 mục 3.3, 4.9, 5): người có thể chỉ định xem một tài liệu, thư mục — cho ô chọn người ở màn hình chi tiết.
   * Không đòi quyền quản lý người dùng (`/nguoi-dung`), nhưng chỉ người được chỉ định (KHO_HO_SO_QUAN_LY của phạm vi) mới gọi được,
   * và chỉ trả người trong phạm vi: tài khoản nội bộ còn hoạt động; phạm vi dự án thì chỉ người có vai trò ở dự án đó hoặc toàn công ty.
   * Chỉ trả mã, họ tên, mã vai trò — không trả tên đăng nhập, liên lạc. Tối đa 50 người, lọc theo `q` (họ tên).
   */
  @Get('kho-ho-so/nguoi-chon')
  async grantCandidates(@CurrentUser() me: UserContext, @Query('taiLieuId') taiLieuId?: string, @Query('thuMucId') thuMucId?: string, @Query('q') q?: string) {
    if (Boolean(taiLieuId) === Boolean(thuMucId)) throw new BadRequestException('Cần đúng một trong taiLieuId, thuMucId.');
    if (taiLieuId) uuidOr404(taiLieuId, DOCUMENT_MISSING);
    if (thuMucId) uuidOr404(thuMucId, FOLDER_MISSING);
    const target = await this.targetOf(me, { taiLieuId, thuMucId });
    if (!this.canManage(me, target)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_QUAN_LY).');
    return pickablePeople(this.prisma, {
      external: false,
      excludeUserId: me.userId,
      projectId: target.scope === 'DU_AN' ? target.projectId : null,
      roles: null,
      q,
    });
  }

  /** M28-9b (docs/61 mục 3.1, 5): quyền thư mục hiện tại và các lựa chọn (quyền xem, vai trò tải lên) cho hộp Quyền thư mục. */
  @Get('kho-ho-so/thu-muc/:folderId/quyen')
  async folderRights(@CurrentUser() me: UserContext, @Param('folderId') folderId: string) {
    requirePermission(me, 'KHO_HO_SO_QUAN_LY', null);
    const { folder } = await this.folderContext(me, folderId);
    return {
      thuMucId: folder.id,
      quyenXem: folder.requiredPermission,
      vaiTroTaiLen: folder.uploadRoles,
      luaChonQuyen: [...PERMISSIONS],
      luaChonVaiTro: INTERNAL_ROLES,
    };
  }

  // ---------------------------------------------------------------- quản trị

  /** Số tài liệu MAT theo thư mục — không tên, không mã tài liệu (docs/61 mục 4.9, 6 số 5). */
  @Get('kho-ho-so/quan-tri/tai-lieu-mat')
  async secretCounts(@CurrentUser() me: UserContext) {
    if (!can(me, 'KHO_HO_SO_QUAN_LY', null) && !can(me, 'KHO_HO_SO_CAU_HINH', null)) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_QUAN_LY).');
    }
    const groups = await this.prisma.projectDocument.groupBy({ by: ['folderId'], where: { confidentiality: 'MAT', scope: { in: ['CONG_TY', 'DON_VI'] } }, _count: { _all: true } });
    const folders = groups.length
      ? await this.prisma.projectFolder.findMany({ where: { id: { in: groups.map((group) => group.folderId) } }, select: { id: true, name: true, scope: true, orgUnitId: true } })
      : [];
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    return groups.map((group) => {
      const folder = byId.get(group.folderId);
      return { thuMucId: group.folderId, thuMuc: folder?.name ?? null, phamVi: folder?.scope ?? null, donViId: folder?.orgUnitId ?? null, soTaiLieuMat: group._count._all };
    });
  }
}
