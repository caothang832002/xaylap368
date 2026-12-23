// M9-2 (docs/45 mục 2, 3): truy vấn dùng chung cho định mức vật tư. Mọi truy vấn nhận client đã gắn lớp lọc phạm vi dự án.
import { confirmedQuantities, confirmedWorkLinesMany, contractQuantities } from '../diary/diary-queries.js';
import { pickEffectiveVersion } from '../contracts/versioning.js';
import { sumByLine } from '../diary/diary-progress.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { compareRow, DEFAULT_NORM_THRESHOLDS, formatNormRate, normKey, parseNormRate, resolveNorms, type ComparisonRow, type NormRow, type NormThresholds } from './norm-calc.js';

const scaled = (quantity: { toFixed(digits: number): string }) => parseQuantity(quantity.toFixed(4)) ?? 0n;
export const scaledRate = (rate: { toFixed(digits: number): string }) => parseNormRate(rate.toFixed(6)) ?? 0n;

export type NormBasis = 'NHAT_KY_XAC_NHAN' | 'KHOI_LUONG_HOP_DONG';
export interface NormSetting extends NormThresholds {
  basis: NormBasis;
  macDinh: boolean;
}

/** Ngưỡng cảnh báo vượt định mức của dự án; chưa cấu hình thì dùng mặc định của đặc tả (100%, 105%, theo nhật ký đã xác nhận). */
export async function normSetting(db: ScopedPrisma, projectId: string): Promise<NormSetting> {
  const saved = await db.stockNormSetting.findUnique({ where: { projectId } });
  return saved ? { warnBp: saved.warnBp, approveBp: saved.approveBp, basis: saved.basis, macDinh: false } : { ...DEFAULT_NORM_THRESHOLDS, basis: 'NHAT_KY_XAC_NHAN', macDinh: true };
}

interface VersionRow {
  id: string;
  seq: number;
  status: string;
  effectiveDate: Date | null;
}

/** Các phiên bản đã hiệu lực, xếp từ cũ đến mới theo ngày hiệu lực rồi số thứ tự (cùng cách chọn phiên bản hiệu lực của CON-03). */
function effectiveOrder<T extends VersionRow>(versions: readonly T[]): T[] {
  return versions.filter((v) => v.status === 'HIEU_LUC' && v.effectiveDate).sort((a, b) => a.effectiveDate!.getTime() - b.effectiveDate!.getTime() || a.seq - b.seq);
}

/** Chuỗi phiên bản mà định mức của `version` kế thừa (cũ → mới, `version` đứng cuối). Phiên bản nháp kế thừa các phiên bản đã hiệu lực trước nó. */
export function normChainFor(versions: readonly VersionRow[], version: VersionRow): string[] {
  const effective = effectiveOrder(versions);
  const index = effective.findIndex((v) => v.id === version.id);
  const before = index >= 0 ? effective.slice(0, index) : effective.filter((v) => v.seq < version.seq);
  return [...before.map((v) => v.id), version.id];
}

async function normRows(db: ScopedPrisma, versionIds: readonly string[]): Promise<NormRow[]> {
  if (!versionIds.length) return [];
  const rows = await db.materialNorm.findMany({ where: { versionId: { in: [...versionIds] } } });
  return rows.map((r) => ({ versionId: r.versionId, lineKey: r.lineKey, materialId: r.materialId, rate: scaledRate(r.rate) }));
}

/** Định mức áp dụng cho một phiên bản (kể cả phần kế thừa từ phiên bản trước). */
export async function normsOfVersion(db: ScopedPrisma, version: VersionRow & { contractId: string }) {
  const versions = await db.contractVersion.findMany({ where: { contractId: version.contractId }, select: { id: true, seq: true, status: true, effectiveDate: true } });
  const chain = normChainFor(versions, version);
  return resolveNorms(chain, await normRows(db, chain));
}

/** Định mức của hợp đồng tại ngày `at`: theo phiên bản hiệu lực tại ngày đó (bài kiểm thử 5). */
export async function normsAt(db: ScopedPrisma, contractId: string, at: Date) {
  const versions = await db.contractVersion.findMany({ where: { contractId, status: 'HIEU_LUC', effectiveDate: { lte: at } }, select: { id: true, seq: true, status: true, effectiveDate: true } });
  const chain = effectiveOrder(versions).map((v) => v.id);
  return { versionId: chain.at(-1) ?? null, norms: resolveNorms(chain, await normRows(db, chain)) };
}

/**
 * Lũy kế xuất RÒNG theo cặp dòng BOQ – vật tư: phiếu xuất đã ghi sổ trừ phần đã hoàn (phiếu hoàn đã ghi sổ theo dòng xuất gốc).
 * `upTo`: chỉ tính phiếu có ngày chứng từ đến hết ngày đó.
 */
export async function netIssued(db: ScopedPrisma, projectId: string, lineKeys: readonly string[], upTo?: Date): Promise<Map<string, bigint>> {
  const totals = new Map<string, bigint>();
  if (!lineKeys.length) return totals;
  const date = upTo ? { date: { lte: upTo } } : {};
  const issues = await db.stockVoucherLine.findMany({
    where: { projectId, boqLineKey: { in: [...lineKeys] }, voucher: { kind: 'PHIEU_XUAT', status: 'DA_GHI_SO', ...date } },
    select: { id: true, boqLineKey: true, materialId: true, quantity: true },
  });
  const keyOfLine = new Map<string, string>();
  for (const l of issues) {
    const key = normKey(l.boqLineKey!, l.materialId);
    keyOfLine.set(l.id, key);
    totals.set(key, (totals.get(key) ?? 0n) + scaled(l.quantity));
  }
  if (issues.length) {
    const returns = await db.stockVoucherLine.findMany({
      where: { sourceLineId: { in: issues.map((l) => l.id) }, voucher: { kind: 'PHIEU_HOAN', status: 'DA_GHI_SO', ...date } },
      select: { sourceLineId: true, quantity: true },
    });
    for (const r of returns) {
      const key = keyOfLine.get(r.sourceLineId!)!;
      totals.set(key, (totals.get(key) ?? 0n) - scaled(r.quantity));
    }
  }
  return totals;
}

export interface NormCheckLine {
  id: string;
  materialId: string;
  materialName: string;
  boqLineKey: string | null;
  quantity: bigint;
}

export interface NormCheckResult {
  lineId: string;
  level: 0 | 1 | 2;
  allowed: bigint;
  /** Lũy kế xuất ròng nếu tính cả dòng này. */
  cumulative: bigint;
  message: string | null;
}

/**
 * Đối chiếu định mức cho các dòng của MỘT phiếu xuất tại ngày `at` (docs/45 mục 3, bài kiểm thử 4). Chỉ xét dòng có gắn dòng
 * BOQ và cặp dòng BOQ – vật tư có định mức; dòng khác không có kết quả. Các dòng cùng cặp trong phiếu cộng dồn lần lượt.
 */
export async function normCheck(db: ScopedPrisma, projectId: string, at: Date, lines: readonly NormCheckLine[]): Promise<{ setting: NormSetting; results: NormCheckResult[] }> {
  const setting = await normSetting(db, projectId);
  const keys = [...new Set(lines.map((l) => l.boqLineKey).filter((v): v is string => Boolean(v)))];
  if (!keys.length) return { setting, results: [] };
  const owners = await db.boqLine.findMany({ where: { projectId, lineKey: { in: keys } }, select: { lineKey: true, contractId: true }, distinct: ['lineKey'] });
  const contractIds = [...new Set(owners.map((o) => o.contractId))];
  const norms = new Map<string, NormRow>();
  const base = new Map<string, { contract: bigint; done: bigint; description: string }>();
  for (const contractId of contractIds) {
    for (const [k, v] of (await normsAt(db, contractId, at)).norms) norms.set(k, v);
    const done = sumByLine(await confirmedQuantities(db, contractId, at));
    for (const l of (await contractQuantities(db, contractId, at)).lines) base.set(l.lineKey, { contract: l.quantity, done: done.get(l.lineKey) ?? 0n, description: l.description });
  }
  const issued = await netIssued(db, projectId, keys);
  const results: NormCheckResult[] = [];
  for (const line of lines) {
    if (!line.boqLineKey) continue;
    const key = normKey(line.boqLineKey, line.materialId);
    const norm = norms.get(key);
    const b = base.get(line.boqLineKey);
    if (!norm || !b) continue;
    const cumulative = (issued.get(key) ?? 0n) + line.quantity;
    issued.set(key, cumulative);
    const row = compareRow({ lineKey: line.boqLineKey, materialId: line.materialId, rate: norm.rate, contractQuantity: b.contract, doneQuantity: b.done, issued: cumulative }, setting.basis, setting);
    const basisText = setting.basis === 'KHOI_LUONG_HOP_DONG' ? `khối lượng hợp đồng ${formatQuantity(b.contract)}` : `khối lượng nhật ký đã xác nhận ${formatQuantity(b.done)}`;
    const message = row.level === 0 ? null
      : `${line.materialName} cho dòng BOQ "${b.description}": lũy kế xuất ${formatQuantity(cumulative)} vượt lượng được phép ${formatQuantity(row.allowed)} (định mức ${formatNormRate(norm.rate)} × ${basisText})${row.level === 2 ? ' quá ngưỡng cần duyệt' : ''}.`;
    results.push({ lineId: line.id, level: row.level, allowed: row.allowed, cumulative, message });
  }
  return { setting, results };
}

/** Bảng định mức – đã dùng – còn được dùng theo dòng BOQ của một hợp đồng tại ngày `at` (docs/45 mục 5). */
export async function normComparison(db: ScopedPrisma, contract: { id: string; projectId: string }, at: Date) {
  return (await normComparisons(db, [contract], at)).get(contract.id)!;
}

/**
 * RS-2312c: như `normComparison` cho NHIỀU hợp đồng — ngưỡng, phiên bản, định mức, dòng BOQ, nhật ký đã xác nhận, phiếu xuất và phiếu
 * hoàn đọc một lần cho cả danh sách rồi chia về từng hợp đồng, tính bằng đúng `comparisonFrom`. `normComparison` (một hợp đồng) đi qua
 * hàm này nên hai đường cùng số. Phiên bản hiệu lực của BOQ chọn bằng `pickEffectiveVersion` như `contractQuantities`.
 */
export async function normComparisons(db: ScopedPrisma, contracts: readonly { id: string; projectId: string }[], at: Date) {
  const out = new Map<string, Awaited<ReturnType<typeof comparisonFrom>>>();
  if (!contracts.length) return out;
  const contractIds = [...new Set(contracts.map((c) => c.id))];
  const projectIds = [...new Set(contracts.map((c) => c.projectId))];
  const settingOf = new Map((await db.stockNormSetting.findMany({ where: { projectId: { in: projectIds } } })).map((s) => [s.projectId, s]));
  const versionsAll = await db.contractVersion.findMany({ where: { contractId: { in: contractIds }, status: 'HIEU_LUC', effectiveDate: { lte: at } } });
  const versionsOf = new Map(contractIds.map((id) => [id, versionsAll.filter((v) => v.contractId === id)]));
  const chainOf = new Map(contractIds.map((id) => [id, effectiveOrder(versionsOf.get(id)!).map((v) => v.id)]));
  const normRowsAll = await normRows(db, [...new Set([...chainOf.values()].flat())]);
  const boqVersionOf = new Map(contractIds.map((id) => [id, pickEffectiveVersion(versionsOf.get(id)!, at)]));
  const boqVersionIds = [...new Set([...boqVersionOf.values()].flatMap((v) => (v ? [v.id] : [])))];
  const boqAll = boqVersionIds.length ? await db.boqLine.findMany({ where: { versionId: { in: boqVersionIds } }, select: { versionId: true, lineKey: true, code: true, description: true, unit: true, quantity: true }, orderBy: { sortOrder: 'asc' } }) : [];
  const doneOf = await confirmedWorkLinesMany(db, contractIds, at);
  const linesOf = new Map(contractIds.map((id) => { const v = boqVersionOf.get(id); return [id, v ? boqAll.filter((l) => l.versionId === v.id).map((l) => ({ lineKey: l.lineKey, code: l.code, description: l.description, unit: l.unit, quantity: scaled(l.quantity) })) : []] as const; }));
  const issuedOf = await netIssuedMany(db, contracts.map((c) => ({ key: c.id, projectId: c.projectId, lineKeys: linesOf.get(c.id)!.map((l) => l.lineKey) })), at);
  for (const contract of contracts) {
    const saved = settingOf.get(contract.projectId);
    const setting: NormSetting = saved ? { warnBp: saved.warnBp, approveBp: saved.approveBp, basis: saved.basis, macDinh: false } : { ...DEFAULT_NORM_THRESHOLDS, basis: 'NHAT_KY_XAC_NHAN', macDinh: true };
    const chain = chainOf.get(contract.id)!;
    const chainSet = new Set(chain);
    const norms = resolveNorms(chain, normRowsAll.filter((r) => chainSet.has(r.versionId)));
    const done = sumByLine(doneOf.get(contract.id)!.map((l) => ({ lineKey: l.lineKey, quantity: l.quantity })));
    out.set(contract.id, comparisonFrom(setting, chain.at(-1) ?? null, norms, linesOf.get(contract.id)!, done, issuedOf.get(contract.id)!));
  }
  return out;
}

/** Như `netIssued` cho nhiều nhóm (dự án, các dòng BOQ): phiếu xuất và phiếu hoàn đọc một lần, mỗi nhóm cộng đúng phần của mình. */
async function netIssuedMany(db: ScopedPrisma, groups: readonly { key: string; projectId: string; lineKeys: readonly string[] }[], upTo: Date): Promise<Map<string, Map<string, bigint>>> {
  const out = new Map<string, Map<string, bigint>>(groups.map((g) => [g.key, new Map()]));
  const asked = groups.filter((g) => g.lineKeys.length);
  if (!asked.length) return out;
  const date = { date: { lte: upTo } };
  const issues = await db.stockVoucherLine.findMany({
    where: { projectId: { in: [...new Set(asked.map((g) => g.projectId))] }, boqLineKey: { in: [...new Set(asked.flatMap((g) => g.lineKeys))] }, voucher: { kind: 'PHIEU_XUAT', status: 'DA_GHI_SO', ...date } },
    select: { id: true, projectId: true, boqLineKey: true, materialId: true, quantity: true },
  });
  const returns = issues.length
    ? await db.stockVoucherLine.findMany({ where: { sourceLineId: { in: issues.map((l) => l.id) }, voucher: { kind: 'PHIEU_HOAN', status: 'DA_GHI_SO', ...date } }, select: { sourceLineId: true, quantity: true } })
    : [];
  for (const g of asked) {
    const totals = out.get(g.key)!;
    const keys = new Set(g.lineKeys);
    const keyOfLine = new Map<string, string>();
    for (const l of issues) {
      if (l.projectId !== g.projectId || !keys.has(l.boqLineKey!)) continue;
      const key = normKey(l.boqLineKey!, l.materialId);
      keyOfLine.set(l.id, key);
      totals.set(key, (totals.get(key) ?? 0n) + scaled(l.quantity));
    }
    for (const r of returns) {
      const key = keyOfLine.get(r.sourceLineId!);
      if (key !== undefined) totals.set(key, (totals.get(key) ?? 0n) - scaled(r.quantity));
    }
  }
  return out;
}

type BoqLineQuantity = { lineKey: string; code: string | null; description: string; unit: string | null; quantity: bigint };

/** Tính bảng so sánh từ dữ liệu đã nạp (không truy vấn). */
function comparisonFrom(setting: NormSetting, versionId: string | null, norms: Awaited<ReturnType<typeof normsAt>>['norms'], lines: BoqLineQuantity[], done: Map<string, bigint>, issued: Map<string, bigint>) {
  const lineOf = new Map(lines.map((l) => [l.lineKey, l]));
  const rows: (ComparisonRow & { hasNorm: boolean })[] = [];
  const seen = new Set<string>();
  for (const [key, norm] of norms) {
    const line = lineOf.get(norm.lineKey);
    if (!line) continue; // dòng đã bị phụ lục bỏ
    seen.add(key);
    rows.push({ ...compareRow({ lineKey: norm.lineKey, materialId: norm.materialId, rate: norm.rate, contractQuantity: line.quantity, doneQuantity: done.get(norm.lineKey) ?? 0n, issued: issued.get(key) ?? 0n }, setting.basis, setting), hasNorm: true });
  }
  // Đã xuất cho dòng BOQ mà cặp dòng – vật tư chưa có định mức: vẫn hiện để người xem biết, không xếp mức.
  for (const [key, quantity] of issued) {
    if (seen.has(key) || quantity === 0n) continue;
    const [lineKey, materialId] = key.split(':');
    const line = lineOf.get(lineKey);
    if (!line) continue;
    rows.push({ lineKey, materialId, rate: 0n, contractQuantity: line.quantity, doneQuantity: done.get(lineKey) ?? 0n, issued: quantity, demand: 0n, allowedToDate: 0n, allowed: 0n, remaining: 0n, level: 0, usageBp: null, hasNorm: false });
  }
  const order = new Map(lines.map((l, i) => [l.lineKey, i]));
  rows.sort((a, b) => order.get(a.lineKey)! - order.get(b.lineKey)! || a.materialId.localeCompare(b.materialId));
  return { setting, versionId, lines, rows };
}

/**
 * M9-3 (STK-04): nhu cầu cả hợp đồng theo cặp dòng BOQ – vật tư tại ngày `at` (định mức × khối lượng hợp đồng), cho các dòng BOQ
 * của dự án. Cặp chưa có định mức thì không có trong kết quả.
 * M12-8 (docs/58 mục A.4.1): `plannedQuantities` (dòng BOQ → khối lượng × 10.000) thay khối lượng hợp đồng bằng khối lượng kế hoạch của
 * công việc tiến độ — cùng hàm, chỉ đổi khối lượng đầu vào; dòng không có trong bảng này thì không tính.
 */
export async function normDemand(db: ScopedPrisma, projectId: string, at: Date, lineKeys: readonly string[], plannedQuantities?: ReadonlyMap<string, bigint>): Promise<Map<string, bigint>> {
  const demand = new Map<string, bigint>();
  if (!lineKeys.length) return demand;
  const owners = await db.boqLine.findMany({ where: { projectId, lineKey: { in: [...lineKeys] } }, select: { lineKey: true, contractId: true }, distinct: ['lineKey'] });
  for (const contractId of new Set(owners.map((o) => o.contractId))) {
    const quantities = plannedQuantities ?? new Map((await contractQuantities(db, contractId, at)).lines.map((l) => [l.lineKey, l.quantity]));
    for (const [key, norm] of (await normsAt(db, contractId, at)).norms) {
      const quantity = quantities.get(norm.lineKey);
      if (quantity !== undefined) demand.set(key, compareRow({ lineKey: norm.lineKey, materialId: norm.materialId, rate: norm.rate, contractQuantity: quantity, doneQuantity: 0n, issued: 0n }, 'KHOI_LUONG_HOP_DONG', DEFAULT_NORM_THRESHOLDS).demand);
    }
  }
  return demand;
}
