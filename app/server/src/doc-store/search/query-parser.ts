// M28-7 (docs/61 mục 4.8; PL-17, PL-18 — CHUA-DOI-CHIEU): bộ phân tích câu hỏi tìm hồ sơ, nhà cung cấp mặc định `MAU_CAU`.
// Chạy trong máy chủ, không gọi ra ngoài. Câu hỏi → bộ lọc có cấu trúc (loại hồ sơ, dự án, hạng mục, đơn vị, chiều đến/đi,
// thời gian theo giờ Việt Nam, nơi gửi) + từ khóa còn lại.
// AI KHÔNG QUYẾT QUYỀN: bộ phân tích chỉ nhận câu hỏi và DANH MỤC TÊN trong phạm vi người hỏi được xem (`SearchCatalog`, do máy chủ
// lập từ quyền của chính người hỏi); chỉ trả bộ lọc. Không có hàm nào cho bộ phân tích đọc tài liệu theo mã. Việc lọc quyền nằm ở
// câu truy vấn tìm (search.ts), không phụ thuộc bộ lọc này trả gì.

export const MAU_CAU_PROVIDER = 'MAU_CAU';

export interface SearchCatalog {
  loaiHoSo: { ma: string; ten: string; tuKhoa: string[] }[];
  /** Chỉ dự án người hỏi được xem. */
  duAn: { id: string; ma: string; ten: string }[];
  /** Hạng mục (nút WBS) của các dự án người hỏi được xem. */
  hangMuc: { id: string; duAnId: string; ten: string }[];
  donVi: { id: string; ten: string }[];
  noiGui: { id: string; ten: string }[];
  tuDien: { vietTat: string; dayDu: string }[];
}

export interface ParsedFilters {
  loai: { ma: string; ten: string } | null;
  duAn: { id: string; ten: string } | null;
  /** Hạng mục: tài liệu chưa gắn nút WBS nên lọc theo TÊN hạng mục có trong tài liệu (cụm từ liền nhau). */
  hangMuc: { ten: string; ids: string[] } | null;
  donVi: { id: string; ten: string } | null;
  chieu: 'DEN' | 'DI' | null;
  /** Ngày theo lịch Việt Nam, dạng YYYY-MM-DD, tính cả hai đầu. */
  tuNgay: string | null;
  denNgay: string | null;
  noiGui: { id: string; ten: string } | null;
  /** Từ khóa còn lại, giữ cách viết của người hỏi (có dấu nếu người hỏi gõ có dấu). */
  tuKhoa: string[];
}

export interface QueryParserInput {
  cauHoi: string;
  danhMuc: SearchCatalog;
  now: Date;
}

/** Chỗ cắm nhà cung cấp phân tích (sau này có thể là mô hình chạy tại chỗ). Chỉ nhận câu hỏi và danh mục tên, chỉ trả bộ lọc. */
export interface SearchQueryParser {
  readonly code: string;
  parse(input: QueryParserInput): ParsedFilters | Promise<ParsedFilters>;
}

export function emptyFilters(): ParsedFilters {
  return { loai: null, duAn: null, hangMuc: null, donVi: null, chieu: null, tuNgay: null, denNgay: null, noiGui: null, tuKhoa: [] };
}

// ---------------------------------------------------------------- bỏ dấu giữ đúng vị trí

function foldOne(value: string): string {
  return value.normalize('NFD').replace(/\p{M}+/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

/**
 * Bỏ dấu, chữ thường, GIỮ ĐÚNG ĐỘ DÀI (từng ký tự một) để vị trí trên chuỗi đã bỏ dấu dùng được cho chuỗi gốc
 * (trích từ khóa giữ cách viết gốc, tô từ khóa trong trích đoạn). Chuỗi vào nên ở dạng NFC.
 */
export function foldAligned(text: string): string {
  let out = '';
  for (const ch of text) {
    const folded = foldOne(ch);
    if (folded.length === ch.length) out += folded;
    else {
      const lower = ch.toLowerCase();
      out += lower.length === ch.length ? lower : ' '.repeat(ch.length);
    }
  }
  return out;
}

export function foldText(text: string): string {
  return foldOne(text.normalize('NFC')).replace(/\s+/g, ' ').trim();
}

/** Tách từ (chữ không dấu, số) như bộ tách `simple` của PostgreSQL với chữ đã bỏ dấu. */
export function foldTokens(text: string): string[] {
  return foldText(text).split(/[^a-z0-9]+/).filter(Boolean);
}

// ---------------------------------------------------------------- khớp cụm trên câu hỏi

class Sentence {
  readonly original: string;
  readonly folded: string;
  private readonly used: boolean[];

  constructor(question: string) {
    this.original = question.normalize('NFC');
    this.folded = foldAligned(this.original);
    this.used = new Array(this.folded.length).fill(false);
  }

  /** Vị trí đầu tiên của cụm (đã bỏ dấu, các từ cách nhau một khoảng trắng) đứng riêng thành từ, chưa bị dùng. */
  find(phrase: string, exact?: string): { start: number; end: number } | null {
    const words = phrase.split(/[^a-z0-9]+/).filter(Boolean);
    if (words.length === 0) return null;
    const pattern = new RegExp(`(?<![a-z0-9])${words.map(escapeRegex).join('[^a-z0-9]+')}(?![a-z0-9])`, 'g');
    for (const match of this.folded.matchAll(pattern)) {
      const start = match.index!;
      const end = start + match[0].length;
      if (this.used.slice(start, end).some(Boolean)) continue;
      if (exact !== undefined && this.original.slice(start, end).toLowerCase() !== exact) continue;
      return { start, end };
    }
    return null;
  }

  regex(pattern: RegExp): RegExpExecArray | null {
    const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    let match: RegExpExecArray | null;
    while ((match = global.exec(this.folded)) !== null) {
      const start = match.index;
      if (!this.used.slice(start, start + match[0].length).some(Boolean)) return match;
      if (match[0].length === 0) global.lastIndex++;
    }
    return null;
  }

  consume(start: number, end: number): void {
    for (let i = start; i < end; i++) this.used[i] = true;
  }

  /** Các từ chưa dùng: [bản bỏ dấu, bản gốc]. */
  leftovers(): { folded: string; original: string }[] {
    const out: { folded: string; original: string }[] = [];
    for (const match of this.folded.matchAll(/[a-z0-9]+/g)) {
      const start = match.index!;
      const end = start + match[0].length;
      if (this.used.slice(start, end).some(Boolean)) continue;
      out.push({ folded: match[0], original: this.original.slice(start, end) });
    }
    return out;
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Chọn mục khớp cụm dài nhất (cụm dài cụ thể hơn: "biên bản nghiệm thu" thắng "biên bản"). */
/**
 * Cụm ngắn (một từ, tối đa 2 chữ cái sau khi bỏ dấu, ví dụ "sổ", "qđ") dễ trùng từ thường ("số", "so") nên phải khớp ĐÚNG DẤU như
 * cách viết trong danh mục; cụm dài hơn khớp có dấu hay không dấu đều được.
 */
function longestMatch<T>(sentence: Sentence, candidates: { phrase: string; item: T; raw?: string }[]): { item: T; start: number; end: number } | null {
  const sorted = candidates.filter((c) => c.phrase.length >= 2).sort((a, b) => b.phrase.length - a.phrase.length);
  for (const candidate of sorted) {
    const short = candidate.phrase.length <= 2 && candidate.raw !== undefined;
    const hit = sentence.find(candidate.phrase, short ? candidate.raw!.normalize('NFC').toLowerCase() : undefined);
    if (hit) return { item: candidate.item, ...hit };
  }
  return null;
}

// ---------------------------------------------------------------- thời gian (giờ Việt Nam)

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

interface Ymd { y: number; m: number; d: number }

function vnToday(now: Date): Ymd {
  const shifted = new Date(now.getTime() + VN_OFFSET_MS);
  return { y: shifted.getUTCFullYear(), m: shifted.getUTCMonth() + 1, d: shifted.getUTCDate() };
}

function iso(y: number, m: number, d: number): string {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toISOString().slice(0, 10);
}

function lastDay(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function addDays(day: Ymd, delta: number): Ymd {
  const date = new Date(Date.UTC(day.y, day.m - 1, day.d + delta));
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

function validDay(y: number, m: number, d: number): boolean {
  return m >= 1 && m <= 12 && d >= 1 && d <= lastDay(y, m) && y >= 1900 && y <= 2200;
}

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, '1': 1, '2': 2, '3': 3, '4': 4 };

/**
 * Thời gian trong câu hỏi → khoảng ngày. Tháng (quý) không nói năm thì lấy lần gần nhất đã bắt đầu tính tới hôm nay
 * (giờ Việt Nam): hỏi "tháng 9" vào tháng 12/2026 là 01/09–30/09/2026; hỏi vào tháng 3/2026 là tháng 9/2025.
 */
function parseTime(sentence: Sentence, now: Date): { from: string; to: string } | null {
  const today = vnToday(now);
  const take = (match: RegExpExecArray) => sentence.consume(match.index, match.index + match[0].length);
  const rules: { re: RegExp; build: (m: RegExpExecArray) => { from: string; to: string } | null }[] = [
    {
      re: /(?<![a-z0-9])(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(?:-|–|den|toi)\s*(\d{1,2})\/(\d{1,2})\/(\d{4})(?![a-z0-9])/,
      build: (m) => {
        const [a, b] = [[+m[3], +m[2], +m[1]], [+m[6], +m[5], +m[4]]] as const;
        if (!validDay(a[0], a[1], a[2]) || !validDay(b[0], b[1], b[2])) return null;
        const from = iso(a[0], a[1], a[2]);
        const to = iso(b[0], b[1], b[2]);
        return from <= to ? { from, to } : { from: to, to: from };
      },
    },
    {
      re: /(?<![a-z0-9])(?:ngay\s+)?(\d{1,2})\/(\d{1,2})\/(\d{4})(?![a-z0-9/])/,
      build: (m) => (validDay(+m[3], +m[2], +m[1]) ? { from: iso(+m[3], +m[2], +m[1]), to: iso(+m[3], +m[2], +m[1]) } : null),
    },
    {
      re: /(?<![a-z0-9])thang\s+(\d{1,2})(?:\s*(?:\/|nam|-)\s*(\d{4}))?(?![a-z0-9])/,
      build: (m) => {
        const month = +m[1];
        if (month < 1 || month > 12) return null;
        const year = m[2] ? +m[2] : month <= today.m ? today.y : today.y - 1;
        return { from: iso(year, month, 1), to: iso(year, month, lastDay(year, month)) };
      },
    },
    {
      re: /(?<![a-z0-9])quy\s+(iv|iii|ii|i|[1-4])(?:\s*(?:\/|nam|-)\s*(\d{4}))?(?![a-z0-9])/,
      build: (m) => {
        const quarter = ROMAN[m[1]]!;
        const currentQuarter = Math.ceil(today.m / 3);
        const year = m[2] ? +m[2] : quarter <= currentQuarter ? today.y : today.y - 1;
        const first = (quarter - 1) * 3 + 1;
        return { from: iso(year, first, 1), to: iso(year, first + 2, lastDay(year, first + 2)) };
      },
    },
    { re: /(?<![a-z0-9])nam\s+(\d{4})(?![a-z0-9])/, build: (m) => ({ from: iso(+m[1], 1, 1), to: iso(+m[1], 12, 31) }) },
    { re: /(?<![a-z0-9])nam\s+(?:ngoai|truoc)(?![a-z0-9])/, build: () => ({ from: iso(today.y - 1, 1, 1), to: iso(today.y - 1, 12, 31) }) },
    { re: /(?<![a-z0-9])nam\s+nay(?![a-z0-9])/, build: () => ({ from: iso(today.y, 1, 1), to: iso(today.y, 12, 31) }) },
    {
      re: /(?<![a-z0-9])thang\s+truoc(?![a-z0-9])/,
      build: () => {
        const y = today.m === 1 ? today.y - 1 : today.y;
        const m = today.m === 1 ? 12 : today.m - 1;
        return { from: iso(y, m, 1), to: iso(y, m, lastDay(y, m)) };
      },
    },
    { re: /(?<![a-z0-9])thang\s+nay(?![a-z0-9])/, build: () => ({ from: iso(today.y, today.m, 1), to: iso(today.y, today.m, lastDay(today.y, today.m)) }) },
    {
      re: /(?<![a-z0-9])tuan\s+(truoc|nay)(?![a-z0-9])/,
      build: (m) => {
        // Tuần bắt đầu thứ Hai.
        const weekday = (new Date(Date.UTC(today.y, today.m - 1, today.d)).getUTCDay() + 6) % 7;
        const monday = addDays(today, -weekday - (m[1] === 'truoc' ? 7 : 0));
        const sunday = addDays(monday, 6);
        return { from: iso(monday.y, monday.m, monday.d), to: iso(sunday.y, sunday.m, sunday.d) };
      },
    },
    {
      re: /(?<![a-z0-9])hom\s+(qua|nay)(?![a-z0-9])/,
      build: (m) => {
        const day = m[1] === 'qua' ? addDays(today, -1) : today;
        return { from: iso(day.y, day.m, day.d), to: iso(day.y, day.m, day.d) };
      },
    },
  ];
  for (const rule of rules) {
    const match = sentence.regex(rule.re);
    if (!match) continue;
    const range = rule.build(match);
    if (!range) continue;
    take(match);
    return range;
  }
  return null;
}

// ---------------------------------------------------------------- từ bỏ đi

/** Cụm không mang nghĩa lọc (hỏi, xưng hô, "hồ sơ", "tài liệu"). Bỏ trước khi lấy từ khóa. */
const STOP_PHRASES = ['tim giup', 'tim kiem', 'cho toi', 'cho em', 'cho anh', 'cho chi', 'ho so', 'tai lieu', 'van ban', 'du an', 'hang muc', 'cong trinh'];
const STOP_WORDS = new Set([
  'tim', 'kiem', 'giup', 'xem', 'toi', 'minh', 'em', 'anh', 'chi', 'cua', 've', 'cac', 'nhung', 'nao', 'o', 'trong', 'co', 'la', 'va', 'voi',
  'thi', 'mot', 'cai', 'duoc', 'can', 'hay', 'nhe', 'a', 'oi', 'lay', 'gui', 'nhan', 'danh', 'sach', 'nam', 'thang', 'ngay', 'quy', 'tuan', 'tu', 'den', 'luc',
]);

// ---------------------------------------------------------------- bộ phân tích MAU_CAU

export const mauCauParser = {
  code: MAU_CAU_PROVIDER,
  parse({ cauHoi, danhMuc, now }: QueryParserInput): ParsedFilters {
    const sentence = new Sentence(cauHoi);
    const out = emptyFilters();
    const aliasRaw = new Map<string, { raw: string; full: string }>();
    for (const entry of danhMuc.tuDien) aliasRaw.set(foldText(entry.vietTat), { raw: entry.vietTat.normalize('NFC').toLowerCase(), full: entry.dayDu });

    // 1. Loại hồ sơ: tên, từ khóa nhận biết của loại và từ viết tắt trong từ điển trỏ tới chúng.
    const typeCandidates: { phrase: string; raw: string; item: { ma: string; ten: string } }[] = [];
    for (const type of danhMuc.loaiHoSo) {
      const raws = [type.ten, ...type.tuKhoa].filter((value) => foldText(value));
      const folded = new Set(raws.map(foldText));
      for (const entry of danhMuc.tuDien) if (folded.has(foldText(entry.dayDu))) raws.push(entry.vietTat);
      for (const raw of raws) typeCandidates.push({ phrase: foldText(raw), raw, item: { ma: type.ma, ten: type.ten } });
    }
    const type = longestMatch(sentence, typeCandidates);
    if (type) {
      out.loai = type.item;
      sentence.consume(type.start, type.end);
    }

    // 2. Chiều đến / đi: "văn bản đến", "công văn đi"…
    const direction = sentence.regex(/(?<![a-z0-9])(?:van ban|cong van|cv)\s+(den|di)(?![a-z0-9])/);
    if (direction) {
      out.chieu = direction[1] === 'den' ? 'DEN' : 'DI';
      sentence.consume(direction.index, direction.index + direction[0].length);
    } else if (out.loai) {
      const typed = foldText(out.loai.ten);
      if (/(?:^| )den$/.test(typed)) out.chieu = 'DEN';
      else if (/(?:^| )di$/.test(typed)) out.chieu = 'DI';
    }

    // 3. Thời gian.
    const range = parseTime(sentence, now);
    if (range) {
      out.tuNgay = range.from;
      out.denNgay = range.to;
    }

    // 4. Dự án (tên, mã) — chỉ trong danh sách người hỏi được xem.
    const project = longestMatch(sentence, danhMuc.duAn.flatMap((item) => [
      { phrase: foldText(item.ten), item },
      { phrase: foldText(item.ma), item },
    ]));
    if (project) {
      out.duAn = { id: project.item.id, ten: project.item.ten };
      sentence.consume(project.start, project.end);
    }

    // 5. Hạng mục: tên nút WBS (của dự án đã nhận ra, nếu có).
    const nodes = danhMuc.hangMuc.filter((node) => !out.duAn || node.duAnId === out.duAn.id);
    const byName = new Map<string, { ten: string; ids: string[] }>();
    for (const node of nodes) {
      const key = foldText(node.ten);
      const entry = byName.get(key) ?? { ten: node.ten, ids: [] };
      entry.ids.push(node.id);
      byName.set(key, entry);
    }
    const node = longestMatch(sentence, [...byName].map(([phrase, item]) => ({ phrase, item })));
    if (node) {
      out.hangMuc = node.item;
      sentence.consume(node.start, node.end);
    }

    // 6. Đơn vị, nơi gửi.
    const unit = longestMatch(sentence, danhMuc.donVi.map((item) => ({ phrase: foldText(item.ten), item })));
    if (unit) {
      out.donVi = unit.item;
      sentence.consume(unit.start, unit.end);
    }
    const sender = longestMatch(sentence, danhMuc.noiGui.map((item) => ({ phrase: foldText(item.ten), item })));
    if (sender) {
      out.noiGui = sender.item;
      sentence.consume(sender.start, sender.end);
    }

    // 7. Từ khóa còn lại (bỏ cụm, từ không mang nghĩa lọc; từ viết tắt đổi ra cụm đầy đủ).
    for (const phrase of STOP_PHRASES) {
      let hit = sentence.find(phrase);
      while (hit) {
        sentence.consume(hit.start, hit.end);
        hit = sentence.find(phrase);
      }
    }
    const keywords: string[] = [];
    for (const word of sentence.leftovers()) {
      if (STOP_WORDS.has(word.folded)) continue;
      const alias = aliasRaw.get(word.folded);
      const full = alias && (word.folded.length > 2 || word.original.toLowerCase() === alias.raw) ? alias.full : undefined;
      const value = full ?? word.original;
      if (!keywords.some((k) => foldText(k) === foldText(value))) keywords.push(value);
    }
    out.tuKhoa = keywords;
    return out;
  },
} satisfies SearchQueryParser;

// ---------------------------------------------------------------- hiển thị bộ lọc đã hiểu

function viDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

/** Nhãn bộ lọc đã hiểu, ví dụ "Loại: biên bản nghiệm thu", "Thời gian: 01/09–30/09/2026" (docs/61 mục 4.8). */
export function filterLabels(filters: ParsedFilters): string[] {
  const labels: string[] = [];
  if (filters.loai) labels.push(`Loại: ${filters.loai.ten.toLowerCase()}`);
  if (filters.chieu && !(filters.loai && /(đến|đi)$/i.test(filters.loai.ten))) labels.push(`Chiều: ${filters.chieu === 'DEN' ? 'đến' : 'đi'}`);
  if (filters.duAn) labels.push(`Dự án: ${filters.duAn.ten}`);
  if (filters.hangMuc) labels.push(`Hạng mục: ${filters.hangMuc.ten}`);
  if (filters.donVi) labels.push(`Đơn vị: ${filters.donVi.ten}`);
  if (filters.noiGui) labels.push(`Nơi gửi: ${filters.noiGui.ten}`);
  if (filters.tuNgay && filters.denNgay) {
    const [from, to] = [viDate(filters.tuNgay), viDate(filters.denNgay)];
    const sameYear = filters.tuNgay.slice(0, 4) === filters.denNgay.slice(0, 4);
    labels.push(`Thời gian: ${from === to ? from : `${sameYear ? from.slice(0, 5) : from}–${to}`}`);
  }
  if (filters.tuKhoa.length) labels.push(`Từ khóa: ${filters.tuKhoa.join(', ')}`);
  return labels;
}
