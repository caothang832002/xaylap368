// M20-1 (docs/53 mục 4.8): ai được thấy một việc. Việc riêng tư không theo dự án, đơn vị hay chuỗi quản lý.
import { can, inProjectSet, visibleProjects, type UserContext } from '../access/user-context.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export interface TaskAccessRow {
  assignerId: string;
  assigneeId: string;
  reviewerId: string | null;
  projectId: string | null;
  orgUnitId: string | null;
  private: boolean;
  memberUserIds: readonly string[];
}

export interface AccessFacts {
  companyWide: boolean;
  /** Người dùng của cấp dưới (mọi bậc, có chặn vòng). */
  managedUserIds: readonly string[];
  /** Đơn vị người này được xem (đơn vị của mình khi có quyền đơn vị, và đơn vị mình làm trưởng, gồm đơn vị con). */
  unitIds: readonly string[];
}

/** Chỉ huy trưởng hoặc giám đốc dự án của đúng dự án, kể cả vai trò gán toàn công ty. */
export function commandsProject(me: UserContext, projectId: string): boolean {
  return me.roles.some(
    (scope) => (scope.role === 'CHI_HUY_TRUONG' || scope.role === 'GIAM_DOC_DU_AN') && (scope.projectId === null || scope.projectId === projectId),
  );
}

/** Mã người dùng của mọi cấp dưới, đi từ hồ sơ của người xem xuống theo managerId. */
export async function reportUserIds(prisma: PrismaService, viewerUserId: string): Promise<string[]> {
  const viewer = await prisma.employee.findUnique({ where: { userId: viewerUserId }, select: { id: true } });
  if (!viewer) return [];
  const userIds: string[] = [];
  let frontier = [viewer.id];
  const seen = new Set<string>([viewer.id]);
  for (let level = 0; level < 20 && frontier.length > 0; level += 1) {
    const rows = await prisma.employee.findMany({ where: { managerId: { in: frontier } }, select: { id: true, userId: true } });
    frontier = [];
    for (const row of rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      frontier.push(row.id);
      if (row.userId) userIds.push(row.userId);
    }
  }
  return userIds;
}

export async function descendantIds(prisma: PrismaService, roots: readonly string[]): Promise<string[]> {
  if (roots.length === 0) return [];
  const units = await prisma.orgUnit.findMany({ select: { id: true, parentId: true } });
  const children = new Map<string, string[]>();
  for (const unit of units) {
    if (!unit.parentId) continue;
    const list = children.get(unit.parentId) ?? [];
    list.push(unit.id);
    children.set(unit.parentId, list);
  }
  const out = new Set<string>();
  const stack = [...roots];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!id || out.has(id)) continue;
    out.add(id);
    for (const child of children.get(id) ?? []) stack.push(child);
  }
  return [...out];
}

/** Đơn vị không riêng tư mà người này được xem theo quyền đơn vị hoặc chức trưởng. */
export async function visibleUnitIds(prisma: PrismaService, me: UserContext): Promise<string[]> {
  const roots = new Set<string>();
  const employee = await prisma.employee.findUnique({ where: { userId: me.userId }, select: { id: true, orgUnitId: true } });
  if (employee && can(me, 'GIAO_VIEC_XEM_DON_VI', null)) roots.add(employee.orgUnitId);
  if (employee) {
    const headed = await prisma.orgUnit.findMany({ where: { headEmployeeId: employee.id }, select: { id: true } });
    for (const unit of headed) roots.add(unit.id);
  }
  return descendantIds(prisma, [...roots]);
}

export async function accessFacts(prisma: PrismaService, me: UserContext): Promise<AccessFacts> {
  if (can(me, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null)) return { companyWide: true, managedUserIds: [], unitIds: [] };
  const [managedUserIds, unitIds] = await Promise.all([reportUserIds(prisma, me.userId), visibleUnitIds(prisma, me)]);
  return { companyWide: false, managedUserIds, unitIds };
}

export function isRelated(task: TaskAccessRow, userId: string): boolean {
  return task.assignerId === userId || task.assigneeId === userId || task.reviewerId === userId || task.memberUserIds.includes(userId);
}

/** Việc riêng tư: chỉ người liên quan và người xem toàn công ty. Việc thường thêm chuỗi quản lý, đơn vị, dự án có DU_AN_XEM. */
export function canSeeTask(task: TaskAccessRow, me: UserContext, facts: AccessFacts): boolean {
  if (facts.companyWide) return true;
  const related = isRelated(task, me.userId);
  if (task.private) return related;
  if (related) return true;
  if (facts.managedUserIds.includes(task.assigneeId)) return true;
  if (task.orgUnitId && facts.unitIds.includes(task.orgUnitId)) return true;
  return Boolean(task.projectId) && inProjectSet(visibleProjects(me), task.projectId);
}

/** Cùng nghĩa với canSeeTask, để danh sách không đếm việc riêng tư người xem không được thấy. */
export function visibleTaskWhere(me: UserContext, facts: AccessFacts): Prisma.WorkTaskWhereInput {
  if (facts.companyWide) return {};
  const or: Prisma.WorkTaskWhereInput[] = [
    { assignerId: me.userId },
    { assigneeId: me.userId },
    { reviewerId: me.userId },
    { members: { some: { userId: me.userId } } },
  ];
  const projects = visibleProjects(me);
  if (projects === 'ALL') or.push({ private: false, projectId: { not: null } });
  else if (projects.size > 0) or.push({ private: false, projectId: { in: [...projects] } });
  if (facts.managedUserIds.length > 0) or.push({ private: false, assigneeId: { in: [...facts.managedUserIds] } });
  if (facts.unitIds.length > 0) or.push({ private: false, orgUnitId: { in: [...facts.unitIds] } });
  return { OR: or };
}
