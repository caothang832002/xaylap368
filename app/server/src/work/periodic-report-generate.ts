// M20-4 (docs/53 mục 3.4, 4.7): tiến trình tạo kỳ báo cáo định kỳ và giải đối tượng áp dụng + người nhận.
// Một mẫu, một đối tượng, một kỳ đúng một bản (khóa duy nhất trên PeriodicReport + advisory lock).
import type { OrgUnitType, Role } from '../generated/prisma/enums.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { vnDate } from './work-calendar.js';
import { giaoViecConfig } from './work-config.js';
import { ensureDefaultWeeklyProjectTemplate } from './periodic-report-default-templates.js';
import {
  computeReportDueAt,
  periodForDate,
  type PeriodicReportCycleName,
  type PeriodicReportSubjectName,
  type RecipientRuleName,
} from './periodic-report-schedule.js';

type Tx = Prisma.TransactionClient;

export interface AppliesToConfig {
  chucDanhIds?: string[];
  donViIds?: string[];
  loaiDonVi?: OrgUnitType[];
  duAnIds?: string[];
  giaiDoanDuAn?: string[];
  vaiTroDuAn?: Role[];
  vaiTroLap?: Role;
  nguoiDungIds?: string[];
}

export interface RecipientsConfig {
  quyTac?: RecipientRuleName[];
  vaiTroToanCongTy?: Role[];
  nguoiDungIds?: string[];
}

export interface ReportTarget {
  subjectType: PeriodicReportSubjectName;
  subjectId: string;
  projectId: string | null;
  orgUnitId: string | null;
  authorId: string;
}

export interface GenerateReportsResult {
  sinhMoi: number;
  daCo: number;
  boQuaThieuNguoiLap: number;
}

function asObj(value: Prisma.JsonValue | null | undefined): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.length > 0) : [];
}

export function parseAppliesTo(value: Prisma.JsonValue | null | undefined): AppliesToConfig {
  const o = asObj(value);
  return {
    chucDanhIds: stringList(o.chucDanhIds),
    donViIds: stringList(o.donViIds),
    loaiDonVi: stringList(o.loaiDonVi) as OrgUnitType[],
    duAnIds: stringList(o.duAnIds),
    giaiDoanDuAn: stringList(o.giaiDoanDuAn),
    vaiTroDuAn: stringList(o.vaiTroDuAn) as Role[],
    vaiTroLap: typeof o.vaiTroLap === 'string' && o.vaiTroLap.length > 0 ? (o.vaiTroLap as Role) : undefined,
    nguoiDungIds: stringList(o.nguoiDungIds),
  };
}

export function parseRecipients(value: Prisma.JsonValue | null | undefined): RecipientsConfig {
  const o = asObj(value);
  return {
    quyTac: stringList(o.quyTac) as RecipientRuleName[],
    vaiTroToanCongTy: stringList(o.vaiTroToanCongTy) as Role[],
    nguoiDungIds: stringList(o.nguoiDungIds),
  };
}

function utcDay(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

async function activeInternalUsers(tx: Tx, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const users = await tx.user.findMany({
    where: { id: { in: [...new Set(ids)] }, active: true, external: false },
    select: { id: true, employee: { select: { status: true } } },
  });
  return new Set(users.filter((u) => u.employee?.status !== 'DA_NGHI').map((u) => u.id));
}

async function resolveTargets(
  tx: Tx,
  subjectType: PeriodicReportSubjectName,
  appliesTo: AppliesToConfig,
): Promise<{ targets: ReportTarget[]; skippedNoAuthor: number }> {
  const targets: ReportTarget[] = [];
  let skippedNoAuthor = 0;

  if (subjectType === 'CA_NHAN') {
    const explicit = new Set(appliesTo.nguoiDungIds ?? []);
    const hasEmpRule = (appliesTo.chucDanhIds?.length ?? 0) > 0 || (appliesTo.donViIds?.length ?? 0) > 0;
    const hasProjectRoleRule = (appliesTo.vaiTroDuAn?.length ?? 0) > 0;

    let ruleSet: Set<string> | null = null;
    if (hasEmpRule) {
      const emps = await tx.employee.findMany({
        where: {
          status: { not: 'DA_NGHI' },
          userId: { not: null },
          ...(appliesTo.chucDanhIds?.length ? { jobTitleId: { in: appliesTo.chucDanhIds } } : {}),
          ...(appliesTo.donViIds?.length ? { orgUnitId: { in: appliesTo.donViIds } } : {}),
        },
        select: { userId: true },
      });
      ruleSet = new Set(emps.map((e) => e.userId).filter((id): id is string => Boolean(id)));
    }

    if (hasProjectRoleRule) {
      const projects = await tx.project.findMany({
        where: {
          ...(appliesTo.duAnIds?.length ? { id: { in: appliesTo.duAnIds } } : {}),
          ...(appliesTo.giaiDoanDuAn?.length ? { phaseCode: { in: appliesTo.giaiDoanDuAn } } : {}),
        },
        select: { id: true },
      });
      const projectIds = projects.map((p) => p.id);
      const roleUsers = projectIds.length
        ? await tx.roleAssignment.findMany({
            where: { projectId: { in: projectIds }, role: { in: appliesTo.vaiTroDuAn } },
            select: { userId: true },
          })
        : [];
      const fromRoles = new Set(roleUsers.map((r) => r.userId));
      ruleSet = ruleSet ? new Set([...ruleSet].filter((id) => fromRoles.has(id))) : fromRoles;
    }

    const candidates = new Set<string>([...explicit, ...(ruleSet ?? [])]);
    const alive = await activeInternalUsers(tx, [...candidates]);
    if (alive.size === 0) return { targets, skippedNoAuthor };

    const empRows = await tx.employee.findMany({
      where: { userId: { in: [...alive] } },
      select: { userId: true, orgUnitId: true },
    });
    const unitOf = new Map(empRows.filter((e) => e.userId).map((e) => [e.userId as string, e.orgUnitId]));

    for (const userId of alive) {
      targets.push({
        subjectType: 'CA_NHAN',
        subjectId: userId,
        projectId: null,
        orgUnitId: unitOf.get(userId) ?? null,
        authorId: userId,
      });
    }
    return { targets, skippedNoAuthor };
  }

  if (subjectType === 'DON_VI') {
    const units = await tx.orgUnit.findMany({
      where: {
        ...(appliesTo.donViIds?.length ? { id: { in: appliesTo.donViIds } } : {}),
        ...(appliesTo.loaiDonVi?.length ? { type: { in: appliesTo.loaiDonVi } } : {}),
      },
      include: { headEmployee: { select: { userId: true, status: true } } },
    });
    const headUserIds = units.map((u) => u.headEmployee?.userId).filter((id): id is string => Boolean(id));
    const alive = await activeInternalUsers(tx, headUserIds);
    for (const unit of units) {
      const headUserId = unit.headEmployee?.userId ?? null;
      if (!headUserId || !alive.has(headUserId)) {
        skippedNoAuthor += 1;
        continue;
      }
      targets.push({
        subjectType: 'DON_VI',
        subjectId: unit.id,
        projectId: null,
        orgUnitId: unit.id,
        authorId: headUserId,
      });
    }
    return { targets, skippedNoAuthor };
  }

  // DU_AN
  const projects = await tx.project.findMany({
    where: {
      ...(appliesTo.duAnIds?.length ? { id: { in: appliesTo.duAnIds } } : {}),
      ...(appliesTo.giaiDoanDuAn?.length ? { phaseCode: { in: appliesTo.giaiDoanDuAn } } : {}),
    },
    select: { id: true },
  });
  const primaryRole: Role = appliesTo.vaiTroLap ?? 'CHI_HUY_TRUONG';
  const fallbackRoles: Role[] = primaryRole === 'GIAM_DOC_DU_AN' ? ['GIAM_DOC_DU_AN'] : [primaryRole, 'GIAM_DOC_DU_AN'];

  for (const project of projects) {
    const assignments = await tx.roleAssignment.findMany({
      where: { projectId: project.id, role: { in: fallbackRoles } },
      select: { userId: true, role: true },
      orderBy: { createdAt: 'asc' },
    });
    const alive = await activeInternalUsers(tx, assignments.map((a) => a.userId));
    const chosen =
      assignments.find((a) => a.role === primaryRole && alive.has(a.userId)) ??
      assignments.find((a) => alive.has(a.userId));
    if (!chosen) {
      skippedNoAuthor += 1;
      continue;
    }
    const emp = await tx.employee.findUnique({ where: { userId: chosen.userId }, select: { orgUnitId: true } });
    targets.push({
      subjectType: 'DU_AN',
      subjectId: project.id,
      projectId: project.id,
      orgUnitId: emp?.orgUnitId ?? null,
      authorId: chosen.userId,
    });
  }
  return { targets, skippedNoAuthor };
}

export async function resolveRecipients(
  tx: Tx,
  target: ReportTarget,
  cfg: RecipientsConfig,
): Promise<string[]> {
  const candidates = new Set<string>(cfg.nguoiDungIds ?? []);
  const rules = new Set(cfg.quyTac ?? []);

  if (rules.has('QUAN_LY_TRUC_TIEP') || rules.has('TRUONG_DON_VI')) {
    const authorEmp = await tx.employee.findUnique({
      where: { userId: target.authorId },
      select: {
        orgUnitId: true,
        manager: { select: { userId: true } },
        orgUnit: { select: { headEmployee: { select: { userId: true } } } },
      },
    });
    if (rules.has('QUAN_LY_TRUC_TIEP') && authorEmp?.manager?.userId) {
      candidates.add(authorEmp.manager.userId);
    }
    if (rules.has('TRUONG_DON_VI')) {
      if (target.subjectType === 'DON_VI' && target.orgUnitId) {
        const unit = await tx.orgUnit.findUnique({
          where: { id: target.orgUnitId },
          select: { parent: { select: { headEmployee: { select: { userId: true } } } } },
        });
        if (unit?.parent?.headEmployee?.userId) candidates.add(unit.parent.headEmployee.userId);
      } else if (authorEmp?.orgUnit?.headEmployee?.userId) {
        candidates.add(authorEmp.orgUnit.headEmployee.userId);
      }
    }
  }

  if (rules.has('GIAM_DOC_DU_AN')) {
    if (target.projectId) {
      const directors = await tx.roleAssignment.findMany({
        where: { projectId: target.projectId, role: 'GIAM_DOC_DU_AN' },
        select: { userId: true },
      });
      for (const d of directors) candidates.add(d.userId);
    } else if (target.subjectType === 'CA_NHAN') {
      const myProjects = await tx.roleAssignment.findMany({
        where: { userId: target.authorId, projectId: { not: null } },
        select: { projectId: true },
      });
      const pids = [...new Set(myProjects.map((p) => p.projectId).filter((id): id is string => Boolean(id)))];
      if (pids.length > 0) {
        const directors = await tx.roleAssignment.findMany({
          where: { projectId: { in: pids }, role: 'GIAM_DOC_DU_AN' },
          select: { userId: true },
        });
        for (const d of directors) candidates.add(d.userId);
      }
    }
  }

  if (cfg.vaiTroToanCongTy?.length) {
    const companyHolders = await tx.roleAssignment.findMany({
      where: { role: { in: cfg.vaiTroToanCongTy }, projectId: null, orgUnitId: null },
      select: { userId: true },
    });
    for (const h of companyHolders) candidates.add(h.userId);
  }

  // Người lập không làm người nhận tự xem / tự trả lại báo cáo của chính mình.
  candidates.delete(target.authorId);
  const alive = await activeInternalUsers(tx, [...candidates]);
  return [...alive];
}

/**
 * Tiến trình tạo kỳ báo cáo `CHUA_LAP` cho mọi mẫu đang bật (hoặc một mẫu chỉ định) tại thời điểm `now`.
 * Đảm bảo một mẫu, một đối tượng, một kỳ đúng một bản dù chạy lặp nhiều lần.
 */
export async function generatePeriodicReports(
  prisma: PrismaService,
  now: Date,
  templateId?: string,
): Promise<GenerateReportsResult> {
  await ensureDefaultWeeklyProjectTemplate(prisma);
  const calendar = await giaoViecConfig(prisma);
  const todayIso = vnDate(now);

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('bao-cao-dinh-ky-m20'))`;
    const templates = await tx.reportTemplate.findMany({
      where: templateId ? { id: templateId, enabled: true } : { enabled: true },
      orderBy: { code: 'asc' },
    });

    let sinhMoi = 0;
    let daCo = 0;
    let boQuaThieuNguoiLap = 0;

    for (const template of templates) {
      const cycle = template.cycle as PeriodicReportCycleName;
      const subjectType = template.subjectType as PeriodicReportSubjectName;
      const period = periodForDate(cycle, todayIso);
      const periodFrom = utcDay(period.from);
      const periodTo = utcDay(period.to);
      const dueAt = computeReportDueAt(cycle, period, template.dueDay, template.dueTime, calendar);
      const appliesTo = parseAppliesTo(template.appliesTo);
      const recipientCfg = parseRecipients(template.recipients);

      const { targets, skippedNoAuthor } = await resolveTargets(tx, subjectType, appliesTo);
      boQuaThieuNguoiLap += skippedNoAuthor;

      for (const target of targets) {
        const existing = await tx.periodicReport.findUnique({
          where: {
            templateId_subjectType_subjectId_periodFrom_periodTo: {
              templateId: template.id,
              subjectType: target.subjectType,
              subjectId: target.subjectId,
              periodFrom,
              periodTo,
            },
          },
          select: { id: true },
        });
        if (existing) {
          daCo += 1;
          continue;
        }
        const recipientIds = await resolveRecipients(tx, target, recipientCfg);
        await tx.periodicReport.create({
          data: {
            templateId: template.id,
            periodKey: period.periodKey,
            periodFrom,
            periodTo,
            subjectType: target.subjectType,
            subjectId: target.subjectId,
            projectId: target.projectId,
            orgUnitId: target.orgUnitId,
            authorId: target.authorId,
            dueAt,
            status: 'CHUA_LAP',
            recipients: { create: recipientIds.map((userId) => ({ userId })) },
          },
        });
        sinhMoi += 1;
      }
    }

    return { sinhMoi, daCo, boQuaThieuNguoiLap };
  }, { maxWait: 20_000, timeout: 60_000 });
}
