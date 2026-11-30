// M19-1 (docs/52 mục 4.1, 6.9): nhắc loại NHAN_SU ở trung tâm nhắc hạn — nhân viên đã nghỉ (`DA_NGHI`) mà tài khoản phần mềm
// vẫn hoạt động. Phần mềm KHÔNG tự khóa: quản trị khóa và gỡ vai trò (ghi nhật ký DOI_QUYEN như M8-2).
// Người nhận: người có NGUOI_DUNG_QUAN_LY ở vai trò toàn công ty. Hồ sơ không thuộc dự án → `duAnId: null`.
// Các nhắc NHAN_SU khác (hợp đồng lao động, thử việc, chứng chỉ, đơn nghỉ, bảng công) thêm ở M19-2, M19-4, M19-7.
import { can, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';

const MAX_ITEMS = 500;

export async function hrReminders(prisma: PrismaService, me: UserContext, at: Date) {
  if (me.external || !can(me, 'NGUOI_DUNG_QUAN_LY', null)) return [];
  const rows = await prisma.employee.findMany({
    where: { status: 'DA_NGHI', user: { active: true } },
    select: { id: true, code: true, fullName: true, leaveDate: true, updatedAt: true, user: { select: { username: true } } },
    orderBy: { leaveDate: 'asc' },
    take: MAX_ITEMS,
  });
  return rows.map((r) => {
    const since = r.leaveDate ?? r.updatedAt;
    return {
      loai: 'NHAN_SU' as const,
      id: r.id,
      khoaId: `${r.id}:tai-khoan`,
      duAnId: null as string | null,
      moTa: `${r.fullName} (${r.code}) đã nghỉ việc nhưng tài khoản ${r.user?.username ?? ''} vẫn hoạt động — khóa tài khoản và gỡ vai trò`,
      hetHan: since,
      muc: { kind: 'QUA_HAN' as const, daysLeft: Math.min(0, daysBetween(at, since)) },
    };
  });
}
