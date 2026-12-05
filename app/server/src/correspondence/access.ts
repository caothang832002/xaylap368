// M28-3 (docs/61 mục 4.9 "Quyền với sổ văn thư"; PL-72 CHUA-DOI-CHIEU): ai xem được mục sổ, ai giữ sổ.
// - Văn thư phụ trách sổ (`VAN_THU_SO`): sổ công ty, đơn vị cần vai trò toàn công ty; sổ dự án cần quyền ở dự án đó. Văn thư thấy mọi mục
//   của sổ mình phụ trách, trừ mục MAT chỉ thấy số, ngày, "văn bản mật" (giữ liên tục sổ) — trừ khi xem được tài liệu của mục.
// - Người khác: xem mục khi xem được tài liệu kho của mục (ba lớp quyền src/doc-store/access.ts), là người lập mục, hoặc là người trong
//   CorrespondenceRouting (M28-4: người chuyển, người nhận, người làm việc M20 sinh ra — src/correspondence/routing-access.ts).
// - Tài khoản ngoài không dùng sổ văn thư.
// Tệp của mục là tệp của tài liệu kho: chỉ tải khi quyền tài liệu cho tải (documentVisibility.download).
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import type { DocStoreScope } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { documentVisibility, loadDocAccess, type DocAccess } from '../doc-store/access.js';

export interface BookScope {
  scope: DocStoreScope;
  projectId: string | null;
  orgUnitId: string | null;
}

/** Văn thư phụ trách sổ (lập, cấu hình sổ; vào sổ đến; cấp số, phát hành; hủy giữ số). */
export function managesBook(me: UserContext, book: BookScope): boolean {
  if (me.external) return false;
  if (book.scope === 'DU_AN') return book.projectId != null && can(me, 'VAN_THU_SO', book.projectId);
  return can(me, 'VAN_THU_SO', null);
}

/** Lập văn bản đi, nội bộ ở trạng thái nháp trong sổ này. */
export function draftsInBook(me: UserContext, book: BookScope): boolean {
  if (me.external) return false;
  if (managesBook(me, book)) return true;
  if (book.scope === 'DU_AN') return book.projectId != null && can(me, 'VAN_THU_SOAN', book.projectId);
  return canAnywhere(me, 'VAN_THU_SOAN');
}

/** Thấy sổ trong danh sách (để chọn sổ khi soạn, xem số đã cấp): giữ sổ, soạn được, hoặc thấy kho của phạm vi đó. */
export function seesBook(me: UserContext, book: BookScope, access: DocAccess): boolean {
  if (me.external) return false;
  if (managesBook(me, book) || draftsInBook(me, book)) return true;
  if (book.scope === 'CONG_TY') return access.company;
  if (book.scope === 'DON_VI') return book.orgUnitId != null && (access.allUnits || access.memberUnitIds.has(book.orgUnitId));
  return book.projectId != null && (access.projects === 'ALL' || access.projects.has(book.projectId));
}

export type EntryLevel = 'DAY_DU' | 'HAN_CHE';

export interface EntryAccessRow extends BookScope {
  id: string;
  confidentiality: string;
  documentId: string | null;
  createdById: string;
}

export interface EntrySight {
  level: EntryLevel;
  /** Tải được tệp của tài liệu kho gắn với mục. */
  download: boolean;
}

/** Mức xem từng mục sổ của một người. Mục không có trong kết quả = không xem được (không lộ cả số). */
export async function entrySights(prisma: PrismaService, me: UserContext, rows: readonly EntryAccessRow[], access?: DocAccess): Promise<Map<string, EntrySight>> {
  const out = new Map<string, EntrySight>();
  if (me.external || rows.length === 0) return out;
  const ctx = access ?? await loadDocAccess(prisma, me);
  const docSight = new Map<string, { visible: boolean; download: boolean }>();
  for (const row of rows) {
    let doc = { visible: false, download: false };
    if (row.documentId) {
      const cached = docSight.get(row.documentId);
      doc = cached ?? await documentVisibility(prisma, me, row.documentId, ctx);
      docSight.set(row.documentId, doc);
    }
    if (doc.visible || row.createdById === me.userId || ctx.routedEntryIds.has(row.id)) {
      out.set(row.id, { level: 'DAY_DU', download: doc.download });
      continue;
    }
    if (managesBook(me, row)) {
      out.set(row.id, row.confidentiality === 'MAT' ? { level: 'HAN_CHE', download: false } : { level: 'DAY_DU', download: false });
    }
  }
  return out;
}
