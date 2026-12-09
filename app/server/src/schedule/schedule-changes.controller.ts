// M12-10 (docs/58 mục A.3, A.4.3, A.5; kiểm thử A.7 số 5): kéo thả thanh Gantt qua API, lịch sử chỉnh ngày kế hoạch, tùy chỉnh cột.
// - Kéo thả: chỉ việc CONG_VIEC, MOC (việc tóm tắt tính từ việc con); quyền TIEN_DO_SUA; bản LUU_TRU không kéo được; cấu hình
//   `tienDo.keoTha.bat` tắt thì không kéo được. Ngày thả làm tròn về ngày làm việc gần nhất. `xemTruoc: true` chỉ trả hộp xác nhận
//   (ngày cũ – mới, thời lượng mới, cảnh báo) mà không ghi gì. Lưu: bản đang dùng phải có lý do (cấu hình, mặc định bắt buộc).
// - KHÔNG dời việc khác, KHÔNG đổi baseline: chỉ ghi ngày của đúng công việc đó (việc tóm tắt cha tự lấy lại ngày theo con như M12-1).
// - Tùy chỉnh cột (`UserTablePreference`, mã `bang:<mã bảng>`): mỗi người một danh sách cột hiện và thứ tự; mất hoặc hỏng thì về
//   mặc định của cấu hình. Chỉ nhận mã bảng đã khai báo và mã cột của bảng đó.
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { nearestWorkday, SCHEDULE_COLUMNS, SCHEDULE_TABLE_CODE, taskDuration } from './schedule-calc.js';
import { changeView, dateChangeWarnings } from './schedule-changes.js';
import { offerSuccessorShift, type ShiftOffer } from './schedule-shift.js';
import { normalizeTree, projectCalendar, scheduleConfig, scheduleOr404, scheduleTaskOr404 } from './schedule-queries.js';
import { assertScheduleEditable } from './schedule.controller.js';

const DragInput = z.object({
  batDau: zDate,
  /** Mốc: không cần gửi (bằng ngày bắt đầu). Kéo cả thanh thì gửi cả hai ngày; kéo mép phải thì giữ ngày bắt đầu cũ. */
  ketThuc: zDate.optional(),
  lyDo: z.string().trim().max(1000).optional(),
  /** true: chỉ xem hộp xác nhận, không ghi. */
  xemTruoc: z.boolean().optional(),
});

/** Bảng có tùy chỉnh cột: mã bảng → mã cột hợp lệ và cột mặc định (đọc cấu hình). */
const TABLES: Record<string, { columns: readonly string[]; defaults: (prisma: PrismaService) => Promise<readonly string[]> }> = {
  [SCHEDULE_TABLE_CODE]: { columns: SCHEDULE_COLUMNS, defaults: async (prisma) => (await scheduleConfig(prisma)).cotMacDinh },
};
const prefCode = (table: string) => `bang:${table}`;

@Controller()
export class ScheduleChangesController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Kéo thả

  @Post('cong-viec-tien-do/:taskId/keo-tha')
  async drag(@CurrentUser() me: UserContext, @Param('taskId') taskId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const task = await scheduleTaskOr404(scoped, taskId);
    const schedule = await scheduleOr404(scoped, task.scheduleId);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    const input = parseInput(DragInput, body);
    const { calendar, config } = await projectCalendar(this.prisma, scoped, schedule.projectId);
    if (!config.keoTha.bat) throw new ConflictException('Kéo thả trên Gantt đang tắt trong cấu hình tiến độ; hãy sửa ngày bằng form.');
    if (task.kind === 'TOM_TAT') throw new ConflictException('Việc tóm tắt không kéo được: ngày của nó tính từ các việc con.');

    const start = nearestWorkday(calendar, input.batDau);
    const end = task.kind === 'MOC' ? start : nearestWorkday(calendar, input.ketThuc ?? task.plannedEnd);
    if (end < start) throw new BadRequestException('Ngày kết thúc mới không được trước ngày bắt đầu.');
    const rounded = start.getTime() !== input.batDau.getTime() || (task.kind !== 'MOC' && input.ketThuc !== undefined && end.getTime() !== input.ketThuc.getTime());
    const warnings = await dateChangeWarnings(scoped, calendar, schedule, task, start, end, today());
    const reasonRequired = schedule.status === 'DANG_DUNG' && config.keoTha.buocLyDoKhiDangDung;
    const box = {
      congViecId: task.id, taskKey: task.taskKey, ten: task.name, loai: task.kind, daLamTronNgayLamViec: rounded, canLyDo: reasonRequired,
      cu: { batDau: task.plannedStart, ketThuc: task.plannedEnd, thoiLuongNgay: taskDuration(calendar, task) },
      moi: { batDau: start, ketThuc: end, thoiLuongNgay: taskDuration(calendar, { kind: task.kind, plannedStart: start, plannedEnd: end }) },
      canhBao: warnings,
    };
    if (input.xemTruoc) return { ...box, xemTruoc: true, daLuu: false, lichSuId: null };

    if (start.getTime() === task.plannedStart.getTime() && end.getTime() === task.plannedEnd.getTime()) throw new BadRequestException('Ngày không đổi nên không có gì để lưu.');
    const reason = input.lyDo || null;
    if (reasonRequired && !reason) throw new BadRequestException('Bản tiến độ đang dùng: phải ghi lý do khi đổi ngày kế hoạch.');
    let deXuatDich: ShiftOffer | null = null;
    const change = await scoped.$transaction(async (tx) => {
      // Chỉ ghi ngày của đúng công việc này; việc sau không tự dời — nếu phụ thuộc buộc phải muộn hơn thì lập đề xuất chờ duyệt.
      await tx.scheduleTask.update({ where: { id: task.id }, data: { plannedStart: start, plannedEnd: end } });
      await normalizeTree(tx, schedule.id);
      const row = await tx.scheduleTaskChange.create({
        data: {
          projectId: schedule.projectId, scheduleId: schedule.id, taskKey: task.taskKey, taskName: task.name, kind: 'KEO_THA',
          startBefore: task.plannedStart, endBefore: task.plannedEnd, startAfter: start, endAfter: end, reason, warnings: warnings as unknown as object[], changedById: me.userId,
        },
      });
      deXuatDich = await offerSuccessorShift(tx, calendar, schedule, {
        id: task.id, taskKey: task.taskKey, name: task.name, milestoneId: task.milestoneId, startBefore: task.plannedStart, endBefore: task.plannedEnd, startAfter: start, endAfter: end,
      }, me.userId);
      await writeAudit(tx, {
        entityType: 'ScheduleTask', entityId: task.id, action: 'KEO_THA', projectId: schedule.projectId, userId: me.userId,
        before: { batDau: task.plannedStart, ketThuc: task.plannedEnd }, after: { batDau: start, ketThuc: end, lyDo: reason, soCanhBao: warnings.length, deXuatDichId: deXuatDich?.id ?? null },
      });
      return row;
    });
    return { ...box, xemTruoc: false, daLuu: true, lichSuId: change.id, deXuatDich };
  }

  // ---------------------------------------------------------------- Lịch sử chỉnh

  /** Lịch sử chỉnh ngày kế hoạch của bản tiến độ (mới nhất trước); `taskKey` để lọc một công việc. Ai xem được dự án thì xem. */
  @Get('tien-do/:id/lich-su-chinh')
  async history(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('taskKey') taskKey?: string) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    if (taskKey && !zUuid.safeParse(taskKey).success) throw new BadRequestException('Mã công việc không hợp lệ.');
    const [{ calendar }, rows, tasks] = await Promise.all([
      projectCalendar(this.prisma, scoped, schedule.projectId),
      scoped.scheduleTaskChange.findMany({ where: { scheduleId: schedule.id, ...(taskKey ? { taskKey } : {}) }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 500 }),
      scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id }, select: { taskKey: true, kind: true } }),
    ]);
    const kinds = new Map(tasks.map((t) => [t.taskKey, t.kind]));
    const names = await userNames(this.prisma, rows.map((r) => r.changedById));
    return rows.map((r) => changeView(r, names, calendar, kinds.get(r.taskKey)));
  }

  // ---------------------------------------------------------------- Tùy chỉnh cột

  @Get('tuy-chinh-bang/:maBang')
  async getColumns(@CurrentUser() me: UserContext, @Param('maBang') maBang: string) {
    const table = this.table(maBang);
    const defaults = await table.defaults(this.prisma);
    const row = await this.prisma.userTablePreference.findUnique({ where: { userId_code: { userId: me.userId, code: prefCode(maBang) } } });
    const stored = row && typeof row.value === 'object' && row.value !== null && Array.isArray((row.value as { cot?: unknown }).cot) ? ((row.value as { cot: unknown[] }).cot) : null;
    const cot = stored ? [...new Set(stored.filter((c): c is string => typeof c === 'string' && table.columns.includes(c)))] : [];
    return cot.length ? { maBang, cot, macDinh: false, cotMacDinh: defaults, cotCoThe: table.columns } : { maBang, cot: [...defaults], macDinh: true, cotMacDinh: defaults, cotCoThe: table.columns };
  }

  @Put('tuy-chinh-bang/:maBang')
  async putColumns(@CurrentUser() me: UserContext, @Param('maBang') maBang: string, @Body() body: unknown) {
    const table = this.table(maBang);
    const { cot } = parseInput(z.object({ cot: z.array(z.string()).min(1, 'Phải chọn ít nhất một cột.').max(table.columns.length * 2) }), body);
    const bad = cot.filter((c) => !table.columns.includes(c));
    if (bad.length) throw new BadRequestException(`Cột không có trong bảng: ${bad.join(', ')}.`);
    const value = { cot: [...new Set(cot)] };
    await this.prisma.userTablePreference.upsert({ where: { userId_code: { userId: me.userId, code: prefCode(maBang) } }, create: { userId: me.userId, code: prefCode(maBang), value }, update: { value } });
    return this.getColumns(me, maBang);
  }

  /** Về cột mặc định. */
  @Delete('tuy-chinh-bang/:maBang')
  async resetColumns(@CurrentUser() me: UserContext, @Param('maBang') maBang: string) {
    this.table(maBang);
    await this.prisma.userTablePreference.deleteMany({ where: { userId: me.userId, code: prefCode(maBang) } });
    return this.getColumns(me, maBang);
  }

  private table(maBang: string) {
    const table = Object.prototype.hasOwnProperty.call(TABLES, maBang) ? TABLES[maBang] : undefined;
    if (!table) throw new NotFoundException('Bảng này chưa có tùy chỉnh cột.');
    return table;
  }
}
