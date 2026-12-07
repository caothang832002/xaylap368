// M5-1 (docs/44 mục 2, 3; PL-10 theo GPT, CHƯA ĐỐI CHIẾU bản gốc) — hàm thuần cho nghĩa vụ hóa đơn, hóa đơn, thu chi, phân bổ.
// - Tiền là số nguyên đồng (bigint). Thuế trên hóa đơn = giá trị trước thuế × thuế suất phần vạn, tính trên TỔNG hóa đơn rồi
//   làm tròn MỘT lần bằng quy tắc làm tròn ghi trong hợp đồng (docs/40 mục 4.2); người nhập ghi số khác thì giữ số trên hóa đơn
//   và cảnh báo.
// - Hạn lập hóa đơn lấy từ `params` của quy tắc PL-10-HAN-LAP-HOA-DON, không viết cứng. Quá hạn chỉ cảnh báo.
// - Giá trị còn hiệu lực của một hóa đơn = chính nó + các hóa đơn điều chỉnh trỏ về nó; hóa đơn đã hủy hoặc đã bị thay thế = 0.
// - Phân bổ: không vượt số tiền của lần thu chi, không vượt giá trị còn hiệu lực của hóa đơn, không vượt giá trị của kỳ thanh
//   toán. Tiền phân bổ vào hóa đơn gắn với một kỳ cũng tính là đã thu của kỳ đó. Phần thừa là "thu trước chưa phân bổ".
import { applyRate, type Money, type RoundingRule } from '../money/money.js';
import { daysBetween } from '../reminders/reminders.js';

export const PL10_DUE_RULE_CODE = 'PL-10-HAN-LAP-HOA-DON';

const DAY_MS = 86_400_000;

/** Hạn lập hóa đơn = ngày phát sinh + số ngày trong quy tắc. Tham số thiếu hoặc sai thì không có hạn (null), không đoán. */
export function invoiceDueDate(arisen: Date, params: unknown): Date | null {
  const days = (params as { soNgayToiDaSauNghiemThu?: unknown } | null)?.soNgayToiDaSauNghiemThu;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 0 || days > 3650) return null;
  return new Date(arisen.getTime() + days * DAY_MS);
}

/** Thuế tính theo thuế suất: trên tổng hóa đơn, làm tròn một lần theo quy tắc làm tròn của hợp đồng. */
export function expectedVat(beforeTax: Money, vatRateBp: number | null, rule: RoundingRule): Money {
  return vatRateBp === null ? 0n : applyRate(beforeTax, vatRateBp, rule);
}

export type InvoiceKindValue = 'GOC' | 'DIEU_CHINH' | 'THAY_THE';

export interface InvoiceRow {
  id: string;
  kind: InvoiceKindValue;
  number: string;
  originalInvoiceId: string | null;
  replacedById: string | null;
  cancelledAt: Date | null;
  amountBeforeTax: Money;
  vatAmount: Money;
  totalAmount: Money;
  obligationId: string | null;
  paymentPeriodId: string | null;
}

export interface EffectiveInvoice {
  id: string;
  /** Còn hiệu lực: chưa hủy, chưa bị thay thế. */
  live: boolean;
  beforeTax: Money;
  vat: Money;
  total: Money;
  adjustmentIds: string[];
}

/** Giá trị còn hiệu lực theo từng hóa đơn "gốc" (loại GOC hoặc THAY_THE), đã cộng các hóa đơn điều chỉnh chưa hủy. */
export function effectiveInvoices(rows: readonly InvoiceRow[]): Map<string, EffectiveInvoice> {
  const result = new Map<string, EffectiveInvoice>();
  for (const row of rows) {
    if (row.kind === 'DIEU_CHINH') continue;
    const live = !row.cancelledAt && !row.replacedById;
    result.set(row.id, { id: row.id, live, beforeTax: live ? row.amountBeforeTax : 0n, vat: live ? row.vatAmount : 0n, total: live ? row.totalAmount : 0n, adjustmentIds: [] });
  }
  for (const row of rows) {
    if (row.kind !== 'DIEU_CHINH' || row.cancelledAt || !row.originalInvoiceId) continue;
    const root = result.get(row.originalInvoiceId);
    if (!root || !root.live) continue;
    root.beforeTax += row.amountBeforeTax;
    root.vat += row.vatAmount;
    root.total += row.totalAmount;
    root.adjustmentIds.push(row.id);
  }
  return result;
}

export type ObligationStatusValue = 'CHO_LAP' | 'DA_LAP' | 'MIEN';

export interface ObligationState {
  /** HET_CAN_CU: biên bản đã bị thay bằng phiên bản không còn tính là đã nghiệm thu. */
  trangThai: ObligationStatusValue | 'HET_CAN_CU';
  soHoaDon: number;
  daLapTruocThue: Money;
  daLapThue: Money;
  daLapSauThue: Money;
  quaHan: boolean;
  soNgayQuaHan: number | null;
}

/** Trạng thái lưu của nghĩa vụ: miễn giữ nguyên; có hóa đơn còn hiệu lực gắn vào thì đã lập; ngược lại chờ lập. */
export function obligationStatus(current: ObligationStatusValue, liveInvoiceCount: number): ObligationStatusValue {
  if (current === 'MIEN') return 'MIEN';
  return liveInvoiceCount > 0 ? 'DA_LAP' : 'CHO_LAP';
}

/**
 * Trạng thái hiển thị của một nghĩa vụ. Quá hạn khi còn chờ lập và hôm nay đã qua hạn lập (PL-10): CHỈ CẢNH BÁO.
 * Phần mềm không tự kết luận hóa đơn đã lập đủ hay thiếu so với giá trị nghiệm thu (đơn giá gồm thuế hay chưa: docs/43 mục 9).
 */
export function obligationState(
  obligation: { id: string; status: ObligationStatusValue; dueDate: Date | null; supersededAt: Date | null },
  invoices: readonly InvoiceRow[],
  today: Date,
): ObligationState {
  const effective = effectiveInvoices(invoices);
  const linked = invoices.filter((i) => i.kind !== 'DIEU_CHINH' && i.obligationId === obligation.id).map((i) => effective.get(i.id)!).filter((e) => e.live);
  const stored = obligationStatus(obligation.status, linked.length);
  const overdueDays = stored === 'CHO_LAP' && !obligation.supersededAt && obligation.dueDate ? daysBetween(obligation.dueDate, today) : 0;
  return {
    trangThai: obligation.supersededAt ? 'HET_CAN_CU' : stored,
    soHoaDon: linked.length,
    daLapTruocThue: linked.reduce((sum, e) => sum + e.beforeTax, 0n),
    daLapThue: linked.reduce((sum, e) => sum + e.vat, 0n),
    daLapSauThue: linked.reduce((sum, e) => sum + e.total, 0n),
    quaHan: overdueDays > 0,
    soNgayQuaHan: overdueDays > 0 ? overdueDays : null,
  };
}

export interface AllocationRow {
  invoiceId: string | null;
  paymentPeriodId: string | null;
  /** M32-16f: phân bổ vào nợ trên phiếu giá đầu kỳ của dự án (không gắn hóa đơn, kỳ). Giới hạn kiểm ở `openingAllocationProblems`. */
  openingBalanceId?: string | null;
  amount: Money;
}

export interface LedgerTotals {
  /** Đã phân bổ vào từng hóa đơn. */
  invoiceAllocated: Map<string, Money>;
  /** Đã thu (chi) của từng kỳ: phân bổ thẳng vào kỳ + phân bổ vào hóa đơn gắn với kỳ đó. */
  periodPaid: Map<string, Money>;
}

function add(map: Map<string, Money>, key: string, amount: Money): void {
  map.set(key, (map.get(key) ?? 0n) + amount);
}

export function ledgerTotals(invoices: readonly InvoiceRow[], allocations: readonly AllocationRow[]): LedgerTotals {
  const periodOfInvoice = new Map(invoices.map((i) => [i.id, i.paymentPeriodId]));
  const invoiceAllocated = new Map<string, Money>();
  const periodPaid = new Map<string, Money>();
  for (const a of allocations) {
    if (a.invoiceId) {
      add(invoiceAllocated, a.invoiceId, a.amount);
      const period = periodOfInvoice.get(a.invoiceId);
      if (period) add(periodPaid, period, a.amount);
    } else if (a.paymentPeriodId) {
      add(periodPaid, a.paymentPeriodId, a.amount);
    }
  }
  return { invoiceAllocated, periodPaid };
}

export interface PeriodValue {
  periodNo: number;
  /** Giá trị phải thu (trả) của kỳ: giá trị được chấp nhận, chưa có thì giá trị đề nghị; null = kỳ chưa trình duyệt hoặc đã hủy. */
  value: Money | null;
}

const fmt = (value: Money): string => value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/**
 * Kiểm tra bộ phân bổ MỚI của một lần thu chi. `others` là phân bổ của các lần thu chi khác còn hiệu lực trên cùng hợp đồng.
 * Trả về danh sách lỗi (rỗng = hợp lệ).
 */
export function allocationProblems(args: {
  entryAmount: Money;
  proposed: readonly AllocationRow[];
  others: readonly AllocationRow[];
  invoices: readonly InvoiceRow[];
  periods: ReadonlyMap<string, PeriodValue>;
}): string[] {
  const problems: string[] = [];
  const invoiceById = new Map(args.invoices.map((i) => [i.id, i]));
  const effective = effectiveInvoices(args.invoices);
  const seen = new Set<string>();
  let total = 0n;
  for (const [index, a] of args.proposed.entries()) {
    const line = `Dòng phân bổ ${index + 1}`;
    if ([a.invoiceId, a.paymentPeriodId, a.openingBalanceId].filter(Boolean).length !== 1) {
      problems.push(`${line}: phải chọn đúng một đích — một hóa đơn, một kỳ thanh toán hoặc nợ phiếu giá đầu kỳ.`);
      continue;
    }
    if (a.amount <= 0n) problems.push(`${line}: số tiền phân bổ phải lớn hơn 0.`);
    const key = a.invoiceId ? `hd:${a.invoiceId}` : a.paymentPeriodId ? `ky:${a.paymentPeriodId}` : `dk:${a.openingBalanceId}`;
    if (seen.has(key)) problems.push(`${line}: đích phân bổ bị lặp; hãy gộp vào một dòng.`);
    seen.add(key);
    total += a.amount;
    if (a.invoiceId) {
      const invoice = invoiceById.get(a.invoiceId);
      if (!invoice) problems.push(`${line}: không tìm thấy hóa đơn của hợp đồng này.`);
      else if (invoice.kind === 'DIEU_CHINH') problems.push(`${line}: không phân bổ vào hóa đơn điều chỉnh; hãy phân bổ vào hóa đơn gốc số ${invoiceById.get(invoice.originalInvoiceId ?? '')?.number ?? '?'}.`);
      else if (!effective.get(invoice.id)?.live) problems.push(`${line}: hóa đơn số ${invoice.number} đã hủy hoặc đã bị thay thế.`);
    } else if (a.paymentPeriodId) {
      const period = args.periods.get(a.paymentPeriodId!);
      if (!period) problems.push(`${line}: không tìm thấy kỳ thanh toán của hợp đồng này.`);
      else if (period.value === null) problems.push(`${line}: kỳ ${period.periodNo} chưa trình duyệt hoặc đã hủy nên chưa có giá trị để phân bổ.`);
    }
  }
  if (total > args.entryAmount) problems.push(`Tổng phân bổ ${fmt(total)} đồng vượt số tiền của lần thu chi ${fmt(args.entryAmount)} đồng.`);
  if (problems.length) return problems;

  const totals = ledgerTotals(args.invoices, [...args.others, ...args.proposed]);
  const touchedPeriods = new Set<string>();
  for (const a of args.proposed) {
    if (a.invoiceId) {
      const invoice = invoiceById.get(a.invoiceId)!;
      const cap = effective.get(invoice.id)!.total;
      const allocated = totals.invoiceAllocated.get(invoice.id) ?? 0n;
      if (allocated > cap) problems.push(`Tổng phân bổ vào hóa đơn số ${invoice.number} là ${fmt(allocated)} đồng, vượt giá trị còn hiệu lực ${fmt(cap)} đồng của hóa đơn.`);
      if (invoice.paymentPeriodId) touchedPeriods.add(invoice.paymentPeriodId);
    } else if (a.paymentPeriodId) {
      touchedPeriods.add(a.paymentPeriodId);
    }
  }
  for (const periodId of touchedPeriods) {
    const period = args.periods.get(periodId);
    if (!period || period.value === null) continue; // hóa đơn gắn với kỳ chưa có giá trị: chỉ áp trần của hóa đơn
    const paid = totals.periodPaid.get(periodId) ?? 0n;
    if (paid > period.value) problems.push(`Tổng tiền tính cho kỳ ${period.periodNo} (kể cả qua hóa đơn gắn với kỳ) là ${fmt(paid)} đồng, vượt giá trị của kỳ ${fmt(period.value)} đồng.`);
  }
  return problems;
}

/** Phần chưa phân bổ của một lần thu chi ("thu trước chưa phân bổ"). */
export function unallocated(entryAmount: Money, allocations: readonly { amount: Money }[]): Money {
  return entryAmount - allocations.reduce((sum, a) => sum + a.amount, 0n);
}
