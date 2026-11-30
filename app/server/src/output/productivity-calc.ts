// M21-1 (docs/54 mục 3.1, 4.5): hàm thuần cho danh mục loại công việc, gắn dòng BOQ, định mức hao phí nội bộ.
// - Dùng lại NORM_SCALE (6 chữ số lẻ), parseNormRate, formatNormRate của M9 (stock/norm-calc.ts) và roundMoney của module tiền.
// - Định mức hao phí nội bộ là số liệu quản trị của 368, không phải định mức dự toán của nhà nước (đề xuất PL-51, CHUA-DOI-CHIEU).
import { normalizeText } from '../boq/readers/text.js';
import type { CellValue } from '../boq/readers/types.js';
import { roundMoney } from '../money/money.js';
import { formatNormRate, NORM_DECIMALS, NORM_SCALE, parseNormRate } from '../stock/norm-calc.js';

export { formatNormRate, NORM_DECIMALS, NORM_SCALE, parseNormRate };

/** Hệ số quy đổi đơn vị dòng BOQ → đơn vị chuẩn của loại công việc (6 chữ số lẻ, phải > 0). */
export function parseConversionFactor(input: string | number): bigint | null {
  const scaled = parseNormRate(typeof input === 'number' ? input.toFixed(NORM_DECIMALS) : String(input));
  return scaled !== null && scaled > 0n ? scaled : null;
}

/** Quy đổi khối lượng (4 chữ số lẻ) theo hệ số quy đổi (6 chữ số lẻ), làm tròn một lần nửa lên. */
export function convertQuantity(quantity: bigint, conversionFactor: bigint): bigint {
  return roundMoney(quantity * conversionFactor, NORM_SCALE);
}

// ---------------------------------------------------------------- Cây loại công việc

export interface WorkTypeNode {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
}

export interface WorkTypeOutlineEntry<T extends WorkTypeNode> {
  node: T;
  level: number;
  groupId: string;
  groupCode: string;
  groupName: string;
}

/** Xếp cha trước con, anh em theo thứ tự rồi theo mã; kèm cấp (1 = gốc) và nhóm gốc. Dữ liệu vòng lặp không làm treo. */
export function workTypeOutline<T extends WorkTypeNode>(nodes: readonly T[]): WorkTypeOutlineEntry<T>[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string | null, T[]>();
  for (const n of nodes) {
    const parent = n.parentId && byId.has(n.parentId) ? n.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), n]);
  }
  const out: WorkTypeOutlineEntry<T>[] = [];
  const seen = new Set<string>();
  const walk = (parentId: string | null, level: number, root: T | null) => {
    const siblings = (children.get(parentId) ?? []).sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
    for (const node of siblings) {
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      const group = root ?? node;
      out.push({ node, level, groupId: group.id, groupCode: group.code, groupName: group.name });
      walk(node.id, level + 1, group);
    }
  };
  walk(null, 1, null);
  return out;
}

/** Mọi nút nằm dưới `id` (không gồm chính nó) để chặn di chuyển tạo vòng lặp. */
export function workTypeDescendants(nodes: readonly Pick<WorkTypeNode, 'id' | 'parentId'>[], id: string): Set<string> {
  const result = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const current = stack.pop()!;
    for (const n of nodes) {
      if (n.parentId === current && !result.has(n.id) && n.id !== id) {
        result.add(n.id);
        stack.push(n.id);
      }
    }
  }
  return result;
}

// ---------------------------------------------------------------- Chọn định mức hiệu lực

export interface ProductivityNormVersionLike {
  id: string;
  version: number;
  status: string;
  effectiveFrom: Date;
}

/**
 * Phiên bản định mức hao phí hiệu lực tại ngày `at`: trạng thái DA_DUYET, ngày hiệu lực ≤ `at`, muộn nhất;
 * cùng ngày hiệu lực thì chọn số phiên bản lớn hơn.
 */
export function effectiveProductivityNormAt<T extends ProductivityNormVersionLike>(norms: readonly T[], at: Date): T | null {
  let best: T | null = null;
  for (const n of norms) {
    if (n.status !== 'DA_DUYET' || n.effectiveFrom.getTime() > at.getTime()) continue;
    if (
      !best ||
      n.effectiveFrom.getTime() > best.effectiveFrom.getTime() ||
      (n.effectiveFrom.getTime() === best.effectiveFrom.getTime() && n.version > best.version)
    ) {
      best = n;
    }
  }
  return best;
}

/**
 * Định mức áp dụng cho một dòng BOQ tại ngày `at` (docs/54 mục 3.1, 4.4):
 * định mức riêng của dòng BOQ (DONG_BOQ) ưu tiên hơn định mức của loại công việc toàn công ty (LOAI_CONG_VIEC).
 */
export function resolveEffectiveNorm<T extends ProductivityNormVersionLike>(
  boqNorms: readonly T[],
  workTypeNorms: readonly T[],
  at: Date,
): { source: 'DONG_BOQ' | 'LOAI_CONG_VIEC' | null; norm: T | null } {
  const direct = effectiveProductivityNormAt(boqNorms, at);
  if (direct) return { source: 'DONG_BOQ', norm: direct };
  const fallback = effectiveProductivityNormAt(workTypeNorms, at);
  if (fallback) return { source: 'LOAI_CONG_VIEC', norm: fallback };
  return { source: null, norm: null };
}

// ---------------------------------------------------------------- Gợi ý gắn dòng BOQ với loại công việc

export type SuggestionMatchReason = 'TRUNG_MA_VA_TEN' | 'TRUNG_MA' | 'TRUNG_TEN';

export interface BoqLineCandidate {
  boqCode: string | null;
  boqDescription: string;
  boqUnit: string | null;
  workTypeId: string;
  workTypeCode: string;
  workTypeName: string;
  standardUnit: string | null;
  conversionFactor: string;
  updatedAt: Date;
}

export interface BoqWorkTypeSuggestion {
  workTypeId: string;
  workTypeCode: string;
  workTypeName: string;
  standardUnit: string | null;
  conversionFactor: string;
  reason: SuggestionMatchReason;
  matchCount: number;
  unitDiffers: boolean;
}

/**
 * Gợi ý loại công việc cho một dòng BOQ dựa trên mã và tên trùng với các dòng đã gắn trước đó (docs/54 mục 3.1).
 * Thứ tự ưu tiên: trùng cả mã và tên > trùng mã > trùng tên; cùng mức thì chọn loại công việc được gắn nhiều lần nhất,
 * hòa thì chọn bản cập nhật mới nhất. Chỉ trả gợi ý, không tự lưu.
 */
export function suggestWorkTypeForBoqLine(
  target: { code: string | null; description: string; unit: string | null },
  candidates: readonly BoqLineCandidate[],
): BoqWorkTypeSuggestion | null {
  const targetCode = normalizeText(target.code);
  const targetDesc = normalizeText(target.description);
  const targetUnit = normalizeText(target.unit);
  if (!targetCode && !targetDesc) return null;

  type MatchTier = 1 | 2 | 3;
  const matched: { tier: MatchTier; c: BoqLineCandidate }[] = [];
  for (const c of candidates) {
    const codeMatch = targetCode !== '' && normalizeText(c.boqCode) === targetCode;
    const descMatch = targetDesc !== '' && normalizeText(c.boqDescription) === targetDesc;
    if (!codeMatch && !descMatch) continue;
    const tier: MatchTier = codeMatch && descMatch ? 3 : codeMatch ? 2 : 1;
    matched.push({ tier, c });
  }
  if (!matched.length) return null;

  const bestTier = Math.max(...matched.map((m) => m.tier)) as MatchTier;
  const inBestTier = matched.filter((m) => m.tier === bestTier).map((m) => m.c);

  const grouped = new Map<string, BoqLineCandidate[]>();
  for (const c of inBestTier) grouped.set(c.workTypeId, [...(grouped.get(c.workTypeId) ?? []), c]);

  let winner: BoqLineCandidate[] | null = null;
  let winnerLatest = 0;
  for (const list of grouped.values()) {
    const latest = Math.max(...list.map((x) => x.updatedAt.getTime()));
    if (
      !winner ||
      list.length > winner.length ||
      (list.length === winner.length && (latest > winnerLatest || (latest === winnerLatest && list[0].workTypeCode < winner[0].workTypeCode)))
    ) {
      winner = list;
      winnerLatest = latest;
    }
  }
  if (!winner) return null;

  const sorted = [...winner].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const sameUnit = targetUnit ? sorted.find((c) => normalizeText(c.boqUnit) === targetUnit) : null;
  const first = sorted[0];
  const standardUnitNorm = normalizeText(first.standardUnit);
  const unitDiffers = Boolean(targetUnit && standardUnitNorm && targetUnit !== standardUnitNorm);

  return {
    workTypeId: first.workTypeId,
    workTypeCode: first.workTypeCode,
    workTypeName: first.workTypeName,
    standardUnit: first.standardUnit,
    conversionFactor: sameUnit ? sameUnit.conversionFactor : '1.000000',
    reason: bestTier === 3 ? 'TRUNG_MA_VA_TEN' : bestTier === 2 ? 'TRUNG_MA' : 'TRUNG_TEN',
    matchCount: winner.length,
    unitDiffers,
  };
}

// ---------------------------------------------------------------- Đọc bảng Excel định mức hao phí nội bộ

type Sheet = { name: string; rows: readonly (readonly CellValue[])[] };

const TARGET_HEADERS = {
  LOAI_CONG_VIEC: ['ma loai cong viec', 'ma loai cv', 'loai cong viec', 'ma cong viec', 'ma cv', 'ma'],
  DONG_BOQ: ['ma dong boq', 'ma boq', 'ma hieu', 'ma cong viec', 'ma cv', 'ma hieu cong viec', 'ma'],
} as const;

const COMMON_HEADERS = {
  laborHours: ['gio cong/dv', 'gio cong', 'hao phi nhan cong', 'dinh muc nhan cong', 'nhan cong'],
  machineType: ['loai may', 'may thi cong', 'ten loai may'],
  machineRate: ['gio may/dv', 'gio may', 'ca may/dv', 'hao phi may', 'dinh muc may'],
  machineUnit: ['don vi may', 'don vi tinh may', 'dvt may'],
  effectiveFrom: ['ngay hieu luc', 'tu ngay', 'hieu luc tu'],
  note: ['ghi chu', 'dien giai'],
} as const;

export interface ProductivityNormFileRow {
  rowNumber: number;
  targetCode: string;
  laborHoursText: string;
  rawLaborHours: CellValue;
  machineType: string;
  machineRateText: string;
  rawMachineRate: CellValue;
  machineUnitText: string;
  effectiveFromRaw: CellValue;
  note: string;
}

const cellText = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v).trim());

/** Chuyển giá trị ô Excel (số hoặc chữ) sang định mức 6 chữ số lẻ (bigint). */
export function parseExcelNormCell(raw: CellValue): bigint | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return parseNormRate(raw.toFixed(NORM_DECIMALS));
  }
  return parseNormRate(String(raw));
}

/** Chuẩn hóa cột đơn vị máy trong Excel: trống hoặc "giờ"/"giờ máy"/"GIO_MAY" → GIO_MAY; "ca"/"CA" → CA; khác → null. */
export function parseMachineUnitCell(text: string): 'GIO_MAY' | 'CA' | null {
  const n = normalizeText(text);
  if (n === '' || n === 'gio may' || n === 'gio' || n === 'gio_may' || n === 'giomay') return 'GIO_MAY';
  if (n === 'ca' || n === 'ca may' || n === 'ca_may') return 'CA';
  return null;
}

/**
 * Tìm trang tính và dòng tiêu đề bảng định mức hao phí nội bộ (trong 40 dòng đầu mỗi trang).
 * Bắt buộc cột mã đối tượng (`Mã loại công việc` hoặc `Mã dòng BOQ`) và `Giờ công/đv`.
 */
export function findProductivityNormTable(
  sheets: readonly Sheet[],
  mode: 'LOAI_CONG_VIEC' | 'DONG_BOQ',
): { sheetName: string; rows: ProductivityNormFileRow[] } | null {
  const synonyms = {
    target: TARGET_HEADERS[mode],
    ...COMMON_HEADERS,
  };
  const keys = Object.keys(synonyms) as (keyof typeof synonyms)[];
  for (const sheet of sheets) {
    for (let r = 0; r < Math.min(sheet.rows.length, 40); r++) {
      const headers = sheet.rows[r].map((c) => normalizeText(c));
      const columns = {} as Record<keyof typeof synonyms, number>;
      const used = new Set<number>();
      for (const key of keys) {
        const index = headers.findIndex(
          (h, i) => !used.has(i) && synonyms[key].some((s) => h === s || h.startsWith(`${s} `) || h.startsWith(`${s}(`)),
        );
        columns[key] = index;
        if (index >= 0) used.add(index);
      }
      if (columns.target < 0 || columns.laborHours < 0) continue;
      const rows: ProductivityNormFileRow[] = [];
      sheet.rows.slice(r + 1).forEach((cells, i) => {
        const row: ProductivityNormFileRow = {
          rowNumber: r + 2 + i,
          targetCode: cellText(cells[columns.target]),
          laborHoursText: cellText(cells[columns.laborHours]),
          rawLaborHours: cells[columns.laborHours] ?? null,
          machineType: columns.machineType >= 0 ? cellText(cells[columns.machineType]) : '',
          machineRateText: columns.machineRate >= 0 ? cellText(cells[columns.machineRate]) : '',
          rawMachineRate: columns.machineRate >= 0 ? (cells[columns.machineRate] ?? null) : null,
          machineUnitText: columns.machineUnit >= 0 ? cellText(cells[columns.machineUnit]) : '',
          effectiveFromRaw: columns.effectiveFrom >= 0 ? (cells[columns.effectiveFrom] ?? null) : null,
          note: columns.note >= 0 ? cellText(cells[columns.note]) : '',
        };
        if (row.targetCode !== '' || row.laborHoursText !== '' || row.machineType !== '' || row.machineRateText !== '' || row.note !== '') {
          rows.push(row);
        }
      });
      return { sheetName: sheet.name, rows };
    }
  }
  return null;
}
