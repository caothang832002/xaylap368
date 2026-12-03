// M21-8 (docs/54 mục 3.7, 4.9, 4.10; kiểm thử M21 số 14): kế hoạch huy động nguồn lực — tính khi xem, không lưu nhu cầu.
// - Đầu vào: kế hoạch sản lượng ĐÃ DUYỆT (phiên bản đã duyệt mới nhất của mỗi hợp đồng × năm, M21-2), dòng có dòng BOQ và khối lượng.
//   Dòng chỉ có giá trị, không có khối lượng: không tính, liệt kê "kế hoạch chưa có khối lượng".
// - Hao phí nhân công, máy: nguồn chọn được — định mức nội bộ (mặc định, đúng hàm tra định mức của giá thành ngày M21-5 `normResolver`),
//   năng suất thực tế 30 ngày gần nhất của dự án (đúng hàm gộp của M21-6 `productivityByWorkType`), hoặc một bộ số liệu tham khảo đã
//   duyệt (áp cho dòng cùng loại công việc với bộ). Dòng không có số liệu của nguồn đã chọn thì dùng định mức nội bộ và ghi rõ nguồn
//   của dòng (quyết định của luồng A). Vật tư luôn theo định mức vật tư M9 (mục 4.9).
// - Khả năng đáp ứng: điều động M13 (ResourceAssignment) — xem resource-plan-calc.ts.
// - Kế hoạch vật tư tháng: nhu cầu theo tháng cạnh tồn kho các kho của dự án (số dư sổ kho M9) và đề xuất vật tư đang chờ duyệt (M9-3).
// - Không có số tiền nào trong kết quả (quyền xem: DU_AN_XEM qua lớp lọc phạm vi dự án).
import { BadRequestException } from '@nestjs/common';
import { laborConfigOf, LABOR_SETTING_KEY } from '../labor/labor-calc.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { monthRange } from '../schedule/period-plan-calc.js';
import { projectCalendar } from '../schedule/schedule-queries.js';
import { scaledRate } from '../stock/norm-queries.js';
import { loadBalances } from '../stock/stock-queries.js';
import { hoursPerUnit } from './daily-unit-cost-calc.js';
import { lineInfos, normResolver } from './daily-unit-cost.js';
import { outputConfig } from './output-config.js';
import { loadLineDayFacts } from './productivity-actual.js';
import { productivityByWorkType } from './productivity-actual-calc.js';
import {
  capacityOf, gapOf, horizonPeriods, isoDay, lineDemand, monthQuantityInWeeks, suggestedRequisition,
  type AssignmentSpan, type LineConsumption, type MachineRate, type Period, type ResourceSource,
} from './resource-plan-calc.js';

const scaled = (q: { toFixed(digits: number): string }) => parseQuantity(q.toFixed(4)) ?? 0n;
const DAY = 86_400_000;

export interface ResourcePlanQuery {
  today: Date;
  source: ResourceSource;
  referenceSetCode?: string | null;
  /** M21-8b: số tuần chia tuần (bảng điều phối M13 dùng đúng tầm nhìn của bảng); không ghi thì theo cấu hình soTuanChiaTuanHuyDong. */
  weeks?: number;
}

interface PlanLine {
  planId: string;
  contractId: string;
  version: number;
  month: Period;
  boqLineKey: string;
  wbsNodeId: string | null;
  quantity: bigint;
}

type LineSource = ResourceSource | null;

export async function buildResourcePlan(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, q: ResourcePlanQuery) {
  const cfg = await outputConfig(prisma);
  const labor = laborConfigOf((await prisma.appSetting.findUnique({ where: { key: LABOR_SETTING_KEY } }))?.value);
  const { calendar } = await projectCalendar(prisma, scoped, projectId);
  const { months, weeks } = horizonPeriods(q.today, cfg.tamNhinHuyDongThang, q.weeks ?? cfg.soTuanChiaTuanHuyDong);

  // ---- Kế hoạch đã duyệt (phiên bản đã duyệt mới nhất của mỗi hợp đồng × năm) trong các tháng cần xét.
  const monthKeys = new Map<string, Period>();
  for (const m of months) monthKeys.set(isoDay(m.from).slice(0, 7), m);
  for (const w of weeks) for (const d of [w.from, w.to]) {
    const key = isoDay(d).slice(0, 7);
    if (!monthKeys.has(key)) monthKeys.set(key, { kind: 'THANG', ...monthRange(d.getUTCFullYear(), d.getUTCMonth() + 1) });
  }
  const years = [...new Set([...monthKeys.values()].map((m) => m.from.getUTCFullYear()))];
  const plans = await scoped.outputPlan.findMany({ where: { projectId, year: { in: years }, status: 'DA_DUYET' }, include: { lines: true }, orderBy: { version: 'desc' } });
  const latest = new Map<string, (typeof plans)[number]>();
  for (const p of plans) if (!latest.has(`${p.contractId}|${p.year}`)) latest.set(`${p.contractId}|${p.year}`, p);
  const lines: PlanLine[] = [];
  const noQuantity: { keHoachId: string; thang: string; hangMucId: string | null; dongBoqKey: string | null; ghiChu: string }[] = [];
  for (const p of latest.values()) {
    for (const l of p.lines) {
      const mk = `${p.year}-${String(l.month).padStart(2, '0')}`;
      const month = monthKeys.get(mk);
      if (!month) continue;
      const quantity = l.quantity ? scaled(l.quantity) : null;
      if (!l.boqLineKey || quantity === null || quantity <= 0n) {
        noQuantity.push({ keHoachId: p.id, thang: mk, hangMucId: l.wbsNodeId, dongBoqKey: l.boqLineKey, ghiChu: 'kế hoạch chưa có khối lượng' });
        continue;
      }
      lines.push({ planId: p.id, contractId: p.contractId, version: p.version, month, boqLineKey: l.boqLineKey, wbsNodeId: l.wbsNodeId, quantity });
    }
  }

  // ---- Hao phí theo nguồn.
  const keys = [...new Set(lines.map((l) => l.boqLineKey))];
  // Client hệ thống (người gọi đã kiểm phạm vi dự án): định mức của loại công việc là cấu hình toàn công ty, không có projectId.
  const infos = await lineInfos(prisma, projectId, keys);
  const normsFor = await normResolver(prisma, projectId, infos);

  let reference: { code: string; workTypeId: string; labor: bigint | null; machines: Map<string, MachineRate> } | null = null;
  if (q.source === 'BO_THAM_KHAO') {
    if (!q.referenceSetCode) throw new BadRequestException('Chọn bộ số liệu tham khảo (maBo) khi nguồn hao phí là bộ tham khảo.');
    const set = await prisma.productivityReferenceSet.findUnique({ where: { code: q.referenceSetCode }, include: { values: true } });
    if (!set || set.status !== 'DA_DUYET') throw new BadRequestException('Không tìm thấy bộ số liệu tham khảo đã duyệt có mã này.');
    const laborValue = set.values.find((v) => v.kind === 'GIO_CONG_TREN_DV' && v.rate);
    const machines = new Map<string, MachineRate>();
    for (const v of set.values) if (v.kind === 'GIO_MAY_TREN_DV' && v.machineType && v.rate) machines.set(v.machineType, { unit: 'GIO_MAY', rate: scaledRate(v.rate) });
    reference = { code: set.code, workTypeId: set.workTypeId, labor: laborValue?.rate ? scaledRate(laborValue.rate) : null, machines };
  }
  let actual: ReturnType<typeof productivityByWorkType> | null = null;
  if (q.source === 'THUC_TE_30') {
    const to = new Date(q.today.getTime() - DAY);
    const from = new Date(q.today.getTime() - 30 * DAY);
    actual = productivityByWorkType(await loadLineDayFacts(prisma, projectId, isoDay(from), isoDay(to)));
  }

  const consumptionCache = new Map<string, { c: LineConsumption; source: LineSource }>();
  const consumption = async (key: string, at: Date) => {
    const ck = `${key}|${isoDay(at)}`;
    const hit = consumptionCache.get(ck);
    if (hit) return hit;
    const norms = await normsFor(key, isoDay(at));
    const workTypeId = infos.get(key)?.workTypeId ?? null;
    let out: { c: LineConsumption; source: LineSource } = {
      c: { laborHoursPerUnit: norms.laborHoursPerUnit, machines: new Map(norms.machines), materials: norms.materials },
      source: norms.source ? 'NOI_BO' : null,
    };
    if (reference && workTypeId === reference.workTypeId) {
      out = { c: { laborHoursPerUnit: reference.labor, machines: reference.machines, materials: norms.materials }, source: 'BO_THAM_KHAO' };
    } else if (actual && workTypeId && actual.has(workTypeId)) {
      const w = actual.get(workTypeId)!;
      const machines = new Map<string, MachineRate>();
      for (const [t, m] of w.machines) {
        const rate = hoursPerUnit(m.runMinutes, m.standardQuantity);
        if (rate !== null) machines.set(t, { unit: 'GIO_MAY', rate });
      }
      out = { c: { laborHoursPerUnit: hoursPerUnit(w.laborMinutes, w.standardQuantity), machines, materials: norms.materials }, source: 'THUC_TE_30' };
    }
    consumptionCache.set(ck, out);
    return out;
  };

  // ---- Khả năng đáp ứng theo điều động M13 (đã xác nhận).
  const assignments = await scoped.resourceAssignment.findMany({
    where: { projectId, kind: { in: ['MAY', 'TO_DOI', 'CONG_NHAN'] }, status: { in: ['XAC_NHAN', 'DANG_O', 'KET_THUC'] } },
    select: { kind: true, fromDate: true, toDate: true, machineId: true, crewId: true, workerId: true },
  });
  const machineIds = [...new Set(assignments.map((a) => a.machineId).filter((v): v is string => Boolean(v)))];
  const crewIds = [...new Set(assignments.map((a) => a.crewId).filter((v): v is string => Boolean(v)))];
  const machineType = new Map(machineIds.length ? (await prisma.machine.findMany({ where: { id: { in: machineIds } }, select: { id: true, machineType: true } })).map((m) => [m.id, m.machineType]) : []);
  const crewSize = new Map<string, number>();
  if (crewIds.length) for (const w of await prisma.worker.findMany({ where: { crewId: { in: crewIds }, active: true }, select: { crewId: true } })) crewSize.set(w.crewId!, (crewSize.get(w.crewId!) ?? 0) + 1);
  const spans: AssignmentSpan[] = assignments.map((a) => ({
    kind: a.kind as AssignmentSpan['kind'], fromDate: a.fromDate, toDate: a.toDate,
    headcount: a.kind === 'CONG_NHAN' ? 1 : a.kind === 'TO_DOI' ? (crewSize.get(a.crewId ?? '') ?? 0) : 0,
    machineType: a.machineId ? (machineType.get(a.machineId) ?? null) : null,
  }));

  // ---- Nhu cầu theo kỳ.
  const sourceCount = new Map<string, number>();
  const missingLabor = new Set<string>();
  const periodRows = [];
  for (const period of [...months, ...weeks]) {
    let workdays = 0n;
    const machineHours = new Map<string, bigint>();
    const materials = new Map<string, bigint>();
    for (const l of lines) {
      let qty: bigint;
      if (period.kind === 'THANG') {
        if (l.month.from.getTime() !== period.from.getTime()) continue;
        qty = l.quantity;
      } else {
        if (l.month.to < period.from || l.month.from > period.to) continue;
        qty = monthQuantityInWeeks(calendar, l.month, l.quantity, [period]).get(isoDay(period.from)) ?? 0n;
        if (qty === 0n) continue;
      }
      const { c, source } = await consumption(l.boqLineKey, l.month.from);
      const d = lineDemand(qty, infos.get(l.boqLineKey)?.conversionFactor ?? null, c, labor.phutMotCong, cfg.gioChayMayBinhQuanNgay);
      if (period.kind === 'THANG') sourceCount.set(source ?? 'CHUA_CO', (sourceCount.get(source ?? 'CHUA_CO') ?? 0) + 1);
      if (d.workdays === null) missingLabor.add(l.boqLineKey);
      else workdays += d.workdays;
      for (const [t, h] of d.machineHours) machineHours.set(t, (machineHours.get(t) ?? 0n) + h);
      for (const [m, v] of d.materials) materials.set(m, (materials.get(m) ?? 0n) + v);
    }
    const cap = capacityOf(calendar, spans, period, cfg.gioChayMayBinhQuanNgay);
    periodRows.push({ period, workdays, machineHours, materials, cap });
  }

  // ---- Vật tư: danh mục, tồn kho dự án, đề xuất đang chờ duyệt.
  const materialIds = [...new Set(periodRows.flatMap((r) => [...r.materials.keys()]))];
  const materialRows = materialIds.length ? await prisma.material.findMany({ where: { id: { in: materialIds } }, select: { id: true, code: true, name: true, unit: true } }) : [];
  const materialInfo = new Map(materialRows.map((m) => [m.id, m]));
  const warehouses = await scoped.warehouse.findMany({ where: { projectId }, select: { id: true } });
  const onHand = new Map<string, bigint>();
  if (materialIds.length) {
    for (const [key, b] of await loadBalances(scoped, warehouses.map((w) => w.id), materialIds)) {
      const materialId = key.split(':')[1];
      if (materialId) onHand.set(materialId, (onHand.get(materialId) ?? 0n) + b.quantity);
    }
  }
  const pending = new Map<string, bigint>();
  if (materialIds.length) {
    for (const l of await scoped.materialRequisitionLine.findMany({ where: { projectId, materialId: { in: materialIds }, requisition: { status: 'CHO_DUYET' } }, select: { materialId: true, quantity: true } })) {
      pending.set(l.materialId, (pending.get(l.materialId) ?? 0n) + scaled(l.quantity));
    }
  }

  return { cfg, months, weeks, periodRows, materialInfo, onHand, pending, noQuantity, sourceCount, missingLabor: [...missingLabor], infos, reference, planVersions: [...latest.values()].map((p) => ({ keHoachId: p.id, hopDongId: p.contractId, nam: p.year, phienBan: p.version })) };
}

export type ResourcePlan = Awaited<ReturnType<typeof buildResourcePlan>>;

const fq = (v: bigint) => formatQuantity(v);

/** Dạng trả về của API (tên trường tiếng Việt). Không có số tiền. */
export function resourcePlanView(plan: ResourcePlan) {
  const material = (id: string) => plan.materialInfo.get(id);
  return {
    tamNhinThang: plan.cfg.tamNhinHuyDongThang,
    soTuanChiaTuan: plan.cfg.soTuanChiaTuanHuyDong,
    gioChayMayBinhQuanNgay: plan.cfg.gioChayMayBinhQuanNgay,
    keHoachDangDung: plan.planVersions,
    ky: plan.periodRows.map((r) => {
      const types = [...new Set([...r.machineHours.keys(), ...r.cap.machineHours.keys()])].sort((a, b) => a.localeCompare(b));
      const labor = gapOf(r.cap.workdays, r.workdays);
      return {
        loaiKy: r.period.kind, tuNgay: isoDay(r.period.from), denNgay: isoDay(r.period.to),
        nhanCong: { nhuCauCong: fq(r.workdays), coTheCong: fq(r.cap.workdays), chenhCong: fq(labor.gap), thieu: labor.short },
        may: types.map((t) => {
          const need = r.machineHours.get(t) ?? 0n;
          const can = r.cap.machineHours.get(t) ?? 0n;
          const g = gapOf(can, need);
          return { loaiMay: t, nhuCauGio: fq(need), coTheGio: fq(can), chenhGio: fq(g.gap), thieu: g.short };
        }),
        vatTu: [...r.materials].sort(([a], [b]) => (material(a)?.code ?? '').localeCompare(material(b)?.code ?? '')).map(([id, need]) => ({
          vatTuId: id, maVatTu: material(id)?.code ?? null, vatTu: material(id)?.name ?? null, donVi: material(id)?.unit ?? null, nhuCau: fq(need),
        })),
      };
    }),
    keHoachVatTuThang: plan.periodRows.filter((r) => r.period.kind === 'THANG').map((r) => ({
      thang: isoDay(r.period.from).slice(0, 7),
      dong: [...r.materials].map(([id, need]) => {
        const on = plan.onHand.get(id) ?? 0n;
        const wait = plan.pending.get(id) ?? 0n;
        return { vatTuId: id, maVatTu: material(id)?.code ?? null, vatTu: material(id)?.name ?? null, donVi: material(id)?.unit ?? null, nhuCau: fq(need), tonKhoDuAn: fq(on), deXuatDangCho: fq(wait), deNghiThem: fq(suggestedRequisition(need, on, wait)) };
      }),
    })),
    nguonHaoPhiTheoDong: Object.fromEntries(plan.sourceCount),
    dongThieuHaoPhiNhanCong: plan.missingLabor.map((k) => ({ dongBoqKey: k, maHieu: plan.infos.get(k)?.code ?? null, noiDung: plan.infos.get(k)?.description ?? null })),
    keHoachChuaCoKhoiLuong: plan.noQuantity,
    boThamKhao: plan.reference?.code ?? null,
  };
}

/** Bản nháp điền sẵn form đề xuất vật tư M9 cho một tháng (KHÔNG tạo đề xuất; người lập sửa rồi gửi theo luồng M9). */
export function requisitionDraft(plan: ResourcePlan, month: string) {
  const row = plan.periodRows.find((r) => r.period.kind === 'THANG' && isoDay(r.period.from).slice(0, 7) === month);
  if (!row) throw new BadRequestException('Tháng này không nằm trong tầm nhìn kế hoạch huy động.');
  const dong = [...row.materials]
    .map(([id, need]) => ({ id, q: suggestedRequisition(need, plan.onHand.get(id) ?? 0n, plan.pending.get(id) ?? 0n) }))
    .filter((x) => x.q > 0n)
    .map((x) => ({ vatTuId: x.id, soLuong: fq(x.q), ngayCan: isoDay(row.period.from), ghiChu: `Theo kế hoạch huy động tháng ${month}` }));
  return { ngay: null, ghiChu: `Đề xuất vật tư theo kế hoạch huy động tháng ${month} (điền sẵn — người lập sửa và gửi theo luồng M9).`, dong };
}
