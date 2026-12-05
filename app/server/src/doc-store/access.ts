// M28-1 (docs/61 mục 4.9): quyền xem tài liệu kho hồ sơ — hàm dùng chung `visibleDocumentsWhere`, `canViewDocument`.
// Một người xem được tài liệu khi đủ ba lớp:
//   1. Phạm vi: CONG_TY — người nội bộ có KHO_HO_SO_XEM; DON_VI — thành viên đơn vị (Employee.orgUnitId qua Employee.userId),
//      hoặc vai trò toàn công ty có KHO_HO_SO_XEM; DU_AN — DU_AN_XEM của dự án (cùng tập dự án với lớp lọc phạm vi chung).
//   2. Thư mục: requiredPermission của thư mục và mọi thư mục cha (như M27). Thư mục công ty, đơn vị: quyền ở vai trò toàn công ty.
//   3. Độ mật nội bộ: BINH_THUONG qua 1, 2 là xem; HAN_CHE thêm KHO_HO_SO_XEM_HAN_CHE hoặc được chỉ định; MAT chỉ người tạo,
//      người được chỉ định còn hạn (chỉ định ĐÚNG tài liệu đó) và vai trò trong khoHoSo.matMacDinhXem. QUAN_TRI không tự xem MAT.
// Chỉ định người xem (DocumentAccessGrant) còn hạn, chưa thu hồi: chỉ định tài liệu mở cả ba lớp cho tài liệu đó; chỉ định thư mục
// (cả thư mục con) mở lớp 1, 2 và HAN_CHE, KHÔNG mở MAT — để quản trị không tự chỉ định thư mục cho mình mà đọc được tài liệu mật.
// Truy vấn ở đây dùng client KHÔNG lọc phạm vi (tài liệu công ty, đơn vị có projectId trống) nên điều kiện lớp 1 luôn có trong where.
import type { Prisma } from '../generated/prisma/client.js';
import type { DocStoreScope } from '../generated/prisma/enums.js';
import { canAnywhere, projectsWith, visibleProjects, type ProjectSet, type UserContext } from '../access/user-context.js';
import { externalFoldersEnabled, folderIsVisible, permissionAllows, type DossierFolderRow } from '../dossiers/visibility.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { generalConfig } from './config.js';
import { routedAccessOf } from '../correspondence/routing-access.js';

export interface StoreFolderRow extends DossierFolderRow {
  scope: DocStoreScope;
  orgUnitId: string | null;
}

export interface DocAccess {
  me: UserContext;
  /** Đơn vị người dùng là thành viên (Employee.orgUnitId). */
  memberUnitIds: ReadonlySet<string>;
  /** Có KHO_HO_SO_XEM ở vai trò toàn công ty: thấy kho mọi đơn vị. */
  allUnits: boolean;
  /** Người nội bộ có KHO_HO_SO_XEM ở đâu đó: thấy kho công ty. */
  company: boolean;
  projects: ProjectSet;
  hanChe: ProjectSet;
  /** Phạm vi của vai trò trong khoHoSo.matMacDinhXem (bỏ QUAN_TRI). */
  mat: ProjectSet;
  grantedDocuments: ReadonlyMap<string, 'XEM' | 'XEM_TAI'>;
  grantedFolders: ReadonlyMap<string, 'XEM' | 'XEM_TAI'>;
  /** M28-4: mục sổ văn thư người dùng có mặt trong chuyển xử lý (người chuyển, người nhận, người làm việc M20 sinh ra). */
  routedEntryIds: ReadonlySet<string>;
}

const EMPTY: ReadonlySet<string> = new Set<string>();

function rolesProjectSet(me: UserContext, roles: ReadonlySet<string>): ProjectSet {
  const ids = new Set<string>();
  for (const scope of me.roles) {
    if (scope.role === 'QUAN_TRI' || !roles.has(scope.role)) continue;
    if (scope.projectId === null) return 'ALL';
    ids.add(scope.projectId);
  }
  return ids;
}

function upgrade(map: Map<string, 'XEM' | 'XEM_TAI'>, key: string, level: 'XEM' | 'XEM_TAI'): void {
  if (map.get(key) !== 'XEM_TAI') map.set(key, level);
}

/** Nạp một lần cho mỗi yêu cầu: thành viên đơn vị, chỉ định còn hạn, cấu hình xem mật mặc định. */
export async function loadDocAccess(prisma: PrismaService | Prisma.TransactionClient, me: UserContext, now = new Date()): Promise<DocAccess> {
  const config = await generalConfig(prisma);
  const external = me.external === true;
  const [employees, grants, routed] = external
    ? [[], [], { entryIds: new Set<string>(), documentIds: new Set<string>() }]
    : await Promise.all([
      prisma.employee.findMany({ where: { userId: me.userId }, select: { orgUnitId: true } }),
      prisma.documentAccessGrant.findMany({
        where: { userId: me.userId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        select: { documentId: true, folderId: true, level: true },
      }),
      routedAccessOf(prisma, me.userId),
    ]);
  const grantedDocuments = new Map<string, 'XEM' | 'XEM_TAI'>();
  const grantedFolders = new Map<string, 'XEM' | 'XEM_TAI'>();
  for (const grant of grants) {
    if (grant.documentId) upgrade(grantedDocuments, grant.documentId, grant.level);
    if (grant.folderId) upgrade(grantedFolders, grant.folderId, grant.level);
  }
  // M28-4 (docs/61 mục 5): người nhận chuyển xử lý, người nhận việc M20 từ văn bản đến xem và tải được tệp văn bản đó, dù không có quyền
  // thư mục — như một chỉ định đúng tài liệu đó (cả khi việc đã xong).
  for (const documentId of routed.documentIds) upgrade(grantedDocuments, documentId, 'XEM_TAI');
  const xem = projectsWith(me, 'KHO_HO_SO_XEM');
  return {
    me,
    memberUnitIds: new Set(employees.map((row) => row.orgUnitId)),
    allUnits: !external && xem === 'ALL',
    company: !external && canAnywhere(me, 'KHO_HO_SO_XEM'),
    projects: visibleProjects(me),
    hanChe: external ? new Set<string>() : projectsWith(me, 'KHO_HO_SO_XEM_HAN_CHE'),
    mat: external ? new Set<string>() : rolesProjectSet(me, new Set(config.matMacDinhXem)),
    grantedDocuments,
    grantedFolders,
    routedEntryIds: routed.entryIds,
  };
}

/** Lớp 1 cho MỘT phạm vi. */
export function scopeAllows(access: DocAccess, scope: DocStoreScope, projectId: string | null, orgUnitId: string | null): boolean {
  if (scope === 'CONG_TY') return access.company;
  if (scope === 'DON_VI') return !access.me.external && orgUnitId != null && (access.allUnits || access.memberUnitIds.has(orgUnitId));
  if (projectId == null) return false;
  return access.projects === 'ALL' || access.projects.has(projectId);
}

/** Mã thư mục được chỉ định (kể cả thư mục con), trong danh sách thư mục cho trước. */
export function grantedFolderIds(access: DocAccess, folders: readonly { id: string; parentId: string | null }[]): Set<string> {
  if (access.grantedFolders.size === 0) return new Set();
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const out = new Set<string>();
  for (const folder of folders) {
    const seen = new Set<string>();
    let current: { id: string; parentId: string | null } | undefined = folder;
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      if (access.grantedFolders.has(current.id)) {
        out.add(folder.id);
        break;
      }
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
  }
  return out;
}

/** Lớp 1 + 2 cho thư mục (không tính chỉ định). Tài khoản ngoài chỉ qua M27 (thư mục dự án mở cho vai trò ngoài). */
export function folderPassesScope(access: DocAccess, folder: StoreFolderRow, byId: ReadonlyMap<string, DossierFolderRow>, externalOpen = false): boolean {
  if (!scopeAllows(access, folder.scope, folder.projectId, folder.orgUnitId)) return false;
  if (folder.scope === 'DU_AN') return folderIsVisible(access.me, folder.projectId, folder, byId, externalOpen);
  if (access.me.external) return false;
  const seen = new Set<string>();
  let current: DossierFolderRow | undefined = folder;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    if (!permissionAllows(access.me, null, current.requiredPermission)) return false;
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return true;
}

function inSet(set: ProjectSet): Prisma.ProjectDocumentWhereInput {
  if (set === 'ALL') return {};
  return { projectId: { in: [...set] } };
}

/** Lớp 3 (độ mật) kèm người tạo và chỉ định. Dùng riêng ở M27 khi lớp 1, 2 đã kiểm theo cách của M27. */
export function confidentialityWhere(access: DocAccess, grantedFolders: ReadonlySet<string> = EMPTY): Prisma.ProjectDocumentWhereInput {
  if (access.me.external) return { confidentiality: 'BINH_THUONG' };
  const or: Prisma.ProjectDocumentWhereInput[] = [
    { confidentiality: 'BINH_THUONG' },
    { createdById: access.me.userId },
    { id: { in: [...access.grantedDocuments.keys()] } },
    { confidentiality: 'HAN_CHE', ...inSet(access.hanChe) },
    { confidentiality: 'MAT', ...inSet(access.mat) },
  ];
  if (grantedFolders.size) or.push({ confidentiality: 'HAN_CHE', folderId: { in: [...grantedFolders] } });
  return { OR: or };
}

/**
 * Điều kiện Prisma: tài liệu người dùng xem được trong tập thư mục `folders` (thường là cả cây của một hoặc nhiều phạm vi).
 * Thư mục không có trong `folders` thì tài liệu của nó coi như không xem được.
 */
export function visibleDocumentsWhere(access: DocAccess, folders: readonly StoreFolderRow[], externalOpen = false): Prisma.ProjectDocumentWhereInput {
  const byId = new Map<string, DossierFolderRow>(folders.map((folder) => [folder.id, folder]));
  const passing = folders.filter((folder) => folderPassesScope(access, folder, byId, externalOpen)).map((folder) => folder.id);
  const granted = access.me.external ? new Set<string>() : grantedFolderIds(access, folders);
  const allIds = folders.map((folder) => folder.id);
  const or: Prisma.ProjectDocumentWhereInput[] = [
    { AND: [{ folderId: { in: passing } }, confidentialityWhere(access, granted)] },
  ];
  if (!access.me.external) {
    if (access.grantedDocuments.size) or.push({ id: { in: [...access.grantedDocuments.keys()] }, folderId: { in: allIds } });
    if (granted.size) {
      or.push({
        folderId: { in: [...granted] },
        OR: [{ confidentiality: { not: 'MAT' } }, { createdById: access.me.userId }, { confidentiality: 'MAT', ...inSet(access.mat) }],
      });
    }
  }
  return { OR: or };
}

/** Thư mục hiện trên cây: qua lớp 1, 2; hoặc được chỉ định (cả con); hoặc là cha của chỗ được chỉ định (để đi tới được). */
export function visibleStoreFolders(access: DocAccess, folders: readonly StoreFolderRow[], grantedDocFolderIds: ReadonlySet<string> = EMPTY): StoreFolderRow[] {
  const byId = new Map<string, StoreFolderRow>(folders.map((folder) => [folder.id, folder]));
  const granted = access.me.external ? new Set<string>() : grantedFolderIds(access, folders);
  const show = new Set<string>();
  for (const folder of folders) {
    if (folderPassesScope(access, folder, byId) || granted.has(folder.id)) show.add(folder.id);
  }
  for (const start of [...granted, ...grantedDocFolderIds]) {
    let current = byId.get(start);
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      show.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
  }
  return folders.filter((folder) => show.has(folder.id));
}

export async function foldersOfScope(
  db: Pick<PrismaService, 'projectFolder'>,
  scope: DocStoreScope,
  key: { projectId?: string | null; orgUnitId?: string | null },
): Promise<StoreFolderRow[]> {
  const where: Prisma.ProjectFolderWhereInput =
    scope === 'CONG_TY' ? { scope } : scope === 'DON_VI' ? { scope, orgUnitId: key.orgUnitId ?? '' } : { scope, projectId: key.projectId ?? '' };
  return db.projectFolder.findMany({ where, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
}

export interface DocumentVisibility {
  visible: boolean;
  /** Được tải tệp: xem được qua lớp 1–3, hoặc được chỉ định mức XEM_TAI. Chỉ định mức XEM chỉ xem trực tuyến (M28-9). */
  download: boolean;
}

/** Quyền xem MỘT tài liệu, mọi phạm vi. Không phân biệt "không có" và "không được xem". */
export async function documentVisibility(prisma: PrismaService, me: UserContext, documentId: string, access?: DocAccess): Promise<DocumentVisibility> {
  const hidden = { visible: false, download: false };
  const document = await prisma.projectDocument.findUnique({
    where: { id: documentId },
    select: { id: true, scope: true, projectId: true, orgUnitId: true, folderId: true },
  });
  if (!document) return hidden;
  const ctx = access ?? await loadDocAccess(prisma, me);
  if (me.external && document.scope !== 'DU_AN') return hidden;
  const folders = await foldersOfScope(prisma, document.scope, document);
  const externalOpen = me.external && document.projectId
    ? await externalFoldersEnabled(prisma.forUser(me) as ScopedPrisma, document.projectId)
    : false;
  const count = await prisma.projectDocument.count({ where: { AND: [{ id: document.id }, visibleDocumentsWhere(ctx, folders, externalOpen)] } });
  if (count === 0) return hidden;
  // Chỉ có đường chỉ định mức XEM thì không tải.
  const strict = await prisma.projectDocument.count({
    where: {
      AND: [
        { id: document.id },
        visibleDocumentsWhere({ ...ctx, grantedDocuments: onlyDownload(ctx.grantedDocuments), grantedFolders: onlyDownload(ctx.grantedFolders) }, folders, externalOpen),
      ],
    },
  });
  return { visible: true, download: strict > 0 };
}

/** Tài liệu người dùng ĐƯỢC TẢI trong tập thư mục (bỏ đường chỉ định mức XEM) — dùng cho gói nén (M28-2c). */
export function downloadableDocumentsWhere(access: DocAccess, folders: readonly StoreFolderRow[], externalOpen = false): Prisma.ProjectDocumentWhereInput {
  return visibleDocumentsWhere({ ...access, grantedDocuments: onlyDownload(access.grantedDocuments), grantedFolders: onlyDownload(access.grantedFolders) }, folders, externalOpen);
}

function onlyDownload(map: ReadonlyMap<string, 'XEM' | 'XEM_TAI'>): Map<string, 'XEM' | 'XEM_TAI'> {
  return new Map([...map].filter(([, level]) => level === 'XEM_TAI'));
}

export async function canViewDocument(prisma: PrismaService, me: UserContext, documentId: string): Promise<boolean> {
  return (await documentVisibility(prisma, me, documentId)).visible;
}

/** Tệp của phiên bản tài liệu có được tải không (đường dẫn tệp chung /tep/:id). Ẩn cả khi người xem biết mã tệp. */
export async function documentFileVisible(prisma: PrismaService, me: UserContext, versionId: string): Promise<boolean> {
  const version = await prisma.projectDocumentVersion.findUnique({ where: { id: versionId }, select: { documentId: true } });
  if (!version) return false;
  return (await documentVisibility(prisma, me, version.documentId)).download;
}
