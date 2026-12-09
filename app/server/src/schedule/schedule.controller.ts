// M12-1 (docs/48 mục 3.1, 5): tiến độ thi công — bản tiến độ, công việc dạng cây, dòng khối lượng, phụ thuộc, lịch làm việc.
// - Quản trị nội bộ; không có quy tắc pháp lý nào ở đây (mốc hợp đồng và PL-27 do M11 giữ, tiến độ chỉ gắn vào).
// - Lập và sửa tay: quyền TIEN_DO_SUA (chỉ huy trưởng, giám đốc dự án). Đặt bản đang dùng, lưu trữ, ngày nghỉ riêng của dự án:
//   TIEN_DO_DUYET (giám đốc dự án). Lịch làm việc chung: CHI_PHI_CAU_HINH toàn công ty (quản trị) — đúng bảng quyền docs/48 mục 5.
// - Xem tiến độ: ai xem được dự án (DU_AN_XEM, qua lớp lọc phạm vi). API này không trả số tiền nào.
// - Mỗi dự án tối đa một bản DANG_DUNG cho mỗi hợp đồng: đặt bản mới thì bản đang dùng cũ chuyển sang lưu trữ.
// - Không tự dời lịch theo phụ thuộc (docs/48 mục 2): chỉ chặn vòng lặp, còn vi phạm ngày thì cảnh báo ở phần xem.
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zRateBp, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { today } from '../contracts/versioning.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  createsCycle, defaultProgressMode, DEPENDENCY_KINDS, descendantIds, HolidayList, PROGRESS_MODES, progressModeAllowed, SCHEDULE_SETTING_KEY, ScheduleConfigInput,
} from './schedule-calc.js';
import { dateChangeWarnings } from './schedule-changes.js';
import { offerSuccessorShift, type ShiftOffer } from './schedule-shift.js';
import { currentBoq, normalizeTree, projectCalendar, scheduleConfig, scheduleOr404, scheduleTaskOr404, scheduleView } from './schedule-queries.js';

const zName = (message: string) => z.string().trim().min(1, message).max(300);
const ScheduleInput = z.object({ ten: zName('Phải ghi tên bản tiến độ.'), hopDongId: zUuid.nullable().optional() });
const RenameInput = z.object({ ten: zName('Phải ghi tên bản tiến độ.') });

const TaskInput = z.object({
  ten: zName('Phải ghi tên công việc.'),
  /** Mã WBS hiển thị; bỏ trống thì hiện số thứ tự theo cây. */
  ma: z.string().trim().max(60).nullable().optional(),
  chaId: zUuid.nullable().optional(),
  thuTu: z.number().int().min(0).max(1_000_000).optional(),
  /** Việc tóm tắt không khai: việc có việc con tự thành việc tóm tắt. */
  loai: z.enum(['CONG_VIEC', 'MOC']).optional(),
  batDau: zDate,
  /** Mốc: không cần gửi (bằng ngày bắt đầu). */
  ketThuc: zDate.optional(),
  hangMucId: zUuid.nullable().optional(),
  gang: z.boolean().optional(),
  maNgoai: z.string().trim().max(60).nullable().optional(),
  cachTinh: z.enum(PROGRESS_MODES).optional(),
  batDauThucTe: zDate.nullable().optional(),
  ketThucThucTe: zDate.nullable().optional(),
  mocHopDongId: zUuid.nullable().optional(),
  /** M12-10: lý do đổi ngày kế hoạch khi sửa bằng form (ghi vào lịch sử chỉnh). */
  lyDo: z.string().trim().max(1000).optional(),
});
type TaskInputValue = z.infer<typeof TaskInput>;

const zPositiveQuantity = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const q = parseQuantity(String(value));
  if (q === null || q <= 0n) {
    ctx.addIssue({ code: 'custom', message: 'Khối lượng kế hoạch phải là số lớn hơn 0 (tối đa 4 chữ số lẻ).' });
    return z.NEVER;
  }
  return q;
});
const QuantitiesInput = z.object({ dong: z.array(z.object({ dongBoqKey: zUuid, khoiLuong: zPositiveQuantity.optional() })).max(200) });
const DependencyInput = z.object({ viecTruocId: zUuid, viecSauId: zUuid, kieu: z.enum(DEPENDENCY_KINDS).optional(), doTre: z.number().int().min(-3650).max(3650).optional() });
const DependencyUpdateInput = z.object({ kieu: z.enum(DEPENDENCY_KINDS), doTre: z.number().int().min(-3650).max(3650) });
const ManualPercentInput = z.object({ tyLePhanVan: zRateBp, ngay: zDate.optional(), ghiChu: z.string().trim().max(500).nullable().optional() });
const ProjectHolidaysInput = z.object({ ngayNghi: HolidayList.nullable() });

type Schedule = Awaited<ReturnType<typeof scheduleOr404>>;
type Task = Awaited<ReturnType<typeof scheduleTaskOr404>>;

/** Bản tiến độ đã lưu trữ chỉ để xem. */
export function assertScheduleEditable(schedule: { status: string }): void {
  if (schedule.status === 'LUU_TRU') throw new ConflictException('Bản tiến độ đã lưu trữ nên không sửa được.');
}

@Controller()
export class ScheduleController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Lịch làm việc (cấu hình)

  @Get('cau-hinh-tien-do')
  async getConfig() {
    return scheduleConfig(this.prisma);
  }

  /** Lịch làm việc chung và ngưỡng cảnh báo: cấu hình của 368, cần quyền CHI_PHI_CAU_HINH toàn công ty (docs/48 mục 5). */
  @Put('cau-hinh-tien-do')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'CHI_PHI_CAU_HINH', null);
    const before = await scheduleConfig(this.prisma);
    const parsed = parseInput(ScheduleConfigInput, body);
    const value = { ...parsed, keHoachKy: parsed.keHoachKy ?? before.keHoachKy, cotMacDinh: parsed.cotMacDinh ?? before.cotMacDinh, keoTha: parsed.keoTha ?? before.keoTha };
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: SCHEDULE_SETTING_KEY }, create: { key: SCHEDULE_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: SCHEDULE_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  @Get('du-an/:projectId/tien-do/lich')
  async getCalendar(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    return (await projectCalendar(this.prisma, scoped, projectId)).view;
  }

  /** Ngày nghỉ riêng của dự án thay cho danh sách chung; gửi `null` để quay về danh sách chung. */
  @Put('du-an/:projectId/tien-do/ngay-nghi')
  async putProjectHolidays(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'TIEN_DO_DUYET', projectId);
    const { ngayNghi } = parseInput(ProjectHolidaysInput, body);
    const before = await scoped.scheduleSetting.findUnique({ where: { projectId } });
    await scoped.$transaction(async (tx) => {
      if (ngayNghi === null) await tx.scheduleSetting.deleteMany({ where: { projectId } });
      else await tx.scheduleSetting.upsert({ where: { projectId }, create: { projectId, holidays: ngayNghi, updatedById: me.userId }, update: { holidays: ngayNghi, updatedById: me.userId } });
      await writeAudit(tx, { entityType: 'ScheduleSetting', entityId: projectId, action: 'SUA_NGAY_NGHI', projectId, userId: me.userId, before: { ngayNghi: before?.holidays ?? null }, after: { ngayNghi } });
    });
    return (await projectCalendar(this.prisma, scoped, projectId)).view;
  }

  // ---------------------------------------------------------------- Bản tiến độ

  @Get('du-an/:projectId/tien-do')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const rows = await scoped.schedule.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } });
    const ids = rows.map((r) => r.id);
    const [tasks, baselines, contracts] = await Promise.all([
      ids.length ? scoped.scheduleTask.findMany({ where: { scheduleId: { in: ids } }, select: { scheduleId: true, plannedStart: true, plannedEnd: true } }) : [],
      ids.length ? scoped.scheduleBaseline.findMany({ where: { scheduleId: { in: ids } }, select: { id: true, scheduleId: true, seq: true, name: true, status: true }, orderBy: { seq: 'asc' } }) : [],
      scoped.contract.findMany({ where: { id: { in: rows.map((r) => r.contractId).filter((id): id is string => id !== null) } }, select: { id: true, number: true } }),
    ]);
    const numbers = new Map(contracts.map((c) => [c.id, c.number]));
    return rows.map((r) => {
      const own = tasks.filter((t) => t.scheduleId === r.id);
      const approved = baselines.filter((b) => b.scheduleId === r.id && b.status === 'DA_DUYET').at(-1);
      return {
        id: r.id, ten: r.name, trangThai: r.status, hopDongId: r.contractId, soHopDong: r.contractId ? (numbers.get(r.contractId) ?? null) : null, soCongViec: own.length,
        batDau: own.length ? new Date(Math.min(...own.map((t) => t.plannedStart.getTime()))) : null, ketThuc: own.length ? new Date(Math.max(...own.map((t) => t.plannedEnd.getTime()))) : null,
        soBaseline: baselines.filter((b) => b.scheduleId === r.id).length, baselineDaDuyetMoiNhat: approved ? { id: approved.id, so: approved.seq, ten: approved.name } : null, lapLuc: r.createdAt,
      };
    });
  }

  @Post('du-an/:projectId/tien-do')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'TIEN_DO_SUA', projectId);
    const input = parseInput(ScheduleInput, body);
    if (input.hopDongId) {
      const contract = await getContractOr404(scoped, input.hopDongId);
      if (contract.projectId !== projectId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    }
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.schedule.create({ data: { projectId, contractId: input.hopDongId ?? null, name: input.ten, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'Schedule', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: row });
      return row;
    });
    return scheduleView(this.prisma, scoped, created);
  }

  @Get('tien-do/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    return scheduleView(this.prisma, scoped, await scheduleOr404(scoped, id));
  }

  @Put('tien-do/:id')
  async rename(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await scheduleOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', before.projectId);
    assertScheduleEditable(before);
    const { ten } = parseInput(RenameInput, body);
    const after = await scoped.$transaction(async (tx) => {
      const row = await tx.schedule.update({ where: { id }, data: { name: ten } });
      await writeAudit(tx, { entityType: 'Schedule', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before: { ten: before.name }, after: { ten } });
      return row;
    });
    return scheduleView(this.prisma, scoped, after);
  }

  /** Đặt làm bản đang dùng. Bản đang dùng cũ của cùng dự án, cùng hợp đồng chuyển sang lưu trữ (mỗi hợp đồng tối đa một bản đang dùng). */
  @Post('tien-do/:id/dat-dang-dung')
  async activate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await scheduleOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_DUYET', before.projectId);
    if (before.status === 'DANG_DUNG') throw new ConflictException('Bản tiến độ này đang là bản đang dùng.');
    if (!(await scoped.scheduleTask.count({ where: { scheduleId: id } }))) throw new ConflictException('Bản tiến độ chưa có công việc nào nên chưa đặt làm bản đang dùng được.');
    const after = await scoped.$transaction(async (tx) => {
      const previous = await tx.schedule.findMany({ where: { projectId: before.projectId, contractId: before.contractId, status: 'DANG_DUNG', id: { not: id } }, select: { id: true } });
      for (const p of previous) {
        await tx.schedule.update({ where: { id: p.id }, data: { status: 'LUU_TRU' } });
        await writeAudit(tx, { entityType: 'Schedule', entityId: p.id, action: 'LUU_TRU', projectId: before.projectId, userId: me.userId, before: { trangThai: 'DANG_DUNG' }, after: { trangThai: 'LUU_TRU', thayBoi: id } });
      }
      const row = await tx.schedule.update({ where: { id }, data: { status: 'DANG_DUNG', activatedById: me.userId, activatedAt: new Date() } });
      await writeAudit(tx, { entityType: 'Schedule', entityId: id, action: 'DAT_DANG_DUNG', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'DANG_DUNG' } });
      return row;
    });
    return scheduleView(this.prisma, scoped, after);
  }

  @Post('tien-do/:id/luu-tru')
  async archive(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await scheduleOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_DUYET', before.projectId);
    if (before.status === 'LUU_TRU') throw new ConflictException('Bản tiến độ đã lưu trữ rồi.');
    const after = await scoped.$transaction(async (tx) => {
      const row = await tx.schedule.update({ where: { id }, data: { status: 'LUU_TRU' } });
      await writeAudit(tx, { entityType: 'Schedule', entityId: id, action: 'LUU_TRU', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'LUU_TRU' } });
      return row;
    });
    return scheduleView(this.prisma, scoped, after);
  }

  /** Xóa bản lập nhầm: chỉ khi còn nháp và chưa có baseline đã duyệt. */
  @Delete('tien-do/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await scheduleOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ xóa được bản tiến độ còn nháp; bản đã dùng thì lưu trữ.');
    if (await scoped.scheduleBaseline.count({ where: { scheduleId: id, status: 'DA_DUYET' } })) throw new ConflictException('Bản tiến độ đã có baseline được duyệt nên không xóa được.');
    await scoped.$transaction(async (tx) => {
      // Xóa phụ thuộc trước, rồi công việc (quan hệ cha – con của công việc không tự xóa dây chuyền).
      await tx.scheduleDependency.deleteMany({ where: { scheduleId: id } });
      await tx.scheduleTask.updateMany({ where: { scheduleId: id }, data: { parentId: null } });
      await tx.schedule.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'Schedule', entityId: id, action: 'XOA', projectId: before.projectId, userId: me.userId, before });
    });
    return { daXoa: true };
  }

  // ---------------------------------------------------------------- Công việc

  @Post('tien-do/:id/cong-viec')
  async createTask(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    const input = parseInput(TaskInput, body);
    const data = await this.taskData(scoped, schedule, input, null);
    const created = await scoped.$transaction(async (tx) => {
      const sortOrder = input.thuTu ?? (await tx.scheduleTask.count({ where: { scheduleId: schedule.id, parentId: data.parentId } }));
      const row = await tx.scheduleTask.create({ data: { ...data, projectId: schedule.projectId, scheduleId: schedule.id, sortOrder, createdById: me.userId } });
      await normalizeTree(tx, schedule.id);
      await writeAudit(tx, { entityType: 'ScheduleTask', entityId: row.id, action: 'LAP', projectId: schedule.projectId, userId: me.userId, after: row });
      return row;
    });
    return this.taskView(scoped, schedule, created.id);
  }

  @Put('cong-viec-tien-do/:taskId')
  async updateTask(@CurrentUser() me: UserContext, @Param('taskId') taskId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await scheduleTaskOr404(scoped, taskId);
    const schedule = await scheduleOr404(scoped, before.scheduleId);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    const input = parseInput(TaskInput, body);
    const data = await this.taskData(scoped, schedule, input, before);
    // M12-10 (docs/58 mục A.3): đổi ngày kế hoạch bằng form ghi một dòng lịch sử chỉnh kèm cảnh báo lúc lưu.
    // M12-11 (docs/58 mục A.3, A.4.3): màn hình đã có ô lý do, nên bản ĐANG_DUNG phải có lý do khi đổi ngày bằng form (cùng cấu hình
    // `tienDo.keoTha.buocLyDoKhiDangDung` với kéo thả). Bản nháp không bắt buộc.
    const datesChanged = data.kind !== 'TOM_TAT' && (data.plannedStart.getTime() !== before.plannedStart.getTime() || data.plannedEnd.getTime() !== before.plannedEnd.getTime());
    const project = datesChanged ? await projectCalendar(this.prisma, scoped, schedule.projectId) : null;
    if (project && schedule.status === 'DANG_DUNG' && project.config.keoTha.buocLyDoKhiDangDung && !input.lyDo) {
      throw new BadRequestException('Bản tiến độ đang dùng: phải ghi lý do khi đổi ngày kế hoạch.');
    }
    const warnings = project ? await dateChangeWarnings(scoped, project.calendar, schedule, { id: before.id, name: data.name, kind: data.kind, milestoneId: data.milestoneId }, data.plannedStart, data.plannedEnd, today()) : [];
    let deXuatDich: ShiftOffer | null = null;
    await scoped.$transaction(async (tx) => {
      const after = await tx.scheduleTask.update({ where: { id: taskId }, data: { ...data, sortOrder: input.thuTu ?? before.sortOrder } });
      await normalizeTree(tx, schedule.id);
      if (datesChanged) {
        await tx.scheduleTaskChange.create({
          data: {
            projectId: schedule.projectId, scheduleId: schedule.id, taskKey: before.taskKey, taskName: data.name, kind: 'SUA_FORM', startBefore: before.plannedStart, endBefore: before.plannedEnd,
            startAfter: data.plannedStart, endAfter: data.plannedEnd, reason: input.lyDo || null, warnings: warnings as unknown as object[], changedById: me.userId,
          },
        });
        // Không tự dời việc sau. Nếu phụ thuộc buộc việc sau phải muộn hơn thì lập đề xuất chờ duyệt (PL-27).
        if (project) {
          deXuatDich = await offerSuccessorShift(tx, project.calendar, schedule, {
            id: before.id, taskKey: before.taskKey, name: data.name, milestoneId: data.milestoneId ?? null,
            startBefore: before.plannedStart, endBefore: before.plannedEnd, startAfter: data.plannedStart, endAfter: data.plannedEnd,
          }, me.userId);
        }
      }
      await writeAudit(tx, { entityType: 'ScheduleTask', entityId: taskId, action: 'SUA', projectId: schedule.projectId, userId: me.userId, before, after });
    });
    // M12-11: trả kèm cảnh báo lúc lưu (phụ thuộc, trễ mốc, ngoài thời hạn) để form báo lại — chỉ báo, không chặn.
    return { ...(await this.taskView(scoped, schedule, taskId)), canhBaoDoiNgay: warnings, deXuatDich };
  }

  /** Xóa công việc chưa có việc con. Phụ thuộc, dòng khối lượng của việc bị xóa theo; baseline đã chụp giữ nguyên. */
  @Delete('cong-viec-tien-do/:taskId')
  async removeTask(@CurrentUser() me: UserContext, @Param('taskId') taskId: string) {
    const scoped = this.prisma.forUser(me);
    const before = await scheduleTaskOr404(scoped, taskId);
    const schedule = await scheduleOr404(scoped, before.scheduleId);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    if (await scoped.scheduleTask.count({ where: { parentId: taskId } })) throw new ConflictException('Công việc còn việc con nên chưa xóa được.');
    await scoped.$transaction(async (tx) => {
      await tx.scheduleTask.delete({ where: { id: taskId } });
      await normalizeTree(tx, schedule.id);
      await writeAudit(tx, { entityType: 'ScheduleTask', entityId: taskId, action: 'XOA', projectId: schedule.projectId, userId: me.userId, before });
    });
    return { daXoa: true };
  }

  /**
   * Ghi lại toàn bộ dòng khối lượng của một công việc (dòng BOQ của hợp đồng gắn với bản tiến độ). Không gửi khối lượng thì
   * lấy khối lượng BOQ hiện hành, với điều kiện dòng BOQ đó chưa gắn công việc nào khác của bản tiến độ (docs/48 mục 3.1).
   */
  @Put('cong-viec-tien-do/:taskId/khoi-luong')
  async putQuantities(@CurrentUser() me: UserContext, @Param('taskId') taskId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const task = await scheduleTaskOr404(scoped, taskId);
    const schedule = await scheduleOr404(scoped, task.scheduleId);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    const { dong } = parseInput(QuantitiesInput, body);
    if (task.kind !== 'CONG_VIEC' && dong.length) throw new ConflictException(task.kind === 'MOC' ? 'Mốc không có khối lượng.' : 'Việc tóm tắt không gắn dòng khối lượng; hãy gắn ở các việc con.');
    if (dong.length && !schedule.contractId) throw new ConflictException('Bản tiến độ chưa gắn hợp đồng nên chưa gắn được dòng BOQ.');
    const boq = schedule.contractId && dong.length ? await currentBoq(scoped, schedule.contractId) : new Map();
    const others = dong.length ? new Set((await scoped.scheduleTaskQuantity.findMany({ where: { boqLineKey: { in: dong.map((d) => d.dongBoqKey) }, task: { scheduleId: schedule.id, id: { not: taskId } } }, select: { boqLineKey: true } })).map((q) => q.boqLineKey)) : new Set<string>();
    const problems: string[] = [];
    const seen = new Set<string>();
    const lines = dong.map((d, i) => {
      const line = boq.get(d.dongBoqKey) as { quantity: bigint } | undefined;
      if (seen.has(d.dongBoqKey)) problems.push(`Dòng ${i + 1}: dòng BOQ bị lặp.`);
      seen.add(d.dongBoqKey);
      if (!line) problems.push(`Dòng ${i + 1}: dòng BOQ không thuộc phiên bản hiện hành của hợp đồng gắn với bản tiến độ.`);
      else if (d.khoiLuong === undefined && others.has(d.dongBoqKey)) problems.push(`Dòng ${i + 1}: dòng BOQ đã gắn công việc khác nên phải ghi khối lượng kế hoạch của công việc này.`);
      else if (d.khoiLuong === undefined && line.quantity <= 0n) problems.push(`Dòng ${i + 1}: khối lượng BOQ bằng 0 nên phải ghi khối lượng kế hoạch.`);
      return { boqLineKey: d.dongBoqKey, quantity: d.khoiLuong ?? line?.quantity ?? 0n };
    });
    if (problems.length) throw new BadRequestException({ message: 'Dòng khối lượng chưa hợp lệ.', chiTiet: problems });
    await scoped.$transaction(async (tx) => {
      const old = await tx.scheduleTaskQuantity.findMany({ where: { taskId } });
      await tx.scheduleTaskQuantity.deleteMany({ where: { taskId } });
      for (const l of lines) await tx.scheduleTaskQuantity.create({ data: { projectId: schedule.projectId, taskId, boqLineKey: l.boqLineKey, plannedQuantity: formatQuantity(l.quantity) } });
      await writeAudit(tx, {
        entityType: 'ScheduleTask', entityId: taskId, action: 'GHI_KHOI_LUONG', projectId: schedule.projectId, userId: me.userId,
        before: { dong: old.map((o) => ({ dongBoqKey: o.boqLineKey, khoiLuong: o.plannedQuantity })) }, after: { dong: lines.map((l) => ({ dongBoqKey: l.boqLineKey, khoiLuong: formatQuantity(l.quantity) })) },
      });
    });
    return this.taskView(scoped, schedule, taskId);
  }

  /** Ghi % thực tế bằng tay (docs/48 mục 4.2), kèm ngày ghi; mỗi lần ghi lưu một dòng lịch sử. Chỉ cho việc có cách lấy % là nhập tay. */
  @Post('cong-viec-tien-do/:taskId/phan-tram-tay')
  async recordManualPercent(@CurrentUser() me: UserContext, @Param('taskId') taskId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const task = await scheduleTaskOr404(scoped, taskId);
    const schedule = await scheduleOr404(scoped, task.scheduleId);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    const input = parseInput(ManualPercentInput, body);
    if (task.progressMode !== 'NHAP_TAY') throw new ConflictException('Công việc này không lấy % theo cách nhập tay. Hãy đổi cách lấy % thực tế của công việc trước.');
    const date = input.ngay ?? today();
    if (date > today()) throw new BadRequestException('Ngày ghi không được sau hôm nay.');
    await scoped.$transaction(async (tx) => {
      await tx.scheduleTaskManualProgress.create({ data: { projectId: schedule.projectId, taskId, percentBp: input.tyLePhanVan, recordedDate: date, note: input.ghiChu || null, recordedById: me.userId } });
      await tx.scheduleTask.update({ where: { id: taskId }, data: { manualPercentBp: input.tyLePhanVan, manualPercentDate: date } });
      await writeAudit(tx, { entityType: 'ScheduleTask', entityId: taskId, action: 'GHI_PHAN_TRAM_TAY', projectId: schedule.projectId, userId: me.userId, before: { tyLePhanVan: task.manualPercentBp, ngay: task.manualPercentDate }, after: { tyLePhanVan: input.tyLePhanVan, ngay: date } });
    });
    return this.taskView(scoped, schedule, taskId);
  }

  @Get('cong-viec-tien-do/:taskId/phan-tram-tay')
  async manualPercentHistory(@CurrentUser() me: UserContext, @Param('taskId') taskId: string) {
    const scoped = this.prisma.forUser(me);
    const task = await scheduleTaskOr404(scoped, taskId);
    const rows = await scoped.scheduleTaskManualProgress.findMany({ where: { taskId: task.id }, orderBy: { createdAt: 'desc' } });
    return rows.map((r) => ({ id: r.id, tyLePhanVan: r.percentBp, ngay: r.recordedDate, ghiChu: r.note, nguoiGhiId: r.recordedById, ghiLuc: r.createdAt }));
  }

  // ---------------------------------------------------------------- Phụ thuộc

  @Post('tien-do/:id/phu-thuoc')
  async createDependency(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    const input = parseInput(DependencyInput, body);
    if (input.viecTruocId === input.viecSauId) throw new BadRequestException('Một công việc không thể phụ thuộc vào chính nó.');
    const tasks = await scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id }, select: { id: true, parentId: true, sortOrder: true } });
    const ids = new Set(tasks.map((t) => t.id));
    if (!ids.has(input.viecTruocId) || !ids.has(input.viecSauId)) throw new BadRequestException('Việc trước và việc sau phải cùng thuộc bản tiến độ này.');
    if (descendantIds(tasks, input.viecTruocId).has(input.viecSauId) || descendantIds(tasks, input.viecSauId).has(input.viecTruocId)) throw new BadRequestException('Không đặt phụ thuộc giữa việc tóm tắt và việc con của chính nó.');
    const existing = await scoped.scheduleDependency.findMany({ where: { scheduleId: schedule.id }, select: { predecessorId: true, successorId: true } });
    if (existing.some((d) => d.predecessorId === input.viecTruocId && d.successorId === input.viecSauId)) throw new ConflictException('Hai công việc này đã có phụ thuộc; hãy sửa phụ thuộc đang có.');
    if (createsCycle(existing, input.viecTruocId, input.viecSauId)) throw new ConflictException('Phụ thuộc này tạo thành vòng lặp (việc sau đang đứng trước việc trước).');
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.scheduleDependency.create({ data: { projectId: schedule.projectId, scheduleId: schedule.id, predecessorId: input.viecTruocId, successorId: input.viecSauId, kind: input.kieu ?? 'FS', lagDays: input.doTre ?? 0 } });
      await writeAudit(tx, { entityType: 'ScheduleDependency', entityId: row.id, action: 'LAP', projectId: schedule.projectId, userId: me.userId, after: row });
      return row;
    });
    return (await scheduleView(this.prisma, scoped, schedule)).phuThuoc.find((d) => d.id === created.id);
  }

  @Put('phu-thuoc-tien-do/:id')
  async updateDependency(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.dependencyOr404(scoped, id);
    const schedule = await scheduleOr404(scoped, before.scheduleId);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    const input = parseInput(DependencyUpdateInput, body);
    await scoped.$transaction(async (tx) => {
      const after = await tx.scheduleDependency.update({ where: { id }, data: { kind: input.kieu, lagDays: input.doTre } });
      await writeAudit(tx, { entityType: 'ScheduleDependency', entityId: id, action: 'SUA', projectId: schedule.projectId, userId: me.userId, before, after });
    });
    return (await scheduleView(this.prisma, scoped, schedule)).phuThuoc.find((d) => d.id === id);
  }

  @Delete('phu-thuoc-tien-do/:id')
  async removeDependency(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.dependencyOr404(scoped, id);
    const schedule = await scheduleOr404(scoped, before.scheduleId);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    await scoped.$transaction(async (tx) => {
      await tx.scheduleDependency.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'ScheduleDependency', entityId: id, action: 'XOA', projectId: schedule.projectId, userId: me.userId, before });
    });
    return { daXoa: true };
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async dependencyOr404(scoped: ScopedPrisma, id: string) {
    const row = zUuid.safeParse(id).success ? await scoped.scheduleDependency.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy phụ thuộc.');
    return row;
  }

  private async taskView(scoped: ScopedPrisma, schedule: Schedule, taskId: string) {
    const view = await scheduleView(this.prisma, scoped, schedule);
    return { ...view.congViec.find((t) => t.id === taskId)!, canhBao: view.canhBao };
  }

  /** Kiểm và dựng dữ liệu ghi của một công việc (lập mới khi `before` = null). Lỗi gom lại báo một lần, bằng tiếng Việt. */
  private async taskData(scoped: ScopedPrisma, schedule: Schedule, input: TaskInputValue, before: Task | null) {
    const problems: string[] = [];
    const tasks = await scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id }, select: { id: true, parentId: true, sortOrder: true, kind: true } });
    const hasChildren = before ? tasks.some((t) => t.parentId === before.id) : false;
    const parentId = input.chaId === undefined ? (before?.parentId ?? null) : input.chaId;
    if (parentId) {
      const parent = tasks.find((t) => t.id === parentId);
      if (!parent) problems.push('Không tìm thấy việc cha trong bản tiến độ này.');
      else if (before && (parentId === before.id || descendantIds(tasks, before.id).has(parentId))) problems.push('Không chuyển công việc vào chính nó hoặc vào việc con của nó.');
      else if (parent.kind === 'MOC') problems.push('Mốc không có việc con.');
      else if (parent.kind === 'CONG_VIEC' && (await scoped.scheduleTaskQuantity.count({ where: { taskId: parentId } }))) problems.push('Việc cha đang gắn dòng khối lượng; hãy bỏ dòng khối lượng của việc cha trước khi thêm việc con.');
    }
    const kind = hasChildren ? 'TOM_TAT' : (input.loai ?? (before && before.kind !== 'TOM_TAT' ? before.kind : 'CONG_VIEC'));
    if (hasChildren && input.loai === 'MOC') problems.push('Việc đang có việc con nên không đổi thành mốc được.');
    const plannedStart = input.batDau;
    const plannedEnd = kind === 'MOC' ? input.batDau : (input.ketThuc ?? null);
    if (kind !== 'MOC' && !plannedEnd) problems.push('Phải ghi ngày kết thúc kế hoạch.');
    if (plannedEnd && plannedEnd < plannedStart) problems.push('Ngày kết thúc kế hoạch không được trước ngày bắt đầu.');
    if (kind === 'MOC' && before && (await scoped.scheduleTaskQuantity.count({ where: { taskId: before.id } }))) problems.push('Công việc đang gắn dòng khối lượng nên không đổi thành mốc được.');

    const mode = input.cachTinh ?? (before && progressModeAllowed(kind, before.progressMode) ? before.progressMode : defaultProgressMode(kind));
    if (!progressModeAllowed(kind, mode)) problems.push(kind === 'TOM_TAT' ? 'Việc tóm tắt chỉ lấy % theo việc con hoặc nhập tay.' : kind === 'MOC' ? 'Mốc chỉ ghi % bằng tay.' : 'Công việc không có việc con chỉ lấy % theo khối lượng hoặc nhập tay.');

    const actualStart = input.batDauThucTe === undefined ? (before?.actualStart ?? null) : input.batDauThucTe;
    const actualEnd = input.ketThucThucTe === undefined ? (before?.actualEnd ?? null) : input.ketThucThucTe;
    if (actualEnd && !actualStart) problems.push('Có ngày kết thúc thực tế thì phải có ngày bắt đầu thực tế.');
    if (actualStart && actualEnd && actualEnd < actualStart) problems.push('Ngày kết thúc thực tế không được trước ngày bắt đầu thực tế.');
    if ((actualStart && actualStart > today()) || (actualEnd && actualEnd > today())) problems.push('Ngày thực tế không được sau hôm nay.');

    const wbsNodeId = input.hangMucId === undefined ? (before?.wbsNodeId ?? null) : input.hangMucId;
    if (wbsNodeId && !(await scoped.wbsNode.findFirst({ where: { id: wbsNodeId, projectId: schedule.projectId }, select: { id: true } }))) problems.push('Không tìm thấy hạng mục trong dự án.');
    const milestoneId = input.mocHopDongId === undefined ? (before?.milestoneId ?? null) : input.mocHopDongId;
    if (milestoneId) {
      // Mốc hợp đồng là của M11 (nguồn duy nhất của mốc); tiến độ chỉ gắn vào. Bản tiến độ đã gắn hợp đồng thì mốc phải của hợp đồng đó.
      const milestone = await scoped.contractMilestone.findFirst({ where: { id: milestoneId, projectId: schedule.projectId }, select: { contractId: true } });
      if (!milestone) problems.push('Không tìm thấy mốc hợp đồng trong dự án.');
      else if (schedule.contractId && milestone.contractId !== schedule.contractId) problems.push('Mốc hợp đồng không thuộc hợp đồng gắn với bản tiến độ.');
    }
    if (problems.length) throw new BadRequestException({ message: 'Công việc chưa hợp lệ.', chiTiet: problems });
    return {
      name: input.ten, wbsCode: input.ma === undefined ? (before?.wbsCode ?? null) : input.ma || null, parentId, kind, plannedStart, plannedEnd: plannedEnd!, wbsNodeId,
      critical: input.gang ?? before?.critical ?? false, externalUid: input.maNgoai === undefined ? (before?.externalUid ?? null) : input.maNgoai || null, progressMode: mode, actualStart, actualEnd, milestoneId,
    } as const;
  }
}
