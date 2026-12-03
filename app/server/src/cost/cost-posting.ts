// M12-6 (docs/48 mục 4.5, 10; kiểm thử 9, 10): sổ chi phí TỰ GOM từ các phân hệ đã có — không có công thức mới, mỗi số lấy đúng
// từ phân hệ gốc:
// - KHO_XUAT (M9): phiếu xuất đã ghi sổ của kho công trình → một bút toán theo dòng phiếu, số tiền = giá trị ghi sổ của dòng (giá
//   xuất của sổ kho), hạng mục lấy từ phiếu. Phiếu hoàn ghi âm, hạng mục của phiếu xuất gốc.
//   Phiếu xuất CẤP HỘ THẦU PHỤ (và phiếu hoàn của nó) KHÔNG ghi: giá trị vật tư này đã nằm trong giá trị thực hiện của thầu phụ
//   (rồi khấu trừ ở kỳ thanh toán, M9-4), ghi thêm sẽ tính chi phí hai lần.
//   Điều chuyển, kiểm kê, điều chỉnh không phải chi phí của dự án (vật tư vẫn trong kho) nên không ghi.
// - THAU_PHU (M4): kỳ thanh toán của hợp đồng GIAO_THAU khi DA_CHOT → một bút toán theo dòng kỳ (thành tiền kỳ này của dòng, trước
//   thuế, trước thu hồi tạm ứng, giữ lại và khấu trừ), hạng mục theo dòng BOQ; phát sinh và điều chỉnh giá của kỳ ghi dòng chung.
//   Hủy chốt → bút toán đảo.
// - HOA_DON_NCC (M9-4): hóa đơn nhà cung cấp ĐÃ DUYỆT TRẢ → bút toán theo dòng hóa đơn của dòng đơn mua GIAO THẲNG (không nhập kho),
//   số tiền = thành tiền trước thuế của dòng hóa đơn, hạng mục theo dòng đề xuất. Dòng có nhập kho không ghi (đã tính khi xuất).
//   Hủy hóa đơn đã duyệt → bút toán đảo.
// - CHAM_CONG, CA_MAY (M13-9, docs/49 mục 4.9): thẻ chấm công ĐÃ DUYỆT còn hiệu lực → bút toán nhân công theo dòng phân bổ, ca máy
//   theo dòng giờ máy của máy 368 (timesheet-cost.ts). Đính chính được duyệt → thẻ cũ hết hiệu lực nên phần đã ghi bị đảo.
// - KHO_XUAT của phiếu xuất cho MÁY THI CÔNG (M13-9): khoản mục theo cấu hình `khoanMucXuatChoMay` (mặc định MTC). Nếu đơn giá giờ máy
//   hiệu lực tại ngày phiếu của máy có cờ "đã gồm nhiên liệu" thì dòng xuất ĐÚNG LOẠI NHIÊN LIỆU của máy (không gắn lệnh sửa chữa)
//   không ghi tiền (bút toán 0 đồng không ghi vì sổ chỉ ghi phần chênh) — tiền nhiên liệu đã nằm trong đơn giá ca máy, ghi thêm sẽ
//   tính hai lần.
// - TRAM_TRON (M16-2, docs/51 mục M16.4): vé giao của trạm trộn ĐÃ NHẬN (DA_NHAN hoặc NHAN_THIEU) ở công trường, không giao cho thầu
//   phụ → một bút toán của dự án nhận, ngày = ngày nhận (giờ Việt Nam), tiền = khối lượng nhận × đơn giá chuyển nội bộ hiệu lực tại
//   ngày nhận, làm tròn MỘT lần mỗi vé, nửa lên đến đồng (`lineAmount` của module tiền), khoản mục theo cấu hình (mặc định VL), hạng
//   mục theo vé. Chưa có đơn giá thì chưa ghi (đặt đơn giá rồi dựng lại sổ để ghi bù). Vé giao cho thầu phụ không ghi (cấp hộ, khấu
//   trừ ở kỳ thầu phụ — supplied-deductions.ts). Nguyên liệu xuất từ kho trạm (kho công ty) không bao giờ vào sổ dự án.
// - BANG_LUONG (M19-6, docs/52 mục 4.8): kỳ lương ĐÃ CHỐT (hoặc đã chi) — phần phân bổ về dự án (PayrollCostSplit) của người KHÔNG có
//   công từ thẻ chấm công M13 trong tháng, gộp MỘT bút toán cho mỗi (kỳ, dự án), không ghi tên từng người. Chứng từ là cặp
//   `<mã kỳ>/<mã dự án>` (một kỳ lương sinh bút toán ở nhiều dự án). Hủy chốt → bút toán đảo (payroll-cost.ts).
//
// Cách ghi (một cách cho mọi nguồn, để "dựng lại sổ" trùng sổ đang có đến từng đồng): với mỗi chứng từ gốc, máy tính TẬP BÚT TOÁN
// LẼ RA PHẢI CÓ theo trạng thái hiện tại của chứng từ (rỗng nếu chứng từ chưa ghi sổ, chưa chốt, đã hủy chốt, đã hủy), so với số
// ròng đang có trên sổ theo từng khóa (nguồn, dòng gốc, hạng mục, khoản mục), rồi chỉ GHI THÊM phần chênh (sổ chỉ thêm, không sửa).
// Phần chênh âm là bút toán đảo. Gọi trong cùng giao dịch với sự kiện gốc.
// - Mã nguồn (`sourceId`) dạng `<mã chứng từ>/<mã dòng>` (phát sinh, điều chỉnh giá của kỳ: `<mã kỳ>/PHAT_SINH`, `<mã kỳ>/DIEU_CHINH_GIA`).
// - Khoản mục: dòng đã có trên sổ giữ khoản mục lúc ghi (đổi cấu hình không làm lệch sổ cũ); dòng mới theo cấu hình hiện hành.
// - Ngày: bút toán đưa sổ tới số lẽ ra phải có mang ngày của chứng từ (ngày phiếu, ngày cuối kỳ, ngày hóa đơn); bút toán đảo mang ngày
//   hôm nay (không sửa lùi số liệu của các ngày đã qua), không trước ngày của bút toán gốc.
// - Tiền là số nguyên đồng; ở đây chỉ có cộng trừ, không có phép chia, không làm tròn.
import { today } from '../contracts/versioning.js';
import { loadSummariesWithChanges } from '../payments/payment-summary-queries.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { machineRateAt } from '../machines/machine-calc.js';
import { transferPriceAt } from '../mixing/mixing-calc.js';
import { lineAmount } from '../money/money.js';
import { luongConfig } from '../payroll/payroll-config.js';
import { AUTO_COST_SOURCES, costConfigOf, COST_SETTING_KEY, type CostConfig } from './cost-calc.js';
import { timesheetEntries, type MissingRate } from './timesheet-cost.js';

/** Client dùng trong giao dịch của sự kiện gốc (client đã lọc phạm vi của người thao tác) hoặc client hệ thống. */
type Db = ScopedPrisma | PrismaService;
export type AutoSource = (typeof AUTO_COST_SOURCES)[number];
/** Thẻ chấm công là một chứng từ sinh hai nguồn: phần nhân công (THE_CHAM_CONG_NC) và phần ca máy (THE_CHAM_CONG_MAY). */
/** M19-6: BANG_LUONG có mã chứng từ ghép `<mã kỳ lương>/<mã dự án>`. */
export type CostDocKind = 'PHIEU_KHO' | 'KY_THAU_PHU' | 'HOA_DON_NCC' | 'THE_CHAM_CONG_NC' | 'THE_CHAM_CONG_MAY' | 'VE_GIAO' | 'BANG_LUONG';

export interface ExpectedEntry {
  source: AutoSource;
  sourceId: string;
  entryDate: Date;
  wbsNodeId: string | null;
  /** Mã khoản mục theo cấu hình hiện hành (chỉ dùng khi dòng chưa có trên sổ). */
  costCode: string;
  amount: bigint;
  reference: string;
  description: string;
  /** M21-5 (docs/54 mục 3.4, 10): dòng BOQ của dòng chứng từ nguồn — chỉ KHO_XUAT, CHAM_CONG, CA_MAY ghi. */
  boqLineKey?: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCE_OF: Record<CostDocKind, AutoSource> = { PHIEU_KHO: 'KHO_XUAT', KY_THAU_PHU: 'THAU_PHU', HOA_DON_NCC: 'HOA_DON_NCC', THE_CHAM_CONG_NC: 'CHAM_CONG', THE_CHAM_CONG_MAY: 'CA_MAY', VE_GIAO: 'TRAM_TRON', BANG_LUONG: 'BANG_LUONG' };
const KIND_OF: Record<AutoSource, CostDocKind> = { KHO_XUAT: 'PHIEU_KHO', THAU_PHU: 'KY_THAU_PHU', HOA_DON_NCC: 'HOA_DON_NCC', CHAM_CONG: 'THE_CHAM_CONG_NC', CA_MAY: 'THE_CHAM_CONG_MAY', TRAM_TRON: 'VE_GIAO', BANG_LUONG: 'BANG_LUONG' };

async function loadConfig(db: Db): Promise<CostConfig> {
  const setting = await (db as PrismaService).appSetting.findUnique({ where: { key: COST_SETTING_KEY } });
  return costConfigOf(setting?.value);
}

/** Khoản mục theo nhóm vật tư nếu cấu hình có ánh xạ, không thì khoản mục mặc định của nguồn. */
function materialCode(config: CostConfig, source: 'KHO_XUAT' | 'HOA_DON_NCC', group: string | null | undefined): string {
  return (group && config.khoanMucTheoNhomVatTu[group.trim()]) || config.khoanMucTheoNguon[source];
}

async function materialInfo(db: Db, ids: readonly string[]) {
  const rows = ids.length ? await (db as PrismaService).material.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, group: true } }) : [];
  return new Map(rows.map((m) => [m.id, m]));
}

// ---------------------------------------------------------------- Bút toán lẽ ra phải có của từng chứng từ

/** Phiếu kho: phiếu xuất (không cấp hộ thầu phụ) và phiếu hoàn của nó, đã ghi sổ, của kho công trình. */
async function stockVoucherEntries(db: Db, config: CostConfig, voucherId: string): Promise<{ projectId: string | null; entries: ExpectedEntry[] }> {
  const p = db as PrismaService;
  const voucher = await p.stockVoucher.findUnique({ where: { id: voucherId }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
  if (!voucher) return { projectId: null, entries: [] };
  if (!voucher.projectId || voucher.status !== 'DA_GHI_SO' || (voucher.kind !== 'PHIEU_XUAT' && voucher.kind !== 'PHIEU_HOAN')) return { projectId: voucher.projectId, entries: [] };
  const issue = voucher.kind === 'PHIEU_XUAT' ? voucher : voucher.sourceVoucherId ? await p.stockVoucher.findUnique({ where: { id: voucher.sourceVoucherId } }) : null;
  // Cấp hộ thầu phụ: không ghi (đã nằm trong giá trị thực hiện của thầu phụ — xem đầu tệp).
  if (!issue || issue.kind !== 'PHIEU_XUAT' || issue.issueTarget === 'THAU_PHU') return { projectId: voucher.projectId, entries: [] };
  const materials = await materialInfo(db, voucher.lines.map((l) => l.materialId));
  const sign = voucher.kind === 'PHIEU_HOAN' ? -1n : 1n;
  // M21-5: dòng BOQ của dòng phiếu; dòng phiếu hoàn không ghi thì lấy của dòng xuất gốc.
  const sourceLineIds = voucher.lines.filter((l) => !l.boqLineKey && l.sourceLineId).map((l) => l.sourceLineId!);
  const sourceBoq = new Map(sourceLineIds.length ? (await p.stockVoucherLine.findMany({ where: { id: { in: sourceLineIds } }, select: { id: true, boqLineKey: true } })).map((l) => [l.id, l.boqLineKey]) : []);
  // M13-9: phiếu xuất cho máy thi công — khoản mục theo cấu hình; máy có đơn giá "đã gồm nhiên liệu" thì dòng nhiên liệu không ghi tiền.
  const forMachine = issue.issueTarget === 'MAY_THI_CONG';
  let fuelIncludedMaterial: string | null = null;
  if (forMachine && issue.machineId) {
    const machine = await p.machine.findUnique({ where: { id: issue.machineId }, select: { fuelMaterialId: true, rates: true } });
    const rate = machine ? machineRateAt(machine.rates, issue.date) : null;
    if (machine?.fuelMaterialId && rate?.includesFuel) fuelIncludedMaterial = machine.fuelMaterialId;
  }
  const entries = voucher.lines
    .filter((l) => l.value !== null && l.value !== 0n)
    .filter((l) => !(fuelIncludedMaterial && l.materialId === fuelIncludedMaterial && !l.workOrderId))
    .map((l): ExpectedEntry => {
      const m = materials.get(l.materialId);
      return {
        source: 'KHO_XUAT', sourceId: `${voucher.id}/${l.id}`, entryDate: voucher.date, wbsNodeId: issue.wbsNodeId, costCode: forMachine ? config.khoanMucXuatChoMay : materialCode(config, 'KHO_XUAT', m?.group), amount: sign * l.value!,
        boqLineKey: l.boqLineKey ?? (l.sourceLineId ? sourceBoq.get(l.sourceLineId) ?? null : null),
        reference: voucher.number, description: `${voucher.kind === 'PHIEU_HOAN' ? 'Hoàn kho' : 'Xuất kho'} ${voucher.number}: ${m?.name ?? 'vật tư'}`.slice(0, 500),
      };
    });
  return { projectId: voucher.projectId, entries };
}

/** Kỳ thanh toán của hợp đồng giao thầu đã chốt: theo dòng kỳ; phát sinh, điều chỉnh giá của kỳ là dòng chung. */
async function subcontractPeriodEntries(db: Db, config: CostConfig, periodId: string): Promise<{ projectId: string | null; entries: ExpectedEntry[] }> {
  const p = db as PrismaService;
  const period = await p.paymentPeriod.findUnique({ where: { id: periodId }, include: { lines: { orderBy: { sortOrder: 'asc' } }, contract: true } });
  if (!period) return { projectId: null, entries: [] };
  if (period.contract.direction !== 'GIAO_THAU' || period.status !== 'DA_CHOT') return { projectId: period.projectId, entries: [] };
  const keys = period.lines.map((l) => l.boqLineKey);
  const boq = keys.length ? await p.boqLine.findMany({ where: { contractId: period.contractId, lineKey: { in: keys } }, select: { lineKey: true, versionId: true, wbsNodeId: true, description: true } }) : [];
  // Dòng BOQ của phiên bản áp dụng cho kỳ; không có thì lấy dòng cùng khóa ở phiên bản khác.
  const lineOf = (key: string) => boq.find((b) => b.lineKey === key && b.versionId === period.contractVersionId) ?? boq.find((b) => b.lineKey === key) ?? null;
  const reference = `Kỳ ${period.periodNo} HĐ ${period.contract.number}`;
  const code = config.khoanMucTheoNguon.THAU_PHU;
  const entries: ExpectedEntry[] = period.lines
    .filter((l) => l.amount !== 0n)
    .map((l) => {
      const b = lineOf(l.boqLineKey);
      return { source: 'THAU_PHU', sourceId: `${period.id}/${l.id}`, entryDate: period.toDate, wbsNodeId: b?.wbsNodeId ?? null, costCode: code, amount: l.amount, reference, description: `Thầu phụ ${reference}: ${b?.description ?? 'dòng BOQ'}`.slice(0, 500) };
    });
  // Phát sinh và điều chỉnh giá: lấy đúng số của tổng hợp kỳ M4 (gồm phần theo thay đổi hợp đồng M11 đã chụp).
  const summary = (await loadSummariesWithChanges(db as ScopedPrisma, period.contract)).summaries.get(period.id);
  if (summary?.variation) entries.push({ source: 'THAU_PHU', sourceId: `${period.id}/PHAT_SINH`, entryDate: period.toDate, wbsNodeId: null, costCode: code, amount: summary.variation, reference, description: `Thầu phụ ${reference}: phát sinh` });
  if (summary?.priceAdjustment) entries.push({ source: 'THAU_PHU', sourceId: `${period.id}/DIEU_CHINH_GIA`, entryDate: period.toDate, wbsNodeId: null, costCode: code, amount: summary.priceAdjustment, reference, description: `Thầu phụ ${reference}: điều chỉnh giá` });
  return { projectId: period.projectId, entries };
}

/** Hóa đơn nhà cung cấp đã duyệt trả: chỉ dòng của dòng đơn mua giao thẳng. */
async function supplierInvoiceEntries(db: Db, config: CostConfig, invoiceId: string): Promise<{ projectId: string | null; entries: ExpectedEntry[] }> {
  const p = db as PrismaService;
  const invoice = await p.supplierInvoice.findUnique({ where: { id: invoiceId }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
  if (!invoice) return { projectId: null, entries: [] };
  if (invoice.status !== 'DA_DUYET') return { projectId: invoice.projectId, entries: [] };
  const orderLines = new Map((await p.purchaseOrderLine.findMany({ where: { id: { in: invoice.lines.map((l) => l.purchaseOrderLineId) } }, select: { id: true, directDelivery: true, requisitionLineId: true } })).map((l) => [l.id, l]));
  const direct = invoice.lines.filter((l) => orderLines.get(l.purchaseOrderLineId)?.directDelivery && l.lineTotal !== 0n);
  if (!direct.length) return { projectId: invoice.projectId, entries: [] };
  const requisitionLines = new Map((await p.materialRequisitionLine.findMany({ where: { id: { in: direct.map((l) => orderLines.get(l.purchaseOrderLineId)!.requisitionLineId) } }, select: { id: true, wbsNodeId: true } })).map((l) => [l.id, l]));
  const materials = await materialInfo(db, direct.map((l) => l.materialId));
  const reference = `HĐ ${invoice.series} ${invoice.number}`;
  return {
    projectId: invoice.projectId,
    entries: direct.map((l) => {
      const m = materials.get(l.materialId);
      return {
        source: 'HOA_DON_NCC', sourceId: `${invoice.id}/${l.id}`, entryDate: invoice.date, wbsNodeId: requisitionLines.get(orderLines.get(l.purchaseOrderLineId)!.requisitionLineId)?.wbsNodeId ?? null,
        costCode: materialCode(config, 'HOA_DON_NCC', m?.group), amount: l.lineTotal, reference, description: `Hóa đơn ${reference} (giao thẳng): ${m?.name ?? 'vật tư'}`.slice(0, 500),
      };
    }),
  };
}

/** M16-2: vé giao của trạm trộn đã nhận ở công trường (không giao thầu phụ) — một bút toán mỗi vé. */
async function deliveryTicketEntries(db: Db, config: CostConfig, ticketId: string): Promise<{ projectId: string | null; entries: ExpectedEntry[] }> {
  const p = db as PrismaService;
  const t = await p.deliveryTicket.findUnique({ where: { id: ticketId }, include: { plant: { select: { code: true } } } });
  if (!t) return { projectId: null, entries: [] };
  if ((t.status !== 'DA_NHAN' && t.status !== 'NHAN_THIEU') || t.subcontractId || !t.receivedDay || !t.receivedQuantity) return { projectId: t.projectId, entries: [] };
  const price = transferPriceAt(await p.mixTransferPrice.findMany({ where: { plantId: t.plantId, designCode: t.designCode } }), t.receivedDay);
  if (!price) return { projectId: t.projectId, entries: [] };
  const received = BigInt(t.receivedQuantity.toFixed(4).replace('.', ''));
  const amount = lineAmount(received, price.unitPrice); // làm tròn một lần mỗi vé, nửa lên đến đồng
  if (amount === 0n) return { projectId: t.projectId, entries: [] };
  return {
    projectId: t.projectId,
    entries: [{
      source: 'TRAM_TRON', sourceId: `${t.id}/VE`, entryDate: t.receivedDay, wbsNodeId: t.wbsNodeId, costCode: config.khoanMucTheoNguon.TRAM_TRON, amount,
      reference: `Vé ${t.number}`, description: `Vé giao trạm ${t.plant.code} số ${t.number}: cấp phối ${t.designCode}, nhận ${t.receivedQuantity.toFixed(4)} ${t.unit === 'M3' ? 'm3' : 'tấn'}`.slice(0, 500),
    }],
  };
}

/**
 * M19-6 (docs/52 mục 4.8): lương gián tiếp của một kỳ lương ở một dự án. `docId` = `<mã kỳ>/<mã dự án>`. Kỳ chưa chốt (hoặc đã hủy chốt)
 * hoặc cấu hình `luong.ghiChiPhi` = KHONG_GHI → không có bút toán. Người có công từ thẻ M13 trong tháng không ghi (tránh tính hai lần).
 * Tiền là tổng các phần phân bổ đã làm tròn lúc chốt (số nguyên đồng) — ở đây chỉ cộng.
 */
async function payrollCostEntries(db: Db, config: CostConfig, docId: string): Promise<{ projectId: string | null; entries: ExpectedEntry[] }> {
  const [periodId, projectId] = docId.split('/');
  if (!periodId || !projectId || !UUID.test(periodId) || !UUID.test(projectId)) return { projectId: null, entries: [] };
  const p = db as PrismaService;
  const period = await p.payrollPeriod.findUnique({ where: { id: periodId }, select: { id: true, month: true, status: true, scopeKey: true } });
  if (!period) return { projectId, entries: [] };
  const mode = (await luongConfig(p)).ghiChiPhi;
  if (mode === 'KHONG_GHI' || (period.status !== 'DA_CHOT' && period.status !== 'DA_CHI')) return { projectId, entries: [] };
  const splits = await p.payrollCostSplit.findMany({ where: { periodId, projectId, timesheetWork: false }, select: { amount: true, employeeId: true } });
  const amount = splits.reduce((sum, x) => sum + x.amount, 0n);
  if (amount === 0n) return { projectId, entries: [] };
  const monthText = `${period.month.toISOString().slice(5, 7)}/${period.month.toISOString().slice(0, 4)}`;
  const last = new Date(Date.UTC(period.month.getUTCFullYear(), period.month.getUTCMonth() + 1, 0));
  const people = new Set(splits.map((x) => x.employeeId)).size;
  return {
    projectId,
    entries: [{
      source: 'BANG_LUONG', sourceId: `${periodId}/${projectId}/LUONG`, entryDate: last, wbsNodeId: null, costCode: config.khoanMucTheoNguon.BANG_LUONG, amount,
      reference: `Bảng lương ${monthText}`, description: `Lương gián tiếp tháng ${monthText} phân bổ theo điều động (${people} người, gộp — không ghi tên từng người)`,
    }],
  };
}

export async function expectedForDocument(db: Db, config: CostConfig, kind: CostDocKind, docId: string): Promise<{ projectId: string | null; entries: ExpectedEntry[]; missing?: MissingRate[] }> {
  if (kind === 'PHIEU_KHO') return stockVoucherEntries(db, config, docId);
  if (kind === 'THE_CHAM_CONG_NC') return timesheetEntries(db, config, docId, 'CHAM_CONG');
  if (kind === 'THE_CHAM_CONG_MAY') return timesheetEntries(db, config, docId, 'CA_MAY');
  if (kind === 'KY_THAU_PHU') return subcontractPeriodEntries(db, config, docId);
  if (kind === 'VE_GIAO') return deliveryTicketEntries(db, config, docId);
  if (kind === 'BANG_LUONG') return payrollCostEntries(db, config, docId);
  return supplierInvoiceEntries(db, config, docId);
}

/** Mọi chứng từ gốc của dự án có thể sinh bút toán tự gom (kể cả chứng từ hiện không sinh gì — để đảo phần đã ghi nếu có). */
async function documentsOfProject(db: Db, projectId: string): Promise<{ kind: CostDocKind; id: string }[]> {
  const p = db as PrismaService;
  const [vouchers, periods, invoices, sheets, tickets, payrolls, ledger] = await Promise.all([
    p.stockVoucher.findMany({ where: { projectId, status: 'DA_GHI_SO', kind: { in: ['PHIEU_XUAT', 'PHIEU_HOAN'] } }, select: { id: true } }),
    p.paymentPeriod.findMany({ where: { projectId, status: 'DA_CHOT', contract: { direction: 'GIAO_THAU' } }, select: { id: true } }),
    p.supplierInvoice.findMany({ where: { projectId, status: 'DA_DUYET' }, select: { id: true } }),
    p.timesheet.findMany({ where: { projectId, status: 'DA_DUYET', supersededAt: null }, select: { id: true } }),
    p.deliveryTicket.findMany({ where: { projectId, status: { in: ['DA_NHAN', 'NHAN_THIEU'] }, subcontractId: null }, select: { id: true } }),
    p.payrollCostSplit.findMany({ where: { projectId, period: { status: { in: ['DA_CHOT', 'DA_CHI'] } } }, select: { periodId: true }, distinct: ['periodId'] }),
    p.costEntry.findMany({ where: { projectId, source: { in: [...AUTO_COST_SOURCES] } }, select: { source: true, sourceId: true }, distinct: ['source', 'sourceId'] }),
  ]);
  const kindOf = KIND_OF;
  const docs = new Map<string, { kind: CostDocKind; id: string }>();
  const add = (kind: CostDocKind, id: string) => docs.set(`${kind}|${id}`, { kind, id });
  vouchers.forEach((v) => add('PHIEU_KHO', v.id));
  periods.forEach((v) => add('KY_THAU_PHU', v.id));
  invoices.forEach((v) => add('HOA_DON_NCC', v.id));
  tickets.forEach((v) => add('VE_GIAO', v.id));
  payrolls.forEach((v) => add('BANG_LUONG', `${v.periodId}/${projectId}`));
  sheets.forEach((v) => {
    add('THE_CHAM_CONG_NC', v.id);
    add('THE_CHAM_CONG_MAY', v.id);
  });
  for (const e of ledger) {
    const id = documentIdOf(e.sourceId);
    if (id) add(kindOf[e.source as AutoSource], e.source === 'BANG_LUONG' ? `${id}/${projectId}` : id);
  }
  return [...docs.values()];
}

// ---------------------------------------------------------------- So với sổ và ghi phần chênh

interface LedgerGroup {
  source: AutoSource;
  sourceId: string;
  wbsNodeId: string | null;
  costCodeId: string;
  amount: bigint;
  lastDate: Date;
}

export interface CostDifference {
  source: AutoSource;
  sourceId: string;
  wbsNodeId: string | null;
  costCodeId: string;
  /** M21-5: dòng BOQ ghi kèm bút toán (bút toán đảo lấy của bút toán gốc). */
  boqLineKey: string | null;
  /** Số ròng đang có trên sổ. */
  onLedger: bigint;
  /** Số ròng lẽ ra phải có theo chứng từ gốc. */
  expected: bigint;
  entryDate: Date;
  reference: string;
  description: string;
}

const groupKey = (sourceId: string, wbsNodeId: string | null, costCodeId: string) => `${sourceId}|${wbsNodeId ?? ''}|${costCodeId}`;

/**
 * So bút toán lẽ ra phải có với số ròng trên sổ của các chứng từ, theo khóa (dòng gốc, hạng mục, khoản mục). Trả các khóa lệch.
 * `expected` của một chứng từ có thể rỗng (chứng từ không còn sinh chi phí) — khi đó toàn bộ phần đang có là chênh lệch (cần đảo).
 */
async function differences(db: Db, docs: readonly { kind: CostDocKind; id: string; projectId: string | null; entries: ExpectedEntry[] }[]): Promise<{ diffs: CostDifference[]; missingCodes: string[] }> {
  const p = db as PrismaService;
  if (!docs.length) return { diffs: [], missingCodes: [] };
  const codes = await p.costCode.findMany({ select: { id: true, code: true } });
  const codeId = new Map(codes.map((c) => [c.code.toUpperCase(), c.id]));
  const rows = await p.costEntry.findMany({
    where: { OR: docs.map((d) => ({ source: SOURCE_OF[d.kind], sourceId: { startsWith: `${d.id}/` } })) },
    select: { source: true, sourceId: true, wbsNodeId: true, costCodeId: true, amount: true, entryDate: true },
  });
  const ledger = new Map<string, LedgerGroup>();
  for (const r of rows) {
    const key = `${r.source}|${groupKey(r.sourceId!, r.wbsNodeId, r.costCodeId)}`;
    const g = ledger.get(key) ?? { source: r.source as AutoSource, sourceId: r.sourceId!, wbsNodeId: r.wbsNodeId, costCodeId: r.costCodeId, amount: 0n, lastDate: r.entryDate };
    g.amount += r.amount;
    if (r.entryDate > g.lastDate) g.lastDate = r.entryDate;
    ledger.set(key, g);
  }
  // Khoản mục của một dòng gốc đã ghi (số ròng khác 0) — dòng lẽ ra phải có giữ khoản mục đó.
  const recordedCode = new Map<string, string>();
  for (const g of ledger.values()) if (g.amount !== 0n) recordedCode.set(`${g.source}|${g.sourceId}|${g.wbsNodeId ?? ''}`, g.costCodeId);
  const missing = new Set<string>();
  const wanted = new Map<string, { e: ExpectedEntry; costCodeId: string; amount: bigint }>();
  for (const d of docs) {
    for (const e of d.entries) {
      const costCodeId = recordedCode.get(`${e.source}|${e.sourceId}|${e.wbsNodeId ?? ''}`) ?? codeId.get(e.costCode.toUpperCase());
      if (!costCodeId) {
        missing.add(e.costCode);
        continue;
      }
      const key = `${e.source}|${groupKey(e.sourceId, e.wbsNodeId, costCodeId)}`;
      const w = wanted.get(key);
      if (w) w.amount += e.amount;
      else wanted.set(key, { e, costCodeId, amount: e.amount });
    }
  }
  const diffs: CostDifference[] = [];
  const now = today();
  for (const [key, w] of wanted) {
    const onLedger = ledger.get(key)?.amount ?? 0n;
    if (onLedger !== w.amount) diffs.push({ source: w.e.source, sourceId: w.e.sourceId, wbsNodeId: w.e.wbsNodeId, costCodeId: w.costCodeId, boqLineKey: w.e.boqLineKey ?? null, onLedger, expected: w.amount, entryDate: w.e.entryDate, reference: w.e.reference, description: w.e.description });
  }
  for (const [key, g] of ledger) {
    if (wanted.has(key) || g.amount === 0n) continue;
    // Phần đang có mà chứng từ không còn sinh: đảo, ngày hôm nay (không trước ngày bút toán gốc). Chứng từ, mô tả lấy lúc ghi.
    diffs.push({ source: g.source, sourceId: g.sourceId, wbsNodeId: g.wbsNodeId, costCodeId: g.costCodeId, boqLineKey: null, onLedger: g.amount, expected: 0n, entryDate: now > g.lastDate ? now : g.lastDate, reference: '', description: '' });
  }
  return { diffs, missingCodes: [...missing] };
}

/** Ghi phần chênh của các khóa lệch (sổ chỉ thêm). Bút toán đảo lấy chứng từ, mô tả của bút toán gốc. */
async function writeDifferences(db: Db, projectId: string, diffs: readonly CostDifference[], userId: string | null): Promise<number> {
  const p = db as PrismaService;
  let written = 0;
  for (const d of diffs) {
    let reference = d.reference;
    let description = d.description;
    let boqLineKey = d.boqLineKey;
    if (d.expected === 0n) {
      const original = await p.costEntry.findFirst({ where: { source: d.source, sourceId: d.sourceId, wbsNodeId: d.wbsNodeId, costCodeId: d.costCodeId, amount: { gt: 0n } }, orderBy: { createdAt: 'asc' } })
        ?? (await p.costEntry.findFirst({ where: { source: d.source, sourceId: d.sourceId }, orderBy: { createdAt: 'asc' } }));
      reference = original?.reference ?? '';
      boqLineKey = original?.boqLineKey ?? null;
      description = `Đảo: ${original?.description ?? 'bút toán tự gom'} (chứng từ gốc không còn sinh chi phí — hủy chốt, hủy hoặc chưa ghi sổ)`.slice(0, 500);
    } else if (d.onLedger !== 0n) {
      description = `Ghi bù theo chứng từ gốc: ${d.description}`.slice(0, 500);
    }
    await p.costEntry.create({
      data: { projectId, entryDate: d.entryDate, wbsNodeId: d.wbsNodeId, costCodeId: d.costCodeId, amount: d.expected - d.onLedger, source: d.source, sourceId: d.sourceId, reference: reference || null, description, createdById: userId, boqLineKey },
    });
    written += 1;
  }
  return written;
}

/**
 * Đồng bộ sổ chi phí với MỘT chứng từ gốc — gọi trong cùng giao dịch với sự kiện gốc (ghi sổ phiếu kho, chốt, hủy chốt kỳ thầu
 * phụ, duyệt trả, hủy hóa đơn nhà cung cấp). Chứng từ không sinh chi phí và chưa có gì trên sổ thì không làm gì.
 */
export async function syncCostDocument(db: Db, kind: CostDocKind, docId: string, userId: string | null): Promise<number> {
  const config = await loadConfig(db);
  const doc = await expectedForDocument(db, config, kind, docId);
  if (!doc.projectId) return 0;
  const { diffs, missingCodes } = await differences(db, [{ kind, id: docId, ...doc }]);
  // Khoản mục trong cấu hình đã bị xóa (cấu hình chặn việc này, nhưng dữ liệu cũ có thể còn): không chặn sự kiện gốc, dựng lại sổ sẽ báo.
  void missingCodes;
  return writeDifferences(db, doc.projectId, diffs, userId);
}

/**
 * Dựng lại sổ tự gom của một dự án từ chứng từ gốc (docs/48 mục 4.5, kiểm thử 10): so từng khóa với sổ đang có. `write` = true thì
 * ghi bù phần chênh (ví dụ chứng từ ghi sổ trước khi có M12-6), vẫn chỉ thêm bút toán.
 */
export async function rebuildProjectLedger(db: Db, projectId: string, write: boolean, userId: string | null) {
  const config = await loadConfig(db);
  const docs = await documentsOfProject(db, projectId);
  const expected = [];
  for (const d of docs) {
    const r = await expectedForDocument(db, config, d.kind, d.id);
    if (r.projectId && r.projectId !== projectId) continue;
    expected.push({ ...d, projectId, entries: r.entries });
  }
  const { diffs, missingCodes } = await differences(db, expected);
  const written = write && diffs.length ? await writeDifferences(db, projectId, diffs, userId) : 0;
  const p = db as PrismaService;
  const auto = await p.costEntry.aggregate({ where: { projectId, source: { in: [...AUTO_COST_SOURCES] } }, _sum: { amount: true }, _count: { _all: true } });
  const rebuiltTotal = expected.reduce((s, d) => s + d.entries.reduce((t, e) => t + e.amount, 0n), 0n);
  // M21-5 (docs/54 mục 10): kiểm cột dòng BOQ — bút toán trên sổ mang dòng BOQ khác với dòng chứng từ gốc (sổ chỉ thêm nên chỉ báo;
  // dữ liệu cũ đã được điền ở migration M21-5).
  const boqOf = new Map<string, string | null>();
  for (const d of expected) for (const e of d.entries) if (e.boqLineKey !== undefined) boqOf.set(`${e.source}|${e.sourceId}`, e.boqLineKey ?? null);
  const keyed = boqOf.size ? await p.costEntry.findMany({ where: { projectId, source: { in: ['KHO_XUAT', 'CHAM_CONG', 'CA_MAY'] } }, select: { source: true, sourceId: true, boqLineKey: true } }) : [];
  const boqLineKeyMismatch = keyed.filter((r) => boqOf.has(`${r.source}|${r.sourceId}`) && boqOf.get(`${r.source}|${r.sourceId}`) !== r.boqLineKey).length;
  return { diffs, missingCodes, written, ledgerTotal: auto._sum.amount ?? 0n, ledgerCount: auto._count._all, rebuiltTotal, documents: expected.length, boqLineKeyMismatch };
}

/** Tách mã chứng từ từ mã nguồn của bút toán tự gom; mã không đúng dạng (dữ liệu cũ, nhập tay) thì null. */
export function documentIdOf(sourceId: string | null): string | null {
  const id = sourceId ? sourceId.split('/')[0] : '';
  return UUID.test(id) ? id : null;
}

/** Đồng bộ sổ với một thẻ chấm công — cả phần nhân công và phần ca máy (M13-9). Gọi trong giao dịch duyệt thẻ. */
export async function syncTimesheetCost(db: Db, timesheetId: string, userId: string | null): Promise<number> {
  return (await syncCostDocument(db, 'THE_CHAM_CONG_NC', timesheetId, userId)) + (await syncCostDocument(db, 'THE_CHAM_CONG_MAY', timesheetId, userId));
}

/**
 * M13-9 (docs/49 mục 4.9): dòng có giờ mà chưa có đơn giá của các thẻ đã duyệt còn hiệu lực của dự án (không ghi bút toán) — để kế
 * toán bổ sung đơn giá rồi ghi bù. Ghi bù = đồng bộ lại các thẻ đó (`syncTimesheetCost`), chỉ thêm bút toán.
 */
export async function missingTimesheetRates(db: Db, projectId: string): Promise<MissingRate[]> {
  const config = await loadConfig(db);
  const sheets = await (db as PrismaService).timesheet.findMany({ where: { projectId, status: 'DA_DUYET', supersededAt: null }, select: { id: true }, orderBy: [{ date: 'asc' }, { shift: 'asc' }] });
  const out: MissingRate[] = [];
  for (const s of sheets) {
    out.push(...(await timesheetEntries(db, config, s.id, 'CHAM_CONG')).missing, ...(await timesheetEntries(db, config, s.id, 'CA_MAY')).missing);
  }
  return out;
}
