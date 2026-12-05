// M30-11 (docs/63 mục 3.5, 4.7; PL-17 — CHUA-DOI-CHIEU): lịch gộp khi xem. KHÔNG lưu bảng lịch.
// - Cá nhân: cuộc họp tôi dự / chủ trì / thư ký (đã trả lời "không tham dự" thì hiện mờ), hạn hiệu lực của việc tôi thực hiện chính
//   (và việc tôi giao, khi bật), đơn nghỉ đã duyệt của tôi, ngày lễ.
// - Đơn vị: cuộc họp của đơn vị, hạn việc không riêng tư của thành viên, lịch vắng của thành viên — chỉ ghi "Vắng", không ghi loại nghỉ
//   (nghỉ ốm là dữ liệu sức khỏe, PL-17).
// - Dự án: cuộc họp, hạn việc gắn dự án; tùy chọn mốc hợp đồng (chỉ ngày và tên).
// Mục người xem không có quyền mở chỉ hiện "Bận", không có đường dẫn, không địa điểm.
import { can, type UserContext } from '../access/user-context.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { LichConfig } from './calendar-config.js';
import { canSeeMeeting, viewerUnitId } from './meeting-access.js';
import { accessFacts, canSeeTask, visibleUnitIds } from './work-access.js';
import { vnDate } from './work-calendar.js';

export type CalendarScope = 'CA_NHAN' | 'DON_VI' | 'DU_AN';
export type CalendarSource = 'CUOC_HOP' | 'HAN_VIEC' | 'NGHI' | 'VANG' | 'NGAY_LE' | 'MOC_HOP_DONG';

export const BUSY_TITLE = 'Bận';
export const TASK_DUE_TITLE = 'Hạn việc';
export const ABSENT_TITLE = 'Vắng';
export const LEAVE_TITLE = 'Nghỉ';

export const OPEN_TASK_STATUSES = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'CHO_DUYET_KET_QUA', 'TAM_DUNG'] as const;
/** Khoảng xem tối đa của một lần gọi (ngày). */
export const MAX_RANGE_DAYS = 400;

export interface CalendarItem {
  /** Khóa ổn định theo loại + mã đối tượng (dùng làm UID của iCalendar). */
  khoa: string;
  nguon: CalendarSource;
  /** Mã đối tượng gốc. Mục "Bận" không trả mã. */
  doiTuongId: string | null;
  tieuDe: string;
  caNgay: boolean;
  /** Mục có giờ: ISO. */
  batDau: string | null;
  ketThuc: string | null;
  /** Mục cả ngày: YYYY-MM-DD, gồm cả ngày cuối. */
  tuNgay: string | null;
  denNgay: string | null;
  diaDiem: string | null;
  /** Đường dẫn mở đúng đối tượng gốc (không có dấu #). Mục "Bận" thì null. */
  duongDan: string | null;
  /** Người xem không mở được: chỉ hiện "Bận". */
  ban: boolean;
  /** Hiện mờ (cuộc họp đã trả lời "không tham dự"). */
  mo: boolean;
  /** Cuộc họp HAN_CHE hoặc việc riêng tư — đường dẫn lịch ngoài chỉ ghi "Bận"/"Hạn việc". */
  rieng: boolean;
  /** Lần sửa gần nhất — tính SEQUENCE của iCalendar. */
  capNhat: string;
}

export interface CalendarRange {
  from: Date;
  to: Date;
}

export interface PersonalOptions {
  hop?: boolean;
  hanViec?: boolean;
  nghi?: boolean;
  ngayLe?: boolean;
  /** Thêm hạn của việc tôi giao. Mặc định tắt. */
  viecToiGiao?: boolean;
}

export class CalendarAccessError extends Error {}

function day(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function dateOnly(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function sortItems(items: CalendarItem[]): CalendarItem[] {
  const key = (item: CalendarItem) => item.batDau ?? `${item.tuNgay}T00:00:00+07:00`;
  return items.sort((a, b) => new Date(key(a)).getTime() - new Date(key(b)).getTime() || a.khoa.localeCompare(b.khoa));
}

interface MeetingRow {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  location: string | null;
  privacy: string;
  chairId: string;
  secretaryId: string | null;
  createdById: string;
  projectId: string | null;
  orgUnitId: string | null;
  updatedAt: Date;
  attendees: { userId: string | null; response: string }[];
}

const MEETING_SELECT = {
  id: true, title: true, startsAt: true, endsAt: true, location: true, privacy: true, chairId: true, secretaryId: true, createdById: true,
  projectId: true, orgUnitId: true, updatedAt: true, attendees: { select: { userId: true, response: true } },
} as const;

function meetingItem(row: MeetingRow, visible: boolean, dim: boolean): CalendarItem {
  return {
    khoa: `CUOC_HOP-${row.id}`,
    nguon: 'CUOC_HOP',
    doiTuongId: visible ? row.id : null,
    tieuDe: visible ? row.title : BUSY_TITLE,
    caNgay: false,
    batDau: row.startsAt.toISOString(),
    ketThuc: row.endsAt.toISOString(),
    tuNgay: null,
    denNgay: null,
    diaDiem: visible ? row.location : null,
    duongDan: visible ? `cuoc-hop/${row.id}` : null,
    ban: !visible,
    mo: dim,
    rieng: row.privacy === 'HAN_CHE',
    capNhat: row.updatedAt.toISOString(),
  };
}

interface TaskRow {
  id: string;
  title: string;
  effectiveDueAt: Date;
  dueDateOnly: boolean;
  private: boolean;
  updatedAt: Date;
  assignerId: string;
  assigneeId: string;
  reviewerId: string | null;
  projectId: string | null;
  orgUnitId: string | null;
  members: { userId: string }[];
}

const TASK_SELECT = {
  id: true, title: true, effectiveDueAt: true, dueDateOnly: true, private: true, updatedAt: true, assignerId: true, assigneeId: true,
  reviewerId: true, projectId: true, orgUnitId: true, members: { select: { userId: true } },
} as const;

function taskItem(row: TaskRow, visible: boolean): CalendarItem {
  const allDay = row.dueDateOnly;
  const dueDay = vnDate(row.effectiveDueAt);
  return {
    khoa: `HAN_VIEC-${row.id}`,
    nguon: 'HAN_VIEC',
    doiTuongId: visible ? row.id : null,
    tieuDe: visible ? row.title : BUSY_TITLE,
    caNgay: allDay,
    batDau: allDay ? null : row.effectiveDueAt.toISOString(),
    ketThuc: allDay ? null : row.effectiveDueAt.toISOString(),
    tuNgay: allDay ? dueDay : null,
    denNgay: allDay ? dueDay : null,
    diaDiem: null,
    duongDan: visible ? `cong-viec/${row.id}` : null,
    ban: !visible,
    mo: false,
    rieng: row.private,
    capNhat: row.updatedAt.toISOString(),
  };
}

function allDayItem(input: { khoa: string; nguon: CalendarSource; id: string | null; title: string; from: Date; to: Date; updatedAt: Date; path?: string | null }): CalendarItem {
  return {
    khoa: input.khoa,
    nguon: input.nguon,
    doiTuongId: input.id,
    tieuDe: input.title,
    caNgay: true,
    batDau: null,
    ketThuc: null,
    tuNgay: day(input.from),
    denNgay: day(input.to),
    diaDiem: null,
    duongDan: input.path ?? null,
    ban: false,
    mo: false,
    rieng: false,
    capNhat: input.updatedAt.toISOString(),
  };
}

function taskWindow(range: CalendarRange): Prisma.WorkTaskWhereInput {
  return { status: { in: [...OPEN_TASK_STATUSES] }, effectiveDueAt: { gte: range.from, lte: range.to } };
}

function meetingWindow(range: CalendarRange): Prisma.MeetingWhereInput {
  return { status: { not: 'HUY' }, startsAt: { lt: range.to }, endsAt: { gt: range.from } };
}

function leaveWindow(range: CalendarRange): Prisma.LeaveRequestWhereInput {
  return { status: 'DA_DUYET', fromDate: { lte: dateOnly(vnDate(range.to)) }, toDate: { gte: dateOnly(vnDate(range.from)) } };
}

/** Lịch cá nhân của một người (cũng là nội dung đường dẫn iCalendar). Mọi mục đều là của chính người đó nên không che "Bận". */
export async function personalCalendar(prisma: PrismaService, userId: string, range: CalendarRange, options: PersonalOptions = {}): Promise<CalendarItem[]> {
  const opts = { hop: true, hanViec: true, nghi: true, ngayLe: true, viecToiGiao: false, ...options };
  const items: CalendarItem[] = [];
  if (opts.hop) {
    const meetings = await prisma.meeting.findMany({
      where: { ...meetingWindow(range), OR: [{ chairId: userId }, { secretaryId: userId }, { attendees: { some: { userId } } }] },
      select: MEETING_SELECT,
      orderBy: { startsAt: 'asc' },
      take: 2000,
    });
    for (const row of meetings) {
      const mine = row.attendees.find((item) => item.userId === userId);
      const declined = mine?.response === 'KHONG_THAM_DU' && row.chairId !== userId && row.secretaryId !== userId;
      items.push(meetingItem(row, true, declined));
    }
  }
  if (opts.hanViec) {
    const or: Prisma.WorkTaskWhereInput[] = [{ assigneeId: userId }];
    if (opts.viecToiGiao) or.push({ assignerId: userId });
    const tasks = await prisma.workTask.findMany({ where: { ...taskWindow(range), OR: or }, select: TASK_SELECT, orderBy: { effectiveDueAt: 'asc' }, take: 2000 });
    for (const row of tasks) items.push(taskItem(row, true));
  }
  if (opts.nghi) {
    const employee = await prisma.employee.findUnique({ where: { userId }, select: { id: true } });
    if (employee) {
      const leaves = await prisma.leaveRequest.findMany({
        where: { ...leaveWindow(range), employeeId: employee.id },
        select: { id: true, fromDate: true, toDate: true, halfStart: true, halfEnd: true, updatedAt: true },
        orderBy: { fromDate: 'asc' },
      });
      for (const leave of leaves) {
        // Không ghi ký hiệu, lý do nghỉ (PL-17). Nửa ngày chỉ ghi "nửa ngày".
        const half = leave.halfStart || leave.halfEnd;
        items.push(allDayItem({ khoa: `NGHI-${leave.id}`, nguon: 'NGHI', id: leave.id, title: half ? `${LEAVE_TITLE} (có nửa ngày)` : LEAVE_TITLE, from: leave.fromDate, to: leave.toDate, updatedAt: leave.updatedAt }));
      }
    }
  }
  if (opts.ngayLe) items.push(...(await holidayItems(prisma, range)));
  return sortItems(items);
}

async function holidayItems(prisma: PrismaService, range: CalendarRange): Promise<CalendarItem[]> {
  const rows = await prisma.holiday.findMany({
    where: { date: { gte: dateOnly(vnDate(range.from)), lte: dateOnly(vnDate(range.to)) } },
    select: { id: true, date: true, name: true, createdAt: true },
    orderBy: { date: 'asc' },
  });
  return rows.map((row) => allDayItem({ khoa: `NGAY_LE-${row.id}`, nguon: 'NGAY_LE', id: row.id, title: row.name, from: row.date, to: row.date, updatedAt: row.createdAt }));
}

/** Đơn vị người này được xem lịch: quyền đơn vị, trưởng đơn vị (gồm đơn vị con), đơn vị của mình khi cấu hình bật; toàn công ty thì mọi đơn vị. */
export async function calendarUnitIds(prisma: PrismaService, me: UserContext, config: LichConfig): Promise<'ALL' | string[]> {
  if (me.external) return [];
  if (can(me, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null)) return 'ALL';
  const ids = new Set(await visibleUnitIds(prisma, me));
  if (config.thanhVienXemLichDonVi) {
    const own = await viewerUnitId(prisma, me);
    if (own) ids.add(own);
  }
  return [...ids];
}

export async function unitCalendar(prisma: PrismaService, me: UserContext, unitId: string, range: CalendarRange, config: LichConfig): Promise<CalendarItem[]> {
  const allowed = await calendarUnitIds(prisma, me, config);
  if (allowed !== 'ALL' && !allowed.includes(unitId)) throw new CalendarAccessError('Bạn không được xem lịch của đơn vị này.');
  const [orgUnitId, facts] = await Promise.all([viewerUnitId(prisma, me), accessFacts(prisma, me)]);
  const members = await prisma.employee.findMany({ where: { orgUnitId: unitId, status: { not: 'DA_NGHI' } }, select: { id: true, userId: true, fullName: true } });
  const memberUserIds = members.map((row) => row.userId).filter((id): id is string => Boolean(id));
  const items: CalendarItem[] = [];
  const meetings = await prisma.meeting.findMany({ where: { ...meetingWindow(range), orgUnitId: unitId }, select: MEETING_SELECT, orderBy: { startsAt: 'asc' }, take: 2000 });
  for (const row of meetings) items.push(meetingItem(row, canSeeMeeting(row, me, orgUnitId), false));
  if (memberUserIds.length > 0) {
    const tasks = await prisma.workTask.findMany({
      where: { ...taskWindow(range), private: false, assigneeId: { in: memberUserIds } },
      select: TASK_SELECT,
      orderBy: { effectiveDueAt: 'asc' },
      take: 2000,
    });
    for (const row of tasks) items.push(taskItem(row, canSeeTask({ ...row, memberUserIds: row.members.map((m) => m.userId) }, me, facts)));
  }
  if (members.length > 0) {
    const byEmployee = new Map(members.map((row) => [row.id, row.fullName]));
    // Chỉ đọc khoảng ngày và người. Không đọc ký hiệu, lý do nghỉ (PL-17).
    const leaves = await prisma.leaveRequest.findMany({
      where: { ...leaveWindow(range), employeeId: { in: members.map((row) => row.id) } },
      select: { id: true, employeeId: true, fromDate: true, toDate: true, updatedAt: true },
      orderBy: { fromDate: 'asc' },
    });
    for (const leave of leaves) {
      const name = byEmployee.get(leave.employeeId) ?? '';
      items.push(allDayItem({ khoa: `VANG-${leave.id}`, nguon: 'VANG', id: null, title: name ? `${ABSENT_TITLE} — ${name}` : ABSENT_TITLE, from: leave.fromDate, to: leave.toDate, updatedAt: leave.updatedAt }));
    }
  }
  items.push(...(await holidayItems(prisma, range)));
  return sortItems(items);
}

export async function projectCalendar(prisma: PrismaService, me: UserContext, projectId: string, range: CalendarRange, withMilestones: boolean): Promise<CalendarItem[]> {
  if (me.external || !can(me, 'DU_AN_XEM', projectId)) throw new CalendarAccessError('Bạn không có vai trò ở dự án này.');
  const [orgUnitId, facts] = await Promise.all([viewerUnitId(prisma, me), accessFacts(prisma, me)]);
  const items: CalendarItem[] = [];
  const meetings = await prisma.meeting.findMany({ where: { ...meetingWindow(range), projectId }, select: MEETING_SELECT, orderBy: { startsAt: 'asc' }, take: 2000 });
  for (const row of meetings) items.push(meetingItem(row, canSeeMeeting(row, me, orgUnitId), false));
  const tasks = await prisma.workTask.findMany({ where: { ...taskWindow(range), projectId }, select: TASK_SELECT, orderBy: { effectiveDueAt: 'asc' }, take: 2000 });
  for (const row of tasks) {
    const visible = canSeeTask({ ...row, memberUserIds: row.members.map((m) => m.userId) }, me, facts);
    // Việc riêng tư người xem không được thấy: không hiện, không đếm (như M20).
    if (row.private && !visible) continue;
    items.push(taskItem(row, visible));
  }
  if (withMilestones) {
    const milestones = await prisma.contractMilestone.findMany({
      where: { projectId, baseDate: { gte: dateOnly(vnDate(range.from)), lte: dateOnly(vnDate(range.to)) } },
      select: { id: true, contractId: true, name: true, baseDate: true, createdAt: true },
      orderBy: { baseDate: 'asc' },
    });
    for (const row of milestones) {
      items.push(allDayItem({ khoa: `MOC_HOP_DONG-${row.id}`, nguon: 'MOC_HOP_DONG', id: row.id, title: row.name, from: row.baseDate, to: row.baseDate, updatedAt: row.createdAt, path: `hop-dong/${row.contractId}` }));
    }
  }
  items.push(...(await holidayItems(prisma, range)));
  return sortItems(items);
}

/**
 * calendarFor(viewer, scope, from, to) — docs/63 mục 3.5. Cá nhân luôn là lịch của chính người xem.
 * Ném CalendarAccessError khi không được xem phạm vi đó.
 */
export async function calendarFor(
  prisma: PrismaService,
  viewer: UserContext,
  scope: { kind: CalendarScope; id?: string | null; personal?: PersonalOptions; milestones?: boolean },
  range: CalendarRange,
  config: LichConfig,
): Promise<CalendarItem[]> {
  if (viewer.external) throw new CalendarAccessError('Tài khoản ngoài không dùng lịch.');
  if (scope.kind === 'CA_NHAN') return personalCalendar(prisma, viewer.userId, range, scope.personal);
  if (!scope.id) throw new CalendarAccessError('Phải chọn đơn vị hoặc dự án.');
  if (scope.kind === 'DON_VI') return unitCalendar(prisma, viewer, scope.id, range, config);
  return projectCalendar(prisma, viewer, scope.id, range, scope.milestones === true);
}

/** Danh sách đơn vị (gồm đơn vị con khi người xem là trưởng) để chọn trên màn hình lịch. */
export async function calendarUnits(prisma: PrismaService, me: UserContext, config: LichConfig): Promise<{ id: string; ten: string }[]> {
  const allowed = await calendarUnitIds(prisma, me, config);
  const where = allowed === 'ALL' ? {} : { id: { in: allowed } };
  const rows = await prisma.orgUnit.findMany({ where, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 500 });
  return rows.map((row) => ({ id: row.id, ten: row.name }));
}
