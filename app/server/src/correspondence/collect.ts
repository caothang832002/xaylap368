// M28-3 (docs/61 mục 4.1, 4.5, 10): tự gom mục sổ văn thư vào thư mục chỉ đọc của kho hồ sơ.
// - Cây công ty (và đơn vị): thư mục tuGom VAN_BAN_DEN / VAN_BAN_DI / NOI_BO ↔ sổ đến / đi / nội bộ của cùng phạm vi.
// - Cây hồ sơ dự án (M27): thư mục "15 Thư từ, công văn đi – đến" (tuGom VAN_THU) ↔ mọi sổ của dự án.
// Chỉ gom văn bản đến đã vào sổ và văn bản đi, nội bộ đã phát hành (không gom nháp, chờ duyệt, đã hủy). Mỗi mục lọc theo quyền xem
// mục sổ (src/correspondence/access.ts); mục MAT người không xem được tài liệu chỉ hiện "Văn bản mật" kèm số. Không chép tệp.
import type { UserContext } from '../access/user-context.js';
import type { CorrespondenceStatus, DocumentDirection } from '../generated/prisma/enums.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { entrySights } from './access.js';

export interface CollectedCorrespondence {
  nguon: string;
  ten: string;
  lienKet: string | null;
  tep: { id: string; tenTep: string; sha256: string; kichThuoc: number; storageKey: string }[];
}

const SOURCE: Record<DocumentDirection, string> = { DEN: 'Văn bản đến', DI: 'Văn bản đi', NOI_BO: 'Văn bản nội bộ' };
/** Trạng thái được gom: văn bản đến đã vào sổ (chưa hủy); văn bản đi, nội bộ đã phát hành. */
export const ARCHIVED_STATUSES: readonly CorrespondenceStatus[] = ['MOI_VAO_SO', 'CHO_Y_KIEN', 'DANG_XU_LY', 'DA_XU_LY', 'LUU_THAM_KHAO', 'DA_PHAT_HANH'];

export async function collectCorrespondence(prisma: PrismaService, me: UserContext, where: Prisma.CorrespondenceWhereInput): Promise<CollectedCorrespondence[]> {
  if (me.external) return [];
  const rows = await prisma.correspondence.findMany({
    where: { AND: [where, { status: { in: [...ARCHIVED_STATUSES] } }] },
    orderBy: [{ createdAt: 'asc' }],
    take: 2000,
  });
  const sights = await entrySights(prisma, me, rows);
  const docIds = [...new Set(rows.flatMap((row) => (row.documentId && sights.get(row.id)?.download ? [row.documentId] : [])))];
  const versions = docIds.length
    ? await prisma.projectDocumentVersion.findMany({ where: { documentId: { in: docIds } }, select: { id: true, documentId: true, versionNumber: true } })
    : [];
  const latest = new Map<string, { id: string; versionNumber: number }>();
  for (const version of versions) {
    const current = latest.get(version.documentId);
    if (!current || current.versionNumber < version.versionNumber) latest.set(version.documentId, version);
  }
  const files = latest.size
    ? await prisma.attachment.findMany({
      where: { entityType: 'ProjectDocumentVersion', entityId: { in: [...latest.values()].map((version) => version.id) } },
      select: { id: true, entityId: true, fileName: true, sha256: true, size: true, storageKey: true },
    })
    : [];
  const fileOfVersion = new Map(files.map((file) => [file.entityId, file]));
  const items: CollectedCorrespondence[] = [];
  for (const row of rows) {
    const sight = sights.get(row.id);
    if (!sight) continue;
    const label = row.reference ?? (row.number != null ? String(row.number) : '');
    if (sight.level === 'HAN_CHE') {
      items.push({ nguon: SOURCE[row.direction], ten: `${label} Văn bản mật`.trim(), lienKet: `van-thu/muc/${row.id}`, tep: [] });
      continue;
    }
    const version = row.documentId && sight.download ? latest.get(row.documentId) : undefined;
    const file = version ? fileOfVersion.get(version.id) : undefined;
    items.push({
      nguon: SOURCE[row.direction],
      ten: `${label} ${row.summary}`.trim(),
      lienKet: `van-thu/muc/${row.id}`,
      tep: file ? [{ id: file.id, tenTep: file.fileName, sha256: file.sha256, kichThuoc: file.size, storageKey: file.storageKey }] : [],
    });
  }
  return items;
}

/** Điều kiện mục sổ cho thư mục tự gom của cây công ty, đơn vị. Loại tự gom khác (nhân sự, đấu thầu…) chưa có nội dung: null. */
export function storeFolderCorrespondenceWhere(folder: { scope: string; orgUnitId: string | null; collectKind: string | null }): Prisma.CorrespondenceWhereInput | null {
  const direction: DocumentDirection | null =
    folder.collectKind === 'VAN_BAN_DEN' ? 'DEN' : folder.collectKind === 'VAN_BAN_DI' ? 'DI' : folder.collectKind === 'NOI_BO' ? 'NOI_BO' : null;
  if (!direction) return null;
  if (folder.scope === 'CONG_TY') return { scope: 'CONG_TY', direction };
  if (folder.scope === 'DON_VI' && folder.orgUnitId) return { scope: 'DON_VI', orgUnitId: folder.orgUnitId, direction };
  return null;
}
