// M12-6 (docs/48 mục 4.6, 4.8; kiểm thử 11): gom số cho báo cáo dự toán – cam kết – thực tế – đã trả của một dự án tại ngày X,
// và mục nhắc hạn loại CHI_PHI.
// - Dự toán: dòng của phiên bản DA_DUYET có ngày hiệu lực ≤ X, muộn nhất (effectiveBudgetAt — như trần thanh toán M1).
// - Thực tế: tổng sổ chi phí (mọi nguồn) có ngày ≤ X.
// - Cam kết (không lưu, tính khi xem):
//   · đơn mua ĐÃ DUYỆT (chưa đóng, chưa hủy) có ngày ≤ X: dòng nhập kho = số lượng chưa nhập (phiếu nhập đã ghi sổ có ngày ≤ X)
//     × đơn giá đơn mua; dòng giao thẳng = thành tiền dòng − thành tiền các dòng hóa đơn đã duyệt trả có ngày ≤ X. Không âm. Hạng
//     mục theo dòng đề xuất; khoản mục như khi thành chi phí (kho xuất, hóa đơn giao thẳng, theo nhóm vật tư nếu có ánh xạ).
//     Số lượng × đơn giá làm tròn nửa lên đến đồng theo dòng (số ước tính nội bộ, như thành tiền đơn mua của M9).
//   · hợp đồng GIAO_THAU: giá trị phiên bản hiệu lực tại X − lũy kế các kỳ đã chốt có ngày cuối kỳ ≤ X (giá trị thực hiện + phát
//     sinh + điều chỉnh giá), không âm. Chia theo dòng BOQ của phiên bản (thành tiền dòng − lũy kế đã chốt của dòng, không âm) để có
//     hạng mục; phần chênh giữa tổng và các dòng (phát sinh, điều chỉnh giá đã chốt…) ghi dòng chung. Khoản mục: của nguồn thầu phụ.
// - Đã trả: ghi tay = thực tế; hóa đơn giao thẳng theo phân bổ tiền chi nhà cung cấp (M9-4); thầu phụ theo phân bổ chi M5 vào kỳ
//   hoặc hóa đơn của kỳ; cả hai tính phần chi phí theo tỷ lệ (paidPortion), chia về các ô của chứng từ theo tỷ trọng (dồn phần lẻ vào
//   ô lớn nhất). Kho xuất KHÔNG có "đã trả" (tiền trả theo hóa đơn nhập kho, không theo từng lần xuất) — để 0.
import { can, type UserContext } from '../access/user-context.js';
import { pickEffectiveVersion } from '../contracts/versioning.js';
import { allocate, lineAmount } from '../money/money.js';
import { loadSummariesWithChanges } from '../payments/payment-summary-queries.js';
import { scaled } from '../purchasing/purchasing-queries.js';
import { mapLimited } from '../overview/overview-concurrency.js';
import { reminderConcurrency } from '../reminders/reminder-concurrency.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { effectiveBudgetAt, type CostConfig } from './cost-calc.js';
import { documentIdOf } from './cost-posting.js';
import { costCodes, costConfig } from './cost-queries.js';
import { buildCostReport, paidPortion, type CellAmount } from './cost-report-calc.js';

<<<<<<< HEAD
export async function loadCostReport(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, at: Date, showSubcontract: boolean) {
  return (await loadCostReports(prisma, scoped, [projectId], at, () => showSubcontract)).get(projectId)!;
}

/** Gom một danh sách theo khóa, giữ thứ tự xuất hiện. */
function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = out.get(k);
    if (list) list.push(r);
    else out.set(k, [r]);
  }
  return out;
}

/**
 * GL-8g (docs/48 mục 4.6): báo cáo của NHIỀU dự án một lần — mỗi bảng đọc một lần cho cả danh sách dự án (không truy vấn lặp
 * theo từng dự án) rồi chia về từng dự án và tính bằng đúng `buildCostReport` như khi xem một dự án. `loadCostReport` (một dự
 * án) đi qua đúng hàm này nên hai đường không thể lệch nhau.
 */
export async function loadCostReports(prisma: PrismaService, scoped: ScopedPrisma, projectIds: readonly string[], at: Date, showSubcontractOf: (projectId: string) => boolean) {
  const ids = [...new Set(projectIds)];
  const config = await costConfig(prisma);
  const codes = await costCodes(prisma);
=======
/** Cấu hình chi phí và danh mục khoản mục dùng chung cho mọi dự án; gọi nhiều dự án thì nạp một lần rồi truyền vào (GL-8g). */
export async function costReportShared(prisma: PrismaService) {
  const [config, codes] = await Promise.all([costConfig(prisma), costCodes(prisma)]);
  return { config, codes };
}

export async function loadCostReport(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, at: Date, showSubcontract: boolean, shared?: Awaited<ReturnType<typeof costReportShared>>) {
  const { config, codes } = shared ?? (await costReportShared(prisma));
>>>>>>> viec-GL-8g
  const codeIdOf = new Map(codes.map((c) => [c.code.toUpperCase(), c.id]));
  const wbsAll = await scoped.wbsNode.findMany({ where: { projectId: { in: ids } }, select: { id: true, parentId: true, code: true, name: true, sortOrder: true, projectId: true } });

  // Dự toán theo phiên bản hiệu lực tại ngày xem.
  const budgetsAll = await scoped.costBudget.findMany({ where: { projectId: { in: ids }, status: 'DA_DUYET' }, select: { id: true, version: true, status: true, effectiveDate: true, projectId: true } });
  const budgetsOf = groupBy(budgetsAll, (b) => b.projectId);
  const budgetOf = new Map(ids.map((id) => [id, effectiveBudgetAt(budgetsOf.get(id) ?? [], at)]));
  const budgetIds = [...budgetOf.values()].flatMap((b) => (b ? [b.id] : []));
  const budgetLinesOf = groupBy(budgetIds.length ? await scoped.costBudgetLine.findMany({ where: { budgetId: { in: budgetIds } }, select: { wbsNodeId: true, costCodeId: true, amount: true, budgetId: true } }) : [], (l) => l.budgetId);

  // Thực tế: sổ chi phí đến ngày xem.
  const entriesOf = groupBy(await scoped.costEntry.findMany({ where: { projectId: { in: ids }, entryDate: { lte: at } }, select: { wbsNodeId: true, costCodeId: true, amount: true, source: true, sourceId: true, projectId: true } }), (e) => e.projectId);

  const orders = await orderCommitments(scoped, ids, at, config, codeIdOf);
  const subcontracts = await subcontractCommitments(scoped, ids, at, config, codeIdOf);
  const paidAll = await paidAmounts(scoped, ids, at, entriesOf);
  const wbsOf = groupBy(wbsAll, (n) => n.projectId);
  const codeRows = codes.map((c) => ({ id: c.id, parentId: c.parentId, code: c.code, name: c.name, sortOrder: c.sortOrder }));

  const out = new Map<string, { budget: Omit<(typeof budgetsAll)[number], 'projectId'> | null; report: ReturnType<typeof buildCostReport>; config: CostConfig; sumLedger: bigint }>();
  for (const projectId of ids) {
    const budget = budgetOf.get(projectId) ?? null;
    const budgetLines = budget ? (budgetLinesOf.get(budget.id) ?? []).map(({ wbsNodeId, costCodeId, amount }) => ({ wbsNodeId, costCodeId, amount })) : [];
    const entries = entriesOf.get(projectId) ?? [];
    const actual: CellAmount[] = entries.map((e) => ({ wbsNodeId: e.wbsNodeId, costCodeId: e.costCodeId, amount: e.amount, subcontract: e.source === 'THAU_PHU' }));
    const commitment = [...(orders.get(projectId) ?? []), ...(subcontracts.get(projectId) ?? [])];
    const wbs = (wbsOf.get(projectId) ?? []).map(({ id, parentId, code, name, sortOrder }) => ({ id, parentId, code, name, sortOrder }));
    const report = buildCostReport({
      budget: budgetLines, commitment, actual, paid: paidAll.get(projectId) ?? [], wbs, codes: codeRows,
      nearBp: config.nguongSapVuotPhanVan, overBp: config.nguongVuotPhanVan, showSubcontract: showSubcontractOf(projectId),
    });
    out.set(projectId, { budget: budget ? { id: budget.id, version: budget.version, status: budget.status, effectiveDate: budget.effectiveDate } : null, report, config, sumLedger: entries.reduce((s, e) => s + e.amount, 0n) });
  }
  return out;
}

async function orderCommitments(scoped: ScopedPrisma, projectIds: readonly string[], at: Date, config: CostConfig, codeIdOf: Map<string, string>): Promise<Map<string, CellAmount[]>> {
  const result = new Map<string, CellAmount[]>();
  const orders = await scoped.purchaseOrder.findMany({ where: { projectId: { in: [...projectIds] }, status: 'DA_DUYET', date: { lte: at } }, include: { lines: true } });
  const lines = orders.flatMap((o) => o.lines.map((l) => ({ ...l, projectId: o.projectId })));
  if (!lines.length) return result;
  const lineIds = lines.map((l) => l.id);
  const [receipts, invoiced, requisitionLines, materials] = await Promise.all([
    scoped.stockVoucherLine.findMany({ where: { purchaseOrderLineId: { in: lineIds }, voucher: { status: 'DA_GHI_SO', kind: 'PHIEU_NHAP', date: { lte: at } } }, select: { purchaseOrderLineId: true, quantity: true } }),
    scoped.supplierInvoiceLine.findMany({ where: { purchaseOrderLineId: { in: lineIds }, invoice: { status: 'DA_DUYET', date: { lte: at } } }, select: { purchaseOrderLineId: true, lineTotal: true } }),
    scoped.materialRequisitionLine.findMany({ where: { id: { in: lines.map((l) => l.requisitionLineId) } }, select: { id: true, wbsNodeId: true } }),
    scoped.material.findMany({ where: { id: { in: lines.map((l) => l.materialId) } }, select: { id: true, group: true } }),
  ]);
  const received = new Map<string, bigint>();
  for (const r of receipts) received.set(r.purchaseOrderLineId!, (received.get(r.purchaseOrderLineId!) ?? 0n) + scaled(r.quantity));
  const billed = new Map<string, bigint>();
  for (const r of invoiced) billed.set(r.purchaseOrderLineId, (billed.get(r.purchaseOrderLineId) ?? 0n) + r.lineTotal);
  const wbsOf = new Map(requisitionLines.map((l) => [l.id, l.wbsNodeId]));
  const groupOf = new Map(materials.map((m) => [m.id, m.group]));
  for (const l of lines) {
    let amount: bigint;
    if (l.directDelivery) amount = l.lineTotal - (billed.get(l.id) ?? 0n);
    else {
      const left = scaled(l.quantity) - (received.get(l.id) ?? 0n);
      amount = left > 0n ? lineAmount(left, l.unitCost) : 0n;
    }
    if (amount <= 0n) continue;
    const source = l.directDelivery ? 'HOA_DON_NCC' : 'KHO_XUAT';
    const group = groupOf.get(l.materialId);
    const code = (group && config.khoanMucTheoNhomVatTu[group.trim()]) || config.khoanMucTheoNguon[source];
    const costCodeId = codeIdOf.get(code.toUpperCase());
    if (!costCodeId) continue;
    const list = result.get(l.projectId) ?? [];
    list.push({ wbsNodeId: wbsOf.get(l.requisitionLineId) ?? null, costCodeId, amount });
    result.set(l.projectId, list);
  }
  return result;
}

async function subcontractCommitments(scoped: ScopedPrisma, projectIds: readonly string[], at: Date, config: CostConfig, codeIdOf: Map<string, string>): Promise<Map<string, CellAmount[]>> {
  const result = new Map<string, CellAmount[]>();
  const costCodeId = codeIdOf.get(config.khoanMucTheoNguon.THAU_PHU.toUpperCase());
  if (!costCodeId) return result;
  const contracts = await scoped.contract.findMany({ where: { projectId: { in: [...projectIds] }, direction: 'GIAO_THAU' } });
  if (!contracts.length) return result;
  const contractIds = contracts.map((c) => c.id);
  const [versionsAll, closedAll] = await Promise.all([
    scoped.contractVersion.findMany({ where: { contractId: { in: contractIds } } }),
    scoped.paymentPeriod.findMany({ where: { contractId: { in: contractIds }, status: 'DA_CHOT', toDate: { lte: at } }, include: { lines: { select: { boqLineKey: true, amount: true } } } }),
  ]);
  const versionsOf = groupBy(versionsAll, (v) => v.contractId);
  const closedOf = groupBy(closedAll, (p) => p.contractId);
  const versionOf = new Map(contracts.map((c) => [c.id, pickEffectiveVersion(versionsOf.get(c.id) ?? [], at)]));
  const versionIds = [...versionOf.values()].flatMap((v) => (v ? [v.id] : []));
  const boqOf = groupBy(versionIds.length ? await scoped.boqLine.findMany({ where: { versionId: { in: versionIds } }, select: { lineKey: true, amount: true, wbsNodeId: true, versionId: true } }) : [], (b) => b.versionId);
  for (const contract of contracts) {
    const version = versionOf.get(contract.id);
    if (!version) continue;
    const closed = closedOf.get(contract.id) ?? [];
    // Tổng hợp kỳ (phát sinh, điều chỉnh giá theo thay đổi hợp đồng) vẫn tính theo từng hợp đồng bằng hàm của M4, nhưng chỉ với
    // hợp đồng giao thầu đã có kỳ chốt đến ngày xem.
    const summaries = closed.length ? (await loadSummariesWithChanges(scoped, contract)).summaries : new Map();
    let closedTotal = 0n;
    const closedByLine = new Map<string, bigint>();
    for (const p of closed) {
      const s = summaries.get(p.id);
      closedTotal += s ? s.executed + s.variation + s.priceAdjustment : p.lines.reduce((t, l) => t + l.amount, 0n);
      for (const l of p.lines) closedByLine.set(l.boqLineKey, (closedByLine.get(l.boqLineKey) ?? 0n) + l.amount);
    }
    const remaining = version.value - closedTotal > 0n ? version.value - closedTotal : 0n;
    const out = result.get(contract.projectId) ?? [];
    let byLines = 0n;
    for (const b of boqOf.get(version.id) ?? []) {
      const left = b.amount - (closedByLine.get(b.lineKey) ?? 0n);
      if (left <= 0n) continue;
      byLines += left;
      out.push({ wbsNodeId: b.wbsNodeId, costCodeId, amount: left, subcontract: true });
    }
    if (remaining !== byLines) out.push({ wbsNodeId: null, costCodeId, amount: remaining - byLines, subcontract: true });
    result.set(contract.projectId, out);
  }
  return result;
}

type EntryRow = { wbsNodeId: string | null; costCodeId: string; amount: bigint; source: string; sourceId: string | null };

/** Chia phần đã trả của một chứng từ về các ô của nó theo tỷ trọng chi phí dương; phần lẻ dồn vào ô lớn nhất. */
function spread(rows: readonly EntryRow[], paidCost: bigint, subcontract: boolean): CellAmount[] {
  const cells = new Map<string, { wbsNodeId: string | null; costCodeId: string; amount: bigint }>();
  for (const r of rows) {
    const key = `${r.wbsNodeId ?? ''}|${r.costCodeId}`;
    const c = cells.get(key) ?? { wbsNodeId: r.wbsNodeId, costCodeId: r.costCodeId, amount: 0n };
    c.amount += r.amount;
    cells.set(key, c);
  }
  const positive = [...cells.values()].filter((c) => c.amount > 0n);
  if (!positive.length || paidCost <= 0n) return [];
  let largest = 0;
  positive.forEach((c, i) => (c.amount > positive[largest].amount ? (largest = i) : null));
  const shares = allocate(paidCost, positive.map((c) => c.amount), largest);
  return positive.map((c, i) => ({ wbsNodeId: c.wbsNodeId, costCodeId: c.costCodeId, amount: shares[i], subcontract }));
}

async function paidAmounts(scoped: ScopedPrisma, projectIds: readonly string[], at: Date, entriesOf: ReadonlyMap<string, readonly (EntryRow & { projectId: string })[]>): Promise<Map<string, CellAmount[]>> {
  const result = new Map<string, CellAmount[]>();
  const outOf = (projectId: string) => {
    let list = result.get(projectId);
    if (!list) result.set(projectId, (list = []));
    return list;
  };
  for (const projectId of projectIds) outOf(projectId).push(...(entriesOf.get(projectId) ?? []).filter((e) => e.source === 'NHAP_TAY').map((e) => ({ wbsNodeId: e.wbsNodeId, costCodeId: e.costCodeId, amount: e.amount })));
  // Chứng từ theo dự án: khóa `projectId|id` (một chứng từ chỉ thuộc một dự án; tách theo dự án để giữ đúng như khi xem từng dự án).
  const byDoc = (source: string) => {
    const docs = new Map<string, { projectId: string; id: string; rows: EntryRow[] }>();
    for (const projectId of projectIds) {
      for (const e of entriesOf.get(projectId) ?? []) {
        const id = e.source === source ? documentIdOf(e.sourceId) : null;
        if (!id) continue;
        const key = `${projectId}|${id}`;
        const doc = docs.get(key) ?? { projectId, id, rows: [] };
        doc.rows.push(e);
        docs.set(key, doc);
      }
    }
    return docs;
  };
  const invoiceDocs = byDoc('HOA_DON_NCC');
  if (invoiceDocs.size) {
    const ids = [...new Set([...invoiceDocs.values()].map((d) => d.id))];
    const [invoices, allocations] = await Promise.all([
      scoped.supplierInvoice.findMany({ where: { id: { in: ids } }, select: { id: true, totalAmount: true } }),
      scoped.supplierPaymentAllocation.findMany({ where: { invoiceId: { in: ids }, payment: { cancelledAt: null, date: { lte: at } } }, select: { invoiceId: true, amount: true } }),
    ]);
    const paid = new Map<string, bigint>();
    for (const a of allocations) paid.set(a.invoiceId, (paid.get(a.invoiceId) ?? 0n) + a.amount);
    for (const projectId of projectIds) {
      // Giữ thứ tự hóa đơn như trước (theo kết quả đọc hóa đơn).
      for (const inv of invoices) {
        const doc = invoiceDocs.get(`${projectId}|${inv.id}`);
        if (!doc) continue;
        const rows = doc.rows;
        outOf(projectId).push(...spread(rows, paidPortion(rows.reduce((s, r) => s + r.amount, 0n), paid.get(inv.id) ?? 0n, inv.totalAmount), false));
      }
    }
  }
  const periodDocs = byDoc('THAU_PHU');
  if (periodDocs.size) {
    const ids = [...new Set([...periodDocs.values()].map((d) => d.id))];
    const [periods, allocations] = await Promise.all([
      scoped.paymentPeriod.findMany({ where: { id: { in: ids } }, select: { id: true, acceptedAmount: true, proposedAmount: true } }),
      scoped.cashAllocation.findMany({
        where: { projectId: { in: [...projectIds] }, cashEntry: { direction: 'CHI', cancelledAt: null, date: { lte: at } }, OR: [{ paymentPeriodId: { in: ids } }, { invoice: { paymentPeriodId: { in: ids } } }] },
        select: { amount: true, projectId: true, paymentPeriodId: true, invoice: { select: { paymentPeriodId: true } } },
      }),
    ]);
    // Tiền chi chỉ tính khi phân bổ thuộc đúng dự án của dòng sổ (như khi xem từng dự án).
    const paid = new Map<string, bigint>();
    for (const a of allocations) {
      const periodId = a.paymentPeriodId ?? a.invoice?.paymentPeriodId;
      if (periodId) paid.set(`${a.projectId}|${periodId}`, (paid.get(`${a.projectId}|${periodId}`) ?? 0n) + a.amount);
    }
    for (const projectId of projectIds) {
      for (const p of periods) {
        const doc = periodDocs.get(`${projectId}|${p.id}`);
        if (!doc) continue;
        const rows = doc.rows;
        const cost = rows.reduce((s, r) => s + r.amount, 0n);
        outOf(projectId).push(...spread(rows, paidPortion(cost, paid.get(`${projectId}|${p.id}`) ?? 0n, p.acceptedAmount ?? p.proposedAmount ?? cost), true));
      }
    }
  }
  return result;
}

export interface CostReminder {
  loai: 'CHI_PHI';
  id: string;
  khoaId: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number };
}

const percentText = (bp: number | null) => (bp === null ? '' : `${(bp / 100).toFixed(2).replace('.', ',').replace(/,00$/, '')}%`);

/**
 * Mục nhắc loại CHI_PHI (docs/48 mục 4.6) cho người có CHI_PHI_XEM: mỗi ô hạng mục × khoản mục đang VANG hoặc DO tại ngày `at`
 * một mục. Mức DO dùng "quá hạn", VANG dùng mốc 0 ngày, để trung tâm nhắc hạn xếp đúng độ gấp; khóa gồm cả mức nên chỉ nhắc lại khi
 * mức đổi. Ô có phần thầu phụ mà người xem không được xem đơn giá giao thầu thì không có mức (không nhắc). Chỉ xét dự án có dự
 * toán đã duyệt.
 */
export async function costReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<CostReminder[]> {
  const scoped = prisma.forUser(me);
  const projects = (await scoped.costBudget.findMany({ where: { status: 'DA_DUYET', effectiveDate: { lte: at } }, select: { projectId: true }, distinct: ['projectId'] })).map((b) => b.projectId).filter((id) => can(me, 'CHI_PHI_XEM', id));
<<<<<<< HEAD
  const items: CostReminder[] = [];
  // GL-8g: báo cáo mọi dự án tính một lần (không truy vấn lặp theo dự án); mục ra giữ nguyên như khi tính từng dự án.
  const reports = projects.length ? await loadCostReports(prisma, scoped, projects, at, (projectId) => can(me, 'XEM_DON_GIA_GIAO_THAU', projectId)) : new Map<string, never>();
  for (const projectId of projects) {
    const { report } = reports.get(projectId)!;
=======
  // GL-8g (docs/48): cấu hình, danh mục khoản mục nạp một lần; các dự án tính song song có giới hạn, giữ thứ tự dự án như trước.
  const shared = await costReportShared(prisma);
  const perProject = await mapLimited(projects, reminderConcurrency.limit, async (projectId) => {
    const items: CostReminder[] = [];
    const { report } = await loadCostReport(prisma, scoped, projectId, at, can(me, 'XEM_DON_GIA_GIAO_THAU', projectId), shared);
>>>>>>> viec-GL-8g
    const wbsName = new Map(report.hangMuc.map((h) => [h.id, h.ma ? `${h.ma} ${h.ten}` : h.ten]));
    const codeName = new Map(report.khoanMuc.map((k) => [k.id, `${k.ma} ${k.ten}`]));
    for (const c of report.o) {
      if (!c.muc) continue;
      const where = `${wbsName.get(c.hangMucId) ?? 'Chung toàn dự án'} — ${codeName.get(c.khoanMucId) ?? 'khoản mục'}`;
      const detail = c.muc === 'DO' ? (c.tyLeThucHienPhanVan !== null && c.tyLeThucHienPhanVan >= 10_000 ? `đã vượt dự toán (thực hiện ${percentText(c.tyLeThucHienPhanVan)})` : `dự báo cuối vượt dự toán (thực hiện ${percentText(c.tyLeThucHienPhanVan)})`) : `sắp vượt dự toán (thực hiện ${percentText(c.tyLeThucHienPhanVan)})`;
      items.push({
        loai: 'CHI_PHI', id: projectId, khoaId: `${projectId}:${c.hangMucId ?? 'CHUNG'}:${c.khoanMucId}:${c.muc}`, duAnId: projectId, moTa: `Chi phí ${where} ${detail}`, hetHan: at,
        muc: c.muc === 'DO' ? { kind: 'QUA_HAN', daysLeft: 0 } : { kind: 'MOC', moc: 0, daysLeft: 0 },
      });
    }
    return items;
  });
  return perProject.flat();
}
