// M12-3 (docs/48 mục 4.2–4.4): tình hình thực hiện của một bản tiến độ tại một ngày — % thực tế, % kế hoạch (theo baseline được
// chọn), chênh lệch, cảnh báo chậm, phụ thuộc bị vi phạm theo thực tế, nguy cơ trễ mốc hợp đồng M11; mục nhắc hạn loại TIEN_DO.
// - Khối lượng thực hiện lấy bằng đúng hàm "nhật ký đã xác nhận" của M2 (diary-queries.ts) — không có quy tắc tính thứ hai.
// - Ngày hiện hành của mốc hợp đồng lấy bằng hàm của M11 (milestone-queries.ts); liên quan PL-27, không thêm quy tắc pháp lý.
// - Mọi thứ ở đây chỉ để HIỆN và NHẮC: không chặn nhật ký, không dời lịch, không ghi gì vào cơ sở dữ liệu.
import { NotFoundException } from '@nestjs/common';
import type { UserContext } from '../access/user-context.js';
import { milestoneRows } from '../changes/milestone-queries.js';
import { zUuid } from '../common/validation.js';
import { confirmedWorkLines } from '../diary/diary-queries.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { daysBetween, reminderLevel, type ReminderLevel } from '../reminders/reminders.js';
import { outline, taskDuration } from './schedule-calc.js';
import {
  actualDatesFromDiary, actualDependencyViolated, allocateDiaryLines, computeProgress, forecastEnd, FULL_BP, manualPercentAt, quantityPercentBp, weightedPercentBp, type ProgressTask,
} from './schedule-progress.js';
import { baselineView, currentBoq, projectCalendar } from './schedule-queries.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';

type ScheduleRow = { id: string; projectId: string; contractId: string | null; name: string; status: string };
const scaled = (value: { toString(): string }) => parseQuantity(value.toString()) ?? 0n;
const percentText = (bp: number) => `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 1).replace('.', ',')}%`;
const vnDate = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

/**
 * Tình hình thực hiện tại ngày `at`. `baselineId`: baseline đem ra so (phải thuộc bản tiến độ); không gửi thì lấy baseline ĐÃ
 * DUYỆT mới nhất; chưa có baseline đã duyệt thì so với ngày kế hoạch hiện tại. Kết quả luôn nói rõ đang so với gì.
 */
export async function scheduleProgress(prisma: PrismaService, scoped: ScopedPrisma, schedule: ScheduleRow, at: Date, baselineId?: string) {
  const [{ calendar, config, view: lich }, tasks, dependencies, baselines, boq] = await Promise.all([
    projectCalendar(prisma, scoped, schedule.projectId),
    scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id }, include: { quantities: true, manualLogs: { select: { percentBp: true, recordedDate: true, createdAt: true } } } }),
    scoped.scheduleDependency.findMany({ where: { scheduleId: schedule.id } }),
    scoped.scheduleBaseline.findMany({ where: { scheduleId: schedule.id }, orderBy: { seq: 'asc' } }),
    schedule.contractId ? currentBoq(scoped, schedule.contractId) : Promise.resolve(new Map() as Awaited<ReturnType<typeof currentBoq>>),
  ]);
  let baseline = baselines.filter((b) => b.status === 'DA_DUYET').at(-1) ?? null;
  if (baselineId) {
    baseline = (zUuid.safeParse(baselineId).success && baselines.find((b) => b.id === baselineId)) || null;
    if (!baseline) throw new NotFoundException('Không tìm thấy baseline của bản tiến độ này.');
  }
  const baselineLines = baseline ? new Map((await scoped.scheduleBaselineTask.findMany({ where: { baselineId: baseline.id } })).map((l) => [l.taskKey, l])) : new Map();
  const names = await userNames(prisma, baseline ? [baseline.capturedById, baseline.approvedById] : []);

  // Khối lượng nhật ký đã xác nhận đến ngày xem, chia về công việc theo dòng BOQ (và hạng mục khi một dòng gắn nhiều việc).
  const diaryLines = schedule.contractId ? await confirmedWorkLines(scoped, schedule.contractId, at) : [];
  const wbsNodes = await scoped.wbsNode.findMany({ where: { projectId: schedule.projectId }, select: { id: true, parentId: true } });
  const allocation = allocateDiaryLines(tasks.flatMap((t) => t.quantities.map((q) => ({ taskId: t.id, lineKey: q.boqLineKey, wbsNodeId: t.wbsNodeId }))), diaryLines, new Map(wbsNodes.map((n) => [n.id, n.parentId])));

  const milestoneIds = [...new Set(tasks.map((t) => t.milestoneId).filter((id): id is string => id !== null))];
  const milestones = new Map((milestoneIds.length ? await milestoneRows(scoped, { projectId: { in: [schedule.projectId] } }, at) : []).map((m) => [m.id, m]));

  const prepared = tasks.map((t) => {
    const base = baselineLines.get(t.taskKey) as { plannedStart: Date; plannedEnd: Date } | undefined;
    const start = base?.plannedStart ?? t.plannedStart;
    const end = base?.plannedEnd ?? t.plannedEnd;
    const perLine = allocation.byTask.get(t.id);
    const planned = t.quantities.reduce((sum, q) => sum + scaled(q.plannedQuantity), 0n);
    const entries = [...(perLine?.values() ?? [])].flat();
    const done = entries.reduce((sum, e) => sum + e.quantity, 0n);
    const progress: ProgressTask = { id: t.id, parentId: t.parentId, kind: t.kind, mode: t.progressMode, start, end, duration: taskDuration(calendar, { kind: t.kind, plannedStart: start, plannedEnd: end }), manualBp: manualPercentAt(t.manualLogs, at), planned, done };
    return { task: t, base, progress, perLine, entries };
  });
  const thresholds = { vangDiem: config.nguongChamVangDiem, doDiem: config.nguongChamDoDiem };
  const results = computeProgress(calendar, prepared.map((p) => p.progress), at, thresholds);
  const byId = new Map(prepared.map((p) => [p.task.id, p]));
  const canhBao: string[] = [];

  const rows = outline(tasks).map(({ task: t, level, number }) => {
    const p = byId.get(t.id)!;
    const r = results.get(t.id)!;
    const warnings: string[] = [];
    const fromDiary = t.progressMode === 'THEO_KHOI_LUONG' ? actualDatesFromDiary(p.entries, p.progress.planned) : { start: null, end: null };
    const duKien = t.kind === 'TOM_TAT' ? null : forecastEnd(calendar, taskDuration(calendar, t), r.actualBp, at);
    const khoiLuong = t.quantities
      .map((q) => {
        const line = boq.get(q.boqLineKey);
        const doneLine = (p.perLine?.get(q.boqLineKey) ?? []).reduce((sum, e) => sum + e.quantity, 0n);
        const lost = allocation.unallocated.get(q.boqLineKey) ?? 0n;
        if (lost > 0n) warnings.push(`Dòng BOQ "${line?.ma ?? line?.noiDung ?? q.boqLineKey}" gắn nhiều công việc; có ${formatQuantity(lost)} khối lượng nhật ký không phân định được theo hạng mục nên chưa tính cho công việc nào. Hãy ghi hạng mục ở nhật ký và ở công việc, hoặc chọn nhập % bằng tay.`);
        return { dongBoqKey: q.boqLineKey, maDong: line?.ma ?? null, noiDung: line?.noiDung ?? null, donVi: line?.donVi ?? null, keHoach: formatQuantity(scaled(q.plannedQuantity)), daXacNhan: formatQuantity(doneLine), khongPhanDinh: formatQuantity(lost),
          // M12-4: % của riêng dòng này (cùng hàm với % thực tế của công việc) để màn hình chi tiết không phải tự tính.
          tyLePhanVan: quantityPercentBp(doneLine, scaled(q.plannedQuantity)),
        };
      })
      .sort((a, b) => (a.maDong ?? '').localeCompare(b.maDong ?? '') || a.dongBoqKey.localeCompare(b.dongBoqKey));
    if (t.kind === 'CONG_VIEC' && t.progressMode === 'THEO_KHOI_LUONG' && !t.quantities.length) warnings.push('Công việc lấy % theo khối lượng nhật ký nhưng chưa gắn dòng BOQ nào nên % thực tế đang là 0.');
    if (r.level === 'DO' && r.overdue) warnings.push(`Đã quá ngày kết thúc kế hoạch ${vnDate(p.progress.end)} mà mới đạt ${percentText(r.actualBp)}.`);
    else if (r.level) warnings.push(`Chậm ${percentText(-r.varianceBp).replace('%', ' điểm %')} so với kế hoạch (thực tế ${percentText(r.actualBp)}, kế hoạch ${percentText(r.plannedBp)}).`);

    // Nguy cơ trễ mốc hợp đồng M11: ngày kết thúc kế hoạch (hoặc dự kiến, lấy ngày muộn hơn) sau ngày hiện hành của mốc.
    const m = t.milestoneId ? milestones.get(t.milestoneId) : undefined;
    const finish = duKien && duKien > t.plannedEnd ? duKien : t.plannedEnd;
    const nguyCoTre = Boolean(m && !m.daDat && r.actualBp < FULL_BP && finish > m.ngayHienHanh);
    if (m && nguyCoTre) warnings.push(`Có nguy cơ trễ mốc hợp đồng "${m.ten}": ${duKien && duKien > t.plannedEnd ? 'dự kiến' : 'kế hoạch'} kết thúc ${vnDate(finish)}, sau ngày hiện hành của mốc ${vnDate(m.ngayHienHanh)}.`);
    for (const w of warnings) canhBao.push(`${t.name}: ${w}`);
    return {
      id: t.id, taskKey: t.taskKey, ma: t.wbsCode ?? number, ten: t.name, chaId: t.parentId, cap: level, loai: t.kind, gang: t.critical, hangMucId: t.wbsNodeId,
      batDau: t.plannedStart, ketThuc: t.plannedEnd, thoiLuongNgay: taskDuration(calendar, t),
      baselineBatDau: p.base?.plannedStart ?? null, baselineKetThuc: p.base?.plannedEnd ?? null, coTrongBaseline: baseline ? Boolean(p.base) : null,
      lechKetThucNgay: p.base ? daysBetween(p.base.plannedEnd, t.plannedEnd) : null,
      cachTinh: t.progressMode, tyLeThucTePhanVan: r.actualBp, tyLeKeHoachPhanVan: r.plannedBp, chenhLechPhanVan: r.varianceBp, mucCham: r.level, quaHan: r.overdue,
      duKienKetThuc: duKien, batDauThucTe: t.actualStart ?? fromDiary.start, ketThucThucTe: t.actualEnd ?? fromDiary.end, ngayThucTeTuNhatKy: !t.actualStart && fromDiary.start !== null,
      mocHopDong: m ? { id: m.id, ma: m.ma, ten: m.ten, ngayHienHanh: m.ngayHienHanh, soNgayDaGiaHan: m.soNgayDaGiaHan, daDat: m.daDat, nguyCoTre } : null,
      khoiLuong, canhBao: warnings,
    };
  });

  const phuThuocViPham = dependencies
    .filter((d) => actualDependencyViolated(d.kind, results.get(d.predecessorId)?.actualBp ?? 0, results.get(d.successorId)?.actualBp ?? 0))
    .map((d) => {
      const pred = byId.get(d.predecessorId)!.task;
      const succ = byId.get(d.successorId)!.task;
      canhBao.push(`Phụ thuộc bị vi phạm theo thực tế: "${succ.name}" đã có khối lượng khi "${pred.name}" chưa xong (${percentText(results.get(pred.id)!.actualBp)}).`);
      return { id: d.id, viecTruocId: pred.id, viecTruoc: pred.name, viecSauId: succ.id, viecSau: succ.name };
    });

  const roots = prepared.filter((p) => !p.task.parentId || !byId.has(p.task.parentId));
  const total = (pick: 'actualBp' | 'plannedBp') => weightedPercentBp(roots.map((p) => ({ percentBp: results.get(p.task.id)![pick], weight: p.progress.duration }))) ?? 0;
  const leaves = rows.filter((r) => r.loai !== 'TOM_TAT');
  return {
    id: schedule.id, duAnId: schedule.projectId, hopDongId: schedule.contractId, ten: schedule.name, trangThai: schedule.status, ngay: at, lich,
    soVoi: baseline ? { loai: 'BASELINE' as const, baseline: baselineView(baseline, names) } : { loai: 'KE_HOACH_HIEN_TAI' as const, baseline: null },
    nguong: { chamVangDiem: thresholds.vangDiem, chamDoDiem: thresholds.doDiem },
    tongHop: {
      tyLeThucTePhanVan: total('actualBp'), tyLeKeHoachPhanVan: total('plannedBp'), chenhLechPhanVan: total('actualBp') - total('plannedBp'),
      soViecCham: leaves.filter((r) => r.mucCham).length, soViecChamDo: leaves.filter((r) => r.mucCham === 'DO').length, soMocNguyCoTre: rows.filter((r) => r.mocHopDong?.nguyCoTre).length,
    },
    congViec: rows, phuThuocViPham, canhBao: [...new Set(canhBao)],
    ghiChu: '% kế hoạch tính tuyến tính theo ngày làm việc (số ngày làm việc đã qua ÷ thời lượng). % thực tế theo khối lượng chỉ tính nhật ký đã xác nhận.',
  };
}

export interface ScheduleReminder {
  loai: 'TIEN_DO';
  id: string;
  khoaId: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: ReminderLevel;
}

/** Mức nhắc theo ngày; còn xa hơn mốc lớn nhất vẫn nhắc (việc đang chậm), xếp theo từng nấc 30 ngày để không nhắc lại mỗi ngày. */
function alwaysLevel(due: Date, at: Date, thresholds: readonly number[]): NonNullable<ReminderLevel> {
  const daysLeft = daysBetween(at, due);
  return reminderLevel(due, at, thresholds) ?? { kind: 'MOC', moc: Math.ceil(daysLeft / 30) * 30, daysLeft };
}

/**
 * Mục nhắc loại TIEN_DO (docs/48 mục 4.3) của các bản tiến độ ĐANG DÙNG mà người xem thấy: công việc chậm (vàng, đỏ, quá ngày
 * kết thúc) và công việc có nguy cơ trễ mốc hợp đồng. Khóa của mục gồm cả mức chậm, nên chỉ nhắc lại khi mức đổi (một mục
 * không nhắc trùng trong cùng mức). Tiến độ không có số tiền: ai xem được dự án thì thấy.
 */
export async function scheduleReminders(prisma: PrismaService, me: UserContext, at: Date, thresholds: readonly number[]): Promise<ScheduleReminder[]> {
  const scoped = prisma.forUser(me);
  const schedules = await scoped.schedule.findMany({ where: { status: 'DANG_DUNG' } });
  const items: ScheduleReminder[] = [];
  for (const schedule of schedules) {
    const progress = await scheduleProgress(prisma, scoped, schedule, at);
    for (const t of progress.congViec) {
      if (t.loai !== 'TOM_TAT' && t.mucCham) {
        const due = t.baselineKetThuc ?? t.ketThuc;
        const detail = t.quaHan ? `quá ngày kết thúc kế hoạch, mới đạt ${percentText(t.tyLeThucTePhanVan)}` : `chậm ${percentText(-t.chenhLechPhanVan).replace('%', ' điểm %')} (thực tế ${percentText(t.tyLeThucTePhanVan)}, kế hoạch ${percentText(t.tyLeKeHoachPhanVan)})`;
        items.push({ loai: 'TIEN_DO', id: t.id, khoaId: `${t.id}:${t.quaHan ? 'QUA_NGAY' : t.mucCham}`, duAnId: schedule.projectId, moTa: `Công việc "${t.ten}" (${schedule.name}) ${detail}`, hetHan: due, muc: alwaysLevel(due, at, thresholds) });
      }
      if (t.mocHopDong?.nguyCoTre) {
        items.push({ loai: 'TIEN_DO', id: t.id, khoaId: `${t.id}:MOC_HOP_DONG`, duAnId: schedule.projectId, moTa: `Công việc "${t.ten}" (${schedule.name}) có nguy cơ trễ mốc hợp đồng "${t.mocHopDong.ten}" (ngày hiện hành ${vnDate(t.mocHopDong.ngayHienHanh)})`, hetHan: t.mocHopDong.ngayHienHanh, muc: alwaysLevel(t.mocHopDong.ngayHienHanh, at, thresholds) });
      }
    }
  }
  return items;
}
