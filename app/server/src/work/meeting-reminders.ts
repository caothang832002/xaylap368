// M30-8 (docs/63 mục 4.6): nhắc loại CUOC_HOP.
// Trước giờ theo mốc phút. Có người ngoài thì thêm mốc ngày (khóa riêng, mốc = số ngày × 1440).
// Người trả lời không tham dự không được nhắc. Quá hạn ghi "đã họp" nhắc một lần, khóa ổn định.
import type { UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween, type ReminderLevel } from '../reminders/reminders.js';
import { addCalendarDays, vnDate, workingDaysAfter, type WorkCalendar } from './work-calendar.js';
import { cuocHopConfig } from './meeting-config.js';
import { giaoViecConfig } from './work-config.js';
import { isoDay, utcDay } from './meeting-series.js';

export interface MeetingReminder {
  loai: 'CUOC_HOP';
  id: string;
  khoaId: string;
  duAnId: string | null;
  moTa: string;
  hetHan: Date;
  muc: NonNullable<ReminderLevel>;
}

async function calendarOf(prisma: PrismaService): Promise<WorkCalendar> {
  const base = await giaoViecConfig(prisma);
  const holidays = await prisma.holiday.findMany({ select: { date: true } });
  const ngayNghi = [...new Set([...base.ngayNghi, ...holidays.map((row) => isoDay(row.date))])];
  return { ngayLamViec: base.ngayLamViec, ngayNghi };
}

function declined(attendees: { userId: string | null; response: string }[], userId: string): boolean {
  return attendees.some((row) => row.userId === userId && row.response === 'KHONG_THAM_DU');
}

/** Nhắc họp của một người tại thời điểm `at`. Tài khoản ngoài không có nhắc. */
export async function meetingReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<MeetingReminder[]> {
  if (me.external) return [];
  const config = await cuocHopConfig(prisma);
  const calendar = await calendarOf(prisma);
  const today = vnDate(at);
  const meetings = await prisma.meeting.findMany({
    where: {
      status: 'DU_KIEN',
      OR: [{ chairId: me.userId }, { secretaryId: me.userId }, { attendees: { some: { userId: me.userId } } }],
    },
    select: {
      id: true,
      number: true,
      title: true,
      projectId: true,
      startsAt: true,
      endsAt: true,
      chairId: true,
      secretaryId: true,
      attendees: { select: { userId: true, response: true, externalName: true } },
    },
  });
  const items: MeetingReminder[] = [];
  for (const meeting of meetings) {
    const involved = meeting.chairId === me.userId || meeting.secretaryId === me.userId || meeting.attendees.some((row) => row.userId === me.userId);
    if (involved && !declined(meeting.attendees, me.userId)) {
      const delta = meeting.startsAt.getTime() - at.getTime();
      for (const minutes of config.mocNhacPhut) {
        if (delta > 0 && delta <= minutes * 60_000) {
          items.push({
            loai: 'CUOC_HOP',
            id: meeting.id,
            khoaId: meeting.id,
            duAnId: meeting.projectId,
            moTa: `Sắp đến giờ họp: ${meeting.title}`,
            hetHan: utcDay(vnDate(meeting.startsAt)),
            muc: { kind: 'MOC', moc: minutes, daysLeft: daysBetween(at, meeting.startsAt) },
          });
        }
      }
      const hasExternal = meeting.attendees.some((row) => row.externalName);
      const days = config.mocNhacNgayCoNguoiNgoai;
      if (hasExternal && days > 0 && addCalendarDays(today, days) === vnDate(meeting.startsAt)) {
        items.push({
          loai: 'CUOC_HOP',
          id: meeting.id,
          khoaId: `${meeting.id}:ngay`,
          duAnId: meeting.projectId,
          moTa: `Cuộc họp có người ngoài sắp tới: ${meeting.title}`,
          hetHan: utcDay(vnDate(meeting.startsAt)),
          muc: { kind: 'MOC', moc: days * 1440, daysLeft: daysBetween(at, meeting.startsAt) },
        });
      }
    }
    if (workingDaysAfter(vnDate(meeting.endsAt), today, calendar) <= config.ngayNhacChuaGhi) continue;
    const secretaryOk = meeting.secretaryId != null && !declined(meeting.attendees, meeting.secretaryId);
    const recipient = secretaryOk ? meeting.secretaryId : !declined(meeting.attendees, meeting.chairId) ? meeting.chairId : null;
    if (recipient !== me.userId) continue;
    items.push({
      loai: 'CUOC_HOP',
      id: meeting.id,
      khoaId: `${meeting.id}:chua-ghi`,
      duAnId: meeting.projectId,
      moTa: `Cuộc họp ${meeting.number} đã qua giờ mà chưa ghi đã họp`,
      hetHan: utcDay(vnDate(meeting.endsAt)),
      muc: { kind: 'QUA_HAN', daysLeft: daysBetween(at, meeting.endsAt) },
    });
  }
  return items;
}
