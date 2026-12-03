// M21-5 (docs/54 mục 3.4, 4.4; kiểm thử M21 số 8, 9, 10): tính, lưu và dựng lại bảng giá thành ngày `DailyUnitCost` từ nguồn gốc.
// Mỗi dự án × ngày × dòng BOQ có hoạt động:
// - khối lượng = Σ dòng nhật ký ĐÃ XÁC NHẬN của ngày gắn dòng BOQ (mọi ca; bỏ bản đã bị đính chính bằng bản đã xác nhận khác — như M2,
//   M21-3), quy đổi đơn vị chuẩn theo hệ số gắn loại công việc (M21-1);
// - giờ công = Σ phút (thường + làm thêm) của dòng phân bổ trên thẻ chấm công ĐÃ DUYỆT còn hiệu lực, tổ ghi chi phí THEO_CONG (tổ thầu
//   phụ, tổ khoán không vào giá thành tự làm — cùng phạm vi với bút toán CHAM_CONG của M13-9); giờ máy = Σ phút chạy của dòng giờ máy,
//   chỉ máy của 368 (máy thuê đi qua hóa đơn, không theo ngày);
// - vật tư = Σ dòng phiếu xuất đã ghi sổ có ngày chứng từ là ngày đó, trừ phiếu hoàn (dòng hoàn không ghi dòng BOQ thì theo dòng xuất
//   gốc); KHÔNG tính xuất cấp hộ thầu phụ (như M12 mục 4.5);
// - tiền = Σ bút toán sổ chi phí M12 nguồn CHAM_CONG, CA_MAY, KHO_XUAT của chứng từ ngày đó, dòng BOQ đó (cùng số với sổ, không tính
//   lại; bút toán đảo quy về ngày chứng từ — xem phần tiền bên dưới).
// So sánh: định mức hao phí nội bộ hiệu lực tại ngày (riêng dòng BOQ ưu tiên hơn loại công việc), định mức vật tư M9 theo phiên bản hợp
// đồng hiệu lực tại ngày, dự toán nội bộ trên một đơn vị của dòng (dòng dự toán có dòng BOQ thuộc phiên bản dự toán hiệu lực tại ngày, khoản
// mục là khoản mục của ba nguồn tự làm theo cấu hình `chiPhi` — luồng A chọn để so cùng phạm vi với tiền thực tế; dòng có đơn giá nội bộ
// thì lấy đơn giá, không thì thành tiền ÷ khối lượng, làm tròn một lần nửa lên).
// Bảng là bảng tính sẵn: tính lại theo giờ cấu hình, theo sự kiện (nhật ký xác nhận, thẻ duyệt, phiếu xuất ghi sổ), và có lệnh dựng lại;
// dựng lại phải ra đúng bảng đang có (kiểm thử 9).
// Chưa có ở bản này: dòng theo hạng mục khi nguồn không gắn dòng BOQ (không quy được khối lượng về một đơn vị).
import { allowanceFor } from './material-loss-calc.js';
import { Logger } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { costConfigOf, COST_SETTING_KEY, effectiveBudgetAt } from '../cost/cost-calc.js';
import { laborConfigOf, LABOR_SETTING_KEY } from '../labor/labor-calc.js';
import { formatQuantity, parseQuantity, roundMoney, type Money } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { normsAt, scaledRate } from '../stock/norm-queries.js';
import { vnDate } from '../work/work-calendar.js';
import {
  averageQuantity, dailyFlags, evaluateDaily, workdaysOf, type DailyAmounts, type DailyFlag, type DailyNorms, type DeviationLevel, type Evaluation, type MachineNorm,
} from './daily-unit-cost-calc.js';
import { outputConfig, type OutputConfig } from './output-config.js';
import { convertQuantity, resolveEffectiveNorm } from './productivity-calc.js';

type Db = ScopedPrisma | PrismaService;
const P = (db: Db) => db as PrismaService;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (text: string) => new Date(`${text}T00:00:00.000Z`);
const scaled = (q: { toFixed(digits: number): string }) => parseQuantity(q.toFixed(4)) ?? 0n;
const SELF_SOURCES = ['CHAM_CONG', 'CA_MAY', 'KHO_XUAT'] as const;

/** Một dòng của bảng giá thành ngày (trong bộ nhớ, trước khi lưu). */
export interface DailyRow {
  projectId: string;
  date: string;
  boqLineKey: string;
  contractId: string | null;
  wbsNodeId: string | null;
  workTypeId: string | null;
  quantity: bigint;
  standardQuantity: bigint;
  laborMinutes: number;
  workdays: bigint;
  machineMinutes: { loaiMay: string; phut: number }[];
  materials: { vatTuId: string; soLuong: string }[];
  laborAmount: Money;
  machineAmount: Money;
  materialAmount: Money;
  flags: DailyFlag[];
  evaluation: Evaluation;
  consumptionLevel: DeviationLevel | null;
  costLevel: DeviationLevel | null;
}

interface Bucket {
  quantity: bigint;
  laborMinutes: number;
  workdays: bigint;
  machines: Map<string, number>;
  materials: Map<string, bigint>;
  laborAmount: Money;
  machineAmount: Money;
  materialAmount: Money;
}
const emptyBucket = (): Bucket => ({ quantity: 0n, laborMinutes: 0, workdays: 0n, machines: new Map(), materials: new Map(), laborAmount: 0n, machineAmount: 0n, materialAmount: 0n });

// ---------------------------------------------------------------- Thông tin dòng BOQ và định mức

export interface LineInfo {
  lineKey: string;
  contractId: string;
  code: string | null;
  description: string;
  unit: string | null;
  wbsNodeId: string | null;
  workTypeId: string | null;
  standardUnit: string | null;
  conversionFactor: bigint | null;
}

/** Thông tin dòng BOQ (phiên bản mới nhất có dòng, không tính phiên bản hủy) và loại công việc đã gắn. */
export async function lineInfos(db: Db, projectId: string, keys: readonly string[]): Promise<Map<string, LineInfo>> {
  const out = new Map<string, LineInfo>();
  if (!keys.length) return out;
  const lines = await P(db).boqLine.findMany({
    where: { projectId, lineKey: { in: [...keys] }, version: { status: { not: 'HUY' } } },
    select: { lineKey: true, contractId: true, code: true, description: true, unit: true, wbsNodeId: true, version: { select: { seq: true } } },
  });
  lines.sort((a, b) => a.version.seq - b.version.seq);
  const links = await P(db).boqLineWorkType.findMany({ where: { projectId, boqLineKey: { in: [...keys] } }, include: { workType: { select: { standardUnit: true } } } });
  const linkOf = new Map(links.map((l) => [l.boqLineKey, l]));
  for (const l of lines) {
    const link = linkOf.get(l.lineKey);
    out.set(l.lineKey, {
      lineKey: l.lineKey, contractId: l.contractId, code: l.code, description: l.description, unit: l.unit, wbsNodeId: l.wbsNodeId,
      workTypeId: link?.workTypeId ?? null, standardUnit: link?.workType.standardUnit ?? null, conversionFactor: link ? scaledRate(link.conversionFactor) : null,
    });
  }
  return out;
}

/** Hàm tra định mức, dự toán của một dòng BOQ tại một ngày (nạp một lần cho cả tập dòng). */
export async function normResolver(db: Db, projectId: string, infos: ReadonlyMap<string, LineInfo>): Promise<(key: string, date: string) => Promise<DailyNorms>> {
  const keys = [...infos.keys()];
  const workTypeIds = [...new Set([...infos.values()].map((i) => i.workTypeId).filter((x): x is string => Boolean(x)))];
  const [boqNorms, wtNorms, budgets, codes, costSetting] = await Promise.all([
    keys.length ? P(db).productivityNorm.findMany({ where: { scope: 'DONG_BOQ', projectId, boqLineKey: { in: keys }, status: 'DA_DUYET' }, include: { machines: true } }) : [],
    workTypeIds.length ? P(db).productivityNorm.findMany({ where: { scope: 'LOAI_CONG_VIEC', workTypeId: { in: workTypeIds }, status: 'DA_DUYET' }, include: { machines: true } }) : [],
    P(db).costBudget.findMany({ where: { projectId, status: 'DA_DUYET' }, include: { lines: { where: { boqLineKey: { in: keys } } } } }),
    P(db).costCode.findMany({ select: { id: true, code: true } }),
    P(db).appSetting.findUnique({ where: { key: COST_SETTING_KEY } }),
  ]);
  // Khoản mục của ba nguồn tự làm theo cấu hình `chiPhi` — dự toán trên một đơn vị chỉ cộng các khoản mục này.
  const cfg = costConfigOf(costSetting?.value);
  const directCodes = new Set([cfg.khoanMucTheoNguon.KHO_XUAT, cfg.khoanMucTheoNguon.CHAM_CONG, cfg.khoanMucTheoNguon.CA_MAY, cfg.khoanMucXuatChoMay, ...Object.values(cfg.khoanMucTheoNhomVatTu)].map((c) => c.toUpperCase()));
  const directIds = new Set(codes.filter((c) => directCodes.has(c.code.toUpperCase())).map((c) => c.id));
  const materialCache = new Map<string, Map<string, { rate: bigint }>>();
  // M21-7 (docs/54 mục 3.6, 4.4): hao hụt cho phép có cờ "định mức M9 CHƯA gồm hao hụt" thì định mức so sánh cộng thêm tỷ lệ cho phép.
  const allowances = await P(db).materialLossAllowance.findMany({ orderBy: { createdAt: 'asc' } });
  const groupOf = new Map<string, string | null>();
  const withLoss = async (materialId: string, rate: bigint, at: Date) => {
    if (!allowances.length) return rate;
    if (!groupOf.has(materialId)) groupOf.set(materialId, (await P(db).material.findUnique({ where: { id: materialId }, select: { group: true } }))?.group ?? null);
    const a = allowanceFor(allowances, { id: materialId, group: groupOf.get(materialId) ?? null }, at);
    return a && !a.normIncludesLoss ? rate + roundMoney(rate * BigInt(a.allowanceBp), 10_000n) : rate;
  };
  return async (key, date) => {
    const info = infos.get(key);
    const at = day(date);
    const resolved = resolveEffectiveNorm(boqNorms.filter((n) => n.boqLineKey === key), info?.workTypeId ? wtNorms.filter((n) => n.workTypeId === info.workTypeId) : [], at);
    const machines = new Map<string, MachineNorm>((resolved.norm?.machines ?? []).map((m) => [m.machineType, { unit: m.unit, rate: scaledRate(m.ratePerUnit) }]));
    const materials = new Map<string, bigint>();
    if (info) {
      const cacheKey = `${info.contractId}|${date}`;
      let norms = materialCache.get(cacheKey);
      if (!norms) {
        norms = (await normsAt(db as ScopedPrisma, info.contractId, at)).norms;
        materialCache.set(cacheKey, norms);
      }
      for (const [k, n] of norms) if (k.startsWith(`${key}:`)) materials.set(k.slice(key.length + 1), await withLoss(k.slice(key.length + 1), n.rate, at));
    }
    const budget = effectiveBudgetAt(budgets, at);
    let budgetUnitCost: Money | null = null;
    for (const l of budget?.lines.filter((x) => x.boqLineKey === key && directIds.has(x.costCodeId)) ?? []) {
      const q = l.quantity ? scaled(l.quantity) : 0n;
      const unit = l.internalUnitPrice ?? (q > 0n ? roundMoney(l.amount * 10_000n, q) : null);
      if (unit !== null) budgetUnitCost = (budgetUnitCost ?? 0n) + unit;
    }
    return { source: resolved.source, laborHoursPerUnit: resolved.norm ? scaledRate(resolved.norm.laborHoursPerUnit) : null, machines, materials, budgetUnitCost };
  };
}

// ---------------------------------------------------------------- Tính từ nguồn

/** Tính các dòng giá thành ngày của dự án trong [from, to] từ nguồn gốc (không ghi gì). */
export async function computeDailyRows(db: Db, projectId: string, fromIso: string, toIso: string, config?: OutputConfig): Promise<DailyRow[]> {
  const p = P(db);
  const cfg = config ?? (await outputConfig(p));
  const range = { gte: day(fromIso), lte: day(toIso) };
  const labor = laborConfigOf((await p.appSetting.findUnique({ where: { key: LABOR_SETTING_KEY } }))?.value);
  const buckets = new Map<string, Bucket>();
  const bucket = (date: string, key: string) => {
    const k = `${date}|${key}`;
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = emptyBucket()));
    return b;
  };

  // ---- Nhật ký đã xác nhận (cả lịch sử đến `to` để tính khối lượng bình quân ngày của dòng).
  const superseded = await p.siteDiary.findMany({ where: { projectId, status: 'DA_XAC_NHAN', correctsDiaryId: { not: null } }, select: { correctsDiaryId: true } });
  const diaryLines = await p.siteDiaryWorkLine.findMany({
    where: { projectId, boqLineKey: { not: null }, quantity: { not: null }, diary: { projectId, status: 'DA_XAC_NHAN', date: { lte: day(toIso) }, id: { notIn: superseded.map((d) => d.correctsDiaryId!) } } },
    select: { boqLineKey: true, quantity: true, diary: { select: { date: true } } },
  });
  const history = new Map<string, Map<string, bigint>>(); // dòng → ngày → khối lượng
  for (const l of diaryLines) {
    const date = iso(l.diary.date);
    const perDay = history.get(l.boqLineKey!) ?? new Map<string, bigint>();
    perDay.set(date, (perDay.get(date) ?? 0n) + scaled(l.quantity!));
    history.set(l.boqLineKey!, perDay);
    if (date >= fromIso) bucket(date, l.boqLineKey!).quantity += scaled(l.quantity!);
  }

  // ---- Thẻ chấm công đã duyệt còn hiệu lực.
  const sheetWhere = { projectId, status: 'DA_DUYET' as const, supersededAt: null, date: range };
  const laborLines = await p.timesheetLaborLine.findMany({
    where: { projectId, boqLineKey: { not: null }, timesheet: sheetWhere },
    select: { boqLineKey: true, regularMinutes: true, overtimeMinutes: true, timesheet: { select: { date: true, minutesPerWorkday: true, crewId: true } } },
  });
  const crewIds = [...new Set(laborLines.map((l) => l.timesheet.crewId))];
  const ownCrews = new Set(crewIds.length ? (await p.crew.findMany({ where: { id: { in: crewIds }, costMode: 'THEO_CONG' }, select: { id: true } })).map((c) => c.id) : []);
  for (const l of laborLines) {
    if (!ownCrews.has(l.timesheet.crewId)) continue;
    const minutes = l.regularMinutes + l.overtimeMinutes;
    if (minutes <= 0) continue;
    const b = bucket(iso(l.timesheet.date), l.boqLineKey!);
    b.laborMinutes += minutes;
    b.workdays += workdaysOf(minutes, l.timesheet.minutesPerWorkday ?? labor.phutMotCong);
  }
  const machineLines = await p.timesheetMachineLine.findMany({
    where: { projectId, boqLineKey: { not: null }, runMinutes: { gt: 0 }, machine: { ownership: 'CUA_368' }, timesheet: sheetWhere },
    select: { boqLineKey: true, runMinutes: true, machine: { select: { machineType: true } }, timesheet: { select: { date: true } } },
  });
  for (const l of machineLines) {
    const b = bucket(iso(l.timesheet.date), l.boqLineKey!);
    b.machines.set(l.machine.machineType, (b.machines.get(l.machine.machineType) ?? 0) + l.runMinutes);
  }

  // ---- Phiếu xuất, phiếu hoàn đã ghi sổ (không cấp hộ thầu phụ).
  const voucherLines = await p.stockVoucherLine.findMany({
    where: { voucher: { projectId, status: 'DA_GHI_SO', kind: { in: ['PHIEU_XUAT', 'PHIEU_HOAN'] }, date: range } },
    select: { boqLineKey: true, sourceLineId: true, materialId: true, quantity: true, voucher: { select: { kind: true, date: true, issueTarget: true, sourceVoucherId: true } } },
  });
  const sourceLineIds = voucherLines.filter((l) => l.voucher.kind === 'PHIEU_HOAN' && l.sourceLineId).map((l) => l.sourceLineId!);
  const sourceLines = new Map(sourceLineIds.length ? (await p.stockVoucherLine.findMany({ where: { id: { in: sourceLineIds } }, select: { id: true, boqLineKey: true, voucher: { select: { issueTarget: true } } } })).map((l) => [l.id, l]) : []);
  const sourceVoucherIds = voucherLines.filter((l) => l.voucher.kind === 'PHIEU_HOAN' && l.voucher.sourceVoucherId).map((l) => l.voucher.sourceVoucherId!);
  const sourceVouchers = new Map(sourceVoucherIds.length ? (await p.stockVoucher.findMany({ where: { id: { in: sourceVoucherIds } }, select: { id: true, issueTarget: true } })).map((v) => [v.id, v]) : []);
  for (const l of voucherLines) {
    const hoan = l.voucher.kind === 'PHIEU_HOAN';
    const src = hoan && l.sourceLineId ? sourceLines.get(l.sourceLineId) : undefined;
    const target = hoan ? (l.voucher.sourceVoucherId ? sourceVouchers.get(l.voucher.sourceVoucherId)?.issueTarget : src?.voucher.issueTarget) ?? null : l.voucher.issueTarget;
    if (target === 'THAU_PHU') continue; // cấp hộ thầu phụ: không tính (M12 mục 4.5)
    const key = l.boqLineKey ?? src?.boqLineKey ?? null;
    if (!key) continue;
    const b = bucket(iso(l.voucher.date), key);
    const q = (hoan ? -1n : 1n) * scaled(l.quantity);
    b.materials.set(l.materialId, (b.materials.get(l.materialId) ?? 0n) + q);
  }

  // ---- Tiền: bút toán sổ chi phí M12 của ba nguồn tự làm, cùng dòng BOQ, của các chứng từ có ngày trong khoảng. Bút toán gốc mang ngày
  // chứng từ; bút toán ĐẢO (đính chính thẻ, ghi bù) mang ngày ghi nhưng cùng mã nguồn `<chứng từ>/<dòng>` — luồng A quy về NGÀY CHỨNG TỪ
  // để thẻ cũ bị thay ròng về 0 ở đúng ngày của nó (không sinh một dòng "tiền không có khối lượng" ở ngày đảo). Số tiền vẫn đúng từng
  // bút toán của sổ, không tính lại.
  const sheets = await p.timesheet.findMany({ where: { projectId, date: range }, select: { id: true, date: true, laborLines: { select: { id: true } }, machineLines: { select: { id: true } } } });
  const vouchers = await p.stockVoucher.findMany({ where: { projectId, kind: { in: ['PHIEU_XUAT', 'PHIEU_HOAN'] }, date: range }, select: { id: true, date: true, lines: { select: { id: true } } } });
  const dateOfSource = new Map<string, string>();
  for (const sh of sheets) for (const l of [...sh.laborLines, ...sh.machineLines]) dateOfSource.set(`${sh.id}/${l.id}`, iso(sh.date));
  for (const v of vouchers) for (const l of v.lines) dateOfSource.set(`${v.id}/${l.id}`, iso(v.date));
  const sourceIds = [...dateOfSource.keys()];
  for (let k = 0; k < sourceIds.length; k += 5000) {
    const entries = await p.costEntry.groupBy({
      by: ['sourceId', 'boqLineKey', 'source'],
      where: { projectId, source: { in: [...SELF_SOURCES] }, boqLineKey: { not: null }, sourceId: { in: sourceIds.slice(k, k + 5000) } },
      _sum: { amount: true },
    });
    for (const e of entries) {
      const amount = e._sum.amount ?? 0n;
      if (amount === 0n) continue;
      const b = bucket(dateOfSource.get(e.sourceId!)!, e.boqLineKey!);
      if (e.source === 'CHAM_CONG') b.laborAmount += amount;
      else if (e.source === 'CA_MAY') b.machineAmount += amount;
      else b.materialAmount += amount;
    }
  }

  // ---- Bỏ ô không còn gì (ví dụ xuất rồi hoàn hết trong ngày, tiền ròng 0).
  for (const [k, b] of buckets) {
    for (const [id, q] of b.materials) if (q === 0n) b.materials.delete(id);
    if (b.quantity === 0n && b.laborMinutes === 0 && b.machines.size === 0 && b.materials.size === 0 && b.laborAmount === 0n && b.machineAmount === 0n && b.materialAmount === 0n) buckets.delete(k);
  }

  const keys = [...new Set([...buckets.keys()].map((k) => k.split('|')[1]!))];
  const infos = await lineInfos(db, projectId, keys);
  const normsFor = await normResolver(db, projectId, infos);
  const rows: DailyRow[] = [];
  for (const [k, b] of [...buckets].sort(([a], [c]) => (a < c ? -1 : a > c ? 1 : 0))) {
    const [date, key] = k.split('|') as [string, string];
    const info = infos.get(key);
    const standardQuantity = info?.conversionFactor ? convertQuantity(b.quantity, info.conversionFactor) : b.quantity;
    const past = [...(history.get(key) ?? new Map<string, bigint>())].filter(([d]) => d <= date).map(([, q]) => q);
    const machineTotal = [...b.machines.values()].reduce((s, m) => s + m, 0);
    const materialTotal = [...b.materials.values()].reduce((s, q) => s + (q < 0n ? -q : q), 0n);
    const flags = dailyFlags({ quantity: b.quantity, laborMinutes: b.laborMinutes, machineMinutes: machineTotal, materialQuantity: materialTotal, averageQuantity: averageQuantity(past), minimumBp: cfg.khoiLuongToiThieuPhanVan });
    const amounts: DailyAmounts = { quantity: b.quantity, standardQuantity, laborMinutes: b.laborMinutes, machineMinutes: b.machines, materials: b.materials, laborAmount: b.laborAmount, machineAmount: b.machineAmount, materialAmount: b.materialAmount };
    const result = evaluateDaily(amounts, await normsFor(key, date), cfg, flags.length === 0);
    rows.push({
      projectId, date, boqLineKey: key, contractId: info?.contractId ?? null, wbsNodeId: info?.wbsNodeId ?? null, workTypeId: info?.workTypeId ?? null,
      quantity: b.quantity, standardQuantity, laborMinutes: b.laborMinutes, workdays: b.workdays,
      machineMinutes: [...b.machines].sort(([a], [c]) => a.localeCompare(c)).map(([loaiMay, phut]) => ({ loaiMay, phut })),
      materials: [...b.materials].sort(([a], [c]) => a.localeCompare(c)).map(([vatTuId, q]) => ({ vatTuId, soLuong: formatQuantity(q) })),
      laborAmount: b.laborAmount, machineAmount: b.machineAmount, materialAmount: b.materialAmount,
      flags, evaluation: result.evaluation, consumptionLevel: result.consumptionLevel, costLevel: result.costLevel,
    });
  }
  return rows;
}

// ---------------------------------------------------------------- Lưu, đọc, so

const toData = (r: DailyRow) => ({
  projectId: r.projectId, date: day(r.date), boqLineKey: r.boqLineKey, contractId: r.contractId, wbsNodeId: r.wbsNodeId, workTypeId: r.workTypeId,
  quantity: formatQuantity(r.quantity), standardQuantity: formatQuantity(r.standardQuantity), laborMinutes: r.laborMinutes, workdays: formatQuantity(r.workdays),
  machineMinutes: r.machineMinutes as unknown as Prisma.InputJsonValue, materials: r.materials as unknown as Prisma.InputJsonValue,
  laborAmount: r.laborAmount, machineAmount: r.machineAmount, materialAmount: r.materialAmount, flags: r.flags,
  evaluation: r.evaluation as unknown as Prisma.InputJsonValue, consumptionLevel: r.consumptionLevel, costLevel: r.costLevel,
});

type StoredRow = Awaited<ReturnType<PrismaService['dailyUnitCost']['findMany']>>[number];

/** Dòng đã lưu → dạng DailyRow (để so với kết quả tính lại). */
export function fromStored(r: StoredRow): DailyRow {
  return {
    projectId: r.projectId, date: iso(r.date), boqLineKey: r.boqLineKey, contractId: r.contractId, wbsNodeId: r.wbsNodeId, workTypeId: r.workTypeId,
    quantity: scaled(r.quantity), standardQuantity: scaled(r.standardQuantity), laborMinutes: r.laborMinutes, workdays: scaled(r.workdays),
    machineMinutes: r.machineMinutes as unknown as DailyRow['machineMinutes'], materials: r.materials as unknown as DailyRow['materials'],
    laborAmount: r.laborAmount, machineAmount: r.machineAmount, materialAmount: r.materialAmount, flags: r.flags as DailyFlag[],
    evaluation: r.evaluation as unknown as Evaluation, consumptionLevel: r.consumptionLevel as DeviationLevel | null, costLevel: r.costLevel as DeviationLevel | null,
  };
}

/** Chuỗi so sánh ổn định: bigint thành chuỗi, khóa đối tượng xếp theo thứ tự (cột jsonb của PostgreSQL không giữ thứ tự khóa). */
function canonical(v: unknown): unknown {
  if (typeof v === 'bigint') return v.toString();
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical((v as Record<string, unknown>)[k])]));
  return v;
}
const fingerprint = (r: DailyRow) => JSON.stringify(canonical(r));

/** Ghi đè các dòng của dự án trong [from, to] bằng `rows` (một giao dịch). */
export async function storeDailyRows(prisma: PrismaService, projectId: string, fromIso: string, toIso: string, rows: readonly DailyRow[]): Promise<number> {
  await prisma.$transaction(async (tx) => {
    await tx.dailyUnitCost.deleteMany({ where: { projectId, date: { gte: day(fromIso), lte: day(toIso) } } });
    if (rows.length) await tx.dailyUnitCost.createMany({ data: rows.map(toData) });
  });
  return rows.length;
}

/** Tính lại và lưu giá thành ngày của dự án trong [from, to]. */
export async function recomputeDailyUnitCost(prisma: PrismaService, projectId: string, fromIso: string, toIso: string): Promise<number> {
  const rows = await computeDailyRows(prisma, projectId, fromIso, toIso);
  return storeDailyRows(prisma, projectId, fromIso, toIso, rows);
}

export interface RebuildResult {
  khop: boolean;
  soDongDangCo: number;
  soDongDungLai: number;
  lech: { ngay: string; dongBoq: string; loai: 'THIEU_TRONG_BANG' | 'THUA_TRONG_BANG' | 'KHAC_SO' }[];
  daGhi: boolean;
}

/**
 * Lệnh dựng lại (docs/54 mục 4.4, kiểm thử 9): tính từ nguồn rồi so từng dòng với bảng đang có. `write` = true thì ghi đè bảng bằng kết
 * quả dựng lại. Dùng client hệ thống (người gọi kiểm phạm vi dự án trước) — giống lần tính theo giờ, để hai lần tính ra cùng một kết quả.
 */
export async function rebuildDailyUnitCost(prisma: PrismaService, projectId: string, fromIso: string, toIso: string, write: boolean): Promise<RebuildResult> {
  const rebuilt = await computeDailyRows(prisma, projectId, fromIso, toIso);
  const stored = (await prisma.dailyUnitCost.findMany({ where: { projectId, date: { gte: day(fromIso), lte: day(toIso) } } })).map(fromStored);
  const storedBy = new Map(stored.map((r) => [`${r.date}|${r.boqLineKey}`, r]));
  const rebuiltBy = new Map(rebuilt.map((r) => [`${r.date}|${r.boqLineKey}`, r]));
  const lech: RebuildResult['lech'] = [];
  for (const [k, r] of rebuiltBy) {
    const s = storedBy.get(k);
    if (!s) lech.push({ ngay: r.date, dongBoq: r.boqLineKey, loai: 'THIEU_TRONG_BANG' });
    else if (fingerprint(s) !== fingerprint(r)) lech.push({ ngay: r.date, dongBoq: r.boqLineKey, loai: 'KHAC_SO' });
  }
  for (const [k, s] of storedBy) if (!rebuiltBy.has(k)) lech.push({ ngay: s.date, dongBoq: s.boqLineKey, loai: 'THUA_TRONG_BANG' });
  lech.sort((a, b) => (a.ngay === b.ngay ? a.dongBoq.localeCompare(b.dongBoq) : a.ngay < b.ngay ? -1 : 1));
  if (write) await storeDailyRows(prisma, projectId, fromIso, toIso, rebuilt);
  return { khop: lech.length === 0, soDongDangCo: stored.length, soDongDungLai: rebuilt.length, lech, daGhi: write };
}

// ---------------------------------------------------------------- Tính lại theo sự kiện và theo giờ

const logger = new Logger('GiaThanhNgay');

/**
 * Tính lại khi có sự kiện ở nguồn (nhật ký được xác nhận, thẻ chấm công được duyệt, phiếu xuất/hoàn ghi sổ, kể cả đính chính) — khi cấu
 * hình `sanLuong.tinhLaiKhiCoSuKien` bật. Tính từ ngày sớm nhất bị ảnh hưởng đến ngày muộn nhất đang có trong bảng (khối lượng bình quân
 * ngày của các ngày sau có thể đổi theo). Gọi SAU khi giao dịch gốc đã ghi; lỗi ở đây không làm hỏng thao tác gốc (ghi nhật ký máy chủ,
 * lần tính theo giờ hoặc lệnh dựng lại sẽ sửa).
 */
export async function onDailyCostSourceChanged(prisma: PrismaService, projectId: string | null | undefined, dates: readonly (Date | null | undefined)[]): Promise<void> {
  if (!projectId) return;
  const days = dates.filter((d): d is Date => Boolean(d)).map(iso).sort();
  if (!days.length) return;
  try {
    const cfg = await outputConfig(prisma);
    if (!cfg.tinhLaiKhiCoSuKien) return;
    const latest = await prisma.dailyUnitCost.findFirst({ where: { projectId }, orderBy: { date: 'desc' }, select: { date: true } });
    const to = latest && iso(latest.date) > days.at(-1)! ? iso(latest.date) : days.at(-1)!;
    await recomputeDailyUnitCost(prisma, projectId, days[0]!, to);
  } catch (e) {
    logger.error(`Tính lại giá thành ngày lỗi (dự án ${projectId}): ${String(e)}`);
  }
}

/** Lần tính theo giờ cấu hình (mặc định 20:00): mọi dự án có hoạt động trong ngày `dayIso` (giờ Việt Nam). */
export async function runDailyUnitCostForDay(prisma: PrismaService, dayIso: string): Promise<number> {
  const d = day(dayIso);
  const [diaries, sheets, vouchers, entries] = await Promise.all([
    prisma.siteDiary.findMany({ where: { date: d, status: 'DA_XAC_NHAN' }, select: { projectId: true }, distinct: ['projectId'] }),
    prisma.timesheet.findMany({ where: { date: d, status: 'DA_DUYET' }, select: { projectId: true }, distinct: ['projectId'] }),
    prisma.stockVoucher.findMany({ where: { date: d, status: 'DA_GHI_SO', projectId: { not: null }, kind: { in: ['PHIEU_XUAT', 'PHIEU_HOAN'] } }, select: { projectId: true }, distinct: ['projectId'] }),
    prisma.costEntry.findMany({ where: { entryDate: d, source: { in: [...SELF_SOURCES] }, boqLineKey: { not: null } }, select: { projectId: true }, distinct: ['projectId'] }),
  ]);
  const projects = [...new Set([...diaries, ...sheets, ...vouchers, ...entries].map((x) => x.projectId).filter((x): x is string => Boolean(x)))].sort();
  for (const projectId of projects) await recomputeDailyUnitCost(prisma, projectId, dayIso, dayIso);
  return projects.length;
}

/** Ngày hôm nay theo giờ Việt Nam. */
export const todayVn = (now: Date = new Date()) => vnDate(now);
