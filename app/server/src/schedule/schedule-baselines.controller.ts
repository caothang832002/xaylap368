// M12-1 (docs/48 mục 3.1, 4.4 — phần dữ liệu): baseline của bản tiến độ.
// - Chụp baseline từ ngày kế hoạch hiện tại của mọi công việc (quyền TIEN_DO_SUA); duyệt bởi người có TIEN_DO_DUYET KHÁC người chụp (IAM-02).
// - Baseline 0 là kế hoạch gốc; từ baseline 1 phải ghi lý do, chọn được một thay đổi GIA_HAN của M11 đã được chấp thuận làm căn cứ.
// - Baseline đã duyệt không sửa, không xóa. Dòng baseline giữ `taskKey` nên vẫn nối đúng công việc sau các lần nhập lại (M12-2).
// - So kế hoạch – thực tế theo baseline được chọn: việc M12-3.
// - M14-2d (docs/51 mục M14.4): duyệt đi qua bộ luồng duyệt chung (loại BASELINE_TIEN_DO). Baseline không có bước "trình" riêng: người chụp
//   là người trình, phiên duyệt dựng ở lần duyệt đầu tiên. Baseline chỉ sang "đã duyệt" khi xong mọi cấp; xóa nháp thì hủy phiên đang dở.
//   Bảng mặc định: mọi vai trò đang có TIEN_DO_DUYET (giữ đúng "ai duyệt được"). `thayCho`: duyệt thay người ủy quyền.
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { EXTENSION_EFFECTIVE_STATUSES } from '../changes/changes-calc.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { cancelDocumentApproval, decideDocumentApproval } from '../approvals/module-link.js';
import { parseInput, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { baselineName } from './schedule-calc.js';
import { assertScheduleEditable } from './schedule.controller.js';
import { baselineView, scheduleOr404 } from './schedule-queries.js';

const zOptionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const CaptureInput = z.object({ ten: zOptionalText(100), lyDo: zOptionalText(1000), thayDoiCanCuId: zUuid.nullable().optional() });
const UpdateInput = z.object({ ten: z.string().trim().min(1, 'Phải ghi tên baseline.').max(100), lyDo: zOptionalText(1000), thayDoiCanCuId: zUuid.nullable().optional() });

const APPROVED_LOCKED = 'Baseline đã duyệt không sửa, không xóa được. Kế hoạch đổi thì chụp baseline mới có lý do.';

@Controller()
export class ScheduleBaselinesController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('tien-do/:id/baseline')
  async capture(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    const input = parseInput(CaptureInput, body);
    const tasks = await scoped.scheduleTask.findMany({ where: { scheduleId: id }, include: { quantities: true } });
    if (!tasks.length) throw new ConflictException('Bản tiến độ chưa có công việc nào nên chưa chụp baseline được.');
    const created = await scoped.$transaction(async (tx) => {
      const last = await tx.scheduleBaseline.findFirst({ where: { scheduleId: id }, orderBy: { seq: 'desc' }, select: { seq: true } });
      const seq = last ? last.seq + 1 : 0;
      if (seq > 0 && !input.lyDo) throw new BadRequestException('Từ baseline thứ hai trở đi phải ghi lý do chụp lại.');
      await this.assertBasis(scoped, schedule.projectId, input.thayDoiCanCuId);
      const row = await tx.scheduleBaseline.create({
        data: {
          projectId: schedule.projectId, scheduleId: id, seq, name: input.ten || baselineName(seq), capturedDate: today(), capturedById: me.userId, reason: input.lyDo || null, basisChangeId: input.thayDoiCanCuId ?? null,
          tasks: { create: tasks.map((t) => ({ projectId: schedule.projectId, taskKey: t.taskKey, plannedStart: t.plannedStart, plannedEnd: t.plannedEnd, quantities: t.quantities.map((q) => ({ boqLineKey: q.boqLineKey, khoiLuong: q.plannedQuantity.toString() })) })) },
        },
      });
      await writeAudit(tx, { entityType: 'ScheduleBaseline', entityId: row.id, action: 'CHUP', projectId: schedule.projectId, userId: me.userId, after: { ...row, soCongViec: tasks.length } });
      return row;
    });
    return this.detailView(scoped, created.id);
  }

  @Get('baseline-tien-do/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    await this.baselineOr404(scoped, id);
    return this.detailView(scoped, id);
  }

  /** Sửa tên, lý do, căn cứ khi baseline còn nháp. Ngày và khối lượng đã chụp không sửa: muốn khác thì xóa nháp và chụp lại. */
  @Put('baseline-tien-do/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.baselineOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', before.projectId);
    if (before.status === 'DA_DUYET') throw new ConflictException(APPROVED_LOCKED);
    const input = parseInput(UpdateInput, body);
    const reason = input.lyDo === undefined ? before.reason : input.lyDo || null;
    if (before.seq > 0 && !reason) throw new BadRequestException('Từ baseline thứ hai trở đi phải ghi lý do chụp lại.');
    const basisChangeId = input.thayDoiCanCuId === undefined ? before.basisChangeId : input.thayDoiCanCuId;
    await this.assertBasis(scoped, before.projectId, basisChangeId);
    await scoped.$transaction(async (tx) => {
      const after = await tx.scheduleBaseline.update({ where: { id }, data: { name: input.ten, reason, basisChangeId } });
      await writeAudit(tx, { entityType: 'ScheduleBaseline', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after });
    });
    return this.detailView(scoped, id);
  }

  @Post('baseline-tien-do/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.baselineOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_DUYET', before.projectId);
    if (before.status === 'DA_DUYET') throw new ConflictException('Baseline này đã được duyệt.');
    const { thayCho } = parseInput(DecideInput, body ?? {});
    await scoped.$transaction(async (tx) => {
      // M14-2d: quyết định của cấp đang chờ ở bộ luồng duyệt chung (người chụp không tự duyệt — IAM-02).
      const info = baselineDocInfo(before);
      const result = await decideDocumentApproval(tx, this.prisma, me, 'BASELINE_TIEN_DO', id, { decision: 'DUYET', onBehalfOfId: thayCho ?? null, legacy: { info, submittedById: before.capturedById, submittedAt: before.createdAt } });
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'ScheduleBaseline', entityId: id, action: 'DUYET_CAP', projectId: before.projectId, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return;
      }
      const changed = await tx.scheduleBaseline.updateMany({ where: { id, status: before.status }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Baseline vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'ScheduleBaseline', entityId: id, action: 'DUYET', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'DA_DUYET', phienDuyet: result.requestId } });
    });
    return this.detailView(scoped, id);
  }

  @Delete('baseline-tien-do/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.baselineOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', before.projectId);
    if (before.status === 'DA_DUYET') throw new ConflictException(APPROVED_LOCKED);
    await scoped.$transaction(async (tx) => {
      await cancelDocumentApproval(tx, me, 'BASELINE_TIEN_DO', id, 'Xóa baseline nháp'); // M14-2d: hủy phiên duyệt đang dở (nếu có)
      await tx.scheduleBaseline.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'ScheduleBaseline', entityId: id, action: 'XOA', projectId: before.projectId, userId: me.userId, before });
    });
    return { daXoa: true };
  }

  private async baselineOr404(scoped: ScopedPrisma, id: string) {
    const row = zUuid.safeParse(id).success ? await scoped.scheduleBaseline.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy baseline.');
    return row;
  }

  /** Căn cứ (tùy chọn): một thay đổi loại gia hạn của M11, cùng dự án, đã được bên giao thầu chấp thuận. */
  private async assertBasis(scoped: ScopedPrisma, projectId: string, changeId: string | null | undefined): Promise<void> {
    if (!changeId) return;
    const change = await scoped.contractChange.findFirst({ where: { id: changeId, projectId }, select: { kind: true, status: true } });
    if (!change) throw new BadRequestException('Không tìm thấy thay đổi hợp đồng làm căn cứ trong dự án.');
    if (change.kind !== 'GIA_HAN') throw new BadRequestException('Căn cứ của baseline phải là một thay đổi loại gia hạn.');
    if (!(EXTENSION_EFFECTIVE_STATUSES as readonly string[]).includes(change.status)) throw new BadRequestException('Thay đổi gia hạn làm căn cứ phải đã được chấp thuận.');
  }

  private async detailView(scoped: ScopedPrisma, id: string) {
    const row = await scoped.scheduleBaseline.findUniqueOrThrow({ where: { id } });
    const [lines, tasks, names, basis] = await Promise.all([
      scoped.scheduleBaselineTask.findMany({ where: { baselineId: id } }),
      scoped.scheduleTask.findMany({ where: { scheduleId: row.scheduleId }, select: { taskKey: true, name: true, wbsCode: true } }),
      userNames(this.prisma, [row.capturedById, row.approvedById]),
      row.basisChangeId ? scoped.contractChange.findFirst({ where: { id: row.basisChangeId }, select: { number: true, title: true } }) : null,
    ]);
    const taskOf = new Map(tasks.map((t) => [t.taskKey, t]));
    return {
      ...baselineView(row, names), tienDoId: row.scheduleId, thayDoiCanCu: basis ? { so: basis.number, tieuDe: basis.title } : null,
      dong: lines
        .map((l) => ({ taskKey: l.taskKey, ten: taskOf.get(l.taskKey)?.name ?? null, maWbs: taskOf.get(l.taskKey)?.wbsCode ?? null, conTrongTienDo: taskOf.has(l.taskKey), batDau: l.plannedStart, ketThuc: l.plannedEnd, khoiLuong: l.quantities }))
        .sort((a, b) => a.batDau.getTime() - b.batDau.getTime() || a.taskKey.localeCompare(b.taskKey)),
    };
  }
}

/** M14-2d: `thayCho` = duyệt thay người ủy quyền này (bỏ trống: bộ luồng duyệt chung tự chọn, ưu tiên quyền của chính mình). */
const DecideInput = z.object({ thayCho: zUuid.nullable().optional() });

/** M14-2d: thông tin baseline đưa cho bộ luồng duyệt chung (người lập = người chụp; không có số tiền). */
function baselineDocInfo(b: { projectId: string; capturedById: string | null; name: string }): DocInfo {
  return { projectId: b.projectId, contractId: null, amount: null, days: null, creatorId: b.capturedById, title: `Baseline ${b.name}` };
}
