// Đề xuất dời việc kế tiếp khi ngày một việc đổi. Chưa duyệt thì không ghi ngày việc sau.
// Người đề xuất không tự duyệt (cùng cách với baseline). PL-27: chỉ cảnh báo mốc hợp đồng, không chặn.
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import type { WorkCalendar } from './schedule-calc.js';
import { isoDay, proposeSuccessorShifts, type CpmTask } from './schedule-cpm.js';
import { normalizeTree } from './schedule-queries.js';

/** Giao dịch của client đã lọc phạm vi: cùng model, nhưng không có các hàm kết nối. */
type Tx = Omit<ScopedPrisma, '$connect' | '$disconnect' | '$extends' | '$on'>;

export interface ShiftOffer {
  id: string;
  trangThai: 'CHO_DUYET';
  soViec: number;
  dong: { taskId: string; ten: string; batDauCu: string; ketThucCu: string; batDauMoi: string; ketThucMoi: string }[];
  canhBao: string[];
}

interface Edited {
  id: string;
  taskKey: string;
  name: string;
  milestoneId: string | null;
  startBefore: Date;
  endBefore: Date;
  startAfter: Date;
  endAfter: Date;
}

/** Gọi trong cùng giao dịch đã ghi ngày việc vừa sửa. Không có việc nào phải dời thì không tạo đề xuất. */
export async function offerSuccessorShift(
  tx: Tx,
  calendar: WorkCalendar,
  schedule: { id: string; projectId: string },
  edited: Edited,
  userId: string,
): Promise<ShiftOffer | null> {
  const [tasks, links] = await Promise.all([
    tx.scheduleTask.findMany({
      where: { scheduleId: schedule.id },
      select: { id: true, taskKey: true, name: true, kind: true, parentId: true, plannedStart: true, plannedEnd: true, milestoneId: true },
    }),
    tx.scheduleDependency.findMany({
      where: { scheduleId: schedule.id },
      select: { predecessorId: true, successorId: true, kind: true, lagDays: true },
    }),
  ]);
  const cpmTasks: CpmTask[] = tasks.map((t) => (
    t.id === edited.id
      ? { id: t.id, kind: t.kind, parentId: t.parentId, plannedStart: edited.startAfter, plannedEnd: edited.endAfter }
      : { id: t.id, kind: t.kind, parentId: t.parentId, plannedStart: t.plannedStart, plannedEnd: t.plannedEnd }
  ));
  const { lines, cycle } = proposeSuccessorShifts(calendar, cpmTasks, links, edited.id);
  if (cycle || !lines.length) return null;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const warnings: string[] = [];
  if (edited.milestoneId) warnings.push(`Việc vừa sửa "${edited.name}" đang gắn mốc hợp đồng. Dời các việc sau có thể ảnh hưởng hạn hợp đồng (PL-27, chưa đối chiếu văn bản gốc).`);
  for (const line of lines) {
    const task = byId.get(line.taskId);
    if (task?.milestoneId) warnings.push(`Việc "${task.name}" gắn mốc hợp đồng. Duyệt đề xuất sẽ đổi ngày kế hoạch của mốc này trên tiến độ (PL-27, chưa đối chiếu).`);
  }
  warnings.push('Đề xuất chưa đổi ngày việc sau. Cần người có quyền duyệt tiến độ, khác người đề xuất, bấm duyệt.');
  const payload = lines.map((line) => {
    const task = byId.get(line.taskId)!;
    return {
      taskId: line.taskId, taskKey: task.taskKey, ten: task.name,
      batDauCu: isoDay(line.startBefore), ketThucCu: isoDay(line.endBefore), batDauMoi: isoDay(line.startAfter), ketThucMoi: isoDay(line.endAfter),
    };
  });
  await tx.scheduleShiftProposal.updateMany({
    where: { scheduleId: schedule.id, status: 'CHO_DUYET' },
    data: { status: 'HUY', decidedAt: new Date(), decisionNote: 'Thay bằng đề xuất mới.', decidedById: userId },
  });
  const row = await tx.scheduleShiftProposal.create({
    data: {
      projectId: schedule.projectId, scheduleId: schedule.id, sourceTaskId: edited.id, sourceTaskKey: edited.taskKey, sourceTaskName: edited.name,
      sourceStartBefore: edited.startBefore, sourceEndBefore: edited.endBefore, sourceStartAfter: edited.startAfter, sourceEndAfter: edited.endAfter,
      lines: payload, warnings, proposedById: userId,
    },
  });
  return { id: row.id, trangThai: 'CHO_DUYET', soViec: payload.length, dong: payload, canhBao: warnings };
}

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

interface StoredLine {
  taskId: string;
  taskKey: string;
  ten: string;
  batDauCu: string;
  ketThucCu: string;
  batDauMoi: string;
  ketThucMoi: string;
}

function storedLines(value: unknown): StoredLine[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is StoredLine => {
    if (!row || typeof row !== 'object') return false;
    const r = row as StoredLine;
    return typeof r.taskId === 'string' && typeof r.batDauCu === 'string' && typeof r.batDauMoi === 'string';
  });
}

/** Duyệt: ghi ngày các việc trong đề xuất. Từ chối hoặc hủy: không đổi ngày. */
export async function decideShiftProposal(
  tx: Tx,
  proposal: { id: string; projectId: string; scheduleId: string; status: string; lines: unknown; proposedById: string | null },
  decision: 'DA_DUYET' | 'TU_CHOI',
  userId: string,
  note: string | null,
): Promise<{ daDoi: number }> {
  // Khóa đúng một đề xuất còn chờ. Hai yêu cầu cùng lúc: yêu cầu sau thấy 0 dòng và bị từ chối.
  const claimed = await tx.scheduleShiftProposal.updateMany({
    where: { id: proposal.id, status: 'CHO_DUYET' },
    data: { status: decision, decidedById: userId, decidedAt: new Date(), decisionNote: note },
  });
  if (claimed.count !== 1) throw new ConflictException('Đề xuất không còn chờ duyệt.');
  if (decision === 'TU_CHOI') return { daDoi: 0 };
  const lines = storedLines(proposal.lines);
  let changed = 0;
  for (const line of lines) {
    const task = await tx.scheduleTask.findFirst({ where: { id: line.taskId, scheduleId: proposal.scheduleId } });
    if (!task || task.kind === 'TOM_TAT') continue;
    const beforeStart = isoDay(task.plannedStart);
    const beforeEnd = isoDay(task.plannedEnd);
    if (beforeStart !== line.batDauCu || beforeEnd !== line.ketThucCu) {
      throw new BadRequestException(`Ngày của "${line.ten}" đã đổi sau khi lập đề xuất. Hãy từ chối đề xuất này và sửa lại việc gốc.`);
    }
    const start = day(line.batDauMoi);
    const end = day(line.ketThucMoi);
    await tx.scheduleTask.update({ where: { id: task.id }, data: { plannedStart: start, plannedEnd: end } });
    await tx.scheduleTaskChange.create({
      data: {
        projectId: proposal.projectId, scheduleId: proposal.scheduleId, taskKey: task.taskKey, taskName: task.name, kind: 'DE_XUAT_DICH',
        startBefore: task.plannedStart, endBefore: task.plannedEnd, startAfter: start, endAfter: end,
        reason: note || 'Duyệt đề xuất dời việc kế tiếp',
        warnings: [{
          loai: task.milestoneId ? 'TRE_MOC' : 'PHU_THUOC',
          noiDung: 'Ngày đổi vì đề xuất dời việc kế tiếp được duyệt. Có thể ảnh hưởng mốc hợp đồng (PL-27, chưa đối chiếu).',
          doiTuongId: task.milestoneId,
        }],
        changedById: userId,
      },
    });
    changed += 1;
  }
  if (changed === 0) throw new BadRequestException('Không còn việc nào trong đề xuất để dời.');
  await normalizeTree(tx, proposal.scheduleId);
  return { daDoi: changed };
}
