// M12-10 (docs/58 mục A.3, A.4.3; kiểm thử A.7 số 5): chỉnh ngày kế hoạch của công việc — cảnh báo lúc lưu và lịch sử chỉnh.
// - Cảnh báo CHỈ để báo (không chặn, không dời việc khác): phụ thuộc bị vi phạm với việc trước/sau (cùng hàm `checkDependency`
//   của M12-1), mốc hợp đồng M11 có nguy cơ trễ (ngày hiện hành của mốc lấy bằng `milestoneRows` của M11 — như M12-3, không viết
//   lại), ngày ngoài thời hạn hợp đồng (trước ngày hiệu lực, hoặc sau ngày hiện hành của mốc hoàn thành hợp đồng).
// - Lịch sử `ScheduleTaskChange` chỉ thêm (cơ sở dữ liệu chặn sửa).
import { milestoneRows } from '../changes/milestone-queries.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { checkDependency, taskDuration, type DependencyKind, type TaskKind, type WorkCalendar } from './schedule-calc.js';

const vnDate = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');
const DEPENDENCY_LABELS: Record<DependencyKind, string> = { FS: 'xong rồi mới bắt đầu', SS: 'bắt đầu rồi mới bắt đầu', FF: 'xong rồi mới xong', SF: 'bắt đầu rồi mới xong' };

export type ChangeWarningKind = 'PHU_THUOC' | 'TRE_MOC' | 'NGOAI_THOI_HAN';
export interface ChangeWarning {
  loai: ChangeWarningKind;
  noiDung: string;
  /** Việc ở đầu kia của phụ thuộc (PHU_THUOC) hoặc mốc hợp đồng (TRE_MOC). */
  doiTuongId: string | null;
}

type Db = Pick<ScopedPrisma, 'scheduleDependency' | 'scheduleTask' | 'contract' | 'contractMilestone' | 'contractChangeTimeLine'>;

export interface MovingTask {
  id: string;
  name: string;
  kind: TaskKind;
  milestoneId: string | null;
}

/** Các cảnh báo khi công việc `task` đổi sang ngày `start`–`end` (các việc khác giữ ngày hiện tại). */
export async function dateChangeWarnings(db: Db, calendar: WorkCalendar, schedule: { id: string; contractId: string | null }, task: MovingTask, start: Date, end: Date, at: Date): Promise<ChangeWarning[]> {
  const warnings: ChangeWarning[] = [];
  const deps = await db.scheduleDependency.findMany({ where: { scheduleId: schedule.id, OR: [{ predecessorId: task.id }, { successorId: task.id }] } });
  const otherIds = [...new Set(deps.map((d) => (d.predecessorId === task.id ? d.successorId : d.predecessorId)))];
  const others = new Map((otherIds.length ? await db.scheduleTask.findMany({ where: { id: { in: otherIds } }, select: { id: true, name: true, kind: true, plannedStart: true, plannedEnd: true } }) : []).map((t) => [t.id, t]));
  const moved = { kind: task.kind, plannedStart: start, plannedEnd: end };
  for (const d of deps.sort((a, b) => a.id.localeCompare(b.id))) {
    const asPredecessor = d.predecessorId === task.id;
    const other = others.get(asPredecessor ? d.successorId : d.predecessorId);
    if (!other) continue;
    const check = asPredecessor ? checkDependency(calendar, moved, other, d.kind, d.lagDays) : checkDependency(calendar, other, moved, d.kind, d.lagDays);
    if (!check.violated) continue;
    const rule = `${d.kind} — ${DEPENDENCY_LABELS[d.kind]}${d.lagDays ? `, độ trễ ${d.lagDays} ngày làm việc` : ''}`;
    warnings.push({
      loai: 'PHU_THUOC', doiTuongId: other.id,
      noiDung: asPredecessor
        ? `Việc sau "${other.name}" sẽ vi phạm phụ thuộc (${rule}): theo ngày mới, việc đó sớm nhất từ ${vnDate(check.earliest)}. Phần mềm không tự dời việc sau.`
        : `Vi phạm phụ thuộc với việc trước "${other.name}" (${rule}): sớm nhất ${vnDate(check.earliest)}.`,
    });
  }

  const milestones = schedule.contractId ? await milestoneRows(db, { contractId: schedule.contractId }, at) : [];
  if (task.milestoneId) {
    // Bản tiến độ không gắn hợp đồng vẫn gắn được mốc của dự án: đọc mốc theo hợp đồng của chính mốc đó.
    let m = milestones.find((x) => x.id === task.milestoneId);
    if (!m) {
      const own = await db.contractMilestone.findUnique({ where: { id: task.milestoneId }, select: { contractId: true } });
      m = own ? (await milestoneRows(db, { contractId: own.contractId }, at)).find((x) => x.id === task.milestoneId) : undefined;
    }
    if (m && !m.daDat && end > m.ngayHienHanh) warnings.push({ loai: 'TRE_MOC', doiTuongId: m.id, noiDung: `Có nguy cơ trễ mốc hợp đồng "${m.ten}": kết thúc mới ${vnDate(end)}, sau ngày hiện hành của mốc ${vnDate(m.ngayHienHanh)}.` });
  }
  if (schedule.contractId) {
    const contract = await db.contract.findUnique({ where: { id: schedule.contractId }, select: { signedDate: true, effectiveDate: true } });
    const from = contract ? (contract.effectiveDate ?? contract.signedDate) : null;
    if (from && start < from) warnings.push({ loai: 'NGOAI_THOI_HAN', doiTuongId: null, noiDung: `Ngày bắt đầu mới ${vnDate(start)} trước ngày hiệu lực của hợp đồng ${vnDate(from)}.` });
    const finish = milestones.filter((m) => m.loai === 'HOAN_THANH').map((m) => m.ngayHienHanh).sort((a, b) => b.getTime() - a.getTime())[0];
    if (finish && end > finish) warnings.push({ loai: 'NGOAI_THOI_HAN', doiTuongId: null, noiDung: `Ngày kết thúc mới ${vnDate(end)} sau ngày hoàn thành hợp đồng hiện hành ${vnDate(finish)}.` });
  }
  return warnings;
}

/** Một dòng lịch sử chỉnh để trả cho màn hình. */
export function changeView(c: { id: string; taskKey: string; taskName: string; kind: string; startBefore: Date; endBefore: Date; startAfter: Date; endAfter: Date; reason: string | null; warnings: unknown; changedById: string | null; createdAt: Date }, names: Map<string, string>, calendar: WorkCalendar, kind?: TaskKind) {
  return {
    id: c.id, taskKey: c.taskKey, tenCongViec: c.taskName, kieu: c.kind,
    cu: { batDau: c.startBefore, ketThuc: c.endBefore, thoiLuongNgay: kind ? taskDuration(calendar, { kind, plannedStart: c.startBefore, plannedEnd: c.endBefore }) : null },
    moi: { batDau: c.startAfter, ketThuc: c.endAfter, thoiLuongNgay: kind ? taskDuration(calendar, { kind, plannedStart: c.startAfter, plannedEnd: c.endAfter }) : null },
    lyDo: c.reason, canhBao: Array.isArray(c.warnings) ? (c.warnings as ChangeWarning[]) : [],
    nguoiChinhId: c.changedById, nguoiChinh: c.changedById ? (names.get(c.changedById) ?? null) : null, luc: c.createdAt,
  };
}
