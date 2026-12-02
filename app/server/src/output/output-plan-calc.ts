// M21-2 (docs/54 mục 3.2, 4.1): hàm thuần của kế hoạch sản lượng.
// - Giá trị dòng có dòng BOQ = khối lượng × đơn giá của phiên bản hợp đồng hiệu lực NGÀY ĐẦU THÁNG, làm tròn MỘT lần theo quy tắc làm
//   tròn của hợp đồng (`roundingRuleOf`, module tiền `lineAmount`). Dòng chỉ có hạng mục: người lập nhập số nguyên đồng.
// - Khởi tạo từ tiến độ M12: dùng ĐÚNG hàm chia theo ngày làm việc dùng chung với M12-13 (`splitQuantityByMonths`): các tháng trước làm
//   tròn xuống 0,0001, phần lẻ dồn tháng cuối của công việc. Đây là cách chia do phần mềm chọn, chỉ là điểm khởi đầu.
// - Quý, năm là phép cộng các tháng, không lưu.
// - Kiểm tra chỉ CẢNH BÁO, không chặn: vượt khối lượng hợp đồng hiện hành, tháng ngoài thời hạn hợp đồng, hạng mục đang có lệnh dừng (PL-08).
import { normalizeText } from '../boq/readers/text.js';
import type { CellValue } from '../boq/readers/types.js';
import { formatQuantity, lineAmount, parseMoneyText, parseQuantity, type Money, type RoundingRule } from '../money/money.js';
import { splitQuantityByMonths } from '../schedule/period-plan-calc.js';
import type { WorkCalendar } from '../schedule/schedule-calc.js';

export const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

/** Ngày đầu tháng (UTC, kiểu ngày như các cột @db.Date). */
export function firstDayOfMonth(year: number, month: number): Date {
  return new Date(Date.UTC(year, month - 1, 1));
}

/** Ngày cuối tháng. */
export function lastDayOfMonth(year: number, month: number): Date {
  return new Date(Date.UTC(year, month, 0));
}

/** Quý (1..4) của tháng (1..12). */
export const quarterOf = (month: number) => Math.floor((month - 1) / 3) + 1;

/** Giá trị kế hoạch của một dòng có dòng BOQ: khối lượng (× 10.000) × đơn giá, làm tròn một lần theo quy tắc của hợp đồng. */
export function planLineAmount(quantity: bigint, unitPrice: Money, rule: RoundingRule): Money {
  return lineAmount(quantity, unitPrice, rule);
}

export interface ScheduleQuantityInput {
  taskId: string;
  plannedStart: Date;
  plannedEnd: Date;
  wbsNodeId: string | null;
  boqLineKey: string;
  /** Khối lượng của công việc trên dòng BOQ (× 10.000). */
  quantity: bigint;
}

export interface MonthSlice {
  taskId: string;
  month: number;
  wbsNodeId: string | null;
  boqLineKey: string;
  quantity: bigint;
}

/**
 * Chia khối lượng từng (công việc × dòng BOQ) của tiến độ cho các tháng theo số ngày làm việc (hàm dùng chung với M12-13), rồi chỉ giữ
 * các tháng thuộc `year`. Tổng các tháng của mọi năm luôn bằng đúng khối lượng công việc.
 */
export function splitScheduleIntoMonths(calendar: WorkCalendar, items: readonly ScheduleQuantityInput[], year: number): MonthSlice[] {
  const out: MonthSlice[] = [];
  for (const item of items) {
    if (item.quantity <= 0n) continue;
    const slices = splitQuantityByMonths(calendar, { plannedStart: item.plannedStart, plannedEnd: item.plannedEnd, plannedQuantity: item.quantity });
    for (const s of slices) {
      if (s.quantity <= 0n || s.period.from.getUTCFullYear() !== year) continue;
      out.push({ taskId: item.taskId, month: s.period.from.getUTCMonth() + 1, wbsNodeId: item.wbsNodeId, boqLineKey: item.boqLineKey, quantity: s.quantity });
    }
  }
  return out;
}

/**
 * Cảnh báo vượt khối lượng hợp đồng (mục 4.1, không chặn): kế hoạch của dòng BOQ trong năm này + kế hoạch đã duyệt của các năm sau
 * + khối lượng đã thực hiện các năm trước (nhật ký đã xác nhận) > khối lượng của phiên bản hợp đồng hiện hành.
 * (Các năm trước tính theo thực hiện, không theo kế hoạch, để không đếm hai lần.)
 */
export function overContractQuantityWarnings(input: {
  plannedThisYear: ReadonlyMap<string, bigint>;
  plannedOtherYears: ReadonlyMap<string, bigint>;
  doneBeforeYear: ReadonlyMap<string, bigint>;
  contractQuantity: ReadonlyMap<string, { quantity: bigint; label: string }>;
}): string[] {
  const warnings: string[] = [];
  for (const [key, planned] of input.plannedThisYear) {
    const contract = input.contractQuantity.get(key);
    if (!contract) {
      warnings.push(`Dòng BOQ ${key} không có trong phiên bản hợp đồng hiện hành.`);
      continue;
    }
    const total = planned + (input.plannedOtherYears.get(key) ?? 0n) + (input.doneBeforeYear.get(key) ?? 0n);
    if (total > contract.quantity) {
      warnings.push(
        `Dòng ${contract.label}: kế hoạch lũy kế ${formatQuantity(total)} (gồm đã thực hiện các năm trước và kế hoạch các năm khác) vượt khối lượng hợp đồng hiện hành ${formatQuantity(contract.quantity)}.`,
      );
    }
  }
  return warnings;
}

/** Tháng kế hoạch nằm ngoài thời hạn hợp đồng [bắt đầu, ngày mốc hoàn thành hiện hành M11] → cảnh báo. */
export function monthsOutsideTerm(year: number, months: Iterable<number>, start: Date | null, end: Date | null): number[] {
  const out = new Set<number>();
  for (const m of months) {
    if (start && lastDayOfMonth(year, m) < start) out.add(m);
    if (end && firstDayOfMonth(year, m) > end) out.add(m);
  }
  return [...out].sort((a, b) => a - b);
}

export interface MonthTotals {
  thang: number;
  giaTri: Money;
}

/** Cộng tháng → quý → năm. */
export function rollUp(byMonth: ReadonlyMap<number, Money>): { thang: MonthTotals[]; quy: { quy: number; giaTri: Money }[]; nam: Money } {
  const thang = MONTHS.map((m) => ({ thang: m, giaTri: byMonth.get(m) ?? 0n }));
  const quy = [1, 2, 3, 4].map((q) => ({ quy: q, giaTri: thang.filter((t) => quarterOf(t.thang) === q).reduce((s, t) => s + t.giaTri, 0n) }));
  return { thang, quy, nam: thang.reduce((s, t) => s + t.giaTri, 0n) };
}

// ---------------------------------------------------------------- Đọc bảng Excel (mẫu của phần mềm, không phải mẫu nhà nước)

type Sheet = { name: string; rows: readonly (readonly CellValue[])[] };

const PLAN_HEADERS = {
  month: ['thang'],
  wbs: ['ma hang muc', 'hang muc'],
  boq: ['ma dong boq', 'ma hieu', 'dong boq'],
  quantity: ['khoi luong'],
  amount: ['gia tri', 'so tien', 'thanh tien'],
  crew: ['ma to doi', 'to doi'],
  note: ['ghi chu', 'dien giai'],
} as const;
type PlanKey = keyof typeof PLAN_HEADERS;

export interface PlanFileRow {
  rowNumber: number;
  month: number | null;
  monthText: string;
  wbs: string;
  boq: string;
  quantity: bigint | null;
  quantityText: string;
  amount: Money | null;
  amountText: string;
  crew: string;
  note: string;
}

const text = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v).trim());

function cellQuantity(v: CellValue | undefined): bigint | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? parseQuantity(v.toFixed(4)) : null;
  return parseQuantity(String(v).trim().replace(/\s/g, '').replace(',', '.'));
}

function cellMoney(v: CellValue | undefined): Money | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isSafeInteger(v) ? BigInt(v) : null;
  return parseMoneyText(String(v));
}

function cellMonth(v: CellValue | undefined): number | null {
  const t = text(v);
  if (!/^\d{1,2}$/.test(t)) return null;
  const m = Number(t);
  return m >= 1 && m <= 12 ? m : null;
}

/** Tìm bảng kế hoạch trong tệp: bắt buộc cột "Tháng"; các cột khác nếu có. */
export function findPlanTable(sheets: readonly Sheet[]): { sheetName: string; rows: PlanFileRow[] } | null {
  const keys = Object.keys(PLAN_HEADERS) as PlanKey[];
  for (const sheet of sheets) {
    for (let r = 0; r < Math.min(sheet.rows.length, 40); r++) {
      const headers = sheet.rows[r].map((c) => normalizeText(c));
      const columns = {} as Record<PlanKey, number>;
      const used = new Set<number>();
      for (const key of keys) {
        const index = headers.findIndex((h, i) => !used.has(i) && PLAN_HEADERS[key].some((s) => h === s || h.startsWith(`${s} `) || h.startsWith(`${s}(`)));
        columns[key] = index;
        if (index >= 0) used.add(index);
      }
      if (columns.month < 0 || (columns.quantity < 0 && columns.amount < 0)) continue;
      const get = (cells: readonly CellValue[], k: PlanKey) => (columns[k] >= 0 ? cells[columns[k]] : undefined);
      const rows = sheet.rows
        .slice(r + 1)
        .map((cells, i) => ({
          rowNumber: r + 2 + i,
          month: cellMonth(get(cells, 'month')),
          monthText: text(get(cells, 'month')),
          wbs: text(get(cells, 'wbs')),
          boq: text(get(cells, 'boq')),
          quantity: cellQuantity(get(cells, 'quantity')),
          quantityText: text(get(cells, 'quantity')),
          amount: cellMoney(get(cells, 'amount')),
          amountText: text(get(cells, 'amount')),
          crew: text(get(cells, 'crew')),
          note: text(get(cells, 'note')),
        }))
        .filter((row) => row.monthText !== '' || row.wbs !== '' || row.boq !== '' || row.quantityText !== '' || row.amountText !== '' || row.crew !== '' || row.note !== '');
      return { sheetName: sheet.name, rows };
    }
  }
  return null;
}
