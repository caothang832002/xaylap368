// M16-1b (docs/51 mục M16.4; docs/46 mục M7): nhắc loại TRAM_TRON ở trung tâm nhắc hạn — mẻ trộn vượt sai số cân (CAN_XU_LY) chưa ghi
// cách xử lý. Người nhận: người có quyền TRAM_TRON_GHI (ghi được cách xử lý), ở bất kỳ phạm vi nào.
// Trạm trộn là danh mục toàn công ty, không thuộc dự án → mục nhắc không có dự án (`duAnId: null`); bảng ReminderNotification cho phép
// projectId trống cho loại này (phiên tự động chọn cách gắn: mục nhắc không dự án, thay vì gắn tạm vào một dự án nhận vé).
// Hạn = ngày trộn; mẻ nào cũng quá hạn từ ngày trộn (cần xử lý ngay). Khóa theo mẻ nên mỗi mẻ chỉ nhắc một lần; xử lý xong thì hết nhắc.
import { canAnywhere, projectsWith, type UserContext } from '../access/user-context.js';
import { mixingConfigOf, MIXING_SETTING_KEY, vietnamDayOf } from './mixing-calc.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';

const MAX_ITEMS = 500;

export async function mixingReminders(prisma: PrismaService, me: UserContext, at: Date) {
  return [...(await batchReminders(prisma, me, at)), ...(await ticketReminders(prisma, me, at))];
}

/**
 * M16-2 (docs/51 mục M16.4; kiểm thử M16 số 4): vé giao đã xuất mà công trường chưa xác nhận nhận sau N giờ (cấu hình
 * tramTron.gioNhacVeChuaNhan, mặc định 24) — nhắc người có TRAM_TRON_NHAN ở dự án nhận. Mục nhắc thuộc dự án của vé. Hạn = giờ đi + N giờ.
 */
async function ticketReminders(prisma: PrismaService, me: UserContext, at: Date) {
  const projects = projectsWith(me, 'TRAM_TRON_NHAN');
  if (projects !== 'ALL' && projects.size === 0) return [];
  const config = mixingConfigOf((await prisma.appSetting.findUnique({ where: { key: MIXING_SETTING_KEY } }))?.value);
  // `at` là một NGÀY (00:00 UTC): xét đến thời điểm hiện tại nếu là hôm nay, đến hết ngày nếu là ngày đã qua hoặc ngày xem trước.
  const endOfDay = at.getTime() + 86_400_000;
  const ref = Math.min(Date.now() > at.getTime() ? Date.now() : endOfDay, endOfDay);
  const limit = new Date(ref - config.gioNhacVeChuaNhan * 3_600_000);
  const rows = await prisma.deliveryTicket.findMany({
    where: { status: 'DA_XUAT', departedAt: { lt: limit }, ...(projects === 'ALL' ? {} : { projectId: { in: [...projects] } }) },
    orderBy: { departedAt: 'asc' },
    take: MAX_ITEMS,
  });
  return rows.map((t) => {
    const due = vietnamDayOf(new Date(t.departedAt.getTime() + config.gioNhacVeChuaNhan * 3_600_000));
    return {
      loai: 'TRAM_TRON' as const,
      id: t.id,
      duAnId: t.projectId as string | null,
      moTa: `Vé giao ${t.number} (${t.designCode}) xuất lúc ${t.departedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC chưa được công trường xác nhận nhận sau ${config.gioNhacVeChuaNhan} giờ`,
      hetHan: due,
      muc: { kind: 'QUA_HAN' as const, daysLeft: daysBetween(at, due) },
    };
  });
}

async function batchReminders(prisma: PrismaService, me: UserContext, at: Date) {
  if (!canAnywhere(me, 'TRAM_TRON_GHI')) return [];
  const rows = await prisma.mixBatch.findMany({
    where: { status: 'CAN_XU_LY', mixDay: { lte: at } },
    include: { plant: { select: { code: true, name: true } }, design: { select: { code: true } } },
    orderBy: [{ mixDay: 'asc' }, { mixedAt: 'asc' }],
    take: MAX_ITEMS,
  });
  return rows.map((b) => {
    const ngay = b.mixDay.toISOString().slice(0, 10).split('-').reverse().join('/');
    return {
      loai: 'TRAM_TRON' as const,
      id: b.id,
      duAnId: null as string | null,
      moTa: `Mẻ trộn số ${b.number} (cấp phối ${b.design.code}) ngày ${ngay} ở trạm ${b.plant.code} – ${b.plant.name} vượt sai số cân, chưa ghi cách xử lý`,
      hetHan: b.mixDay,
      muc: { kind: 'QUA_HAN' as const, daysLeft: daysBetween(at, b.mixDay) },
    };
  });
}
