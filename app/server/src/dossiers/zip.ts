// M27-1 (docs/58 mục F.4): gói nén một thư mục, gồm thư mục con người xuất được thấy, kèm mục lục.
// Tệp sai mã băm không đưa vào gói. Thư mục hồ sơ hoàn thành chỉ ghi dòng trỏ sang M6, không chép tệp.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import JSZip from 'jszip';
import type { UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { safeFileName, safePathPart, uniqueName } from '../completion/records-calc.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { SENSITIVE_COLLECT_KINDS, type CollectKind } from './folder-template.js';
import { collectFolder, type CollectedItem } from './collect.js';
import type { DossierFolderRow } from './visibility.js';

export interface ZipRow {
  stt: number;
  duongDan: string;
  tenTep: string;
  nguon: string;
  sha256: string;
}

export interface DossierZip {
  buffer: Buffer;
  sensitive: boolean;
  rows: ZipRow[];
  /** M28-8 (docs/61 mục 4.10): mã tài liệu độ mật HAN_CHE hoặc MAT có trong gói — bộ điều khiển ghi AccessLog nhóm HO_SO_MAT. */
  confidentialIds: string[];
}

export function descendantIds(folders: readonly DossierFolderRow[], rootId: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const folder of folders) {
    if (!folder.parentId) continue;
    const list = children.get(folder.parentId) ?? [];
    list.push(folder.id);
    children.set(folder.parentId, list);
  }
  const ids = new Set<string>();
  const walk = (id: string) => {
    if (ids.has(id)) return;
    ids.add(id);
    for (const child of children.get(id) ?? []) walk(child);
  };
  walk(rootId);
  return ids;
}

export function folderPath(folder: DossierFolderRow, byId: ReadonlyMap<string, DossierFolderRow>, rootId: string): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  let current: DossierFolderRow | undefined = folder;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.push(safePathPart(current.name));
    if (current.id === rootId) break;
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return parts.reverse().join('/');
}

export function subtreeIsSensitive(folders: readonly DossierFolderRow[]): boolean {
  return folders.some((folder) => folder.requiredPermission === 'CHI_PHI_XEM' || (folder.collectKind != null && SENSITIVE_COLLECT_KINDS.includes(folder.collectKind as CollectKind)));
}

export async function putFile(zip: JSZip, itemPath: string, file: CollectedItem['tep'][number], rows: ZipRow[], nguon: string, used: Set<string>): Promise<void> {
  let content: Buffer;
  try {
    content = await readFile(join(uploadDir(), file.storageKey));
  } catch {
    rows.push({ stt: rows.length + 1, duongDan: itemPath, tenTep: file.tenTep, nguon: `${nguon} (không đọc được tệp)`, sha256: '' });
    return;
  }
  if (sha256(content) !== file.sha256) {
    rows.push({ stt: rows.length + 1, duongDan: itemPath, tenTep: file.tenTep, nguon: `${nguon} (mã băm không khớp, không đưa vào gói)`, sha256: '' });
    return;
  }
  const name = uniqueName(safeFileName(file.tenTep), used);
  const path = `${itemPath}/${name}`;
  zip.file(path, content);
  rows.push({ stt: rows.length + 1, duongDan: path, tenTep: name, nguon, sha256: file.sha256 });
}

/** `confidential`: điều kiện lớp độ mật nội bộ (M28-1, docs/61 mục 4.9) — tài liệu không xem được thì không vào gói. */
export async function buildDossierZip(
  scoped: ScopedPrisma, me: UserContext, projectId: string, root: DossierFolderRow, visible: readonly DossierFolderRow[],
  confidential: Prisma.ProjectDocumentWhereInput = { confidentiality: 'BINH_THUONG' },
  raw?: PrismaService,
): Promise<DossierZip> {
  const ids = descendantIds(visible, root.id);
  const subtree = visible.filter((folder) => ids.has(folder.id));
  const byId = new Map(subtree.map((folder) => [folder.id, folder]));
  const zip = new JSZip();
  const rows: ZipRow[] = [];
  const usedByDir = new Map<string, Set<string>>();
  const names = (dir: string) => {
    const set = usedByDir.get(dir) ?? new Set<string>();
    usedByDir.set(dir, set);
    return set;
  };

  const normalIds = subtree.filter((folder) => folder.kind === 'THUONG').map((folder) => folder.id);
  const documents = normalIds.length
    ? await scoped.projectDocument.findMany({
      where: { projectId, folderId: { in: normalIds }, AND: [confidential] },
      include: { versions: { orderBy: { versionNumber: 'asc' } } },
      orderBy: { name: 'asc' },
    })
    : [];
  const versionIds = documents.flatMap((document) => document.versions.map((version) => version.id));
  const attachments = versionIds.length
    ? await scoped.attachment.findMany({
      where: { entityType: 'ProjectDocumentVersion', entityId: { in: versionIds } },
      select: { id: true, entityId: true, fileName: true, sha256: true, size: true, storageKey: true },
    })
    : [];
  const fileOf = new Map(attachments.map((file) => [file.entityId, file]));

  for (const document of documents) {
    const folder = byId.get(document.folderId);
    if (!folder) continue;
    const dir = `${folderPath(folder, byId, root.id)}/${safePathPart(document.name)}`;
    for (const version of document.versions) {
      const file = fileOf.get(version.id);
      if (!file) continue;
      await putFile(zip, dir, { ...file, tenTep: file.fileName, kichThuoc: file.size }, rows, 'Tài liệu', names(dir));
    }
  }

  for (const folder of subtree) {
    if (folder.kind !== 'TU_GOM') continue;
    const dir = folderPath(folder, byId, root.id);
    const items = await collectFolder(scoped, me, projectId, folder, raw);
    for (const item of items) {
      if (!item.tep.length) {
        rows.push({
          stt: rows.length + 1,
          duongDan: dir,
          tenTep: item.lienKet ?? item.ten,
          nguon: `${item.nguon} (trỏ, không sao chép tệp)`,
          sha256: '',
        });
        continue;
      }
      for (const file of item.tep) await putFile(zip, dir, file, rows, item.nguon, names(dir));
    }
  }

  const lines = ['STT\tĐường dẫn\tTên tệp\tNguồn\tSHA-256', ...rows.map((row) => [row.stt, row.duongDan, row.tenTep, row.nguon, row.sha256].join('\t'))];
  zip.file('MUC-LUC.txt', `${lines.join('\n')}\n`);
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  const confidentialIds = documents.filter((document) => document.confidentiality !== 'BINH_THUONG').map((document) => document.id);
  return { buffer, sensitive: subtreeIsSensitive(subtree), rows, confidentialIds };
}
