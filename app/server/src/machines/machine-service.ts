// M13-5 (docs/49 mục 4.5, 4.6, 6.7): phần dùng chung của nhiên liệu, bảo dưỡng, sửa chữa — tạo lần đổ khi ghi sổ phiếu xuất cho máy,
// tính tiêu hao thực tế, trạng thái kế hoạch bảo dưỡng, tự tạo lệnh bảo dưỡng khi đến hạn, nhắc loại MAY_THI_CONG.
// - Dự án của máy (nơi máy đang ở) trước khi có điều động (M13-8): dự án của lần dùng gần nhất — thẻ chấm công đã duyệt có giờ máy
//   hoặc lần đổ nhiên liệu. Chưa có lần nào thì lệnh bảo dưỡng tự tạo không gắn dự án (chỉ người toàn công ty thấy, không vào nhắc).
import { inProjectSet, projectsWith, type ProjectSet, type UserContext } from '../access/user-context.js';
import type { Permission } from '../access/permissions.js';
import { writeAudit } from '../common/audit.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { locationsAt } from './dispatch-service.js';
import { machineConfigOf, MACHINE_SETTING_KEY, type MachineConfig } from './machine-calc.js';
import { fuelConsumption, OPEN_WORK_ORDER_STATUSES, planState, quantityText, type ConsumptionResult, type Measure, type PlanState } from './maintenance-calc.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export const toScaled = (v: { toFixed(d: number): string } | null | undefined): bigint | null => (v == null ? null : parseQuantity(v.toFixed(4)));
const DAY_MS = 86_400_000;
const dayOf = (d: Date) => new Date(Math.floor(d.getTime() / DAY_MS) * DAY_MS);

export async function loadMachineConfig(db: Db): Promise<MachineConfig> {
  const row = await (db as PrismaService).appSetting.findUnique({
    where: { key: MACHINE_SETTING_KEY },
  });
  return machineConfigOf(row?.value);
}

/** Số đồng hồ mới nhất của từng máy (null nếu chưa có). */
async function currentMeters(db: Db, ids: readonly string[]): Promise<Map<string, bigint>> {
  if (!ids.length) return new Map();
  const rows = await (db as PrismaService).machineMeterReading.findMany({
    where: { machineId: { in: [...ids] } },
    orderBy: [{ readAt: 'desc' }, { createdAt: 'desc' }],
    distinct: ['machineId'],
  });
  return new Map(rows.map((r) => [r.machineId, toScaled(r.value)!]));
}

/** Dự án máy đang ở: điều động đã xác nhận phủ hôm nay (M13-8); không có thì dự án của lần dùng gần nhất (thẻ chấm công đã duyệt có giờ máy, lần đổ nhiên liệu). */
export async function machineLastProjects(db: Db, ids: readonly string[]): Promise<Map<string, string>> {
  const p = db as PrismaService;
  if (!ids.length) return new Map();
  const [lines, fuels] = await Promise.all([
    p.timesheetMachineLine.findMany({
      where: { machineId: { in: [...ids] }, timesheet: { status: 'DA_DUYET' } },
      select: {
        machineId: true,
        projectId: true,
        timesheet: { select: { date: true } },
      },
    }),
    p.fuelLog.findMany({
      where: { machineId: { in: [...ids] } },
      select: { machineId: true, projectId: true, date: true },
    }),
  ]);
  const best = new Map<string, { projectId: string; at: number }>();
  const offer = (machineId: string, projectId: string, at: number) => {
    const cur = best.get(machineId);
    if (!cur || at >= cur.at) best.set(machineId, { projectId, at });
  };
  lines.forEach((l) => offer(l.machineId, l.projectId, l.timesheet.date.getTime()));
  fuels.forEach((f) => offer(f.machineId, f.projectId, f.date.getTime()));
  const result = new Map([...best].map(([k, v]) => [k, v.projectId]));
  // M13-8 (docs/49 mục 3.4): máy có điều động đã xác nhận phủ hôm nay thì nơi đang ở là dự án của điều động đó (ưu tiên hơn lần dùng gần nhất).
  // "Hôm nay" theo giờ Việt Nam (UTC+7) như nhật ký, chấm công, điều động — tránh lệch một ngày từ 0 giờ đến 7 giờ sáng (sửa lỗi kiểm thử M13-8 bài 11, làm cùng GL-4f).
  const vnToday = new Date(`${new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
  for (const [machineId, projectId] of await locationsAt(db, 'MAY', ids, vnToday)) result.set(machineId, projectId);
  return result;
}

// ---------------------------------------------------------------- Số lệnh

/**
 * Số lệnh chạy chung toàn công ty. Đọc bằng SQL thuần (không qua lớp lọc phạm vi — người báo hỏng chỉ thấy lệnh của dự án mình nhưng
 * số lệnh phải không trùng với dự án khác); không có dữ liệu nào của dự án khác lộ ra ngoài con số thứ tự.
 */
export async function nextWorkOrderNumber(db: Db): Promise<{ seq: number; number: string }> {
  // Khóa theo giao dịch để hai lệnh tạo cùng lúc không lấy trùng số (người gọi chạy trong giao dịch).
  await (db as PrismaService).$queryRaw`SELECT pg_advisory_xact_lock(368005)::text AS khoa`;
  const rows = (await (db as PrismaService).$queryRaw`SELECT COALESCE(MAX("seq"), 0)::int AS max FROM "WorkOrder"`) as {
    max: number;
  }[];
  const seq = Number(rows[0]?.max ?? 0) + 1;
  return { seq, number: `LSC-${String(seq).padStart(5, '0')}` };
}

// ---------------------------------------------------------------- Nhiên liệu từ phiếu xuất kho (docs/49 mục 4.5)

/**
 * Ghi sổ phiếu xuất đối tượng MAY_THI_CONG: mỗi dòng không gắn lệnh sửa chữa (dòng gắn lệnh là phụ tùng) là một lần đổ nguồn KHO.
 * Máy có khai vật tư nhiên liệu thì chỉ dòng đúng vật tư đó là lần đổ. Phiếu hoàn của phiếu đó: lần đổ âm (trả lại kho).
 * Gọi trong giao dịch ghi sổ. Chạy lại không tạo trùng (khóa duy nhất theo dòng phiếu).
 */
export async function recordFuelFromVoucher(tx: Db, voucherId: string, userId: string): Promise<number> {
  const p = tx as PrismaService;
  const voucher = await p.stockVoucher.findUnique({
    where: { id: voucherId },
    include: { lines: { orderBy: { sortOrder: 'asc' } } },
  });
  if (!voucher || !voucher.projectId || voucher.status !== 'DA_GHI_SO') return 0;
  let issue = voucher;
  let sign = 1n;
  let sourceLineOf: (line: { id: string; sourceLineId: string | null }) => string | null = (l) => l.id;
  if (voucher.kind === 'PHIEU_HOAN') {
    const source = voucher.sourceVoucherId
      ? await p.stockVoucher.findUnique({
          where: { id: voucher.sourceVoucherId },
          include: { lines: true },
        })
      : null;
    if (!source) return 0;
    issue = source;
    sign = -1n;
    sourceLineOf = (l) => l.sourceLineId;
  } else if (voucher.kind !== 'PHIEU_XUAT') return 0;
  if (issue.issueTarget !== 'MAY_THI_CONG' || !issue.machineId) return 0;
  const machine = await p.machine.findUnique({
    where: { id: issue.machineId },
    select: { id: true, fuelMaterialId: true },
  });
  if (!machine) return 0;
  const issueLines = new Map(issue.lines.map((l) => [l.id, l]));
  let created = 0;
  for (const line of voucher.lines) {
    const origin = issueLines.get(sourceLineOf(line) ?? '');
    if (!origin || origin.workOrderId) continue;
    if (machine.fuelMaterialId && origin.materialId !== machine.fuelMaterialId) continue;
    const qty = toScaled(line.quantity) ?? 0n;
    const done = await p.fuelLog.createMany({
      data: [
        {
          projectId: voucher.projectId,
          machineId: machine.id,
          date: voucher.date,
          quantity: formatQuantity(sign * qty),
          source: 'KHO',
          stockVoucherId: voucher.id,
          stockVoucherLineId: line.id,
          note: sign < 0n ? `Hoàn kho theo phiếu ${voucher.number}` : `Xuất kho theo phiếu ${voucher.number}`,
          createdById: userId,
        },
      ],
      skipDuplicates: true,
    });
    created += done.count;
  }
  return created;
}

// ---------------------------------------------------------------- Tiêu hao thực tế

export interface ConsumptionTotals extends ConsumptionResult {
  tuNgay: Date;
  denNgay: Date;
  tongLit: bigint;
  phutChay: number;
  soCa: number;
  soKm: bigint;
}

/** Tiêu hao của một máy trong khoảng ngày [from, to], ở một dự án (hoặc mọi dự án khi projectId null). */
export async function machineConsumption(
  db: Db,
  machine: {
    id: string;
    measure: Measure;
    fuelNorm: { toFixed(d: number): string } | null;
  },
  projectId: string | null,
  from: Date,
  to: Date,
  thresholdPercent: number,
): Promise<ConsumptionTotals> {
  const p = db as PrismaService;
  const inProject = projectId ? { projectId } : {};
  const [fuels, lines] = await Promise.all([
    p.fuelLog.findMany({
      where: {
        machineId: machine.id,
        ...inProject,
        date: { gte: from, lte: to },
      },
      select: { quantity: true },
    }),
    p.timesheetMachineLine.findMany({
      where: {
        machineId: machine.id,
        ...inProject,
        timesheet: {
          status: 'DA_DUYET',
          supersededAt: null,
          date: { gte: from, lte: to },
        },
      },
      select: {
        timesheetId: true,
        runMinutes: true,
        meterStart: true,
        meterEnd: true,
      },
    }),
  ]);
  const liters = fuels.reduce((a, f) => a + (toScaled(f.quantity) ?? 0n), 0n);
  const runMinutes = lines.reduce((a, l) => a + l.runMinutes, 0);
  const shifts = new Set(lines.filter((l) => l.runMinutes > 0).map((l) => l.timesheetId)).size;
  const km = lines.reduce((a, l) => {
    const s = toScaled(l.meterStart);
    const e = toScaled(l.meterEnd);
    return s !== null && e !== null && e > s ? a + (e - s) : a;
  }, 0n);
  const result = fuelConsumption(
    {
      measure: machine.measure,
      norm: toScaled(machine.fuelNorm),
      liters,
      runMinutes,
      shifts,
      km,
    },
    thresholdPercent,
  );
  return {
    ...result,
    tuNgay: from,
    denNgay: to,
    tongLit: liters,
    phutChay: runMinutes,
    soCa: shifts,
    soKm: km,
  };
}

// ---------------------------------------------------------------- Kế hoạch bảo dưỡng

type PlanRow = Awaited<ReturnType<PrismaService['maintenancePlan']['findFirstOrThrow']>>;
type MachineLite = {
  id: string;
  code: string;
  name: string;
  machineType: string;
  status: string;
  measure: Measure;
};

export interface PlanMachineState extends PlanState {
  planId: string;
  machineId: string;
  lanGanNhat: {
    soDongHo: bigint | null;
    ngay: Date;
    nguon: 'LENH' | 'KE_HOACH' | 'LUC_LAP';
  };
  lenhMoId: string | null;
}

/** Máy áp dụng của kế hoạch: máy được gắn, hoặc mọi máy loại đó đang dùng (không tính máy đã ngừng dùng, đã trả). */
async function machinesOfPlans(db: Db, plans: readonly PlanRow[], onlyMachineIds?: readonly string[]): Promise<Map<string, MachineLite[]>> {
  const p = db as PrismaService;
  const ids = [...new Set(plans.map((x) => x.machineId).filter((v): v is string => Boolean(v)))];
  const types = [...new Set(plans.map((x) => x.machineType).filter((v): v is string => Boolean(v)))];
  const select = {
    id: true,
    code: true,
    name: true,
    machineType: true,
    status: true,
    measure: true,
  } as const;
  const rows =
    ids.length || types.length
      ? await p.machine.findMany({
          where: {
            OR: [...(ids.length ? [{ id: { in: ids } }] : []), ...(types.length ? [{ machineType: { in: types } }] : [])],
            ...(onlyMachineIds ? { id: { in: [...onlyMachineIds] } } : {}),
          },
          select,
        })
      : [];
  const result = new Map<string, MachineLite[]>();
  for (const plan of plans) {
    result.set(
      plan.id,
      (rows as MachineLite[]).filter((m) => (plan.machineId ? m.id === plan.machineId : m.machineType === plan.machineType && m.status !== 'NGUNG_DUNG' && m.status !== 'DA_TRA')),
    );
  }
  return result;
}

/**
 * Trạng thái từng cặp kế hoạch × máy tại ngày `at`. Lần làm gần nhất: lệnh bảo dưỡng xong gần nhất của cặp đó; không có thì mốc ghi ở
 * kế hoạch (máy cụ thể); không có nữa thì lúc lập kế hoạch (số đồng hồ tại lúc lập — số gần nhất trước đó, không có thì số đầu tiên sau).
 */
export async function planMachineStates(db: Db, at: Date, filter: { planIds?: string[]; machineIds?: string[] } = {}): Promise<{ plan: PlanRow; machine: MachineLite; state: PlanMachineState }[]> {
  const p = db as PrismaService;
  const plans = await p.maintenancePlan.findMany({
    where: {
      active: true,
      ...(filter.planIds ? { id: { in: filter.planIds } } : {}),
    },
    orderBy: { createdAt: 'asc' },
  });
  if (!plans.length) return [];
  const machinesBy = await machinesOfPlans(db, plans, filter.machineIds);
  const allMachineIds = [...new Set([...machinesBy.values()].flat().map((m) => m.id))];
  if (!allMachineIds.length) return [];
  const planIds = plans.map((x) => x.id);
  const [meters, orders, readings] = await Promise.all([
    currentMeters(db, allMachineIds),
    p.workOrder.findMany({
      where: {
        planId: { in: planIds },
        machineId: { in: allMachineIds },
        status: { in: ['XONG', 'DONG', ...OPEN_WORK_ORDER_STATUSES] },
      },
      select: {
        id: true,
        planId: true,
        machineId: true,
        status: true,
        finishedAt: true,
        finishMeter: true,
      },
    }),
    p.machineMeterReading.findMany({
      where: { machineId: { in: allMachineIds } },
      orderBy: [{ readAt: 'asc' }, { createdAt: 'asc' }],
      select: { machineId: true, readAt: true, value: true },
    }),
  ]);
  const out: {
    plan: PlanRow;
    machine: MachineLite;
    state: PlanMachineState;
  }[] = [];
  for (const plan of plans) {
    for (const machine of machinesBy.get(plan.id) ?? []) {
      const mine = orders.filter((o) => o.planId === plan.id && o.machineId === machine.id);
      const done = mine.filter((o) => (o.status === 'XONG' || o.status === 'DONG') && o.finishedAt).sort((a, b) => b.finishedAt!.getTime() - a.finishedAt!.getTime())[0];
      const open = mine.find((o) => (OPEN_WORK_ORDER_STATUSES as readonly string[]).includes(o.status));
      let last: PlanMachineState['lanGanNhat'];
      if (done)
        last = {
          soDongHo: toScaled(done.finishMeter),
          ngay: done.finishedAt!,
          nguon: 'LENH',
        };
      else if (plan.machineId && (plan.lastDoneDate || plan.lastDoneMeter))
        last = {
          soDongHo: toScaled(plan.lastDoneMeter),
          ngay: plan.lastDoneDate ?? plan.createdAt,
          nguon: 'KE_HOACH',
        };
      else {
        const mineReadings = readings.filter((r) => r.machineId === machine.id);
        const before = mineReadings.filter((r) => r.readAt.getTime() <= plan.createdAt.getTime()).at(-1);
        const after = mineReadings.find((r) => r.readAt.getTime() > plan.createdAt.getTime());
        last = {
          soDongHo: toScaled((before ?? after)?.value),
          ngay: plan.createdAt,
          nguon: 'LUC_LAP',
        };
      }
      const state = planState(
        {
          intervalHours: toScaled(plan.intervalHours),
          intervalDays: plan.intervalDays,
          warnHours: toScaled(plan.warnHours),
          warnDays: plan.warnDays,
        },
        {
          meter: machine.measure === 'CA' ? null : last.soDongHo,
          date: last.ngay,
        },
        {
          meter: machine.measure === 'CA' ? null : (meters.get(machine.id) ?? null),
          date: at,
        },
      );
      out.push({
        plan,
        machine,
        state: {
          ...state,
          planId: plan.id,
          machineId: machine.id,
          lanGanNhat: last,
          lenhMoId: open?.id ?? null,
        },
      });
    }
  }
  return out;
}

/**
 * Kế hoạch đến hạn mà chưa có lệnh mở thì tự tạo lệnh BAO_DUONG trạng thái MOI (một kế hoạch chỉ một lệnh mở cho mỗi máy — chỉ mục duy
 * nhất có điều kiện ở cơ sở dữ liệu chặn cả khi hai lượt chạy cùng lúc). Gọi sau khi có số đồng hồ mới, khi lệnh bảo dưỡng xong, và
 * hằng ngày cùng lượt gửi nhắc. Trả các lệnh mới.
 */
export async function syncMaintenanceOrders(db: Db, at: Date, userId: string | null, machineIds?: string[]): Promise<{ id: string; number: string; machineId: string; planId: string }[]> {
  const p = db as PrismaService;
  const states = (await planMachineStates(db, at, machineIds ? { machineIds } : {})).filter((s) => s.state.trangThai === 'DEN_HAN' && !s.state.lenhMoId);
  if (!states.length) return [];
  const projects = await machineLastProjects(db, [...new Set(states.map((s) => s.machine.id))]);
  const created: {
    id: string;
    number: string;
    machineId: string;
    planId: string;
  }[] = [];
  for (const { plan, machine, state } of states) {
    const exists = await p.workOrder.findFirst({
      where: {
        planId: plan.id,
        machineId: machine.id,
        status: { in: [...OPEN_WORK_ORDER_STATUSES] },
      },
      select: { id: true },
    });
    if (exists) continue;
    const projectId = projects.get(machine.id) ?? null;
    try {
      const row = await p.$transaction(async (tx) => {
        const { seq, number } = await nextWorkOrderNumber(tx);
        const row = await tx.workOrder.create({
          data: {
            projectId,
            seq,
            number,
            machineId: machine.id,
            kind: 'BAO_DUONG',
            planId: plan.id,
            description: `Bảo dưỡng định kỳ "${plan.name}": ${state.lyDo}.`,
            severity: 'VAN_CHAY',
            status: 'MOI',
            reportedById: null,
          },
        });
        await tx.workOrderEvent.create({
          data: {
            projectId,
            workOrderId: row.id,
            toStatus: 'MOI',
            userId,
            note: 'Tự tạo khi kế hoạch bảo dưỡng đến hạn',
          },
        });
        await writeAudit(tx, {
          entityType: 'WorkOrder',
          entityId: row.id,
          action: 'TU_TAO',
          projectId,
          userId,
          after: row,
        });
        return row;
      });
      created.push({
        id: row.id,
        number: row.number,
        machineId: machine.id,
        planId: plan.id,
      });
    } catch (error) {
      // Lượt chạy khác vừa tạo lệnh mở cho cùng kế hoạch × máy (chỉ mục duy nhất có điều kiện): bỏ qua.
      if (!String((error as Error)?.message ?? '').includes('Unique constraint')) throw error;
    }
  }
  return created;
}

// ---------------------------------------------------------------- Nhắc loại MAY_THI_CONG (docs/49 mục 6.7)

type ReminderItem = {
  loai: 'MAY_THI_CONG';
  id: string;
  khoaId?: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number };
};

function unionSets(a: ProjectSet, b: ProjectSet): ProjectSet {
  if (a === 'ALL' || b === 'ALL') return 'ALL';
  return new Set([...a, ...b]);
}

/**
 * Nhắc máy thi công cho chỉ huy trưởng (người duyệt chấm công) và phòng thiết bị (người xử lý lệnh sửa chữa) của dự án: lệnh bảo dưỡng
 * đến hạn đang mở, kế hoạch sắp đến hạn, lệnh mới hoặc chờ phụ tùng quá N ngày, tiêu hao bất thường trong N ngày gần nhất. Chỉ mục có dự
 * án (dòng nhắc thuộc dự án — qua lớp lọc phạm vi). Máy thuê (sắp trả, quá hạn, nằm không): machine-rentals.controller.ts (M13-6).
 */
export async function machineReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<ReminderItem[]> {
  const perms: Permission[] = ['MAY_SUA_CHUA_XU_LY', 'CHAM_CONG_DUYET'];
  const allowed = perms.map((x) => projectsWith(me, x)).reduce(unionSets);
  if (allowed !== 'ALL' && allowed.size === 0) return [];
  const config = await loadMachineConfig(prisma);
  const scoped = prisma.forUser(me);
  const inScope = allowed === 'ALL' ? { projectId: { not: null } } : { projectId: { in: [...allowed] } };
  const items: ReminderItem[] = [];
  const day = dayOf(at);

  const open = await scoped.workOrder.findMany({
    where: { ...inScope, status: { in: [...OPEN_WORK_ORDER_STATUSES] } },
    include: { machine: { select: { code: true, name: true } } },
  });
  for (const o of open) {
    if (!o.projectId || !inProjectSet(allowed, o.projectId)) continue;
    const what = `máy ${o.machine.code} – ${o.machine.name}`;
    if (o.kind === 'BAO_DUONG' && o.status === 'MOI') {
      items.push({
        loai: 'MAY_THI_CONG',
        id: o.id,
        khoaId: `bao-duong:${o.id}`,
        duAnId: o.projectId,
        moTa: `Bảo dưỡng đến hạn: lệnh ${o.number} của ${what} chưa được xử lý`,
        hetHan: dayOf(o.reportedAt),
        muc: {
          kind: 'QUA_HAN',
          daysLeft: daysBetween(day, dayOf(o.reportedAt)),
        },
      });
      continue;
    }
    if (o.status === 'MOI' || o.status === 'CHO_PHU_TUNG') {
      const due = new Date(dayOf(o.statusChangedAt).getTime() + config.soNgayNhacLenhTon * DAY_MS);
      if (due.getTime() > day.getTime()) continue;
      items.push({
        loai: 'MAY_THI_CONG',
        id: o.id,
        khoaId: `lenh-ton:${o.id}:${o.status}`,
        duAnId: o.projectId,
        moTa: `Lệnh ${o.kind === 'SUA_CHUA' ? 'sửa chữa' : 'bảo dưỡng'} ${o.number} của ${what} ${o.status === 'MOI' ? 'chưa được duyệt' : 'đang chờ phụ tùng'} quá ${config.soNgayNhacLenhTon} ngày`,
        hetHan: due,
        muc: { kind: 'QUA_HAN', daysLeft: daysBetween(day, due) },
      });
    }
  }

  // Kế hoạch sắp đến hạn: dòng nhắc thuộc dự án của lần dùng gần nhất của máy.
  const soon = (await planMachineStates(prisma, at)).filter((s) => s.state.trangThai === 'SAP_DEN_HAN');
  if (soon.length) {
    const projects = await machineLastProjects(prisma, [...new Set(soon.map((s) => s.machine.id))]);
    for (const { plan, machine, state } of soon) {
      const projectId = projects.get(machine.id);
      if (!projectId || !inProjectSet(allowed, projectId)) continue;
      const left = state.conNgay ?? 0;
      items.push({
        loai: 'MAY_THI_CONG',
        id: plan.id,
        khoaId: `sap-bao-duong:${plan.id}:${machine.id}`,
        duAnId: projectId,
        moTa: `Sắp đến hạn bảo dưỡng "${plan.name}" của máy ${machine.code} – ${machine.name} (${state.lyDo})`,
        hetHan: new Date(day.getTime() + Math.max(0, left) * DAY_MS),
        muc: { kind: 'MOC', moc: 0, daysLeft: Math.max(0, left) },
      });
    }
  }

  // Tiêu hao bất thường theo máy × dự án trong N ngày gần nhất.
  const from = new Date(day.getTime() - (config.soNgayDanhGiaTieuHao - 1) * DAY_MS);
  const pairs = await scoped.fuelLog.findMany({
    where: {
      ...(allowed === 'ALL' ? {} : { projectId: { in: [...allowed] } }),
      date: { gte: from, lte: day },
    },
    select: { machineId: true, projectId: true },
    distinct: ['machineId', 'projectId'],
  });
  if (pairs.length) {
    const machines = new Map(
      (
        await prisma.machine.findMany({
          where: {
            id: { in: [...new Set(pairs.map((x) => x.machineId))] },
            fuelNorm: { not: null },
          },
          select: {
            id: true,
            code: true,
            name: true,
            measure: true,
            fuelNorm: true,
          },
        })
      ).map((m) => [m.id, m]),
    );
    for (const pair of pairs) {
      const machine = machines.get(pair.machineId);
      if (!machine || !inProjectSet(allowed, pair.projectId)) continue;
      const result = await machineConsumption(prisma, machine, pair.projectId, from, day, config.nguongLechTieuHaoPhanTram);
      if (!result.batThuong) continue;
      items.push({
        loai: 'MAY_THI_CONG',
        id: machine.id,
        khoaId: `tieu-hao:${machine.id}:${pair.projectId}:${day.toISOString().slice(0, 7)}`,
        duAnId: pair.projectId,
        moTa: `Tiêu hao nhiên liệu bất thường của máy ${machine.code} – ${machine.name} trong ${config.soNgayDanhGiaTieuHao} ngày gần nhất: ${result.ghiChu}`,
        hetHan: day,
        muc: { kind: 'QUA_HAN', daysLeft: 0 },
      });
    }
  }
  return items;
}

export { quantityText };
