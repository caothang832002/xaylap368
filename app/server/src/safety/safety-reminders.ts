// M23-1 (docs/56 mục 3.7): nhắc hạn loại AN_TOAN — KHUNG. Bản này chỉ có một nguồn: loại tài liệu an toàn được 368 đánh dấu bắt buộc
// (cấu hình anToan.loaiTaiLieu[].batBuoc, mặc định không loại nào — CHUA-DOI-CHIEU) mà dự án chưa có phiên bản đã duyệt.
// Các nguồn khác của mục 3.7 (lượt kiểm tra, giấy phép, phân tích rủi ro, thẻ an toàn, sự cố, nghĩa vụ báo cáo) thêm ở M23-3…M23-6.
// Người nhận: người có AN_TOAN_TAI_LIEU_SUA ở dự án (lớp lọc phạm vi dự án cắt phần còn lại). Tài khoản ngoài không nhận.
import { can, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { safetyConfig } from './safety-config.js';

export interface SafetyReminderItem {
  loai: 'AN_TOAN';
  id: string;
  khoaId: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: { kind: 'QUA_HAN'; daysLeft: number };
}

/** Loại tài liệu bắt buộc mà dự án chưa có phiên bản DA_DUYET (thuần, để kiểm thử). */
export function missingMandatoryDocTypes(
  docTypes: readonly { ma: string; ten: string; batBuoc: boolean }[],
  approvedTypes: ReadonlySet<string>,
): { ma: string; ten: string }[] {
  return docTypes.filter((t) => t.batBuoc && !approvedTypes.has(t.ma)).map((t) => ({ ma: t.ma, ten: t.ten }));
}

export async function safetyReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<SafetyReminderItem[]> {
  if (me.external) return [];
  const config = await safetyConfig(prisma);
  const mandatory = config.loaiTaiLieu.filter((t) => t.batBuoc);
  if (mandatory.length === 0) return []; // Tham số trống: không nhắc (docs/56 kiểm thử số 7).
  const scoped = prisma.forUser(me);
  const projects = await scoped.project.findMany({ select: { id: true, code: true } });
  const mine = projects.filter((p) => can(me, 'AN_TOAN_TAI_LIEU_SUA', p.id));
  if (mine.length === 0) return [];
  const approved = await scoped.safetyDocumentVersion.findMany({
    where: { projectId: { in: mine.map((p) => p.id) }, status: 'DA_DUYET' },
    select: { projectId: true, document: { select: { docType: true } } },
  });
  const byProject = new Map<string, Set<string>>();
  for (const v of approved) {
    const set = byProject.get(v.projectId) ?? new Set<string>();
    set.add(v.document.docType);
    byProject.set(v.projectId, set);
  }
  const day = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  const items: SafetyReminderItem[] = [];
  for (const p of mine) {
    for (const t of missingMandatoryDocTypes(mandatory, byProject.get(p.id) ?? new Set())) {
      items.push({
        loai: 'AN_TOAN',
        id: p.id,
        khoaId: `tai-lieu:${p.id}:${t.ma}`,
        duAnId: p.id,
        moTa: `Dự án ${p.code} chưa có bản duyệt của tài liệu an toàn bắt buộc "${t.ten}" (danh sách bắt buộc chưa đối chiếu văn bản gốc)`,
        hetHan: day,
        muc: { kind: 'QUA_HAN', daysLeft: 0 },
      });
    }
  }
  return items;
}
