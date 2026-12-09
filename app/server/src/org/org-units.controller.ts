// ORG-01: đơn vị (pháp nhân, chi nhánh, phòng, ban chỉ huy), có ngày hiệu lực.
// M32-3 (docs/67 mục 3.2, 4.2): khu vực (KHU_VUC), đội thi công (DOI_THI_CONG); gắn dự án vào khu vực/đội; dự án chưa gắn khu vực.
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { projectsOfUnits } from '../access/region-scope.js';
import { writeAudit } from '../common/audit.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { OrgUnitType } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';

const CreateInput = z.object({
  ma: z.string().min(1).max(50),
  ten: z.string().min(1),
  loai: z.enum(Object.values(OrgUnitType) as [OrgUnitType, ...OrgUnitType[]]),
  donViChaId: zUuid.nullable().optional(),
  hieuLucTu: zDate,
  hieuLucDen: zDate.nullable().optional(),
  maDinhDanhQuocGia: z.string().trim().max(80).nullable().optional(),
});

// M32-3: gắn dự án vào khu vực, đội. Đổi giá trị đã có thì bắt buộc lý do (ghi AuditLog).
const ProjectRegionInput = z.object({
  khuVucId: zUuid.nullable(),
  doiId: zUuid.nullable().optional(),
  lyDo: z.string().trim().max(500).optional(),
});

type UnitLite = { id: string; type: OrgUnitType; parentId: string | null; code: string; name: string };

/**
 * M32-3 (docs/67 mục 3.2): ràng buộc cây cho hai loại mới — đội thuộc một khu vực; khu vực thuộc pháp nhân hoặc chi nhánh. Kiểm ở API, không CHECK.
 */
export function treeProblem(type: OrgUnitType, parent: Pick<UnitLite, 'type'> | null): string | null {
  if (type === 'DOI_THI_CONG' && parent?.type !== 'KHU_VUC') return 'Đội thi công phải thuộc một khu vực.';
  if (type === 'KHU_VUC' && parent?.type !== 'PHAP_NHAN' && parent?.type !== 'CHI_NHANH') return 'Khu vực phải thuộc pháp nhân hoặc chi nhánh.';
  return null;
}

const UpdateInput = z.object({
  ten: z.string().min(1).optional(),
  hieuLucDen: zDate.nullable().optional(),
  maDinhDanhQuocGia: z.string().trim().max(80).nullable().optional(),
});

const PROJECT_LITE = { id: true, code: true, name: true, regionUnitId: true, teamUnitId: true } as const;
const projectLiteView = (p: { id: string; code: string; name: string; regionUnitId: string | null; teamUnitId: string | null }) => ({ id: p.id, ma: p.code, ten: p.name, khuVucId: p.regionUnitId, doiId: p.teamUnitId });

@Controller()
export class OrgUnitsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Danh sách đơn vị; có `ngay` thì chỉ lấy đơn vị còn hiệu lực tại ngày đó. */
  @Get('don-vi')
  list(@Query('ngay') ngay?: string) {
    const date = ngay ? parseInput(zDate, ngay) : null;
    return this.prisma.orgUnit.findMany({
      where: date
        ? { validFrom: { lte: date }, OR: [{ validTo: null }, { validTo: { gte: date } }] }
        : undefined,
      orderBy: { code: 'asc' },
    });
  }

  @Post('don-vi')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEditor(me);
    const input = parseInput(CreateInput, body);
    if (input.hieuLucDen && input.hieuLucDen < input.hieuLucTu) {
      throw new BadRequestException('Ngày hết hiệu lực phải sau ngày bắt đầu hiệu lực.');
    }
    const parent: UnitLite | null = input.donViChaId ? await this.prisma.orgUnit.findUnique({ where: { id: input.donViChaId } }) : null;
    if (input.donViChaId && !parent) throw new BadRequestException('Không tìm thấy đơn vị cha.');
    const problem = treeProblem(input.loai, parent);
    if (problem) throw new BadRequestException(problem);
    return this.prisma.orgUnit.create({
      data: {
        code: input.ma,
        name: input.ten,
        type: input.loai,
        parentId: input.donViChaId ?? null,
        validFrom: input.hieuLucTu,
        validTo: input.hieuLucDen ?? null,
        stateIdCode: input.maDinhDanhQuocGia || null,
      },
    });
  }

  @Patch('don-vi/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEditor(me);
    const input = parseInput(UpdateInput, body);
    const unit = zUuid.safeParse(id).success ? await this.prisma.orgUnit.findUnique({ where: { id } }) : null;
    if (!unit) throw new NotFoundException('Không tìm thấy đơn vị.');
    return this.prisma.orgUnit.update({
      where: { id },
      data: {
        name: input.ten, validTo: input.hieuLucDen,
        ...(input.maDinhDanhQuocGia !== undefined ? { stateIdCode: input.maDinhDanhQuocGia || null } : {}),
      },
    });
  }

  /** M32-3 (docs/67 mục 6.5): dự án của một khu vực/đội (gồm đội con), trong phạm vi người xem. */
  @Get('don-vi/:id/du-an')
  async projectsOfUnit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const unit = await this.unitOr404(id);
    const ids = (await projectsOfUnits(this.prisma, [unit.id])).get(unit.id) ?? [];
    const rows = await this.prisma.forUser(me).project.findMany({ where: { id: { in: ids } }, orderBy: { code: 'asc' }, select: PROJECT_LITE });
    return { donVi: { id: unit.id, ma: unit.code, ten: unit.name, loai: unit.type }, soDuAn: ids.length, duAn: rows.map(projectLiteView) };
  }

  /** M32-3 (docs/67 mục 4.2 điểm 4): dự án chưa gắn khu vực — người gán theo khu vực không thấy các dự án này. Chỉ người sửa cây tổ chức. */
  @Get('du-an-chua-gan-khu-vuc')
  async unassignedProjects(@CurrentUser() me: UserContext) {
    this.requireOrgEditor(me);
    const rows = await this.prisma.project.findMany({ where: { regionUnitId: null }, orderBy: { code: 'asc' }, select: PROJECT_LITE });
    return rows.map(projectLiteView);
  }

  /** M32-3 (docs/67 mục 3.2, 4.2 điểm 5): gắn dự án vào khu vực, đội. Đội phải thuộc khu vực đã chọn; chỉ chọn đội thì lấy khu vực cha của đội. */
  @Put('du-an/:id/khu-vuc')
  async setProjectRegion(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireOrgEditor(me);
    const input = parseInput(ProjectRegionInput, body);
    const project = zUuid.safeParse(id).success ? await this.prisma.project.findUnique({ where: { id }, select: { id: true, code: true, regionUnitId: true, teamUnitId: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    const team = input.doiId ? await this.prisma.orgUnit.findUnique({ where: { id: input.doiId } }) : null;
    if (input.doiId && team?.type !== 'DOI_THI_CONG') throw new BadRequestException('Đội phải là đơn vị loại đội thi công.');
    let regionId = input.khuVucId;
    if (!regionId && team) regionId = team.parentId;
    const region = regionId ? await this.prisma.orgUnit.findUnique({ where: { id: regionId } }) : null;
    if (regionId && region?.type !== 'KHU_VUC') throw new BadRequestException('Khu vực phải là đơn vị loại khu vực.');
    if (team && team.parentId !== regionId) throw new BadRequestException('Đội thi công không thuộc khu vực đã chọn.');
    const next = { regionUnitId: regionId ?? null, teamUnitId: team?.id ?? null };
    const changed = next.regionUnitId !== project.regionUnitId || next.teamUnitId !== project.teamUnitId;
    if (!changed) return { ...next, daDoi: false };
    const hadValue = project.regionUnitId !== null || project.teamUnitId !== null;
    if (hadValue && !input.lyDo) throw new BadRequestException('Cần ghi lý do đổi khu vực, đội của dự án.');
    await this.prisma.$transaction(async (tx) => {
      await tx.project.update({ where: { id: project.id }, data: next });
      await writeAudit(tx, {
        entityType: 'Project', entityId: project.id, action: 'DOI_KHU_VUC', projectId: project.id, userId: me.userId,
        before: { khuVucId: project.regionUnitId, doiId: project.teamUnitId },
        after: { khuVucId: next.regionUnitId, doiId: next.teamUnitId, lyDo: input.lyDo ?? null },
      });
    });
    return { ...next, daDoi: true };
  }

  private async unitOr404(id: string): Promise<UnitLite> {
    const unit = zUuid.safeParse(id).success ? await this.prisma.orgUnit.findUnique({ where: { id } }) : null;
    if (!unit) throw new NotFoundException('Không tìm thấy đơn vị.');
    return unit;
  }

  /** Sửa cây tổ chức, gắn dự án vào khu vực: quyền sửa danh mục ở cấp công ty (docs/67 mục 5 — dùng lại quyền đang dùng ở đây). */
  private requireOrgEditor(me: UserContext) {
    if (me.external || !can(me, 'DANH_MUC_SUA', null)) throw new ForbiddenException('Bạn không có quyền sửa cây tổ chức.');
  }

  private requireEditor(me: UserContext) {
    if (!canAnywhere(me, 'DANH_MUC_SUA')) throw new ForbiddenException('Bạn không có quyền sửa danh mục đơn vị.');
  }
}
