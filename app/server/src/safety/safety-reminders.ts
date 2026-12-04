// M23-1 (docs/56 mục 3.7): nhắc hạn loại AN_TOAN — khung. Ở việc này chỉ có một nguồn: tài liệu an toàn bắt buộc chưa có bản đã duyệt
// (chỉ khi 368 đã đánh dấu loại bắt buộc trong cấu hình `anToan`; mặc định chưa loại nào bắt buộc nên không có dòng nào).
// Người nhận: người có AN_TOAN_TAI_LIEU_SUA của dự án (lập, duyệt được tài liệu). Tài khoản ngoài không nhận.
// M23-3b thêm nguồn giấy phép quá giờ chưa đóng. Các nguồn khác của mục 3.7 (lượt kiểm tra quá hạn, thẻ an toàn sắp hết hạn, sự cố chưa tiếp nhận, nghĩa vụ báo
// cáo) thêm ở M23-2…M23-6 vào hàm này.
import { can, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { safetyConfig, type SafetyConfig } from './safety-config.js';
import { expirePermits } from './safety-permit-jobs.js';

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
  const scoped = prisma.forUser(me);
  const items: SafetyReminderItem[] = [];
  const required = (config ?? (await safetyConfig(prisma))).loaiTaiLieu.filter((t) => t.batBuoc);
  if (required.length) {
    const projects = (await scoped.project.findMany({ select: { id: true, code: true } })).filter((p) => can(me, 'AN_TOAN_TAI_LIEU_SUA', p.id));
    const approved = projects.length
      ? await scoped.safetyDocument.findMany({
          where: { projectId: { in: projects.map((p) => p.id) }, status: 'DA_DUYET', docType: { in: required.map((t) => t.ma) } },
          select: { projectId: true, docType: true },
        })
      : [];
    const has = new Set(approved.map((d) => `${d.projectId}|${d.docType}`));
    for (const p of projects) {
      for (const t of required) {
        if (has.has(`${p.id}|${t.ma}`)) continue;
        items.push({ loai: 'AN_TOAN', id: p.id, khoaId: `tai-lieu:${p.id}:${t.ma}`, duAnId: p.id, moTa: `Dự án ${p.code}: chưa có bản đã duyệt của tài liệu an toàn bắt buộc "${t.ten}"`, hetHan: at, muc: { kind: 'QUA_HAN', daysLeft: 0 } });
      }
    }
  }
  // M23-3b (docs/56 mục 3.7, 4.3): giấy phép làm việc quá giờ chưa đóng (HET_HAN) — nhắc người cấp được (GIAY_PHEP_CAP) và người giám sát tại chỗ.
  // Tiến trình 15 phút chuyển trạng thái; ở đây chạy lại phần hết hạn trong phạm vi người xem để nhắc không trễ.
  await expirePermits(scoped, at);
  const expired = await scoped.workPermit.findMany({ where: { status: 'HET_HAN' }, select: { id: true, projectId: true, number: true, location: true, expiredAt: true, supervisorUserId: true } });
  for (const p of expired) {
    if (!can(me, 'GIAY_PHEP_CAP', p.projectId) && p.supervisorUserId !== me.userId) continue;
    items.push({ loai: 'AN_TOAN', id: p.id, khoaId: `giay-phep-het-han:${p.id}`, duAnId: p.projectId, moTa: `Giấy phép làm việc ${p.number} (${p.location}) đã quá giờ hiệu lực mà chưa đóng`, hetHan: p.expiredAt ?? at, muc: { kind: 'QUA_HAN', daysLeft: 0 } });
  }
  return items;
}
