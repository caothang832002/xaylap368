// M31-10 (docs/64 mục 3.7, 4.7; kiểm thử số 11): hàm thuần cho công cụ dụng cụ —
// khóa vị trí, kiểm tra đúng một vị trí, tính lại tồn lô từ sổ biến động (số thập phân cố định 4 chữ số lẻ, không qua số thực),
// đọc danh sách nhập đầu kỳ từ Excel (dùng lại boq/readers/text.ts).
import type { BoqSheet, CellValue } from '../boq/readers/types.js';
import { normalizeText } from '../boq/readers/text.js';
import type { ToolCondition, ToolLocationKind, ToolMovementKind, ToolTrackingMode } from '../generated/prisma/enums.js';
import { formatQuantity, parseQuantity, QUANTITY_SCALE } from '../money/money.js';

export interface ToolLocationRef {
  locationKind: ToolLocationKind;
  warehouseId?: string | null;
  locationProjectId?: string | null;
  holderUserId?: string | null;
  holderWorkerId?: string | null;
  holderCrewId?: string | null;
  /** Chỉ đặt khi locationKind = DANG_CHUYEN để tách từng phiếu điều chuyển đang đi đường. */
  transferId?: string | null;
  /** Dự án sở hữu/gắn phạm vi của vị trí (null với kho công ty hoặc điều chuyển từ kho công ty). */
  scopeProjectId: string | null;
}

/** Khóa duy nhất đại diện cho một vị trí để lập bảng tồn lô và đối chiếu biến động. */
export function locationKey(loc: ToolLocationRef): string {
  switch (loc.locationKind) {
    case 'KHO':
      return `KHO:${loc.warehouseId ?? ''}`;
    case 'DU_AN':
      return `DU_AN:${loc.locationProjectId ?? ''}`;
    case 'NGUOI_DUNG':
      return `NGUOI_DUNG:${loc.holderUserId ?? ''}:${loc.scopeProjectId ?? ''}`;
    case 'CONG_NHAN':
      return `CONG_NHAN:${loc.holderWorkerId ?? ''}:${loc.scopeProjectId ?? ''}`;
    case 'TO_DOI':
      return `TO_DOI:${loc.holderCrewId ?? ''}:${loc.scopeProjectId ?? ''}`;
    case 'DANG_CHUYEN':
      return `DANG_CHUYEN:${loc.transferId ?? loc.scopeProjectId ?? ''}`;
  }
}

/** Kiểm tra bất biến "đúng một vị trí" trước khi ghi (trùng với ràng buộc CHECK ở PostgreSQL). */
export function validateSingleLocation(loc: ToolLocationRef): string | null {
  const count =
    (loc.warehouseId ? 1 : 0) +
    (loc.locationProjectId ? 1 : 0) +
    (loc.holderUserId ? 1 : 0) +
    (loc.holderWorkerId ? 1 : 0) +
    (loc.holderCrewId ? 1 : 0) +
    (loc.locationKind === 'DANG_CHUYEN' ? 1 : 0);
  if (count !== 1) return 'Công cụ phải ở đúng một vị trí duy nhất.';
  if (loc.locationKind === 'KHO' && !loc.warehouseId) return 'Vị trí KHO phải có mã kho.';
  if (loc.locationKind === 'DU_AN' && !loc.locationProjectId) return 'Vị trí DU_AN phải có mã dự án.';
  if (loc.locationKind === 'NGUOI_DUNG' && !loc.holderUserId) return 'Vị trí NGUOI_DUNG phải có mã người dùng.';
  if (loc.locationKind === 'CONG_NHAN' && !loc.holderWorkerId) return 'Vị trí CONG_NHAN phải có mã công nhân.';
  if (loc.locationKind === 'TO_DOI' && !loc.holderCrewId) return 'Vị trí TO_DOI phải có mã tổ đội.';
  return null;
}

/** Chuẩn hóa các cột vị trí ghi vào ToolItem / ToolLotBalance (xóa sạch cột của vị trí khác). */
export function locationColumns(loc: ToolLocationRef) {
  return {
    locationKind: loc.locationKind,
    warehouseId: loc.locationKind === 'KHO' ? (loc.warehouseId ?? null) : null,
    locationProjectId: loc.locationKind === 'DU_AN' ? (loc.locationProjectId ?? null) : null,
    holderUserId: loc.locationKind === 'NGUOI_DUNG' ? (loc.holderUserId ?? null) : null,
    holderWorkerId: loc.locationKind === 'CONG_NHAN' ? (loc.holderWorkerId ?? null) : null,
    holderCrewId: loc.locationKind === 'TO_DOI' ? (loc.holderCrewId ?? null) : null,
    projectId: loc.scopeProjectId,
  };
}

/** Dữ liệu đầu vào tối thiểu của một dòng biến động để tính lại tồn lô. */
export interface LotMovementInput {
  toolTypeId: string;
  kind: ToolMovementKind;
  /** Số lượng đã nhân QUANTITY_SCALE (10_000n), luôn > 0. */
  quantity: bigint;
  fromLocationKey: string | null;
  toLocationKey: string | null;
}

export interface ComputedLotBalance {
  toolTypeId: string;
  locationKey: string;
  quantity: bigint;
  damagedQuantity: bigint;
}

/**
 * Tính lại tồn kho theo lô từ sổ biến động chỉ thêm (ToolMovement) — kiểm thử số 11:
 * "tồn lô tính lại từ biến động khớp cột đọc nhanh".
 */
export function recomputeLotBalances(movements: readonly LotMovementInput[]): Map<string, ComputedLotBalance> {
  const map = new Map<string, ComputedLotBalance>();
  const get = (toolTypeId: string, key: string): ComputedLotBalance => {
    const k = `${toolTypeId}|${key}`;
    let row = map.get(k);
    if (!row) {
      row = { toolTypeId, locationKey: key, quantity: 0n, damagedQuantity: 0n };
      map.set(k, row);
    }
    return row;
  };

  for (const m of movements) {
    switch (m.kind) {
      case 'NHAP_DAU_KY':
      case 'NHAP_TU_KHO':
      case 'NHAP_KHAC':
      case 'TIM_THAY':
        if (m.toLocationKey) get(m.toolTypeId, m.toLocationKey).quantity += m.quantity;
        break;
      case 'CAP_PHAT':
      case 'THU_HOI':
      case 'DIEU_CHUYEN_DI':
      case 'DIEU_CHUYEN_DEN':
        if (m.fromLocationKey) get(m.toolTypeId, m.fromLocationKey).quantity -= m.quantity;
        if (m.toLocationKey) get(m.toolTypeId, m.toLocationKey).quantity += m.quantity;
        break;
      case 'BAO_HONG':
        if (m.fromLocationKey) get(m.toolTypeId, m.fromLocationKey).quantity -= m.quantity;
        if (m.toLocationKey) get(m.toolTypeId, m.toLocationKey).damagedQuantity += m.quantity;
        break;
      case 'SUA_XONG':
        if (m.fromLocationKey) get(m.toolTypeId, m.fromLocationKey).damagedQuantity -= m.quantity;
        if (m.toLocationKey) get(m.toolTypeId, m.toLocationKey).quantity += m.quantity;
        break;
      case 'BAO_MAT':
      // M31-11b: phiếu hoàn trả vật tư của phiếu xuất CONG_CU về kho — đảo NHAP_TU_KHO.
      case 'HOAN_KHO':
        if (m.fromLocationKey) get(m.toolTypeId, m.fromLocationKey).quantity -= m.quantity;
        break;
      case 'THANH_LY':
        if (m.fromLocationKey) {
          const row = get(m.toolTypeId, m.fromLocationKey);
          if (row.damagedQuantity >= m.quantity) row.damagedQuantity -= m.quantity;
          else row.quantity -= m.quantity;
        }
        break;
      case 'KIEM_KE_DIEU_CHINH':
        if (m.fromLocationKey) get(m.toolTypeId, m.fromLocationKey).quantity -= m.quantity;
        if (m.toLocationKey) get(m.toolTypeId, m.toLocationKey).quantity += m.quantity;
        break;
    }
  }
  return map;
}

/** Phiếu cấp phát ở trạng thái CHO_KY_NHAN quá 2 ngày (48 giờ) cần nhắc người lập (docs/64 mục 4.7). */
export const ISSUE_SLIP_SIGN_OVERDUE_MS = 2 * 24 * 60 * 60 * 1000;

export function isIssueSlipOverdueForSign(
  slip: { status: string; submittedAt: Date | null },
  now: Date = new Date(),
): boolean {
  if (slip.status !== 'CHO_KY_NHAN' || !slip.submittedAt) return false;
  return now.getTime() - slip.submittedAt.getTime() > ISSUE_SLIP_SIGN_OVERDUE_MS;
}

/** Phân tích giá trị số lượng sang scaled bigint (tối đa 4 chữ số lẻ, > 0). */
export function parsePositiveQuantity(raw: string | number): bigint | null {
  const s = typeof raw === 'number' ? raw.toFixed(4) : raw.trim();
  const parsed = parseQuantity(s);
  if (parsed === null || parsed <= 0n) return null;
  return parsed;
}

/** Kiểm tra scaled bigint có phải số nguyên (ví dụ 1.0000, 3.0000) để dùng cho loại THEO_CAI. */
export function asWholePositiveInt(scaled: bigint): number | null {
  if (scaled <= 0n || scaled % QUANTITY_SCALE !== 0n) return null;
  const n = Number(scaled / QUANTITY_SCALE);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// ---------------------------------------------------------------------------
// Đọc danh sách nhập đầu kỳ từ Excel (dùng bộ đọc chung boq/excel.ts + boq/readers/text.ts)
// ---------------------------------------------------------------------------

const OPENING_HEADER_SYNONYMS = {
  typeCode: ['ma loai', 'ma loai cong cu', 'ma cong cu', 'ma cc', 'ma'],
  quantity: ['so luong', 'sl', 'ton dau', 'ton dau ky'],
  itemCode: ['ma cai', 'ma thiet bi', 'ma tai san', 'ma tem', 'ma qr'],
  serialNumber: ['so seri', 'seri', 'serial', 'so may'],
  brand: ['hang', 'hang san xuat', 'nhan hieu', 'thuong hieu'],
  putInUseDate: ['ngay dua vao dung', 'ngay su dung', 'ngay bat dau', 'ngay dung'],
  condition: ['tinh trang', 'trang thai'],
  warehouseCode: ['ma kho', 'kho'],
  projectCode: ['ma du an', 'du an'],
  note: ['ghi chu', 'mo ta'],
} as const;

type OpeningCol = keyof typeof OPENING_HEADER_SYNONYMS;

const CONDITION_MAP: Readonly<Record<string, ToolCondition>> = {
  tot: 'TOT',
  'can sua': 'CAN_SUA',
  can_sua: 'CAN_SUA',
  'dang sua': 'DANG_SUA',
  dang_sua: 'DANG_SUA',
  hong: 'HONG',
};

export interface OpeningTypeRef {
  id: string;
  code: string;
  name: string;
  trackingMode: ToolTrackingMode;
  active: boolean;
}

export interface OpeningTargetRef {
  kind: 'KHO' | 'DU_AN';
  warehouseId: string | null;
  projectId: string | null;
  scopeProjectId: string | null;
}

export interface ParsedOpeningRow {
  rowNumber: number;
  toolTypeId: string;
  toolTypeCode: string;
  trackingMode: ToolTrackingMode;
  quantity: bigint;
  itemCode: string | null;
  serialNumber: string | null;
  brand: string | null;
  putInUseDate: Date | null;
  condition: ToolCondition;
  target: OpeningTargetRef;
  note: string | null;
}

export interface OpeningExcelResult {
  sheetName: string | null;
  rowCount: number;
  rows: ParsedOpeningRow[];
  errors: string[];
}

function cellStr(v: CellValue | undefined): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function matchHeaderRow(rows: CellValue[][]): { headerRow: number; cols: Partial<Record<OpeningCol, number>> } | null {
  const limit = Math.min(rows.length, 25);
  let best: { headerRow: number; cols: Partial<Record<OpeningCol, number>>; score: number } | null = null;
  for (let r = 0; r < limit; r++) {
    const row = rows[r] ?? [];
    const cols: Partial<Record<OpeningCol, number>> = {};
    let score = 0;
    for (let c = 0; c < row.length; c++) {
      const norm = normalizeText(cellStr(row[c]));
      if (!norm) continue;
      for (const [field, synonyms] of Object.entries(OPENING_HEADER_SYNONYMS) as [OpeningCol, readonly string[]][]) {
        if (cols[field] !== undefined) continue;
        if (synonyms.includes(norm)) {
          cols[field] = c;
          score += field === 'typeCode' ? 5 : field === 'quantity' || field === 'itemCode' ? 3 : 1;
        }
      }
    }
    if (cols.typeCode !== undefined && (!best || score > best.score)) {
      best = { headerRow: r, cols, score };
    }
  }
  return best ? { headerRow: best.headerRow, cols: best.cols } : null;
}

function parseIsoDateCell(raw: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const d = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw ? null : d;
}

export function parseOpeningExcel(
  sheets: readonly BoqSheet[],
  typesByCode: ReadonlyMap<string, OpeningTypeRef>,
  options: {
    defaultTarget?: OpeningTargetRef | null;
    warehousesByCode?: ReadonlyMap<string, { id: string; projectId: string | null; active: boolean }>;
    projectsByCode?: ReadonlyMap<string, { id: string }>;
    existingItemCodes?: ReadonlySet<string>;
    maxRows?: number;
  } = {},
): OpeningExcelResult {
  let chosen: { sheet: BoqSheet; headerRow: number; cols: Partial<Record<OpeningCol, number>> } | null = null;
  for (const sheet of sheets) {
    const m = matchHeaderRow(sheet.rows);
    if (m) {
      chosen = { sheet, ...m };
      break;
    }
  }
  if (!chosen) {
    return {
      sheetName: null,
      rowCount: 0,
      rows: [],
      errors: ['Không tìm thấy bảng nhập đầu kỳ: cần ít nhất cột "Mã loại" (hoặc "Mã công cụ").'],
    };
  }

  const maxRows = options.maxRows ?? 2000;
  const dataRows = chosen.sheet.rows.slice(chosen.headerRow + 1, chosen.headerRow + 1 + maxRows);
  const { cols } = chosen;
  const errors: string[] = [];
  const parsedRows: ParsedOpeningRow[] = [];
  const seenItemCodes = new Set<string>();
  let rowCount = 0;

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i] ?? [];
    const rowNumber = chosen.headerRow + 2 + i;
    const typeCodeRaw = cols.typeCode !== undefined ? cellStr(row[cols.typeCode]) : '';
    const rawQtyCell = cols.quantity !== undefined ? row[cols.quantity] : null;
    const qtyRaw = cellStr(rawQtyCell);
    const itemCodeRaw = cols.itemCode !== undefined ? cellStr(row[cols.itemCode]) : '';
    const serialRaw = cols.serialNumber !== undefined ? cellStr(row[cols.serialNumber]) : '';
    const brandRaw = cols.brand !== undefined ? cellStr(row[cols.brand]) : '';
    const dateRaw = cols.putInUseDate !== undefined ? cellStr(row[cols.putInUseDate]) : '';
    const condRaw = cols.condition !== undefined ? cellStr(row[cols.condition]) : '';
    const whCodeRaw = cols.warehouseCode !== undefined ? cellStr(row[cols.warehouseCode]) : '';
    const prjCodeRaw = cols.projectCode !== undefined ? cellStr(row[cols.projectCode]) : '';
    const noteRaw = cols.note !== undefined ? cellStr(row[cols.note]) : '';

    if (!typeCodeRaw && !qtyRaw && !itemCodeRaw && !noteRaw) continue;
    rowCount += 1;
    const at = `Dòng ${rowNumber}`;

    const type = typesByCode.get(typeCodeRaw.toLowerCase());
    if (!type) {
      errors.push(`${at}: không tìm thấy loại công cụ mã "${typeCodeRaw}".`);
      continue;
    }
    if (!type.active) {
      errors.push(`${at}: loại công cụ "${type.code}" đã ngừng dùng.`);
      continue;
    }

    // Xác định vị trí nhận (kho hoặc dự án)
    let target: OpeningTargetRef | null = options.defaultTarget ?? null;
    if (whCodeRaw && prjCodeRaw) {
      errors.push(`${at}: chỉ ghi một trong hai cột "Mã kho" hoặc "Mã dự án".`);
      continue;
    }
    if (whCodeRaw) {
      const wh = options.warehousesByCode?.get(whCodeRaw.toLowerCase());
      if (!wh) {
        errors.push(`${at}: không tìm thấy kho mã "${whCodeRaw}".`);
        continue;
      }
      if (!wh.active) {
        errors.push(`${at}: kho "${whCodeRaw}" đã ngừng dùng.`);
        continue;
      }
      target = { kind: 'KHO', warehouseId: wh.id, projectId: null, scopeProjectId: wh.projectId };
    } else if (prjCodeRaw) {
      const prj = options.projectsByCode?.get(prjCodeRaw.toLowerCase());
      if (!prj) {
        errors.push(`${at}: không tìm thấy dự án mã "${prjCodeRaw}".`);
        continue;
      }
      target = { kind: 'DU_AN', warehouseId: null, projectId: prj.id, scopeProjectId: prj.id };
    }
    if (!target) {
      errors.push(`${at}: chưa chọn kho hoặc dự án nhận công cụ.`);
      continue;
    }

    // Tình trạng
    let condition: ToolCondition = 'TOT';
    if (condRaw) {
      const mapped = CONDITION_MAP[normalizeText(condRaw)];
      if (!mapped) {
        errors.push(`${at}: tình trạng "${condRaw}" không hợp lệ (chỉ nhận Tốt, Cần sửa, Đang sửa, Hỏng).`);
        continue;
      }
      condition = mapped;
    }

    // Ngày đưa vào dùng
    let putInUseDate: Date | null = null;
    if (dateRaw) {
      putInUseDate = parseIsoDateCell(dateRaw);
      if (!putInUseDate) {
        errors.push(`${at}: ngày đưa vào dùng "${dateRaw}" phải có dạng YYYY-MM-DD.`);
        continue;
      }
    }

    // Số lượng và mã cái theo chế độ theo dõi
    if (type.trackingMode === 'THEO_CAI') {
      const qty = qtyRaw === '' ? QUANTITY_SCALE : parsePositiveQuantity(typeof rawQtyCell === 'number' ? rawQtyCell : qtyRaw);
      const whole = qty !== null ? asWholePositiveInt(qty) : null;
      if (whole === null || whole > 500) {
        errors.push(`${at}: loại theo cái "${type.code}" cần số lượng là số nguyên dương (tối đa 500/dòng).`);
        continue;
      }
      if (itemCodeRaw) {
        if (whole !== 1) {
          errors.push(`${at}: đã ghi mã cái "${itemCodeRaw}" thì số lượng phải bằng 1.`);
          continue;
        }
        const key = itemCodeRaw.toLowerCase();
        if (seenItemCodes.has(key)) {
          errors.push(`${at}: mã cái "${itemCodeRaw}" bị lặp trong tệp.`);
          continue;
        }
        if (options.existingItemCodes?.has(key)) {
          errors.push(`${at}: mã cái "${itemCodeRaw}" đã tồn tại trong hệ thống.`);
          continue;
        }
        seenItemCodes.add(key);
      }
      parsedRows.push({
        rowNumber,
        toolTypeId: type.id,
        toolTypeCode: type.code,
        trackingMode: type.trackingMode,
        quantity: qty!,
        itemCode: itemCodeRaw || null,
        serialNumber: serialRaw || null,
        brand: brandRaw || null,
        putInUseDate,
        condition,
        target,
        note: noteRaw || null,
      });
    } else {
      if (itemCodeRaw) {
        errors.push(`${at}: loại theo lô "${type.code}" không ghi cột "Mã cái".`);
        continue;
      }
      const qty = parsePositiveQuantity(typeof rawQtyCell === 'number' ? rawQtyCell : qtyRaw);
      if (qty === null) {
        errors.push(`${at}: số lượng "${qtyRaw}" không hợp lệ (phải là số dương, tối đa 4 chữ số lẻ).`);
        continue;
      }
      parsedRows.push({
        rowNumber,
        toolTypeId: type.id,
        toolTypeCode: type.code,
        trackingMode: type.trackingMode,
        quantity: qty,
        itemCode: null,
        serialNumber: null,
        brand: null,
        putInUseDate: null,
        condition,
        target,
        note: noteRaw || null,
      });
    }
  }

  if (rowCount === 0) errors.push('Tệp nhập đầu kỳ không có dòng dữ liệu nào.');
  return { sheetName: chosen.sheet.name, rowCount, rows: parsedRows, errors };
}

export function formatToolQuantity(value: bigint | { toFixed(d: number): string }): string {
  if (typeof value === 'bigint') return formatQuantity(value);
  const scaled = parseQuantity(value.toFixed(4)) ?? 0n;
  return formatQuantity(scaled);
}
