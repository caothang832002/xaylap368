// M17-2 (docs/51 mục M17.4; docs/46 mục M7): nhắc loại DAU_THAU ở trung tâm nhắc hạn — hạn nộp thầu (mốc cấu hình `dauThau.mocNhacHanNop`,
// mặc định trước 7, 3, 1 ngày; quá hạn khi đã qua ngày đóng thầu mà chưa nộp) và hạn làm rõ chưa trả lời (cùng mốc).
// Chỉ cơ hội chưa nộp, chưa kết thúc (THEO_DOI, CHO_QUYET_DINH, THAM_GIA). Người nhận: người có DAU_THAU_SUA ở vai trò toàn công ty, hoặc
// người phụ trách cơ hội. Cơ hội không thuộc dự án → `duAnId: null`. Chứng chỉ doanh nghiệp: capability-reminders.ts (M17-1).
import { can, type UserContext } from '../access/user-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { reminderLevel } from '../reminders/reminders.js';
import { BID_SETTING_KEY, bidConfigOf, closingDay, deadlineLevel, OPEN_BEFORE_SUBMIT } from './bid-calc.js';

const MAX_ITEMS = 500;

export async function bidReminders(prisma: PrismaService, me: UserContext, at: Date) {
  const all = can(me, 'DAU_THAU_SUA', null);
  const owned = { ownerId: me.userId };
  const rows = await prisma.bidOpportunity.findMany({
    where: { status: { in: [...OPEN_BEFORE_SUBMIT] }, ...(all ? {} : owned) },
    orderBy: { submissionDeadline: 'asc' },
    take: MAX_ITEMS,
  });
  const clarifications = await prisma.bidClarification.findMany({
    where: { answer: null, dueDate: { not: null }, opportunity: { status: { in: [...OPEN_BEFORE_SUBMIT, 'DA_NOP'] }, ...(all ? {} : owned) } },
    include: { opportunity: { select: { code: true } } },
    orderBy: { dueDate: 'asc' },
    take: MAX_ITEMS,
  });
  if (!rows.length && !clarifications.length) return [];
  const setting = await prisma.appSetting.findUnique({ where: { key: BID_SETTING_KEY } });
  const thresholds = bidConfigOf(setting?.value).mocNhacHanNop;
  return [
    ...rows.map((o) => ({
      loai: 'DAU_THAU' as const,
      id: o.id,
      khoaId: `han-nop:${o.id}`,
      duAnId: null as string | null,
      moTa: `Hạn nộp hồ sơ dự thầu ${o.code} — ${o.packageName}`,
      hetHan: closingDay(o.submissionDeadline),
      muc: deadlineLevel(o.submissionDeadline, at, thresholds),
    })),
    ...clarifications.map((c) => ({
      loai: 'DAU_THAU' as const,
      id: c.id,
      khoaId: `lam-ro:${c.id}`,
      duAnId: null as string | null,
      moTa: `Hạn làm rõ hồ sơ dự thầu ${c.opportunity.code} chưa trả lời`,
      hetHan: c.dueDate!,
      muc: reminderLevel(c.dueDate!, at, thresholds),
    })),
  ];
}
