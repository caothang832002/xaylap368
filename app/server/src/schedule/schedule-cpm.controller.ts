// Đường găng, nhìn trước vài tuần, duyệt đề xuất dời việc kế tiếp.
// Không tự đổi ngày khi xem. Duyệt đề xuất cần TIEN_DO_DUYET và không phải người vừa đề xuất.
import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { addCalendarDays, computeCpm, isoDay, tasksInWindow } from './schedule-cpm.js';
import { decideShiftProposal } from './schedule-shift.js';
import { projectCalendar, scheduleOr404 } from './schedule-queries.js';

const LookaheadQuery = z.object({
  soTuan: z.coerce.number().int().min(1).max(8).optional(),
  ngay: zDate.optional(),
});
const DecisionInput = z.object({ ghiChu: z.string().trim().max(1000).optional() });

@Controller()
export class ScheduleCpmController {
  constructor(private readonly prisma: PrismaService) {}

  /** Đường găng tính lại mỗi lần xem. Cờ găng nhập từ tệp không đổi. */
  @Get('tien-do/:id/duong-gang')
  async criticalPath(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    const { calendar } = await projectCalendar(this.prisma, scoped, schedule.projectId);
    const [tasks, links] = await Promise.all([
      scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id } }),
      scoped.scheduleDependency.findMany({ where: { scheduleId: schedule.id } }),
    ]);
    const cpm = computeCpm(
      calendar,
      tasks.map((t) => ({ id: t.id, kind: t.kind, parentId: t.parentId, plannedStart: t.plannedStart, plannedEnd: t.plannedEnd })),
      links.map((l) => ({ predecessorId: l.predecessorId, successorId: l.successorId, kind: l.kind, lagDays: l.lagDays })),
    );
    return {
      vongLap: cpm.cycle,
      soViecGang: cpm.criticalIds.length,
      ghiChu: cpm.cycle
        ? 'Phụ thuộc đang thành vòng nên chưa tính đường găng.'
        : 'Đường găng tính theo thời lượng và phụ thuộc (CPM). Việc không bị kéo sớm hơn ngày kế hoạch. Cờ găng ghi trong tệp nhập giữ nguyên, không bị tính năng này ghi đè.',
      congViec: tasks.map((t) => {
        const node = cpm.byId.get(t.id);
        return {
          id: t.id, ten: t.name, loai: t.kind, gangTep: t.critical, gangTinh: node?.critical ?? false,
          duThoiGianNgay: node?.totalFloatDays ?? null,
          somBatDau: node ? isoDay(node.earlyStart) : null, somKetThuc: node ? isoDay(node.earlyFinish) : null,
          muonBatDau: node ? isoDay(node.lateStart) : null, muonKetThuc: node ? isoDay(node.lateFinish) : null,
        };
      }),
    };
  }

  /** Việc có ngày kế hoạch giao với vài tuần tới (mặc định 3, tối đa 8). */
  @Get('tien-do/:id/nhin-truoc')
  async lookahead(@CurrentUser() me: UserContext, @Param('id') id: string, @Query() raw: Record<string, string | undefined>) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    const query = parseInput(LookaheadQuery, raw);
    const { calendar } = await projectCalendar(this.prisma, scoped, schedule.projectId);
    const from = query.ngay ?? today();
    const weeks = query.soTuan ?? 3;
    const to = addCalendarDays(from, weeks * 7 - 1);
    const [tasks, links] = await Promise.all([
      scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id } }),
      scoped.scheduleDependency.findMany({ where: { scheduleId: schedule.id } }),
    ]);
    const cpm = computeCpm(
      calendar,
      tasks.map((t) => ({ id: t.id, kind: t.kind, parentId: t.parentId, plannedStart: t.plannedStart, plannedEnd: t.plannedEnd })),
      links.map((l) => ({ predecessorId: l.predecessorId, successorId: l.successorId, kind: l.kind, lagDays: l.lagDays })),
    );
    const inWindow = tasksInWindow(tasks, from, to).sort((a, b) => a.plannedStart.getTime() - b.plannedStart.getTime() || a.name.localeCompare(b.name, 'vi'));
    return {
      tuNgay: isoDay(from), denNgay: isoDay(to), soTuan: weeks, vongLap: cpm.cycle,
      ghiChu: 'Nhìn trước các việc có ngày kế hoạch giao với khoảng này. Đường găng là CPM, không phải cờ găng trong tệp.',
      congViec: inWindow.map((t) => ({
        id: t.id, ten: t.name, loai: t.kind, batDau: isoDay(t.plannedStart), ketThuc: isoDay(t.plannedEnd),
        gangTep: t.critical, gangTinh: cpm.byId.get(t.id)?.critical ?? false, duThoiGianNgay: cpm.byId.get(t.id)?.totalFloatDays ?? null,
        mocHopDongId: t.milestoneId,
      })),
    };
  }

  @Get('tien-do/:id/de-xuat-dich')
  async listProposals(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    const rows = await scoped.scheduleShiftProposal.findMany({ where: { scheduleId: schedule.id }, orderBy: { createdAt: 'desc' }, take: 50 });
    const names = await userNames(this.prisma, rows.flatMap((r) => [r.proposedById, r.decidedById]));
    return rows.map((r) => ({
      id: r.id, viecGocId: r.sourceTaskId, viecGoc: r.sourceTaskName,
      batDauCu: isoDay(r.sourceStartBefore), ketThucCu: isoDay(r.sourceEndBefore), batDauMoi: isoDay(r.sourceStartAfter), ketThucMoi: isoDay(r.sourceEndAfter),
      trangThai: r.status, dong: r.lines, canhBao: r.warnings,
      nguoiDeXuatId: r.proposedById, nguoiDeXuat: r.proposedById ? (names.get(r.proposedById) ?? null) : null,
      nguoiDuyetId: r.decidedById, nguoiDuyet: r.decidedById ? (names.get(r.decidedById) ?? null) : null,
      duyetLuc: r.decidedAt, ghiChu: r.decisionNote, lapLuc: r.createdAt,
    }));
  }

  @Post('de-xuat-dich-tien-do/:id/duyet')
  @HttpCode(200)
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.decide(me, id, 'DA_DUYET', body);
  }

  @Post('de-xuat-dich-tien-do/:id/tu-choi')
  @HttpCode(200)
  async reject(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.decide(me, id, 'TU_CHOI', body);
  }

  private async decide(me: UserContext, id: string, decision: 'DA_DUYET' | 'TU_CHOI', body: unknown) {
    const scoped = this.prisma.forUser(me);
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy đề xuất.');
    const proposal = await scoped.scheduleShiftProposal.findUnique({ where: { id } });
    if (!proposal) throw new NotFoundException('Không tìm thấy đề xuất.');
    requirePermission(me, 'TIEN_DO_DUYET', proposal.projectId);
    const schedule = await scheduleOr404(scoped, proposal.scheduleId);
    if (schedule.status === 'LUU_TRU') throw new ConflictException('Bản tiến độ đã lưu trữ nên không duyệt đề xuất dời ngày.');
    if (proposal.proposedById && proposal.proposedById === me.userId) throw new ConflictException('Người đề xuất không tự duyệt đề xuất dời việc kế tiếp.');
    const { ghiChu } = parseInput(DecisionInput, body ?? {});
    const result = await scoped.$transaction(async (tx) => {
      const decided = await decideShiftProposal(tx, proposal, decision, me.userId, ghiChu || null);
      await writeAudit(tx, {
        entityType: 'ScheduleShiftProposal', entityId: proposal.id, action: decision === 'DA_DUYET' ? 'DUYET' : 'TU_CHOI', projectId: proposal.projectId, userId: me.userId,
        after: { quyetDinh: decision, soViecDoi: decided.daDoi, ghiChu: ghiChu || null },
      });
      return decided;
    });
    if (decision === 'DA_DUYET' && result.daDoi === 0) throw new BadRequestException('Không còn việc nào trong đề xuất để dời.');
    return { id: proposal.id, trangThai: decision, soViecDaDoi: result.daDoi };
  }
}
