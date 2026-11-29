// M16-1b (docs/51 mục M16.4; docs/46 mục M7): nhắc loại TRAM_TRON ở trung tâm nhắc hạn — mẻ trộn vượt sai số cân (CAN_XU_LY) chưa ghi
// cách xử lý. Người nhận: người có quyền TRAM_TRON_GHI (ghi được cách xử lý), ở bất kỳ phạm vi nào.
// Trạm trộn là danh mục toàn công ty, không thuộc dự án → mục nhắc không có dự án (`duAnId: null`); bảng ReminderNotification cho phép
// projectId trống cho loại này (phiên tự động chọn cách gắn: mục nhắc không dự án, thay vì gắn tạm vào một dự án nhận vé).
// Hạn = ngày trộn; mẻ nào cũng quá hạn từ ngày trộn (cần xử lý ngay). Khóa theo mẻ nên mỗi mẻ chỉ nhắc một lần; xử lý xong thì hết nhắc.
// M16-2 (docs/51 mục M16.4, kiểm thử M16 số 4): vé giao chưa xác nhận nhận quá số giờ cấu hình (`tramTron.gioNhacVeChuaNhan`, mặc định
// 24) → nhắc người có TRAM_TRON_NHAN ở dự án nhận (họ là người phải xác nhận). Mục này thuộc dự án của vé. So giờ với thời điểm hiện tại.
import { canAnywhere, projectsWith, type UserContext } from '../access/user-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { isOverdueUnreceived } from './delivery-calc.js';
import { mixingConfigOf, MIXING_SETTING_KEY, vietnamDayOf } from './mixing-calc.js';

const MAX_ITEMS = 500;

export async function mixingReminders(prisma: PrismaService, me: UserContext, at: Date) {
  return [...(await batchReminders(prisma, me, at)), ...(await unreceivedTicketReminders(prisma, me, at))];
}

async function unreceivedTicketReminders(prisma: PrismaService, me: UserContext, at: Date) {
  const set = projectsWith(me, 'TRAM_TRON_NHAN');
  if (set !== 'ALL' && set.size === 0) return [];
  const config = mixingConfigOf((await prisma.appSetting.findUnique({ where: { key: MIXING_SETTING_KEY } }))?.value);
  const now = new Date();
  const cutoff = new Date(now.getTime() - config.gioNhacVeChuaNhan * 3_600_000);
  const rows = await prisma.deliveryTicket.findMany({
    where: { status: 'DA_XUAT', departedAt: { lt: cutoff }, ...(set === 'ALL' ? {} : { projectId: { in: [...set] } }) },
    include: { plant: { select: { code: true, name: true } } },
    orderBy: { departedAt: 'asc' },
    take: MAX_ITEMS,
  });
  return rows
    .filter((t) => isOverdueUnreceived(t.status, t.departedAt, now, config.gioNhacVeChuaNhan))
    .map((t) => {
      const due = vietnamDayOf(t.departedAt);
      return {
        loai: 'TRAM_TRON' as const,
        id: t.id,
        duAnId: t.projectId as string | null,
        moTa: `Vé giao số ${t.number} của trạm ${t.plant.code} – ${t.plant.name} (cấp phối ${t.designCode}, ${t.quantity.toFixed(4)} ${t.unit === 'M3' ? 'm3' : 'tấn'}) chưa được xác nhận nhận sau ${config.gioNhacVeChuaNhan} giờ`,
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
