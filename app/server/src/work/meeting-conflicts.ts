// M30-8 (docs/63 mục 4.6): cảnh báo trùng lịch. Không chặn việc tạo.
// Chỉ trả "Bận" hoặc "Nghỉ" — không tên cuộc họp hạn chế, không loại nghỉ.
import { can, type UserContext } from '../access/user-context.js';
import { expandRoleScopes } from '../access/region-scope.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { vnDate } from './work-calendar.js';
import { utcDay } from './meeting-series.js';

export const PROJECT_ACCESS_WARNING = 'người này chưa có quyền xem dự án; chỉ thấy cuộc họp, không mở được hồ sơ dự án';

export interface PersonWarning {
  nguoiDungId: string;
  hoTen: string;
  noiDung: string;
}

async function namesOf(prisma: PrismaService, userIds: string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const rows = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
  return new Map(rows.map((row) => [row.id, row.fullName]));
}

/**
 * Người dự bắt buộc đã có cuộc họp khác chồng giờ, hoặc đơn nghỉ đã duyệt trùng ngày.
 * Không đọc tiêu đề, địa điểm, số cuộc họp, ký hiệu nghỉ hay lý do nghỉ.
 */
export async function meetingConflictWarnings(
  prisma: PrismaService,
  input: { startsAt: Date; endsAt: Date; userIds: string[]; ignoreMeetingId?: string },
): Promise<PersonWarning[]> {
  const userIds = [...new Set(input.userIds)];
  if (userIds.length === 0) return [];
  const names = await namesOf(prisma, userIds);
  const overlapping = await prisma.meeting.findMany({
    where: {
      status: { not: 'HUY' },
      startsAt: { lt: input.endsAt },
      endsAt: { gt: input.startsAt },
      ...(input.ignoreMeetingId ? { id: { not: input.ignoreMeetingId } } : {}),
      attendees: { some: { userId: { in: userIds }, response: { not: 'KHONG_THAM_DU' } } },
    },
    select: { attendees: { select: { userId: true, response: true } } },
  });
  const busy = new Set<string>();
  for (const meeting of overlapping) {
    for (const attendee of meeting.attendees) {
      if (attendee.userId && attendee.response !== 'KHONG_THAM_DU' && userIds.includes(attendee.userId)) busy.add(attendee.userId);
    }
  }
  const startDay = utcDay(vnDate(input.startsAt));
  const endDay = utcDay(vnDate(input.endsAt));
  const employees = await prisma.employee.findMany({ where: { userId: { in: userIds } }, select: { id: true, userId: true } });
  const employeeUser = new Map(employees.map((row) => [row.id, row.userId]));
  const leaves = await prisma.leaveRequest.findMany({
    where: {
      employeeId: { in: employees.map((row) => row.id) },
      status: 'DA_DUYET',
      fromDate: { lte: endDay },
      toDate: { gte: startDay },
    },
    select: { employeeId: true },
  });
  const onLeave = new Set<string>();
  for (const leave of leaves) {
    const userId = employeeUser.get(leave.employeeId);
    if (userId) onLeave.add(userId);
  }
  const warnings: PersonWarning[] = [];
  for (const userId of userIds) {
    const hoTen = names.get(userId) ?? '';
    if (busy.has(userId)) warnings.push({ nguoiDungId: userId, hoTen, noiDung: 'Bận' });
    if (onLeave.has(userId)) warnings.push({ nguoiDungId: userId, hoTen, noiDung: 'Nghỉ' });
  }
  return warnings;
}

async function managesProjectMember(prisma: PrismaService, employeeId: string, memberIds: ReadonlySet<string>): Promise<boolean> {
  let current: string | null = employeeId;
  const seen = new Set<string>();
  for (let guard = 0; current && guard < 20; guard += 1) {
    if (memberIds.has(current)) return true;
    if (seen.has(current)) break;
    seen.add(current);
    const row: { managerId: string | null } | null = await prisma.employee.findUnique({ where: { id: current }, select: { managerId: true } });
    current = row?.managerId ?? null;
  }
  let frontier = [employeeId];
  const down = new Set<string>([employeeId]);
  for (let level = 0; level < 20 && frontier.length > 0; level += 1) {
    const rows = await prisma.employee.findMany({ where: { managerId: { in: frontier } }, select: { id: true } });
    frontier = [];
    for (const row of rows) {
      if (down.has(row.id)) continue;
      down.add(row.id);
      if (memberIds.has(row.id)) return true;
      frontier.push(row.id);
    }
  }
  return false;
}

/** Người dự nội bộ không có DU_AN_XEM và không thuộc chuỗi quản lý của người có vai trò ở dự án. */
export async function projectAccessWarnings(prisma: PrismaService, projectId: string, userIds: string[]): Promise<PersonWarning[]> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return [];
  const names = await namesOf(prisma, unique);
  const assignments = await prisma.roleAssignment.findMany({ where: { projectId }, select: { userId: true } });
  const memberEmployees = await prisma.employee.findMany({
    where: { userId: { in: assignments.map((row) => row.userId) } },
    select: { id: true },
  });
  const memberIds = new Set(memberEmployees.map((row) => row.id));
  const warnings: PersonWarning[] = [];
  for (const userId of unique) {
    const user = await prisma.user.findUnique({ where: { id: userId }, include: { roles: true, grants: true } });
    if (!user || !user.active || user.external) continue;
    const ctx: UserContext = {
      userId: user.id,
      username: user.username,
      fullName: user.fullName,
      external: false,
      roles: await expandRoleScopes(prisma, user.roles), // M32-3: vai trò theo khu vực/đội
      grants: user.grants.map((grant) => ({ projectId: grant.projectId, permission: grant.permission })),
    };
    if (can(ctx, 'DU_AN_XEM', projectId)) continue;
    const employee = await prisma.employee.findUnique({ where: { userId }, select: { id: true } });
    if (employee && (await managesProjectMember(prisma, employee.id, memberIds))) continue;
    warnings.push({ nguoiDungId: userId, hoTen: names.get(userId) ?? user.fullName, noiDung: PROJECT_ACCESS_WARNING });
  }
  return warnings;
}
