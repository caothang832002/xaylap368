// M17-2b (docs/51 mục M17.4 "Chuyển trúng thành dự án", mục 9.19; kiểm thử M17 số 3 phần BOQ, dự toán): hàm thuần dựng BOQ phiên bản gốc
// nháp và dự toán nội bộ nháp (M12) từ giá dự thầu của phương án đã nộp. Tiền là số nguyên đồng; làm tròn nửa lên theo dòng đến đồng
// (quy tắc mặc định của module tiền — hợp đồng nháp chưa có quy tắc riêng, người có quyền sửa ở M1 trước khi ký).
// Phiên tự động tự quyết (cần 368 xác nhận, ghi ở docs/51 mục 9.19):
// - Đơn giá BOQ = đơn giá trực tiếp của dòng + chi phí chung + dự phòng + lợi nhuận theo tỷ lệ của phương án (trước thuế), làm tròn theo
//   dòng; thành tiền = khối lượng × đơn giá BOQ, làm tròn theo dòng. Giảm giá khi nộp và thuế không chia vào dòng: tổng BOQ có thể lệch giá
//   trúng, phần lệch trả về để người lập xử lý (hợp đồng còn NHÁP).
// - Dự toán nội bộ chỉ lấy chi phí trực tiếp theo phân tích (không có chi phí chung, dự phòng, lợi nhuận): mỗi dòng giá dự thầu × mỗi loại
//   chi phí có số tiền khác 0 là một dòng dự toán, khoản mục theo ánh xạ cấu hình `dauThau.khoanMucTheoLoai`, gắn `boqLineKey` của dòng BOQ.
import { applyRate, lineAmount, sumMoney, type Money } from '../money/money.js';
import { COST_KINDS, type CostKind, type EstimateTotals, type Rates } from './estimate-calc.js';

/** Đơn giá đưa vào BOQ hợp đồng: đơn giá trực tiếp cộng chi phí chung, dự phòng, lợi nhuận (trước thuế), làm tròn đến đồng. */
export function contractUnitPrice(directUnitPrice: Money, rates: Rates): Money {
  const markupBp = (rates.overheadBp ?? 0) + (rates.contingencyBp ?? 0) + (rates.profitBp ?? 0);
  return directUnitPrice + applyRate(directUnitPrice, markupBp);
}

export interface HandoverLineInput {
  code: string;
  content: string;
  unit: string | null;
  /** Khối lượng × 10.000 (4 chữ số lẻ). */
  quantity: bigint;
  wbsName: string | null;
}

export interface HandoverBoqLine {
  code: string;
  description: string;
  unit: string | null;
  quantity: bigint;
  unitPrice: Money;
  amount: Money;
  section: string | null;
  sortOrder: number;
}

export interface HandoverBudgetLine {
  /** Chỉ số dòng BOQ tương ứng (để gắn boqLineKey). */
  boqIndex: number;
  kind: CostKind;
  costCode: string;
  amount: Money;
  quantity: bigint;
  note: string;
}

export interface HandoverPlan {
  boq: HandoverBoqLine[];
  boqTotal: Money;
  budget: HandoverBudgetLine[];
  budgetTotal: Money;
  /** Khoản mục cần có trong danh mục (chỉ của loại có số tiền). */
  costCodesNeeded: string[];
}

export function handoverPlan(lines: readonly HandoverLineInput[], totals: EstimateTotals, rates: Rates, mapping: Readonly<Record<CostKind, string>>): HandoverPlan {
  const boq: HandoverBoqLine[] = [];
  const budget: HandoverBudgetLine[] = [];
  lines.forEach((l, i) => {
    const r = totals.dong[i]!;
    const unitPrice = contractUnitPrice(r.donGia, rates);
    boq.push({ code: l.code, description: l.content, unit: l.unit, quantity: l.quantity, unitPrice, amount: lineAmount(l.quantity, unitPrice), section: l.wbsName, sortOrder: i });
    for (const kind of COST_KINDS) {
      const amount = r.theoLoai[kind];
      if (amount === 0n) continue;
      budget.push({ boqIndex: i, kind, costCode: mapping[kind], amount, quantity: l.quantity, note: `Từ giá dự thầu, dòng ${l.code}` });
    }
  });
  return {
    boq,
    boqTotal: sumMoney(boq.map((b) => b.amount)),
    budget,
    budgetTotal: sumMoney(budget.map((b) => b.amount)),
    costCodesNeeded: [...new Set(budget.map((b) => b.costCode))].sort(),
  };
}
