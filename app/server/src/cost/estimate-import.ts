// Nhập dự toán Excel kiểu Eta và GXD vào BOQ hợp đồng hoặc dự toán nội bộ.
// Dùng bộ đọc bảng tính của BOQ (`readWorkbook`) và cách làm tròn tiền sẵn có.
// Bố cục cột là giả lập theo cách các phần mềm này thường ghi — CHUA-DOI-CHIEU với tệp xuất thật của 368.
// Người dùng luôn xem trước và sửa được cách ghép cột trước khi ghi. Mã định mức giữ riêng, không trộn vào mã hiệu.
import { cellMoney, normalizeNumericText } from '../boq/boq-parser.js';
import { normalizeText } from '../boq/readers/text.js';
import type { BoqSheet, CellValue } from '../boq/readers/types.js';
import { formatQuantity, lineAmount, parseQuantity, type Money, type RoundingRule, DEFAULT_ROUNDING } from '../money/money.js';

export const ESTIMATE_FIELDS = ['normCode', 'code', 'description', 'unit', 'quantity', 'materialPrice', 'laborPrice', 'machinePrice', 'unitPrice', 'amount'] as const;
export type EstimateField = (typeof ESTIMATE_FIELDS)[number];
export type EstimateMapping = Partial<Record<EstimateField, number>>;

const SYNONYMS: Record<EstimateField, string[]> = {
  normCode: ['ma dinh muc', 'ma dm', 'ky hieu dinh muc', 'ma hieu dinh muc'],
  code: ['ma hieu', 'ma cong tac', 'ky hieu', 'ma cv'],
  description: ['ten cong tac', 'ten cong viec', 'noi dung cong viec', 'ten cong viec / dien giai khoi luong', 'noi dung', 'dien giai'],
  unit: ['don vi tinh', 'don vi', 'dvt'],
  quantity: ['khoi luong', 'kl'],
  materialPrice: ['don gia vat lieu', 'don gia vl', 'gia vat lieu'],
  laborPrice: ['don gia nhan cong', 'don gia nc', 'gia nhan cong'],
  machinePrice: ['don gia may thi cong', 'don gia may', 'don gia m', 'gia may'],
  unitPrice: ['don gia tong hop', 'don gia tong', 'don gia'],
  amount: ['thanh tien', 'gia tri'],
};

export interface EstimateRow {
  dong: number;
  normCode: string | null;
  code: string | null;
  description: string;
  unit: string | null;
  quantity: bigint;
  materialPrice: Money | null;
  laborPrice: Money | null;
  machinePrice: Money | null;
  unitPrice: Money;
  amount: Money;
  fileAmount: Money | null;
  lech: boolean;
}

export interface EstimatePreview {
  phanMem: 'eta' | 'gxd' | 'chung';
  trangTinh: string;
  cacTrangTinh: string[];
  dongTieuDe: number;
  banGhep: EstimateMapping;
  tieuDeCot: (string | null)[];
  dong: EstimateRow[];
  loi: string[];
  canhBao: string[];
  ghiChu: string;
}

const NOTE = 'Bố cục Eta và GXD trong phần mềm là bố cục giả lập, chưa đối chiếu tệp xuất thật. Phải thử lại với tệp 368 gửi trước khi dùng cho hợp đồng.';

function textOf(value: CellValue): string {
  return value === null ? '' : String(value).trim();
}

/** Ô ngoài lưới (readWorkbook cắt ô trống cuối dòng) coi như trống, không thành chữ "undefined". */
function cellAt(row: CellValue[], index: number | undefined): CellValue {
  if (index === undefined || index < 0) return null;
  return row[index] ?? null;
}

function quantityOf(value: CellValue): bigint | null {
  if (value === null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return parseQuantity(String(value));
  if (typeof value !== 'string') return null;
  const text = normalizeNumericText(value);
  return text === null ? null : parseQuantity(text);
}

function scoreCell(cell: string, synonym: string): number {
  if (!cell || !synonym) return 0;
  if (cell === synonym) return 3;
  if (cell.startsWith(synonym) && synonym.length >= 6) return 2;
  if (synonym.length >= 8 && cell.includes(synonym)) return 1;
  return 0;
}

/** Ghép cột: mỗi ô tiêu đề chọn trường khớp nhất, không gán một cột cho hai trường. */
export function mapEstimateHeader(row: CellValue[]): { mapping: EstimateMapping; score: number } {
  const mapping: EstimateMapping = {};
  let score = 0;
  const used = new Set<EstimateField>();
  row.forEach((value, index) => {
    const cell = normalizeText(textOf(value));
    if (!cell) return;
    let best: { field: EstimateField; score: number } | null = null;
    for (const field of ESTIMATE_FIELDS) {
      if (used.has(field)) continue;
      for (const synonym of SYNONYMS[field]) {
        const s = scoreCell(cell, synonym);
        if (s > 0 && (!best || s > best.score)) best = { field, score: s };
      }
    }
    if (!best) return;
    mapping[best.field] = index;
    used.add(best.field);
    score += best.score;
  });
  return { mapping, score };
}

export function detectEstimateSoftware(sheet: BoqSheet): 'eta' | 'gxd' | 'chung' {
  const blob = normalizeText([sheet.name, ...sheet.rows.slice(0, 8).flat().map(textOf)].join(' '));
  if (/\beta\b|du toan eta|dutoaneta/.test(blob)) return 'eta';
  if (/\bgxd\b|gia xay dung|giaxaydung/.test(blob)) return 'gxd';
  return 'chung';
}

function findHeader(sheet: BoqSheet, forcedRow?: number, forced?: EstimateMapping): { headerRow: number; mapping: EstimateMapping } | null {
  if (forced && forced.description !== undefined && (forced.quantity !== undefined || forced.amount !== undefined)) {
    return { headerRow: (forcedRow ?? 1) - 1, mapping: forced };
  }
  const limit = Math.min(sheet.rows.length, 40);
  let best: { headerRow: number; mapping: EstimateMapping; score: number } | null = null;
  for (let i = 0; i < limit; i += 1) {
    if (forcedRow !== undefined && i !== forcedRow - 1) continue;
    const found = mapEstimateHeader(sheet.rows[i] ?? []);
    const ok = found.mapping.description !== undefined && (found.mapping.quantity !== undefined || found.mapping.amount !== undefined);
    if (!ok) continue;
    if (!best || found.score > best.score) best = { headerRow: i, mapping: found.mapping, score: found.score };
  }
  return best ? { headerRow: best.headerRow, mapping: best.mapping } : null;
}

export function parseEstimateSheet(sheet: BoqSheet, options: { headerRow?: number; mapping?: EstimateMapping; rule?: RoundingRule } = {}): Omit<EstimatePreview, 'trangTinh' | 'cacTrangTinh' | 'phanMem'> & { phanMem: 'eta' | 'gxd' | 'chung' } {
  const rule = options.rule ?? DEFAULT_ROUNDING;
  const phanMem = detectEstimateSoftware(sheet);
  const header = findHeader(sheet, options.headerRow, options.mapping);
  const warnings = [NOTE];
  if (phanMem !== 'chung') warnings.push(`Nhận ra dấu hiệu ${phanMem === 'eta' ? 'Eta' : 'GXD'} trên trang. Đây chỉ là gợi ý.`);
  if (!header) {
    return {
      phanMem, dongTieuDe: options.headerRow ?? 0, banGhep: options.mapping ?? {}, tieuDeCot: [], dong: [], loi: ['Không thấy dòng tiêu đề có cột nội dung và cột khối lượng hoặc thành tiền.'], canhBao: warnings, ghiChu: NOTE,
    };
  }
  const { mapping } = header;
  const titles = (sheet.rows[header.headerRow] ?? []).map((c) => textOf(c) || null);
  const rows: EstimateRow[] = [];
  const errors: string[] = [];
  for (let i = header.headerRow + 1; i < sheet.rows.length; i += 1) {
    const row = sheet.rows[i] ?? [];
    if (row.every((c) => textOf(c) === '')) continue;
    const description = textOf(cellAt(row, mapping.description));
    const quantity = mapping.quantity === undefined ? null : quantityOf(cellAt(row, mapping.quantity));
    const fileAmount = mapping.amount === undefined ? null : cellMoney(cellAt(row, mapping.amount), rule);
    if (!description && quantity === null && fileAmount === null) continue;
    const where = `Dòng ${i + 1}`;
    if (!description) {
      errors.push(`${where}: thiếu tên công tác.`);
      continue;
    }
    if (quantity === null || quantity <= 0n) {
      // Dòng nhóm (không có khối lượng) bỏ qua, không chặn.
      warnings.push(`${where}: "${description}" không có khối lượng nên không đưa vào danh sách.`);
      continue;
    }
    const materialPrice = mapping.materialPrice === undefined ? null : cellMoney(cellAt(row, mapping.materialPrice), rule);
    const laborPrice = mapping.laborPrice === undefined ? null : cellMoney(cellAt(row, mapping.laborPrice), rule);
    const machinePrice = mapping.machinePrice === undefined ? null : cellMoney(cellAt(row, mapping.machinePrice), rule);
    const explicit = mapping.unitPrice === undefined ? null : cellMoney(cellAt(row, mapping.unitPrice), rule);
    const parts = [materialPrice, laborPrice, machinePrice].filter((v): v is Money => v !== null);
    const unitPrice = explicit ?? (parts.length ? parts.reduce((s, v) => s + v, 0n) : null);
    if (unitPrice === null) {
      errors.push(`${where}: chưa có đơn giá (tổng hoặc vật liệu, nhân công, máy).`);
      continue;
    }
    if (unitPrice < 0n) {
      errors.push(`${where}: đơn giá âm.`);
      continue;
    }
    const amount = lineAmount(quantity, unitPrice, rule);
    const lech = fileAmount !== null && fileAmount !== amount;
    const norm = mapping.normCode === undefined ? '' : textOf(cellAt(row, mapping.normCode));
    const code = mapping.code === undefined ? '' : textOf(cellAt(row, mapping.code));
    rows.push({
      dong: i + 1,
      normCode: norm ? norm.slice(0, 40) : null,
      code: code ? code.slice(0, 60) : null,
      description: description.slice(0, 500),
      unit: mapping.unit === undefined ? null : textOf(cellAt(row, mapping.unit)) || null,
      quantity,
      materialPrice, laborPrice, machinePrice, unitPrice, amount, fileAmount, lech,
    });
  }
  if (!rows.length && !errors.length) errors.push('Không có dòng khối lượng nào sau dòng tiêu đề.');
  return { phanMem, dongTieuDe: header.headerRow + 1, banGhep: mapping, tieuDeCot: titles, dong: rows, loi: errors, canhBao: warnings, ghiChu: NOTE };
}

export function estimatePreview(sheets: BoqSheet[], options: { sheetName?: string; headerRow?: number; mapping?: EstimateMapping; rule?: RoundingRule } = {}): EstimatePreview {
  const names = sheets.map((s) => s.name);
  const sheet = (options.sheetName ? sheets.find((s) => s.name === options.sheetName) : null) ?? [...sheets].sort((a, b) => detectRank(b) - detectRank(a))[0];
  if (!sheet) {
    return { phanMem: 'chung', trangTinh: '', cacTrangTinh: [], dongTieuDe: 0, banGhep: {}, tieuDeCot: [], dong: [], loi: ['Tệp không có trang tính.'], canhBao: [NOTE], ghiChu: NOTE };
  }
  const parsed = parseEstimateSheet(sheet, options);
  return { ...parsed, trangTinh: sheet.name, cacTrangTinh: names };
}

function detectRank(sheet: BoqSheet): number {
  const header = findHeader(sheet);
  const software = detectEstimateSoftware(sheet);
  return (header ? 10 : 0) + (software === 'chung' ? 0 : 5);
}

/** Dòng gửi ra API: khối lượng là chuỗi 4 chữ số lẻ, tiền là chuỗi số nguyên. */
export function presentEstimateRow(row: EstimateRow) {
  const money = (v: Money | null) => (v === null ? null : v.toString());
  return {
    dong: row.dong, maDinhMuc: row.normCode, maHieu: row.code, tenCongTac: row.description, donVi: row.unit,
    khoiLuong: formatQuantity(row.quantity),
    donGiaVatLieu: money(row.materialPrice), donGiaNhanCong: money(row.laborPrice), donGiaMay: money(row.machinePrice),
    donGia: row.unitPrice.toString(), thanhTien: row.amount.toString(), thanhTienTep: money(row.fileAmount), lech: row.lech,
  };
}
