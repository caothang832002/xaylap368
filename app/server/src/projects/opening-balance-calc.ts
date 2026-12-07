// M32-16 (docs/66 mục 7; docs/67 mục 4.5): số liệu đầu kỳ khi chuyển sang dùng phần mềm — phần tính thuần.
// - Mỗi dự án nhập MỘT bản số lũy kế đến ngày chốt (năm nay = năm của ngày chốt). Mọi số là phần của 368, sau thuế, số nguyên đồng;
//   không chia liên danh lại, không cộng thuế lại.
// - Báo cáo TONG_HOP_SXKD_NAM (M32-9), THANH_TOAN_TAM_UNG_THANG (M32-10) cộng số đầu kỳ ĐÃ DUYỆT với số phát sinh trong phần mềm có
//   ngày SAU ngày chốt; chứng từ phần mềm có ngày ≤ ngày chốt bị bỏ (đã nằm trong số đầu kỳ — tránh cộng hai lần).
// - Báo cáo năm Y, đến ngày D, ngày chốt C (năm Yc):
//   · D < C: chưa có số đầu kỳ cho kỳ này — không cộng (báo cáo ghi chú).
//   · Y = Yc: "trước năm" += số trước năm; "trong năm" += số năm nay đến ngày chốt.
//   · Y > Yc: "trước năm" += số trước năm + số năm nay (của năm chốt).
// - Báo cáo theo tháng (M32-10): số năm nay đến ngày chốt không có chia tháng nên dồn vào THÁNG CỦA NGÀY CHỐT (ghi rõ nguồn "số đầu kỳ").
import { BadRequestException } from '@nestjs/common';
import { roundMoney, type Money } from '../money/money.js';

/** Các trường tiền của số đầu kỳ (khóa API tiếng Việt → cột CSDL). */
export const OPENING_FIELDS = {
  slDenHetNamTruoc: 'outputBeforeYear',
  slLuyKeNam: 'outputInYear',
  dtDenHetNamTruoc: 'revenueBeforeYear',
  dtLuyKeNam: 'revenueInYear',
  tuTongHopDong: 'advanceAgreedTotal',
  tuNhanTruocNam: 'advanceReceivedBeforeYear',
  tuHoanTruocNam: 'advanceRecoveredBeforeYear',
  tuNhanTrongNam: 'advanceReceivedInYear',
  huTrongNam: 'advanceRecoveredInYear',
  ttDenHetNamTruoc: 'paymentBeforeYear',
  ttLuyKeNam: 'paymentInYear',
  noPhieuGia: 'unpaidOnInvoices',
} as const;

export type OpeningApiKey = keyof typeof OPENING_FIELDS;
export type OpeningDbKey = (typeof OPENING_FIELDS)[OpeningApiKey];

export const OPENING_LABELS: Record<OpeningApiKey, string> = {
  slDenHetNamTruoc: 'Sản lượng thực hiện đến hết năm trước',
  slLuyKeNam: 'Sản lượng lũy kế năm nay đến ngày chốt',
  dtDenHetNamTruoc: 'Doanh thu nghiệm thu lũy kế hết năm trước (có VAT)',
  dtLuyKeNam: 'Doanh thu nghiệm thu tích lũy năm nay đến ngày chốt (có VAT)',
  tuTongHopDong: 'Tổng tạm ứng theo hợp đồng (phần chưa lập khoản tạm ứng trong phần mềm)',
  tuNhanTruocNam: 'Tạm ứng đã nhận đến hết năm trước',
  tuHoanTruocNam: 'Tạm ứng đã hoàn (đã trừ) đến hết năm trước',
  tuNhanTrongNam: 'Tạm ứng nhận trong năm đến ngày chốt',
  huTrongNam: 'Hoàn ứng trong năm đến ngày chốt',
  ttDenHetNamTruoc: 'Thanh toán lũy kế hết năm trước (gồm tạm ứng)',
  ttLuyKeNam: 'Thanh toán năm nay đến ngày chốt (gồm tạm ứng)',
  noPhieuGia: 'Nợ trên phiếu giá tại ngày chốt',
};

export type OpeningAmounts = Record<OpeningDbKey, Money>;

export interface OpeningBalance extends OpeningAmounts {
  id: string;
  projectId: string;
  /** YYYY-MM-DD */
  cutoffIso: string;
}

/** Kiểm số đầu kỳ trước khi lưu: không âm; hoàn ứng không vượt đã nhận; nợ phiếu giá không vượt doanh thu tích lũy. */
export function validateOpening(cutoffIso: string, a: OpeningAmounts): void {
  for (const [api, db] of Object.entries(OPENING_FIELDS) as [OpeningApiKey, OpeningDbKey][]) {
    if (a[db] < 0n) throw new BadRequestException(`${OPENING_LABELS[api]} không được âm.`);
  }
  if (a.advanceRecoveredBeforeYear > a.advanceReceivedBeforeYear) {
    throw new BadRequestException('Tạm ứng đã hoàn đến hết năm trước không được lớn hơn tạm ứng đã nhận đến hết năm trước.');
  }
  if (a.advanceRecoveredBeforeYear + a.advanceRecoveredInYear > a.advanceReceivedBeforeYear + a.advanceReceivedInYear) {
    throw new BadRequestException('Tổng hoàn ứng đến ngày chốt không được lớn hơn tổng tạm ứng đã nhận.');
  }
  if (a.unpaidOnInvoices > a.revenueBeforeYear + a.revenueInYear) {
    throw new BadRequestException('Nợ trên phiếu giá không được lớn hơn doanh thu nghiệm thu tích lũy.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoffIso)) throw new BadRequestException('Ngày chốt không hợp lệ.');
}

export type OpeningMode = 'KHONG_AP_DUNG' | 'CUNG_NAM' | 'NAM_SAU';

/** Số đầu kỳ áp dụng thế nào cho báo cáo năm `year`, đến ngày `toIso`. */
export function openingMode(cutoffIso: string, year: number, toIso: string): OpeningMode {
  if (toIso < cutoffIso) return 'KHONG_AP_DUNG';
  const cutoffYear = Number(cutoffIso.slice(0, 4));
  if (year === cutoffYear) return 'CUNG_NAM';
  return year > cutoffYear ? 'NAM_SAU' : 'KHONG_AP_DUNG';
}

export interface OpeningSplit {
  before: Money;
  inYear: Money;
}

/** Xếp một cặp (trước năm, năm nay của năm chốt) vào (trước năm, trong năm) của năm báo cáo. */
export function splitOpening(mode: OpeningMode, beforeYear: Money, cutoffYearAmount: Money): OpeningSplit {
  if (mode === 'CUNG_NAM') return { before: beforeYear, inYear: cutoffYearAmount };
  if (mode === 'NAM_SAU') return { before: beforeYear + cutoffYearAmount, inYear: 0n };
  return { before: 0n, inYear: 0n };
}

/** Phần đầu kỳ của báo cáo tổng hợp năm (M32-9): cùng cấu trúc với `ProjectFigures` (trừ giá trị hợp đồng). */
export interface OpeningAnnual {
  output: OpeningSplit;
  revenue: OpeningSplit;
  advanceIn: OpeningSplit;
  advanceOut: OpeningSplit;
  /** Tiền đã thu phân bổ vào doanh thu đầu kỳ = doanh thu tích lũy đầu kỳ − nợ trên phiếu giá đầu kỳ. */
  collected: Money;
}

export function openingAnnual(o: OpeningBalance, year: number, toIso: string): OpeningAnnual | null {
  const mode = openingMode(o.cutoffIso, year, toIso);
  if (mode === 'KHONG_AP_DUNG') return null;
  return {
    output: splitOpening(mode, o.outputBeforeYear, o.outputInYear),
    revenue: splitOpening(mode, o.revenueBeforeYear, o.revenueInYear),
    advanceIn: splitOpening(mode, o.advanceReceivedBeforeYear, o.advanceReceivedInYear),
    advanceOut: splitOpening(mode, o.advanceRecoveredBeforeYear, o.advanceRecoveredInYear),
    collected: o.revenueBeforeYear + o.revenueInYear - o.unpaidOnInvoices,
  };
}

/** Phần đầu kỳ của báo cáo thanh toán – tạm ứng theo tháng (M32-10). `month` = tháng nhận số năm nay (tháng của ngày chốt) hoặc null. */
export interface OpeningMonthly {
  ttTruoc: Money;
  ttThang: Money;
  tuTong: Money;
  tuDaTruTruoc: Money;
  huThang: Money;
  month: number | null;
}

export function openingMonthly(o: OpeningBalance, year: number, toIso: string): OpeningMonthly | null {
  const mode = openingMode(o.cutoffIso, year, toIso);
  if (mode === 'KHONG_AP_DUNG') return null;
  const pay = splitOpening(mode, o.paymentBeforeYear, o.paymentInYear);
  const rec = splitOpening(mode, o.advanceRecoveredBeforeYear, o.advanceRecoveredInYear);
  return {
    ttTruoc: pay.before,
    ttThang: pay.inYear,
    tuTong: o.advanceAgreedTotal,
    tuDaTruTruoc: rec.before,
    huThang: rec.inYear,
    month: mode === 'CUNG_NAM' ? Number(o.cutoffIso.slice(5, 7)) : null,
  };
}

/** Chứng từ phần mềm có được cộng không: chỉ khi sau ngày chốt (hoặc dự án không có số đầu kỳ đã duyệt). */
export function afterCutoff(dateIso: string, cutoffIso: string | null): boolean {
  return cutoffIso === null || dateIso > cutoffIso;
}

/**
 * M32-16e (docs/66 mục 7; docs/67 mục 4.5): quy số đầu kỳ (sau thuế) về TRƯỚC thuế để cộng vào ô tính trước thuế của phần mềm (đã nghiệm
 * thu ở Tổng quan, sản lượng). Số đầu kỳ nhập theo dự án nên chỉ quy được khi mọi hợp đồng nhận thầu của dự án cùng một thuế suất:
 * - không có hợp đồng nhận thầu, hoặc thuế suất chưa khai (null): giữ nguyên số (như `withVat` coi null là không cộng thuế);
 * - cùng một thuế suất t (phần vạn): số × 10.000 / (10.000 + t), làm tròn nửa lên đến đồng (DEFAULT_ROUNDING — quy tắc làm tròn chuẩn
 *   khi hợp đồng không ghi khác; số đầu kỳ không gắn một hợp đồng nào);
 * - các hợp đồng khác thuế suất: trả null — không quy được, nơi gọi KHÔNG cộng và ghi chú cho người xem (không đoán tỷ trọng).
 */
export function openingBeforeVat(amount: Money, vatRatesBp: readonly (number | null)[]): Money | null {
  const rates = new Set(vatRatesBp);
  if (rates.size > 1) return null;
  const [rate] = [...rates];
  if (rate === undefined || rate === null || rate === 0) return amount;
  return roundMoney(amount * 10_000n, 10_000n + BigInt(rate));
}

/** Phần sản lượng năm nay đến ngày chốt (sau thuế) được cộng vào lũy kế năm `year` đến ngày `toIso`: chỉ khi cùng năm chốt. */
export function openingOutputInYear(o: Pick<OpeningBalance, 'cutoffIso' | 'outputInYear'>, year: number, toIso: string): Money {
  return openingMode(o.cutoffIso, year, toIso) === 'CUNG_NAM' ? o.outputInYear : 0n;
}

const fmtMoney = (value: Money): string => value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fmtIso = (isoDate: string): string => isoDate.split('-').reverse().join('/');

/**
 * M32-16f (docs/66 mục 7; docs/67 mục 4.5): kiểm các dòng phân bổ một lần thu vào NỢ TRÊN PHIẾU GIÁ ĐẦU KỲ (không có kỳ thanh toán trong
 * phần mềm cho các phiếu giá trước ngày chốt):
 * - chỉ tiền THU (hợp đồng nhận thầu), vào số đầu kỳ của chính dự án đó, số đầu kỳ đã duyệt;
 * - ngày thu phải SAU ngày chốt (tiền đến ngày chốt đã nằm trong số đầu kỳ);
 * - tổng đã phân bổ vào nợ đầu kỳ (mọi lần thu còn hiệu lực của dự án, mọi hợp đồng) không vượt nợ trên phiếu giá đầu kỳ.
 * Số phân bổ là phần của 368 (số đầu kỳ đã là phần của 368) — không chia liên danh lại.
 */
export function openingAllocationProblems(args: {
  rows: readonly { openingBalanceId?: string | null; amount: Money }[];
  entry: { projectId: string; direction: string; dateIso: string };
  opening: { id: string; projectId: string; status: string; cutoffIso: string; unpaidOnInvoices: Money } | null;
  otherAllocated: Money;
}): string[] {
  const targeted = args.rows.filter((r) => r.openingBalanceId);
  if (!targeted.length) return [];
  const o = args.opening;
  if (args.entry.direction !== 'THU') return ['Chỉ tiền thu của hợp đồng nhận thầu mới trả cho nợ phiếu giá đầu kỳ.'];
  if (!o || o.projectId !== args.entry.projectId || targeted.some((r) => r.openingBalanceId !== o.id)) return ['Không tìm thấy số liệu đầu kỳ của dự án này để phân bổ.'];
  const problems: string[] = [];
  if (o.status !== 'DA_DUYET') problems.push('Số liệu đầu kỳ của dự án chưa được kế toán trưởng duyệt nên chưa phân bổ tiền thu vào nợ đầu kỳ được.');
  if (args.entry.dateIso <= o.cutoffIso) problems.push(`Lần thu ngày ${fmtIso(args.entry.dateIso)} không sau ngày chốt ${fmtIso(o.cutoffIso)}: tiền thu đến ngày chốt đã nằm trong số đầu kỳ.`);
  const total = args.otherAllocated + targeted.reduce((sum, r) => sum + r.amount, 0n);
  if (total > o.unpaidOnInvoices) problems.push(`Tổng tiền thu phân bổ vào nợ phiếu giá đầu kỳ là ${fmtMoney(total)} đồng, vượt nợ trên phiếu giá đầu kỳ ${fmtMoney(o.unpaidOnInvoices)} đồng.`);
  return problems;
}

/** M32-16f: sửa số đầu kỳ khi đã có tiền thu phân bổ vào nợ đầu kỳ — nợ mới không nhỏ hơn số đã phân bổ, ngày chốt mới trước mọi lần thu đó. */
export function openingEditProblems(cutoffIso: string, unpaidOnInvoices: Money, allocated: Money, earliestAllocatedIso: string | null): string[] {
  const problems: string[] = [];
  if (allocated > unpaidOnInvoices) problems.push(`Đã có ${fmtMoney(allocated)} đồng tiền thu phân bổ vào nợ phiếu giá đầu kỳ, nên nợ trên phiếu giá không được nhỏ hơn số đó (gỡ phân bổ ở sổ thu chi trước).`);
  if (earliestAllocatedIso && earliestAllocatedIso <= cutoffIso) problems.push(`Đã có lần thu ngày ${fmtIso(earliestAllocatedIso)} phân bổ vào nợ đầu kỳ, nên ngày chốt phải trước ngày đó.`);
  return problems;
}
