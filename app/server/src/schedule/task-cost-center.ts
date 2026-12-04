// M12-8 (docs/58 mục A.4.1; kiểm thử A.7 số 1, 2): công việc tiến độ là trung tâm chi phí — CHỈ ĐỌC, không sổ mới, không công thức mới
// ngoài phép nhân và cộng ghi trong đặc tả. Mỗi số lấy từ đúng hàm của phân hệ gốc:
// - Dự trù: khối lượng kế hoạch của từng dòng khối lượng × đơn giá hợp đồng của phiên bản hiệu lực tại ngày xem (che như BOQ: hợp đồng giao
//   thầu chỉ người có XEM_DON_GIA_GIAO_THAU — canSeeContractPriceTotals); vật tư = hàm nhu cầu M9-2 `normDemand` với khối lượng kế hoạch
//   thay khối lượng hợp đồng; công, giờ máy = định mức hao phí nội bộ M21 (`normResolver` của M21-5) × khối lượng qua `lineDemand` của
//   M21-8 (cùng phép quy đổi đơn vị chuẩn, phút một công, giờ chạy máy bình quân một ngày).
// - Thống kê theo ngày: các dòng của bảng giá thành ngày M21-5 tính bằng đúng hàm `computeDailyRows` (tính từ nguồn: nhật ký đã xác nhận,
//   phiếu xuất/hoàn đã ghi sổ, thẻ chấm công đã duyệt) cho các dòng BOQ của công việc; % vượt là phần đánh giá của M21-5 (phần vạn).
// - Chi phí: bút toán sổ chi phí M12 có dòng BOQ của công việc; và bút toán chỉ ghi hạng mục của công việc (ghi rõ "theo hạng mục, có thể
//   gồm việc khác"). Chỉ người có CHI_PHI_XEM; người khác nhận `null`.
// - Nguồn chưa có (chưa có định mức, chưa có thẻ, chưa có nhật ký trong ngày): trả `null` kèm ghi chú "chưa có", KHÔNG trả 0.
// Chưa có ở bản này (như M21-5): vật tư xuất chỉ ghi hạng mục, không ghi dòng BOQ, không vào thống kê ngày.
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { effectiveVersionAt } from '../contracts/versioning.js';
import { laborConfigOf, LABOR_SETTING_KEY } from '../labor/labor-calc.js';
import { formatQuantity, lineAmount, parseQuantity, roundingRuleOf, type Money } from '../money/money.js';
import { maskEvaluation } from '../output/daily-unit-cost-calc.js';
import { computeDailyRows, lineInfos, normResolver, todayVn, type DailyRow } from '../output/daily-unit-cost.js';
import { outputConfig } from '../output/output-config.js';
import { lineDemand } from '../output/resource-plan-calc.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { normDemand } from '../stock/norm-queries.js';

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (text: string) => new Date(`${text}T00:00:00.000Z`);
const hoursText = (minutes: number) => formatQuantity(BigInt(Math.round((minutes * 10_000) / 60)));
/** Số ngày tối đa của thống kê theo ngày trong một lần xem (như lệnh dựng lại của M21-5). */
export const MAX_DAILY_RANGE_DAYS = 366;

export const NO_BOQ_NOTE = 'Công việc chưa gắn dòng BOQ — gắn ở thẻ Khối lượng.';
export const NO_LABOR_NORM_NOTE = 'Chưa có định mức công – máy.';
export const NO_MATERIAL_NORM_NOTE = 'Chưa có định mức vật tư.';
export const BY_WBS_NOTE = 'Theo hạng mục, có thể gồm việc khác.';

/** Nút lập nhanh từ công việc (mở form đã có của phân hệ gốc, điền sẵn dự án, hạng mục, dòng BOQ). */
export const QUICK_ACTIONS = [
  { ma: 'NHAT_KY', nhan: 'Lập nhật ký', phanHe: 'M2' },
  { ma: 'DE_XUAT_VAT_TU', nhan: 'Đề xuất vật tư', phanHe: 'M9-3' },
  { ma: 'PHIEU_XUAT', nhan: 'Phiếu xuất kho', phanHe: 'M9' },
  { ma: 'PHIEU_HOAN', nhan: 'Phiếu hoàn kho', phanHe: 'M9' },
  { ma: 'GIAO_VIEC', nhan: 'Giao việc', phanHe: 'M20' },
  { ma: 'THE_CHAM_CONG', nhan: 'Thẻ chấm công', phanHe: 'M13' },
] as const;
export type QuickActionCode = (typeof QUICK_ACTIONS)[number]['ma'];

/** Nút nào người dùng được thấy — đúng quyền lập ở phân hệ gốc (không thêm quyền mới). Không có phiếu thu chi từ công việc. */
export function quickActionAllowed(me: UserContext, code: QuickActionCode, projectId: string): boolean {
  switch (code) {
    case 'NHAT_KY':
      return can(me, 'NHAT_KY_LAP', projectId);
    case 'DE_XUAT_VAT_TU':
      return can(me, 'VAT_TU_DE_XUAT', projectId);
    case 'PHIEU_XUAT':
    case 'PHIEU_HOAN':
      return can(me, 'KHO_NHAP_XUAT', projectId);
    case 'GIAO_VIEC':
      return !me.external && canAnywhere(me, 'GIAO_VIEC');
    case 'THE_CHAM_CONG':
      return can(me, 'CHAM_CONG_LAP', projectId);
  }
}

interface TaskRow {
  id: string;
  projectId: string;
  scheduleId: string;
  taskKey: string;
  wbsCode: string | null;
  name: string;
  kind: string;
  plannedStart: Date;
  plannedEnd: Date;
  actualStart: Date | null;
  wbsNodeId: string | null;
}

export interface CostCenterQuery {
  /** Ngày xem (đơn giá, định mức hiệu lực). Mặc định hôm nay. */
  at?: string;
  from?: string;
  to?: string;
}

/** Khoảng ngày của thống kê: mặc định từ ngày bắt đầu (kế hoạch hoặc thực tế, ngày nào sớm hơn) đến hôm nay, tối đa 366 ngày gần nhất. */
export function dailyRange(task: Pick<TaskRow, 'plannedStart' | 'actualStart'>, today: string, from?: string, to?: string): { from: string; to: string; cut: boolean } | null {
  const end = to ?? today;
  const startDefault = task.actualStart && task.actualStart < task.plannedStart ? task.actualStart : task.plannedStart;
  let start = from ?? iso(startDefault);
  if (start > end) return null;
  let cut = false;
  const earliest = iso(new Date(day(end).getTime() - (MAX_DAILY_RANGE_DAYS - 1) * DAY));
  if (start < earliest) {
    start = earliest;
    cut = true;
  }
  return { from: start, to: end, cut };
}

/** Một ô ngày × dòng BOQ của thống kê: nguồn không có số trong ngày thì `null` (chưa có), không phải 0. */
export function dailyCell(r: DailyRow, money: boolean, materialNames: ReadonlyMap<string, { name: string; unit: string }>) {
  const hasLabor = r.laborMinutes > 0 || r.laborAmount !== 0n;
  return {
    ngay: r.date,
    dongBoqKey: r.boqLineKey,
    khoiLuong: r.quantity !== 0n ? formatQuantity(r.quantity) : null,
    gioCong: hasLabor ? hoursText(r.laborMinutes) : null,
    cong: hasLabor ? formatQuantity(r.workdays) : null,
    gioMay: r.machineMinutes.length ? r.machineMinutes.map((m) => ({ loaiMay: m.loaiMay, gio: hoursText(m.phut) })) : null,
    vatTu: r.materials.length ? r.materials.map((m) => ({ vatTuId: m.vatTuId, ten: materialNames.get(m.vatTuId)?.name ?? null, donVi: materialNames.get(m.vatTuId)?.unit ?? null, soLuong: m.soLuong })) : null,
    tienNhanCong: money ? r.laborAmount : null,
    tienMay: money ? r.machineAmount : null,
    tienVatTu: money ? r.materialAmount : null,
    co: r.flags,
    soDinhMuc: maskEvaluation(r.evaluation, money),
    mucHaoPhi: r.consumptionLevel,
  };
}

/** Trang công việc – trung tâm chi phí. `scoped` đã gắn lớp lọc phạm vi dự án; `prisma` (client hệ thống) chỉ dùng cho danh mục toàn công ty. */
export async function taskCostCenter(prisma: PrismaService, scoped: ScopedPrisma, me: UserContext, task: TaskRow, q: CostCenterQuery = {}) {
  const projectId = task.projectId;
  const today = todayVn();
  const atIso = q.at ?? today;
  const at = day(atIso);
  const seeCost = can(me, 'CHI_PHI_XEM', projectId);
  const schedule = await scoped.schedule.findUniqueOrThrow({ where: { id: task.scheduleId }, select: { id: true, name: true, contractId: true, status: true } });
  const qLines = await scoped.scheduleTaskQuantity.findMany({ where: { taskId: task.id }, orderBy: { boqLineKey: 'asc' } });
  const keys = qLines.map((l) => l.boqLineKey);
  const planned = new Map(qLines.map((l) => [l.boqLineKey, parseQuantity(l.plannedQuantity.toFixed(4)) ?? 0n]));
  const out = outputContextFor(me);

  // ---- Thông tin dòng BOQ (lineInfos của M21-5: phiên bản mới nhất có dòng, loại công việc, hệ số quy đổi).
  const infos = await lineInfos(prisma, projectId, keys);
  const contractIds = [...new Set([...infos.values()].map((i) => i.contractId))];
  const contracts = new Map((contractIds.length ? await scoped.contract.findMany({ where: { id: { in: contractIds } }, select: { id: true, number: true, direction: true, projectId: true, roundingMode: true, roundingUnit: true } }) : []).map((c) => [c.id, c]));
  const priceOf = new Map<string, Money>();
  for (const contractId of contractIds) {
    const version = await effectiveVersionAt(scoped, contractId, at);
    if (!version) continue;
    const rows = await scoped.boqLine.findMany({ where: { versionId: version.id, lineKey: { in: keys } }, select: { lineKey: true, unitPrice: true } });
    for (const r of rows) priceOf.set(r.lineKey, r.unitPrice);
  }

  // ---- Dự trù.
  const materialDemand = await normDemand(scoped, projectId, at, keys, planned);
  const normsFor = await normResolver(prisma, projectId, infos);
  const labor = laborConfigOf((await prisma.appSetting.findUnique({ where: { key: LABOR_SETTING_KEY } }))?.value);
  const outCfg = await outputConfig(prisma);
  const daily = dailyRange(task, today, q.from, q.to);
  const dailyRows = keys.length && daily ? (await computeDailyRows(prisma, projectId, daily.from, daily.to, outCfg)).filter((r) => planned.has(r.boqLineKey)) : [];
  const materialIds = [...new Set([...[...materialDemand.keys()].map((k) => k.split(':')[1]!), ...dailyRows.flatMap((r) => r.materials.map((m) => m.vatTuId))])];
  const materials = new Map((materialIds.length ? await scoped.material.findMany({ where: { id: { in: materialIds } }, select: { id: true, name: true, unit: true } }) : []).map((m) => [m.id, { name: m.name, unit: m.unit }]));

  let totalAmount: Money | null = 0n;
  const estimateLines = [];
  for (const line of qLines) {
    const key = line.boqLineKey;
    const qty = planned.get(key)!;
    const info = infos.get(key);
    const contract = info ? contracts.get(info.contractId) : undefined;
    const seePrice = contract ? canSeeContractPriceTotals(out, contract) : false;
    const price = priceOf.get(key);
    const amount = contract && price !== undefined ? lineAmount(qty, price, roundingRuleOf({ roundingMode: contract.roundingMode, roundingUnit: contract.roundingUnit })) : null;
    // Tổng thành tiền: chỉ khi xem được đơn giá của mọi dòng (một dòng bị che thì tổng cũng che).
    if (!seePrice) totalAmount = null;
    else if (totalAmount !== null && amount !== null) totalAmount += amount;
    const mats = [...materialDemand].filter(([k]) => k.startsWith(`${key}:`)).map(([k, soLuong]) => {
      const id = k.slice(key.length + 1);
      return { vatTuId: id, ten: materials.get(id)?.name ?? null, donVi: materials.get(id)?.unit ?? null, soLuong: formatQuantity(soLuong) };
    });
    const norms = await normsFor(key, atIso);
    const demand = norms.source ? lineDemand(qty, info?.conversionFactor ?? null, { laborHoursPerUnit: norms.laborHoursPerUnit, machines: norms.machines, materials: new Map() }, labor.phutMotCong, outCfg.gioChayMayBinhQuanNgay) : null;
    estimateLines.push({
      dongBoq: { lineKey: key, ma: info?.code ?? null, noiDung: info?.description ?? null, donVi: info?.unit ?? null, hopDongId: info?.contractId ?? null, soHopDong: contract?.number ?? null },
      khoiLuongKeHoach: formatQuantity(qty),
      donGia: seePrice && price !== undefined ? price : null,
      thanhTien: seePrice ? amount : null,
      vatTu: mats.length ? mats : null,
      ghiChuVatTu: mats.length ? null : NO_MATERIAL_NORM_NOTE,
      cong: demand?.workdays != null ? formatQuantity(demand.workdays) : null,
      gioMay: demand && demand.machineHours.size ? [...demand.machineHours].sort(([a], [b]) => a.localeCompare(b)).map(([loaiMay, gio]) => ({ loaiMay, gio: formatQuantity(gio) })) : null,
      nguonDinhMucCongMay: norms.source,
      ghiChuCongMay: demand ? null : NO_LABOR_NORM_NOTE,
    });
  }

  // Dòng dự trù xếp theo mã hiệu BOQ (không có mã thì theo nội dung).
  estimateLines.sort((a, b) => (a.dongBoq.ma ?? a.dongBoq.noiDung ?? '').localeCompare(b.dongBoq.ma ?? b.dongBoq.noiDung ?? '', 'vi'));

  // ---- Chi phí (CHI_PHI_XEM).
  let cost = null;
  if (seeCost) {
    const codes = new Map((await prisma.costCode.findMany({ select: { id: true, code: true, name: true } })).map((c) => [c.id, c]));
    const block = async (where: object, note: string | null) => {
      const groups = await scoped.costEntry.groupBy({ by: ['costCodeId'], where: { projectId, ...where }, _sum: { amount: true }, _count: { _all: true } });
      const entries = await scoped.costEntry.findMany({ where: { projectId, ...where }, orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }], take: 200 });
      return {
        ghiChu: note,
        tong: groups.reduce((s, g) => s + (g._sum.amount ?? 0n), 0n),
        soButToan: groups.reduce((s, g) => s + g._count._all, 0),
        theoKhoanMuc: groups
          .map((g) => ({ khoanMucId: g.costCodeId, ma: codes.get(g.costCodeId)?.code ?? null, ten: codes.get(g.costCodeId)?.name ?? null, soTien: g._sum.amount ?? 0n }))
          .sort((a, b) => (a.ma ?? '').localeCompare(b.ma ?? '')),
        butToan: entries.map((e) => ({ id: e.id, ngay: iso(e.entryDate), nguon: e.source, nguonId: e.sourceId, khoanMuc: codes.get(e.costCodeId)?.code ?? null, dongBoqKey: e.boqLineKey, soTien: e.amount, dienGiai: e.description })),
      };
    };
    cost = {
      theoDongBoq: keys.length ? await block({ boqLineKey: { in: keys } }, null) : null,
      theoHangMuc: task.wbsNodeId ? await block({ boqLineKey: null, wbsNodeId: task.wbsNodeId }, BY_WBS_NOTE) : null,
    };
  }

  // ---- Nhật ký có dòng gắn dòng BOQ của công việc.
  const diaryWhere = { projectId, workLines: { some: { boqLineKey: { in: keys } } } };
  const [diaries, diaryCount] = keys.length
    ? await Promise.all([
        scoped.siteDiary.findMany({ where: diaryWhere, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 100, select: { id: true, date: true, shift: true, status: true, correctsDiaryId: true } }),
        scoped.siteDiary.count({ where: diaryWhere }),
      ])
    : [[], 0];

  // M12-9b: thêm hợp đồng của các dòng BOQ (form nhật ký, kho chọn đúng hợp đồng để hiện dòng BOQ) và tên công việc (nhãn liên kết
  // khi giao việc). Dòng BOQ thuộc nhiều hợp đồng thì lấy hợp đồng của bản tiến độ, không đoán.
  const lineContracts = [...new Set(keys.map((k) => infos.get(k)?.contractId).filter((v): v is string => Boolean(v)))];
  const prefill = {
    duAnId: projectId, hangMucId: task.wbsNodeId, dongBoqKey: keys.length === 1 ? keys[0]! : null, dongBoqKeys: keys, congViecTienDoId: task.id,
    hopDongId: lineContracts.length === 1 ? lineContracts[0]! : (schedule.contractId ?? null), tenCongViec: task.wbsCode ? `${task.wbsCode} ${task.name}` : task.name,
  };
  return {
    congViec: {
      id: task.id, taskKey: task.taskKey, ma: task.wbsCode, ten: task.name, loai: task.kind, batDau: iso(task.plannedStart), ketThuc: iso(task.plannedEnd),
      hangMucId: task.wbsNodeId, banTienDo: { id: schedule.id, ten: schedule.name, trangThai: schedule.status, hopDongId: schedule.contractId },
    },
    ngayXem: atIso,
    duocXemChiPhi: seeCost,
    chuaGanDongBoq: keys.length === 0,
    ghiChu: keys.length ? null : NO_BOQ_NOTE,
    duTru: keys.length ? { dong: estimateLines, tongThanhTien: totalAmount } : null,
    thongKeNgay: keys.length
      ? {
          tuNgay: daily?.from ?? null,
          denNgay: daily?.to ?? null,
          catBot: daily?.cut ?? false,
          ghiChu: daily ? (dailyRows.length ? null : 'Chưa có hoạt động nào trong khoảng ngày này.') : 'Công việc chưa bắt đầu.',
          ngay: dailyRows.map((r) => dailyCell(r, seeCost, materials)),
          chuaCo: 'Vật tư xuất chỉ ghi hạng mục (không ghi dòng BOQ) chưa vào thống kê theo ngày.',
        }
      : null,
    chiPhi: cost,
    nhatKy: { tong: diaryCount, dong: diaries.map((d) => ({ id: d.id, ngay: iso(d.date), ca: d.shift, trangThai: d.status, dinhChinh: Boolean(d.correctsDiaryId) })) },
    lapNhanh: QUICK_ACTIONS.filter((a) => quickActionAllowed(me, a.ma, projectId)).map((a) => ({ ...a, dienSan: prefill })),
  };
}
