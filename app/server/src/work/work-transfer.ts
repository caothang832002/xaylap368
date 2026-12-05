// M30-6 (docs/63 mục 3.3, 4.5, 4.10; kiểm thử bắt buộc số 9; PL-17): chuyển giao hàng loạt — phạm vi người làm lô, lập dòng
// (DA_CHUYEN / BO_QUA kèm lý do), quy tắc nhận lại của M20, và các nhắc: lô tạm thời đến ngày trả lại, đơn nghỉ dài ngày có việc
// đến hạn trong kỳ nghỉ, nhân viên DA_NGHI còn việc. KHÔNG BAO GIỜ tự chuyển, tự trả lại — chỉ nhắc.
import { can, type UserContext } from '../access/user-context.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { WorkTaskStatus } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { canSeeTask, commandsProject, descendantIds, reportUserIds, type AccessFacts } from './work-access.js';
import { addCalendarDays, isWorkingDay, startOfVnDay, vnDate, type WorkCalendar } from './work-calendar.js';
import { giaoViecConfig, type GiaoViecConfig } from './work-config.js';
import { khoiLuongViecConfig, PRIVATE_TASK_TITLE, workloadCalendar } from './workload.js';

type Db = PrismaService | Prisma.TransactionClient;

export const TRANSFER_REASONS = ['NGHI_PHEP', 'NGHI_VIEC', 'DIEU_DONG', 'KHAC'] as const;
export type TransferReason = (typeof TRANSFER_REASONS)[number];
export const TRANSFER_REASON_LABELS: Record<TransferReason, string> = {
  NGHI_PHEP: 'Nghỉ phép',
  NGHI_VIEC: 'Nghỉ việc',
  DIEU_DONG: 'Điều động',
  KHAC: 'Khác',
};
export type TransferLineKind = 'THUC_HIEN' | 'PHOI_HOP' | 'THEO_DOI' | 'MAU_DINH_KY';
/** Trạng thái chuyển được người thực hiện chính (như M20 `chuyen-nguoi`). */
export const TRANSFERABLE_STATUSES = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'TU_CHOI_NHAN'] as const;
const OPEN_FOR_MEMBER: readonly WorkTaskStatus[] = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'TU_CHOI_NHAN', 'CHO_DUYET_KET_QUA', 'TAM_DUNG'];
/** Việc mở của người nguồn (vai trò thực hiện chính) hiện trong danh sách chuyển giao. */
export const SOURCE_OPEN_STATUSES: readonly WorkTaskStatus[] = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'TU_CHOI_NHAN', 'CHO_DUYET_KET_QUA', 'TAM_DUNG'];

export const SKIP = {
  NOT_HOLDER: 'Việc không còn do người này thực hiện.',
  PRIVATE: 'Việc riêng tư — người làm lô không có quyền xem việc này.',
  PAUSED: 'Việc đang tạm dừng.',
  STATUS: 'Việc đã đổi trạng thái, không chuyển được.',
  EXTENSION: 'Đang có đề nghị gia hạn chờ duyệt.',
  NOT_MEMBER: 'Người này không còn ở vai trò này trong việc.',
  ENDED: 'Việc đã kết thúc.',
  TARGET_IS_ASSIGNEE: 'Người mới đang là người thực hiện chính của việc này.',
  TEMPLATE_GONE: 'Mẫu việc định kỳ không còn do người này thực hiện.',
  CHANGED: 'Việc đã đổi trạng thái hoặc người thực hiện trong lúc chọn.',
} as const;

/** Một mục người làm lô chọn: việc/mẫu, người đang giữ, người mới. */
export interface PlanItem {
  kind: TransferLineKind;
  id: string;
  fromUserId: string;
  toUserId: string;
}

export interface PlannedLine extends PlanItem {
  result: 'DA_CHUYEN' | 'BO_QUA';
  skipReason: string | null;
  /** Tiêu đề hiện cho người làm lô (việc riêng tư không xem được: "Việc riêng tư"). */
  label: string;
  number: string | null;
  projectId: string | null;
  visible: boolean;
}

const TASK_PLAN_SELECT = {
  id: true, number: true, title: true, status: true, private: true, projectId: true, orgUnitId: true, assignerId: true, assigneeId: true, reviewerId: true,
  needsResultApproval: true,
  members: { select: { userId: true, role: true } },
  extensions: { where: { status: 'CHO_DUYET' as const }, select: { id: true } },
} satisfies Prisma.WorkTaskSelect;
export type PlanTaskRow = Prisma.WorkTaskGetPayload<{ select: typeof TASK_PLAN_SELECT }>;

/**
 * Người dùng mà `me` được làm lô chuyển giao việc của họ: chuỗi quản lý (mọi bậc); trưởng đơn vị với nhân viên trong cây đơn vị
 * mình làm trưởng; người có GIAO_VIEC_CHUYEN_HANG_LOAT với nhân viên trong cây đơn vị của mình (kèm GIAO_VIEC_XEM_TOAN_CONG_TY thì
 * toàn công ty). Không gồm chính mình.
 */
export async function transferScope(prisma: PrismaService, me: UserContext): Promise<'ALL' | Set<string>> {
  if (me.external) return new Set();
  const permitted = can(me, 'GIAO_VIEC_CHUYEN_HANG_LOAT', null);
  if (permitted && can(me, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null)) return 'ALL';
  const out = new Set(await reportUserIds(prisma, me.userId));
  const employee = await prisma.employee.findUnique({ where: { userId: me.userId }, select: { id: true, orgUnitId: true } });
  if (employee) {
    const roots = (await prisma.orgUnit.findMany({ where: { headEmployeeId: employee.id }, select: { id: true } })).map((u) => u.id);
    if (permitted) roots.push(employee.orgUnitId);
    const units = await descendantIds(prisma, roots);
    if (units.length > 0) {
      const people = await prisma.employee.findMany({ where: { orgUnitId: { in: units }, userId: { not: null } }, select: { userId: true } });
      for (const p of people) out.add(p.userId!);
    }
  }
  out.delete(me.userId);
  return out;
}

export function inScope(scope: 'ALL' | Set<string>, userId: string, me: UserContext): boolean {
  if (userId === me.userId) return false;
  return scope === 'ALL' || scope.has(userId);
}

export async function loadPlanTasks(db: Db, ids: readonly string[]): Promise<Map<string, PlanTaskRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db.workTask.findMany({ where: { id: { in: [...new Set(ids)] } }, select: TASK_PLAN_SELECT });
  return new Map(rows.map((row) => [row.id, row]));
}

function accessRow(task: PlanTaskRow) {
  return { assignerId: task.assignerId, assigneeId: task.assigneeId, reviewerId: task.reviewerId, projectId: task.projectId, orgUnitId: task.orgUnitId, private: task.private, memberUserIds: task.members.map((m) => m.userId) };
}

/** Lập dòng cho các mục (không ghi gì). Việc nào không chuyển được thì BO_QUA kèm lý do; các việc khác vẫn chuyển. */
export function planLines(
  items: readonly PlanItem[],
  tasks: ReadonlyMap<string, PlanTaskRow>,
  templates: ReadonlyMap<string, { id: string; title: string; assigneeId: string; projectId: string | null }>,
  me: UserContext,
  facts: AccessFacts,
): PlannedLine[] {
  return items.map((item) => {
    const skip = (reason: string, label: string, extra: Partial<PlannedLine> = {}): PlannedLine => ({ ...item, result: 'BO_QUA', skipReason: reason, label, number: null, projectId: null, visible: false, ...extra });
    if (item.kind === 'MAU_DINH_KY') {
      const template = templates.get(item.id);
      if (!template || template.assigneeId !== item.fromUserId) return skip(SKIP.TEMPLATE_GONE, template?.title ?? 'Mẫu việc định kỳ', { visible: Boolean(template), projectId: template?.projectId ?? null });
      return { ...item, result: 'DA_CHUYEN', skipReason: null, label: template.title, number: null, projectId: template.projectId, visible: true };
    }
    const task = tasks.get(item.id);
    if (!task) return skip(item.kind === 'THUC_HIEN' ? SKIP.NOT_HOLDER : SKIP.NOT_MEMBER, 'Việc không tìm thấy');
    const visible = canSeeTask(accessRow(task), me, facts);
    const shown = { label: visible ? task.title : PRIVATE_TASK_TITLE, number: visible ? task.number : null, projectId: visible ? task.projectId : null, visible };
    if (task.private && !visible) return skip(SKIP.PRIVATE, PRIVATE_TASK_TITLE, { visible: false });
    if (item.kind === 'THUC_HIEN') {
      if (task.assigneeId !== item.fromUserId) return skip(SKIP.NOT_HOLDER, shown.label, shown);
      if (task.status === 'TAM_DUNG') return skip(SKIP.PAUSED, shown.label, shown);
      if (!(TRANSFERABLE_STATUSES as readonly string[]).includes(task.status)) return skip(SKIP.STATUS, shown.label, shown);
      if (task.extensions.length > 0) return skip(SKIP.EXTENSION, shown.label, shown);
      return { ...item, result: 'DA_CHUYEN', skipReason: null, ...shown };
    }
    if (!task.members.some((m) => m.userId === item.fromUserId && m.role === item.kind)) return skip(SKIP.NOT_MEMBER, shown.label, shown);
    if (!OPEN_FOR_MEMBER.includes(task.status)) return skip(SKIP.ENDED, shown.label, shown);
    if (task.assigneeId === item.toUserId) return skip(SKIP.TARGET_IS_ASSIGNEE, shown.label, shown);
    return { ...item, result: 'DA_CHUYEN', skipReason: null, ...shown };
  });
}

/**
 * Quy tắc nhận lại của M20 với người làm lô là "người giao": việc về CHO_NHAN với người mới, trừ khi người làm lô là chính người mới,
 * là quản lý trực tiếp của người mới, hoặc chỉ huy trưởng/giám đốc dự án của dự án đó (cấu hình giaoViec.tuNhanKhiQuanLyGiao).
 */
export async function receptionFor(db: Db, actor: UserContext, targetUserId: string, projectId: string | null, config: GiaoViecConfig): Promise<'CHO_NHAN' | 'DA_NHAN'> {
  if (actor.userId === targetUserId) return 'DA_NHAN';
  if (!config.tuNhanKhiQuanLyGiao) return 'CHO_NHAN';
  if (projectId && commandsProject(actor, projectId)) return 'DA_NHAN';
  const employee = await db.employee.findUnique({ where: { userId: targetUserId }, select: { manager: { select: { userId: true } } } });
  return employee?.manager?.userId === actor.userId ? 'DA_NHAN' : 'CHO_NHAN';
}

export function batchNumber(seq: number): string {
  return `CG-${String(seq).padStart(5, '0')}`;
}

// ---------------------------------------------------------------- Nhắc (docs/63 mục 4.5)

export interface TransferReminder {
  loai: 'CONG_VIEC';
  id: string;
  khoaId: string;
  duAnId: string | null;
  moTa: string;
  hetHan: Date;
  muc: { kind: 'MOC'; moc: number; daysLeft: number } | { kind: 'QUA_HAN'; daysLeft: number };
}

const isoDay = (value: Date): string => value.toISOString().slice(0, 10);

/** Số ngày làm việc trong khoảng [from, to] theo lịch (ngày nghỉ tuần, ngày lễ không tính). */
export function workingDaysIn(fromDay: string, toDay: string, calendar: WorkCalendar): number {
  let count = 0;
  for (let day = fromDay, i = 0; day <= toDay && i < 800; day = addCalendarDays(day, 1), i += 1) if (isWorkingDay(day, calendar)) count += 1;
  return count;
}

const OPEN_TASK: readonly WorkTaskStatus[] = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'TU_CHOI_NHAN', 'CHO_DUYET_KET_QUA', 'TAM_DUNG'];

/** Các nhắc chuyển giao của `me` tại thời điểm `at`. Phần M19 (đơn nghỉ, DA_NGHI) bỏ qua khi chưa có hồ sơ nhân viên. */
export async function transferReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<TransferReminder[]> {
  if (me.external) return [];
  const day = vnDate(at);
  const out: TransferReminder[] = [];

  // 1. Lô tạm thời đến ngày dự kiến trả lại, chưa có lô trả lại: nhắc người làm lô. Không tự chuyển lại.
  const due = await prisma.workTaskTransferBatch.findMany({
    where: { actorId: me.userId, temporary: true, returnOn: { lte: new Date(`${day}T00:00:00.000Z`) }, revertedBy: { none: {} } },
    select: { id: true, number: true, returnOn: true, sourceUserId: true },
    orderBy: { returnOn: 'asc' },
    take: 100,
  });
  if (due.length > 0) {
    const names = new Map((await prisma.user.findMany({ where: { id: { in: due.map((b) => b.sourceUserId) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    for (const batch of due) {
      const hetHan = startOfVnDay(isoDay(batch.returnOn!));
      out.push({
        loai: 'CONG_VIEC', id: batch.id, khoaId: `cg:${batch.id}:tra-lai`, duAnId: null,
        moTa: `Lô chuyển giao ${batch.number}: đến ngày dự kiến trả lại — trả việc cho ${names.get(batch.sourceUserId) ?? 'người cũ'}? (phần mềm không tự chuyển lại)`,
        hetHan, muc: { kind: 'MOC', moc: 0, daysLeft: daysBetween(at, hetHan) },
      });
    }
  }

  const myEmployee = await prisma.employee.findUnique({ where: { userId: me.userId }, select: { id: true, orgUnitId: true } });
  const calendar = await workloadCalendar(prisma, await giaoViecConfig(prisma));
  const config = await khoiLuongViecConfig(prisma);

  // 2. Đơn nghỉ đã duyệt (chưa kết thúc) của cấp dưới trực tiếp, đủ số ngày làm việc liên tiếp, có việc mở hạn rơi vào kỳ nghỉ.
  const reports = myEmployee ? await prisma.employee.findMany({ where: { managerId: myEmployee.id, userId: { not: null } }, select: { id: true, userId: true, fullName: true } }) : [];
  if (reports.length > 0) {
    const leaves = await prisma.leaveRequest.findMany({
      where: { employeeId: { in: reports.map((r) => r.id) }, status: 'DA_DUYET', toDate: { gte: new Date(`${day}T00:00:00.000Z`) } },
      select: { id: true, employeeId: true, fromDate: true, toDate: true },
      take: 200,
    });
    const handled = new Set((await prisma.workTaskTransferBatch.findMany({ where: { leaveRequestId: { in: leaves.map((l) => l.id) } }, select: { leaveRequestId: true } })).map((b) => b.leaveRequestId));
    for (const leave of leaves) {
      if (handled.has(leave.id)) continue;
      const from = isoDay(leave.fromDate);
      const to = isoDay(leave.toDate);
      const length = workingDaysIn(from, to, calendar);
      if (length < config.soNgayNghiNhacChuyenGiao) continue;
      const person = reports.find((r) => r.id === leave.employeeId)!;
      const tasks = await prisma.workTask.count({
        where: { assigneeId: person.userId!, status: { in: [...OPEN_TASK] }, effectiveDueAt: { gte: startOfVnDay(from), lt: startOfVnDay(addCalendarDays(to, 1)) } },
      });
      if (tasks === 0) continue;
      const hetHan = startOfVnDay(from);
      out.push({
        loai: 'CONG_VIEC', id: person.userId!, khoaId: `cg:nghi:${leave.id}`, duAnId: null,
        moTa: `${person.fullName} nghỉ ${length} ngày làm việc (${from} – ${to}), có ${tasks} việc đến hạn trong kỳ nghỉ — cân nhắc chuyển giao việc.`,
        hetHan, muc: { kind: 'MOC', moc: 0, daysLeft: daysBetween(at, hetHan) },
      });
    }
  }

  // 3. Nhân viên DA_NGHI còn việc mở, mẫu việc định kỳ, cuộc họp chủ trì: nhắc quản lý trực tiếp và người có
  //    GIAO_VIEC_CHUYEN_HANG_LOAT của đơn vị, mỗi ngày một lần đến khi hết. Không tự chuyển.
  const permitted = can(me, 'GIAO_VIEC_CHUYEN_HANG_LOAT', null);
  const companyWide = permitted && can(me, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null);
  const or: Prisma.EmployeeWhereInput[] = myEmployee ? [{ managerId: myEmployee.id }] : [];
  if (permitted && !companyWide && myEmployee) or.push({ orgUnitId: { in: await descendantIds(prisma, [myEmployee.orgUnitId]) } });
  if (!companyWide && or.length === 0) return out;
  const quitters = await prisma.employee.findMany({ where: { status: 'DA_NGHI', userId: { not: null }, ...(companyWide ? {} : { OR: or }) }, select: { id: true, userId: true, fullName: true }, take: 200 });
  for (const person of quitters) {
    if (person.userId === me.userId) continue;
    const [tasks, templates, meetings] = await Promise.all([
      prisma.workTask.count({ where: { assigneeId: person.userId!, status: { in: [...OPEN_TASK] } } }),
      prisma.recurringTask.count({ where: { assigneeId: person.userId!, enabled: true } }),
      prisma.meeting.count({ where: { chairId: person.userId!, status: 'DU_KIEN', startsAt: { gte: at } } }),
    ]);
    if (tasks + templates + meetings === 0) continue;
    const parts = [tasks ? `${tasks} việc mở` : null, templates ? `${templates} mẫu việc định kỳ` : null, meetings ? `${meetings} cuộc họp chủ trì sắp tới` : null].filter(Boolean).join(', ');
    const hetHan = startOfVnDay(day);
    out.push({
      loai: 'CONG_VIEC', id: person.userId!, khoaId: `cg:da-nghi:${person.userId}:${day}`, duAnId: null,
      moTa: `${person.fullName} đã nghỉ việc nhưng còn ${parts} — hãy chuyển giao (phần mềm không tự chuyển).`,
      hetHan, muc: { kind: 'MOC', moc: 0, daysLeft: 0 },
    });
  }
  return out;
}

