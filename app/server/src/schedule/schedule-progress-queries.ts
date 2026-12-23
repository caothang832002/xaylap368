// M12-3 (docs/48 mục 4.2–4.4): tình hình thực hiện của một bản tiến độ tại một ngày — % thực tế, % kế hoạch (theo baseline được
// chọn), chênh lệch, cảnh báo chậm, phụ thuộc bị vi phạm theo thực tế, nguy cơ trễ mốc hợp đồng M11; mục nhắc hạn loại TIEN_DO.
// - Khối lượng thực hiện lấy bằng đúng hàm "nhật ký đã xác nhận" của M2 (diary-queries.ts) — không có quy tắc tính thứ hai.
// - Ngày hiện hành của mốc hợp đồng lấy bằng hàm của M11 (milestone-queries.ts); liên quan PL-27, không thêm quy tắc pháp lý.
// - Mọi thứ ở đây chỉ để HIỆN và NHẮC: không chặn nhật ký, không dời lịch, không ghi gì vào cơ sở dữ liệu.
// M12-10 (docs/58 mục A.4.2; kiểm thử A.7 số 3, 4): thêm cột số ngày đã qua, khối lượng cần đạt đến ngày xem, chênh lệch khối lượng,
// số ngày đạt, chênh lệch ngày, thành tiền kế hoạch – thực tế – còn lại (che như BOQ: chỉ khi có người xem và người đó xem được đơn
// giá hợp đồng; không thì `null`), và ba kiểu so (hiện tại – thực tế, hiện tại – baseline, baseline – thực tế).
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import type { UserContext } from '../access/user-context.js';
import { milestoneRows } from '../changes/milestone-queries.js';
import { computeCpm } from './schedule-cpm.js';
import { zUuid } from '../common/validation.js';
import { confirmedWorkLinesMany } from '../diary/diary-queries.js';
import { effectiveVersionAt } from '../contracts/versioning.js';
import { formatQuantity, lineAmount, parseQuantity, roundingRuleOf, type Money } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { daysBetween, reminderLevel, type ReminderLevel } from '../reminders/reminders.js';
import { outline, taskDuration } from './schedule-calc.js';
import {
  actualDatesFromDiary, actualDependencyViolated, allocateDiaryLines, computeProgress, forecastEnd, FULL_BP, manualPercentAt, quantityPercentBp, scheduleColumns, weightedPercentBp, type ProgressTask,
} from './schedule-progress.js';
import { baselineView, currentBoqs, projectCalendars, type BoqInfo } from './schedule-queries.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';

type ScheduleRow = { id: string; projectId: string; contractId: string | null; name: string; status: string };
const scaled = (value: { toString(): string }) => parseQuantity(value.toString()) ?? 0n;
const percentText = (bp: number) => `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 1).replace('.', ',')}%`;
const vnDate = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

/** M12-10 (docs/58 mục A.4.2): ba kiểu so. */
export const COMPARE_KINDS = ['HIEN_TAI_THUC_TE', 'HIEN_TAI_BASELINE', 'BASELINE_THUC_TE'] as const;
export type CompareKind = (typeof COMPARE_KINDS)[number];
export const COMPARE_KIND_LABELS: Record<CompareKind, string> = {
  HIEN_TAI_THUC_TE: 'Kế hoạch hiện tại so với thực tế',
  HIEN_TAI_BASELINE: 'Kế hoạch hiện tại so với baseline',
  BASELINE_THUC_TE: 'Baseline so với thực tế',
};

export interface ProgressOptions {
  /** Kiểu so; không gửi thì: có baseline (được chọn hoặc đã duyệt mới nhất) → baseline – thực tế, không thì hiện tại – thực tế. */
  kieuSo?: CompareKind;
  /** Người xem — để tính cột tiền theo quyền xem đơn giá. Không có thì cột tiền luôn `null`. */
  me?: UserContext;
}

/**
 * Tình hình thực hiện tại ngày `at`. `baselineId`: baseline đem ra so (phải thuộc bản tiến độ); không gửi thì lấy baseline ĐÃ
 * DUYỆT mới nhất; chưa có baseline đã duyệt thì so với ngày kế hoạch hiện tại. Kết quả luôn nói rõ đang so với gì.
 */
export async function scheduleProgress(prisma: PrismaService, scoped: ScopedPrisma, schedule: ScheduleRow, at: Date, baselineId?: string, options: ProgressOptions = {}) {
  const inputs = (await loadScheduleInputs(prisma, scoped, [schedule], at)).get(schedule.id)!;
  return progressFrom(prisma, scoped, schedule, at, inputs, baselineId, options);
}

/**
 * RS-2312c: tình hình thực hiện của NHIỀU bản tiến độ một lần (cách tính mặc định, như `scheduleProgress(prisma, scoped, schedule, at)`):
 * nạp dữ liệu qua `loadScheduleInputs` một lần rồi tính từng bản bằng đúng `progressFrom`, nên số không lệch với khi xem một bản.
 */
export async function scheduleProgresses(prisma: PrismaService, scoped: ScopedPrisma, schedules: readonly ScheduleRow[], at: Date) {
  const out = new Map<string, Awaited<ReturnType<typeof progressFrom>>>();
  if (!schedules.length) return out;
  const inputs = await loadScheduleInputs(prisma, scoped, schedules, at);
  for (const schedule of schedules) out.set(schedule.id, await progressFrom(prisma, scoped, schedule, at, inputs.get(schedule.id)!));
  return out;
}

/**
 * GL-8g (docs/48 mục 4.3): nạp dữ liệu tính tình hình của NHIỀU bản tiến độ một lần — mỗi bảng đọc một lần cho cả danh sách (không
 * truy vấn lặp theo từng bản tiến độ) rồi chia về từng bản. `scheduleProgress` (một bản) cũng nạp qua hàm này nên hai đường cùng số.
 * Nạp sẵn dòng của baseline ĐÃ DUYỆT mới nhất (baseline mặc định) và tên người chụp, người duyệt của nó.
 */
async function loadScheduleInputs(prisma: PrismaService, scoped: ScopedPrisma, schedules: readonly ScheduleRow[], at: Date) {
  const scheduleIds = schedules.map((s) => s.id);
  const contractIds = [...new Set(schedules.flatMap((s) => (s.contractId ? [s.contractId] : [])))];
  const projectIds = [...new Set(schedules.map((s) => s.projectId))];
  const [calendars, tasksAll, dependenciesAll, baselinesAll, boqs, diaryLinesOf, wbsAll] = await Promise.all([
    projectCalendars(prisma, scoped, projectIds),
    scoped.scheduleTask.findMany({ where: { scheduleId: { in: scheduleIds } }, include: { quantities: true, manualLogs: { select: { percentBp: true, recordedDate: true, createdAt: true } } } }),
    scoped.scheduleDependency.findMany({ where: { scheduleId: { in: scheduleIds } } }),
    scoped.scheduleBaseline.findMany({ where: { scheduleId: { in: scheduleIds } }, orderBy: { seq: 'asc' } }),
    currentBoqs(scoped, contractIds),
    confirmedWorkLinesMany(scoped, contractIds, at),
    scoped.wbsNode.findMany({ where: { projectId: { in: projectIds } }, select: { id: true, parentId: true, projectId: true } }),
  ]);
  const defaultBaselines = schedules.flatMap((s) => baselinesAll.filter((b) => b.scheduleId === s.id && b.status === 'DA_DUYET').slice(-1));
  const defaultLines = defaultBaselines.length ? await scoped.scheduleBaselineTask.findMany({ where: { baselineId: { in: defaultBaselines.map((b) => b.id) } } }) : [];
  const names = await userNames(prisma, defaultBaselines.flatMap((b) => [b.capturedById, b.approvedById]));
  // Mốc hợp đồng chỉ của chính dự án của bản tiến độ (như khi đọc từng bản); chỉ đọc khi có công việc gắn mốc.
  const milestoneProjects = [...new Set(schedules.filter((s) => tasksAll.some((t) => t.scheduleId === s.id && t.milestoneId !== null)).map((s) => s.projectId))];
  const milestonesAll = milestoneProjects.length ? await milestoneRows(scoped, { projectId: { in: milestoneProjects } }, at) : [];
  return new Map(
    schedules.map((schedule) => {
      const baselines = baselinesAll.filter((b) => b.scheduleId === schedule.id);
      const defaultBaseline = baselines.filter((b) => b.status === 'DA_DUYET').at(-1) ?? null;
      return [schedule.id, {
        ...calendars.get(schedule.projectId)!,
        tasks: tasksAll.filter((t) => t.scheduleId === schedule.id),
        dependencies: dependenciesAll.filter((d) => d.scheduleId === schedule.id),
        baselines,
        boq: schedule.contractId ? boqs.get(schedule.contractId)! : (new Map() as Map<string, BoqInfo>),
        diaryLines: schedule.contractId ? diaryLinesOf.get(schedule.contractId)! : [],
        wbsNodes: wbsAll.filter((n) => n.projectId === schedule.projectId),
        milestones: new Map(milestonesAll.filter((m) => m.projectId === schedule.projectId).map((m) => [m.id, m])),
        defaultBaseline: defaultBaseline ? { id: defaultBaseline.id, lines: defaultLines.filter((l) => l.baselineId === defaultBaseline.id), names } : null,
      }] as const;
    }),
  );
}

type ScheduleInputs = NonNullable<ReturnType<Awaited<ReturnType<typeof loadScheduleInputs>>['get']>>;

async function progressFrom(prisma: PrismaService, scoped: ScopedPrisma, schedule: ScheduleRow, at: Date, inputs: ScheduleInputs, baselineId?: string, options: ProgressOptions = {}) {
  const { calendar, config, view: lich, tasks, dependencies, baselines, boq, diaryLines, wbsNodes, milestones } = inputs;
  let baseline = baselines.filter((b) => b.status === 'DA_DUYET').at(-1) ?? null;
  if (baselineId) {
    baseline = (zUuid.safeParse(baselineId).success && baselines.find((b) => b.id === baselineId)) || null;
    if (!baseline) throw new NotFoundException('Không tìm thấy baseline của bản tiến độ này.');
  }
  const kieuSo: CompareKind = options.kieuSo ?? (baseline ? 'BASELINE_THUC_TE' : 'HIEN_TAI_THUC_TE');
  if (kieuSo !== 'HIEN_TAI_THUC_TE' && !baseline) throw new BadRequestException('Bản tiến độ chưa có baseline đã duyệt nên chưa so với baseline được. Hãy chọn baseline hoặc so kế hoạch hiện tại với thực tế.');
  if (kieuSo === 'HIEN_TAI_THUC_TE') baseline = null;
  // Kiểu 1, 2: % kế hoạch theo ngày kế hoạch hiện tại; kiểu 3: theo ngày của baseline.
  const planFromBaseline = kieuSo === 'BASELINE_THUC_TE';
  const preloaded = baseline && inputs.defaultBaseline?.id === baseline.id ? inputs.defaultBaseline : null;
  const baselineLines = baseline ? new Map((preloaded ? preloaded.lines : await scoped.scheduleBaselineTask.findMany({ where: { baselineId: baseline.id } })).map((l) => [l.taskKey, l])) : new Map();
  const names = preloaded ? preloaded.names : await userNames(prisma, baseline ? [baseline.capturedById, baseline.approvedById] : []);

  // Khối lượng nhật ký đã xác nhận đến ngày xem, chia về công việc theo dòng BOQ (và hạng mục khi một dòng gắn nhiều việc).
  const allocation = allocateDiaryLines(tasks.flatMap((t) => t.quantities.map((q) => ({ taskId: t.id, lineKey: q.boqLineKey, wbsNodeId: t.wbsNodeId }))), diaryLines, new Map(wbsNodes.map((n) => [n.id, n.parentId])));

  const prepared = tasks.map((t) => {
    const base = baselineLines.get(t.taskKey) as { plannedStart: Date; plannedEnd: Date } | undefined;
    const start = (planFromBaseline ? base?.plannedStart : undefined) ?? t.plannedStart;
    const end = (planFromBaseline ? base?.plannedEnd : undefined) ?? t.plannedEnd;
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
  const money = await moneyColumns(scoped, schedule, at, options.me, prepared.map((p) => ({ id: p.task.id, parentId: p.task.parentId, lines: p.task.quantities.map((q) => ({ lineKey: q.boqLineKey, planned: scaled(q.plannedQuantity), done: (p.perLine?.get(q.boqLineKey) ?? []).reduce((sum, e) => sum + e.quantity, 0n) })) })));

  const cpm = computeCpm(
    calendar,
    tasks.map((t) => ({ id: t.id, kind: t.kind, parentId: t.parentId, plannedStart: t.plannedStart, plannedEnd: t.plannedEnd })),
    dependencies.map((d) => ({ predecessorId: d.predecessorId, successorId: d.successorId, kind: d.kind, lagDays: d.lagDays })),
  );
  if (cpm.cycle) canhBao.push('Phụ thuộc đang thành vòng nên chưa tính được đường găng.');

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
    const hasLines = t.kind !== 'TOM_TAT' && t.quantities.length > 0;
    const col = scheduleColumns(calendar, { kind: t.kind, start: p.progress.start, end: p.progress.end, duration: p.progress.duration, actualBp: r.actualBp, plannedBp: r.plannedBp, planned: hasLines ? p.progress.planned : null, done: hasLines ? p.progress.done : null }, at);
    const amount = money.byTask.get(t.id) ?? null;
    return {
      id: t.id, taskKey: t.taskKey, ma: t.wbsCode ?? number, ten: t.name, chaId: t.parentId, cap: level, loai: t.kind, gang: t.critical, gangTinh: cpm.byId.get(t.id)?.critical ?? false, duThoiGianNgay: cpm.byId.get(t.id)?.totalFloatDays ?? null, hangMucId: t.wbsNodeId,
      batDau: t.plannedStart, ketThuc: t.plannedEnd, thoiLuongNgay: taskDuration(calendar, t),
      baselineBatDau: p.base?.plannedStart ?? null, baselineKetThuc: p.base?.plannedEnd ?? null, coTrongBaseline: baseline ? Boolean(p.base) : null,
      lechKetThucNgay: p.base ? daysBetween(p.base.plannedEnd, t.plannedEnd) : null, lechBatDauNgay: p.base ? daysBetween(p.base.plannedStart, t.plannedStart) : null,
      // M12-10: cột mới tại ngày xem (theo ngày kế hoạch đang so).
      soNgayDaQua: col.soNgayDaQua, soNgayDat: col.soNgayDat, chenhLechNgay: col.chenhLechNgay,
      khoiLuongKeHoach: hasLines ? formatQuantity(p.progress.planned) : null, khoiLuongCanDat: col.khoiLuongCanDat === null ? null : formatQuantity(col.khoiLuongCanDat),
      khoiLuongThucTe: hasLines ? formatQuantity(p.progress.done) : null, chenhLechKhoiLuong: col.chenhLechKhoiLuong === null ? null : formatQuantity(col.chenhLechKhoiLuong),
      thanhTienKeHoach: amount?.keHoach ?? null, thanhTienThucTe: amount?.thucTe ?? null, thanhTienConLai: amount ? amount.keHoach - amount.thucTe : null,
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
    kieuSo, moTaKieuSo: `${COMPARE_KIND_LABELS[kieuSo]}${baseline ? ` (${baseline.name})` : ''}`, xemDuocTien: money.visible,
    nguong: { chamVangDiem: thresholds.vangDiem, chamDoDiem: thresholds.doDiem },
    tongHop: {
      tyLeThucTePhanVan: total('actualBp'), tyLeKeHoachPhanVan: total('plannedBp'), chenhLechPhanVan: total('actualBp') - total('plannedBp'),
      thanhTienKeHoach: money.total?.keHoach ?? null, thanhTienThucTe: money.total?.thucTe ?? null, thanhTienConLai: money.total ? money.total.keHoach - money.total.thucTe : null,
      soViecCham: leaves.filter((r) => r.mucCham).length, soViecChamDo: leaves.filter((r) => r.mucCham === 'DO').length, soMocNguyCoTre: rows.filter((r) => r.mocHopDong?.nguyCoTre).length,
      soViecDuongGang: rows.filter((r) => r.gangTinh && r.loai !== 'TOM_TAT').length,
    },
    congViec: rows, phuThuocViPham, canhBao: [...new Set(canhBao)],
    ghiChu: '% kế hoạch tính tuyến tính theo ngày làm việc (số ngày làm việc đã qua ÷ thời lượng). % thực tế theo khối lượng chỉ tính nhật ký đã xác nhận.',
  };
}

type AmountPair = { keHoach: Money; thucTe: Money };

/**
 * M12-10: thành tiền kế hoạch, thực tế của từng việc = khối lượng × đơn giá hợp đồng của phiên bản HIỆU LỰC tại ngày xem, làm
 * tròn từng dòng theo quy tắc làm tròn của hợp đồng (lineAmount) rồi cộng. Việc tóm tắt = tổng các việc con có dòng khối lượng.
 * Che như BOQ: không có người xem, không xem được đơn giá (giao thầu thiếu XEM_DON_GIA_GIAO_THAU), chưa có phiên bản hiệu lực,
 * hoặc một dòng không có trong phiên bản đó → `null` (không đoán số).
 */
async function moneyColumns(scoped: ScopedPrisma, schedule: ScheduleRow, at: Date, me: UserContext | undefined, tasks: { id: string; parentId: string | null; lines: { lineKey: string; planned: bigint; done: bigint }[] }[]) {
  const none = { visible: false, byTask: new Map<string, AmountPair | null>(), total: null as AmountPair | null };
  if (!me || !schedule.contractId) return none;
  const contract = await scoped.contract.findUnique({ where: { id: schedule.contractId }, select: { id: true, direction: true, projectId: true, roundingMode: true, roundingUnit: true } });
  if (!contract || !canSeeContractPriceTotals(outputContextFor(me), contract)) return none;
  const version = await effectiveVersionAt(scoped, contract.id, at);
  const keys = [...new Set(tasks.flatMap((t) => t.lines.map((l) => l.lineKey)))];
  const prices = new Map(version && keys.length ? (await scoped.boqLine.findMany({ where: { versionId: version.id, lineKey: { in: keys } }, select: { lineKey: true, unitPrice: true } })).map((l) => [l.lineKey, l.unitPrice]) : []);
  const rule = roundingRuleOf(contract);
  const own = new Map<string, AmountPair | null | undefined>();
  for (const t of tasks) {
    if (!t.lines.length) continue;
    let pair: AmountPair | null = { keHoach: 0n, thucTe: 0n };
    for (const l of t.lines) {
      const price = prices.get(l.lineKey);
      if (price === undefined) { pair = null; break; }
      pair.keHoach += lineAmount(l.planned, price, rule);
      pair.thucTe += lineAmount(l.done, price, rule);
    }
    own.set(t.id, pair);
  }
  const children = new Map<string, string[]>();
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) if (t.parentId && ids.has(t.parentId)) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t.id]);
  const byTask = new Map<string, AmountPair | null>();
  const visiting = new Set<string>();
  // undefined = việc không có dòng khối lượng nào (kể cả việc con): không có cột tiền.
  const sum = (id: string): AmountPair | null | undefined => {
    if (byTask.has(id)) return byTask.get(id);
    const kids = visiting.has(id) ? [] : (children.get(id) ?? []);
    visiting.add(id);
    let value: AmountPair | null | undefined = own.get(id);
    for (const k of kids) {
      const v = sum(k);
      if (v === undefined) continue;
      if (v === null || value === null) value = null;
      else value = { keHoach: (value?.keHoach ?? 0n) + v.keHoach, thucTe: (value?.thucTe ?? 0n) + v.thucTe };
    }
    visiting.delete(id);
    if (value !== undefined) byTask.set(id, value);
    return value;
  };
  let total: AmountPair | null | undefined;
  for (const t of tasks) {
    const v = sum(t.id);
    if (t.parentId && ids.has(t.parentId)) continue;
    if (v === undefined) continue;
    total = v === null || total === null ? null : { keHoach: (total?.keHoach ?? 0n) + v.keHoach, thucTe: (total?.thucTe ?? 0n) + v.thucTe };
  }
  return { visible: true, byTask, total: total ?? null };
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
  // GL-8g: nạp dữ liệu mọi bản tiến độ một lần (không truy vấn lặp theo bản), tính từng bản bằng đúng hàm của trang tiến độ.
  const inputs = schedules.length ? await loadScheduleInputs(prisma, scoped, schedules, at) : new Map<string, ScheduleInputs>();
  for (const schedule of schedules) {
    const progress = await progressFrom(prisma, scoped, schedule, at, inputs.get(schedule.id)!);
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
