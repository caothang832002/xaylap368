// M12-2 (docs/48 mục 4.1): đọc tệp tiến độ — XML của Microsoft Project và Excel theo mẫu của phần mềm — về MỘT dạng chung.
// - Tệp XML: định dạng XML công khai do Microsoft Project lưu ("Save As → XML"). Không đọc tệp .mpp (định dạng đóng).
//   Chỉ đọc công việc, liên kết việc trước, baseline 0. Lịch, nguồn lực, phân công, chi phí trong tệp: BỎ QUA và báo rõ.
// - An toàn: tệp có khai báo DOCTYPE hoặc ENTITY bị từ chối trước khi đọc (chặn thực thể ngoài — XXE); thư viện đọc XML
//   (fast-xml-parser, MIT) cũng không nạp thực thể ngoài. Giới hạn kích thước tệp đặt ở tầng nhận tệp.
// - Excel: dùng bộ đọc bảng tính có sẵn của M1 (boq/excel.ts) và cùng cách chuẩn hóa tiêu đề; lỗi báo theo dòng, tiếng Việt.
// Hàm ở đây thuần (không đụng cơ sở dữ liệu).
import ExcelJS from 'exceljs';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { normalizeText } from '../boq/readers/text.js';
import type { BoqSheet, CellValue } from '../boq/readers/types.js';
import { DEPENDENCY_KINDS, type DependencyKind } from './schedule-calc.js';

export const MAX_SCHEDULE_IMPORT_BYTES = 20 * 1024 * 1024;
export const MAX_IMPORT_TASKS = 5000;

export class ScheduleFileError extends Error {}

export interface ImportedLink {
  /** Việc trước: UID (tệp XML) hoặc số thứ tự / mã WBS (Excel). */
  ref: string;
  kind: DependencyKind;
  lagDays: number;
}

export interface ImportedTask {
  /** Vị trí trong tệp để báo lỗi: số dòng Excel, hoặc thứ tự công việc trong tệp XML. */
  row: number;
  /** Khóa để việc khác trỏ tới: UID (XML) hoặc số thứ tự (Excel). */
  ref: string;
  uid: string | null;
  /** Khóa công việc của phần mềm (cột "Khóa" của tệp Excel do phần mềm xuất), để nhập lại khớp đúng việc. */
  taskKey: string | null;
  wbs: string | null;
  name: string;
  level: number;
  start: Date | null;
  end: Date | null;
  milestone: boolean;
  critical: boolean | null;
  /** % hoàn thành ghi trong tệp (0..100); chỉ dùng cho việc lấy % bằng cách nhập tay. */
  percentComplete: number | null;
  links: ImportedLink[];
  baseline: { start: Date; end: Date } | null;
  boqCodes: string[];
  wbsNodeCode: string | null;
}

export interface ImportedSchedule {
  kind: 'MSP_XML' | 'EXCEL' | 'XER';
  tasks: ImportedTask[];
  /** Lỗi đọc theo dòng (chặn). */
  errors: string[];
  warnings: string[];
  /** Phần của tệp bị bỏ qua (lịch, nguồn lực, chi phí…). */
  ignored: string[];
  /** Chỉ với Excel: thông tin để người dùng ghép lại cột. */
  excel?: { trangTinh: string; cacTrangTinh: string[]; dongTieuDe: number; banGhep: ScheduleColumnMapping; tieuDeCot: (string | null)[] };
}

const day = (text: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text.trim());
  if (!match) return null;
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== `${match[1]}-${match[2]}-${match[3]}` ? null : date;
};

// ---------------------------------------------------------------- Microsoft Project XML

/** Kiểu liên kết trong tệp XML của Microsoft Project: 0 = FF, 1 = FS, 2 = SF, 3 = SS. */
const MSP_LINK_KINDS: Record<string, DependencyKind> = { '0': 'FF', '1': 'FS', '2': 'SF', '3': 'SS' };
/** Mã định dạng độ trễ tính theo thời gian trôi (elapsed) và theo phần trăm. */
const ELAPSED_LAG_FORMATS = new Set(['4', '6', '8', '10', '12', '36', '38', '40', '42', '44']);
const PERCENT_LAG_FORMATS = new Set(['19', '20', '51', '52']);

type XmlNode = Record<string, unknown>;
const text = (node: XmlNode | undefined, key: string): string | null => {
  const value = node?.[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : typeof value === 'number' ? String(value) : null;
};
const list = (value: unknown): XmlNode[] => (Array.isArray(value) ? (value.filter((v) => v && typeof v === 'object') as XmlNode[]) : []);
const flag = (node: XmlNode, key: string): boolean => ['1', 'true'].includes((text(node, key) ?? '').toLowerCase());

/** Tệp có vẻ là XML (bắt đầu bằng dấu "<", bỏ qua BOM và khoảng trắng). */
export function looksLikeXml(buffer: Buffer): boolean {
  const head = buffer.subarray(0, 64).toString('utf8').replace(/^﻿/, '').trimStart();
  return head.startsWith('<');
}

export function parseMspXml(buffer: Buffer): ImportedSchedule {
  const source = buffer.toString('utf8').replace(/^﻿/, '');
  // Chặn thực thể ngoài (XXE): tệp Microsoft Project lưu ra không bao giờ có DOCTYPE hay ENTITY.
  if (/<!DOCTYPE/i.test(source) || /<!ENTITY/i.test(source)) throw new ScheduleFileError('Tệp XML có khai báo DOCTYPE hoặc thực thể (ENTITY) nên bị từ chối vì lý do an toàn. Hãy lưu lại tệp từ Microsoft Project (Save As → XML).');
  if (XMLValidator.validate(source) !== true) throw new ScheduleFileError('Không đọc được tệp XML (tệp hỏng hoặc không đúng định dạng XML).');
  let root: XmlNode;
  try {
    root = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true, isArray: (name) => ['Task', 'PredecessorLink', 'Baseline', 'Calendar', 'Resource', 'Assignment'].includes(name) }).parse(source) as XmlNode;
  } catch {
    throw new ScheduleFileError('Không đọc được tệp XML (tệp hỏng hoặc không đúng định dạng XML).');
  }
  const project = root.Project as XmlNode | undefined;
  if (!project || typeof project !== 'object' || !project.Tasks) throw new ScheduleFileError('Tệp XML không phải tệp tiến độ của Microsoft Project (thiếu phần Project/Tasks).');
  const minutesPerDay = Number(text(project, 'MinutesPerDay')) > 0 ? Number(text(project, 'MinutesPerDay')) : 480;

  const result: ImportedSchedule = { kind: 'MSP_XML', tasks: [], errors: [], warnings: [], ignored: [] };
  const rawTasks = list((project.Tasks as XmlNode).Task);
  let costSeen = false;
  let order = 0;
  for (const raw of rawTasks) {
    const uid = text(raw, 'UID');
    const level = Number(text(raw, 'OutlineLevel') ?? '1');
    // UID 0 / cấp 0 là dòng tổng của cả dự án; dòng trống (IsNull) không phải công việc.
    if (flag(raw, 'IsNull') || uid === '0' || level === 0) continue;
    order += 1;
    const name = text(raw, 'Name');
    const label = `Công việc thứ ${order}${name ? ` ("${name}")` : ''}`;
    if (!uid) result.errors.push(`${label}: thiếu UID.`);
    if (!name) result.errors.push(`${label}: thiếu tên.`);
    if (!Number.isInteger(level) || level < 1) result.errors.push(`${label}: cấp (OutlineLevel) không hợp lệ.`);
    const start = day(text(raw, 'Start') ?? '');
    const end = day(text(raw, 'Finish') ?? '');
    if ([text(raw, 'Cost'), text(raw, 'FixedCost'), text(raw, 'ActualCost')].some((v) => v !== null && Number(v) !== 0)) costSeen = true;
    const links: ImportedLink[] = [];
    for (const link of list(raw.PredecessorLink)) {
      const ref = text(link, 'PredecessorUID');
      if (!ref) continue;
      const kind = MSP_LINK_KINDS[text(link, 'Type') ?? '1'];
      if (!kind) {
        result.errors.push(`${label}: kiểu liên kết việc trước không hợp lệ.`);
        continue;
      }
      const format = text(link, 'LagFormat') ?? '7';
      const tenths = Number(text(link, 'LinkLag') ?? '0');
      let lagDays = 0;
      if (Number.isFinite(tenths) && tenths !== 0) {
        if (PERCENT_LAG_FORMATS.has(format)) result.warnings.push(`${label}: độ trễ tính theo phần trăm không đọc được, coi là 0.`);
        else {
          // LinkLag tính bằng 1/10 phút. Độ trễ thường: đổi theo số phút làm việc một ngày của tệp; độ trễ theo thời gian trôi: 1 ngày = 1440 phút.
          const exact = tenths / 10 / (ELAPSED_LAG_FORMATS.has(format) ? 1440 : minutesPerDay);
          lagDays = Math.round(exact);
          if (lagDays !== exact) result.warnings.push(`${label}: độ trễ ${exact.toFixed(2)} ngày được làm tròn thành ${lagDays} ngày.`);
        }
      }
      links.push({ ref, kind, lagDays });
    }
    const base = list(raw.Baseline).find((b) => (text(b, 'Number') ?? '0') === '0');
    const baseStart = base ? day(text(base, 'Start') ?? '') : null;
    const baseEnd = base ? day(text(base, 'Finish') ?? '') : null;
    const percent = Number(text(raw, 'PercentComplete') ?? '');
    result.tasks.push({
      row: order, ref: uid ?? `#${order}`, uid, taskKey: null, wbs: text(raw, 'WBS'), name: name ?? '', level: Number.isInteger(level) && level >= 1 ? level : 1, start, end,
      milestone: flag(raw, 'Milestone'), critical: text(raw, 'Critical') === null ? null : flag(raw, 'Critical'),
      percentComplete: text(raw, 'PercentComplete') !== null && Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : null,
      links, baseline: baseStart && baseEnd && baseEnd >= baseStart ? { start: baseStart, end: baseEnd } : null, boqCodes: [], wbsNodeCode: null,
    });
  }
  const calendars = list((project.Calendars as XmlNode | undefined)?.Calendar).length;
  const resources = list((project.Resources as XmlNode | undefined)?.Resource).filter((r) => text(r, 'UID') !== '0').length;
  const assignments = list((project.Assignments as XmlNode | undefined)?.Assignment).length;
  if (calendars) result.ignored.push(`Lịch trong tệp (${calendars} lịch): bỏ qua, phần mềm dùng lịch làm việc đã cấu hình.`);
  if (resources) result.ignored.push(`Nguồn lực trong tệp (${resources} nguồn lực): bỏ qua.`);
  if (assignments) result.ignored.push(`Phân công nguồn lực trong tệp (${assignments} dòng): bỏ qua.`);
  if (costSeen) result.ignored.push('Chi phí ghi trong tệp: bỏ qua (chi phí theo dõi ở phân hệ Chi phí).');
  return result;
}

// ---------------------------------------------------------------- Excel theo mẫu

export const SCHEDULE_FIELDS = ['stt', 'wbs', 'name', 'level', 'start', 'end', 'predecessors', 'boq', 'wbsNode', 'key'] as const;
export type ScheduleField = (typeof SCHEDULE_FIELDS)[number];
export type ScheduleColumnMapping = Partial<Record<ScheduleField, number>>;

/** Tiêu đề cột của mẫu (và của tệp xuất): tệp xuất ra nhập lại được. */
export const SCHEDULE_HEADERS: Record<ScheduleField, string> = {
  stt: 'STT', wbs: 'Mã WBS', name: 'Tên công việc', level: 'Cấp', start: 'Bắt đầu', end: 'Kết thúc', predecessors: 'Việc trước', boq: 'Mã dòng BOQ', wbsNode: 'Mã hạng mục', key: 'Khóa (không sửa)',
};

/** Từ khóa tiêu đề (đã bỏ dấu, chữ thường) cho từng cột. */
const SYNONYMS: Record<ScheduleField, string[]> = {
  stt: ['stt', 'so thu tu', 'tt', 'id'],
  wbs: ['ma wbs', 'wbs', 'ma cong viec', 'ma cv', 'ma'],
  name: ['ten cong viec', 'cong viec', 'noi dung cong viec', 'noi dung', 'ten', 'task name'],
  level: ['cap', 'cap le', 'outline level', 'muc'],
  start: ['bat dau', 'ngay bat dau', 'bat dau ke hoach', 'start'],
  end: ['ket thuc', 'ngay ket thuc', 'ket thuc ke hoach', 'finish'],
  predecessors: ['viec truoc', 'cong viec truoc', 'predecessors', 'phu thuoc'],
  boq: ['ma dong boq', 'dong boq', 'ma boq', 'ma hieu boq', 'boq'],
  wbsNode: ['ma hang muc', 'hang muc'],
  key: ['khoa (khong sua)', 'khoa', 'khoa cong viec'],
};
const REQUIRED: readonly ScheduleField[] = ['name', 'start'];
const MAX_HEADER_SCAN_ROWS = 30;

function headerScore(textValue: string, synonyms: string[]): number {
  if (!textValue) return 0;
  let best = 0;
  for (const syn of synonyms) {
    if (textValue === syn) return 3;
    if (textValue.startsWith(`${syn} `) || textValue.startsWith(`${syn}(`)) best = Math.max(best, 2);
  }
  return best;
}

/** Gán mỗi trường một cột khác nhau theo tiêu đề của một dòng; ưu tiên khớp chính xác. */
export function mapScheduleHeader(row: CellValue[]): { mapping: ScheduleColumnMapping; score: number } {
  const candidates: { field: ScheduleField; col: number; score: number }[] = [];
  row.forEach((cell, col) => {
    const t = normalizeText(cell);
    for (const field of SCHEDULE_FIELDS) {
      const score = headerScore(t, SYNONYMS[field]);
      if (score > 0) candidates.push({ field, col, score });
    }
  });
  candidates.sort((a, b) => b.score - a.score || a.col - b.col);
  const mapping: ScheduleColumnMapping = {};
  const used = new Set<number>();
  let total = 0;
  for (const c of candidates) {
    if (mapping[c.field] !== undefined || used.has(c.col)) continue;
    mapping[c.field] = c.col;
    used.add(c.col);
    total += c.score;
  }
  return { mapping, score: total };
}

function detectScheduleHeader(sheet: BoqSheet): { headerRow: number; mapping: ScheduleColumnMapping; score: number } | null {
  let best: { headerRow: number; mapping: ScheduleColumnMapping; score: number } | null = null;
  for (let r = 0; r < Math.min(sheet.rows.length, MAX_HEADER_SCAN_ROWS); r++) {
    const { mapping, score } = mapScheduleHeader(sheet.rows[r] ?? []);
    if (!REQUIRED.every((f) => mapping[f] !== undefined)) continue;
    if (!best || score > best.score) best = { headerRow: r, mapping, score };
  }
  return best;
}

/** Ngày trong ô Excel: ô ngày (bộ đọc đã đổi thành YYYY-MM-DD), chữ dd/mm/yyyy, hoặc số sê-ri của Excel. */
export function cellDate(value: CellValue): Date | null | 'INVALID' {
  if (value === null || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 20_000 || value > 80_000) return 'INVALID';
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000);
  }
  const t = value.trim();
  const isoDate = day(t);
  if (isoDate) return isoDate;
  const vn = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (vn) return day(`${vn[3]}-${vn[2].padStart(2, '0')}-${vn[1].padStart(2, '0')}`) ?? 'INVALID';
  return 'INVALID';
}

/**
 * Cột "Việc trước": nhiều việc cách nhau bằng dấu chấm phẩy hoặc phẩy; mỗi việc dạng "3", "3FS", "3FS+2", "5SS-1"
 * (số thứ tự hoặc mã WBS của việc trước, kiểu liên kết — mặc định FS, độ trễ theo ngày làm việc — mặc định 0).
 */
export function parsePredecessors(value: string): { links: ImportedLink[]; invalid: string[] } {
  const links: ImportedLink[] = [];
  const invalid: string[] = [];
  for (const part of value.split(/[;,]/).map((p) => p.trim()).filter(Boolean)) {
    const match = /^(.+?)\s*(FS|SS|FF|SF)?\s*(?:([+-])\s*(\d{1,4})\s*(?:d|ngay|ngày)?)?$/i.exec(part);
    const kind = (match?.[2]?.toUpperCase() ?? 'FS') as DependencyKind;
    if (!match || !match[1].trim() || !(DEPENDENCY_KINDS as readonly string[]).includes(kind) || /[+]|\s[-]/.test(match[1])) {
      invalid.push(part);
      continue;
    }
    links.push({ ref: match[1].trim(), kind, lagDays: match[3] ? (match[3] === '-' ? -1 : 1) * Number(match[4]) : 0 });
  }
  return { links, invalid };
}

export interface ExcelOptions {
  sheetName?: string;
  /** Dòng tiêu đề, đánh số từ 1 như Excel. */
  headerRow?: number;
  mapping?: ScheduleColumnMapping;
}

export function parseScheduleSheets(sheets: BoqSheet[], options: ExcelOptions = {}): ImportedSchedule {
  const candidates = options.sheetName ? sheets.filter((s) => s.name === options.sheetName) : sheets;
  if (!candidates.length) throw new ScheduleFileError('Không tìm thấy trang tính phù hợp trong tệp.');
  let sheet = candidates[0];
  let headerRow: number | null = options.headerRow ? options.headerRow - 1 : null;
  let mapping: ScheduleColumnMapping | null = options.mapping ?? null;
  if (headerRow === null) {
    let best: { sheet: BoqSheet; headerRow: number; mapping: ScheduleColumnMapping; score: number } | null = null;
    for (const s of candidates) {
      const found = detectScheduleHeader(s);
      if (found && (!best || found.score > best.score)) best = { sheet: s, ...found };
    }
    if (best) {
      sheet = best.sheet;
      headerRow = best.headerRow;
      mapping = mapping ?? best.mapping;
    }
  } else if (!mapping) mapping = mapScheduleHeader(sheet.rows[headerRow] ?? []).mapping;
  if (headerRow === null || !mapping || !REQUIRED.every((f) => mapping![f] !== undefined)) {
    throw new ScheduleFileError('Không nhận dạng được dòng tiêu đề (cần ít nhất cột "Tên công việc" và "Bắt đầu"). Hãy dùng tệp mẫu, hoặc chỉ rõ dòng tiêu đề (dongTieuDe) và cách ghép cột (banGhep).');
  }
  const m = mapping;
  const result: ImportedSchedule = {
    kind: 'EXCEL', tasks: [], errors: [], warnings: [], ignored: [],
    excel: { trangTinh: sheet.name, cacTrangTinh: sheets.map((s) => s.name), dongTieuDe: headerRow + 1, banGhep: m, tieuDeCot: (sheet.rows[headerRow] ?? []).map((c) => (c === null ? null : String(c))) },
  };
  const cell = (row: CellValue[], field: ScheduleField): CellValue => (m[field] === undefined ? null : (row[m[field]!] ?? null));
  const str = (row: CellValue[], field: ScheduleField): string | null => {
    const v = cell(row, field);
    return v === null || String(v).trim() === '' ? null : String(v).trim();
  };
  let order = 0;
  for (let r = headerRow + 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r] ?? [];
    if (row.every((c) => c === null || String(c).trim() === '')) continue;
    const line = r + 1;
    order += 1;
    const name = str(row, 'name');
    const wbs = str(row, 'wbs');
    if (!name) result.errors.push(`Dòng ${line}: thiếu tên công việc.`);
    const start = cellDate(cell(row, 'start'));
    const end = cellDate(cell(row, 'end'));
    if (start === 'INVALID') result.errors.push(`Dòng ${line}: ngày bắt đầu không đọc được (ghi dạng ngày/tháng/năm).`);
    if (end === 'INVALID') result.errors.push(`Dòng ${line}: ngày kết thúc không đọc được (ghi dạng ngày/tháng/năm).`);
    const levelText = str(row, 'level');
    let level = wbs ? wbs.split('.').length : 1;
    if (levelText !== null) {
      level = Number(levelText);
      if (!Number.isInteger(level) || level < 1 || level > 20) {
        result.errors.push(`Dòng ${line}: cấp phải là số nguyên từ 1 đến 20.`);
        level = 1;
      }
    }
    const { links, invalid } = parsePredecessors(str(row, 'predecessors') ?? '');
    for (const bad of invalid) result.errors.push(`Dòng ${line}: việc trước "${bad}" không đúng dạng (ví dụ 3FS+2).`);
    const startDate = start === 'INVALID' ? null : start;
    const endDate = end === 'INVALID' ? null : end;
    result.tasks.push({
      row: line, ref: str(row, 'stt') ?? String(order), uid: null, taskKey: /^[0-9a-f-]{36}$/i.test(str(row, 'key') ?? '') ? str(row, 'key')!.toLowerCase() : null, wbs, name: name ?? '', level, start: startDate, end: endDate,
      // Mẫu Excel: có ngày bắt đầu mà để trống ngày kết thúc = mốc.
      milestone: startDate !== null && end === null, critical: null, percentComplete: null, links, baseline: null,
      boqCodes: (str(row, 'boq') ?? '').split(/[;,]/).map((c) => c.trim()).filter(Boolean), wbsNodeCode: str(row, 'wbsNode'),
    });
  }
  return result;
}

// ---------------------------------------------------------------- Ghi Excel (mẫu và xuất)

export interface ScheduleExportRow {
  stt: number;
  wbs: string;
  name: string;
  level: number;
  start: Date;
  /** null = mốc (để trống cột Kết thúc, nhập lại vẫn là mốc). */
  end: Date | null;
  predecessors: string;
  boq: string;
  wbsNode: string;
  durationDays?: number;
  critical?: boolean;
  key?: string;
}

const EXPORT_FIELDS: readonly ScheduleField[] = ['stt', 'wbs', 'name', 'level', 'start', 'end', 'predecessors', 'boq', 'wbsNode'];
const WIDTHS: Record<ScheduleField, number> = { stt: 6, wbs: 12, name: 46, level: 6, start: 13, end: 13, predecessors: 16, boq: 16, wbsNode: 14, key: 38 };
const vn = (date: Date) => `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;

/**
 * Ghi bảng tiến độ ra .xlsx theo đúng bố cục của mẫu nhập (tệp xuất ra sửa rồi nhập lại được). `extra` = thêm cột thời lượng, găng (chỉ để
 * đọc — bộ đọc bỏ qua cột lạ) và cột khóa công việc (để nhập lại khớp đúng việc). Ngày ghi dạng chữ ngày/tháng/năm để không lệch múi giờ.
 */
export async function writeScheduleXlsx(title: string, rows: readonly ScheduleExportRow[], extra: boolean, notes: readonly string[] = []): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('Tiến độ');
  ws.addRow([title]).font = { bold: true, size: 13 };
  for (const note of notes) ws.addRow([note]).font = { italic: true };
  ws.addRow([]);
  const header = ws.addRow([...EXPORT_FIELDS.map((f) => SCHEDULE_HEADERS[f]), ...(extra ? ['Thời lượng (ngày làm việc)', 'Găng', SCHEDULE_HEADERS.key] : [])]);
  header.font = { bold: true };
  EXPORT_FIELDS.forEach((f, i) => {
    ws.getColumn(i + 1).width = WIDTHS[f];
  });
  for (const r of rows) {
    ws.addRow([r.stt, r.wbs, r.name, r.level, vn(r.start), r.end ? vn(r.end) : '', r.predecessors, r.boq, r.wbsNode, ...(extra ? [r.durationDays ?? '', r.critical ? 'x' : '', r.key ?? ''] : [])]);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
