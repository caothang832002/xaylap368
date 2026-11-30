// M27-1 (docs/58 mục F.4, F.5): thư mục nào người xem được thấy.
// Quyền xem thêm (requiredPermission) xét cả thư mục cha. Tài khoản ngoài còn cần cờ externalFolders của dự án
// và vai trò của mình nằm trong danh sách của đúng thư mục đó.
import type { Permission } from '../access/permissions.js';
import { PERMISSIONS } from '../access/permissions.js';
import { can, type UserContext } from '../access/user-context.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';

export interface DossierFolderRow {
  id: string;
  projectId: string;
  templateCode: string | null;
  name: string;
  parentId: string | null;
  sortOrder: number;
  kind: 'THUONG' | 'TU_GOM';
  collectKind: string | null;
  externalRoles: string[];
  requiredPermission: string | null;
  externalUpload: boolean;
}

const KNOWN_PERMISSIONS = new Set<string>(PERMISSIONS);

export function permissionAllows(me: UserContext, projectId: string, permission: string | null): boolean {
  if (!permission) return true;
  if (!KNOWN_PERMISSIONS.has(permission)) return false;
  return can(me, permission as Permission, projectId);
}

export function ancestorChain(folder: DossierFolderRow, byId: ReadonlyMap<string, DossierFolderRow>): DossierFolderRow[] {
  const chain: DossierFolderRow[] = [];
  const seen = new Set<string>();
  let current: DossierFolderRow | undefined = folder;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain;
}

/** `externalOpen` là cờ externalFolders của dự án, đọc tươi từ cơ sở dữ liệu. */
export function folderIsVisible(
  me: UserContext,
  projectId: string,
  folder: DossierFolderRow,
  byId: ReadonlyMap<string, DossierFolderRow>,
  externalOpen: boolean,
): boolean {
  const chain = ancestorChain(folder, byId);
  if (!chain.every((item) => permissionAllows(me, projectId, item.requiredPermission))) return false;
  if (!me.external) return true;
  if (!externalOpen) return false;
  const roles = new Set<string>(me.roles.filter((role) => role.projectId === projectId).map((role) => role.role));
  return folder.externalRoles.some((role) => roles.has(role));
}

export async function externalFoldersEnabled(scoped: ScopedPrisma, projectId: string): Promise<boolean> {
  const row = await scoped.externalAccessSetting.findUnique({ where: { projectId }, select: { externalFolders: true } });
  return row?.externalFolders === true;
}

export async function foldersOf(scoped: ScopedPrisma, projectId: string): Promise<DossierFolderRow[]> {
  return scoped.projectFolder.findMany({ where: { projectId }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
}

export function visibleFolders(me: UserContext, projectId: string, folders: DossierFolderRow[], externalOpen: boolean): DossierFolderRow[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  return folders.filter((folder) => folderIsVisible(me, projectId, folder, byId, externalOpen));
}

/** Tệp của phiên bản tài liệu có được tải không. Ẩn cả khi người xem biết mã tệp. */
export async function documentFileVisible(scoped: ScopedPrisma, me: UserContext, versionId: string): Promise<boolean> {
  const version = await scoped.projectDocumentVersion.findUnique({ where: { id: versionId }, select: { projectId: true, documentId: true } });
  if (!version) return false;
  const document = await scoped.projectDocument.findUnique({ where: { id: version.documentId }, select: { folderId: true, projectId: true } });
  if (!document || document.projectId !== version.projectId) return false;
  const folders = await foldersOf(scoped, version.projectId);
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const folder = byId.get(document.folderId);
  if (!folder) return false;
  const open = me.external ? await externalFoldersEnabled(scoped, version.projectId) : true;
  return folderIsVisible(me, version.projectId, folder, byId, open);
}

export function moveCreatesCycle(folders: readonly { id: string; parentId: string | null }[], folderId: string, newParentId: string | null): boolean {
  if (!newParentId) return false;
  if (newParentId === folderId) return true;
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const seen = new Set<string>();
  let current: string | null = newParentId;
  while (current) {
    if (current === folderId || seen.has(current)) return true;
    seen.add(current);
    current = byId.get(current)?.parentId ?? null;
  }
  return false;
}
