// M30-8 (docs/63 mục 3.4, 4.6): ngày sinh của mẫu họp và tiến trình sinh buổi trong 60 ngày.
// Hàm ngày là hàm thuần. Chạy lại không tạo buổi trùng (khóa mẫu + ngày).
// Tiến trình không gửi lại thư mời — thư mời chỉ khi người dùng tạo.
import { Prisma } from '../generated/prisma/client.js';
import type { MeetingAttendance, MeetingResponse } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { addCalendarDays, vnDate, weekday } from './work-calendar.js';
import { clampMonthDay } from './work-recurrence.js';

export const SERIES_HORIZON_DAYS = 60;
const LOCK = Prisma.sql`SELECT pg_advisory_xact_lock(hashtext('cuoc-hop-m30'))`;

export interface SeriesDateSpec {
  rule: 'HANG_TUAN' | 'HANG_THANG';
  weekday: number | null;
  monthDay: number | null;
  monthOrdinal: number | null;
  startsOn: string;
  endsOn: string;
}

export interface MeetingClock {
  startMinute: number;
  durationMinutes: number;
}

type Tx = Prisma.TransactionClient;

export function meetingNumber(seq: number): string {
  return `HOP-${String(seq).padStart(4, '0')}`;
}

export function utcDay(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

export function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Phút trong ngày theo giờ Việt Nam (UTC+7). */
export function vnMinuteOfDay(instant: Date): number {
  const shifted = new Date(instant.getTime() + 7 * 60 * 60 * 1000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

/** Mốc giờ Việt Nam của một ngày buổi họp. */
export function occurrenceInstant(day: string, startMinute: number): Date {
  const hh = String(Math.floor(startMinute / 60)).padStart(2, '0');
  const mm = String(startMinute % 60).padStart(2, '0');
  return new Date(`${day}T${hh}:${mm}:00+07:00`);
}

/** Cộng tháng lịch. Ngày vượt quá ngày cuối tháng thì kẹp về ngày cuối. */
export function addCalendarMonths(iso: string, months: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const index = year * 12 + (month - 1) + months;
  return clampMonthDay(Math.floor(index / 12), (index % 12) + 1, day);
}

/** Đến ngày nằm trong khoảng từ ngày bắt đầu và không quá 12 tháng. */
export function withinTwelveMonths(startsOn: string, endsOn: string): boolean {
  return startsOn <= endsOn && endsOn <= addCalendarMonths(startsOn, 12);
}

/** Lỗi quy luật, hoặc null khi hợp lệ. */
export function seriesSpecError(spec: SeriesDateSpec): string | null {
  if (spec.endsOn < spec.startsOn) return 'Ngày kết thúc mẫu phải sau hoặc bằng ngày bắt đầu.';
  if (!withinTwelveMonths(spec.startsOn, spec.endsOn)) return 'Mẫu lặp dài tối đa 12 tháng.';
  if (spec.rule === 'HANG_TUAN') {
    if (spec.weekday == null || spec.monthDay != null || spec.monthOrdinal != null) return 'Mẫu lặp theo tuần chỉ chọn một thứ.';
    return null;
  }
  const byDay = spec.monthDay != null;
  const byOrdinal = spec.monthOrdinal != null && spec.weekday != null;
  if (byDay === byOrdinal) return 'Mẫu lặp theo tháng phải chọn ngày trong tháng hoặc thứ N của tháng, không chọn cả hai.';
  if (byDay && (spec.weekday != null || spec.monthOrdinal != null)) return 'Mẫu lặp theo ngày trong tháng không chọn thêm thứ.';
  if (spec.monthOrdinal != null && spec.weekday == null) return 'Mẫu lặp theo thứ N của tháng phải chọn thứ.';
  return null;
}

/** Khung giờ lấy từ giờ bắt đầu và giờ kết thúc. Trả về câu lỗi khi không hợp lệ. */
export function meetingClock(startsAt: Date, endsAt: Date): MeetingClock | string {
  const ms = endsAt.getTime() - startsAt.getTime();
  if (!(ms > 0)) return 'Giờ kết thúc phải sau giờ bắt đầu.';
  if (ms % 60_000 !== 0) return 'Giờ họp phải chẵn phút.';
  const durationMinutes = ms / 60_000;
  if (durationMinutes > 1440) return 'Cuộc họp không dài quá 24 giờ.';
  return { startMinute: vnMinuteOfDay(startsAt), durationMinutes };
}

function nthWeekdayOfMonth(year: number, month: number, ordinal: number, wanted: number): string | null {
  const first = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  const delta = (wanted - weekday(first) + 7) % 7;
  const day = 1 + delta + (ordinal - 1) * 7;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > last) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function weeklyDates(wanted: number, start: string, end: string): string[] {
  const delta = (wanted - weekday(start) + 7) % 7;
  const out: string[] = [];
  let cursor = addCalendarDays(start, delta);
  for (let guard = 0; cursor <= end && guard < 400; guard += 1) {
    out.push(cursor);
    cursor = addCalendarDays(cursor, 7);
  }
  return out;
}

function monthsTouching(start: string, end: string): { year: number; month: number }[] {
  const [sy, sm] = start.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);
  const out: { year: number; month: number }[] = [];
  for (let index = sy * 12 + (sm - 1), last = ey * 12 + (em - 1), guard = 0; index <= last && guard < 400; index += 1, guard += 1) {
    out.push({ year: Math.floor(index / 12), month: (index % 12) + 1 });
  }
  return out;
}

/**
 * Các ngày buổi trong [fromDay, throughDay] và trong khoảng của mẫu, cả hai đầu tính.
 * HANG_THANG theo ngày kẹp tháng ngắn. "Thứ N" bỏ tháng không có thứ đó.
 */
export function seriesOccurrenceDates(spec: SeriesDateSpec, fromDay: string, throughDay: string): string[] {
  const start = spec.startsOn > fromDay ? spec.startsOn : fromDay;
  const end = spec.endsOn < throughDay ? spec.endsOn : throughDay;
  if (end < start) return [];
  if (spec.rule === 'HANG_TUAN') {
    if (spec.weekday == null) return [];
    return weeklyDates(spec.weekday, start, end);
  }
  const out: string[] = [];
  for (const cursor of monthsTouching(start, end)) {
    const date = spec.monthDay != null
      ? clampMonthDay(cursor.year, cursor.month, spec.monthDay)
      : spec.monthOrdinal != null && spec.weekday != null
        ? nthWeekdayOfMonth(cursor.year, cursor.month, spec.monthOrdinal, spec.weekday)
        : null;
    if (date && date >= start && date <= end) out.push(date);
  }
  return out;
}

export function horizonThrough(today: string): string {
  return addCalendarDays(today, SERIES_HORIZON_DAYS);
}

interface AttendeeSeed {
  userId: string | null;
  externalName: string | null;
  externalOrg: string | null;
  required: boolean;
  response?: MeetingResponse;
  responseReason?: string | null;
  respondedAt?: Date | null;
  attendance?: MeetingAttendance | null;
  delegateName?: string | null;
}

function attendeeKey(row: { userId: string | null; externalName: string | null; externalOrg: string | null }): string {
  if (row.userId) return `u:${row.userId}`;
  return `n:${row.externalName ?? ''}\n${row.externalOrg ?? ''}`;
}

/** Ghi lại người dự, giữ phản hồi của đúng người khi người đó còn trong danh sách. */
export async function replaceMeetingAttendees(tx: Tx, meetingId: string, next: AttendeeSeed[], previous: AttendeeSeed[]): Promise<void> {
  const kept = new Map(previous.map((row) => [attendeeKey(row), row]));
  await tx.meetingAttendee.deleteMany({ where: { meetingId } });
  if (next.length === 0) return;
  await tx.meetingAttendee.createMany({
    data: next.map((row) => {
      const prior = kept.get(attendeeKey(row));
      return {
        meetingId,
        userId: row.userId,
        externalName: row.externalName,
        externalOrg: row.externalOrg,
        required: row.required,
        response: prior?.response ?? 'CHUA_TRA_LOI',
        responseReason: prior?.responseReason ?? null,
        respondedAt: prior?.respondedAt ?? null,
        attendance: prior?.attendance ?? null,
        delegateName: prior?.delegateName ?? null,
      };
    }),
  });
}

async function nextSeq(tx: Tx): Promise<number> {
  await tx.$executeRaw(LOCK);
  const max = await tx.meeting.aggregate({ _max: { seq: true } });
  return (max._max.seq ?? 0) + 1;
}

/** Số thứ tự tiếp theo. Khóa cùng tiến trình sinh buổi. */
export async function allocateMeetingSeq(tx: Tx): Promise<number> {
  return nextSeq(tx);
}

/**
 * Sinh các buổi còn thiếu của mọi mẫu, trong cửa sổ [hôm nay, hôm nay + 60 ngày] theo giờ Việt Nam.
 * Buổi đã có (kể cả đã hủy, đã họp, đã sửa riêng) không tạo lại.
 */
export async function generateMeetingOccurrences(prisma: PrismaService, at: Date): Promise<{ sinhMoi: number }> {
  const today = vnDate(at);
  const through = horizonThrough(today);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw(LOCK);
    const seriesList = await tx.meetingSeries.findMany({ include: { attendees: true, links: true } });
    let seq = (await tx.meeting.aggregate({ _max: { seq: true } }))._max.seq ?? 0;
    let sinhMoi = 0;
    for (const series of seriesList) {
      const dates = seriesOccurrenceDates(
        {
          rule: series.rule,
          weekday: series.weekday,
          monthDay: series.monthDay,
          monthOrdinal: series.monthOrdinal,
          startsOn: isoDay(series.startsOn),
          endsOn: isoDay(series.endsOn),
        },
        today,
        through,
      );
      const existing = await tx.meeting.findMany({ where: { seriesId: series.id }, select: { occurrenceOn: true } });
      const have = new Set(existing.map((row) => (row.occurrenceOn ? isoDay(row.occurrenceOn) : '')));
      for (const day of dates) {
        if (have.has(day)) continue;
        seq += 1;
        const startsAt = occurrenceInstant(day, series.startMinute);
        await tx.meeting.create({
          data: {
            seq,
            number: meetingNumber(seq),
            title: series.title,
            kind: series.kind,
            agenda: series.agenda,
            chairId: series.chairId,
            secretaryId: series.secretaryId,
            startsAt,
            endsAt: new Date(startsAt.getTime() + series.durationMinutes * 60_000),
            location: series.location,
            online: series.online,
            externalUrl: series.externalUrl,
            projectId: series.projectId,
            orgUnitId: series.orgUnitId,
            privacy: series.privacy,
            status: 'DU_KIEN',
            seriesId: series.id,
            occurrenceOn: utcDay(day),
            detached: false,
            createdById: series.createdById,
            attendees: {
              create: series.attendees.map((row) => ({
                userId: row.userId,
                externalName: row.externalName,
                externalOrg: row.externalOrg,
                required: row.required,
              })),
            },
            links: { create: series.links.map((link) => ({ objectType: link.objectType, objectId: link.objectId, label: link.label })) },
          },
        });
        sinhMoi += 1;
      }
    }
    return { sinhMoi };
  });
}

/** Áp mẫu lên các buổi DU_KIEN chưa sửa riêng, từ hôm nay trở đi. Không đụng buổi đã hủy, đã họp, đã sửa riêng, hoặc ngày quá khứ. */
export async function applySeriesToOpenOccurrences(tx: Tx, seriesId: string, today: string): Promise<void> {
  const series = await tx.meetingSeries.findUnique({ where: { id: seriesId }, include: { attendees: true, links: true } });
  if (!series) return;
  const rows = await tx.meeting.findMany({
    where: { seriesId, detached: false, status: 'DU_KIEN', occurrenceOn: { gte: utcDay(today) } },
    include: { attendees: true },
  });
  for (const row of rows) {
    if (!row.occurrenceOn) continue;
    const day = isoDay(row.occurrenceOn);
    const startsAt = occurrenceInstant(day, series.startMinute);
    await tx.meeting.update({
      where: { id: row.id },
      data: {
        title: series.title,
        kind: series.kind,
        agenda: series.agenda,
        chairId: series.chairId,
        secretaryId: series.secretaryId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + series.durationMinutes * 60_000),
        location: series.location,
        online: series.online,
        externalUrl: series.online ? series.externalUrl : null,
        projectId: series.projectId,
        orgUnitId: series.orgUnitId,
        privacy: series.privacy,
      },
    });
    await replaceMeetingAttendees(
      tx,
      row.id,
      series.attendees.map((item) => ({ userId: item.userId, externalName: item.externalName, externalOrg: item.externalOrg, required: item.required })),
      row.attendees,
    );
    await tx.meetingLink.deleteMany({ where: { meetingId: row.id } });
    if (series.links.length > 0) {
      await tx.meetingLink.createMany({
        data: series.links.map((link) => ({ meetingId: row.id, objectType: link.objectType, objectId: link.objectId, label: link.label })),
      });
    }
  }
}
