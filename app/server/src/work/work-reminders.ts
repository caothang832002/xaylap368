// M20-2 (docs/53 mục 4.4): nhắc loại CONG_VIEC. Việc không gắn dự án vẫn nhắc (projectId null).
// Trước hạn đúng một ngày làm việc (không phải cả cửa sổ). Quá hạn mỗi ngày một khóa.
// Quá 5 việc quá hạn thì một tóm tắt, không kèm từng việc. Người theo dõi tắt nhắc thì bỏ phần của người theo dõi.
import type { UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { kpiReviewReminders } from '../kpi/kpi-review.js';
import { daysBetween, type ReminderLevel } from '../reminders/reminders.js';
import { addCalendarDays, addCalendarWorkingDays, endOfVnDay, startOfVnDay, vnDate, workingDaysAfter, workingHoursElapsed } from './work-calendar.js';
import { giaoViecConfig } from './work-config.js';
import { inForceExpectedOn, isForecastLate } from './work-progress.js';
import { occurrenceDates, type RecurringRuleName } from './work-recurrence.js';
import { transferReminders } from './work-transfer.js';

export const WORK_WATCH_PREF = 'nhacCongViec';

const OPEN_DUE = new Set(['CHO_NHAN', 'DA_NHAN', 'DANG_LAM']);
const TITLE_CAP = 5;

export interface WorkReminder {
  loai: 'CONG_VIEC';
  id: string;
  khoaId: string;
  duAnId: string | null;
  moTa: string;
  hetHan: Date;
  muc: NonNullable<ReminderLevel>;
}

interface OverdueDraft {
  id: string;
  label: string;
  duAnId: string | null;
  hetHan: Date;
  daysLeft: number;
}

function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function levelMoc(moc: number, at: Date, hetHan: Date): NonNullable<ReminderLevel> {
  return { kind: 'MOC', moc, daysLeft: daysBetween(at, hetHan) };
}

/** Thiếu dòng hoặc giá trị hỏng = vẫn nhận nhắc theo dõi. */
export async function watcherRemindersEnabled(prisma: PrismaService, userId: string): Promise<boolean> {
  const row = await prisma.userTablePreference.findUnique({ where: { userId_code: { userId, code: WORK_WATCH_PREF } } });
  const value = row?.value;
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as { theoDoi?: unknown }).theoDoi === 'boolean') {
    return (value as { theoDoi: boolean }).theoDoi;
  }
  return true;
}

function summaryOf(overdue: OverdueDraft[], day: string, at: Date): WorkReminder {
  const labels = [...overdue].sort((a, b) => a.label.localeCompare(b.label, 'vi') || a.id.localeCompare(b.id));
  const shown = labels.slice(0, TITLE_CAP).map((item) => item.label).join('; ');
  const earliest = overdue.reduce((best, item) => (item.hetHan < best ? item.hetHan : best), overdue[0].hetHan);
  return {
    loai: 'CONG_VIEC',
    id: 'tom-tat',
    khoaId: `tom-tat:${day}`,
    duAnId: null,
    moTa: `Tóm tắt hằng ngày: bạn có ${overdue.length} việc quá hạn — ${shown}${labels.length > TITLE_CAP ? '…' : ''}`,
    hetHan: earliest,
    muc: { kind: 'QUA_HAN', daysLeft: daysBetween(at, earliest) },
  };
}

/** Nhắc việc của một người tại thời điểm `at`. */
export async function workReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<WorkReminder[]> {
  const config = await giaoViecConfig(prisma);
  const remindersOn = await watcherRemindersEnabled(prisma, me.userId);
  const day = vnDate(at);
  const dayStart = startOfVnDay(day);
  const dayEnd = startOfVnDay(addCalendarDays(day, 1));
  const userId = me.userId;
  const tasks = await prisma.workTask.findMany({
    where: {
      AND: [
        { OR: [{ assigneeId: userId }, { assignerId: userId }, { reviewerId: userId }, { members: { some: { userId, role: 'THEO_DOI' } } }] },
        {
          OR: [
            { status: { in: ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'CHO_DUYET_KET_QUA'] } },
            { status: 'HOAN_THANH', completedAt: { gte: dayStart, lt: dayEnd } },
          ],
        },
      ],
    },
    include: {
      members: { where: { userId, role: 'THEO_DOI' }, select: { role: true } },
      extensions: { where: { status: 'CHO_DUYET' }, orderBy: { requestedAt: 'asc' }, take: 1 },
    },
    orderBy: { effectiveDueAt: 'asc' },
    take: 500,
  });
  const items: WorkReminder[] = [];
  const overdue: OverdueDraft[] = [];
  const seenOverdue = new Set<string>();
  const silenceAnchors = new Map<string, string>();
  if (!me.external && config.nhacBaoTienDoSauNgay != null) {
    const pending = tasks.filter((task) => task.status === 'DANG_LAM' && task.assigneeId === userId && task.reportedAt == null);
    const started = pending.length === 0
      ? []
      : await prisma.workTaskEvent.findMany({
        where: { taskId: { in: pending.map((task) => task.id) }, kind: 'BAT_DAU' },
        orderBy: { at: 'asc' },
        select: { taskId: true, at: true },
      });
    const firstStart = new Map<string, Date>();
    for (const event of started) if (!firstStart.has(event.taskId)) firstStart.set(event.taskId, event.at);
    for (const task of pending) {
      const anchorAt = firstStart.get(task.id) ?? task.acceptedAt ?? task.createdAt;
      silenceAnchors.set(task.id, vnDate(anchorAt));
    }
  }
  for (const task of tasks) {
    const asAssignee = task.assigneeId === userId;
    const asAssigner = task.assignerId === userId && task.assignerId !== task.assigneeId;
    const watching = task.members.length > 0;
    const asWatcher = watching && remindersOn && !asAssignee && !asAssigner;
    const label = `${task.number} ${task.title}`;
    const dueDay = vnDate(task.effectiveDueAt);
    if (OPEN_DUE.has(task.status)) {
      if (asAssignee && config.mocNhacNgay > 0 && day === addCalendarWorkingDays(dueDay, -config.mocNhacNgay, config)) {
        items.push({ loai: 'CONG_VIEC', id: task.id, khoaId: `${task.id}:truoc`, duAnId: task.projectId, moTa: `${label}: sắp đến hạn`, hetHan: task.effectiveDueAt, muc: levelMoc(config.mocNhacNgay, at, task.effectiveDueAt) });
      }
      if (asAssignee && day === dueDay) {
        items.push({ loai: 'CONG_VIEC', id: task.id, khoaId: `${task.id}:trong-ngay`, duAnId: task.projectId, moTa: `${label}: đến hạn hôm nay`, hetHan: task.effectiveDueAt, muc: levelMoc(0, at, task.effectiveDueAt) });
      }
      if (day > dueDay && (asAssignee || asAssigner || asWatcher) && !seenOverdue.has(task.id)) {
        seenOverdue.add(task.id);
        overdue.push({ id: task.id, label, duAnId: task.projectId, hetHan: task.effectiveDueAt, daysLeft: daysBetween(at, task.effectiveDueAt) });
      }
      if (task.status === 'CHO_NHAN' && (asAssignee || asAssigner) && workingHoursElapsed(task.createdAt, at, config) > config.gioChoNhan) {
        items.push({ loai: 'CONG_VIEC', id: task.id, khoaId: `${task.id}:chua-nhan`, duAnId: task.projectId, moTa: `${label}: chưa nhận việc`, hetHan: task.effectiveDueAt, muc: levelMoc(0, at, task.effectiveDueAt) });
      }
    }
    const extension = task.extensions[0];
    if (extension && task.assignerId === userId && workingDaysAfter(vnDate(extension.requestedAt), day, config) > config.ngayChoDuyetGiaHan) {
      items.push({ loai: 'CONG_VIEC', id: task.id, khoaId: `${task.id}:gia-han`, duAnId: task.projectId, moTa: `${label}: chờ duyệt gia hạn`, hetHan: extension.requestedDueAt, muc: levelMoc(0, at, extension.requestedDueAt) });
    }
    const approverId = task.reviewerId ?? task.assignerId;
    if (task.status === 'CHO_DUYET_KET_QUA' && task.reportedDoneAt && approverId === userId && task.assigneeId !== userId && workingDaysAfter(vnDate(task.reportedDoneAt), day, config) > config.ngayChoDuyetKetQua) {
      items.push({ loai: 'CONG_VIEC', id: task.id, khoaId: `${task.id}:ket-qua`, duAnId: task.projectId, moTa: `${label}: chờ duyệt kết quả`, hetHan: task.reportedDoneAt, muc: levelMoc(0, at, task.reportedDoneAt) });
    }
    if (task.status === 'HOAN_THANH' && task.completedAt && watching && remindersOn && vnDate(task.completedAt) === day) {
      items.push({ loai: 'CONG_VIEC', id: task.id, khoaId: `${task.id}:xong`, duAnId: task.projectId, moTa: `${label}: đã hoàn thành`, hetHan: task.completedAt, muc: levelMoc(0, at, task.completedAt) });
    }
    // M30-3 (docs/63 mục 4.3): dự kiến trễ — một khóa theo việc và ngày dự kiến, chỉ người giao.
    if (!me.external && task.assignerId === userId) {
      const expected = inForceExpectedOn({
        reportedAt: task.reportedAt,
        assessedAt: task.assessedAt,
        reportedPercentBp: task.reportedPercentBp,
        assessedPercentBp: task.assessedPercentBp,
        reportedExpectedOn: task.reportedExpectedOn ? task.reportedExpectedOn.toISOString().slice(0, 10) : null,
        assessedExpectedOn: task.assessedExpectedOn ? task.assessedExpectedOn.toISOString().slice(0, 10) : null,
      });
      if (isForecastLate(expected, task.effectiveDueAt) && expected) {
        const hetHan = endOfVnDay(expected);
        items.push({ loai: 'CONG_VIEC', id: task.id, khoaId: `${task.id}:du-kien-tre:${expected}`, duAnId: task.projectId, moTa: `${label}: dự kiến trễ`, hetHan, muc: { kind: 'MOC', moc: 0, daysLeft: daysBetween(at, hetHan) } });
      }
    }
    // Chưa báo tiến độ: chỉ khi cấu hình đặt số ngày, việc đang làm, nhắc người thực hiện.
    if (!me.external && config.nhacBaoTienDoSauNgay != null && task.status === 'DANG_LAM' && task.assigneeId === userId) {
      const anchor = task.reportedAt ? vnDate(task.reportedAt) : silenceAnchors.get(task.id);
      if (anchor && workingDaysAfter(anchor, day, config) > config.nhacBaoTienDoSauNgay) {
        items.push({ loai: 'CONG_VIEC', id: task.id, khoaId: `${task.id}:chua-bao:${anchor}`, duAnId: task.projectId, moTa: `${label}: chưa báo tiến độ`, hetHan: task.effectiveDueAt, muc: { kind: 'MOC', moc: 0, daysLeft: daysBetween(at, task.effectiveDueAt) } });
      }
    }
  }
  if (overdue.length > 5) items.push(summaryOf(overdue, day, at));
  else {
    for (const item of overdue) {
      items.push({ loai: 'CONG_VIEC', id: item.id, khoaId: `${item.id}:${day}`, duAnId: item.duAnId, moTa: `${item.label}: quá hạn`, hetHan: item.hetHan, muc: { kind: 'QUA_HAN', daysLeft: item.daysLeft } });
    }
  }
  items.push(...(await stoppedTemplates(prisma, me, day, config)));
  items.push(...(await periodicReportReminders(prisma, me, at, day, config)));
  // M20-6d (docs/53 mục 4.6): quá hạn bước đánh giá KPI cá nhân.
  items.push(...(await kpiReviewReminders(prisma, me, at)));
  // M30-6 (docs/63 mục 4.5): lô tạm thời đến ngày trả lại, đơn nghỉ dài ngày, nhân viên đã nghỉ còn việc — chỉ nhắc, không tự chuyển.
  items.push(...(await transferReminders(prisma, me, at)));
  return items;
}

/** M20-4 (docs/53 mục 4.7): nhắc báo cáo định kỳ — đến hạn và quá hạn mỗi ngày cho người lập; chưa xem sau N ngày làm việc cho người nhận. */
async function periodicReportReminders(
  prisma: PrismaService,
  me: UserContext,
  at: Date,
  day: string,
  config: Awaited<ReturnType<typeof giaoViecConfig>>,
): Promise<WorkReminder[]> {
  if (me.external) return [];
  const out: WorkReminder[] = [];
  const userId = me.userId;

  const pendingAuthor = await prisma.periodicReport.findMany({
    where: { authorId: userId, status: { in: ['CHUA_LAP', 'NHAP', 'TRA_LAI'] } },
    include: { template: { select: { name: true } } },
    orderBy: { dueAt: 'asc' },
    take: 200,
  });
  for (const report of pendingAuthor) {
    const dueDay = vnDate(report.dueAt);
    const label = `Báo cáo định kỳ "${report.template.name}" (${report.periodKey})`;
    if (at.getTime() > report.dueAt.getTime() || day > dueDay) {
      out.push({
        loai: 'CONG_VIEC',
        id: report.id,
        khoaId: `bc:${report.id}:qua-han:${day}`,
        duAnId: report.projectId,
        moTa: `${label}: quá hạn nộp`,
        hetHan: report.dueAt,
        muc: { kind: 'QUA_HAN', daysLeft: daysBetween(at, report.dueAt) },
      });
    } else if (day === dueDay) {
      out.push({
        loai: 'CONG_VIEC',
        id: report.id,
        khoaId: `bc:${report.id}:den-han`,
        duAnId: report.projectId,
        moTa: `${label}: đến hạn nộp hôm nay`,
        hetHan: report.dueAt,
        muc: levelMoc(0, at, report.dueAt),
      });
    }
  }

  const waitingReview = await prisma.periodicReportRecipient.findMany({
    where: {
      userId,
      viewedAt: null,
      report: { status: 'DA_NOP', submittedAt: { not: null } },
    },
    include: {
      report: {
        select: {
          id: true,
          periodKey: true,
          projectId: true,
          submittedAt: true,
          template: { select: { name: true, reviewWaitDays: true } },
        },
      },
    },
    take: 200,
  });
  for (const row of waitingReview) {
    const report = row.report;
    if (!report.submittedAt) continue;
    const waitDays = report.template.reviewWaitDays ?? 3;
    if (workingDaysAfter(vnDate(report.submittedAt), day, config) > waitDays) {
      out.push({
        loai: 'CONG_VIEC',
        id: report.id,
        khoaId: `bc:${report.id}:cho-xem`,
        duAnId: report.projectId,
        moTa: `Báo cáo định kỳ "${report.template.name}" (${report.periodKey}): đã nộp, chờ xem`,
        hetHan: report.submittedAt,
        muc: levelMoc(0, at, report.submittedAt),
      });
    }
  }

  return out;
}

async function stoppedTemplates(prisma: PrismaService, me: UserContext, day: string, config: Awaited<ReturnType<typeof giaoViecConfig>>): Promise<WorkReminder[]> {
  const templates = await prisma.recurringTask.findMany({ where: { assignerId: me.userId }, take: 200 });
  if (templates.length === 0) return [];
  const assigneeIds = [...new Set(templates.map((template) => template.assigneeId))];
  const [users, employees] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: assigneeIds } }, select: { id: true, active: true, external: true } }),
    prisma.employee.findMany({ where: { userId: { in: assigneeIds } }, select: { userId: true, status: true } }),
  ]);
  const userOf = new Map(users.map((user) => [user.id, user]));
  const employeeOf = new Map(employees.filter((employee) => employee.userId).map((employee) => [employee.userId as string, employee]));
  const hetHan = startOfVnDay(day);
  const out: WorkReminder[] = [];
  for (const template of templates) {
    const startsOn = isoDay(template.startsOn);
    const endsOn = template.endsOn ? isoDay(template.endsOn) : null;
    if (day < startsOn || (endsOn != null && day > endsOn)) continue;
    const user = userOf.get(template.assigneeId);
    const quit = !user || !user.active || user.external || employeeOf.get(template.assigneeId)?.status === 'DA_NGHI';
    if (template.enabled && !quit) continue;
    const dates = occurrenceDates(
      { rule: template.rule as RecurringRuleName, weekday: template.weekday, monthDay: template.monthDay, startsOn, endsOn },
      day,
      config,
    );
    if (dates.length === 0) continue;
    const moTa = quit
      ? `Mẫu việc định kỳ "${template.title}" ngừng sinh vì người thực hiện đã nghỉ việc.`
      : `Mẫu việc định kỳ "${template.title}" đã tắt, không còn sinh việc.`;
    out.push({ loai: 'CONG_VIEC', id: template.id, khoaId: `${template.id}:mau`, duAnId: template.projectId, moTa, hetHan, muc: levelMoc(0, hetHan, hetHan) });
  }
  return out;
}
