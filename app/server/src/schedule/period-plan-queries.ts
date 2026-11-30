// M12-13 (docs/58 mục A.3, A.4.5): truy vấn, so sánh thực hiện, tự đóng sau N ngày và xuất Excel cho kế hoạch kỳ.
// - Dùng lại hàm nhật ký đã xác nhận của M2 (confirmedWorkLines), hàm phân định dòng BOQ của M12-3 (allocateDiaryLines),
//   hàm lệnh dừng của M2 (stoppedWbs, PL-08), hàm phiên bản hợp đồng của M1 (effectiveVersionAt), module tiền (lineAmount,
//   roundingRuleOf), và lớp che đơn giá giao thầu (canSeeContractPriceTotals).
// - Không thêm công thức tính mới ngoài tổng hợp và % đạt làm tròn một lần qua achievementPercentBp().
import { NotFoundException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import type { UserContext } from '../access/user-context.js';
import { writeAudit } from '../common/audit.js';
import { zUuid } from '../common/validation.js';
import { effectiveVersionAt, today } from '../contracts/versioning.js';
import { confirmedWorkLines, stoppedWbs } from '../diary/diary-queries.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';
import type { Prisma } from '../generated/prisma/client.js';
import { formatQuantity, lineAmount, parseQuantity, roundingRuleOf, type RoundingRule } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import {
  achievementPercentBp, actualMeasureFor, shouldAutoClose,
  type PeriodPlanActualSource, type PeriodPlanKind, type PeriodPlanStatus,
} from './period-plan-calc.js';
import { allocateDiaryLines } from './schedule-progress.js';
import { scheduleConfig } from './schedule-queries.js';

/** Các trạng thái kỳ thanh toán thầu phụ được tính là "đã duyệt nội bộ" (M4-2). */
export const APPROVED_SUBCONTRACT_PAYMENT_STATUSES = ['DA_DUYET', 'DA_GUI', 'DUOC_CHAP_NHAN', 'DA_CHOT'] as const;

const scaled = (value: { toString(): string } | null | undefined) => (value == null ? 0n : (parseQuantity(value.toString()) ?? 0n));
const vnDate = (date: Date) => `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;
const percentText = (bp: number | null) => (bp === null ? '' : `${(bp / 100).toFixed(2).replace('.', ',')}%`);

type QueryDb = PrismaService | ScopedPrisma;

export async function periodPlanOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success
    ? await scoped.periodPlan.findUnique({ where: { id }, include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } } })
    : null;
  if (!row) throw new NotFoundException('Không tìm thấy kế hoạch kỳ.');
  return row;
}

export type PeriodPlanWithLines = Awaited<ReturnType<typeof periodPlanOr404>>;

export interface BoqPriceInfo {
  ma: string | null;
  noiDung: string;
  donVi: string | null;
  quantity: bigint;
  unitPrice: bigint;
  wbsNodeId: string | null;
}

/** Dòng BOQ của hợp đồng tại phiên bản hiệu lực ở ngày `at` (chưa có thì lấy phiên bản mới nhất chưa hủy), kèm đơn giá. */
export async function contractBoqWithPrice(db: QueryDb, contractId: string, at: Date): Promise<Map<string, BoqPriceInfo>> {
  const scoped = db as ScopedPrisma;
  const version = (await effectiveVersionAt(scoped, contractId, at))
    ?? (await scoped.contractVersion.findFirst({ where: { contractId, status: { not: 'HUY' } }, orderBy: { seq: 'desc' } }));
  if (!version) return new Map();
  const lines = await scoped.boqLine.findMany({
    where: { versionId: version.id },
    select: { lineKey: true, code: true, description: true, unit: true, quantity: true, unitPrice: true, wbsNodeId: true },
  });
  return new Map(
    lines.map((l) => [
      l.lineKey,
      {
        ma: l.code,
        noiDung: l.description,
        donVi: l.unit,
        quantity: scaled(l.quantity),
        unitPrice: l.unitPrice,
        wbsNodeId: l.wbsNodeId,
      },
    ]),
  );
}

export interface ActualExecutionData {
  /** Khối lượng thực hiện TRONG kỳ [fromDate, toDate] theo mã dòng kế hoạch (line.id). */
  inPeriodByPlanLine: Map<string, bigint>;
  /** Khối lượng đã thực hiện TRƯỚC kỳ (< fromDate) theo boqLineKey (để kiểm tra vượt khối lượng còn lại của hợp đồng). */
  priorByBoqKey: Map<string, bigint>;
  /** Khối lượng nhật ký trong kỳ không phân định được theo hạng mục (khi một dòng BOQ gắn nhiều dòng kế hoạch). */
  unallocatedByBoqKey: Map<string, bigint>;
  /** Cảnh báo phát sinh khi đối chiếu (ví dụ dòng BOQ trùng nhiều dòng kế hoạch khi lấy từ kỳ thầu phụ). */
  warnings: string[];
}

/**
 * Đọc khối lượng thực hiện của hợp đồng đến hết `toDate`, tách thành trước kỳ (< `fromDate`) và trong kỳ [`fromDate`, `toDate`].
 * - `NHAT_KY`: dùng đúng `confirmedWorkLines` của M2 và `allocateDiaryLines` của M12-3.
 * - `KY_THAU_PHU_DA_DUYET`: lấy dòng kỳ thanh toán trạng thái từ `DA_DUYET` trở đi (`DA_DUYET`, `DA_GUI`, `DUOC_CHAP_NHAN`, `DA_CHOT`)
 *   có ngày cuối kỳ (`toDate`) nằm trong khoảng tương ứng.
 */
export async function loadActualExecution(
  db: QueryDb,
  contractId: string,
  measure: PeriodPlanActualSource,
  fromDate: Date,
  toDate: Date,
  planLines: readonly { id: string; boqLineKey: string | null; wbsNodeId: string | null }[],
  wbsParent: ReadonlyMap<string, string | null>,
): Promise<ActualExecutionData> {
  const scoped = db as ScopedPrisma;
  const inPeriodByPlanLine = new Map<string, bigint>();
  const priorByBoqKey = new Map<string, bigint>();
  const unallocatedByBoqKey = new Map<string, bigint>();
  const warnings: string[] = [];

  if (measure === 'NHAT_KY') {
    const allDiaryLines = await confirmedWorkLines(scoped, contractId, toDate);
    const inPeriodDiary = [];
    for (const dl of allDiaryLines) {
      if (dl.date.getTime() < fromDate.getTime()) {
        priorByBoqKey.set(dl.lineKey, (priorByBoqKey.get(dl.lineKey) ?? 0n) + dl.quantity);
      } else {
        inPeriodDiary.push(dl);
      }
    }
    const links = planLines
      .filter((l): l is { id: string; boqLineKey: string; wbsNodeId: string | null } => l.boqLineKey !== null)
      .map((l) => ({ taskId: l.id, lineKey: l.boqLineKey, wbsNodeId: l.wbsNodeId }));
    const allocation = allocateDiaryLines(links, inPeriodDiary, wbsParent);
    for (const [planLineId, byBoq] of allocation.byTask) {
      let sum = 0n;
      for (const entries of byBoq.values()) for (const e of entries) sum += e.quantity;
      inPeriodByPlanLine.set(planLineId, sum);
    }
    for (const [boqKey, qty] of allocation.unallocated) {
      if (qty > 0n) unallocatedByBoqKey.set(boqKey, qty);
    }
    return { inPeriodByPlanLine, priorByBoqKey, unallocatedByBoqKey, warnings };
  }

  // KY_THAU_PHU_DA_DUYET: chỉ các kỳ thanh toán của hợp đồng đã duyệt nội bộ trở lên, xét theo toDate của kỳ thanh toán.
  const periods = await scoped.paymentPeriod.findMany({
    where: {
      contractId,
      status: { in: [...APPROVED_SUBCONTRACT_PAYMENT_STATUSES] },
      toDate: { lte: toDate },
    },
    select: {
      id: true,
      toDate: true,
      lines: { select: { boqLineKey: true, basis: true, quantity: true } },
    },
  });
  const inPeriodByBoq = new Map<string, bigint>();
  for (const period of periods) {
    const isPrior = period.toDate.getTime() < fromDate.getTime();
    const target = isPrior ? priorByBoqKey : inPeriodByBoq;
    for (const pl of period.lines) {
      if (pl.basis !== 'KHOI_LUONG') continue;
      const qty = scaled(pl.quantity);
      if (qty > 0n) target.set(pl.boqLineKey, (target.get(pl.boqLineKey) ?? 0n) + qty);
    }
  }

  const linesByBoq = new Map<string, string[]>();
  for (const l of planLines) {
    if (!l.boqLineKey) continue;
    linesByBoq.set(l.boqLineKey, [...(linesByBoq.get(l.boqLineKey) ?? []), l.id]);
  }
  for (const [boqKey, qty] of inPeriodByBoq) {
    const targets = linesByBoq.get(boqKey);
    if (!targets?.length) continue;
    // Gán vào dòng đầu tiên để không cộng trùng khi nhiều dòng kế hoạch trỏ cùng dòng BOQ.
    inPeriodByPlanLine.set(targets[0], qty);
    if (targets.length > 1) {
      warnings.push('Có dòng BOQ xuất hiện ở nhiều dòng kế hoạch kỳ; khối lượng từ kỳ thanh toán thầu phụ chỉ hiển thị một lần ở dòng đầu để tránh cộng trùng.');
    }
  }
  return { inPeriodByPlanLine, priorByBoqKey, unallocatedByBoqKey, warnings };
}

/** Khối lượng đã thực hiện TRƯỚC `fromDate` của từng công việc tiến độ (dùng khi sinh từ tiến độ có trừ thực hiện trước kỳ). */
export async function loadPriorActualForTasks(
  scoped: ScopedPrisma,
  contractId: string,
  measure: PeriodPlanActualSource,
  fromDate: Date,
  tasks: readonly { id: string; wbsNodeId: string | null; quantities: readonly { boqLineKey: string }[] }[],
  wbsParent: ReadonlyMap<string, string | null>,
): Promise<Map<string, Map<string, bigint>>> {
  const result = new Map<string, Map<string, bigint>>();
  if (measure === 'NHAT_KY') {
    const before = new Date(fromDate.getTime() - 86_400_000);
    const diaryLines = await confirmedWorkLines(scoped, contractId, before);
    const links = tasks.flatMap((t) => t.quantities.map((q) => ({ taskId: t.id, lineKey: q.boqLineKey, wbsNodeId: t.wbsNodeId })));
    const allocation = allocateDiaryLines(links, diaryLines, wbsParent);
    for (const [taskId, byBoq] of allocation.byTask) {
      const m = new Map<string, bigint>();
      for (const [boqKey, entries] of byBoq) {
        m.set(boqKey, entries.reduce((sum, e) => sum + e.quantity, 0n));
      }
      result.set(taskId, m);
    }
    return result;
  }

  // KY_THAU_PHU_DA_DUYET
  const before = new Date(fromDate.getTime() - 86_400_000);
  const periods = await scoped.paymentPeriod.findMany({
    where: {
      contractId,
      status: { in: [...APPROVED_SUBCONTRACT_PAYMENT_STATUSES] },
      toDate: { lte: before },
    },
    select: { lines: { select: { boqLineKey: true, basis: true, quantity: true } } },
  });
  const byBoq = new Map<string, bigint>();
  for (const p of periods) {
    for (const l of p.lines) {
      if (l.basis !== 'KHOI_LUONG') continue;
      const qty = scaled(l.quantity);
      if (qty > 0n) byBoq.set(l.boqLineKey, (byBoq.get(l.boqLineKey) ?? 0n) + qty);
    }
  }
  const tasksByBoq = new Map<string, string[]>();
  for (const t of tasks) for (const q of t.quantities) tasksByBoq.set(q.boqLineKey, [...(tasksByBoq.get(q.boqLineKey) ?? []), t.id]);
  for (const [boqKey, qty] of byBoq) {
    const targets = tasksByBoq.get(boqKey);
    if (!targets?.length) continue;
    const m = result.get(targets[0]) ?? new Map<string, bigint>();
    m.set(boqKey, qty);
    result.set(targets[0], m);
  }
  return result;
}

export interface SnapshotLine {
  id: string;
  taskKey: string | null;
  dongBoqKey: string | null;
  maDong: string | null;
  noiDung: string;
  donVi: string | null;
  hangMucId: string | null;
  maHangMuc: string | null;
  tenHangMuc: string | null;
  toDoiId: string | null;
  tenToDoi: string | null;
  hopDongGiaoThauId: string | null;
  soHopDongGiaoThau: string | null;
  nguoiPhuTrachId: string | null;
  nguoiPhuTrach: string | null;
  ngoaiTienDo: boolean;
  khoiLuongKeHoach: string;
  khoiLuongThucHien: string | null;
  chenhLechKhoiLuong: string | null;
  tyLeDatPhanVan: number | null;
  /** Tiền chưa che (chuỗi số nguyên đồng) — luôn đi qua redactPeriodPlanView trước khi trả cho người dùng. */
  donGia: string | null;
  thanhTienKeHoach: string | null;
  thanhTienThucHien: string | null;
  dangBiLenhDung: boolean;
  ghiChu: string | null;
}

export interface UnitAggregate {
  donVi: string;
  keHoach: string;
  thucHien: string;
  tyLeDatPhanVan: number | null;
}

export interface GroupAggregate {
  soDong: number;
  soDongCoBoq: number;
  soDongDat: number;
  theoDonVi: UnitAggregate[];
  tongThanhTienKeHoach: string | null;
  tongThanhTienThucHien: string | null;
  tyLeDatGiaTriPhanVan: number | null;
}

export interface PeriodComparisonSnapshot {
  chupLuc: string;
  thuocDoThucHien: PeriodPlanActualSource;
  dong: SnapshotLine[];
  tongHop: GroupAggregate & { soDongNgoaiTienDo: number };
  theoHangMuc: ({ hangMucId: string | null; maHangMuc: string | null; tenHangMuc: string } & GroupAggregate)[];
  theoDonViThucHien: ({
    loai: 'TO_DOI' | 'THAU_PHU' | 'CHUA_PHAN';
    toDoiId: string | null;
    hopDongGiaoThauId: string | null;
    ten: string;
  } & GroupAggregate)[];
  canhBao: string[];
}

interface RawLineCalc {
  unit: string | null;
  hasBoq: boolean;
  plannedQty: bigint;
  actualQty: bigint | null;
  plannedAmount: bigint | null;
  actualAmount: bigint | null;
}

function summarizeGroup(items: readonly RawLineCalc[]): GroupAggregate {
  const byUnit = new Map<string, { planned: bigint; actual: bigint }>();
  let soDongCoBoq = 0;
  let soDongDat = 0;
  let totalPlannedAmount = 0n;
  let totalActualAmount = 0n;
  let hasPrice = false;

  for (const item of items) {
    if (item.hasBoq) {
      soDongCoBoq += 1;
      if (item.actualQty !== null && item.actualQty >= item.plannedQty && item.plannedQty > 0n) soDongDat += 1;
      const u = item.unit?.trim() || '(không đơn vị)';
      const bucket = byUnit.get(u) ?? { planned: 0n, actual: 0n };
      bucket.planned += item.plannedQty;
      bucket.actual += item.actualQty ?? 0n;
      byUnit.set(u, bucket);
    }
    if (item.plannedAmount !== null) {
      hasPrice = true;
      totalPlannedAmount += item.plannedAmount;
      totalActualAmount += item.actualAmount ?? 0n;
    }
  }

  const theoDonVi: UnitAggregate[] = [...byUnit.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'vi'))
    .map(([donVi, b]) => ({
      donVi,
      keHoach: formatQuantity(b.planned),
      thucHien: formatQuantity(b.actual),
      tyLeDatPhanVan: achievementPercentBp(b.actual, b.planned),
    }));

  return {
    soDong: items.length,
    soDongCoBoq,
    soDongDat,
    theoDonVi,
    tongThanhTienKeHoach: hasPrice ? totalPlannedAmount.toString() : null,
    tongThanhTienThucHien: hasPrice ? totalActualAmount.toString() : null,
    tyLeDatGiaTriPhanVan: hasPrice ? achievementPercentBp(totalActualAmount, totalPlannedAmount) : null,
  };
}

/** Tính bảng so sánh thực hiện đầy đủ (chưa che đơn giá — để lưu snapshot khi đóng hoặc đi qua lớp che khi trả API). */
export async function computePeriodComparison(
  prisma: PrismaService,
  db: QueryDb,
  plan: PeriodPlanWithLines,
): Promise<{
  contract: { id: string; number: string; direction: 'NHAN_THAU' | 'GIAO_THAU'; projectId: string; roundingMode: 'HALF_UP' | 'DOWN' | 'UP'; roundingUnit: bigint };
  snapshot: PeriodComparisonSnapshot;
}> {
  const scoped = db as ScopedPrisma;
  const [config, contract, boq, wbsNodes, stopped] = await Promise.all([
    scheduleConfig(prisma),
    scoped.contract.findUnique({
      where: { id: plan.contractId },
      select: { id: true, number: true, direction: true, projectId: true, roundingMode: true, roundingUnit: true },
    }),
    contractBoqWithPrice(db, plan.contractId, plan.toDate),
    scoped.wbsNode.findMany({ where: { projectId: plan.projectId }, select: { id: true, parentId: true, code: true, name: true } }),
    stoppedWbs(scoped, plan.projectId),
  ]);
  if (!contract) throw new NotFoundException('Không tìm thấy hợp đồng của kế hoạch kỳ.');

  const measure = actualMeasureFor(contract.direction, config.keHoachKy);
  const wbsById = new Map(wbsNodes.map((n) => [n.id, n]));
  const wbsParent = new Map(wbsNodes.map((n) => [n.id, n.parentId]));
  const rounding: RoundingRule = roundingRuleOf(contract);

  const crewIds = [...new Set(plan.lines.map((l) => l.crewId).filter((v): v is string => v !== null))];
  const subcontractIds = [...new Set(plan.lines.map((l) => l.subcontractId).filter((v): v is string => v !== null))];
  const userIds = [...new Set(plan.lines.map((l) => l.responsibleUserId).filter((v): v is string => v !== null))];

  const [actuals, crews, subcontracts, names] = await Promise.all([
    loadActualExecution(db, plan.contractId, measure, plan.fromDate, plan.toDate, plan.lines, wbsParent),
    crewIds.length ? prisma.crew.findMany({ where: { id: { in: crewIds } }, select: { id: true, name: true } }) : [],
    subcontractIds.length ? scoped.contract.findMany({ where: { id: { in: subcontractIds } }, select: { id: true, number: true } }) : [],
    userNames(prisma, userIds),
  ]);

  const crewName = new Map(crews.map((c) => [c.id, c.name]));
  const subcontractNumber = new Map(subcontracts.map((c) => [c.id, c.number]));
  const warnings: string[] = [...actuals.warnings];

  const dong: SnapshotLine[] = [];
  const rawCalcs: { line: SnapshotLine; calc: RawLineCalc }[] = [];
  const plannedByBoq = new Map<string, bigint>();

  for (const l of plan.lines) {
    const boqLine = l.boqLineKey ? boq.get(l.boqLineKey) : undefined;
    const effectiveWbsId = l.wbsNodeId ?? boqLine?.wbsNodeId ?? null;
    const wbs = effectiveWbsId ? wbsById.get(effectiveWbsId) : undefined;
    const plannedQty = scaled(l.plannedQuantity);
    const hasBoq = l.boqLineKey !== null;
    if (l.boqLineKey) {
      plannedByBoq.set(l.boqLineKey, (plannedByBoq.get(l.boqLineKey) ?? 0n) + plannedQty);
    }

    const actualQty = hasBoq ? (actuals.inPeriodByPlanLine.get(l.id) ?? 0n) : null;
    const diffQty = actualQty !== null ? actualQty - plannedQty : null;
    const pct = actualQty !== null ? achievementPercentBp(actualQty, plannedQty) : null;

    const unitPrice = boqLine ? boqLine.unitPrice : null;
    const plannedAmount = unitPrice !== null ? lineAmount(plannedQty, unitPrice, rounding) : null;
    const actualAmount = unitPrice !== null && actualQty !== null ? lineAmount(actualQty, unitPrice, rounding) : null;
    const isStopped = Boolean(effectiveWbsId && stopped.byNode.has(effectiveWbsId));
    if (isStopped && wbs) {
      warnings.push(`Hạng mục "${wbs.name}" đang có lệnh dừng thi công (PL-08).`);
    }

    const row: SnapshotLine = {
      id: l.id,
      taskKey: l.taskKey,
      dongBoqKey: l.boqLineKey,
      maDong: boqLine?.ma ?? null,
      noiDung: l.description?.trim() || boqLine?.noiDung || '(Chưa ghi nội dung)',
      donVi: l.unit?.trim() || boqLine?.donVi || null,
      hangMucId: effectiveWbsId,
      maHangMuc: wbs?.code ?? null,
      tenHangMuc: wbs?.name ?? null,
      toDoiId: l.crewId,
      tenToDoi: l.crewId ? (crewName.get(l.crewId) ?? null) : null,
      hopDongGiaoThauId: l.subcontractId,
      soHopDongGiaoThau: l.subcontractId ? (subcontractNumber.get(l.subcontractId) ?? null) : null,
      nguoiPhuTrachId: l.responsibleUserId,
      nguoiPhuTrach: l.responsibleUserId ? (names.get(l.responsibleUserId) ?? null) : null,
      ngoaiTienDo: l.outsideSchedule,
      khoiLuongKeHoach: formatQuantity(plannedQty),
      khoiLuongThucHien: actualQty !== null ? formatQuantity(actualQty) : null,
      chenhLechKhoiLuong: diffQty !== null ? formatQuantity(diffQty) : null,
      tyLeDatPhanVan: pct,
      donGia: unitPrice !== null ? unitPrice.toString() : null,
      thanhTienKeHoach: plannedAmount !== null ? plannedAmount.toString() : null,
      thanhTienThucHien: actualAmount !== null ? actualAmount.toString() : null,
      dangBiLenhDung: isStopped,
      ghiChu: l.note,
    };
    dong.push(row);
    rawCalcs.push({
      line: row,
      calc: { unit: row.donVi, hasBoq, plannedQty, actualQty, plannedAmount, actualAmount },
    });
  }

  // Cảnh báo (không chặn): tổng kế hoạch kỳ của dòng BOQ vượt khối lượng còn lại của hợp đồng (docs/58 mục A.4.5).
  for (const [boqKey, totalPlanned] of plannedByBoq) {
    const boqLine = boq.get(boqKey);
    if (!boqLine) {
      warnings.push('Có dòng kế hoạch gắn với dòng BOQ không còn trong phiên bản hợp đồng hiện hành.');
      continue;
    }
    const doneBefore = actuals.priorByBoqKey.get(boqKey) ?? 0n;
    const remaining = boqLine.quantity > doneBefore ? boqLine.quantity - doneBefore : 0n;
    if (totalPlanned > remaining) {
      warnings.push(
        `Dòng BOQ "${boqLine.ma ?? boqLine.noiDung}": tổng kế hoạch kỳ (${formatQuantity(totalPlanned)}) vượt khối lượng còn lại của hợp đồng (${formatQuantity(remaining)}).`,
      );
    }
  }
  for (const [boqKey, lost] of actuals.unallocatedByBoqKey) {
    const boqLine = boq.get(boqKey);
    warnings.push(
      `Dòng BOQ "${boqLine?.ma ?? boqLine?.noiDung ?? boqKey}" gắn nhiều dòng kế hoạch kỳ; có ${formatQuantity(lost)} khối lượng nhật ký không phân định được theo hạng mục.`,
    );
  }

  // Tổng hợp theo hạng mục WBS
  const wbsGroups = new Map<string, { hangMucId: string | null; maHangMuc: string | null; tenHangMuc: string; items: RawLineCalc[] }>();
  for (const { line, calc } of rawCalcs) {
    const key = line.hangMucId ?? '__CHUNG__';
    const entry = wbsGroups.get(key) ?? {
      hangMucId: line.hangMucId,
      maHangMuc: line.maHangMuc,
      tenHangMuc: line.tenHangMuc ?? 'Chung / chưa gắn hạng mục',
      items: [],
    };
    entry.items.push(calc);
    wbsGroups.set(key, entry);
  }
  const theoHangMuc = [...wbsGroups.values()]
    .sort((a, b) => (a.maHangMuc ?? 'zzz').localeCompare(b.maHangMuc ?? 'zzz', 'vi'))
    .map((g) => ({
      hangMucId: g.hangMucId,
      maHangMuc: g.maHangMuc,
      tenHangMuc: g.tenHangMuc,
      ...summarizeGroup(g.items),
    }));

  // Tổng hợp theo tổ đội / thầu phụ
  const executorGroups = new Map<string, {
    loai: 'TO_DOI' | 'THAU_PHU' | 'CHUA_PHAN';
    toDoiId: string | null;
    hopDongGiaoThauId: string | null;
    ten: string;
    items: RawLineCalc[];
  }>();
  for (const { line, calc } of rawCalcs) {
    let key: string;
    let meta: { loai: 'TO_DOI' | 'THAU_PHU' | 'CHUA_PHAN'; toDoiId: string | null; hopDongGiaoThauId: string | null; ten: string };
    if (line.toDoiId) {
      key = `TO_DOI:${line.toDoiId}`;
      meta = { loai: 'TO_DOI', toDoiId: line.toDoiId, hopDongGiaoThauId: null, ten: line.tenToDoi ?? 'Tổ đội' };
    } else if (line.hopDongGiaoThauId) {
      key = `THAU_PHU:${line.hopDongGiaoThauId}`;
      meta = { loai: 'THAU_PHU', toDoiId: null, hopDongGiaoThauId: line.hopDongGiaoThauId, ten: line.soHopDongGiaoThau ? `Thầu phụ ${line.soHopDongGiaoThau}` : 'Thầu phụ' };
    } else {
      key = 'CHUA_PHAN';
      meta = { loai: 'CHUA_PHAN', toDoiId: null, hopDongGiaoThauId: null, ten: 'Chưa phân tổ đội / thầu phụ' };
    }
    const entry = executorGroups.get(key) ?? { ...meta, items: [] };
    entry.items.push(calc);
    executorGroups.set(key, entry);
  }
  const theoDonViThucHien = [...executorGroups.values()]
    .sort((a, b) => a.loai.localeCompare(b.loai) || a.ten.localeCompare(b.ten, 'vi'))
    .map((g) => ({
      loai: g.loai,
      toDoiId: g.toDoiId,
      hopDongGiaoThauId: g.hopDongGiaoThauId,
      ten: g.ten,
      ...summarizeGroup(g.items),
    }));

  const tongHop = {
    ...summarizeGroup(rawCalcs.map((r) => r.calc)),
    soDongNgoaiTienDo: dong.filter((d) => d.ngoaiTienDo).length,
  };

  return {
    contract,
    snapshot: {
      chupLuc: new Date().toISOString(),
      thuocDoThucHien: measure,
      dong,
      tongHop,
      theoHangMuc,
      theoDonViThucHien,
      canhBao: [...new Set(warnings)],
    },
  };
}

function redactGroup<T extends GroupAggregate>(group: T, canSeePrices: boolean): T {
  if (canSeePrices) return group;
  return {
    ...group,
    tongThanhTienKeHoach: null,
    tongThanhTienThucHien: null,
    tyLeDatGiaTriPhanVan: null,
  };
}

/** Che toàn bộ số tiền đơn giá giao thầu nếu người xem không có quyền XEM_DON_GIA_GIAO_THAU (áp cho cả số tính trực tiếp và snapshot đã đóng). */
export function redactSnapshot(snapshot: PeriodComparisonSnapshot, canSeePrices: boolean): PeriodComparisonSnapshot {
  if (canSeePrices) return snapshot;
  return {
    ...snapshot,
    dong: snapshot.dong.map((d) => ({
      ...d,
      donGia: null,
      thanhTienKeHoach: null,
      thanhTienThucHien: null,
    })),
    tongHop: redactGroup(snapshot.tongHop, false),
    theoHangMuc: snapshot.theoHangMuc.map((g) => redactGroup(g, false)),
    theoDonViThucHien: snapshot.theoDonViThucHien.map((g) => redactGroup(g, false)),
  };
}

/**
 * Tự đóng các kế hoạch kỳ `DA_GIAO` đã qua quá `tuDongSauNgay` ngày (mặc định 7 ngày) tính đến `asOf`.
 * Chụp số liệu so sánh vào `PeriodPlan.comparisonSnapshot` và ghi nhật ký kiểm toán. Dùng cập nhật có điều kiện
 * (`status = 'DA_GIAO'`) để an toàn khi nhiều yêu cầu chạy đồng thời.
 */
export async function autoCloseOverduePlans(
  prisma: PrismaService,
  options: { projectId?: string; planId?: string; asOf?: Date } = {},
): Promise<{ daDong: number; ids: string[] }> {
  const config = await scheduleConfig(prisma);
  const afterDays = config.keHoachKy.tuDongSauNgay;
  const asOf = options.asOf ?? today();
  if (afterDays <= 0) return { daDong: 0, ids: [] };

  const candidates = await prisma.periodPlan.findMany({
    where: {
      status: 'DA_GIAO',
      ...(options.projectId ? { projectId: options.projectId } : {}),
      ...(options.planId ? { id: options.planId } : {}),
    },
    include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
    take: 500,
  });

  const closedIds: string[] = [];
  for (const plan of candidates) {
    if (!shouldAutoClose(plan.toDate, asOf, afterDays)) continue;
    const { snapshot } = await computePeriodComparison(prisma, prisma, plan);
    const now = new Date();
    const closed = await prisma.$transaction(async (tx) => {
      const updated = await tx.periodPlan.updateMany({
        where: { id: plan.id, status: 'DA_GIAO' },
        data: {
          status: 'DA_DONG',
          closedAt: now,
          closedById: null,
          autoClosed: true,
          comparisonSnapshot: snapshot as unknown as Prisma.InputJsonValue,
        },
      });
      if (updated.count !== 1) return false;
      await writeAudit(tx, {
        entityType: 'PeriodPlan',
        entityId: plan.id,
        action: 'TU_DONG_DONG',
        projectId: plan.projectId,
        userId: null,
        before: { trangThai: 'DA_GIAO' },
        after: { trangThai: 'DA_DONG', tuDongDong: true, sauNgay: afterDays, tinhDenNgay: asOf.toISOString().slice(0, 10) },
      });
      return true;
    });
    if (closed) closedIds.push(plan.id);
  }
  return { daDong: closedIds.length, ids: closedIds };
}

function storedSnapshot(raw: unknown): PeriodComparisonSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.dong) || !obj.tongHop || !Array.isArray(obj.theoHangMuc) || !Array.isArray(obj.theoDonViThucHien)) return null;
  return raw as PeriodComparisonSnapshot;
}

/** Dựng đầy đủ góc nhìn chi tiết một kế hoạch kỳ (có tự đóng nếu quá hạn và che đơn giá theo quyền người xem). */
export async function periodPlanDetailView(
  prisma: PrismaService,
  scoped: ScopedPrisma,
  me: UserContext,
  initialPlan: PeriodPlanWithLines,
  options: { autoClose?: boolean } = {},
) {
  let plan = initialPlan;
  if (options.autoClose !== false && plan.status === 'DA_GIAO') {
    const { daDong } = await autoCloseOverduePlans(prisma, { planId: plan.id });
    if (daDong > 0) plan = await periodPlanOr404(scoped, plan.id);
  }

  const [contract, versions, names] = await Promise.all([
    scoped.contract.findUnique({
      where: { id: plan.contractId },
      select: { id: true, number: true, direction: true, projectId: true, roundingMode: true, roundingUnit: true },
    }),
    scoped.periodPlan.findMany({
      where: { contractId: plan.contractId, kind: plan.kind, fromDate: plan.fromDate, toDate: plan.toDate },
      select: { id: true, version: true, status: true, issuedAt: true, closedAt: true, autoClosed: true, supersededById: true },
      orderBy: { version: 'desc' },
    }),
    userNames(prisma, [plan.createdById, plan.issuedById, plan.closedById]),
  ]);
  if (!contract) throw new NotFoundException('Không tìm thấy hợp đồng của kế hoạch kỳ.');

  const out = outputContextFor(me);
  const canSeePrices = canSeeContractPriceTotals(out, contract);

  const frozen = plan.status === 'DA_DONG' ? storedSnapshot(plan.comparisonSnapshot) : null;
  const rawSnapshot = frozen ?? (await computePeriodComparison(prisma, scoped, plan)).snapshot;
  const viewSnapshot = redactSnapshot(rawSnapshot, canSeePrices);

  const cachTinh = plan.sourceMonthlyPlanId
    ? 'Sinh từ kế hoạch tháng đã giao, chia khối lượng theo số ngày làm việc của tuần (phần lẻ dồn tuần cuối).'
    : plan.sourceScheduleId
      ? plan.subtractPriorActual
        ? 'Sinh từ tiến độ theo số ngày làm việc (phần lẻ dồn kỳ cuối), có trừ thực hiện trước kỳ: kế hoạch kỳ = min(phần theo lịch + phần chậm trước đó, khối lượng còn lại).'
        : 'Sinh từ tiến độ theo số ngày làm việc (phần lẻ dồn kỳ cuối), không trừ khối lượng đã thực hiện trước kỳ.'
      : 'Lập trực tiếp theo kỳ.';

  return {
    id: plan.id,
    duAnId: plan.projectId,
    hopDongId: plan.contractId,
    soHopDong: contract.number,
    chieuHopDong: contract.direction,
    loai: plan.kind as PeriodPlanKind,
    tuNgay: plan.fromDate,
    denNgay: plan.toDate,
    phienBan: plan.version,
    trangThai: plan.status as PeriodPlanStatus,
    nguonTienDoId: plan.sourceScheduleId,
    nguonKeHoachThangId: plan.sourceMonthlyPlanId,
    truDaThucHienTruocKy: plan.subtractPriorActual,
    cachTinh,
    thuocDoThucHien: viewSnapshot.thuocDoThucHien,
    ghiChu: plan.note,
    nguoiLapId: plan.createdById,
    nguoiLap: plan.createdById ? (names.get(plan.createdById) ?? null) : null,
    nguoiGiaoId: plan.issuedById,
    nguoiGiao: plan.issuedById ? (names.get(plan.issuedById) ?? null) : null,
    giaoLuc: plan.issuedAt,
    nguoiDongId: plan.closedById,
    nguoiDong: plan.closedById ? (names.get(plan.closedById) ?? null) : null,
    dongLuc: plan.closedAt,
    tuDongDong: plan.autoClosed,
    thayTheBoiId: plan.supersededById,
    duLieuChotTuSnapshot: Boolean(frozen),
    chupSoLieuLuc: viewSnapshot.chupLuc,
    daCheDonGia: !canSeePrices,
    lapLuc: plan.createdAt,
    dong: viewSnapshot.dong,
    tongHop: viewSnapshot.tongHop,
    theoHangMuc: viewSnapshot.theoHangMuc,
    theoDonViThucHien: viewSnapshot.theoDonViThucHien,
    canhBao: viewSnapshot.canhBao,
    cacPhienBan: versions.map((v) => ({
      id: v.id,
      phienBan: v.version,
      trangThai: v.status,
      giaoLuc: v.issuedAt,
      dongLuc: v.closedAt,
      tuDongDong: v.autoClosed,
      thayTheBoiId: v.supersededById,
    })),
  };
}

export type PeriodPlanDetailView = Awaited<ReturnType<typeof periodPlanDetailView>>;

const REDACTED_CELL = '(không có quyền xem)';
const STATUS_LABELS: Record<PeriodPlanStatus, string> = { NHAP: 'Nháp', DA_GIAO: 'Đã giao', DA_DONG: 'Đã đóng' };
const MEASURE_LABELS: Record<PeriodPlanActualSource, string> = {
  NHAT_KY: 'Nhật ký thi công đã xác nhận trong kỳ',
  KY_THAU_PHU_DA_DUYET: 'Kỳ thanh toán thầu phụ đã duyệt nội bộ trong kỳ',
};

/** Xuất kế hoạch kỳ ra tệp Excel (.xlsx); tuân thủ che đơn giá giao thầu như API. */
export async function writePeriodPlanXlsx(detail: PeriodPlanDetailView, projectName: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('Kế hoạch kỳ');

  const kindLabel = detail.loai === 'THANG' ? 'tháng' : 'tuần';
  ws.addRow([`KẾ HOẠCH KỲ (${kindLabel.toUpperCase()}) — ${projectName}`]).font = { bold: true, size: 13 };
  ws.addRow([
    `Hợp đồng: ${detail.soHopDong} (${detail.chieuHopDong === 'GIAO_THAU' ? 'Giao thầu' : 'Nhận thầu'})`,
    `Kỳ: ${vnDate(detail.tuNgay)} – ${vnDate(detail.denNgay)}`,
    `Phiên bản: ${detail.phienBan}`,
    `Trạng thái: ${STATUS_LABELS[detail.trangThai]}`,
  ]);
  ws.addRow([`Thước đo thực hiện: ${MEASURE_LABELS[detail.thuocDoThucHien]}`]).font = { italic: true };
  ws.addRow([`Cách tính: ${detail.cachTinh}`]).font = { italic: true };
  if (detail.daCheDonGia) {
    ws.addRow(['Lưu ý: Đơn giá và thành tiền giao thầu đã được che theo phân quyền người xem.']).font = { italic: true };
  }
  ws.addRow(['Số liệu quản trị nội bộ, không phải biểu mẫu nhà nước.']).font = { italic: true };
  ws.addRow([]);

  const headers = [
    'STT',
    'Mã dòng BOQ',
    'Nội dung công việc',
    'Hạng mục',
    'Đơn vị',
    'Tổ đội / Thầu phụ',
    'Người phụ trách',
    'Ngoài tiến độ',
    'KL kế hoạch',
    'KL thực hiện',
    'Chênh lệch KL',
    '% đạt',
    'Đơn giá (đồng)',
    'Thành tiền KH (đồng)',
    'Thành tiền TH (đồng)',
    'Ghi chú',
  ];
  const headerRow = ws.addRow(headers);
  headerRow.font = { bold: true };

  const widths = [6, 14, 38, 22, 10, 22, 20, 14, 14, 14, 14, 10, 16, 18, 18, 24];
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const moneyCell = (value: string | null) => {
    if (detail.daCheDonGia) return REDACTED_CELL;
    return value === null ? '' : Number(value);
  };

  detail.dong.forEach((line, index) => {
    const executor = line.tenToDoi ?? (line.soHopDongGiaoThau ? `Thầu phụ ${line.soHopDongGiaoThau}` : '');
    ws.addRow([
      index + 1,
      line.maDong ?? '',
      line.noiDung,
      line.tenHangMuc ?? '',
      line.donVi ?? '',
      executor,
      line.nguoiPhuTrach ?? '',
      line.ngoaiTienDo ? 'Ngoài tiến độ' : '',
      line.khoiLuongKeHoach,
      line.khoiLuongThucHien ?? '',
      line.chenhLechKhoiLuong ?? '',
      percentText(line.tyLeDatPhanVan),
      moneyCell(line.donGia),
      moneyCell(line.thanhTienKeHoach),
      moneyCell(line.thanhTienThucHien),
      line.ghiChu ?? '',
    ]);
  });

  const totalRow = ws.addRow([
    '',
    '',
    'TỔNG CỘNG',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    detail.daCheDonGia ? REDACTED_CELL : percentText(detail.tongHop.tyLeDatGiaTriPhanVan),
    '',
    moneyCell(detail.tongHop.tongThanhTienKeHoach),
    moneyCell(detail.tongHop.tongThanhTienThucHien),
    '',
  ]);
  totalRow.font = { bold: true };

  // Trang tổng hợp theo hạng mục và theo tổ đội / thầu phụ
  const summaryWs = workbook.addWorksheet('Tổng hợp');
  summaryWs.addRow(['TỔNG HỢP THEO HẠNG MỤC']).font = { bold: true, size: 12 };
  const wbsHeader = summaryWs.addRow(['Mã hạng mục', 'Tên hạng mục', 'Số dòng', 'Số dòng đạt', 'Thành tiền KH (đồng)', 'Thành tiền TH (đồng)', '% đạt (giá trị)']);
  wbsHeader.font = { bold: true };
  for (const g of detail.theoHangMuc) {
    summaryWs.addRow([
      g.maHangMuc ?? '',
      g.tenHangMuc,
      g.soDong,
      g.soDongDat,
      moneyCell(g.tongThanhTienKeHoach),
      moneyCell(g.tongThanhTienThucHien),
      detail.daCheDonGia ? REDACTED_CELL : percentText(g.tyLeDatGiaTriPhanVan),
    ]);
  }
  summaryWs.addRow([]);
  summaryWs.addRow(['TỔNG HỢP THEO TỔ ĐỘI / THẦU PHỤ']).font = { bold: true, size: 12 };
  const execHeader = summaryWs.addRow(['Đơn vị thực hiện', 'Số dòng', 'Số dòng đạt', 'Thành tiền KH (đồng)', 'Thành tiền TH (đồng)', '% đạt (giá trị)']);
  execHeader.font = { bold: true };
  for (const g of detail.theoDonViThucHien) {
    summaryWs.addRow([
      g.ten,
      g.soDong,
      g.soDongDat,
      moneyCell(g.tongThanhTienKeHoach),
      moneyCell(g.tongThanhTienThucHien),
      detail.daCheDonGia ? REDACTED_CELL : percentText(g.tyLeDatGiaTriPhanVan),
    ]);
  }
  [18, 34, 12, 14, 20, 20, 16].forEach((w, i) => {
    summaryWs.getColumn(i + 1).width = w;
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
