// docs/40 mục 4.6 (tạm ứng) và 4.7 (tiền giữ lại) — hàm thuần, tiền bigint (mục 4.2).
// M1 chỉ tính DỰ KIẾN cho một kỳ có giá trị cho trước; việc trừ thật vào kỳ thanh toán là của M4.
import { applyRate, sumMoney, type Money, type RoundingRule, DEFAULT_ROUNDING } from '../money/money.js';

export function minMoney(a: Money, b: Money): Money {
  return a < b ? a : b;
}

/** Số dư tạm ứng chưa thu hồi = tổng đã cấp (đã duyệt) − tổng đã thu hồi. Không được âm. */
export function advanceBalance(disbursed: readonly Money[], recovered: readonly Money[]): Money {
  const balance = sumMoney(disbursed) - sumMoney(recovered);
  if (balance < 0n) throw new RangeError('Số dư tạm ứng âm: tổng thu hồi vượt tổng đã cấp.');
  return balance;
}

export interface AdvanceTerms {
  recoveryMethod: 'THEO_TY_LE' | 'THEO_MOC' | 'NHAP_TAY';
  recoveryRateBp: number | null;
  recoveryStartBp: number | null;
  recoveryEndBp: number | null;
  /** THEO_MOC */
  milestones: { ma: string; soTien: Money }[];
  /** NHAP_TAY */
  manualSchedule: { ky: number; soTien: Money }[];
}

export interface PeriodInput {
  /** Giá trị kỳ (đồng). */
  periodValue: Money;
  /** Lũy kế giá trị thanh toán TRƯỚC kỳ này, chưa gồm tạm ứng (đồng). */
  cumulativeBefore: Money;
  /** Giá hợp đồng (trần) để tính mốc bắt đầu, kết thúc thu hồi. */
  contractValue: Money;
  /** Số dư tạm ứng chưa thu hồi trước kỳ. */
  balance: Money;
  /** Số thứ tự kỳ (NHAP_TAY). */
  periodNo: number;
  /** Các mốc đạt trong kỳ (THEO_MOC). */
  reachedMilestones: readonly string[];
}

export interface RecoveryProjection {
  amount: Money;
  lyDo: string;
}

/**
 * Thu hồi tạm ứng dự kiến cho một kỳ, không vượt số dư.
 * - THEO_TY_LE: tỷ lệ × giá trị kỳ (làm tròn một lần), chỉ từ khi lũy kế sau kỳ đạt mốc bắt đầu;
 *   lũy kế sau kỳ đạt mốc kết thúc thì thu hồi hết số dư.
 * - THEO_MOC: cộng số tiền của các mốc đạt trong kỳ.
 * - NHAP_TAY: số tiền nhập sẵn cho kỳ.
 */
export function projectRecovery(terms: AdvanceTerms, input: PeriodInput, rule: RoundingRule = DEFAULT_ROUNDING): RecoveryProjection {
  if (input.balance <= 0n) return { amount: 0n, lyDo: 'Không còn số dư tạm ứng.' };
  const cumulativeAfter = input.cumulativeBefore + input.periodValue;
  let amount: Money;
  let reason: string;
  switch (terms.recoveryMethod) {
    case 'THEO_TY_LE': {
      const startAt = terms.recoveryStartBp === null ? 0n : applyRate(input.contractValue, terms.recoveryStartBp, rule);
      const endAt = terms.recoveryEndBp === null ? null : applyRate(input.contractValue, terms.recoveryEndBp, rule);
      if (cumulativeAfter < startAt) {
        return { amount: 0n, lyDo: 'Lũy kế giá trị thanh toán chưa đạt mốc bắt đầu thu hồi.' };
      }
      if (endAt !== null && cumulativeAfter >= endAt) {
        return { amount: input.balance, lyDo: 'Lũy kế đạt mốc kết thúc thu hồi: thu hồi hết số dư.' };
      }
      amount = applyRate(input.periodValue, terms.recoveryRateBp ?? 0, rule);
      reason = `Thu hồi ${(terms.recoveryRateBp ?? 0) / 100}% giá trị kỳ.`;
      break;
    }
    case 'THEO_MOC': {
      const reached = terms.milestones.filter((m) => input.reachedMilestones.includes(m.ma));
      amount = sumMoney(reached.map((m) => m.soTien));
      reason = reached.length ? `Thu hồi theo mốc ${reached.map((m) => m.ma).join(', ')}.` : 'Không có mốc thu hồi đạt trong kỳ.';
      break;
    }
    case 'NHAP_TAY': {
      const entry = terms.manualSchedule.find((e) => e.ky === input.periodNo);
      amount = entry?.soTien ?? 0n;
      reason = entry ? `Thu hồi theo số nhập tay cho kỳ ${input.periodNo}.` : `Chưa nhập số thu hồi cho kỳ ${input.periodNo}.`;
      break;
    }
  }
  if (amount > input.balance) {
    return { amount: input.balance, lyDo: `${reason} Giới hạn ở số dư còn lại.` };
  }
  return { amount, lyDo: reason };
}

export interface RetentionTerms {
  rateBp: number;
  capAmount: Money | null;
  capRateBp: number | null;
}

/** Trần giữ lại: số cố định hoặc tỷ lệ giá hợp đồng; có cả hai thì lấy số nhỏ hơn; không có thì không giới hạn. */
export function retentionCap(terms: RetentionTerms, contractValue: Money, rule: RoundingRule = DEFAULT_ROUNDING): Money | null {
  const byRate = terms.capRateBp === null ? null : applyRate(contractValue, terms.capRateBp, rule);
  if (terms.capAmount !== null && byRate !== null) return minMoney(terms.capAmount, byRate);
  return terms.capAmount ?? byRate;
}

/** Giữ lại dự kiến của một kỳ = tỷ lệ × giá trị kỳ (làm tròn một lần), không vượt trần còn lại. */
export function projectRetention(
  terms: RetentionTerms,
  periodValue: Money,
  retainedSoFar: Money,
  contractValue: Money,
  rule: RoundingRule = DEFAULT_ROUNDING,
): { amount: Money; tran: Money | null; conLai: Money | null } {
  const raw = applyRate(periodValue, terms.rateBp, rule);
  const cap = retentionCap(terms, contractValue, rule);
  if (cap === null) return { amount: raw, tran: null, conLai: null };
  const remaining = cap > retainedSoFar ? cap - retainedSoFar : 0n;
  return { amount: minMoney(raw, remaining), tran: cap, conLai: remaining };
}
