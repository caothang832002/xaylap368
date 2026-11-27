// M4-2 (docs/43 mục 2, 3): truy vấn dùng chung cho tổng hợp kỳ thanh toán — nạp số liệu của MỌI kỳ của hợp đồng rồi tính nối
// tiếp (rollForward). Mọi truy vấn nhận client đã gắn lớp lọc phạm vi dự án.
import { termsOf } from '../advances/advances.controller.js';
import { checkFullRecovery, PL21_CODES } from '../advances/advance-rules.js';
import { pickEffectiveVersion } from '../contracts/versioning.js';
import type { LegalRulesService } from '../legal/legal-rules.service.js';
import type { RuleCheck, RuleContext } from '../legal/rules.js';
import { roundingRuleOf, sumMoney, type RoundingMode } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { rollForward, thaw, type AdvanceState, type PeriodFacts, type PeriodSummary } from './payment-summary.js';

export interface ContractForSummary {
  id: string;
  projectId: string;
  vatRateBp: number | null;
  roundingMode: RoundingMode;
  roundingUnit: bigint;
  signedDate: Date;
  direction: 'NHAN_THAU' | 'GIAO_THAU';
  regimeFundingSource: RuleContext['fundingSource'];
}

/** Danh mục loại khấu trừ khác: cấu hình chung (AppSetting), có giá trị mặc định. Không viết cứng vào luồng tính. */
export const DEDUCTION_SETTING_KEY = 'THANH_TOAN_DANH_MUC_KHAU_TRU';
export const DEFAULT_DEDUCTION_CATEGORIES: { ma: string; ten: string }[] = [
  { ma: 'PHAT', ten: 'Phạt theo hợp đồng' },
  { ma: 'VAT_TU_CAP_HO', ten: 'Vật tư cấp hộ' },
  { ma: 'KHAC', ten: 'Khấu trừ khác' },
];

export async function deductionCategories(prisma: PrismaService): Promise<{ ma: string; ten: string }[]> {
  const setting = await prisma.appSetting.findUnique({ where: { key: DEDUCTION_SETTING_KEY } });
  const value = setting?.value as { ma: string; ten: string }[] | undefined;
  return Array.isArray(value) && value.length ? value : DEFAULT_DEDUCTION_CATEGORIES;
}

/** Tổng hợp của mọi kỳ chưa hủy của hợp đồng, theo mã kỳ. */
export async function loadSummaries(scoped: ScopedPrisma, contract: ContractForSummary): Promise<Map<string, PeriodSummary>> {
  const periods = await scoped.paymentPeriod.findMany({
    where: { contractId: contract.id, status: { not: 'HUY' } },
    include: { lines: { select: { amount: true } }, deductions: { select: { amount: true } } },
    orderBy: { periodNo: 'asc' },
  });
  const versions = await scoped.contractVersion.findMany({ where: { contractId: contract.id } });
  const advances = await scoped.advance.findMany({ where: { contractId: contract.id }, include: { disbursements: true, recoveries: true }, orderBy: { createdAt: 'asc' } });
  const retention = await scoped.retention.findUnique({ where: { contractId: contract.id } });

  const facts: PeriodFacts[] = periods.map((p) => ({
    id: p.id,
    periodNo: p.periodNo,
    executed: sumMoney(p.lines.map((l) => l.amount)),
    variation: p.variationAmount,
    priceAdjustment: p.priceAdjustmentAmount,
    vatRateBp: p.applyVat ? contract.vatRateBp : null,
    manualRecovery: p.manualRecoveryAmount,
    manualRetention: p.manualRetentionAmount,
    otherDeductions: sumMoney(p.deductions.map((d) => d.amount)),
    reachedMilestones: Array.isArray(p.reachedMilestones) ? (p.reachedMilestones as string[]) : [],
    ceiling: pickEffectiveVersion(versions, p.toDate)?.value ?? null,
    frozen: p.status === 'NHAP' ? null : thaw(p.summarySnapshot),
  }));
  const states: AdvanceState[] = advances.map((a) => ({
    id: a.id,
    terms: termsOf(a),
    disbursed: sumMoney(a.disbursements.filter((d) => d.status === 'DA_DUYET').map((d) => d.amount)),
    recoveredOutsidePeriods: sumMoney(a.recoveries.filter((r) => r.paymentPeriodId === null).map((r) => r.amount)),
  }));
  return rollForward(facts, states, retention ? { rateBp: retention.rateBp, capAmount: retention.capAmount, capRateBp: retention.capRateBp } : null, roundingRuleOf(contract));
}

/**
 * PL-21 (TC-PL-007, chưa đối chiếu bản gốc): đến mốc thu hồi hết theo bộ quy tắc mà còn dư tạm ứng thì CẢNH BÁO.
 * Ngưỡng nằm trong bộ quy tắc pháp lý; chỉ áp theo nguồn vốn ghi trong quy tắc. Hợp đồng không có tạm ứng đã cấp thì bỏ qua.
 */
export async function fullRecoveryChecks(scoped: ScopedPrisma, rules: LegalRulesService, contract: ContractForSummary, summary: PeriodSummary): Promise<RuleCheck[]> {
  if (summary.totalDisbursed <= 0n || summary.ceiling === null) return [];
  const project = await scoped.project.findUnique({ where: { id: contract.projectId } });
  const ctx: RuleContext = { date: contract.signedDate, fundingSource: contract.regimeFundingSource ?? project?.fundingSource ?? null, direction: contract.direction, workType: project?.workType ?? null };
  return checkFullRecovery(await rules.currentRules([PL21_CODES.fullRecovery]), ctx, {
    cumulativeAfterInclAdvance: summary.cumulativeValueBefore + summary.periodValue + summary.totalDisbursed,
    contractValue: summary.ceiling,
    balanceAfter: summary.advanceBalanceAfter,
  });
}

const outcomeIsWarning = (c: RuleCheck) => c.outcome !== 'DAT' && c.outcome !== 'KHONG_AP_DUNG';

/**
 * Tổng hợp kỳ để hiển thị (docs/43 mục 2). Chỉ gọi cho người được xem số tiền của hợp đồng (hợp đồng giao thầu: người có quyền
 * xem đơn giá giao thầu) — các số ở đây đều suy ra từ đơn giá.
 */
export async function summaryView(scoped: ScopedPrisma, rules: LegalRulesService, contract: ContractForSummary, periodId: string) {
  const period = await scoped.paymentPeriod.findUniqueOrThrow({ where: { id: periodId }, include: { deductions: { orderBy: { sortOrder: 'asc' } } } });
  const summary = period.status === 'HUY' ? undefined : (await loadSummaries(scoped, contract)).get(periodId);
  if (!summary) return null;
  const checks = await fullRecoveryChecks(scoped, rules, contract, summary);
  const pending = await scoped.pendingAdjustment.findMany({ where: { contractId: contract.id, resolvedAt: null }, orderBy: { createdAt: 'asc' } });
  return {
    giaTriThucHien: summary.executed,
    phatSinhDaDuyet: summary.variation,
    canCuPhatSinh: period.variationBasis,
    dieuChinhGia: summary.priceAdjustment,
    canCuDieuChinhGia: period.priceAdjustmentBasis,
    giaTriKy: summary.periodValue,
    congThueGtgt: period.applyVat,
    thueSuatPhanVan: summary.vatRateBp,
    thueSuatHopDongPhanVan: contract.vatRateBp,
    thueGtgt: summary.vat,
    giaTriSauThue: summary.gross,
    tamUng: {
      soDuTruocKy: summary.advanceBalanceBefore,
      thuHoiDuKien: summary.recoveryProjected,
      lyDoDuKien: summary.recoveryReasons,
      thuHoi: summary.recovery,
      suaTay: period.manualRecoveryAmount !== null,
      lyDoSuaTay: period.manualRecoveryReason,
      soDuSauKy: summary.advanceBalanceAfter,
      mocDat: Array.isArray(period.reachedMilestones) ? period.reachedMilestones : [],
    },
    giuLai: {
      daGiuLaiTruocKy: summary.retainedBefore,
      duKien: summary.retentionProjected,
      giuLai: summary.retention,
      suaTay: period.manualRetentionAmount !== null,
      lyDoSuaTay: period.manualRetentionReason,
      tran: summary.retentionCap,
    },
    // Khoản nhập tay (sửa được khi kỳ còn nháp). `tongKhauTruKhac` gồm cả hai nhóm.
    khauTruKhac: period.deductions.filter((d) => !d.stockVoucherId).map((d) => ({ id: d.id, loai: d.category, dienGiai: d.description, soTien: d.amount })),
    // M9-4: khoản do hệ thống sinh từ phiếu xuất vật tư cấp hộ thầu phụ (không sửa tay).
    khauTruCapHo: period.deductions.filter((d) => d.stockVoucherId).map((d) => ({ id: d.id, loai: d.category, dienGiai: d.description, soTien: d.amount, phieuKhoId: d.stockVoucherId })),
    tongKhauTruKhac: summary.otherDeductions,
    giaTriDeNghi: summary.proposed,
    giaTriDuocChapNhan: period.acceptedAmount,
    luyKe: { giaTriSauThueKyTruoc: summary.cumulativeGrossBefore, giaTriSauThueDenKyNay: summary.cumulativeGross, deNghiDenKyNay: summary.cumulativeProposed },
    tranThanhToan: summary.ceiling,
    vuotTran: summary.overCeiling,
    loi: summary.errors,
    canhBao: [...summary.warnings, ...checks.filter(outcomeIsWarning).map((c) => c.message)],
    kiemTraPhapLy: checks,
    // Phụ lục ký lùi ngày hoặc bị hủy ảnh hưởng kỳ đã chốt (docs/40 mục 4.3): nhắc người lập điều chỉnh ở kỳ này.
    canDieuChinh: pending.map((a) => ({ id: a.id, lyDo: a.reason, kyBiAnhHuongId: a.periodId })),
  };
}
