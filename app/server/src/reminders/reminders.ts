// CASH-03, docs/40 mục 4.8 — nhắc hạn và trạng thái bảo lãnh (hàm thuần).
import type { Money } from '../money/money.js';

/** Mốc nhắc mặc định (ngày trước hạn), cấu hình được qua AppSetting "nhac-han.moc-ngay". */
export const DEFAULT_REMINDER_DAYS = [30, 15, 7] as const;
export const REMINDER_SETTING_KEY = 'nhac-han.moc-ngay';

const DAY_MS = 86_400_000;

/** Số ngày từ `from` đến `to` (ngày, không giờ). */
export function daysBetween(from: Date, to: Date): number {
  return Math.round((Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()) - Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())) / DAY_MS);
}

export type ReminderLevel = { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number } | null;

/**
 * Mốc nhắc đang áp: mốc NHỎ NHẤT mà số ngày còn lại ≤ mốc (ví dụ còn 10 ngày với mốc 30/15/7 → mốc 15).
 * Còn nhiều hơn mốc lớn nhất thì chưa nhắc (null); quá hạn thì QUA_HAN.
 */
export function reminderLevel(expiry: Date, today: Date, thresholds: readonly number[] = DEFAULT_REMINDER_DAYS): ReminderLevel {
  const daysLeft = daysBetween(today, expiry);
  if (daysLeft < 0) return { kind: 'QUA_HAN', daysLeft };
  const matched = [...thresholds].sort((a, b) => a - b).find((t) => daysLeft <= t);
  return matched === undefined ? null : { kind: 'MOC', moc: matched, daysLeft };
}

export type GuaranteeStatusValue = 'HIEU_LUC' | 'DA_THU_HOI' | 'HET_HAN';

/** Trạng thái thực tế: bảo lãnh còn HIEU_LUC trên sổ mà đã qua ngày hết hạn thì coi là HET_HAN. */
export function effectiveGuaranteeStatus(g: { status: GuaranteeStatusValue; expiryDate: Date }, today: Date): GuaranteeStatusValue {
  if (g.status === 'HIEU_LUC' && daysBetween(today, g.expiryDate) < 0) return 'HET_HAN';
  return g.status;
}

/** Bảo lãnh đang chiếm hạn mức ngân hàng: còn hiệu lực thực tế. Thu hồi hoặc hết hạn thì giải phóng hạn mức. */
export function usesCreditLine(g: { status: GuaranteeStatusValue; expiryDate: Date }, today: Date): boolean {
  return effectiveGuaranteeStatus(g, today) === 'HIEU_LUC';
}

/** Mục 4.8: cảnh báo khi giá trị bảo lãnh tạm ứng thấp hơn số dư tạm ứng chưa thu hồi. */
export function advanceGuaranteeShortfall(guaranteeAmount: Money, advanceBalance: Money): string | null {
  if (guaranteeAmount >= advanceBalance) return null;
  return `Giá trị bảo lãnh tạm ứng (${guaranteeAmount.toString()} đồng) thấp hơn số dư tạm ứng chưa thu hồi (${advanceBalance.toString()} đồng).`;
}
