// M23-1 (docs/56 mục 3.7): nhắc hạn loại AN_TOAN — khung. Ở việc này chỉ có một nguồn: tài liệu an toàn bắt buộc chưa có bản đã duyệt
// (chỉ khi 368 đã đánh dấu loại bắt buộc trong cấu hình `anToan`; mặc định chưa loại nào bắt buộc nên không có dòng nào).
// Người nhận: người có AN_TOAN_TAI_LIEU_SUA của dự án (lập, duyệt được tài liệu). Tài khoản ngoài không nhận.
// Các nguồn khác của mục 3.7 (lượt kiểm tra quá hạn, giấy phép sắp hết giờ, thẻ an toàn sắp hết hạn, sự cố chưa tiếp nhận, nghĩa vụ báo
// cáo) thêm ở M23-2…M23-6 vào hàm này.
import { can, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { safetyConfig, type SafetyConfig } from './safety-config.js';

export interface SafetyReminderItem {
  loai: 'AN_TOAN';
  id: string;
  khoaId: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: { kind: 'QUA_HAN'; daysLeft: number };
}

/** `config` chỉ truyền khi kiểm thử (không đổi cấu hình dùng chung của cơ sở dữ liệu); mặc định đọc `anToan`. */
export async function safetyReminders(prisma: PrismaService, me: UserContext, at: Date, config?: SafetyConfig): Promise<SafetyReminderItem[]> {
  if (me.external) return [];
  const required = (config ?? (await safetyConfig(prisma))).loaiTaiLieu.filter((t) => t.batBuoc);
  if (!required.length) return [];
  const scoped = prisma.forUser(me);
  const projects = (await scoped.project.findMany({ select: { id: true, code: true } })).filter((p) => can(me, 'AN_TOAN_TAI_LIEU_SUA', p.id));
  if (!projects.length) return [];
  const approved = await scoped.safetyDocument.findMany({
    where: { projectId: { in: projects.map((p) => p.id) }, status: 'DA_DUYET', docType: { in: required.map((t) => t.ma) } },
    select: { projectId: true, docType: true },
  });
  const has = new Set(approved.map((d) => `${d.projectId}|${d.docType}`));
  const items: SafetyReminderItem[] = [];
  for (const p of projects) {
    for (const t of required) {
      if (has.has(`${p.id}|${t.ma}`)) continue;
      items.push({ loai: 'AN_TOAN', id: p.id, khoaId: `tai-lieu:${p.id}:${t.ma}`, duAnId: p.id, moTa: `Dự án ${p.code}: chưa có bản đã duyệt của tài liệu an toàn bắt buộc "${t.ten}"`, hetHan: at, muc: { kind: 'QUA_HAN', daysLeft: 0 } });
    }
  }
  return items;
}
