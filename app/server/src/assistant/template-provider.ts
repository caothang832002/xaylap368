// M22-4 (docs/55 mục 4.3): nhà cung cấp mặc định MAU_CAU — chạy trong máy chủ, KHÔNG gọi ra ngoài.
// - Lập kế hoạch: tách câu hỏi thành vế (dấu phẩy, chấm phẩy, hỏi, "và"), mỗi vế so với từ khóa của câu hỏi mẫu và của từ điển nghiệp
//   vụ ĐÃ XÁC NHẬN; vế khớp nhiều điểm nhất chọn công cụ (bằng điểm thì câu mẫu đứng trước). Dự án lấy theo mã hoặc tên dự án có
//   trong câu (và bí danh dự án đã xác nhận ở từ điển); khoảng thời gian theo giờ Việt Nam.
// - KIỂM TRẢ LỜI ĐƯỢC KHÔNG trước khi chạy: không vế nào khớp công cụ nào → nói rõ chưa có số liệu và gợi ý câu mẫu gần nhất;
//   tuyệt đối không đoán, không trả lời theo hiểu biết chung (TC-PL-015).
// - Câu trả lời theo mẫu câu cố định, chỉ dùng giá trị trong kết quả công cụ; số bị che ghi "không được xem".
import { containsPhrase, normalize, parseTimeRange } from './text.js';
import type { SampleQuestion } from './sample-questions.js';
import type { TimeRange, ToolCall, ToolResult, ToolCell, ToolColumn } from './types.js';

export const TEMPLATE_PROVIDER = {
  code: 'MAU_CAU',
  name: 'Trả lời theo mẫu câu (chạy trong máy chủ, không gửi dữ liệu ra ngoài)',
  external: false,
} as const;

export const CANNOT_ANSWER = 'Chưa trả lời được câu này bằng số liệu trong phần mềm.';

/** Mục từ điển nghiệp vụ đã xác nhận (chưa xác nhận thì không dùng). */
export interface DictionaryTerm {
  thuatNgu: string;
  dongNghia: string[];
  congCu: string | null;
  duAnId: string | null;
}

export interface ProjectRef {
  id: string;
  code: string;
  name: string;
}

export interface TemplatePlan {
  calls: ToolCall[];
  duAnNhanRa: string[];
  khoangThoiGian: TimeRange;
  /** Câu mẫu gần nhất khi không nhận ra công cụ nào. */
  goiY: string[];
}

const COMPANY_WIDE = ['toàn công ty', 'tất cả dự án', 'các dự án', 'mọi dự án'];

const words = (phrase: string) => normalize(phrase).split(' ').filter(Boolean).length;

/** Tên dự án bỏ chữ "Dự án" đầu tên (người hỏi thường nói "dự án Hà Nội" cho dự án "Dự án đường Hà Nội"). */
const projectNameKey = (name: string) => normalize(name).replace(/^du an /, '');

/** Dự án được nêu trong câu: theo mã, tên đầy đủ, tên bỏ chữ "Dự án", bí danh từ điển. Tên dài khớp trước. */
export function recognizeProjects(question: string, projects: readonly ProjectRef[], terms: readonly DictionaryTerm[] = []): string[] {
  const q = normalize(question);
  const found = new Set<string>();
  for (const p of [...projects].sort((a, b) => b.name.length - a.name.length)) {
    const key = projectNameKey(p.name);
    if (containsPhrase(q, p.code) || (key.length >= 3 && containsPhrase(q, key)) || containsPhrase(q, p.name)) found.add(p.id);
  }
  for (const t of terms) {
    if (!t.duAnId) continue;
    if ([t.thuatNgu, ...t.dongNghia].some((w) => containsPhrase(q, w))) found.add(t.duAnId);
  }
  return [...found];
}

function splitClauses(question: string): string[] {
  return question
    .split(/[,;?!.\n]|\s+và\s+/iu)
    .map((s) => s.trim())
    .filter(Boolean);
}

interface Candidate {
  congCu: string;
  diem: number;
  thuTu: number;
}

function scoreClause(clause: string, samples: readonly SampleQuestion[], terms: readonly DictionaryTerm[]): Candidate | null {
  const c = normalize(clause);
  const best = new Map<string, Candidate>();
  const bump = (congCu: string, diem: number, thuTu: number) => {
    const prev = best.get(congCu);
    if (!prev) best.set(congCu, { congCu, diem, thuTu });
    else prev.diem += diem;
  };
  samples.forEach((s, i) => {
    let score = 0;
    for (const k of s.tuKhoa) if (containsPhrase(c, k)) score += words(k);
    if (score > 0) {
      const prev = best.get(s.congCu);
      // Nhiều câu mẫu cùng công cụ: lấy câu khớp nhiều nhất, không cộng dồn.
      if (!prev || prev.diem < score) best.set(s.congCu, { congCu: s.congCu, diem: score, thuTu: prev ? Math.min(prev.thuTu, i) : i });
    }
  });
  // Từ điển nghiệp vụ đã xác nhận: thuật ngữ, từ đồng nghĩa, cách nói tắt trỏ tới công cụ (được cộng thêm một điểm ưu tiên).
  for (const t of terms) {
    if (!t.congCu) continue;
    const hit = [t.thuatNgu, ...t.dongNghia].filter((w) => containsPhrase(c, w));
    if (hit.length) bump(t.congCu, Math.max(...hit.map(words)) + 1, -1);
  }
  const ranked = [...best.values()].sort((a, b) => b.diem - a.diem || a.thuTu - b.thuTu);
  return ranked[0] ?? null;
}

/** Câu mẫu gần nhất (nhiều từ chung nhất) — gợi ý khi không trả lời được. */
export function nearestSamples(question: string, samples: readonly SampleQuestion[], limit = 3): string[] {
  const q = new Set(normalize(question).split(' ').filter((w) => w.length >= 2));
  return samples
    .map((s, i) => ({ s, i, score: normalize([s.cauHoi, ...s.tuKhoa].join(' ')).split(' ').filter((w) => q.has(w)).length }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.s.cauHoi);
}

/**
 * Kế hoạch gọi công cụ của MAU_CAU. `selectedProjectId`: dự án đang chọn lúc hỏi — dùng khi câu hỏi không nêu dự án nào và không hỏi
 * "toàn công ty".
 */
export function planByTemplate(
  question: string,
  input: { samples: readonly SampleQuestion[]; terms?: readonly DictionaryTerm[]; projects: readonly ProjectRef[]; todayIso: string; selectedProjectId?: string | null },
): TemplatePlan {
  const terms = input.terms ?? [];
  const range = parseTimeRange(question, input.todayIso);
  const named = recognizeProjects(question, input.projects, terms);
  const q = normalize(question);
  const projectIds = named.length ? named : input.selectedProjectId && !COMPANY_WIDE.some((w) => containsPhrase(q, w)) ? [input.selectedProjectId] : [];
  const tools: string[] = [];
  for (const clause of splitClauses(question)) {
    const hit = scoreClause(clause, input.samples, terms);
    if (hit && !tools.includes(hit.congCu)) tools.push(hit.congCu);
  }
  if (!tools.length) {
    const whole = scoreClause(question, input.samples, terms);
    if (whole) tools.push(whole.congCu);
  }
  const thamSoThoiGian = { tuNgay: range.tuNgay, denNgay: range.denNgay };
  const calls: ToolCall[] = tools.flatMap((congCu) =>
    projectIds.length ? projectIds.map((duAnId) => ({ congCu, thamSo: { duAnId, ...thamSoThoiGian } })) : [{ congCu, thamSo: { ...thamSoThoiGian } }],
  );
  return { calls, duAnNhanRa: named, khoangThoiGian: range, goiY: calls.length ? [] : nearestSamples(question, input.samples) };
}

// ---------------------------------------------------------------- Viết câu trả lời theo mẫu (quy tắc hiển thị cố định)

const groupThousands = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Tiền: số nguyên đồng, dấu chấm phân cách hàng nghìn. */
export function formatMoney(value: string): string {
  const negative = value.startsWith('-');
  return `${negative ? '-' : ''}${groupThousands(negative ? value.slice(1) : value)} đồng`;
}

/** Phần vạn → phần trăm, tối đa 2 chữ số thập phân, dấu phẩy thập phân. */
export function formatBasisPoints(bp: number): string {
  const text = (bp / 100).toFixed(2).replace(/\.?0+$/, '');
  return `${text.replace('.', ',')}%`;
}

export function formatDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

export function formatCell(column: ToolColumn, value: ToolCell): string {
  if (value === null) return column.kieu === 'TIEN' ? 'không được xem' : column.kieu === 'CHU' ? '—' : 'chưa có số liệu';
  switch (column.kieu) {
    case 'TIEN':
      return formatMoney(String(value));
    case 'PHAN_VAN':
      return formatBasisPoints(Number(value));
    case 'NGAY':
      return formatDate(String(value));
    default:
      return String(value);
  }
}

const MAX_LINES = 5;
const LABEL_KEYS = ['ten', 'duAn', 'tieuDe', 'doiTuong', 'o', 'moTa'];

function lineOf(result: ToolResult, row: Record<string, ToolCell>): string {
  const label = result.cot.find((c) => LABEL_KEYS.includes(c.khoa) && row[c.khoa] !== null);
  const head = label ? String(row[label.khoa]) : '';
  const parts = result.cot.filter((c) => c !== label && c.khoa !== 'ma').map((c) => `${c.nhan.toLowerCase()} ${formatCell(c, row[c.khoa] ?? null)}`);
  return `- ${head ? `${head}: ` : ''}${parts.join('; ')}.`;
}

const SUMMARY_LABELS: Record<string, string> = {
  soMuc: 'số mục',
  quaHan: 'quá hạn',
  sapDenHan: 'sắp đến hạn',
  soViec: 'số việc',
  viecDo: 'việc đỏ',
  viecVang: 'việc vàng',
  soCanhBao: 'số cảnh báo',
  soDo: 'mức đỏ',
  mocNguyCoTre: 'mốc nguy cơ trễ',
  soOCanhBao: 'số ô cảnh báo',
  soODo: 'ô đỏ',
};

/** Câu trả lời theo mẫu từ kết quả công cụ — cũng là câu thay thế khi câu của nhà cung cấp khác có số không có nguồn. */
export function writeByTemplate(results: readonly ToolResult[], range: TimeRange | null): string {
  const lines: string[] = [];
  lines.push(range && range.nhan !== 'hôm nay' ? `Theo số liệu trong phần mềm (${range.nhan}):` : 'Theo số liệu trong phần mềm:');
  for (const r of results) {
    const summary = Object.entries(r.tongHop)
      .filter(([k]) => SUMMARY_LABELS[k])
      .map(([k, v]) => `${SUMMARY_LABELS[k]} ${v}`);
    lines.push(`${r.tieuDe}${summary.length ? ` (${summary.join(', ')})` : ''}:`);
    if (!r.dong.length) {
      lines.push('- Không có mục nào trong phạm vi bạn được xem.');
      continue;
    }
    for (const row of r.dong.slice(0, MAX_LINES)) lines.push(lineOf(r, row));
    if (r.dong.length > MAX_LINES) lines.push('- Các dòng còn lại xem ở bảng số liệu bên dưới.');
  }
  lines.push('Bấm vào nguồn để mở màn hình gốc.');
  return lines.join('\n');
}
