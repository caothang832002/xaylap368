// M4-2 (docs/43 mục 2, 3; PL-21 chưa đối chiếu bản gốc): hàm thuần cho TỔNG HỢP KỲ thanh toán.
// Tiền là số nguyên đồng (bigint), tỷ lệ là phần vạn; mọi phép tính có tỷ lệ đi qua module tiền của M1 với quy tắc làm tròn
// GHI TRONG HỢP ĐỒNG. Thứ tự làm tròn (docs/40 mục 4.2): thuế, thu hồi tạm ứng, giữ lại tính trên TỔNG kỳ rồi làm tròn MỘT lần.
//
// Cách tính một kỳ (quyết định của phiên tự động, ghi ở docs/43 mục 9 — chờ kế toán 368 xác nhận):
//   giá trị kỳ (trước thuế) = giá trị thực hiện kỳ này (cộng các dòng) + phát sinh đã duyệt ngoài BOQ + điều chỉnh giá
//   thuế GTGT               = giá trị kỳ × thuế suất của hợp đồng — CHỈ khi kỳ bật "cộng thuế"; mặc định không cộng
//   thu hồi tạm ứng         = số dự kiến của M1 (projectRecovery) cho từng tạm ứng, hoặc số sửa tay có lý do
//   giữ lại                 = số dự kiến của M1 (projectRetention, có trần), hoặc số sửa tay có lý do
//   giá trị đề nghị         = giá trị kỳ + thuế − thu hồi tạm ứng − giữ lại − khấu trừ khác
// Trần thanh toán (docs/40 mục 4.3): lũy kế (giá trị kỳ + thuế) đến hết kỳ này không vượt giá trị của phiên bản hợp đồng hiệu
// lực tại ngày cuối kỳ. Đây là quy tắc hợp đồng, không phải ngưỡng pháp lý.
import { projectRecovery, projectRetention, retentionCap, type AdvanceTerms, type RetentionTerms } from '../advances/advance-calc.js';
import { applyRate, sumMoney, type Money, type RoundingRule } from '../money/money.js';

export interface AdvanceState {
  id: string;
  terms: AdvanceTerms;
  /** Tổng đã cấp (các lần cấp đã duyệt). */
  disbursed: Money;
  /** Thu hồi ghi tay ở M1, không gắn với kỳ thanh toán nào. */
  recoveredOutsidePeriods: Money;
}

export interface RecoveryShare {
  advanceId: string;
  amount: Money;
}

/** Số đã chụp khi trình duyệt: kỳ không còn nháp dùng lại đúng các số này, không tính lại theo điều khoản mới. */
export interface FrozenSummary {
  vatRateBp: number | null;
  vat: Money;
  recovery: RecoveryShare[];
  retention: Money;
}

export interface PeriodFacts {
  id: string;
  periodNo: number;
  /** Giá trị thực hiện kỳ này = cộng thành tiền các dòng kỳ. */
  executed: Money;
  variation: Money;
  priceAdjustment: Money;
  /** Thuế suất áp cho kỳ (phần vạn); null = kỳ không cộng thuế. */
  vatRateBp: number | null;
  manualRecovery: Money | null;
  manualRetention: Money | null;
  otherDeductions: Money;
  reachedMilestones: readonly string[];
  /** Trần: giá trị phiên bản hợp đồng hiệu lực tại ngày cuối kỳ; null nếu chưa có phiên bản hiệu lực. */
  ceiling: Money | null;
  frozen: FrozenSummary | null;
}

export interface PeriodSummary {
  id: string;
  periodNo: number;
  executed: Money;
  variation: Money;
  priceAdjustment: Money;
  /** Giá trị kỳ trước thuế. */
  periodValue: Money;
  vatRateBp: number | null;
  vat: Money;
  /** Giá trị kỳ sau thuế. */
  gross: Money;
  advanceBalanceBefore: Money;
  recoveryProjected: Money;
  recoveryReasons: string[];
  recovery: Money;
  recoveryShares: RecoveryShare[];
  recoveryIsManual: boolean;
  advanceBalanceAfter: Money;
  retainedBefore: Money;
  retentionProjected: Money;
  retention: Money;
  retentionIsManual: boolean;
  retentionCap: Money | null;
  otherDeductions: Money;
  proposed: Money;
  cumulativeValueBefore: Money;
  cumulativeGrossBefore: Money;
  cumulativeGross: Money;
  cumulativeProposed: Money;
  ceiling: Money | null;
  overCeiling: boolean;
  /** Tổng tạm ứng đã cấp — để kiểm mốc thu hồi hết (PL-21, TC-PL-007). */
  totalDisbursed: Money;
  /** Lỗi chặn trình duyệt (tiếng Việt). */
  errors: string[];
  warnings: string[];
}

const vnd = (value: Money) => `${value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} đồng`;

/** Chia số thu hồi sửa tay cho các tạm ứng theo thứ tự lập, mỗi tạm ứng không quá số dư của nó. */
function spread(total: Money, balances: readonly { id: string; balance: Money }[]): RecoveryShare[] {
  let left = total;
  const shares: RecoveryShare[] = [];
  for (const b of balances) {
    const take = left < b.balance ? left : b.balance;
    if (take > 0n) shares.push({ advanceId: b.id, amount: take });
    left -= take;
  }
  return shares;
}

/**
 * Tính tổng hợp cho MỌI kỳ của một hợp đồng theo thứ tự số kỳ (không gồm kỳ đã hủy): kỳ sau nối số dư tạm ứng, số đã giữ lại
 * và lũy kế của kỳ trước. Kỳ đã chụp số (không còn nháp) dùng lại số đã chụp.
 */
export function rollForward(
  periods: readonly PeriodFacts[],
  advances: readonly AdvanceState[],
  retention: RetentionTerms | null,
  rule: RoundingRule,
): Map<string, PeriodSummary> {
  const result = new Map<string, PeriodSummary>();
  const balances = advances.map((a) => ({ id: a.id, balance: a.disbursed - a.recoveredOutsidePeriods }));
  const totalDisbursed = sumMoney(advances.map((a) => a.disbursed));
  let cumulativeValue = 0n;
  let cumulativeGross = 0n;
  let cumulativeProposed = 0n;
  let retained = 0n;

  for (const p of [...periods].sort((a, b) => a.periodNo - b.periodNo)) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const periodValue = p.executed + p.variation + p.priceAdjustment;
    const vatRateBp = p.frozen ? p.frozen.vatRateBp : p.vatRateBp;
    const vat = p.frozen ? p.frozen.vat : vatRateBp === null ? 0n : applyRate(periodValue, vatRateBp, rule);
    const gross = periodValue + vat;
    const contractValue = p.ceiling ?? 0n;
    const balanceBefore = sumMoney(balances.map((b) => b.balance));

    // Thu hồi tạm ứng dự kiến: từng tạm ứng theo cách thu hồi của nó (hàm của M1), không vượt số dư.
    const projected = advances.map((a, i) => ({
      advanceId: a.id,
      // Kỳ có giá trị không dương (chỉ có điều chỉnh giảm): không thu hồi tự động.
      ...(periodValue > 0n
        ? projectRecovery(a.terms, { periodValue, cumulativeBefore: cumulativeValue, contractValue, balance: balances[i].balance > 0n ? balances[i].balance : 0n, periodNo: p.periodNo, reachedMilestones: p.reachedMilestones }, rule)
        : { amount: 0n, lyDo: 'Giá trị kỳ không dương nên không thu hồi tự động.' }),
    }));
    const recoveryProjected = sumMoney(projected.map((r) => r.amount));
    let shares: RecoveryShare[];
    if (p.frozen) shares = p.frozen.recovery;
    else if (p.manualRecovery !== null) {
      if (p.manualRecovery > (balanceBefore > 0n ? balanceBefore : 0n)) errors.push(`Thu hồi tạm ứng sửa tay ${vnd(p.manualRecovery)} vượt số dư tạm ứng chưa thu hồi ${vnd(balanceBefore > 0n ? balanceBefore : 0n)}.`);
      shares = spread(p.manualRecovery, balances);
    } else shares = projected.filter((r) => r.amount > 0n).map((r) => ({ advanceId: r.advanceId, amount: r.amount }));
    const recovery = sumMoney(shares.map((s) => s.amount));
    for (const s of shares) {
      const b = balances.find((x) => x.id === s.advanceId);
      if (b) b.balance -= s.amount;
    }
    const balanceAfter = sumMoney(balances.map((b) => b.balance));
    if (balanceAfter < 0n) errors.push('Số dư tạm ứng sẽ âm: tổng thu hồi vượt tổng đã cấp.');

    // Giữ lại dự kiến: tỷ lệ × giá trị kỳ, không vượt trần còn lại (hàm của M1).
    const cap = retention ? retentionCap(retention, contractValue, rule) : null;
    const retentionProjected = retention && periodValue > 0n ? projectRetention(retention, periodValue, retained, contractValue, rule).amount : 0n;
    const retentionAmount = p.frozen ? p.frozen.retention : (p.manualRetention ?? retentionProjected);
    if (!p.frozen && p.manualRetention !== null && cap !== null && retained + p.manualRetention > cap) warnings.push(`Giữ lại sửa tay làm tổng giữ lại ${vnd(retained + p.manualRetention)} vượt trần giữ lại ${vnd(cap)} của hợp đồng.`);

    const proposed = gross - recovery - retentionAmount - p.otherDeductions;
    if (proposed < 0n) errors.push(`Giá trị đề nghị âm (${vnd(proposed)}): các khoản trừ lớn hơn giá trị kỳ.`);
    const overCeiling = p.ceiling !== null && cumulativeGross + gross > p.ceiling;
    if (overCeiling) errors.push(`Lũy kế giá trị thanh toán ${vnd(cumulativeGross + gross)} vượt trần thanh toán ${vnd(p.ceiling!)} của hợp đồng tại ngày cuối kỳ.`);
    if (p.ceiling === null) errors.push('Hợp đồng chưa có phiên bản hiệu lực tại ngày cuối kỳ nên chưa xác định được trần thanh toán.');

    result.set(p.id, {
      id: p.id, periodNo: p.periodNo, executed: p.executed, variation: p.variation, priceAdjustment: p.priceAdjustment, periodValue, vatRateBp, vat, gross,
      advanceBalanceBefore: balanceBefore, recoveryProjected, recoveryReasons: projected.map((r) => r.lyDo), recovery, recoveryShares: shares, recoveryIsManual: !p.frozen && p.manualRecovery !== null, advanceBalanceAfter: balanceAfter,
      retainedBefore: retained, retentionProjected, retention: retentionAmount, retentionIsManual: !p.frozen && p.manualRetention !== null, retentionCap: cap,
      otherDeductions: p.otherDeductions, proposed,
      cumulativeValueBefore: cumulativeValue, cumulativeGrossBefore: cumulativeGross, cumulativeGross: cumulativeGross + gross, cumulativeProposed: cumulativeProposed + proposed,
      ceiling: p.ceiling, overCeiling, totalDisbursed, errors, warnings,
    });
    cumulativeValue += periodValue;
    cumulativeGross += gross;
    cumulativeProposed += proposed;
    retained += retentionAmount;
  }
  return result;
}

/** Số chụp → JSON lưu được (tiền dạng chuỗi) và ngược lại. */
export function freeze(summary: PeriodSummary): Record<string, unknown> {
  return {
    thueSuatPhanVan: summary.vatRateBp,
    thue: summary.vat.toString(),
    thuHoi: summary.recoveryShares.map((s) => ({ tamUngId: s.advanceId, soTien: s.amount.toString() })),
    giuLai: summary.retention.toString(),
    // Các số dưới đây chỉ để đọc lại, không dùng để tính.
    giaTriKy: summary.periodValue.toString(),
    khauTruKhac: summary.otherDeductions.toString(),
    deNghi: summary.proposed.toString(),
    tran: summary.ceiling?.toString() ?? null,
  };
}

export function thaw(snapshot: unknown): FrozenSummary | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const s = snapshot as { thueSuatPhanVan?: number | null; thue?: string; thuHoi?: { tamUngId: string; soTien: string }[]; giuLai?: string };
  if (typeof s.thue !== 'string' || typeof s.giuLai !== 'string') return null;
  return { vatRateBp: s.thueSuatPhanVan ?? null, vat: BigInt(s.thue), recovery: (s.thuHoi ?? []).map((r) => ({ advanceId: r.tamUngId, amount: BigInt(r.soTien) })), retention: BigInt(s.giuLai) };
}

// ---------------------------------------------------------------- Luồng trạng thái

/**
 * GY-0045 (anh Cao Thắng duyệt 28/12/2026): phần đề nghị không được bên giao thầu chấp nhận của một kỳ = đề nghị − được chấp nhận.
 * null khi chưa ghi giá trị được chấp nhận; được chấp nhận bằng hoặc hơn số đề nghị thì là 0. CHỈ ĐỂ XEM: công nợ, kỳ sau, sổ chi phí không
 * dùng số này. Phần bị cắt được đề nghị lại hay bỏ là việc 368 xác nhận (docs/69), phần mềm không tự chuyển sang kỳ sau.
 */
export function notAccepted(proposed: bigint | null, accepted: bigint | null): bigint | null {
  if (proposed === null || accepted === null) return null;
  return proposed > accepted ? proposed - accepted : 0n;
}

export type PeriodStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'DA_GUI' | 'DUOC_CHAP_NHAN' | 'DA_CHOT' | 'HUY';
export type PeriodAction = 'TRINH_DUYET' | 'DUYET' | 'TRA_LAI' | 'GUI' | 'CHAP_NHAN' | 'CHOT' | 'HUY_CHOT' | 'HUY';

/** Bước chuyển trạng thái hợp lệ (docs/43 mục 2). Trả về trạng thái mới, hoặc null nếu không được phép. */
export function nextStatus(status: PeriodStatus, action: PeriodAction): PeriodStatus | null {
  switch (action) {
    case 'TRINH_DUYET': return status === 'NHAP' ? 'CHO_DUYET' : null;
    case 'DUYET': return status === 'CHO_DUYET' ? 'DA_DUYET' : null;
    // Trả lại về nháp: khi chờ duyệt, đã duyệt chưa gửi, hoặc đã gửi mà bên giao thầu không chấp nhận.
    case 'TRA_LAI': return status === 'CHO_DUYET' || status === 'DA_DUYET' || status === 'DA_GUI' ? 'NHAP' : null;
    case 'GUI': return status === 'DA_DUYET' ? 'DA_GUI' : null;
    case 'CHAP_NHAN': return status === 'DA_GUI' ? 'DUOC_CHAP_NHAN' : null;
    case 'CHOT': return status === 'DUOC_CHAP_NHAN' ? 'DA_CHOT' : null;
    case 'HUY_CHOT': return status === 'DA_CHOT' ? 'DUOC_CHAP_NHAN' : null;
    case 'HUY': return status !== 'DA_CHOT' && status !== 'HUY' ? 'HUY' : null;
  }
}
