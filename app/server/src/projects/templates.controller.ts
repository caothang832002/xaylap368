// M26-4 (docs/58 mục C.3, C.4): dự án mẫu.
// - Lưu, sửa, lưu trữ mẫu: DU_AN_MAU_SUA (giám đốc dự án trên dự án đó; phòng hợp đồng và quản trị toàn công ty).
// - Xem danh sách: có DU_AN_MAU_SUA hoặc DU_AN_SUA ở bất kỳ phạm vi nào.
// - Xem trước và tạo dự án: DU_AN_SUA toàn công ty, cùng điều kiện với POST /du-an.
// Mẫu là danh mục toàn công ty (không lọc theo dự án). Tạo dự án từ mẫu không chép đơn giá, tiền, đối tác
// (trừ chủ đầu tư người dùng chọn), người, tệp. BOQ mẫu và định mức nằm trong JSON, không thành hợp đồng.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { assertProjectClassifiers, loadCatalog } from './setup-queries.js';
import { applyTemplate, newProjectCalendar, previewTemplate } from './template-apply.js';
import {
  emptyTemplateContent, forbiddenContentKeys, ProjectTemplateContent, SAFETY_SECTION_NOTE, TEMPLATE_PARTS, type TemplateContent,
} from './template-content.js';
import { extractTemplateContent } from './template-extract.js';

const CreateInput = z.object({
  ma: z.string().trim().min(1).max(50),
  ten: z.string().trim().min(1).max(200),
  moTa: z.string().trim().max(2000).nullable().optional(),
  linhVuc: z.string().regex(/^[A-Z0-9_]{1,40}$/, 'Mã lĩnh vực không hợp lệ.').nullable().optional(),
  noiDung: ProjectTemplateContent.optional(),
}).strict();

const UpdateInput = z.object({
  ten: z.string().trim().min(1).max(200).optional(),
  moTa: z.string().trim().max(2000).nullable().optional(),
  linhVuc: z.string().regex(/^[A-Z0-9_]{1,40}$/, 'Mã lĩnh vực không hợp lệ.').nullable().optional(),
  noiDung: ProjectTemplateContent.optional(),
}).strict();

const SaveInput = z.object({
  ma: z.string().trim().min(1).max(50),
  ten: z.string().trim().min(1).max(200),
  moTa: z.string().trim().max(2000).nullable().optional(),
  linhVuc: z.string().regex(/^[A-Z0-9_]{1,40}$/, 'Mã lĩnh vực không hợp lệ.').nullable().optional(),
  phan: z.array(z.enum(TEMPLATE_PARTS)).min(1, 'Chọn ít nhất một phần để lưu vào mẫu.'),
}).strict();

const PreviewInput = z.object({ ngayKhoiCong: zDate }).strict();
const CreateProjectInput = z.object({
  ma: z.string().trim().min(1).max(50),
  ten: z.string().trim().min(1).max(500),
  ngayKhoiCong: zDate,
  chuDauTuId: zUuid.nullable().optional(),
}).strict();

type TemplateRow = {
  id: string;
  code: string;
  name: string;
  fieldCode: string | null;
  description: string | null;
  sourceKind: 'TU_DU_AN' | 'NAP_SAN';
  sourceProjectCode: string | null;
  version: number;
  status: 'NHAP' | 'DANG_DUNG' | 'LUU_TRU';
  createdById: string | null;
  content: unknown;
  createdAt: Date;
  updatedAt: Date;
};

function requireManage(me: UserContext): void {
  if (!canAnywhere(me, 'DU_AN_MAU_SUA')) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền DU_AN_MAU_SUA).');
}

function requireUse(me: UserContext): void {
  if (!canAnywhere(me, 'DU_AN_MAU_SUA') && !canAnywhere(me, 'DU_AN_SUA')) throw new ForbiddenException('Bạn không có quyền xem dự án mẫu.');
}

function assertClean(content: TemplateContent): void {
  const leaked = forbiddenContentKeys(content);
  if (leaked.length) throw new BadRequestException('Nội dung mẫu không được chứa đơn giá, tiền, đối tác, người hay tệp.');
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function countsOf(content: TemplateContent) {
  return { soHangMuc: content.cayHangMuc.length, soCongViec: content.tienDo.congViec.length, soThuMuc: content.cayThuMuc.length };
}

function view(row: TemplateRow, content: TemplateContent) {
  return {
    id: row.id, ma: row.code, ten: row.name, linhVuc: row.fieldCode, moTa: row.description, nguon: row.sourceKind,
    maDuAnGoc: row.sourceProjectCode, phienBan: row.version, trangThai: row.status, nguoiLapId: row.createdById,
    taoLuc: row.createdAt, suaLuc: row.updatedAt, noiDung: content,
  };
}

function conflictIfTaken(error: unknown, message: string): never {
  if ((error as { code?: string } | null)?.code === 'P2002') throw new ConflictException(message);
  throw error;
}

@Controller()
export class ProjectTemplatesController {
  constructor(private readonly prisma: PrismaService) {}

  private async load(id: string): Promise<TemplateRow> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy dự án mẫu.');
    const row = await this.prisma.projectTemplate.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy dự án mẫu.');
    return row;
  }

  private readContent(row: TemplateRow): TemplateContent {
    const parsed = ProjectTemplateContent.safeParse(row.content);
    if (!parsed.success) throw new BadRequestException('Nội dung mẫu không đọc được.');
    assertClean(parsed.data);
    return parsed.data;
  }

  private async assertField(linhVuc: string | null | undefined): Promise<void> {
    if (linhVuc) await assertProjectClassifiers(this.prisma, { linhVuc });
  }

  private async assertCodeFree(code: string): Promise<void> {
    if (await this.prisma.projectTemplate.findUnique({ where: { code }, select: { id: true } })) {
      throw new ConflictException('Mã dự án mẫu đã có.');
    }
  }

  @Get('du-an-mau')
  async list(@CurrentUser() me: UserContext) {
    requireUse(me);
    const rows = await this.prisma.projectTemplate.findMany({ orderBy: { code: 'asc' } });
    return rows.map((row) => {
      const parsed = ProjectTemplateContent.safeParse(row.content);
      const counts = parsed.success ? countsOf(parsed.data) : { soHangMuc: 0, soCongViec: 0, soThuMuc: 0 };
      return {
        id: row.id, ma: row.code, ten: row.name, linhVuc: row.fieldCode, moTa: row.description, nguon: row.sourceKind,
        maDuAnGoc: row.sourceProjectCode, phienBan: row.version, trangThai: row.status, nguoiLapId: row.createdById,
        taoLuc: row.createdAt, suaLuc: row.updatedAt, hopLe: parsed.success, ...counts,
      };
    });
  }

  @Post('du-an-mau')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requireManage(me);
    const input = parseInput(CreateInput, body);
    await this.assertField(input.linhVuc);
    await this.assertCodeFree(input.ma);
    const content = input.noiDung ?? emptyTemplateContent();
    assertClean(content);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.projectTemplate.create({
          data: {
            code: input.ma, name: input.ten, fieldCode: input.linhVuc ?? null, description: input.moTa ?? null,
            sourceKind: 'NAP_SAN', version: 1, status: 'NHAP', createdById: me.userId, content: content as Prisma.InputJsonValue,
          },
        });
        await writeAudit(tx, { entityType: 'ProjectTemplate', entityId: created.id, action: 'LAP', projectId: null, userId: me.userId, after: { ma: created.code, nguon: 'NAP_SAN' } });
        return created;
      });
      return view(row, content);
    } catch (error) {
      conflictIfTaken(error, 'Mã dự án mẫu đã có.');
    }
  }

  @Get('du-an-mau/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requireUse(me);
    const row = await this.load(id);
    return view(row, this.readContent(row));
  }

  @Put('du-an-mau/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requireManage(me);
    const row = await this.load(id);
    if (row.status === 'LUU_TRU') throw new ConflictException('Mẫu đã lưu trữ nên không sửa được.');
    const input = parseInput(UpdateInput, body);
    await this.assertField(input.linhVuc);
    const previous = ProjectTemplateContent.safeParse(row.content);
    let content = input.noiDung ?? (previous.success ? previous.data : this.readContent(row));
    let version = row.version;
    if (input.noiDung) {
      assertClean(input.noiDung);
      if (!previous.success || stable(input.noiDung) !== stable(previous.data)) version += 1;
    }
    const saved = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.projectTemplate.update({
        where: { id },
        data: {
          name: input.ten ?? row.name,
          description: input.moTa === undefined ? row.description : input.moTa,
          fieldCode: input.linhVuc === undefined ? row.fieldCode : input.linhVuc,
          content: content as Prisma.InputJsonValue,
          version,
        },
      });
      await writeAudit(tx, { entityType: 'ProjectTemplate', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before: { phienBan: row.version, ten: row.name }, after: { phienBan: version, ten: updated.name } });
      return updated;
    });
    return view(saved, content);
  }

  @Post('du-an-mau/:id/luu-tru')
  async archive(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requireManage(me);
    const row = await this.load(id);
    if (row.status === 'LUU_TRU') throw new ConflictException('Mẫu đã được lưu trữ.');
    const saved = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.projectTemplate.update({ where: { id }, data: { status: 'LUU_TRU' } });
      await writeAudit(tx, { entityType: 'ProjectTemplate', entityId: id, action: 'LUU_TRU', projectId: null, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'LUU_TRU' } });
      return updated;
    });
    return { id: saved.id, trangThai: saved.status };
  }

  @Post('du-an-mau/:id/bat-dau-dung')
  async activate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requireManage(me);
    const row = await this.load(id);
    if (row.status === 'DANG_DUNG') throw new ConflictException('Mẫu đang được dùng.');
    const saved = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.projectTemplate.update({ where: { id }, data: { status: 'DANG_DUNG' } });
      await writeAudit(tx, { entityType: 'ProjectTemplate', entityId: id, action: 'BAT_DAU_DUNG', projectId: null, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'DANG_DUNG' } });
      return updated;
    });
    return { id: saved.id, trangThai: saved.status };
  }

  @Post('du-an/:projectId/luu-thanh-mau')
  async saveFromProject(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'DU_AN_MAU_SUA', projectId);
    const input = parseInput(SaveInput, body);
    await this.assertField(input.linhVuc);
    await this.assertCodeFree(input.ma);
    const project = await scoped.project.findUnique({ where: { id: projectId }, select: { code: true, fieldCode: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    const content = await extractTemplateContent(this.prisma, scoped, projectId, input.phan);
    assertClean(content);
    let fieldCode = input.linhVuc ?? null;
    if (input.linhVuc === undefined) {
      const catalog = await loadCatalog(this.prisma);
      fieldCode = project.fieldCode && catalog.linhVuc.some((item) => item.ma === project.fieldCode) ? project.fieldCode : null;
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.projectTemplate.create({
          data: {
            code: input.ma, name: input.ten, fieldCode, description: input.moTa ?? null, sourceKind: 'TU_DU_AN',
            sourceProjectCode: project.code, version: 1, status: 'DANG_DUNG', createdById: me.userId, content: content as Prisma.InputJsonValue,
          },
        });
        await writeAudit(tx, {
          entityType: 'ProjectTemplate', entityId: created.id, action: 'LAP', projectId: null, userId: me.userId,
          after: { ma: created.code, nguon: 'TU_DU_AN', maDuAnGoc: project.code, phan: input.phan },
        });
        return created;
      });
      return {
        ...view(row, content),
        phan: input.phan,
        ghiChu: input.phan.includes('KIEM_TRA_AN_TOAN') ? SAFETY_SECTION_NOTE : null,
      };
    } catch (error) {
      conflictIfTaken(error, 'Mã dự án mẫu đã có.');
    }
  }

  @Post('du-an-mau/:id/xem-truoc')
  async preview(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'DU_AN_SUA', null);
    const row = await this.load(id);
    if (row.status === 'LUU_TRU') throw new ConflictException('Mẫu đã lưu trữ nên không tạo được dự án.');
    const input = parseInput(PreviewInput, body);
    const content = this.readContent(row);
    const { plan: _plan, ...preview } = previewTemplate(await newProjectCalendar(this.prisma), input.ngayKhoiCong, content);
    return preview;
  }

  @Post('du-an-mau/:id/tao-du-an')
  async createProject(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'DU_AN_SUA', null);
    const row = await this.load(id);
    if (row.status === 'LUU_TRU') throw new ConflictException('Mẫu đã lưu trữ nên không tạo được dự án.');
    const input = parseInput(CreateProjectInput, body);
    const content = this.readContent(row);
    if (input.chuDauTuId) {
      const partner = await this.prisma.partner.findFirst({ where: { id: input.chuDauTuId, mergedIntoId: null }, select: { id: true } });
      if (!partner) throw new BadRequestException('Đối tác không tồn tại hoặc đã hợp nhất.');
    }
    if (await this.prisma.project.findUnique({ where: { code: input.ma }, select: { id: true } })) throw new ConflictException('Mã dự án đã có.');
    try {
      return await applyTemplate(this.prisma, this.prisma.forUser(me), me.userId, row, content, {
        ma: input.ma, ten: input.ten, ngayKhoiCong: input.ngayKhoiCong, chuDauTuId: input.chuDauTuId ?? null,
      });
    } catch (error) {
      conflictIfTaken(error, 'Mã dự án đã có.');
    }
  }
}
