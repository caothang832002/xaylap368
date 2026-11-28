// M12-6 (docs/48 mục 4.6; kiểm thử 11): hàm thuần của báo cáo dự toán – cam kết – thực tế – đã trả theo ô (hạng mục × khoản mục),
// cộng dần lên cây hạng mục và cây khoản mục.
// - Còn lại = dự toán − thực tế; dự báo cuối = thực tế + cam kết; % thực hiện = thực tế ÷ dự toán, phần vạn, làm tròn MỘT lần
//   (nửa lên — module tiền). Đây là số quản trị nội bộ, không phải số của hợp đồng.
// - Cảnh báo (ngưỡng cấu hình `chiPhi`): % thực hiện ≥ ngưỡng "sắp vượt" → VANG; ≥ ngưỡng "vượt" hoặc dự báo cuối > dự toán → DO.
//   Ô có thực tế mà không có dự toán → "ngoài dự toán" (không tính %).
// - Che (mục 4.8): phần thầu phụ chỉ hiện cho người có XEM_DON_GIA_GIAO_THAU — một số nào có lẫn phần thầu phụ mà người xem không
//   được xem thì trả null (kể cả số suy ra từ nó và mức cảnh báo), không để suy ngược.
// - Tiền là số nguyên đồng (bigint); chỉ có cộng trừ, ngoài phép chia của % thực hiện ghi ở trên.
import { roundMoney, type Money } from '../money/money.js';

export interface CellAmount {
  wbsNodeId: string | null;
  costCodeId: string;
  amount: Money;
  /** Số có nguồn thầu phụ (che theo XEM_DON_GIA_GIAO_THAU). */
  subcontract?: boolean;
}

export interface TreeNode {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  sortOrder: number;
}

export type Measure = 'budget' | 'commitment' | 'actual' | 'paid';
const MEASURES: readonly Measure[] = ['budget', 'commitment', 'actual', 'paid'];

export interface ReportInput {
  budget: readonly CellAmount[];
  commitment: readonly CellAmount[];
  actual: readonly CellAmount[];
  paid: readonly CellAmount[];
  wbs: readonly TreeNode[];
  codes: readonly TreeNode[];
  nearBp: number;
  overBp: number;
  showSubcontract: boolean;
}

export type CostLevel = 'VANG' | 'DO' | null;

export interface Figures {
  duToan: Money | null;
  camKet: Money | null;
  thucTe: Money | null;
  daTra: Money | null;
  conLai: Money | null;
  duBaoCuoi: Money | null;
  tyLeThucHienPhanVan: number | null;
  ngoaiDuToan: boolean;
  muc: CostLevel;
}

interface Bucket {
  sums: Record<Measure, Money>;
  sub: Record<Measure, boolean>;
  touched: boolean;
}

const emptyBucket = (): Bucket => ({ sums: { budget: 0n, commitment: 0n, actual: 0n, paid: 0n }, sub: { budget: false, commitment: false, actual: false, paid: false }, touched: false });

function addTo(bucket: Bucket, measure: Measure, c: CellAmount): void {
  bucket.sums[measure] += c.amount;
  bucket.sub[measure] ||= Boolean(c.subcontract) && c.amount !== 0n;
  bucket.touched = true;
}

/** % thực hiện (phần vạn) = thực tế ÷ dự toán, làm tròn nửa lên một lần; dự toán ≤ 0 thì không tính. */
export function percentDoneBp(actual: Money, budget: Money): number | null {
  if (budget <= 0n) return null;
  return Number(roundMoney(actual * 10_000n, budget));
}

/** Mức cảnh báo của một ô hay một dòng cộng dồn. */
export function costLevel(budget: Money, actual: Money, forecast: Money, nearBp: number, overBp: number): CostLevel {
  const pct = percentDoneBp(actual, budget);
  if (pct === null) return null;
  if (pct >= overBp || forecast > budget) return 'DO';
  if (pct >= nearBp) return 'VANG';
  return null;
}

function figures(b: Bucket, input: ReportInput): Figures {
  const shown = (m: Measure): Money | null => (b.sub[m] && !input.showSubcontract ? null : b.sums[m]);
  const duToan = shown('budget');
  const camKet = shown('commitment');
  const thucTe = shown('actual');
  const daTra = shown('paid');
  const conLai = duToan !== null && thucTe !== null ? duToan - thucTe : null;
  const duBaoCuoi = thucTe !== null && camKet !== null ? thucTe + camKet : null;
  const ngoaiDuToan = b.sums.budget === 0n && b.sums.actual !== 0n;
  return {
    duToan, camKet, thucTe, daTra, conLai, duBaoCuoi,
    tyLeThucHienPhanVan: duToan !== null && thucTe !== null ? percentDoneBp(thucTe, duToan) : null,
    ngoaiDuToan,
    muc: duToan !== null && thucTe !== null && duBaoCuoi !== null ? costLevel(duToan, thucTe, duBaoCuoi, input.nearBp, input.overBp) : null,
  };
}

/** Xếp cây cha trước con (anh em theo thứ tự, rồi theo mã) kèm cấp; nút mồ côi coi là gốc; vòng lặp không làm treo. */
export function outline(nodes: readonly TreeNode[]): { node: TreeNode; level: number }[] {
  const ids = new Set(nodes.map((n) => n.id));
  const children = new Map<string | null, TreeNode[]>();
  for (const n of nodes) {
    const parent = n.parentId && ids.has(n.parentId) ? n.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), n]);
  }
  const out: { node: TreeNode; level: number }[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, level: number) => {
    for (const n of (children.get(parent) ?? []).sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      out.push({ node: n, level });
      walk(n.id, level + 1);
    }
  };
  walk(null, 1);
  return out;
}

/** Chính nút và mọi nút cha của nó (để cộng dồn lên cây). */
function selfAndAncestors(nodes: ReadonlyMap<string, TreeNode>, id: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let current: string | null = id;
  while (current && nodes.has(current) && !seen.has(current)) {
    seen.add(current);
    out.push(current);
    current = nodes.get(current)!.parentId;
  }
  return out;
}

export interface CostReport {
  tongHop: Figures;
  hangMuc: ({ id: string | null; ma: string | null; ten: string; chaId: string | null; cap: number } & Figures)[];
  khoanMuc: ({ id: string; ma: string; ten: string; chaId: string | null; cap: number } & Figures)[];
  o: ({ hangMucId: string | null; khoanMucId: string } & Figures)[];
}

/**
 * Dựng báo cáo: ô (hạng mục × khoản mục) có số nào khác 0 thì hiện; dòng hạng mục, khoản mục cộng dần cả cây con; hạng mục trống
 * là dòng "Chung toàn dự án". Tổng các ô (cột thực tế) bằng tổng sổ chi phí đến ngày xem.
 */
export function buildCostReport(input: ReportInput): CostReport {
  const wbsById = new Map(input.wbs.map((n) => [n.id, n]));
  const codeById = new Map(input.codes.map((n) => [n.id, n]));
  const cells = new Map<string, { wbsNodeId: string | null; costCodeId: string; bucket: Bucket }>();
  const byWbs = new Map<string | null, Bucket>();
  const byCode = new Map<string, Bucket>();
  const total = emptyBucket();
  for (const measure of MEASURES) {
    for (const c of input[measure]) {
      // Hạng mục không còn trong dự án (dữ liệu cũ) tính vào "Chung toàn dự án" để tổng vẫn khớp.
      const wbsNodeId = c.wbsNodeId && wbsById.has(c.wbsNodeId) ? c.wbsNodeId : null;
      const key = `${wbsNodeId ?? ''}|${c.costCodeId}`;
      const cell = cells.get(key) ?? { wbsNodeId, costCodeId: c.costCodeId, bucket: emptyBucket() };
      cells.set(key, cell);
      addTo(cell.bucket, measure, c);
      addTo(total, measure, c);
      for (const w of wbsNodeId ? selfAndAncestors(wbsById, wbsNodeId) : [null]) {
        const b = byWbs.get(w) ?? emptyBucket();
        byWbs.set(w, b);
        addTo(b, measure, c);
      }
      for (const k of codeById.has(c.costCodeId) ? selfAndAncestors(codeById, c.costCodeId) : [c.costCodeId]) {
        const b = byCode.get(k) ?? emptyBucket();
        byCode.set(k, b);
        addTo(b, measure, c);
      }
    }
  }
  const nonZero = (b: Bucket) => MEASURES.some((m) => b.sums[m] !== 0n);
  const hangMuc: CostReport['hangMuc'] = outline(input.wbs)
    .filter(({ node }) => byWbs.get(node.id)?.touched)
    .map(({ node, level }) => ({ id: node.id, ma: node.code, ten: node.name, chaId: node.parentId, cap: level, ...figures(byWbs.get(node.id)!, input) }));
  if (byWbs.get(null)?.touched) hangMuc.push({ id: null, ma: null, ten: 'Chung toàn dự án', chaId: null, cap: 1, ...figures(byWbs.get(null)!, input) });
  const khoanMuc: CostReport['khoanMuc'] = outline(input.codes)
    .filter(({ node }) => byCode.get(node.id)?.touched)
    .map(({ node, level }) => ({ id: node.id, ma: node.code, ten: node.name, chaId: node.parentId, cap: level, ...figures(byCode.get(node.id)!, input) }));
  const order = new Map(outline(input.wbs).map(({ node }, i) => [node.id, i]));
  const codeOrder = new Map(outline(input.codes).map(({ node }, i) => [node.id, i]));
  const o = [...cells.values()]
    .filter((c) => nonZero(c.bucket))
    .sort((a, b) => (a.wbsNodeId ? (order.get(a.wbsNodeId) ?? 0) : Number.MAX_SAFE_INTEGER) - (b.wbsNodeId ? (order.get(b.wbsNodeId) ?? 0) : Number.MAX_SAFE_INTEGER) || (codeOrder.get(a.costCodeId) ?? 0) - (codeOrder.get(b.costCodeId) ?? 0))
    .map((c) => ({ hangMucId: c.wbsNodeId, khoanMucId: c.costCodeId, ...figures(c.bucket, input) }));
  return { tongHop: figures(total, input), hangMuc, khoanMuc, o };
}

/**
 * Phần đã trả của chi phí một chứng từ (docs/48 mục 4.6) — quyết định của phiên tự động, ghi ở docs/48 mục 17:
 * đã trả (phần chi phí) = chi phí của chứng từ × min(đã chi, phải trả) ÷ phải trả, LÀM TRÒN XUỐNG đến đồng (không bao giờ báo trả
 * nhiều hơn thực tế). "Phải trả" là tổng hóa đơn sau thuế (nhà cung cấp) hoặc giá trị được chấp nhận của kỳ (thầu phụ), nên phần
 * thuế, giữ lại, thu hồi tạm ứng được chia theo tỷ lệ.
 */
export function paidPortion(cost: Money, paid: Money, payable: Money): Money {
  if (cost <= 0n || paid <= 0n || payable <= 0n) return 0n;
  return roundMoney(cost * (paid < payable ? paid : payable), payable, { mode: 'DOWN', unit: 1n });
}
