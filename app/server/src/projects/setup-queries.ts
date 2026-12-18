// M26-3 (docs/58 mục C.2): đọc cấu hình và sự kiện thật để tính bước khởi tạo. Không đánh dấu tay.
import { BadRequestException } from '@nestjs/common';
import { loadProvinceConfig } from './province-catalog.js';
import { can, type UserContext } from '../access/user-context.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { normsOfVersion } from '../stock/norm-queries.js';
import {
  catalogOf, catalogRemovalError, classifierError, type Catalog, type CheckFacts, coveredAmounts, defaultCatalog, defaultStepConfig,
  measuredVersion, type StepConfig, stepConfigOf, SETUP_CATALOG_KEY, SETUP_STEPS_KEY, assembleSetup, rolesWith, stepPermission, type WaiverFact,
} from './setup.js';

const PROJECT_ROLES = ['GIAM_DOC_DU_AN', 'CHI_HUY_TRUONG', 'THU_KHO'] as const;

export async function loadStepConfig(prisma: PrismaService): Promise<StepConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: SETUP_STEPS_KEY } });
  return stepConfigOf(row?.value);
}

export async function loadCatalog(prisma: PrismaService): Promise<Catalog> {
  const row = await prisma.appSetting.findUnique({ where: { key: SETUP_CATALOG_KEY } });
  return catalogOf(row?.value);
}

export function setupConfigView(steps: StepConfig, catalog: Catalog) {
  return { buoc: steps, danhMuc: catalog, macDinh: { buoc: defaultStepConfig(), danhMuc: defaultCatalog() } };
}

/** Lọc tổng quan theo một mã giai đoạn. Bỏ trống = không lọc (dự án chưa phân loại vẫn hiện). */
export async function phaseCodeWhere(prisma: PrismaService, giaiDoan: string | undefined): Promise<{ phaseCode: string } | Record<string, never>> {
  const code = giaiDoan?.trim();
  if (!code) return {};
  const catalog = await loadCatalog(prisma);
  if (!catalog.giaiDoan.some((item) => item.ma === code)) throw new BadRequestException(classifierError('giai đoạn'));
  return { phaseCode: code };
}

export async function assertProjectClassifiers(prisma: PrismaService, input: { nhom?: string | null; linhVuc?: string | null; giaiDoan?: string | null }): Promise<void> {
  if (input.nhom === undefined && input.linhVuc === undefined && input.giaiDoan === undefined) return;
  const catalog = await loadCatalog(prisma);
  if (input.nhom && !catalog.nhom.some((item) => item.ma === input.nhom)) throw new BadRequestException(classifierError('nhóm'));
  if (input.linhVuc && !catalog.linhVuc.some((item) => item.ma === input.linhVuc)) throw new BadRequestException(classifierError('lĩnh vực'));
  if (input.giaiDoan && !catalog.giaiDoan.some((item) => item.ma === input.giaiDoan)) throw new BadRequestException(classifierError('giai đoạn'));
}

export async function assertCatalogKeepsUsed(prisma: PrismaService, next: Catalog): Promise<void> {
  const used = await prisma.project.findMany({
    where: { OR: [{ groupCode: { not: null } }, { fieldCode: { not: null } }, { phaseCode: { not: null } }] },
    select: { groupCode: true, fieldCode: true, phaseCode: true },
  });
  const error = catalogRemovalError(next, used);
  if (error) throw new BadRequestException(error);
}

async function normCoverage(db: ScopedPrisma, projectId: string): Promise<{ covered: bigint; total: bigint }> {
  const contracts = await db.contract.findMany({
    where: { projectId, direction: 'NHAN_THAU' },
    select: {
      id: true,
      versions: {
        select: {
          id: true, seq: true, status: true, effectiveDate: true,
          boqLines: { select: { lineKey: true, amount: true } },
        },
      },
    },
  });
  const lines: { amount: bigint; hasNorm: boolean }[] = [];
  for (const contract of contracts) {
    const version = measuredVersion(contract.versions);
    if (!version) continue;
    const norms = await normsOfVersion(db, { ...version, contractId: contract.id });
    const withNorm = new Set<string>();
    for (const row of norms.values()) withNorm.add(row.lineKey);
    for (const line of version.boqLines) lines.push({ amount: line.amount, hasNorm: withNorm.has(line.lineKey) });
  }
  return coveredAmounts(lines);
}

export async function loadFacts(db: ScopedPrisma, project: { id: string; investorId: string | null; location: string | null }): Promise<CheckFacts> {
  const [contracts, schedules, budgets, roles, diary, acceptance, norms] = await Promise.all([
    db.contract.findMany({
      where: { projectId: project.id },
      select: { direction: true, versions: { select: { boqLines: { select: { id: true }, take: 1 } } } },
    }),
    db.schedule.count({ where: { projectId: project.id, status: 'DANG_DUNG' } }),
    db.costBudget.count({ where: { projectId: project.id, status: 'DA_DUYET' } }),
    db.roleAssignment.findMany({ where: { projectId: project.id, role: { in: [...PROJECT_ROLES] } }, select: { role: true } }),
    db.siteDiaryTemplate.findUnique({ where: { projectId: project.id }, select: { id: true } }),
    db.acceptanceSetting.findUnique({ where: { projectId: project.id }, select: { id: true } }),
    normCoverage(db, project.id),
  ]);
  return {
    investorId: project.investorId,
    location: project.location,
    hasCoordinates: false,
    mainContractWithBoq: contracts.some((contract) => contract.direction === 'NHAN_THAU' && contract.versions.some((version) => version.boqLines.length > 0)),
    activeSchedule: schedules > 0,
    normCovered: norms.covered,
    normTotal: norms.total,
    hasSubcontract: contracts.some((contract) => contract.direction === 'GIAO_THAU'),
    approvedBudget: budgets > 0,
    assignedRoles: roles.map((role) => role.role),
    diaryTemplateSaved: !!diary,
    acceptanceSettingSaved: !!acceptance,
  };
}

async function loadWaivers(db: ScopedPrisma, projectId: string): Promise<WaiverFact[]> {
  const rows = await db.projectSetupWaiver.findMany({
    where: { projectId },
    include: { user: { select: { id: true, fullName: true } } },
  });
  return rows.map((row) => ({ stepCode: row.stepCode, reason: row.reason, userId: row.userId, fullName: row.user.fullName, at: row.createdAt.toISOString() }));
}

export async function buildSetupView(prisma: PrismaService, me: UserContext, projectId: string) {
  const scoped = prisma.forUser(me);
  const project = await scoped.project.findUnique({
    where: { id: projectId },
    select: { id: true, investorId: true, location: true, groupCode: true, fieldCode: true, phaseCode: true, provinceCode: true },
  });
  if (!project) return null;
  const [config, catalog, facts, waivers, followers, provinces] = await Promise.all([
    loadStepConfig(prisma),
    loadCatalog(prisma),
    loadFacts(scoped, project),
    loadWaivers(scoped, projectId),
    scoped.projectFollower.findMany({
      where: { projectId },
      include: { user: { select: { id: true, fullName: true, username: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    loadProvinceConfig(prisma),
  ]);
  const duocSua = can(me, 'DU_AN_SUA', projectId);
  const nguoiNoiBo = duocSua
    ? (await prisma.user.findMany({
      where: { external: false, active: true, personalDataErasedAt: null },
      select: { id: true, fullName: true, username: true },
      orderBy: { fullName: 'asc' },
      take: 1000,
    })).map((user) => ({ id: user.id, hoTen: user.fullName, tenDangNhap: user.username }))
    : null;
  const setup = assembleSetup(config, facts, projectId, waivers);
  return {
    ...setup,
    // GY-0004b: người không có quyền làm bước thì giao diện ghi vai trò phụ trách thay cho nút. API của từng bước vẫn tự kiểm quyền.
    buoc: setup.buoc.map((step) => {
      const need = stepPermission(step.ma, facts);
      return {
        ...step,
        lamDuoc: !need || can(me, need.quyen, need.toanCongTy ? null : projectId),
        vaiTroPhuTrach: need ? rolesWith(need.quyen) : [],
      };
    }),
    danhMuc: catalog,
    // GD-14b: tỉnh, thành phố của dự án (danh mục cấu hình `danhMucTinh`, CHUA-DOI-CHIEU).
    danhMucTinh: provinces.danhSach.map((item) => ({ ma: item.ma, ten: item.ten, dangDung: item.dangDung })),
    thongTin: { nhom: project.groupCode, linhVuc: project.fieldCode, giaiDoan: project.phaseCode, tinh: project.provinceCode },
    nguoiTheoDoi: followers.map((row) => ({ id: row.id, nguoiDungId: row.userId, hoTen: row.user.fullName, tenDangNhap: row.user.username })),
    nguoiNoiBo,
    duocSua,
  };
}
