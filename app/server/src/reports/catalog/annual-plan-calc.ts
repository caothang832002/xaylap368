// M32-11 (docs/67 mục 3.5, 4.5 điểm 3; kiểm thử mục 7 số 13, 14): phần tính thuần của báo cáo "Kế hoạch sản xuất kinh doanh năm"
// (KE_HOACH_SXKD_NAM). Không có công thức tiền mới ngoài các phép cộng trừ đặc tả đã định nghĩa (còn lại, dở dang, còn lại so kế hoạch);
// số thực hiện lấy đúng hàm của báo cáo tổng hợp M32-9 (sản lượng M21-3, kỳ thanh toán M4), số kế hoạch lấy từ dòng kế hoạch sản lượng M21
// (phiên bản đã duyệt có hiệu lực) và kế hoạch năm của cơ hội dự thầu M17.
// - Mọi cột tiền là giá trị SAU THUẾ, phần của 368 — cùng quy ước với báo cáo tổng hợp (docs/67 mục 11 điểm 9, mẫu 368 dùng chung).
//   Giá trị dòng kế hoạch sản lượng là theo đơn giá hợp đồng (trước thuế) nên cộng thuế GTGT của hợp đồng trên từng ô tháng bằng đúng hàm
//   `withVat` của M32-9 (làm tròn một lần theo quy tắc hợp đồng), rồi lấy phần 368 — như sản lượng thực hiện.
//   Kế hoạch nghiệm thu (`plannedAcceptanceAmount`) và kế hoạch năm của gói thầu do người lập nhập thẳng số sau thuế: không cộng thuế lần nữa.
//   (Quy ước sau thuế cho kế hoạch là luồng A chọn — ghi ở cách tính của báo cáo.)
import type { Money } from '../../money/money.js';
import type { SummaryValues } from './annual-business-calc.js';

export const ANNUAL_PLAN_REPORT_CODE = 'KE_HOACH_SXKD_NAM';

/** Nhóm dòng (mục 4.5 điểm 3). Bố cục có thể đổi nhãn qua `nhomDong` (điều kiện là chính chuỗi này). */
export const GROUP_PLANNED = 'I. Công trình có kế hoạch năm hoặc đang thi công';
export const GROUP_EXPECTED = 'II. Công trình dự kiến thực hiện trong năm';

export interface PlanLineInput {
  month: number;
  amount: Money;
  acceptance: Money;
}

export interface PlanTotals {
  output: Money;
  acceptance: Money;
}

/**
 * Kế hoạch năm của MỘT hợp đồng từ các dòng của phiên bản hiệu lực: cộng theo tháng; sản lượng cộng thuế trên ô tháng (`gross`) rồi lấy phần
 * 368 (`share`); nghiệm thu đã là số sau thuế nên chỉ lấy phần 368 của từng ô tháng.
 */
export function planTotals(lines: readonly PlanLineInput[], gross: (amount: Money) => Money, share: (amount: Money) => Money): PlanTotals {
  const out = new Map<number, Money>();
  const acc = new Map<number, Money>();
  for (const l of lines) {
    out.set(l.month, (out.get(l.month) ?? 0n) + l.amount);
    acc.set(l.month, (acc.get(l.month) ?? 0n) + l.acceptance);
  }
  let output = 0n;
  let acceptance = 0n;
  for (const v of out.values()) output += share(gross(v));
  for (const v of acc.values()) acceptance += share(v);
  return { output, acceptance };
}

/** Phiên bản dùng cho năm: bản đã duyệt có ngày hiệu lực ≤ đến ngày mới nhất; chưa có bản nào hiệu lực thì bản đã duyệt mới nhất (như màn hình M21). */
export function pickPlanVersion<T extends { version: number; effectiveDate: Date }>(approved: readonly T[], toIso: string): T | null {
  const sorted = [...approved].sort((a, b) => a.version - b.version);
  return sorted.filter((p) => p.effectiveDate.toISOString().slice(0, 10) <= toIso).at(-1) ?? sorted.at(-1) ?? null;
}

export interface PlanValues {
  giaTriHopDong: Money | null;
  slDenHetNamTruoc: Money;
  slConLaiDauNam: Money | null;
  slKeHoachNam: Money | null;
  slLuyKeNam: Money;
  slConLaiKeHoach: Money | null;
  dtDenHetNamTruoc: Money;
  dtDoDangDauNam: Money;
  dtKeHoachNam: Money | null;
  dtLuyKeNam: Money;
  dtConLaiKeHoach: Money | null;
}

/**
 * Các cột của một công trình (mục 4.5 điểm 3): còn lại chưa thi công đầu năm = giá hợp đồng − sản lượng đến hết năm trước; còn lại so kế
 * hoạch = kế hoạch năm − lũy kế năm (âm = vượt kế hoạch); dở dang đầu năm = sản lượng − doanh thu đến hết năm trước (cùng định nghĩa dở dang
 * của báo cáo tổng hợp). Không có kế hoạch đã duyệt → cột kế hoạch và "còn lại so kế hoạch" để trống.
 */
export function planValues(v: Pick<SummaryValues, 'giaTriHopDong' | 'slDenHetNamTruoc' | 'slTrongNam' | 'dtDenHetNamTruoc' | 'dtTrongNam'>, plan: PlanTotals | null): PlanValues {
  return {
    giaTriHopDong: v.giaTriHopDong,
    slDenHetNamTruoc: v.slDenHetNamTruoc,
    slConLaiDauNam: v.giaTriHopDong === null ? null : v.giaTriHopDong - v.slDenHetNamTruoc,
    slKeHoachNam: plan ? plan.output : null,
    slLuyKeNam: v.slTrongNam,
    slConLaiKeHoach: plan ? plan.output - v.slTrongNam : null,
    dtDenHetNamTruoc: v.dtDenHetNamTruoc,
    dtDoDangDauNam: v.slDenHetNamTruoc - v.dtDenHetNamTruoc,
    dtKeHoachNam: plan ? plan.acceptance : null,
    dtLuyKeNam: v.dtTrongNam,
    dtConLaiKeHoach: plan ? plan.acceptance - v.dtTrongNam : null,
  };
}

/**
 * Nhóm của dự án: có kế hoạch năm đã duyệt mà chưa có thực hiện nào (sản lượng, doanh thu đến đến ngày đều 0) → nhóm II "dự kiến";
 * còn lại có kế hoạch hoặc đang thi công → nhóm I; không có kế hoạch và không thi công → không đưa vào báo cáo (null).
 */
export function planGroupOf(hasPlan: boolean, constructing: boolean, realized: boolean): string | null {
  if (hasPlan && !realized) return GROUP_EXPECTED;
  if (hasPlan || constructing) return GROUP_PLANNED;
  return null;
}

/** Giá trị của gói thầu dự kiến trúng: giá trúng nếu có, không thì giá gói thầu (mục 4.5 điểm 3). */
export function bidValue(b: { winningPrice: Money | null; packagePrice: Money | null }): Money | null {
  return b.winningPrice ?? b.packagePrice ?? null;
}

/** Cột của dòng gói thầu: cột thực hiện để trống; còn lại = giá trị (chưa thi công), còn lại so kế hoạch = kế hoạch. */
export function bidValues(b: { winningPrice: Money | null; packagePrice: Money | null; plannedOutputAmount: Money | null; plannedAcceptanceAmount: Money | null }): Record<keyof PlanValues, Money | null> {
  const value = bidValue(b);
  return {
    giaTriHopDong: value,
    slDenHetNamTruoc: null,
    slConLaiDauNam: value,
    slKeHoachNam: b.plannedOutputAmount,
    slLuyKeNam: null,
    slConLaiKeHoach: b.plannedOutputAmount,
    dtDenHetNamTruoc: null,
    dtDoDangDauNam: null,
    dtKeHoachNam: b.plannedAcceptanceAmount,
    dtLuyKeNam: null,
    dtConLaiKeHoach: b.plannedAcceptanceAmount,
  };
}
