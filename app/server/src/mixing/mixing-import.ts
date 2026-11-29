// M16-1b (docs/51 mục M16.4 "Nhập tệp trạm"): đọc tệp xuất từ máy tính điều khiển trạm trộn — hàm thuần, không đọc cơ sở dữ liệu.
// - Cách ghép cột giống nhập BOQ (boq/readers): tự dò dòng tiêu đề theo từ khóa (đã bỏ dấu), hoặc người nhập chỉ rõ dòng tiêu đề và
//   cách ghép cột (`banGhep`). Mỗi dòng của tệp là MỘT mẻ; mỗi vật tư có cột thực cân, có thể thêm cột khối lượng đặt và số lô.
// - Cột vật tư ghi bằng MÃ VẬT TƯ của danh mục (người dùng biết), máy chủ tra ra mã bản ghi.
// - Thời điểm trộn trong tệp là giờ Việt Nam (máy trạm ghi giờ địa phương, không có múi giờ) → ghi kèm +07:00.
// - Mẻ trùng số trong cùng trạm, cùng ngày (giờ Việt Nam): dòng sau trong tệp và mẻ đã có trong phần mềm đều bỏ qua và báo.
// Mẫu tệp của từng hãng máy trạm CHUA-DOI-CHIEU (chưa có tệp mẫu thật của 368): từ khóa tiêu đề dưới đây là mặc định do phần mềm đặt.
import { z } from 'zod';
import { normalizeText } from '../boq/readers/text.js';
import type { BoqSheet, CellValue } from '../boq/readers/types.js';
import { parseQuantity } from '../money/money.js';

export const MAX_FILE_ROWS = 5000;
const MAX_HEADER_SCAN = 15;

/** Cột của các trường mẻ (chỉ số cột từ 0). Có `thoiDiem` (ngày giờ một ô) hoặc `ngay` + `gio` (hai ô). */
export interface StationColumnMapping {
  so: number;
  thoiDiem?: number;
  ngay?: number;
  gio?: number;
  maCapPhoi: number;
  khoiLuong: number;
  doAm?: number;
  /** Mỗi vật tư: cột thực cân (bắt buộc), cột khối lượng đặt, cột số lô (tùy chọn). */
  thanhPhan: { maVatTu: string; thucCan: number; dat?: number; soLo?: number }[];
}

const zCol = z.number().int().min(0).max(59);
export const StationMappingInput = z
  .object({
    so: zCol,
    thoiDiem: zCol.optional(),
    ngay: zCol.optional(),
    gio: zCol.optional(),
    maCapPhoi: zCol,
    khoiLuong: zCol,
    doAm: zCol.optional(),
    thanhPhan: z
      .array(z.object({ maVatTu: z.string().trim().min(1).max(100), thucCan: zCol, dat: zCol.optional(), soLo: zCol.optional() }).strict())
      .min(1, 'Cách ghép cột phải có ít nhất một cột vật tư thực cân.')
      .max(50),
  })
  .strict()
  .refine((m) => m.thoiDiem !== undefined || m.ngay !== undefined, { message: 'Cách ghép cột phải có cột thời điểm trộn (thoiDiem) hoặc cột ngày (ngay).' })
  .refine((m) => new Set(m.thanhPhan.map((c) => c.maVatTu.toUpperCase())).size === m.thanhPhan.length, { message: 'Một mã vật tư chỉ ghép một lần.' });

/** Từ khóa tiêu đề cột (đã bỏ dấu, chữ thường) — khớp nguyên ô. */
const FIELD_SYNONYMS: Record<'so' | 'thoiDiem' | 'ngay' | 'gio' | 'maCapPhoi' | 'khoiLuong' | 'doAm', string[]> = {
  so: ['so me', 'me so', 'so', 'ma me', 'so phieu', 'batch', 'batch no', 'batch no.', 'stt me'],
  thoiDiem: ['thoi diem', 'thoi diem tron', 'thoi gian tron', 'ngay gio', 'ngay gio tron', 'thoi gian', 'date time', 'datetime'],
  ngay: ['ngay', 'ngay tron', 'date'],
  gio: ['gio', 'gio tron', 'time'],
  maCapPhoi: ['ma cap phoi', 'cap phoi', 'mac', 'mac be tong', 'ma san pham', 'recipe', 'recipe code'],
  khoiLuong: ['khoi luong', 'khoi luong me', 'kl', 'kl me', 'the tich', 'san luong', 'volume', 'm3', 'tan'],
  doAm: ['do am', 'do am cot lieu', 'moisture'],
};
const ACTUAL_PREFIXES = ['thuc can', 'tc', 'thuc te', 'actual'];
const TARGET_PREFIXES = ['dat', 'kl dat', 'target', 'set'];
const LOT_PREFIXES = ['so lo', 'lo', 'lot'];

/** Cột vật tư theo tiêu đề: "<mã>" hoặc "Thực cân <mã>" → thực cân; "Đặt <mã>" → khối lượng đặt; "Số lô <mã>" → số lô. */
function materialHeader(text: string, codes: Map<string, string>): { code: string; kind: 'thucCan' | 'dat' | 'soLo' } | null {
  const direct = codes.get(text);
  if (direct) return { code: direct, kind: 'thucCan' };
  const groups: [string[], 'thucCan' | 'dat' | 'soLo'][] = [[LOT_PREFIXES, 'soLo'], [ACTUAL_PREFIXES, 'thucCan'], [TARGET_PREFIXES, 'dat']];
  for (const [prefixes, kind] of groups) {
    for (const p of prefixes) {
      for (const sep of [' ', ' - ', '_', ': ']) {
        if (text.startsWith(p + sep)) {
          const code = codes.get(text.slice((p + sep).length).trim());
          if (code) return { code, kind };
        }
        if (text.endsWith(sep + p)) {
          const code = codes.get(text.slice(0, text.length - (sep + p).length).trim());
          if (code) return { code, kind };
        }
      }
    }
  }
  return null;
}

/**
 * Tự dò dòng tiêu đề trong 15 dòng đầu: dòng đầu tiên có đủ cột số mẻ, mã cấp phối, khối lượng, thời điểm (hoặc ngày) và ít nhất một
 * cột thực cân của vật tư có mã trong `materialCodes`. Không thấy thì null (người nhập chỉ rõ dòng tiêu đề và cách ghép cột).
 */
export function detectStationHeader(sheet: BoqSheet, materialCodes: readonly string[]): { headerRow: number; mapping: StationColumnMapping } | null {
  const codes = new Map(materialCodes.map((c) => [normalizeText(c), c]));
  for (let r = 0; r < Math.min(MAX_HEADER_SCAN, sheet.rows.length); r++) {
    const cells = (sheet.rows[r] ?? []).map((c) => normalizeText(c));
    const found: Partial<Record<keyof typeof FIELD_SYNONYMS, number>> = {};
    const comps = new Map<string, { maVatTu: string; thucCan?: number; dat?: number; soLo?: number }>();
    cells.forEach((text, col) => {
      if (!text) return;
      for (const field of Object.keys(FIELD_SYNONYMS) as (keyof typeof FIELD_SYNONYMS)[]) {
        if (found[field] === undefined && FIELD_SYNONYMS[field].includes(text)) {
          found[field] = col;
          return;
        }
      }
      const m = materialHeader(text, codes);
      if (m) {
        const entry = comps.get(m.code) ?? { maVatTu: m.code };
        if (entry[m.kind] === undefined) entry[m.kind] = col;
        comps.set(m.code, entry);
      }
    });
    const thanhPhan = [...comps.values()].filter((c): c is StationColumnMapping['thanhPhan'][number] => c.thucCan !== undefined);
    if (found.so === undefined || found.maCapPhoi === undefined || found.khoiLuong === undefined || thanhPhan.length === 0) continue;
    if (found.thoiDiem === undefined && found.ngay === undefined) continue;
    const mapping: StationColumnMapping = { so: found.so, maCapPhoi: found.maCapPhoi, khoiLuong: found.khoiLuong, thanhPhan };
    if (found.thoiDiem !== undefined) mapping.thoiDiem = found.thoiDiem;
    else {
      mapping.ngay = found.ngay;
      if (found.gio !== undefined) mapping.gio = found.gio;
    }
    if (found.doAm !== undefined) mapping.doAm = found.doAm;
    return { headerRow: r, mapping };
  }
  return null;
}

const text = (v: CellValue | undefined): string => (v === null || v === undefined ? '' : String(v).trim());
const pad = (n: number) => String(n).padStart(2, '0');

function validDate(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

function validTime(h: number, mi: number, s: number): string | null {
  if (h > 23 || mi > 59 || s > 59) return null;
  return `${pad(h)}:${pad(mi)}:${pad(s)}`;
}

/** Số ngày kiểu Excel (từ 30/12/1899) → ngày; phần lẻ → giờ (làm tròn đến giây). */
function fromSerial(serial: number): { date: string; time: string } {
  const totalSeconds = Math.round(serial * 86_400);
  const ms = Date.UTC(1899, 11, 30) + totalSeconds * 1000;
  const iso = new Date(ms).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 19) };
}

function parseDatePart(raw: string): string | null {
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (m) return validDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(raw);
  if (m) return validDate(Number(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

function parseTimePart(raw: string): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
  return m ? validTime(Number(m[1]), Number(m[2]), Number(m[3] ?? 0)) : null;
}

/**
 * Thời điểm trộn → chuỗi ISO giờ Việt Nam ("YYYY-MM-DDTHH:mm:ss+07:00"). Nhận một ô ngày giờ ("2026-11-20 08:15", "20/11/2026 08:15:30",
 * số ngày kiểu Excel) hoặc ô ngày + ô giờ ("08:15", "1899-12-30 08:15:00", phần lẻ ngày). Thiếu giờ thì 00:00:00. Sai thì null.
 */
export function parseMixTime(dateCell: CellValue | undefined, timeCell?: CellValue | undefined): string | null {
  let date: string | null = null;
  let time: string | null = null;
  if (typeof dateCell === 'number') {
    if (!(dateCell > 0)) return null;
    ({ date, time } = fromSerial(dateCell));
  } else {
    const raw = text(dateCell).replace('T', ' ').replace(/\s+/g, ' ');
    if (!raw) return null;
    const [d, t] = raw.split(' ');
    date = parseDatePart(d);
    if (!date) return null;
    time = t === undefined ? '00:00:00' : parseTimePart(t);
    if (!time) return null;
  }
  if (timeCell !== undefined && timeCell !== null && text(timeCell) !== '') {
    if (typeof timeCell === 'number') {
      if (timeCell < 0 || timeCell >= 1) return null;
      time = fromSerial(timeCell).time;
    } else {
      const raw = text(timeCell).replace('T', ' ');
      const parts = raw.split(' ');
      // Ô giờ đúng 00:00 của Excel đọc ra chỉ còn ngày gốc 1899-12-30.
      time = parts.length === 1 && parseDatePart(parts[0]) ? '00:00:00' : parseTimePart(parts[parts.length - 1]);
      if (!time) return null;
    }
  }
  return `${date}T${time}+07:00`;
}

/** Khối lượng trong ô → bigint × 10.000 (ô số đọc từ Excel là số thực: làm tròn đến 6 chữ số rồi đổi, nửa lên ở chữ số thứ 5). */
export function cellQuantity(v: CellValue | undefined): bigint | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? parseQuantity(v.toFixed(6)) : null;
  const raw = text(v).replace(/\s/g, '');
  if (!raw) return null;
  return parseQuantity(raw);
}

export interface StationFileComponent {
  maVatTu: string;
  thucCan: bigint;
  dat: bigint | null;
  soLo: string | null;
}

export interface StationFileRow {
  /** Số dòng trong tệp (đánh số từ 1 như Excel). */
  dongTep: number;
  so: string;
  thoiDiemTron: string;
  maCapPhoi: string;
  khoiLuong: bigint;
  doAm: string | null;
  thanhPhan: StationFileComponent[];
}

const SKIP_WORDS = /^(tong|tong cong|cong|total|sum)\b/;

/**
 * Đọc các dòng mẻ sau dòng tiêu đề theo cách ghép cột. Dòng trống (mọi cột đã ghép đều trống) và dòng tổng ("Tổng", "Cộng") bỏ qua.
 * Ô vật tư thực cân trống nghĩa là vật tư đó không dùng trong mẻ (không ghi dòng); ô có chữ không phải số là lỗi.
 */
export function parseStationRows(sheet: BoqSheet, headerRow: number, mapping: StationColumnMapping): { dong: StationFileRow[]; loi: string[] } {
  const body = sheet.rows.slice(headerRow + 1);
  if (body.length > MAX_FILE_ROWS) return { dong: [], loi: [`Tệp có quá ${MAX_FILE_ROWS} dòng; hãy chia thành nhiều tệp.`] };
  const cols = [mapping.so, mapping.thoiDiem, mapping.ngay, mapping.gio, mapping.maCapPhoi, mapping.khoiLuong, mapping.doAm, ...mapping.thanhPhan.flatMap((c) => [c.thucCan, c.dat, c.soLo])].filter((c): c is number => c !== undefined);
  const dong: StationFileRow[] = [];
  const loi: string[] = [];
  body.forEach((cells, i) => {
    const rowNo = headerRow + 2 + i;
    if (cols.every((c) => text(cells[c]) === '')) return;
    if (SKIP_WORDS.test(normalizeText(cells[mapping.so] ?? null))) return;
    const errs: string[] = [];
    const so = text(cells[mapping.so]);
    if (!so) errs.push('thiếu số mẻ');
    else if (so.length > 50) errs.push('số mẻ dài quá 50 ký tự');
    const at = mapping.thoiDiem !== undefined ? parseMixTime(cells[mapping.thoiDiem]) : parseMixTime(cells[mapping.ngay!], mapping.gio !== undefined ? cells[mapping.gio] : undefined);
    if (!at) errs.push('thời điểm trộn không đọc được (cần dạng 20/11/2026 08:15 hoặc 2026-11-20 08:15)');
    const maCapPhoi = text(cells[mapping.maCapPhoi]);
    if (!maCapPhoi) errs.push('thiếu mã cấp phối');
    const khoiLuong = cellQuantity(cells[mapping.khoiLuong]);
    if (khoiLuong === null || khoiLuong <= 0n) errs.push('khối lượng mẻ phải là số lớn hơn 0');
    let doAm: string | null = null;
    if (mapping.doAm !== undefined && text(cells[mapping.doAm]) !== '') {
      const q = cellQuantity(cells[mapping.doAm]);
      if (q === null || q < 0n) errs.push('độ ẩm phải là số không âm');
      else doAm = text(cells[mapping.doAm]);
    }
    const thanhPhan: StationFileComponent[] = [];
    for (const c of mapping.thanhPhan) {
      const rawActual = text(cells[c.thucCan]);
      if (rawActual === '') continue;
      const thucCan = cellQuantity(cells[c.thucCan]);
      if (thucCan === null || thucCan < 0n) {
        errs.push(`thực cân của ${c.maVatTu} phải là số không âm`);
        continue;
      }
      let dat: bigint | null = null;
      if (c.dat !== undefined && text(cells[c.dat]) !== '') {
        dat = cellQuantity(cells[c.dat]);
        if (dat === null || dat < 0n) {
          errs.push(`khối lượng đặt của ${c.maVatTu} phải là số không âm`);
          continue;
        }
      }
      const soLo = c.soLo !== undefined ? text(cells[c.soLo]).slice(0, 100) || null : null;
      thanhPhan.push({ maVatTu: c.maVatTu, thucCan, dat, soLo });
    }
    if (thanhPhan.length === 0 && errs.length === 0) errs.push('không có khối lượng thực cân nào');
    if (errs.length) {
      loi.push(`Dòng ${rowNo}: ${errs.join('; ')}.`);
      return;
    }
    dong.push({ dongTep: rowNo, so, thoiDiemTron: at!, maCapPhoi, khoiLuong: khoiLuong!, doAm, thanhPhan });
  });
  return { dong, loi };
}

/** Ngày Việt Nam của chuỗi thời điểm "YYYY-MM-DDTHH:mm:ss+07:00" (chính là phần ngày). */
export const vnDayOfLocal = (iso: string): string => iso.slice(0, 10);

/** Khóa mẻ trùng: ngày Việt Nam + số mẻ (số mẻ so nguyên văn, như ràng buộc duy nhất của bảng). */
export const batchKey = (day: string, so: string): string => `${day}|${so}`;

/**
 * Đánh dấu dòng trùng: trùng với mẻ đã có trong phần mềm (`existing`) hoặc với dòng đứng trước trong cùng tệp. Trả tập chỉ số dòng
 * trùng và lý do của từng dòng.
 */
export function findDuplicates(rows: readonly StationFileRow[], existing: ReadonlySet<string>): Map<number, 'DA_CO' | 'TRUNG_TRONG_TEP'> {
  const seen = new Set<string>();
  const out = new Map<number, 'DA_CO' | 'TRUNG_TRONG_TEP'>();
  rows.forEach((r, i) => {
    const key = batchKey(vnDayOfLocal(r.thoiDiemTron), r.so);
    if (existing.has(key)) out.set(i, 'DA_CO');
    else if (seen.has(key)) out.set(i, 'TRUNG_TRONG_TEP');
    seen.add(key);
  });
  return out;
}
