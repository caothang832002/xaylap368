// M20-2 (docs/53 mục 4.4): tiến trình sinh việc từ mẫu định kỳ.
// Một mẫu một lần chạy sinh tối đa một việc (kỳ mới nhất chưa ghi). Kỳ cũ hơn ghi nhật ký bỏ qua.
// Mẫu tắt hoặc người thực hiện đã nghỉ thì không sinh và không ghi kỳ bỏ qua — bật lại vẫn sinh được kỳ mới nhất.
import type { UserContext } from '../access/user-context.js';
import { expandRoleScopes } from '../access/region-scope.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { commandsProject } from './work-access.js';
import { addCalendarDays, endOfVnDay, vnDate } from './work-calendar.js';
import { giaoViecConfig, type GiaoViecConfig } from './work-config.js';
import { occurrenceDates, planOccurrences, type RecurringRuleName } from './work-recurrence.js';

const SKIP_REASON = 'Bỏ qua vì máy chủ ngừng quá một kỳ.';

type Tx = Prisma.TransactionClient;

export interface GenerateResult {
  sinhMoi: number;
  boQua: number;
}

function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function utcDay(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function taskNumber(seq: number): string {
  return `CV-${String(seq).padStart(5, '0')}`;
}

function checklistTexts(value: Prisma.JsonValue): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 50);
}

export async function assignerContext(tx: Tx, userId: string): Promise<UserContext | null> {
  const user = await tx.user.findUnique({ where: { id: userId }, include: { roles: true, grants: true } });
  if (!user || !user.active || user.external) return null;
  return {
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    external: false,
    roles: await expandRoleScopes(tx, user.roles), // M32-3: vai trò theo khu vực/đội
    grants: user.grants.map((grant) => ({ projectId: grant.projectId, permission: grant.permission })),
  };
}

async function reception(tx: Tx, assigner: UserContext, assigneeId: string, projectId: string | null, config: GiaoViecConfig) {
  if (assigner.userId === assigneeId) {
    return { status: 'DA_NHAN' as const, acceptedAt: new Date(), needsResultApproval: false, note: 'Sinh từ mẫu việc định kỳ. Tự giao, đã nhận.' };
  }
  let auto = false;
  if (config.tuNhanKhiQuanLyGiao) {
    const employee = await tx.employee.findUnique({ where: { userId: assigneeId }, select: { manager: { select: { userId: true } } } });
    if (employee?.manager?.userId === assigner.userId) auto = true;
    if (projectId && commandsProject(assigner, projectId)) auto = true;
  }
  if (auto) {
    return { status: 'DA_NHAN' as const, acceptedAt: new Date(), needsResultApproval: true, note: 'Sinh từ mẫu việc định kỳ. Quản lý giao, việc được nhận ngay.' };
  }
  return { status: 'CHO_NHAN' as const, acceptedAt: null, needsResultApproval: true, note: 'Sinh từ mẫu việc định kỳ.' };
}

/** Sinh việc định kỳ đến thời điểm `now`. Gọi sau tự hoàn thành để việc mới không bị đóng ngay. */
export async function generateRecurringTasks(prisma: PrismaService, now: Date): Promise<GenerateResult> {
  const config = await giaoViecConfig(prisma);
  const today = vnDate(now);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cong-viec-m20'))`;
    const templates = await tx.recurringTask.findMany({ where: { enabled: true } });
    let seq = (await tx.workTask.aggregate({ _max: { seq: true } }))._max.seq ?? 0;
    let sinhMoi = 0;
    let boQua = 0;
    for (const template of templates) {
      const assigner = await assignerContext(tx, template.assignerId);
      if (!assigner) continue;
      const assignee = await tx.user.findUnique({ where: { id: template.assigneeId }, select: { active: true, external: true } });
      const employee = await tx.employee.findUnique({ where: { userId: template.assigneeId }, select: { status: true, orgUnitId: true } });
      if (!assignee || !assignee.active || assignee.external || employee?.status === 'DA_NGHI') continue;
      const startsOn = isoDay(template.startsOn);
      const endsOn = template.endsOn ? isoDay(template.endsOn) : null;
      const dates = occurrenceDates(
        { rule: template.rule as RecurringRuleName, weekday: template.weekday, monthDay: template.monthDay, startsOn, endsOn },
        today,
        config,
      );
      const [born, skipped] = await Promise.all([
        tx.workTask.findMany({ where: { recurringTaskId: template.id, occurrenceOn: { not: null } }, select: { occurrenceOn: true } }),
        tx.recurringTaskSkip.findMany({ where: { recurringTaskId: template.id }, select: { occurrenceOn: true } }),
      ]);
      const recorded = new Set<string>();
      for (const row of born) if (row.occurrenceOn) recorded.add(isoDay(row.occurrenceOn));
      for (const row of skipped) recorded.add(isoDay(row.occurrenceOn));
      const plan = planOccurrences(dates, recorded);
      if (plan.skip.length > 0) {
        const inserted = await tx.recurringTaskSkip.createMany({
          data: plan.skip.map((day) => ({ recurringTaskId: template.id, occurrenceOn: utcDay(day), reason: SKIP_REASON })),
          skipDuplicates: true,
        });
        boQua += inserted.count;
      }
      if (!plan.generate) continue;
      const receptionPlan = await reception(tx, assigner, template.assigneeId, template.projectId, config);
      const due = endOfVnDay(addCalendarDays(plan.generate, template.dueOffsetDays));
      const checks = checklistTexts(template.checklist);
      seq += 1;
      const task = await tx.workTask.create({
        data: {
          seq,
          number: taskNumber(seq),
          title: template.title,
          description: template.description,
          assignerId: template.assignerId,
          assigneeId: template.assigneeId,
          projectId: template.projectId,
          orgUnitId: employee?.orgUnitId ?? template.orgUnitId,
          priority: 'BINH_THUONG',
          originalDueAt: due,
          effectiveDueAt: due,
          dueDateOnly: true,
          needsResultApproval: receptionPlan.needsResultApproval,
          private: false,
          status: receptionPlan.status,
          progressMode: 'NHAP_TAY',
          acceptedAt: receptionPlan.acceptedAt,
          source: 'DINH_KY',
          recurringTaskId: template.id,
          occurrenceOn: utcDay(plan.generate),
          checks: { create: checks.map((content, index) => ({ sortOrder: index, content })) },
        },
      });
      await tx.workTaskEvent.create({
        data: { taskId: task.id, kind: 'GIAO', actorId: assigner.userId, content: receptionPlan.note, after: { trangThai: receptionPlan.status } },
      });
      sinhMoi += 1;
    }
    return { sinhMoi, boQua };
  }, { maxWait: 20_000, timeout: 60_000 });
}
