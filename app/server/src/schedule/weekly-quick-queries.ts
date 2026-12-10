// SX-10 (docs/73): truy vấn và dựng bảng báo cáo tuần nhanh cho một dự án.
// - Tái sử dụng WbsNode (M1), Schedule/ScheduleTaskQuantity (M12), PeriodPlan tuần đã giao (M12-13), BoqLine (M1), SiteDiary đã xác nhận (M2).
// - Không đọc và không trả đơn giá hay số tiền.
// - Chống cộng trùng giữa nhật ký thi công và báo cáo tuần nhanh trong cùng một tuần: với mỗi tuần trước tuần đang báo cáo,
//   ưu tiên khối lượng của báo cáo tuần nhanh đã gửi/xác nhận (nếu có dòng của hạng mục đó); tuần chưa có báo cáo tuần nhanh
//   thì lấy khối lượng nhật ký thi công đã xác nhận.
import { NotFoundException } from '@nestjs/common';
import { can, type UserContext } from '../access/user-context.js';
import { zUuid } from '../common/validation.js';
import { effectiveVersionAt } from '../contracts/versioning.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';
import { parseQuantity } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { parseWeekParam, type WeekWindow } from '../reports/catalog/weekly-project-calc.js';
import { periodForDate } from '../work/periodic-report-schedule.js';
import { addDays, splitQuantityByWorkdays } from './period-plan-calc.js';
import { outline, taskDuration } from './schedule-calc.js';
import { projectCalendar } from './schedule-queries.js';
import {
  buildQuickItemKey,
  computeWeeklyQuickBoard,
  FORECAST_WINDOW_WEEKS,
  type RecentWeekActual,
  type WeeklyQuickCalcItem,
} from './weekly-quick-calc.js';

const scaled = (value: { toString(): string } | null | undefined): bigint =>
  value ? (parseQuantity(value.toString()) ?? 0n) : 0n;

const iso = (d: Date): string => d.toISOString().slice(0, 10);

interface BoqMeta {
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  quantity: bigint;
  wbsNodeId: string | null;
}

/** Đọc BOQ hiện hành của hợp đồng mà KHÔNG đọc đơn giá hay thành tiền. */
async function loadContractBoqNoPrice(scoped: ScopedPrisma, contractId: string, at: Date): Promise<Map<string, BoqMeta>> {
  const version =
    (await effectiveVersionAt(scoped, contractId, at)) ??
    (await scoped.contractVersion.findFirst({
      where: { contractId, status: { not: 'HUY' } },
      orderBy: { seq: 'desc' },
    }));
  if (!version) return new Map();
  const rows = await scoped.boqLine.findMany({
    where: { versionId: version.id },
    select: { lineKey: true, code: true, description: true, unit: true, quantity: true, wbsNodeId: true },
  });
  return new Map(
    rows.map((r) => [
      r.lineKey,
      {
        lineKey: r.lineKey,
        code: r.code,
        description: r.description,
        unit: r.unit,
        quantity: scaled(r.quantity),
        wbsNodeId: r.wbsNodeId,
      },
    ]),
  );
}

/** Nhật ký đã xác nhận (loại bản đã bị bản đính chính xác nhận thay thế) đến hết ngày `toDate`. */
async function loadConfirmedDiariesUpTo(scoped: ScopedPrisma, projectId: string, toDate: Date) {
  const superseded = await scoped.siteDiary.findMany({
    where: { projectId, status: 'DA_XAC_NHAN', correctsDiaryId: { not: null } },
    select: { correctsDiaryId: true },
  });
  const skip = superseded.map((d) => d.correctsDiaryId!).filter(Boolean);
  return scoped.siteDiary.findMany({
    where: {
      projectId,
      status: 'DA_XAC_NHAN',
      date: { lte: toDate },
      ...(skip.length ? { id: { notIn: skip } } : {}),
    },
    include: { workLines: { orderBy: { sortOrder: 'asc' } } },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
  });
}

/** Kế hoạch tuần đã giao/đóng ưu tiên hợp đồng nhận thầu của đúng tuần [fromDate, toDate]. */
async function loadIssuedWeekPlan(scoped: ScopedPrisma, projectId: string, fromDate: Date, toDate: Date) {
  const plans = await scoped.periodPlan.findMany({
    where: {
      projectId,
      kind: 'TUAN',
      fromDate,
      toDate,
      status: { in: ['DA_GIAO', 'DA_DONG'] },
    },
    include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
    orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
  });
  if (!plans.length) return null;
  const contracts = await scoped.contract.findMany({
    where: { id: { in: [...new Set(plans.map((p) => p.contractId))] } },
    select: { id: true, direction: true },
  });
  const dirById = new Map(contracts.map((c) => [c.id, c.direction]));
  return plans.find((p) => dirById.get(p.contractId) === 'NHAN_THAU') ?? plans[0];
}

export function canEditWeeklyQuick(me: UserContext, projectId: string): boolean {
  return can(me, 'NHAT_KY_LAP', projectId) || can(me, 'TIEN_DO_SUA', projectId);
}

export function canConfirmWeeklyQuick(me: UserContext, projectId: string): boolean {
  return can(me, 'NHAT_KY_XAC_NHAN', projectId) || can(me, 'TIEN_DO_DUYET', projectId);
}

export async function weeklyQuickReportOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success
    ? await scoped.weeklyQuickReport.findUnique({
        where: { id },
        include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      })
    : null;
  if (!row) throw new NotFoundException('Không tìm thấy báo cáo tuần nhanh.');
  return row;
}

interface ItemSeed {
  itemKey: string;
  wbsNodeId: string | null;
  boqLineKey: string | null;
  boqCode: string | null;
  description: string;
  unit: string | null;
  source: WeeklyQuickCalcItem['source'];
  weekPlan: bigint | null;
  cumulativePlanToWeek: bigint | null;
  totalPlan: bigint | null;
  manualTotalPlan: bigint | null;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  durationWorkdays: number;
  reportedThisWeek: bigint;
  hasSavedLine: boolean;
  note: string | null;
  order: number;
}

/**
 * Dựng khung báo cáo tuần nhanh đầy đủ (kế hoạch so với thực tế và dự báo ngày xong ước tính) cho một dự án và tuần ISO.
 */
export async function buildWeeklyQuickWeekView(
  prisma: PrismaService,
  scoped: ScopedPrisma,
  me: UserContext,
  projectId: string,
  week: WeekWindow,
) {
  const fromDate = new Date(`${week.from}T00:00:00.000Z`);
  const toDate = new Date(`${week.to}T00:00:00.000Z`);

  const [project, wbsNodes, { calendar }, activeSchedule, issuedWeekPlan, savedReport, priorReports, confirmedDiaries, mainContract] =
    await Promise.all([
      scoped.project.findUnique({ where: { id: projectId }, select: { id: true, code: true, name: true } }),
      scoped.wbsNode.findMany({
        where: { projectId },
        select: { id: true, parentId: true, code: true, name: true, kind: true, sortOrder: true },
        orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      }),
      projectCalendar(prisma, scoped, projectId),
      scoped.schedule.findFirst({
        where: { projectId, status: 'DANG_DUNG' },
        orderBy: { createdAt: 'asc' },
        select: { id: true, contractId: true, name: true },
      }),
      loadIssuedWeekPlan(scoped, projectId, fromDate, toDate),
      scoped.weeklyQuickReport.findUnique({
        where: { projectId_weekKey: { projectId, weekKey: week.periodKey } },
        include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      }),
      scoped.weeklyQuickReport.findMany({
        where: { projectId, fromDate: { lt: fromDate }, status: { in: ['DA_GUI', 'DA_XAC_NHAN'] } },
        include: { lines: true },
        orderBy: { fromDate: 'asc' },
      }),
      loadConfirmedDiariesUpTo(scoped, projectId, toDate),
      scoped.contract.findFirst({
        where: { projectId, direction: 'NHAN_THAU' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      }),
    ]);

  if (!project) throw new NotFoundException('Không tìm thấy dự án.');

  const wbsById = new Map(wbsNodes.map((n) => [n.id, n]));
  const wbsNameOf = (wbsNodeId: string | null) => {
    if (!wbsNodeId) return 'Chung / chưa gắn hạng mục';
    const node = wbsById.get(wbsNodeId);
    return node ? `${node.code} – ${node.name}` : 'Chung / chưa gắn hạng mục';
  };

  // Nạp BOQ không đơn giá từ hợp đồng của bản tiến độ, kế hoạch tuần hoặc hợp đồng nhận thầu chính.
  const boqContractIds = new Set<string>();
  if (activeSchedule?.contractId) boqContractIds.add(activeSchedule.contractId);
  if (issuedWeekPlan?.contractId) boqContractIds.add(issuedWeekPlan.contractId);
  if (mainContract?.id) boqContractIds.add(mainContract.id);
  const boqAll = new Map<string, BoqMeta>();
  for (const contractId of boqContractIds) {
    const map = await loadContractBoqNoPrice(scoped, contractId, toDate);
    for (const [k, v] of map) if (!boqAll.has(k)) boqAll.set(k, v);
  }

  // Gom các dòng ứng viên theo itemKey (ưu tiên: Tiến độ đang dùng -> Kế hoạch tuần đã giao -> BOQ -> Hạng mục WBS).
  const seeds = new Map<string, ItemSeed>();
  let nextOrder = 0;

  const ensureSeed = (init: Omit<ItemSeed, 'order' | 'reportedThisWeek' | 'hasSavedLine' | 'note' | 'manualTotalPlan'>) => {
    const existing = seeds.get(init.itemKey);
    if (existing) return existing;
    const created: ItemSeed = {
      ...init,
      manualTotalPlan: null,
      reportedThisWeek: 0n,
      hasSavedLine: false,
      note: null,
      order: nextOrder++,
    };
    seeds.set(init.itemKey, created);
    return created;
  };

  // 1) Nguồn tiến độ đang dùng (Schedule + ScheduleTaskQuantity)
  if (activeSchedule) {
    const tasks = await scoped.scheduleTask.findMany({
      where: { scheduleId: activeSchedule.id },
      include: { quantities: true },
    });
    for (const { task } of outline(tasks)) {
      if (task.kind === 'TOM_TAT' || !task.quantities.length) continue;
      const duration = taskDuration(calendar, task);
      for (const q of task.quantities) {
        const totalQty = scaled(q.plannedQuantity);
        if (totalQty <= 0n) continue;
        const boq = boqAll.get(q.boqLineKey);
        const wbsNodeId = task.wbsNodeId ?? boq?.wbsNodeId ?? null;
        const description = boq?.description ? boq.description : task.name;
        const unit = boq?.unit ?? null;
        const itemKey = buildQuickItemKey({ wbsNodeId, boqLineKey: q.boqLineKey, description, unit });
        const split = splitQuantityByWorkdays(
          { plannedStart: task.plannedStart, plannedEnd: task.plannedEnd, plannedQuantity: totalQty },
          { from: fromDate, to: toDate, kind: 'TUAN' },
          calendar,
        );
        // Khối lượng kế hoạch lũy kế đến cuối tuần: phần trước tuần + phần trong tuần (nếu đã qua ngày kết thúc task thì = totalQty).
        const cumPlan =
          toDate.getTime() >= task.plannedEnd.getTime()
            ? totalQty
            : split.scheduledBefore + split.quantity;

        const prev = seeds.get(itemKey);
        if (prev) {
          prev.totalPlan = (prev.totalPlan ?? 0n) + totalQty;
          prev.weekPlan = (prev.weekPlan ?? 0n) + split.quantity;
          prev.cumulativePlanToWeek = (prev.cumulativePlanToWeek ?? 0n) + cumPlan;
          prev.durationWorkdays += duration;
          if (!prev.plannedStart || task.plannedStart < prev.plannedStart) prev.plannedStart = task.plannedStart;
          if (!prev.plannedEnd || task.plannedEnd > prev.plannedEnd) prev.plannedEnd = task.plannedEnd;
        } else {
          ensureSeed({
            itemKey,
            wbsNodeId,
            boqLineKey: q.boqLineKey,
            boqCode: boq?.code ?? null,
            description: boq?.description ?? task.name,
            unit,
            source: 'TIEN_DO',
            weekPlan: split.quantity,
            cumulativePlanToWeek: cumPlan,
            totalPlan: totalQty,
            plannedStart: task.plannedStart,
            plannedEnd: task.plannedEnd,
            durationWorkdays: duration,
          });
        }
      }
    }
  }

  // 2) Nguồn kế hoạch tuần đã giao (PeriodPlan loại TUAN): ghi đè kế hoạch tuần (hoặc thêm dòng mới nếu ngoài tiến độ).
  if (issuedWeekPlan) {
    const planWeekSum = new Map<string, bigint>();
    for (const pl of issuedWeekPlan.lines) {
      const boq = pl.boqLineKey ? boqAll.get(pl.boqLineKey) : undefined;
      const wbsNodeId = pl.wbsNodeId ?? boq?.wbsNodeId ?? null;
      const description = pl.description?.trim() || boq?.description || '(Chưa ghi nội dung)';
      const unit = pl.unit?.trim() || boq?.unit || null;
      const itemKey = buildQuickItemKey({ wbsNodeId, boqLineKey: pl.boqLineKey, description, unit });
      const qty = scaled(pl.plannedQuantity);
      planWeekSum.set(itemKey, (planWeekSum.get(itemKey) ?? 0n) + qty);
      if (!seeds.has(itemKey)) {
        ensureSeed({
          itemKey,
          wbsNodeId,
          boqLineKey: pl.boqLineKey,
          boqCode: boq?.code ?? null,
          description,
          unit,
          source: 'KE_HOACH_TUAN',
          weekPlan: 0n,
          cumulativePlanToWeek: null,
          totalPlan: boq ? boq.quantity : null,
          plannedStart: fromDate,
          plannedEnd: toDate,
          durationWorkdays: 0,
        });
      }
    }
    for (const [key, qty] of planWeekSum) {
      const s = seeds.get(key);
      if (s) s.weekPlan = qty;
    }
  }

  // 3) Fallback khi dự án chưa có tiến độ lẫn kế hoạch tuần: lấy từ BOQ hợp đồng nhận thầu, hoặc danh sách hạng mục WBS lá.
  if (seeds.size === 0 && boqAll.size > 0) {
    for (const boq of boqAll.values()) {
      const itemKey = buildQuickItemKey({
        wbsNodeId: boq.wbsNodeId,
        boqLineKey: boq.lineKey,
        description: boq.description,
        unit: boq.unit,
      });
      ensureSeed({
        itemKey,
        wbsNodeId: boq.wbsNodeId,
        boqLineKey: boq.lineKey,
        boqCode: boq.code,
        description: boq.description,
        unit: boq.unit,
        source: 'BOQ',
        weekPlan: null,
        cumulativePlanToWeek: null,
        totalPlan: boq.quantity > 0n ? boq.quantity : null,
        plannedStart: null,
        plannedEnd: null,
        durationWorkdays: 0,
      });
    }
  }

  if (seeds.size === 0 && wbsNodes.length > 0) {
    const parentIds = new Set(wbsNodes.map((n) => n.parentId).filter((id): id is string => id !== null));
    const leaves = wbsNodes.filter((n) => !parentIds.has(n.id));
    for (const node of leaves.length ? leaves : wbsNodes) {
      const itemKey = buildQuickItemKey({ wbsNodeId: node.id, boqLineKey: null, description: node.name, unit: null });
      ensureSeed({
        itemKey,
        wbsNodeId: node.id,
        boqLineKey: null,
        boqCode: null,
        description: node.name,
        unit: null,
        source: 'HANG_MUC',
        weekPlan: null,
        cumulativePlanToWeek: null,
        totalPlan: null,
        plannedStart: null,
        plannedEnd: null,
        durationWorkdays: 0,
      });
    }
  }

  // 4) Gom nhật ký thi công đã xác nhận theo từng tuần (tuần hiện tại + các tuần trước).
  const diaryThisWeekByKey = new Map<string, bigint>();
  const priorDiaryByWeekAndKey = new Map<string, { from: Date; to: Date; byKey: Map<string, bigint> }>();

  for (const diary of confirmedDiaries) {
    const dIso = iso(diary.date);
    const dWeek = periodForDate('TUAN', dIso);
    const isCurrentWeek = dWeek.periodKey === week.periodKey;
    for (const wl of diary.workLines) {
      const qty = scaled(wl.quantity);
      if (qty <= 0n) continue;
      const itemKey = buildQuickItemKey({
        wbsNodeId: wl.wbsNodeId,
        boqLineKey: wl.boqLineKey,
        description: wl.description,
        unit: wl.unit,
      });
      if (isCurrentWeek) {
        diaryThisWeekByKey.set(itemKey, (diaryThisWeekByKey.get(itemKey) ?? 0n) + qty);
      } else if (diary.date.getTime() < fromDate.getTime()) {
        let bucket = priorDiaryByWeekAndKey.get(dWeek.periodKey);
        if (!bucket) {
          bucket = {
            from: new Date(`${dWeek.from}T00:00:00.000Z`),
            to: new Date(`${dWeek.to}T00:00:00.000Z`),
            byKey: new Map(),
          };
          priorDiaryByWeekAndKey.set(dWeek.periodKey, bucket);
        }
        bucket.byKey.set(itemKey, (bucket.byKey.get(itemKey) ?? 0n) + qty);
      }
    }
  }

  // 5) Đưa các dòng đã lưu trong báo cáo tuần hiện tại (nếu có) và dòng tùy chỉnh từ các tuần trước vào seeds.
  if (savedReport) {
    for (const line of savedReport.lines) {
      const boq = line.boqLineKey ? boqAll.get(line.boqLineKey) : undefined;
      const seed = ensureSeed({
        itemKey: line.itemKey,
        wbsNodeId: line.wbsNodeId,
        boqLineKey: line.boqLineKey,
        boqCode: boq?.code ?? null,
        description: line.description,
        unit: line.unit,
        source: 'TU_NHAP',
        weekPlan: null,
        cumulativePlanToWeek: null,
        totalPlan: null,
        plannedStart: null,
        plannedEnd: null,
        durationWorkdays: 0,
      });
      seed.reportedThisWeek = scaled(line.reportedQuantity);
      seed.hasSavedLine = true;
      seed.note = line.note;
      if (line.unit) seed.unit = line.unit;
      if (line.description.trim()) seed.description = line.description;
      if (line.manualTotalPlan !== null) {
        const manual = scaled(line.manualTotalPlan);
        seed.manualTotalPlan = manual;
        if (seed.totalPlan === null) seed.totalPlan = manual;
      }
    }
  }

  // Nếu báo cáo tuần này chưa lưu mà có dòng custom từ tuần trước, mang tổng kế hoạch nhập tay gần nhất sang để liền mạch.
  const latestManualPlanByKey = new Map<string, bigint>();
  for (const pr of priorReports) {
    for (const line of pr.lines) {
      if (line.manualTotalPlan !== null) {
        latestManualPlanByKey.set(line.itemKey, scaled(line.manualTotalPlan));
      }
      if (!seeds.has(line.itemKey) && scaled(line.reportedQuantity) > 0n) {
        const boq = line.boqLineKey ? boqAll.get(line.boqLineKey) : undefined;
        ensureSeed({
          itemKey: line.itemKey,
          wbsNodeId: line.wbsNodeId,
          boqLineKey: line.boqLineKey,
          boqCode: boq?.code ?? null,
          description: line.description,
          unit: line.unit,
          source: 'TU_NHAP',
          weekPlan: null,
          cumulativePlanToWeek: null,
          totalPlan: line.manualTotalPlan !== null ? scaled(line.manualTotalPlan) : boq ? boq.quantity : null,
          plannedStart: null,
          plannedEnd: null,
          durationWorkdays: 0,
        });
      }
    }
  }

  for (const seed of seeds.values()) {
    if (seed.manualTotalPlan === null && latestManualPlanByKey.has(seed.itemKey)) {
      const prevManual = latestManualPlanByKey.get(seed.itemKey)!;
      seed.manualTotalPlan = prevManual;
      if (seed.totalPlan === null) seed.totalPlan = prevManual;
    }
  }

  // 6) Tính lũy kế trước tuần và cửa sổ 3 tuần liền trước (không cộng trùng nhật ký và báo cáo tuần nhanh).
  const priorReportByWeek = new Map(
    priorReports.map((pr) => [
      pr.weekKey,
      {
        from: pr.fromDate,
        to: pr.toDate,
        byKey: new Map(pr.lines.map((l) => [l.itemKey, scaled(l.reportedQuantity)])),
      },
    ]),
  );

  const allPriorWeekMeta = new Map<string, { from: Date; to: Date }>();
  for (const [k, v] of priorReportByWeek) allPriorWeekMeta.set(k, { from: v.from, to: v.to });
  for (const [k, v] of priorDiaryByWeekAndKey) if (!allPriorWeekMeta.has(k)) allPriorWeekMeta.set(k, { from: v.from, to: v.to });
  const sortedPriorWeeks = [...allPriorWeekMeta.entries()].sort((a, b) => a[1].from.getTime() - b[1].from.getTime());

  // 3 tuần liền trước tuần hiện tại (để gộp cùng tuần hiện tại thành cửa sổ 4 tuần ước tính tốc độ).
  const recentWindowStart = addDays(fromDate, -7 * (FORECAST_WINDOW_WEEKS - 1));

  const calcItems: WeeklyQuickCalcItem[] = [...seeds.values()]
    .sort((a, b) => a.order - b.order)
    .map((seed) => {
      let actualBeforeWeek = 0n;
      const priorRecentWeeks: RecentWeekActual[] = [];
      for (const [wKey, meta] of sortedPriorWeeks) {
        const fromReport = priorReportByWeek.get(wKey)?.byKey.get(seed.itemKey);
        const fromDiary = priorDiaryByWeekAndKey.get(wKey)?.byKey.get(seed.itemKey);
        const weekQty = fromReport !== undefined ? fromReport : (fromDiary ?? 0n);
        actualBeforeWeek += weekQty;
        if (meta.from.getTime() >= recentWindowStart.getTime() && meta.to.getTime() < fromDate.getTime()) {
          priorRecentWeeks.push({ from: meta.from, to: meta.to, quantity: weekQty });
        }
      }
      const diaryThisWeek = diaryThisWeekByKey.get(seed.itemKey) ?? 0n;
      const wbsNode = seed.wbsNodeId ? wbsById.get(seed.wbsNodeId) : undefined;
      return {
        itemKey: seed.itemKey,
        wbsNodeId: seed.wbsNodeId,
        wbsCode: wbsNode?.code ?? null,
        wbsName: wbsNameOf(seed.wbsNodeId),
        boqLineKey: seed.boqLineKey,
        boqCode: seed.boqCode,
        description: seed.description,
        unit: seed.unit,
        source: seed.source,
        weekPlan: seed.weekPlan,
        cumulativePlanToWeek: seed.cumulativePlanToWeek,
        totalPlan: seed.totalPlan,
        manualTotalPlan: seed.manualTotalPlan,
        actualBeforeWeek,
        diaryThisWeek,
        reportedThisWeek: seed.reportedThisWeek,
        hasSavedLine: seed.hasSavedLine,
        plannedStart: seed.plannedStart,
        plannedEnd: seed.plannedEnd,
        durationWorkdays: seed.durationWorkdays,
        priorRecentWeeks,
        note: seed.note,
      };
    });

  const board = computeWeeklyQuickBoard(calendar, { from: fromDate, to: toDate }, calcItems);

  const userIds = savedReport
    ? [savedReport.authorId, savedReport.submittedById, savedReport.confirmedById]
    : [];
  const names = await userNames(prisma, userIds);

  const status = savedReport ? savedReport.status : 'CHUA_LAP';
  const canEdit = canEditWeeklyQuick(me, projectId);
  const canConfirm = canConfirmWeeklyQuick(me, projectId);

  return {
    id: savedReport?.id ?? null,
    duAnId: project.id,
    maDuAn: project.code,
    tenDuAn: project.name,
    tuan: { maKy: week.periodKey, tuNgay: week.from, denNgay: week.to },
    trangThai: status,
    ghiChu: savedReport?.note ?? null,
    lyDoTraLai: savedReport?.returnReason ?? null,
    nguoiLapId: savedReport?.authorId ?? null,
    nguoiLap: savedReport?.authorId ? (names.get(savedReport.authorId) ?? null) : null,
    nguoiGuiId: savedReport?.submittedById ?? null,
    nguoiGui: savedReport?.submittedById ? (names.get(savedReport.submittedById) ?? null) : null,
    guiLuc: savedReport?.submittedAt ?? null,
    nguoiXacNhanId: savedReport?.confirmedById ?? null,
    nguoiXacNhan: savedReport?.confirmedById ? (names.get(savedReport.confirmedById) ?? null) : null,
    xacNhanLuc: savedReport?.confirmedAt ?? null,
    capNhatLuc: savedReport?.updatedAt ?? null,
    coTienDoDangDung: Boolean(activeSchedule),
    tenBanTienDo: activeSchedule?.name ?? null,
    coKeHoachTuan: Boolean(issuedWeekPlan),
    tongHop: board.tongHop,
    dong: board.dong,
    hangMuc: wbsNodes.map((n) => ({ id: n.id, chaId: n.parentId, ma: n.code, ten: n.name })),
    thaoTac: {
      luu: canEdit && (status === 'CHUA_LAP' || status === 'NHAP'),
      gui: canEdit && status === 'NHAP',
      xacNhan: canConfirm && status === 'DA_GUI' && savedReport?.submittedById !== me.userId,
      traLai:
        (status === 'DA_GUI' && (canConfirm || savedReport?.submittedById === me.userId)) ||
        (status === 'DA_XAC_NHAN' && canConfirm),
    },
  };
}

/** Danh sách lịch sử báo cáo tuần nhanh đã lập của dự án (mới nhất trước). */
export async function listWeeklyQuickReports(
  prisma: PrismaService,
  scoped: ScopedPrisma,
  me: UserContext,
  projectId: string,
) {
  const rows = await scoped.weeklyQuickReport.findMany({
    where: { projectId },
    include: { lines: { select: { id: true, reportedQuantity: true } } },
    orderBy: [{ fromDate: 'desc' }, { createdAt: 'desc' }],
    take: 52,
  });
  const names = await userNames(
    prisma,
    rows.flatMap((r) => [r.authorId, r.submittedById, r.confirmedById]),
  );

  // Tính nhanh chỉ số tổng hợp cho từng tuần đã lưu (tối đa 52 tuần, phần lớn 1-12 tuần).
  const items = [];
  for (const r of rows) {
    const w = parseWeekParam(r.weekKey) ?? periodForDate('TUAN', iso(r.fromDate));
    const view = await buildWeeklyQuickWeekView(prisma, scoped, me, projectId, w);
    items.push({
      id: r.id,
      maTuan: r.weekKey,
      tuNgay: iso(r.fromDate),
      denNgay: iso(r.toDate),
      trangThai: r.status,
      soHangMuc: view.tongHop.soHangMuc,
      soHangMucDaDien: view.tongHop.soHangMucDaDien,
      tyLeLuyKeThucTePhanVan: view.tongHop.tyLeLuyKeThucTePhanVan,
      tyLeLuyKeKeHoachPhanVan: view.tongHop.tyLeLuyKeKeHoachPhanVan,
      duBaoNgayXong: view.tongHop.duBaoNgayXong,
      mucCanhBaoDuAn: view.tongHop.mucCanhBaoDuAn,
      nguoiLap: r.authorId ? (names.get(r.authorId) ?? null) : null,
      nguoiGui: r.submittedById ? (names.get(r.submittedById) ?? null) : null,
      nguoiXacNhan: r.confirmedById ? (names.get(r.confirmedById) ?? null) : null,
      capNhatLuc: r.updatedAt,
    });
  }
  return items;
}
