// M15-4b (docs/51 mục M15.6 thẻ Ánh xạ, 9.13): đọc tệp Excel ánh xạ sang mã bên kế toán — hàm thuần, không đọc cơ sở dữ liệu.
// Mã nội bộ trong tệp là MÃ NGHIỆP VỤ người dùng biết (mã đối tác, mã dự án, mã vật tư, mã kho, mã khoản mục, mã loại chứng từ), không phải mã
// bản ghi; máy chủ tra ra mã bản ghi. Có lỗi ở bất kỳ dòng nào thì không ghi dòng nào (người nhập sửa tệp rồi nhập lại).
import type { BoqSheet, CellValue } from '../boq/readers/types.js';
import { MAPPING_KINDS, MAPPING_NAMES, type MappingKind } from './accounting-calc.js';

export const MAPPING_SHEET = 'Anh xa';
export const MAPPING_HEADERS = { kind: 'Loại', internal: 'Mã nội bộ', code: 'Mã bên kế toán', name: 'Tên bên kế toán', from: 'Hiệu lực từ' } as const;
const MAX_HEADER_SCAN = 10;
const MAX_ROWS = 5000;

export interface MappingFileLine {
  rowNo: number;
  kind: MappingKind;
  internalCode: string;
  externalCode: string;
  /** undefined: tệp không có cột tên — giữ tên đang có. */
  externalName: string | null | undefined;
  effectiveFrom: string;
}

const text = (v: CellValue | undefined): string => (v === null || v === undefined ? '' : String(v).trim());
const fold = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Loại ánh xạ ghi bằng mã (DOI_TUONG) hoặc tên tiếng Việt ("Đối tượng (đối tác)", "Đối tượng", "Vật tư"…); không khớp thì null. */
export function parseMappingKind(v: CellValue | undefined): MappingKind | null {
  const raw = text(v);
  if (!raw) return null;
  const upper = raw.toUpperCase();
  if ((MAPPING_KINDS as readonly string[]).includes(upper)) return upper as MappingKind;
  const f = fold(raw);
  for (const k of MAPPING_KINDS) {
    const name = fold(MAPPING_NAMES[k]);
    if (f === name || f === name.replace(/\s*\(.*\)$/, '')) return k;
  }
  return null;
}

/** Ngày hiệu lực: "YYYY-MM-DD" (ô ngày của Excel đã đọc thành dạng này) hoặc "dd/mm/yyyy"; ngày không có thật thì null. */
export function parseMappingDate(v: CellValue | undefined): string | null {
  const raw = text(v);
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const vn = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (vn) [y, m, d] = [Number(vn[3]), Number(vn[2]), Number(vn[1])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * Đọc trang "Anh xa" (không có thì trang đầu). Dòng tiêu đề là dòng đầu (trong 10 dòng) có đủ cột "Loại", "Mã nội bộ", "Mã bên kế toán";
 * "Tên bên kế toán" tùy chọn; "Hiệu lực từ" tùy chọn (trống thì lấy `defaultFrom`). Cùng loại + mã nội bộ + ngày hiệu lực lặp lại thì lỗi.
 */
export function parseMappingSheets(sheets: readonly BoqSheet[], defaultFrom: string): { dong: MappingFileLine[]; loi: string[] } {
  const sheet = sheets.find((s) => s.name === MAPPING_SHEET) ?? sheets[0];
  if (!sheet) return { dong: [], loi: ['Tệp không có trang nào.'] };
  let headerIndex = -1;
  let cols = { kind: -1, internal: -1, code: -1, name: -1, from: -1 };
  for (let i = 0; i < Math.min(MAX_HEADER_SCAN, sheet.rows.length); i++) {
    const header = (sheet.rows[i] ?? []).map((c) => text(c));
    const kind = header.indexOf(MAPPING_HEADERS.kind);
    const internal = header.indexOf(MAPPING_HEADERS.internal);
    const code = header.indexOf(MAPPING_HEADERS.code);
    if (kind >= 0 && internal >= 0 && code >= 0) {
      headerIndex = i;
      cols = { kind, internal, code, name: header.indexOf(MAPPING_HEADERS.name), from: header.indexOf(MAPPING_HEADERS.from) };
      break;
    }
  }
  if (headerIndex < 0) return { dong: [], loi: [`Trang "${sheet.name}": không thấy dòng tiêu đề có cột "${MAPPING_HEADERS.kind}", "${MAPPING_HEADERS.internal}", "${MAPPING_HEADERS.code}" trong ${MAX_HEADER_SCAN} dòng đầu.`] };
  const body = sheet.rows.slice(headerIndex + 1);
  if (body.length > MAX_ROWS) return { dong: [], loi: [`Tệp có quá ${MAX_ROWS} dòng; hãy chia thành nhiều tệp.`] };
  const dong: MappingFileLine[] = [];
  const loi: string[] = [];
  const seen = new Map<string, number>();
  body.forEach((cells, i) => {
    const rowNo = headerIndex + 2 + i;
    const rawKind = text(cells[cols.kind]);
    const internalCode = text(cells[cols.internal]);
    const externalCode = text(cells[cols.code]);
    const externalName = cols.name >= 0 ? text(cells[cols.name]) || null : undefined;
    const rawFrom = cols.from >= 0 ? cells[cols.from] : null;
    if (!rawKind && !internalCode && !externalCode && !externalName && !text(rawFrom)) return;
    const where = `Dòng ${rowNo}`;
    const kind = parseMappingKind(rawKind);
    if (!kind) return void loi.push(`${where}: loại "${rawKind}" không có trong danh mục (${MAPPING_KINDS.map((k) => MAPPING_NAMES[k]).join(', ')}).`);
    if (!internalCode) return void loi.push(`${where}: thiếu mã nội bộ.`);
    if (!externalCode) return void loi.push(`${where}: thiếu mã bên kế toán.`);
    if (internalCode.length > 200 || externalCode.length > 100 || (externalName?.length ?? 0) > 300) return void loi.push(`${where}: mã hoặc tên dài quá giới hạn.`);
    const from = text(rawFrom) ? parseMappingDate(rawFrom) : defaultFrom;
    if (!from) return void loi.push(`${where}: ngày hiệu lực "${text(rawFrom)}" không hợp lệ (ghi dạng dd/mm/yyyy).`);
    const key = `${kind}|${internalCode.toUpperCase()}|${from}`;
    if (seen.has(key)) return void loi.push(`${where}: ${MAPPING_NAMES[kind].toLowerCase()} ${internalCode} hiệu lực từ ${from} lặp lại (đã có ở dòng ${seen.get(key)}).`);
    seen.set(key, rowNo);
    dong.push({ rowNo, kind, internalCode, externalCode, externalName, effectiveFrom: from });
  });
  if (!loi.length && !dong.length) loi.push('Tệp không có dòng ánh xạ nào.');
  return loi.length ? { dong: [], loi } : { dong, loi };
}

export type MappingImportAction = 'TAO' | 'SUA' | 'GIU';

/** Việc làm với một dòng: thêm mới; sửa dòng đang có cùng ngày hiệu lực (mã hoặc tên khác); giữ nguyên (y hệt). */
export function planMappingLine(existing: { externalCode: string; externalName: string | null } | null, line: Pick<MappingFileLine, 'externalCode' | 'externalName'>): MappingImportAction {
  if (!existing) return 'TAO';
  const sameName = line.externalName === undefined || (existing.externalName ?? null) === line.externalName;
  return existing.externalCode === line.externalCode && sameName ? 'GIU' : 'SUA';
}
