// M21-4 (docs/54 mục 3.3, 4.3, 4.10; kiểm thử M21 số 6, 7, 15): gom số hiệu quả kinh doanh của một dự án theo tháng.
// - Doanh thu phần 368 = sản lượng theo cơ sở doanh thu của cấu hình `sanLuong.coSoDoanhThu` (mặc định NGHIEM_THU), lấy đúng dữ kiện
//   của M21-3 (`loadContractFacts`) — không công thức mới. Phần 368 (hàm chia liên danh có sẵn) lấy trên ô tháng × hợp đồng như M21-3,
//   rồi tách thuế một lần cho ô đó (profit-calc.ts). Doanh thu theo hạng mục = doanh thu ô đó chia theo tỷ trọng giá trị dòng BOQ.
// - Chi phí = sổ chi phí M12 (`CostEntry`) có ngày trong tháng, theo khoản mục và hạng mục — đúng số của báo cáo M12, không sổ thứ hai.
//   Bút toán không có hạng mục (hoặc hạng mục không còn trong dự án) vào "Chung toàn dự án" để tổng các hạng mục bằng tổng dự án.
// - Tháng đã chốt (ProfitSnapshot DA_CHOT có số chụp) đọc từ bản chốt; số gốc đổi sau khi chốt không làm đổi bản chốt, chỉ bật cờ.
// - Mọi truy vấn qua client đã gắn lớp lọc phạm vi dự án.
import { pickEffectiveVersion, today } from '../contracts/versioning.js';
import { effectiveBudgetAt } from '../cost/cost-calc.js';
import { loadCostReport } from '../cost/cost-report-queries.js';
import type { Money } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { contractShare, loadContractFacts, type MainContract } from './output-actual-queries.js';
import { outputConfig, type RevenueBasis } from './output-config.js';
import { BASIS_MEASURE, emptyMonth, mergeCells, splitVat, spreadByWeights, type MonthFigures, type ProfitCell, type VatSetting } from './profit-calc.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

export async function mainContractsOfProject(scoped: ScopedPrisma, projectId: string): Promise<MainContract[]> {
  return scoped.contract.findMany({ where: { projectId, direction: 'NHAN_THAU' }, orderBy: { signedDate: 'asc' } });
}

/**
 * Cấu hình thuế của một hợp đồng nhận thầu. "Đơn giá đã gồm thuế" chưa khai thì theo cờ thuế của kỳ thanh toán M4 gần nhất (kỳ không
 * cộng thuế GTGT = đơn giá đã gồm thuế); chưa có kỳ nào thì coi là đã gồm thuế. Thuế suất không có mặc định.
 */
export async function vatSettingOf(scoped: ScopedPrisma, contractId: string): Promise<VatSetting & { coCauHinh: boolean; theoKyThanhToan: boolean }> {
  const row = await scoped.contractRevenueSetting.findUnique({ where: { contractId } });
  if (row && row.priceIncludesVat !== null) return { vatRateBp: row.vatRateBp, priceIncludesVat: row.priceIncludesVat, coCauHinh: true, theoKyThanhToan: false };
  const last = await scoped.paymentPeriod.findFirst({ where: { contractId, status: { not: 'HUY' } }, orderBy: { periodNo: 'desc' }, select: { applyVat: true } });
  return { vatRateBp: row?.vatRateBp ?? null, priceIncludesVat: last ? !last.applyVat : true, coCauHinh: Boolean(row), theoKyThanhToan: true };
}

/** Số tính trực tiếp từ phân hệ gốc của mọi tháng có dữ liệu đến ngày `toIso`. */
export async function liveMonths(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, toIso: string, basis: RevenueBasis): Promise<Map<string, MonthFigures>> {
  const months = new Map<string, MonthFigures>();
  const monthOf = (key: string) => {
    let m = months.get(key);
    if (!m) {
      m = emptyMonth(key);
      months.set(key, m);
    }
    return m;
  };
  const wbsIds = new Set((await scoped.wbsNode.findMany({ where: { projectId }, select: { id: true } })).map((n) => n.id));
  const wbsKey = (id: string | null) => (id && wbsIds.has(id) ? id : '');
  const measure = BASIS_MEASURE[basis];

  for (const contract of await mainContractsOfProject(scoped, projectId)) {
    const { share } = await contractShare(prisma, scoped, contract);
    const vat = await vatSettingOf(scoped, contract.id);
    const { facts } = await loadContractFacts(scoped, contract, null, day(toIso));
    const byMonth = new Map<string, { gross: Money; diary: Money; weights: Map<string, Money> }>();
    for (const f of facts) {
      const key = f.date.slice(0, 7);
      const row = byMonth.get(key) ?? { gross: 0n, diary: 0n, weights: new Map<string, Money>() };
      byMonth.set(key, row);
      if (f.measure === 'NHAT_KY') row.diary += f.amount;
      if (f.measure !== measure) continue;
      row.gross += f.amount;
      const wk = wbsKey(f.wbsNodeId);
      row.weights.set(wk, (row.weights.get(wk) ?? 0n) + f.amount);
    }
    for (const [key, row] of byMonth) {
      const m = monthOf(key);
      m.outputDiary += share(row.diary);
      const gross = share(row.gross);
      const { net, split } = splitVat(gross, vat);
      m.revenue += net;
      if (!split && gross !== 0n) m.vatNotSplit = true;
      for (const [wk, amount] of spreadByWeights(net, row.weights)) m.cells.push({ wbsNodeId: wk || null, costCodeId: null, amount });
    }
  }

  const entries = await scoped.costEntry.findMany({ where: { projectId, entryDate: { lte: day(toIso) } }, select: { entryDate: true, wbsNodeId: true, costCodeId: true, amount: true } });
  for (const e of entries) monthOf(iso(e.entryDate).slice(0, 7)).cells.push({ wbsNodeId: wbsKey(e.wbsNodeId) || null, costCodeId: e.costCodeId, amount: e.amount });
  for (const m of months.values()) m.cells = mergeCells(m.cells);
  return months;
}

export interface ClosedMonth {
  id: string;
  figures: MonthFigures;
  basis: string | null;
  lockedAt: Date | null;
  lockedById: string | null;
}

/** Bản chốt DA_CHOT có số chụp của dự án (dòng TQ-3 cũ không có số chụp thì bỏ qua — tính trực tiếp). */
export async function closedMonths(scoped: ScopedPrisma, projectId: string): Promise<Map<string, ClosedMonth>> {
  const rows = await scoped.profitSnapshot.findMany({ where: { projectId, status: 'DA_CHOT', revenueAmount: { not: null } }, include: { lines: true } });
  return new Map(rows.map((r) => {
    const key = iso(r.month).slice(0, 7);
    const cells: ProfitCell[] = r.lines.map((l) => ({ wbsNodeId: l.wbsNodeId, costCodeId: l.costCodeId, amount: l.amount }));
    return [key, { id: r.id, basis: r.revenueBasis, lockedAt: r.lockedAt, lockedById: r.lockedById, figures: { month: key, outputDiary: r.outputDiaryAmount ?? 0n, revenue: r.revenueAmount ?? 0n, vatNotSplit: r.vatNotSplit ?? false, cells } }];
  }));
}

/**
 * Dự báo cuối dự án (chỉ tham khảo, docs/54 mục 4.3): doanh thu dự kiến = giá trị phiên bản hợp đồng hiệu lực hôm nay + phát sinh đã
 * chấp thuận chưa vào phụ lục (M11), phần 368, tách thuế một lần mỗi hợp đồng; chi phí dự kiến hai cột: dự toán nội bộ đã duyệt hiện
 * hành (M12-5) và dự báo cuối của M12 (thực tế + cam kết, báo cáo M12-6).
 */
export async function forecastOf(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, showSubcontract: boolean) {
  const now = today();
  let revenue = 0n;
  let vatNotSplit = false;
  for (const contract of await mainContractsOfProject(scoped, projectId)) {
    const versions = await scoped.contractVersion.findMany({ where: { contractId: contract.id } });
    const version = pickEffectiveVersion(versions, now);
    const changes = await scoped.contractChange.findMany({ where: { contractId: contract.id, kind: 'PHAT_SINH', status: { in: ['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN'] } }, select: { approvedAmount: true } });
    const gross = (version?.value ?? 0n) + changes.reduce((s, c) => s + (c.approvedAmount ?? 0n), 0n);
    const { share } = await contractShare(prisma, scoped, contract);
    const own = share(gross);
    const { net, split } = splitVat(own, await vatSettingOf(scoped, contract.id));
    revenue += net;
    if (!split && own !== 0n) vatNotSplit = true;
  }
  const budgets = await scoped.costBudget.findMany({ where: { projectId, status: 'DA_DUYET' }, select: { id: true, version: true, status: true, effectiveDate: true } });
  const budget = effectiveBudgetAt(budgets, now);
  const budgetTotal = budget ? (await scoped.costBudgetLine.findMany({ where: { budgetId: budget.id }, select: { amount: true } })).reduce((s, l) => s + l.amount, 0n) : null;
  const { report } = await loadCostReport(prisma, scoped, projectId, now, showSubcontract);
  const m12Forecast = report.tongHop.duBaoCuoi;
  return {
    ngay: iso(now),
    doanhThuDuKien: revenue,
    chuaTachThue: vatNotSplit,
    theoDuToanNoiBo: { chiPhiDuKien: budgetTotal, laiDuKien: budgetTotal === null ? null : revenue - budgetTotal, phienBanDuToan: budget?.version ?? null },
    theoDuBaoM12: { chiPhiDuKien: m12Forecast, laiDuKien: m12Forecast === null ? null : revenue - m12Forecast },
    cachTinh: 'Doanh thu dự kiến = giá trị phiên bản hợp đồng hiệu lực hôm nay + phát sinh đã chấp thuận chưa vào phụ lục, phần của 368 (tách thuế như doanh thu tháng). Chi phí dự kiến: cột 1 theo dự toán nội bộ đã duyệt hiện hành; cột 2 theo dự báo cuối của báo cáo chi phí (thực tế + cam kết). Chỉ để tham khảo.',
  };
}
