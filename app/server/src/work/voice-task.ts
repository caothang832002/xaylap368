// M30-13 (docs/63 mục 3.6, 4.9; PL-17, PL-18 — CHUA-DOI-CHIEU): giao việc bằng giọng nói — bộ soạn bản nháp MAU_CAU.
// Hàm THUẦN (không đọc cơ sở dữ liệu) để kiểm thử bằng bộ câu mẫu data/gia-lap/giao-viec-giong-noi-mau.json.
// - Đầu vào: câu nói đã thành chữ (nhận dạng của trình duyệt hoặc gõ tay), "hôm nay" theo giờ Việt Nam, danh sách người nói được
//   giao việc (đã xếp cấp dưới trước, người cùng dự án sau), danh sách dự án người nói xem được, lịch làm việc của giao việc.
// - Đầu ra: BẢN NHÁP trường (tiêu đề, người thực hiện, hạn, ưu tiên, dự án, người phối hợp, danh mục kiểm), mỗi trường kèm độ chắc
//   chắn (0–100) và đoạn chữ gốc đã dùng, cùng danh sách chỗ mơ hồ. Hàm KHÔNG tạo việc; người dùng xem lại, sửa, bấm "Giao việc".
// - Mơ hồ thì để trống, không đoán: hai người trùng tên → trống kèm danh sách chọn; không hiểu hạn → trống, "chưa rõ hạn";
//   tên không có trong danh sách được giao → trống kèm lý do.
// Quy ước ngày (phiên tự động chọn, docs/63 mục 4.9 — cần 368 xác nhận ở mục 9): "thứ sáu" = thứ sáu gần nhất SAU hôm nay;
// "thứ sáu tuần sau" = thứ sáu của tuần kế tiếp; "tuần sau" = ngày làm việc cuối của tuần kế tiếp; "cuối tuần" = ngày làm việc cuối
// tuần này; "cuối tháng" = ngày làm việc cuối tháng này; "trước 15/12" = hết ngày 15/12 (qua năm nếu ngày đã qua);
// "trong 3 ngày" = 3 ngày làm việc sau hôm nay. Hạn luôn chỉ có ngày (hết ngày theo giờ Việt Nam).
import { addCalendarDays, addCalendarWorkingDays, isWorkingDay, weekday, type WorkCalendar } from './work-calendar.js';

export const VOICE_TASK_FEATURE = 'GIAO_VIEC_GIONG_NOI';
export const MAU_CAU_PROVIDER = { code: 'MAU_CAU', name: 'Mẫu câu (chạy trong máy chủ, không gọi dịch vụ ngoài)', external: false } as const;

export type DraftPriority = 'KHAN' | 'CAO';

export interface DraftPerson {
  id: string;
  hoTen: string;
  capDuoi?: boolean;
  cungDuAn?: boolean;
  tenDonVi?: string | null;
}

export interface DraftProject {
  id: string;
  ma: string;
  ten: string;
}

export interface DraftField<T> {
  giaTri: T | null;
  /** 0–100. 0 khi trống. */
  doChac: number;
  /** Đoạn chữ gốc trong câu nói đã dùng để điền trường này. */
  cauGoc: string | null;
}

export type DraftFieldName = 'tieuDe' | 'nguoiThucHien' | 'han' | 'uuTien' | 'duAn' | 'phoiHop' | 'danhMuc';

export interface DraftAmbiguity {
  truong: DraftFieldName;
  ghiChu: string;
  luaChon?: DraftPerson[];
}

export interface TaskDraft {
  tieuDe: DraftField<string>;
  nguoiThucHien: DraftField<DraftPerson>;
  /** YYYY-MM-DD, hết ngày đó theo giờ Việt Nam. */
  han: DraftField<string>;
  uuTien: DraftField<DraftPriority>;
  duAn: DraftField<DraftProject>;
  phoiHop: DraftField<DraftPerson[]>;
  danhMuc: DraftField<string[]>;
  moHo: DraftAmbiguity[];
}

export interface DraftContext {
  /** Hôm nay theo giờ Việt Nam, YYYY-MM-DD. */
  homNay: string;
  /** Người nói được giao việc, đã xếp (cấp dưới, cùng dự án, tên). */
  nguoi: readonly DraftPerson[];
  duAn: readonly DraftProject[];
  lich: WorkCalendar;
}

/**
 * Bản nháp thô do nhà cung cấp mô hình ngôn ngữ trả về (tại chỗ hoặc ngoài). Nhà cung cấp KHÔNG nhận danh sách người dùng: chỉ trả
 * TÊN người như trong câu nói; máy chủ tự ghép tên với người dùng bằng cùng quy tắc của MAU_CAU (docs/63 mục 4.9).
 */
export interface RawTaskDraft {
  tieuDe?: string | null;
  tenNguoiThucHien?: string | null;
  /** YYYY-MM-DD. */
  han?: string | null;
  uuTien?: DraftPriority | null;
  tenDuAn?: string | null;
  tenPhoiHop?: string[] | null;
  danhMuc?: string[] | null;
}

// ---------------------------------------------------------------- Chuẩn hóa giữ nguyên vị trí ký tự

/** Bỏ dấu từng ký tự, chữ thường; độ dài chuỗi giữ nguyên để chỉ số khớp trên bản chuẩn hóa dùng được trên câu gốc. */
export function foldKeepLength(text: string): string {
  let out = '';
  for (const ch of text) {
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
    out += base.length === ch.length ? base : ch.toLowerCase().slice(0, ch.length).padEnd(ch.length, ' ');
  }
  return out;
}

const fold = (text: string) => foldKeepLength(text.normalize('NFC')).replace(/[^a-z0-9]+/g, ' ').trim();
const lowerNfc = (text: string) => text.normalize('NFC').toLocaleLowerCase('vi').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

interface Span {
  start: number;
  end: number;
}

class Sentence {
  readonly raw: string;
  readonly low: string;
  private readonly used: boolean[];

  constructor(text: string) {
    this.raw = text.normalize('NFC').replace(/\s+/g, ' ').trim();
    this.low = foldKeepLength(this.raw);
    this.used = new Array<boolean>(this.raw.length).fill(false);
  }

  /** Lần khớp đầu tiên chưa bị dùng của mẫu (mẫu viết trên chữ không dấu, có cờ g). */
  find(pattern: RegExp): RegExpExecArray | null {
    const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.low))) {
      if (m[0].length === 0) {
        re.lastIndex += 1;
        continue;
      }
      if (!this.isUsed({ start: m.index, end: m.index + m[0].length })) return m;
    }
    return null;
  }

  isUsed(span: Span): boolean {
    for (let i = span.start; i < span.end; i += 1) if (this.used[i]) return true;
    return false;
  }

  take(span: Span): string {
    for (let i = span.start; i < span.end; i += 1) this.used[i] = true;
    return this.raw.slice(span.start, span.end).trim();
  }

  /** Phần câu chưa dùng, giữ thứ tự, các khúc nối bằng dấu cách. */
  rest(from = 0, to = this.raw.length): string {
    let out = '';
    for (let i = from; i < to; i += 1) out += this.used[i] ? ' ' : this.raw[i];
    return out;
  }
}

// ---------------------------------------------------------------- Ngày tương đối

const B = '(?<![a-z0-9])';
const E = '(?![a-z0-9])';

const WEEKDAYS: readonly [RegExp, number][] = [
  [/thu hai|thu 2/, 1],
  [/thu ba|thu 3/, 2],
  [/thu tu|thu 4/, 3],
  [/thu nam|thu 5/, 4],
  [/thu sau|thu 6/, 5],
  [/thu bay|thu 7/, 6],
  [/chu nhat/, 7],
];

const NUMBER_WORDS: Record<string, number> = { mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10 };

/** Ngày làm việc cuối cùng không sau `iso` (lùi qua ngày nghỉ); không có thì chính `iso`. */
function workingOnOrBefore(iso: string, calendar: WorkCalendar): string {
  let cursor = iso;
  for (let i = 0; i < 14; i += 1) {
    if (isWorkingDay(cursor, calendar)) return cursor;
    cursor = addCalendarDays(cursor, -1);
  }
  return iso;
}

function endOfWeek(iso: string): string {
  return addCalendarDays(iso, 7 - weekday(iso));
}

function lastDayOfMonth(iso: string): string {
  const [y, m] = iso.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
}

function validDay(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const back = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(back.getTime()) && back.toISOString().slice(0, 10) === iso ? iso : null;
}

/** Từ dẫn trước cụm ngày (bị lấy cùng cụm ngày để không còn sót trong tiêu đề). */
const DUE_LEAD = `(?:(?:,|;)?\\s*(?:(?<![a-z0-9])(?:han chot|han|truoc|trong|vao|den|cham nhat|xong|xong truoc|hoan thanh|hoan thanh truoc|nop|nop truoc|lam xong|lam xong truoc)\\s+)*(?:(?<![a-z0-9])(?:ngay|sang|chieu|toi|trua)\\s+)?)`;

interface DueMatch {
  iso: string | null;
  span: Span;
  doChac: number;
  ghiChu?: string;
}

function findDue(s: Sentence, ctx: DraftContext): DueMatch | null {
  const today = ctx.homNay;
  const cal = ctx.lich;
  const tryPattern = (pattern: string, build: (m: RegExpExecArray) => { iso: string | null; doChac: number; ghiChu?: string }): DueMatch | null => {
    const m = s.find(new RegExp(`${DUE_LEAD}${B}${pattern}${E}`));
    if (!m) return null;
    const leadTrim = m[0].length - m[0].trimStart().length;
    const built = build(m);
    return { ...built, span: { start: m.index + leadTrim, end: m.index + m[0].length } };
  };

  // Ngày tháng viết số: 15/12, 15-12, 15/12/2026, "ngày 15 tháng 12".
  const numeric =
    tryPattern('(\\d{1,2})\\s*[/.-]\\s*(\\d{1,2})(?:\\s*[/.-]\\s*(\\d{4}))?', (m) => fromDayMonth(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null)) ??
    tryPattern('(\\d{1,2})\\s+thang\\s+(\\d{1,2})(?:\\s+nam\\s+(\\d{4}))?', (m) => fromDayMonth(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : null));
  if (numeric) return numeric;

  function fromDayMonth(d: number, mo: number, y: number | null) {
    let iso = validDay(y ?? Number(today.slice(0, 4)), mo, d);
    if (iso && y === null && iso < today) iso = validDay(Number(today.slice(0, 4)) + 1, mo, d);
    return iso ? { iso, doChac: 95 } : { iso: null, doChac: 0, ghiChu: 'Ngày nói ra không có thật — chưa rõ hạn.' };
  }

  const rules: [string, (m: RegExpExecArray) => { iso: string | null; doChac: number }][] = [
    ['hom nay|(?:sang|chieu|toi|trua) nay', () => ({ iso: today, doChac: 90 })],
    ['ngay mai', () => ({ iso: addCalendarDays(today, 1), doChac: 90 })],
    ['ngay kia|ngay mot', () => ({ iso: addCalendarDays(today, 2), doChac: 85 })],
    ['cuoi tuan sau', () => ({ iso: workingOnOrBefore(addCalendarDays(endOfWeek(today), 7), cal), doChac: 80 })],
    ['cuoi tuan(?: nay)?', () => ({ iso: workingOnOrBefore(endOfWeek(today), cal) >= today ? workingOnOrBefore(endOfWeek(today), cal) : today, doChac: 80 })],
    ['cuoi thang(?: nay)?|trong thang(?: nay)?', () => {
      const last = workingOnOrBefore(lastDayOfMonth(today), cal);
      return { iso: last >= today ? last : today, doChac: 80 };
    }],
    ['trong (\\d{1,2}|mot|hai|ba|bon|tu|nam|sau|bay|tam|chin|muoi) ngay(?: lam viec)?', (m) => {
      const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : NUMBER_WORDS[m[1]!]!;
      return { iso: addCalendarWorkingDays(today, n, cal), doChac: 85 };
    }],
  ];
  for (const [pattern, build] of rules) {
    const hit = tryPattern(pattern, build);
    if (hit) return hit;
  }

  // Thứ trong tuần, có thể kèm "tuần sau" / "tuần này".
  for (const [pattern, day] of WEEKDAYS) {
    const hit = tryPattern(`(?:${pattern.source})(?:\\s+(tuan sau|tuan toi|tuan nay))?`, (m) => {
      const which = m[1];
      if (which === 'tuan sau' || which === 'tuan toi') {
        const monday = addCalendarDays(today, 7 - (weekday(today) - 1));
        return { iso: addCalendarDays(monday, day - 1), doChac: 85 };
      }
      let cursor = addCalendarDays(today, 1);
      while (weekday(cursor) !== day) cursor = addCalendarDays(cursor, 1);
      return { iso: cursor, doChac: 85 };
    });
    if (hit) return hit;
  }

  const nextWeek = tryPattern('tuan sau|tuan toi', () => ({ iso: workingOnOrBefore(addCalendarDays(endOfWeek(today), 7), cal), doChac: 75 }));
  if (nextWeek) return nextWeek;
  const inWeek = tryPattern('trong tuan(?: nay)?', () => ({ iso: workingOnOrBefore(endOfWeek(today), cal) >= today ? workingOnOrBefore(endOfWeek(today), cal) : today, doChac: 75 }));
  if (inWeek) return inWeek;

  // "mai" đứng riêng chỉ khi có từ dẫn chỉ thời gian ngay trước (tránh nhầm với tên người, ví dụ chị Mai).
  const bareTomorrow = s.find(/(?:,|;)?\s*(?:(?<![a-z0-9])(?:han|truoc|trong|vao|den|xong|nop|sang|chieu|toi|trua)\s+)+mai(?![a-z0-9])/);
  if (bareTomorrow) {
    const leadTrim = bareTomorrow[0].length - bareTomorrow[0].trimStart().length;
    return { iso: addCalendarDays(today, 1), doChac: 80, span: { start: bareTomorrow.index + leadTrim, end: bareTomorrow.index + bareTomorrow[0].length } };
  }

  // Có nói "hạn …" nhưng không hiểu ngày.
  const vague = s.find(/(?<![a-z0-9])(?:han chot|han)(?![a-z0-9])[^,;.]*/);
  if (vague) return { iso: null, doChac: 0, span: { start: vague.index, end: vague.index + vague[0].length }, ghiChu: `Chưa rõ hạn ("${s.raw.slice(vague.index, vague.index + vague[0].length).trim()}").` };
  return null;
}

// ---------------------------------------------------------------- Ghép tên người

const HONORIFIC = '(?:anh|chi|em|co|chu|bac|ong|ba|ban|cau|thay|di|duong)';

function tokensOf(name: string, folded: boolean): string[] {
  return (folded ? fold(name) : lowerNfc(name)).split(' ').filter(Boolean);
}

function endsWith(full: readonly string[], said: readonly string[]): boolean {
  if (said.length === 0 || said.length > full.length) return false;
  const offset = full.length - said.length;
  return said.every((t, i) => full[offset + i] === t);
}

export interface PersonMatch {
  person: DraftPerson | null;
  candidates: DraftPerson[];
  /** Số từ của câu nói đã dùng làm tên. */
  words: number;
  exact: boolean;
}

/**
 * Ghép đoạn chữ bắt đầu bằng tên người với danh sách người. Lấy số từ dài nhất (tối đa 4) còn có người khớp đuôi họ tên;
 * khớp có dấu trước, không có thì khớp không dấu. Nhiều người khớp → không chọn, trả danh sách chọn.
 */
export function matchPerson(spoken: string, people: readonly DraftPerson[]): PersonMatch {
  const exactTokens = tokensOf(spoken, false);
  const foldTokens = tokensOf(spoken, true);
  for (const exact of [true, false]) {
    const said = exact ? exactTokens : foldTokens;
    for (let k = Math.min(4, said.length); k >= 1; k -= 1) {
      const part = said.slice(0, k);
      const found = people.filter((p) => endsWith(tokensOf(p.hoTen, !exact), part));
      if (found.length === 1) return { person: found[0]!, candidates: found, words: k, exact };
      if (found.length > 1) return { person: null, candidates: found, words: k, exact };
    }
  }
  return { person: null, candidates: [], words: 0, exact: false };
}

/** Lấy tên người ở vị trí `at` của câu (có thể có xưng hô trước). `required` = chắc chắn đây là tên (sau "giao cho", xưng hô). */
function takePersonAt(s: Sentence, at: number, people: readonly DraftPerson[], required: boolean): { match: PersonMatch; spoken: string } | null {
  const tail = s.low.slice(at);
  const lead = new RegExp(`^\\s*(?:${HONORIFIC}\\s+)?`).exec(tail)!;
  const hasHonorific = lead[0].trim().length > 0;
  const nameStart = at + lead[0].length;
  const rawTail = s.raw.slice(nameStart);
  const match = matchPerson(rawTail.split(/[,;.:]/)[0] ?? '', people);
  const words = rawTail.split(/\s+/).filter(Boolean);
  if (match.words > 0) {
    let end = nameStart;
    let seen = 0;
    const re = /\S+/g;
    let m: RegExpExecArray | null;
    while (seen < match.words && (m = re.exec(rawTail))) {
      end = nameStart + m.index + m[0].replace(/[,;.:]+$/, '').length;
      seen += 1;
    }
    s.take({ start: at, end });
    return { match, spoken: s.raw.slice(nameStart, end) };
  }
  if (!(required || hasHonorific) || words.length === 0) return null;
  const first = words[0]!.replace(/[,;.:]+$/, '');
  s.take({ start: at, end: nameStart + first.length });
  return { match, spoken: first };
}

// ---------------------------------------------------------------- Bộ soạn MAU_CAU

const VERB = new RegExp(
  `^\\s*(?:(?:tro ly|em oi|anh oi|chi oi|hay|vui long|giup toi|giup anh|giup chi|giup em|nho em)\\s*,?\\s+)*(giao viec cho|giao cho|giao viec|giao|nho|phan cong cho|phan cong|yeu cau)(?![a-z0-9])`,
);

/** Câu có phải ý định "giao việc" (để trợ lý mở hộp thoại soạn thay vì tìm công cụ đọc số liệu). */
export function isAssignIntent(text: string): boolean {
  const low = foldKeepLength(text.normalize('NFC').replace(/\s+/g, ' ').trim());
  if (!VERB.test(low)) return false;
  // Câu hỏi đọc số liệu ("giao cho ai bao nhiêu việc?") không phải lệnh soạn việc.
  return !/\?\s*$/.test(text.trim()) && !/(?<![a-z0-9])(bao nhieu|nhung viec nao|viec nao|danh sach|thong ke|co bao nhieu)(?![a-z0-9])/.test(low);
}

const field = <T>(giaTri: T | null, doChac: number, cauGoc: string | null): DraftField<T> => ({ giaTri, doChac: giaTri === null ? 0 : doChac, cauGoc });

function cleanTitle(text: string): string {
  let t = text.replace(/\s+/g, ' ').trim();
  t = t.replace(/^[\s,;:.\-–]+|[\s,;:.\-–]+$/g, '');
  for (let i = 0; i < 4; i += 1) {
    const before = t;
    t = t.replace(/^(?:đi\s+|hãy\s+|để\s+|việc\s+|làm\s+(?=\S+\s+\S)|thực hiện\s+(?=\S))/iu, '');
    t = t.replace(/\s+(?:nhé|nhá|nha|nhe|giúp|giùm|giúp tôi|giúp anh|giúp chị|với|ạ|đi|luôn)$/iu, '');
    t = t.replace(/^[\s,;:.\-–]+|[\s,;:.\-–]+$/g, '');
    if (t === before) break;
  }
  return t ? t.charAt(0).toLocaleUpperCase('vi') + t.slice(1) : '';
}

/** Soạn bản nháp trường từ câu nói bằng mẫu câu. Không tạo việc. */
export function draftTaskFromText(text: string, ctx: DraftContext): TaskDraft {
  const s = new Sentence(text);
  const moHo: DraftAmbiguity[] = [];

  // 1. Động từ giao việc ở đầu câu.
  let verbEnd = 0;
  let nameRequired = false;
  const verb = VERB.exec(s.low);
  if (verb) {
    verbEnd = verb.index + verb[0].length;
    s.take({ start: 0, end: verbEnd });
    nameRequired = /cho$/.test(verb[1]!);
  }

  // 2. Ưu tiên.
  let uuTien: DraftField<DraftPriority> = field<DraftPriority>(null, 0, null);
  const urgent = s.find(/(?:,|;)?\s*(?<![a-z0-9])(?:rat gap|gap lam|gap|khan cap|khan|hoa toc)(?![a-z0-9])/);
  if (urgent && /gặp/iu.test(s.raw.slice(urgent.index, urgent.index + urgent[0].length))) {
    // "gặp" (gặp mặt) bỏ dấu cũng thành "gap": không phải "gấp".
  } else if (urgent) uuTien = field<DraftPriority>('KHAN', 85, s.take({ start: urgent.index, end: urgent.index + urgent[0].length }).replace(/^[,;]\s*/, ''));
  if (!uuTien.giaTri) {
    const important = s.find(/(?:,|;)?\s*(?<![a-z0-9])(?:quan trong|uu tien cao|uu tien)(?![a-z0-9])/);
    if (important) uuTien = field<DraftPriority>('CAO', 80, s.take({ start: important.index, end: important.index + important[0].length }).replace(/^[,;]\s*/, ''));
  }

  // 3. Người thực hiện ngay sau động từ.
  let nguoiThucHien = field<DraftPerson>(null, 0, null);
  if (verb) {
    const got = takePersonAt(s, verbEnd, ctx.nguoi, nameRequired);
    if (got) {
      if (got.match.person) nguoiThucHien = field(got.match.person, got.match.exact ? 90 : 70, got.spoken);
      else if (got.match.candidates.length > 1) {
        nguoiThucHien = field<DraftPerson>(null, 0, got.spoken);
        moHo.push({ truong: 'nguoiThucHien', ghiChu: `Có ${got.match.candidates.length} người tên "${got.spoken}" — chọn một người.`, luaChon: got.match.candidates });
      } else {
        nguoiThucHien = field<DraftPerson>(null, 0, got.spoken);
        moHo.push({ truong: 'nguoiThucHien', ghiChu: `Không tìm thấy "${got.spoken}" trong những người anh/chị giao việc được.` });
      }
    }
  }
  if (!nguoiThucHien.giaTri && !moHo.some((m) => m.truong === 'nguoiThucHien')) moHo.push({ truong: 'nguoiThucHien', ghiChu: 'Chưa rõ người thực hiện.' });

  // 4. Người phối hợp: "phối hợp với A và B", "cùng với C".
  const phoiHop: DraftPerson[] = [];
  const phoiHopGoc: string[] = [];
  const coop = s.find(/(?:,|;)?\s*(?<![a-z0-9])(?:phoi hop voi|phoi hop cung|phoi hop|cung voi|voi su phoi hop cua)(?![a-z0-9])/);
  if (coop) {
    s.take({ start: coop.index, end: coop.index + coop[0].length });
    let at = coop.index + coop[0].length;
    let required = true;
    for (let guard = 0; guard < 6; guard += 1) {
      const got = takePersonAt(s, at, ctx.nguoi, required);
      if (!got) break;
      if (got.match.person) {
        if (!phoiHop.some((p) => p.id === got.match.person!.id) && got.match.person.id !== nguoiThucHien.giaTri?.id) phoiHop.push(got.match.person);
      } else if (got.match.candidates.length > 1) moHo.push({ truong: 'phoiHop', ghiChu: `Có ${got.match.candidates.length} người tên "${got.spoken}" — chọn người phối hợp.`, luaChon: got.match.candidates });
      else moHo.push({ truong: 'phoiHop', ghiChu: `Không tìm thấy "${got.spoken}" trong những người anh/chị giao việc được.` });
      phoiHopGoc.push(got.spoken);
      // Người kế tiếp sau "," hoặc "và": chỉ lấy khi đúng là tên người (hoặc có xưng hô); không thì để nguyên cho tiêu đề.
      const joinStart = atAfter(s, at);
      const joiner = /^\s*(?:,|và|va)\s*/iu.exec(s.raw.slice(joinStart));
      if (!joiner) break;
      const next = joinStart + joiner[0].length;
      const peek = new Sentence(s.raw.slice(next));
      const ahead = takePersonAt(peek, 0, ctx.nguoi, false);
      if (!ahead) break;
      s.take({ start: joinStart, end: next });
      at = next;
      required = false;
    }
  }

  // 5. Hạn.
  let han = field<string>(null, 0, null);
  const due = findDue(s, ctx);
  if (due) {
    const said = s.take(due.span).replace(/^[,;]\s*/, '');
    han = field(due.iso, due.doChac, said);
    if (!due.iso) moHo.push({ truong: 'han', ghiChu: due.ghiChu ?? 'Chưa rõ hạn.' });
  } else moHo.push({ truong: 'han', ghiChu: 'Chưa rõ hạn.' });

  // 6. Dự án: tên hoặc mã trong danh sách dự án người nói xem được (tên dài nhất thắng).
  let duAn = field<DraftProject>(null, 0, null);
  const projectHits = ctx.duAn
    .flatMap((p) => [p.ma, p.ten].filter((name) => fold(name).length >= 2).map((name) => ({ p, name: fold(name) })))
    .sort((a, b) => b.name.length - a.name.length);
  for (const hit of projectHits) {
    const pattern = new RegExp(`(?:,|;)?\\s*(?:(?<![a-z0-9])(?:thuoc|cua|cho|o|tai)\\s+)?(?:(?<![a-z0-9])(?:du an|cong trinh|goi thau)\\s+)?${B}${hit.name.split(' ').map(escapeRe).join('[^a-z0-9]+')}${E}`);
    const m = s.find(pattern);
    if (m) {
      duAn = field(hit.p, 90, s.take({ start: m.index, end: m.index + m[0].length }).replace(/^[,;]\s*/, ''));
      break;
    }
  }
  if (!duAn.giaTri) {
    const named = s.find(/(?:,|;)?\s*(?:(?<![a-z0-9])(?:thuoc|cua|cho|o|tai)\s+)?(?<![a-z0-9])(?:du an|cong trinh)\s+[^,;.]+/);
    if (named) {
      const said = s.take({ start: named.index, end: named.index + named[0].length }).replace(/^[,;]\s*/, '');
      duAn = field<DraftProject>(null, 0, said);
      moHo.push({ truong: 'duAn', ghiChu: `Không tìm thấy "${said}" trong các dự án anh/chị xem được.` });
    }
  }

  // 7. Danh mục kiểm: "gồm: a, b và c" (phần sau "gồm" tới hết câu, sau khi đã lấy hạn, ưu tiên, dự án, người).
  let danhMuc = field<string[]>(null, 0, null);
  const list = s.find(/(?<![a-z0-9])(?:bao gom|gom co|gom)(?![a-z0-9])\s*:?/);
  let titleEnd = s.raw.length;
  if (list) {
    const start = list.index + list[0].length;
    const body = s.rest(start);
    const items = body
      .split(/\s*(?:[,;]|\s(?:và|va)\s)\s*/iu)
      .map((item) => cleanTitle(item))
      .filter((item) => item.length > 0)
      .slice(0, 50);
    if (items.length > 0) {
      danhMuc = field(items, 75, s.raw.slice(list.index).trim());
      titleEnd = list.index;
      s.take({ start: list.index, end: s.raw.length });
    }
  }

  // 8. Phần còn lại là tiêu đề.
  const tieuDeText = cleanTitle(s.rest(0, titleEnd));
  const tieuDe = field(tieuDeText || null, 60, tieuDeText || null);
  if (!tieuDeText) moHo.push({ truong: 'tieuDe', ghiChu: 'Chưa rõ nội dung việc.' });

  return {
    tieuDe,
    nguoiThucHien,
    han,
    uuTien,
    duAn,
    phoiHop: field(phoiHop.length ? phoiHop : null, 80, phoiHopGoc.length ? phoiHopGoc.join(', ') : null),
    danhMuc,
    moHo,
  };
}

/** Vị trí đầu tiên chưa dùng từ `at` trở đi (bỏ khoảng trắng). */
function atAfter(s: Sentence, at: number): number {
  let i = at;
  while (i < s.raw.length && s.isUsed({ start: i, end: i + 1 })) i += 1;
  return i;
}

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Ghép bản nháp thô của nhà cung cấp mô hình ngôn ngữ với danh sách người, dự án (máy chủ làm, nhà cung cấp không thấy danh sách).
 * Trường sai dạng thì bỏ trống. Độ chắc chắn của bản nháp thô đặt cố định 60 — người dùng vẫn phải kiểm.
 */
export function resolveRawDraft(raw: RawTaskDraft, ctx: DraftContext): TaskDraft {
  const moHo: DraftAmbiguity[] = [];
  const person = (name: string | null | undefined, truong: 'nguoiThucHien' | 'phoiHop'): DraftPerson | null => {
    if (!name || !name.trim()) return null;
    const m = matchPerson(name, ctx.nguoi);
    if (m.person && m.words === tokensOf(name, false).length) return m.person;
    if (m.candidates.length > 1) moHo.push({ truong, ghiChu: `Có ${m.candidates.length} người tên "${name}" — chọn một người.`, luaChon: m.candidates });
    else moHo.push({ truong, ghiChu: `Không tìm thấy "${name}" trong những người anh/chị giao việc được.` });
    return null;
  };
  const assignee = person(raw.tenNguoiThucHien, 'nguoiThucHien');
  if (!assignee && !raw.tenNguoiThucHien) moHo.push({ truong: 'nguoiThucHien', ghiChu: 'Chưa rõ người thực hiện.' });
  const helpers = (raw.tenPhoiHop ?? []).map((n) => person(n, 'phoiHop')).filter((p): p is DraftPerson => p !== null && p.id !== assignee?.id);
  const dueOk = typeof raw.han === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.han) && validDay(Number(raw.han.slice(0, 4)), Number(raw.han.slice(5, 7)), Number(raw.han.slice(8, 10))) !== null;
  if (!dueOk) moHo.push({ truong: 'han', ghiChu: 'Chưa rõ hạn.' });
  let project: DraftProject | null = null;
  if (raw.tenDuAn) {
    const name = fold(raw.tenDuAn);
    project = ctx.duAn.find((p) => fold(p.ma) === name || fold(p.ten) === name) ?? null;
    if (!project) moHo.push({ truong: 'duAn', ghiChu: `Không tìm thấy "${raw.tenDuAn}" trong các dự án anh/chị xem được.` });
  }
  const title = typeof raw.tieuDe === 'string' ? raw.tieuDe.trim().slice(0, 300) : '';
  if (!title) moHo.push({ truong: 'tieuDe', ghiChu: 'Chưa rõ nội dung việc.' });
  const items = (raw.danhMuc ?? []).filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim().slice(0, 500)).slice(0, 50);
  const priority = raw.uuTien === 'KHAN' || raw.uuTien === 'CAO' ? raw.uuTien : null;
  return {
    tieuDe: field(title || null, 60, null),
    nguoiThucHien: field(assignee, 60, raw.tenNguoiThucHien ?? null),
    han: field(dueOk ? raw.han! : null, 60, null),
    uuTien: field(priority, 60, null),
    duAn: field(project, 60, raw.tenDuAn ?? null),
    phoiHop: field(helpers.length ? helpers : null, 60, raw.tenPhoiHop?.join(', ') ?? null),
    danhMuc: field(items.length ? items : null, 60, null),
    moHo,
  };
}

// ---------------------------------------------------------------- So bản AI với bản người dùng bấm "Giao việc"

export interface SubmittedTask {
  tieuDe: string;
  nguoiThucHienId: string;
  /** YYYY-MM-DD theo giờ Việt Nam. */
  han: string;
  uuTien: string;
  duAnId: string | null;
  phoiHop: readonly string[];
  danhMuc: readonly string[];
}

export interface FieldEdit {
  truong: DraftFieldName;
  ai: unknown;
  nguoi: unknown;
}

/** Trường người dùng đã sửa so với bản AI (giá trị AI → giá trị người). Trường AI để trống mà người điền cũng là "đã sửa". */
export function editedFields(draft: TaskDraft, final: SubmittedTask): { daSua: FieldEdit[]; giuNguyen: DraftFieldName[] } {
  const pairs: [DraftFieldName, unknown, unknown][] = [
    ['tieuDe', draft.tieuDe.giaTri, final.tieuDe],
    ['nguoiThucHien', draft.nguoiThucHien.giaTri?.id ?? null, final.nguoiThucHienId],
    ['han', draft.han.giaTri, final.han],
    ['uuTien', draft.uuTien.giaTri ?? 'BINH_THUONG', final.uuTien],
    ['duAn', draft.duAn.giaTri?.id ?? null, final.duAnId],
    ['phoiHop', [...(draft.phoiHop.giaTri ?? []).map((p) => p.id)].sort(), [...final.phoiHop].sort()],
    ['danhMuc', draft.danhMuc.giaTri ?? [], [...final.danhMuc]],
  ];
  const daSua: FieldEdit[] = [];
  const giuNguyen: DraftFieldName[] = [];
  for (const [truong, ai, nguoi] of pairs) {
    if (JSON.stringify(ai) === JSON.stringify(nguoi)) giuNguyen.push(truong);
    else daSua.push({ truong, ai, nguoi });
  }
  return { daSua, giuNguyen };
}
