// M21-7 (docs/54 mục 3.6, 4.8, 4.10; kiểm thử M21 số 13): tổng hợp hao hụt vật tư theo dự án, hạng mục, vật tư trong một khoảng ngày.
// - Được phép: ĐÚNG hàm bảng đối chiếu định mức của M9-2 (`normComparison`, cột "được phép đến nay" = định mức × khối lượng nhật ký
//   đã xác nhận); số của kỳ = số đến cuối kỳ − số đến ngày trước kỳ. Không viết lại phép tính định mức.
// - Đã xuất ròng: phiếu xuất − phiếu hoàn đã ghi sổ trong kỳ, KHÔNG tính cấp hộ thầu phụ (phiếu xuất cho THAU_PHU và phiếu hoàn của nó).
// - Tồn hiện trường: bảng kiểm kê hiện trường SiteMaterialCount (xem material-loss-calc.ts về cách trừ trong một kỳ).
// - Hao hụt kho: chênh lệch phiếu KIEM_KE đã ghi sổ (thực tế − sổ) theo kho của dự án, tách riêng.
// - Số hao hụt không lưu (mục 3.6): tính mỗi lần xem. Giá trị (đồng) chỉ cho người có CHI_PHI_XEM; người khác nhận null.
import { normComparison, normSetting } from '../stock/norm-queries.js';
import { formatQuantity, parseQuantity, type Money } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import type { NormThresholds } from '../stock/norm-calc.js';
import {
  allowanceFor, constructionLoss, displayedAllowanceBp, siteStockChange, warehouseLossOver,
  type LossAllowanceRow, type LossLevel, type SiteCount, type SiteStockChange,
} from './material-loss-calc.js';

const scaled = (q: { toFixed(digits: number): string }) => parseQuantity(q.toFixed(4)) ?? 0n;
const DAY = 86_400_000;
const NO_WBS = '-';

export interface LossQuery {
  from: Date;
  to: Date;
  /** Lọc một hạng mục (null/undefined = mọi hạng mục). */
  wbsNodeId?: string | null;
}

export interface LossRow {
  wbsNodeId: string | null;
  materialId: string;
  /** false = phần xuất không gắn dòng BOQ hoặc cặp dòng BOQ – vật tư chưa có định mức: chỉ hiện lượng xuất. */
  hasNorm: boolean;
  normAllowed: bigint | null;
  allowed: bigint | null;
  netIssued: bigint;
  netIssuedValue: Money;
  site: SiteStockChange;
  loss: bigint | null;
  rateBp: number | null;
  level: LossLevel | null;
  value: Money | null;
  allowance: LossAllowanceRow | null;
}

export interface WarehouseLossRow {
  warehouseId: string;
  materialId: string;
  bookQuantity: bigint;
  difference: bigint;
  value: Money;
  rateBp: number | null;
  over: boolean;
  voucherIds: string[];
}

export interface LossReport {
  setting: NormThresholds;
  rows: LossRow[];
  totals: LossRow[];
  warehouse: WarehouseLossRow[];
  materials: Map<string, { name: string; unit: string; code: string; group: string | null }>;
  wbsNames: Map<string, string>;
  warehouseNames: Map<string, string>;
}

/** Được phép theo M9 đến hết ngày `at` của mọi cặp dòng BOQ – vật tư có định mức trong dự án (đúng số bảng đối chiếu M9). */
async function allowedToDate(scoped: ScopedPrisma, projectId: string, contractIds: readonly string[], at: Date): Promise<Map<string, bigint>> {
  const out = new Map<string, bigint>();
  for (const id of contractIds) {
    const { rows } = await normComparison(scoped, { id, projectId }, at);
    for (const r of rows) if (r.hasNorm) out.set(`${r.lineKey}:${r.materialId}`, (out.get(`${r.lineKey}:${r.materialId}`) ?? 0n) + r.allowedToDate);
  }
  return out;
}

export async function buildLossReport(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, q: LossQuery): Promise<LossReport> {
  const setting = await normSetting(scoped, projectId);
  const before = new Date(q.from.getTime() - DAY);
  const wantWbs = (w: string | null) => q.wbsNodeId === undefined || q.wbsNodeId === null || w === q.wbsNodeId;

  // ---- Được phép trong kỳ theo cặp dòng BOQ – vật tư.
  const contractIds = (await scoped.materialNorm.findMany({ where: { projectId }, select: { contractId: true }, distinct: ['contractId'] })).map((c) => c.contractId);
  const end = await allowedToDate(scoped, projectId, contractIds, q.to);
  const start = await allowedToDate(scoped, projectId, contractIds, before);
  const allowedByPair = new Map<string, bigint>();
  for (const key of new Set([...end.keys(), ...start.keys()])) allowedByPair.set(key, (end.get(key) ?? 0n) - (start.get(key) ?? 0n));

  // ---- Phiếu xuất, phiếu hoàn đã ghi sổ trong kỳ (không cấp hộ thầu phụ).
  const voucherLines = await scoped.stockVoucherLine.findMany({
    where: { voucher: { projectId, status: 'DA_GHI_SO', kind: { in: ['PHIEU_XUAT', 'PHIEU_HOAN'] }, date: { gte: q.from, lte: q.to } } },
    select: { boqLineKey: true, sourceLineId: true, materialId: true, quantity: true, value: true, voucher: { select: { kind: true, issueTarget: true, wbsNodeId: true, sourceVoucherId: true } } },
  });
  const srcLineIds = voucherLines.filter((l) => l.voucher.kind === 'PHIEU_HOAN' && l.sourceLineId).map((l) => l.sourceLineId!);
  const srcLines = new Map(srcLineIds.length ? (await scoped.stockVoucherLine.findMany({ where: { id: { in: srcLineIds } }, select: { id: true, boqLineKey: true, voucher: { select: { issueTarget: true, wbsNodeId: true } } } })).map((l) => [l.id, l]) : []);
  const srcVoucherIds = voucherLines.filter((l) => l.voucher.kind === 'PHIEU_HOAN' && l.voucher.sourceVoucherId).map((l) => l.voucher.sourceVoucherId!);
  const srcVouchers = new Map(srcVoucherIds.length ? (await scoped.stockVoucher.findMany({ where: { id: { in: srcVoucherIds } }, select: { id: true, issueTarget: true, wbsNodeId: true } })).map((v) => [v.id, v]) : []);

  // Dòng BOQ → hạng mục (lấy theo bản ghi dòng BOQ mới nhất của dự án).
  const lineKeys = new Set<string>([...allowedByPair.keys()].map((k) => k.split(':')[0]!));
  for (const l of voucherLines) {
    const k = l.boqLineKey ?? (l.sourceLineId ? srcLines.get(l.sourceLineId)?.boqLineKey : null);
    if (k) lineKeys.add(k);
  }
  const wbsOfLine = new Map<string, string | null>();
  if (lineKeys.size) {
    const boq = await scoped.boqLine.findMany({ where: { projectId, lineKey: { in: [...lineKeys] } }, select: { lineKey: true, wbsNodeId: true }, orderBy: { createdAt: 'desc' } });
    for (const b of boq) if (!wbsOfLine.has(b.lineKey)) wbsOfLine.set(b.lineKey, b.wbsNodeId);
  }

  interface Bucket { wbsNodeId: string | null; materialId: string; hasNorm: boolean; normAllowed: bigint; netIssued: bigint; netIssuedValue: Money }
  const buckets = new Map<string, Bucket>();
  const bucket = (wbsNodeId: string | null, materialId: string, hasNorm: boolean) => {
    const key = `${wbsNodeId ?? NO_WBS}|${materialId}|${hasNorm ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { wbsNodeId, materialId, hasNorm, normAllowed: 0n, netIssued: 0n, netIssuedValue: 0n }));
    return b;
  };
  for (const [pair, allowed] of allowedByPair) {
    const [lineKey, materialId] = pair.split(':') as [string, string];
    bucket(wbsOfLine.get(lineKey) ?? null, materialId, true).normAllowed += allowed;
  }
  for (const l of voucherLines) {
    const hoan = l.voucher.kind === 'PHIEU_HOAN';
    const src = hoan && l.sourceLineId ? srcLines.get(l.sourceLineId) : undefined;
    const srcVoucher = hoan && l.voucher.sourceVoucherId ? srcVouchers.get(l.voucher.sourceVoucherId) : undefined;
    const target = hoan ? (srcVoucher?.issueTarget ?? src?.voucher.issueTarget ?? null) : l.voucher.issueTarget;
    if (target === 'THAU_PHU') continue; // cấp hộ thầu phụ: khấu trừ ở kỳ thầu phụ, không phải vật tư 368 dùng
    const lineKey = l.boqLineKey ?? src?.boqLineKey ?? null;
    const hasNorm = lineKey !== null && allowedByPair.has(`${lineKey}:${l.materialId}`);
    const wbs = lineKey ? (wbsOfLine.get(lineKey) ?? null) : (hoan ? (srcVoucher?.wbsNodeId ?? src?.voucher.wbsNodeId ?? null) : l.voucher.wbsNodeId);
    const b = bucket(wbs, l.materialId, hasNorm);
    const sign = hoan ? -1n : 1n;
    b.netIssued += sign * scaled(l.quantity);
    b.netIssuedValue += sign * (l.value ?? 0n);
  }

  // ---- Kiểm kê hiện trường đến cuối kỳ.
  const counts: SiteCount[] = (await scoped.siteMaterialCount.findMany({ where: { projectId, date: { lte: q.to } }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] }))
    .map((c) => ({ wbsNodeId: c.wbsNodeId, materialId: c.materialId, date: c.date, quantity: scaled(c.quantity) }));
  const countGroups = new Map<string, SiteCount[]>();
  for (const c of counts) {
    const key = `${c.wbsNodeId ?? NO_WBS}|${c.materialId}`;
    countGroups.set(key, [...(countGroups.get(key) ?? []), c]);
  }
  // Nhóm kiểm kê có tồn mà chưa có dòng nào: vẫn hiện để người xem thấy tồn hiện trường.
  for (const c of counts) if (!buckets.has(`${c.wbsNodeId ?? NO_WBS}|${c.materialId}|1`) && !buckets.has(`${c.wbsNodeId ?? NO_WBS}|${c.materialId}|0`)) bucket(c.wbsNodeId, c.materialId, false);

  // ---- Danh mục vật tư, hao hụt cho phép (cấu hình toàn công ty).
  const materialIds = [...new Set([...buckets.values()].map((b) => b.materialId))];
  const materialRows = materialIds.length ? await prisma.material.findMany({ where: { id: { in: materialIds } }, select: { id: true, code: true, name: true, unit: true, group: true } }) : [];
  const materials = new Map(materialRows.map((m) => [m.id, { name: m.name, unit: m.unit, code: m.code, group: m.group }]));
  const allowances = await prisma.materialLossAllowance.findMany({ orderBy: { createdAt: 'asc' } });
  const allowanceOf = (materialId: string) => allowanceFor(allowances, { id: materialId, group: materials.get(materialId)?.group ?? null }, q.to);

  const emptySite: SiteStockChange = { counted: false, change: 0n, endQuantity: null, countDate: null };
  const rows: LossRow[] = [];
  for (const b of buckets.values()) {
    if (!wantWbs(b.wbsNodeId)) continue;
    // Tồn hiện trường gắn vào dòng có định mức của nhóm (nếu nhóm đó không có dòng có định mức thì gắn vào dòng chỉ có lượng xuất).
    const hasNormSibling = buckets.has(`${b.wbsNodeId ?? NO_WBS}|${b.materialId}|1`);
    const group = countGroups.get(`${b.wbsNodeId ?? NO_WBS}|${b.materialId}`);
    const site = group && (b.hasNorm || !hasNormSibling) ? siteStockChange(group, q.from, q.to) : emptySite;
    const allowance = allowanceOf(b.materialId);
    const loss = constructionLoss({ normAllowed: b.hasNorm ? b.normAllowed : null, netIssued: b.netIssued, netIssuedValue: b.netIssuedValue, site, allowance }, setting);
    rows.push({ ...b, normAllowed: b.hasNorm ? b.normAllowed : null, site, allowance, ...loss });
  }

  // ---- Tổng theo vật tư (các hạng mục trong bộ lọc). Tồn hiện trường ghi chung cho dự án (không hạng mục) chỉ vào tổng khi không lọc hạng mục.
  const totals: LossRow[] = [];
  for (const materialId of [...new Set(rows.map((r) => r.materialId))]) {
    const mine = rows.filter((r) => r.materialId === materialId);
    const normed = mine.filter((r) => r.hasNorm);
    const site: SiteStockChange = { ...emptySite };
    const groups = [...countGroups.entries()].filter(([k]) => k.endsWith(`|${materialId}`) && (q.wbsNodeId ? k.startsWith(`${q.wbsNodeId}|`) : true));
    for (const [, g] of groups) {
      const s = siteStockChange(g, q.from, q.to);
      if (!s.counted) continue;
      site.counted = true;
      site.change += s.change;
      site.endQuantity = (site.endQuantity ?? 0n) + s.endQuantity!;
      if (!site.countDate || s.countDate!.getTime() > site.countDate.getTime()) site.countDate = s.countDate;
    }
    const netIssued = normed.reduce((a, r) => a + r.netIssued, 0n);
    const netIssuedValue = normed.reduce((a, r) => a + r.netIssuedValue, 0n);
    const normAllowed = normed.length ? normed.reduce((a, r) => a + r.normAllowed!, 0n) : null;
    const allowance = allowanceOf(materialId);
    const loss = constructionLoss({ normAllowed, netIssued, netIssuedValue, site, allowance }, setting);
    const unnormed = mine.filter((r) => !r.hasNorm);
    totals.push({
      wbsNodeId: q.wbsNodeId ?? null, materialId, hasNorm: normed.length > 0, normAllowed, netIssued: netIssued + unnormed.reduce((a, r) => a + r.netIssued, 0n),
      netIssuedValue: netIssuedValue + unnormed.reduce((a, r) => a + r.netIssuedValue, 0n), site, allowance, ...loss,
    });
  }

  // ---- Hao hụt kho: phiếu kiểm kê đã ghi sổ của các kho thuộc dự án trong kỳ.
  const warehouses = await scoped.warehouse.findMany({ where: { projectId }, select: { id: true, name: true } });
  const warehouseNames = new Map(warehouses.map((w) => [w.id, w.name]));
  const warehouse: WarehouseLossRow[] = [];
  if (warehouses.length) {
    const counted = await scoped.stockVoucher.findMany({
      where: { warehouseId: { in: warehouses.map((w) => w.id) }, kind: 'KIEM_KE', status: 'DA_GHI_SO', date: { gte: q.from, lte: q.to } },
      select: { id: true, warehouseId: true, lines: { select: { id: true, materialId: true, quantity: true, bookQuantity: true } } },
    });
    const entries = counted.length ? await scoped.stockEntry.findMany({ where: { voucherId: { in: counted.map((v) => v.id) } }, select: { voucherLineId: true, value: true } }) : [];
    const valueOfLine = new Map<string, bigint>();
    for (const e of entries) valueOfLine.set(e.voucherLineId, (valueOfLine.get(e.voucherLineId) ?? 0n) + e.value);
    const groups = new Map<string, WarehouseLossRow>();
    for (const v of counted) {
      for (const l of v.lines) {
        const key = `${v.warehouseId}|${l.materialId}`;
        let g = groups.get(key);
        if (!g) groups.set(key, (g = { warehouseId: v.warehouseId, materialId: l.materialId, bookQuantity: 0n, difference: 0n, value: 0n, rateBp: null, over: false, voucherIds: [] }));
        const book = l.bookQuantity ? scaled(l.bookQuantity) : 0n;
        g.bookQuantity += book;
        g.difference += scaled(l.quantity) - book;
        g.value += valueOfLine.get(l.id) ?? 0n;
        if (!g.voucherIds.includes(v.id)) g.voucherIds.push(v.id);
      }
    }
    const extra = [...groups.values()].map((g) => g.materialId).filter((id) => !materials.has(id));
    if (extra.length) for (const m of await prisma.material.findMany({ where: { id: { in: [...new Set(extra)] } }, select: { id: true, code: true, name: true, unit: true, group: true } })) materials.set(m.id, { name: m.name, unit: m.unit, code: m.code, group: m.group });
    for (const g of groups.values()) {
      if (g.difference === 0n) continue;
      const allowance = allowanceFor(allowances, { id: g.materialId, group: materials.get(g.materialId)?.group ?? null }, q.to);
      warehouse.push({ ...g, ...warehouseLossOver(g.difference, g.bookQuantity, allowance, setting) });
    }
  }

  const wbsIds = [...new Set(rows.map((r) => r.wbsNodeId).filter((v): v is string => Boolean(v)))];
  const wbsNames = new Map(wbsIds.length ? (await scoped.wbsNode.findMany({ where: { id: { in: wbsIds } }, select: { id: true, name: true } })).map((w) => [w.id, w.name]) : []);
  const byName = (a: { materialId: string }, b: { materialId: string }) => (materials.get(a.materialId)?.code ?? '').localeCompare(materials.get(b.materialId)?.code ?? '');
  rows.sort((a, b) => (wbsNames.get(a.wbsNodeId ?? '') ?? '~').localeCompare(wbsNames.get(b.wbsNodeId ?? '') ?? '~') || byName(a, b) || Number(b.hasNorm) - Number(a.hasNorm));
  totals.sort(byName);
  warehouse.sort((a, b) => (warehouseNames.get(a.warehouseId) ?? '').localeCompare(warehouseNames.get(b.warehouseId) ?? '') || byName(a, b));
  return { setting, rows, totals, warehouse, materials, wbsNames, warehouseNames };
}

const qty = (v: bigint | null) => (v === null ? null : formatQuantity(v));
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Dạng trả về của API (tên trường tiếng Việt như các phân hệ khác). Giá trị tiền là null khi `money` = false. */
export function lossRowView(r: LossRow, report: LossReport, money: boolean) {
  const m = report.materials.get(r.materialId);
  return {
    hangMucId: r.wbsNodeId, hangMuc: r.wbsNodeId ? (report.wbsNames.get(r.wbsNodeId) ?? null) : null,
    vatTuId: r.materialId, maVatTu: m?.code ?? null, vatTu: m?.name ?? null, donVi: m?.unit ?? null,
    coDinhMuc: r.hasNorm,
    duocPhepTheoDinhMuc: qty(r.normAllowed), duocPhep: qty(r.allowed),
    daXuatRong: formatQuantity(r.netIssued),
    tonHienTruong: qty(r.site.endQuantity), thayDoiTonHienTruong: r.site.counted ? formatQuantity(r.site.change) : null, ngayKiemKeHienTruong: iso(r.site.countDate),
    ghiChuTon: r.hasNorm && !r.site.counted ? 'chưa trừ tồn hiện trường' : null,
    haoHut: qty(r.loss), tyLePhanVan: r.rateBp, muc: r.level,
    choPhep: displayedAllowanceBp(r.allowance, report.setting), dinhMucDaGomHaoHut: r.allowance ? r.allowance.normIncludesLoss : null,
    ghiChu: r.hasNorm ? null : 'không gắn dòng BOQ hoặc chưa có định mức — chỉ hiện lượng xuất, không tính tỷ lệ',
    giaTriXuatRong: money ? r.netIssuedValue : null,
    giaTriHaoHut: money ? r.value : null,
  };
}

export function warehouseRowView(r: WarehouseLossRow, report: LossReport, money: boolean) {
  const m = report.materials.get(r.materialId);
  return {
    khoId: r.warehouseId, kho: report.warehouseNames.get(r.warehouseId) ?? null,
    vatTuId: r.materialId, maVatTu: m?.code ?? null, vatTu: m?.name ?? null, donVi: m?.unit ?? null,
    tonSo: formatQuantity(r.bookQuantity), chenhLech: formatQuantity(r.difference), tyLePhanVan: r.rateBp, vuotChoPhep: r.over,
    phieuKiemKeIds: r.voucherIds,
    giaTriChenhLech: money ? r.value : null,
  };
}

