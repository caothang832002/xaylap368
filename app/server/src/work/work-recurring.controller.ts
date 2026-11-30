// M20-2 (docs/53 mục 3.1, 4.4): API mẫu việc định kỳ. Không xóa mẫu — tắt bằng dangBat.
// Đăng ký controller này trước WorkTasksController để `cong-viec/dinh-ky` không bị nuốt bởi `cong-viec/:id`.
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RECURRING_RULES, type RecurringRuleName } from './work-recurrence.js';

const CreateInput = z.object({
  tieuDe: z.string().trim().min(1, 'Phải ghi tiêu đề mẫu.').max(300),
  moTa: z.string().trim().max(5000).optional(),
  nguoiThucHienId: zUuid,
  duAnId: zUuid.optional(),
  donViId: zUuid.optional(),
  quyLuat: z.enum(RECURRING_RULES),
  thu: z.number().int().min(1).max(7).optional(),
  ngay: z.number().int().min(1).max(31).optional(),
  hanSauNgay: z.number().int().min(0).max(365),
  danhMuc: z.array(z.string().trim().min(1, 'Mục kiểm không được để trống.').max(500)).max(50).optional(),
  tuNgay: zDate,
  denNgay: zDate.optional(),
  dangBat: z.boolean().optional(),
});

const UpdateInput = CreateInput.partial().extend({
  moTa: z.string().trim().max(5000).nullable().optional(),
  duAnId: zUuid.nullable().optional(),
  donViId: zUuid.nullable().optional(),
  denNgay: zDate.nullable().optional(),
});

type TemplateRow = Prisma.RecurringTaskGetPayload<{ include: { tasks: true; skips: true } }>;

function dayText(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function checklistOf(value: Prisma.JsonValue): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function ruleFields(rule: RecurringRuleName, thu: number | null | undefined, ngay: number | null | undefined): { weekday: number | null; monthDay: number | null } {
  if (rule === 'HANG_TUAN') {
    if (thu == null) throw new BadRequestException('Việc hằng tuần phải chọn thứ từ 1 đến 7.');
    return { weekday: thu, monthDay: null };
  }
  if (rule === 'HANG_THANG' || rule === 'HANG_QUY') {
    if (ngay == null) throw new BadRequestException('Việc hằng tháng hoặc hằng quý phải chọn ngày từ 1 đến 31.');
    return { weekday: null, monthDay: ngay };
  }
  return { weekday: null, monthDay: null };
}

function assertRange(startsOn: Date, endsOn: Date | null): void {
  if (endsOn && dayText(endsOn) < dayText(startsOn)) throw new BadRequestException('Ngày kết thúc không được trước ngày bắt đầu.');
}

@Controller()
export class WorkRecurringController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cong-viec/dinh-ky')
  async list(@CurrentUser() me: UserContext) {
    this.requireUse(me);
    const rows = await this.prisma.recurringTask.findMany({
      where: this.visibleWhere(me),
      orderBy: [{ enabled: 'desc' }, { title: 'asc' }],
      take: 200,
      include: { _count: { select: { tasks: true, skips: true } } },
    });
    return rows.map((row) => ({ ...this.brief(row), soViecDaSinh: row._count.tasks, soKyBoQua: row._count.skips }));
  }

  @Post('cong-viec/dinh-ky')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(CreateInput, body);
    if (input.nguoiThucHienId !== me.userId && !canAnywhere(me, 'VIEC_DINH_KY_SUA')) {
      throw new ForbiddenException('Chỉ người được lập mẫu cho người khác mới giao mẫu cho người khác.');
    }
    await this.assertAssignee(input.nguoiThucHienId);
    await this.assertProject(me, input.duAnId);
    await this.assertUnit(input.donViId);
    const fields = ruleFields(input.quyLuat, input.thu, input.ngay);
    const endsOn = input.denNgay ?? null;
    assertRange(input.tuNgay, endsOn);
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.recurringTask.create({
        data: {
          title: input.tieuDe,
          description: input.moTa || null,
          assignerId: me.userId,
          assigneeId: input.nguoiThucHienId,
          projectId: input.duAnId ?? null,
          orgUnitId: input.donViId ?? null,
          rule: input.quyLuat,
          weekday: fields.weekday,
          monthDay: fields.monthDay,
          dueOffsetDays: input.hanSauNgay,
          checklist: input.danhMuc ?? [],
          startsOn: input.tuNgay,
          endsOn,
          enabled: input.dangBat ?? true,
        },
      });
      await writeAudit(tx, { entityType: 'RecurringTask', entityId: row.id, action: 'TAO', projectId: row.projectId, userId: me.userId, after: this.brief(row) });
      return row.id;
    });
    return this.detail(me, created);
  }

  @Get('cong-viec/dinh-ky/:id')
  async getOne(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireUse(me);
    return this.detail(me, id);
  }

  @Put('cong-viec/dinh-ky/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(UpdateInput, body);
    if (Object.keys(input).length === 0) throw new BadRequestException('Chưa có thông tin cần sửa.');
    const row = await this.visible(me, id);
    if (row.assignerId !== me.userId && !canAnywhere(me, 'VIEC_DINH_KY_SUA')) throw new ForbiddenException('Bạn không sửa được mẫu việc này.');
    if (input.nguoiThucHienId && input.nguoiThucHienId !== row.assigneeId && input.nguoiThucHienId !== me.userId && !canAnywhere(me, 'VIEC_DINH_KY_SUA')) {
      throw new ForbiddenException('Chỉ người được lập mẫu cho người khác mới đổi người thực hiện.');
    }
    if (input.nguoiThucHienId) await this.assertAssignee(input.nguoiThucHienId);
    if (input.duAnId) await this.assertProject(me, input.duAnId);
    if (input.donViId) await this.assertUnit(input.donViId);
    const rule = input.quyLuat ?? row.rule;
    const fields = ruleFields(rule, input.thu !== undefined ? input.thu : row.weekday, input.ngay !== undefined ? input.ngay : row.monthDay);
    const startsOn = input.tuNgay ?? row.startsOn;
    const endsOn = input.denNgay === undefined ? row.endsOn : input.denNgay;
    assertRange(startsOn, endsOn);
    const before = this.brief(row);
    await this.prisma.$transaction(async (tx) => {
      const saved = await tx.recurringTask.update({
        where: { id: row.id },
        data: {
          title: input.tieuDe ?? row.title,
          description: input.moTa === undefined ? row.description : input.moTa || null,
          assigneeId: input.nguoiThucHienId ?? row.assigneeId,
          projectId: input.duAnId === undefined ? row.projectId : input.duAnId,
          orgUnitId: input.donViId === undefined ? row.orgUnitId : input.donViId,
          rule,
          weekday: fields.weekday,
          monthDay: fields.monthDay,
          dueOffsetDays: input.hanSauNgay ?? row.dueOffsetDays,
          checklist: input.danhMuc ?? checklistOf(row.checklist),
          startsOn,
          endsOn,
          enabled: input.dangBat ?? row.enabled,
        },
      });
      await writeAudit(tx, { entityType: 'RecurringTask', entityId: row.id, action: 'SUA', projectId: saved.projectId, userId: me.userId, before, after: this.brief(saved) });
    });
    return this.detail(me, id);
  }

  private brief(row: { id: string; title: string; description: string | null; assignerId: string; assigneeId: string; projectId: string | null; orgUnitId: string | null; rule: string; weekday: number | null; monthDay: number | null; dueOffsetDays: number; checklist: Prisma.JsonValue; startsOn: Date; endsOn: Date | null; enabled: boolean }) {
    return {
      id: row.id,
      tieuDe: row.title,
      moTa: row.description,
      nguoiGiaoId: row.assignerId,
      nguoiThucHienId: row.assigneeId,
      duAnId: row.projectId,
      donViId: row.orgUnitId,
      quyLuat: row.rule,
      thu: row.weekday,
      ngay: row.monthDay,
      hanSauNgay: row.dueOffsetDays,
      danhMuc: checklistOf(row.checklist),
      tuNgay: dayText(row.startsOn),
      denNgay: row.endsOn ? dayText(row.endsOn) : null,
      dangBat: row.enabled,
    };
  }

  private async detail(me: UserContext, id: string) {
    const row = await this.visible(me, id);
    return {
      ...this.brief(row),
      viecDaSinh: [...row.tasks].sort((a, b) => (a.occurrenceOn?.getTime() ?? 0) - (b.occurrenceOn?.getTime() ?? 0)).map((task) => ({
        id: task.id,
        so: task.number,
        tieuDe: task.title,
        trangThai: task.status,
        ngaySinh: task.occurrenceOn ? dayText(task.occurrenceOn) : null,
        han: task.effectiveDueAt,
      })),
      kyBoQua: [...row.skips].sort((a, b) => a.occurrenceOn.getTime() - b.occurrenceOn.getTime()).map((skip) => ({ ngay: dayText(skip.occurrenceOn), lyDo: skip.reason })),
    };
  }

  private visibleWhere(me: UserContext): Prisma.RecurringTaskWhereInput {
    if (can(me, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null) || canAnywhere(me, 'VIEC_DINH_KY_SUA')) return {};
    return { OR: [{ assignerId: me.userId }, { assigneeId: me.userId }] };
  }

  private async visible(me: UserContext, id: string): Promise<TemplateRow> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy mẫu việc định kỳ.');
    const row = await this.prisma.recurringTask.findUnique({ where: { id }, include: { tasks: true, skips: true } });
    if (!row) throw new NotFoundException('Không tìm thấy mẫu việc định kỳ.');
    const allowed = row.assignerId === me.userId || row.assigneeId === me.userId || can(me, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null) || canAnywhere(me, 'VIEC_DINH_KY_SUA');
    if (!allowed) throw new NotFoundException('Không tìm thấy mẫu việc định kỳ.');
    return row;
  }

  private requireUse(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    if (!canAnywhere(me, 'GIAO_VIEC')) throw new ForbiddenException('Bạn không có quyền giao việc.');
  }

  private async assertAssignee(id: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { active: true, external: true } });
    if (!user || !user.active || user.external) throw new BadRequestException('Người thực hiện phải là người dùng nội bộ đang dùng được.');
  }

  private async assertProject(me: UserContext, projectId: string | null | undefined): Promise<void> {
    if (!projectId) return;
    const project = await this.prisma.forUser(me).project.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async assertUnit(unitId: string | null | undefined): Promise<void> {
    if (!unitId) return;
    const unit = await this.prisma.orgUnit.findUnique({ where: { id: unitId }, select: { id: true } });
    if (!unit) throw new BadRequestException('Không tìm thấy đơn vị.');
  }
}
