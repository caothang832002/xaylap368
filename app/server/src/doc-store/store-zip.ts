// M28-2c (docs/61 mục 4.1, 4.9, 4.10): gói nén một thư mục kho công ty hoặc kho đơn vị, gồm thư mục con người xuất thấy được.
// Chỉ đưa vào gói tài liệu người xuất ĐƯỢC TẢI (qua ba lớp quyền, hoặc chỉ định mức XEM_TAI; chỉ định mức XEM không vào gói).
// Tệp đã hủy theo biên bản chỉ ghi một dòng mục lục; tệp lệch mã băm không vào gói (như M27). Thư mục tự gom của cây công ty
// chưa có nội dung (từ M28-3) nên không có dòng nào. Trả kèm mã các tài liệu HAN_CHE, MAT trong gói để bộ điều khiển ghi AccessLog.
import JSZip from 'jszip';
import { safePathPart } from '../completion/records-calc.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { descendantIds, folderPath, putFile, type ZipRow } from '../dossiers/zip.js';
import type { StoreFolderRow } from './access.js';

export interface StoreZip {
  buffer: Buffer;
  rows: ZipRow[];
  /** Tài liệu độ mật HAN_CHE hoặc MAT có trong gói (để ghi nhật ký truy cập nhóm HO_SO_MAT). */
  confidentialIds: string[];
}

/** `downloadable`: điều kiện tài liệu người xuất được tải (downloadableDocumentsWhere). `visible`: thư mục hiện trên cây của người xuất. */
export async function buildStoreZip(
  prisma: Pick<PrismaService, 'projectDocument' | 'attachment'>,
  root: StoreFolderRow,
  visible: readonly StoreFolderRow[],
  downloadable: Prisma.ProjectDocumentWhereInput,
): Promise<StoreZip> {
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
    ? await prisma.projectDocument.findMany({
      where: { scope: root.scope, folderId: { in: normalIds }, AND: [downloadable] },
      include: { versions: { orderBy: { versionNumber: 'asc' } } },
      orderBy: { name: 'asc' },
    })
    : [];
  const versionIds = documents.flatMap((document) => document.versions.map((version) => version.id));
  const attachments = versionIds.length
    ? await prisma.attachment.findMany({
      where: { entityType: 'ProjectDocumentVersion', entityId: { in: versionIds } },
      select: { id: true, entityId: true, fileName: true, sha256: true, size: true, storageKey: true },
    })
    : [];
  const fileOf = new Map(attachments.map((file) => [file.entityId, file]));
  const confidentialIds: string[] = [];

  for (const document of documents) {
    const folder = byId.get(document.folderId);
    if (!folder) continue;
    const dir = `${folderPath(folder, byId, root.id)}/${safePathPart(document.name)}`;
    if (document.disposalStatus === 'DA_HUY_TEP') {
      rows.push({ stt: rows.length + 1, duongDan: dir, tenTep: document.name, nguon: 'Tài liệu (tệp đã hủy theo biên bản, chỉ còn bản ghi)', sha256: '' });
      continue;
    }
    let added = false;
    for (const version of document.versions) {
      const file = fileOf.get(version.id);
      if (!file) continue;
      const before = rows.length;
      await putFile(zip, dir, { ...file, tenTep: file.fileName, kichThuoc: file.size }, rows, 'Tài liệu', names(dir));
      if (rows[before]?.sha256) added = true;
    }
    if (added && document.confidentiality !== 'BINH_THUONG') confidentialIds.push(document.id);
  }

  const lines = ['STT\tĐường dẫn\tTên tệp\tNguồn\tSHA-256', ...rows.map((row) => [row.stt, row.duongDan, row.tenTep, row.nguon, row.sha256].join('\t'))];
  zip.file('MUC-LUC.txt', `${lines.join('\n')}\n`);
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  return { buffer, rows, confidentialIds };
}
