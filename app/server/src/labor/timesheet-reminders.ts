// M13-2 (docs/49 mục 6.7): nhắc loại CHAM_CONG — thẻ chấm công đã gửi mà chưa duyệt quá số ngày cấu hình (chamCong.soNgayNhacChuaDuyet,
// mặc định 2). Chỉ người có quyền duyệt thẻ ở dự án đó thấy dòng nhắc. Dùng lại cách tính hạn của nhắc nhật ký chờ xác nhận (M2).
import { projectsWith, inProjectSet, type UserContext } from '../access/user-context.js';
import { confirmationDueDate } from '../diary/diary-progress.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { laborConfig } from './labor.controller.js';

export async function timesheetReminders(prisma: PrismaService, me: UserContext, at: Date) {
  const allowed = projectsWith(me, 'CHAM_CONG_DUYET');
  if (allowed !== 'ALL' && allowed.size === 0) return [];
  const days = (await laborConfig(prisma)).soNgayNhacChuaDuyet;
  const waiting = await prisma.forUser(me).timesheet.findMany({ where: { status: 'CHO_DUYET', submittedAt: { not: null }, ...(allowed === 'ALL' ? {} : { projectId: { in: [...allowed] } }) }, select: { id: true, projectId: true, date: true, crewId: true, submittedAt: true } });
  const crews = new Map((await prisma.crew.findMany({ where: { id: { in: [...new Set(waiting.map((w) => w.crewId))] } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  return waiting.flatMap((t) => {
    if (!inProjectSet(allowed, t.projectId)) return [];
    const due = confirmationDueDate(t.submittedAt!, at, days);
    if (!due) return [];
    const ngay = t.date.toISOString().slice(0, 10).split('-').reverse().join('/');
    return [{ loai: 'CHAM_CONG' as const, id: t.id, duAnId: t.projectId, moTa: `Thẻ chấm công ${crews.get(t.crewId) ?? ''} ngày ${ngay} chưa được duyệt`, hetHan: due, muc: { kind: 'QUA_HAN' as const, daysLeft: daysBetween(at, due) } }];
  });
}
