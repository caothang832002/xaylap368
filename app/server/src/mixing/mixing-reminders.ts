// M16-1b (docs/51 mục M16.4; docs/46 mục M7): nhắc loại TRAM_TRON ở trung tâm nhắc hạn — mẻ trộn vượt sai số cân (CAN_XU_LY) chưa ghi
// cách xử lý. Người nhận: người có quyền TRAM_TRON_GHI (ghi được cách xử lý), ở bất kỳ phạm vi nào.
// Trạm trộn là danh mục toàn công ty, không thuộc dự án → mục nhắc không có dự án (`duAnId: null`); bảng ReminderNotification cho phép
// projectId trống cho loại này (phiên tự động chọn cách gắn: mục nhắc không dự án, thay vì gắn tạm vào một dự án nhận vé).
// Hạn = ngày trộn; mẻ nào cũng quá hạn từ ngày trộn (cần xử lý ngay). Khóa theo mẻ nên mỗi mẻ chỉ nhắc một lần; xử lý xong thì hết nhắc.
import { canAnywhere, type UserContext } from '../access/user-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';

const MAX_ITEMS = 500;

export async function mixingReminders(prisma: PrismaService, me: UserContext, at: Date) {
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
      duAnId: null,
      moTa: `Mẻ trộn số ${b.number} (cấp phối ${b.design.code}) ngày ${ngay} ở trạm ${b.plant.code} – ${b.plant.name} vượt sai số cân, chưa ghi cách xử lý`,
      hetHan: b.mixDay,
      muc: { kind: 'QUA_HAN' as const, daysLeft: daysBetween(at, b.mixDay) },
    };
  });
}
