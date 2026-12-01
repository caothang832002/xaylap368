// M12-5 (docs/48 mục 3.2, 4.6, 4.7): hàm thuần của chi phí dự án — cấu hình `chiPhi`, cây khoản mục, chọn phiên bản dự toán
// hiệu lực tại một ngày, cộng dòng dự toán theo ô (hạng mục × khoản mục), đọc bảng Excel dự toán và sổ chi phí.
// - Khoản mục là cấu hình quản trị nội bộ của 368, KHÔNG phải cấu trúc dự toán của nhà nước (đề xuất PL-51, CHUA-DOI-CHIEU).
// - Tiền là số nguyên đồng (bigint). Không có phép chia nào ở đây ngoài hai chỗ ghi rõ cách làm tròn bên dưới.
import { z } from 'zod';
import { normalizeText } from '../boq/readers/text.js';
import type { CellValue } from '../boq/readers/types.js';
import { applyRate, DEFAULT_ROUNDING, lineAmount, parseMoneyText, type Money } from '../money/money.js';

export const COST_SETTING_KEY = 'chiPhi';

/** Nguồn tự gom của sổ chi phí (việc M12-6 ghi; CHAM_CONG, CA_MAY việc M13-9 ghi); mỗi nguồn một khoản mục mặc định. */
// M16-2 (docs/51 mục M16.4): thêm TRAM_TRON — vé giao của trạm trộn đã nhận ở công trường.
// M19-6 (docs/52 mục 4.8): thêm BANG_LUONG — lương gián tiếp của kỳ lương đã chốt phân bổ về dự án (khoản mục mặc định CPC).
export const AUTO_COST_SOURCES = ['KHO_XUAT', 'THAU_PHU', 'HOA_DON_NCC', 'CHAM_CONG', 'CA_MAY', 'TRAM_TRON', 'BANG_LUONG'] as const;
export const COST_SOURCES = [...AUTO_COST_SOURCES, 'NHAP_TAY'] as const;
export type CostSource = (typeof COST_SOURCES)[number];

const zCode = z.string().trim().min(1).max(30);
export const CostConfigInput = z
  .object({
    /** Mã khoản mục mặc định cho từng nguồn tự gom. */
    // M13-9: CHAM_CONG, CA_MAY có mặc định để cấu hình đã lưu trước M13-9 (chỉ ba nguồn) vẫn đọc được.
    khoanMucTheoNguon: z.object({ KHO_XUAT: zCode, THAU_PHU: zCode, HOA_DON_NCC: zCode, CHAM_CONG: zCode.default('NC'), CA_MAY: zCode.default('MTC'), TRAM_TRON: zCode.default('VL'), BANG_LUONG: zCode.default('CPC') }),
    /** M13-9 (docs/49 mục 4.9, 10): khoản mục của phiếu xuất kho đối tượng MAY_THI_CONG (nhiên liệu, phụ tùng) — mặc định MTC. */
    khoanMucXuatChoMay: zCode.default('MTC'),
    /**
     * M12-6 (docs/48 mục 4.5): ánh xạ nhóm vật tư (trường `group` của vật tư) → mã khoản mục, cho kho xuất và hóa đơn hàng giao
     * thẳng. Nhóm không có trong ánh xạ thì dùng khoản mục mặc định của nguồn. Mặc định trống.
     */
    khoanMucTheoNhomVatTu: z.record(z.string().trim().min(1).max(100), zCode).default({}),
    /** Ngưỡng cảnh báo theo % thực hiện so với dự toán, phần vạn. */
    nguongSapVuotPhanVan: z.number().int().min(1).max(100_000),
    nguongVuotPhanVan: z.number().int().min(1).max(100_000),
    /** Giá trị kho xuất lấy theo giá xuất của sổ kho M9 — hiện chỉ có một cách, không có công thức mới. */
    giaKhoXuat: z.literal('GIA_XUAT_SO_KHO'),
  })
  .refine((v) => v.nguongVuotPhanVan >= v.nguongSapVuotPhanVan, 'Ngưỡng "vượt" không được thấp hơn ngưỡng "sắp vượt".');
export type CostConfig = z.infer<typeof CostConfigInput>;

/** Mặc định theo docs/48 mục 3.2: kho xuất → VL, thầu phụ → TP, hóa đơn nhà cung cấp không qua kho → VL; 90% sắp vượt, 100% vượt. */
export const DEFAULT_COST_CONFIG: CostConfig = {
  khoanMucTheoNguon: { KHO_XUAT: 'VL', THAU_PHU: 'TP', HOA_DON_NCC: 'VL', CHAM_CONG: 'NC', CA_MAY: 'MTC', TRAM_TRON: 'VL', BANG_LUONG: 'CPC' },
  khoanMucXuatChoMay: 'MTC',
  khoanMucTheoNhomVatTu: {},
  nguongSapVuotPhanVan: 9000,
  nguongVuotPhanVan: 10_000,
  giaKhoXuat: 'GIA_XUAT_SO_KHO',
};

/** Cấu hình thiếu hoặc hỏng thì dùng mặc định (không để một giá trị lạ làm hỏng báo cáo). */
export function costConfigOf(stored: unknown): CostConfig {
  const value = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  // Ánh xạ nguồn → khoản mục gộp theo từng nguồn: cấu hình lưu trước khi có nguồn mới vẫn giữ các nguồn cũ người dùng đã đặt.
  const bySource = value.khoanMucTheoNguon && typeof value.khoanMucTheoNguon === 'object' ? value.khoanMucTheoNguon : {};
  const parsed = CostConfigInput.safeParse({ ...DEFAULT_COST_CONFIG, ...value, khoanMucTheoNguon: { ...DEFAULT_COST_CONFIG.khoanMucTheoNguon, ...bySource } });
  return parsed.success ? parsed.data : DEFAULT_COST_CONFIG;
}

// ---------------------------------------------------------------- Cây khoản mục

export interface CodeNode {
  id: string;
  parentId: string | null;
  sortOrder: number;
  code: string;
}

/** Xếp cha trước con, anh em theo thứ tự rồi theo mã; kèm cấp (1 = gốc). Nút mồ côi (cha không còn) coi là gốc. */
export function codeOutline<T extends CodeNode>(codes: readonly T[]): { node: T; level: number }[] {
  const ids = new Set(codes.map((c) => c.id));
  const children = new Map<string | null, T[]>();
  for (const c of codes) {
    const parent = c.parentId && ids.has(c.parentId) ? c.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), c]);
  }
  const out: { node: T; level: number }[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, level: number) => {
    for (const c of (children.get(parent) ?? []).sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))) {
      if (seen.has(c.id)) continue; // dữ liệu vòng lặp không làm treo
      seen.add(c.id);
      out.push({ node: c, level });
      walk(c.id, level + 1);
    }
  };
  walk(null, 1);
  return out;
}

/** Mọi khoản mục nằm dưới `id` (không gồm chính nó). */
export function codeDescendants(codes: readonly CodeNode[], id: string): Set<string> {
  const result = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const current = stack.pop()!;
    for (const c of codes) {
      if (c.parentId === current && !result.has(c.id) && c.id !== id) {
        result.add(c.id);
        stack.push(c.id);
      }
    }
  }
  return result;
}

// ---------------------------------------------------------------- Phiên bản dự toán

export interface BudgetVersion {
  id: string;
  version: number;
  status: string;
  effectiveDate: Date;
}

/**
 * Phiên bản dự toán áp dụng tại ngày `at` (docs/48 mục 4.6): phiên bản DA_DUYET có ngày hiệu lực ≤ `at`, muộn nhất;
 * cùng ngày hiệu lực thì lấy số phiên bản lớn hơn — cùng cách chọn như phiên bản hợp đồng của M1.
 */
export function effectiveBudgetAt<T extends BudgetVersion>(budgets: readonly T[], at: Date): T | null {
  let best: T | null = null;
  for (const b of budgets) {
    if (b.status !== 'DA_DUYET' || b.effectiveDate.getTime() > at.getTime()) continue;
    if (!best || b.effectiveDate.getTime() > best.effectiveDate.getTime() || (b.effectiveDate.getTime() === best.effectiveDate.getTime() && b.version > best.version)) best = b;
  }
  return best;
}

export interface BudgetLineAmount {
  wbsNodeId: string | null;
  costCodeId: string;
  amount: Money;
}

/** Khóa một ô hạng mục × khoản mục; hạng mục trống = "chung toàn dự án". */
export const cellKey = (wbsNodeId: string | null, costCodeId: string) => `${wbsNodeId ?? ''}|${costCodeId}`;

/** Cộng dòng theo ô, theo khoản mục, theo hạng mục và tổng. Chỉ có phép cộng số nguyên đồng. */
export function sumBudgetLines(lines: readonly BudgetLineAmount[]) {
  const byCell = new Map<string, Money>();
  const byCode = new Map<string, Money>();
  const byWbs = new Map<string | null, Money>();
  let total = 0n;
  for (const l of lines) {
    byCell.set(cellKey(l.wbsNodeId, l.costCodeId), (byCell.get(cellKey(l.wbsNodeId, l.costCodeId)) ?? 0n) + l.amount);
    byCode.set(l.costCodeId, (byCode.get(l.costCodeId) ?? 0n) + l.amount);
    byWbs.set(l.wbsNodeId, (byWbs.get(l.wbsNodeId) ?? 0n) + l.amount);
    total += l.amount;
  }
  return { byCell, byCode, byWbs, total };
}

/**
 * Số tiền một dòng dự toán khởi tạo từ BOQ (docs/48 mục 4.7) = thành tiền BOQ × tỷ lệ chi phí mục tiêu (phần vạn).
 * Làm tròn: nửa lên đến 1 đồng (DEFAULT_ROUNDING của module tiền). Đây là số quản trị nội bộ do phần mềm khởi tạo để người
 * lập sửa tiếp, không phải số của hợp đồng nên không theo quy tắc làm tròn của hợp đồng.
 */
export function budgetAmountFromBoq(boqAmount: Money, rateBp: number): Money {
  return applyRate(boqAmount, rateBp, DEFAULT_ROUNDING);
}

/** Số tiền dòng dự toán từ khối lượng × đơn giá nội bộ; làm tròn nửa lên đến 1 đồng (như trên, số quản trị nội bộ). */
export function budgetAmountFromQuantity(quantity: bigint, internalUnitPrice: Money): Money {
  return lineAmount(quantity, internalUnitPrice, DEFAULT_ROUNDING);
}

// ---------------------------------------------------------------- Đọc bảng Excel

type Sheet = { name: string; rows: readonly (readonly CellValue[])[] };

function findTable<K extends string>(sheets: readonly Sheet[], synonyms: Record<K, readonly string[]>, required: readonly NoInfer<K>[]) {
  const keys = Object.keys(synonyms) as K[];
  for (const sheet of sheets) {
    for (let r = 0; r < Math.min(sheet.rows.length, 40); r++) {
      const headers = sheet.rows[r].map((c) => normalizeText(c));
      const columns = {} as Record<K, number>;
      const used = new Set<number>();
      for (const key of keys) {
        const index = headers.findIndex((h, i) => !used.has(i) && synonyms[key].some((s) => h === s || h.startsWith(`${s} `) || h.startsWith(`${s}(`)));
        columns[key] = index;
        if (index >= 0) used.add(index);
      }
      if (required.some((k) => columns[k] < 0)) continue;
      return { sheetName: sheet.name, headerRow: r, columns, rows: sheet.rows.slice(r + 1) };
    }
  }
  return null;
}

const text = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v).trim());

/**
 * Số tiền trong ô Excel → số nguyên đồng. Ô số phải là số nguyên (Excel lưu số thực: 1.5 đồng hay số quá lớn bị từ chối, không
 * tự làm tròn); ô chữ nhận dấu chấm, khoảng trắng phân cách hàng nghìn.
 */
export function cellMoney(value: CellValue | undefined): Money | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isSafeInteger(value) ? BigInt(value) : null;
  return parseMoneyText(value);
}

const BUDGET_HEADERS = {
  wbs: ['ma hang muc', 'hang muc'],
  code: ['ma khoan muc', 'khoan muc'],
  amount: ['so tien', 'gia tri du toan', 'du toan', 'thanh tien'],
  note: ['ghi chu', 'dien giai'],
} as const;

export interface BudgetFileRow {
  rowNumber: number;
  wbs: string;
  code: string;
  amount: Money | null;
  amountText: string;
  note: string;
}

/** Bảng dự toán theo mẫu của phần mềm (docs/48 mục 4.7): mã hạng mục, mã khoản mục, số tiền, ghi chú. Dòng trống bị bỏ qua. */
export function findBudgetTable(sheets: readonly Sheet[]): { sheetName: string; rows: BudgetFileRow[] } | null {
  const found = findTable(sheets, BUDGET_HEADERS, ['code', 'amount']);
  if (!found) return null;
  const { columns: c } = found;
  const rows = found.rows
    .map((cells, i) => ({ rowNumber: found.headerRow + 2 + i, wbs: c.wbs >= 0 ? text(cells[c.wbs]) : '', code: text(cells[c.code]), amount: cellMoney(cells[c.amount]), amountText: text(cells[c.amount]), note: c.note >= 0 ? text(cells[c.note]) : '' }))
    .filter((r) => r.wbs !== '' || r.code !== '' || r.amountText !== '' || r.note !== '');
  return { sheetName: found.sheetName, rows };
}

const ENTRY_HEADERS = {
  date: ['ngay', 'ngay chung tu', 'ngay ghi'],
  code: ['ma khoan muc', 'khoan muc'],
  wbs: ['ma hang muc', 'hang muc'],
  amount: ['so tien', 'gia tri', 'thanh tien'],
  reference: ['chung tu', 'so chung tu', 'chung tu tham chieu'],
  description: ['mo ta', 'dien giai', 'noi dung'],
} as const;

export interface EntryFileRow {
  rowNumber: number;
  date: CellValue;
  code: string;
  wbs: string;
  amount: Money | null;
  amountText: string;
  reference: string;
  description: string;
}

/** Bảng sổ chi phí ghi tay theo mẫu của phần mềm: ngày, mã khoản mục, mã hạng mục, số tiền, chứng từ, mô tả. */
export function findEntryTable(sheets: readonly Sheet[]): { sheetName: string; rows: EntryFileRow[] } | null {
  const found = findTable(sheets, ENTRY_HEADERS, ['date', 'code', 'amount', 'reference']);
  if (!found) return null;
  const { columns: c } = found;
  const rows = found.rows
    .map((cells, i) => ({
      rowNumber: found.headerRow + 2 + i, date: cells[c.date] ?? null, code: text(cells[c.code]), wbs: c.wbs >= 0 ? text(cells[c.wbs]) : '', amount: cellMoney(cells[c.amount]), amountText: text(cells[c.amount]),
      reference: text(cells[c.reference]), description: c.description >= 0 ? text(cells[c.description]) : '',
    }))
    .filter((r) => text(r.date) !== '' || r.code !== '' || r.wbs !== '' || r.amountText !== '' || r.reference !== '' || r.description !== '');
  return { sheetName: found.sheetName, rows };
}
