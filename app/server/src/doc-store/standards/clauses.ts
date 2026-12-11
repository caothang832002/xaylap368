// AI-1 (docs/75; PL-18 — CHUA-DOI-CHIEU): hàm thuần của hỏi đáp tiêu chuẩn — tách điều, khoản (mục) theo trang; tách từ khóa câu hỏi;
// chấm độ khớp; cắt đoạn trích NGUYÊN VĂN. Không gọi cơ sở dữ liệu, không gọi dịch vụ ngoài (bài kiểm thử gọi trực tiếp).
import { foldVietnamese } from '../text-extract/extractors.js';

export type SplitStyle = 'DIEU_KHOAN' | 'MUC_SO';

export interface ClausePiece {
  article: string | null;
  clause: string | null;
  heading: string | null;
  pageNumber: number;
  text: string;
}

/** Đoạn dài hơn số ký tự này thì chia nhỏ theo dòng (cùng số điều, khoản, trang). */
export const MAX_CLAUSE_CHARS = 4000;

const ARTICLE_LINE = /^\s*Điều\s+(\d{1,3}[a-zđ]?)\s*[.:]?\s*(.*)$/iu;
const LEGAL_KHOAN_LINE = /^\s*(\d{1,2})\.\s+\S/u;
// Tiêu chuẩn đánh số mục: "5 Yêu cầu kỹ thuật", "5.2.1 Bê tông …" — sau số phải là chữ in hoa để không bắt nhầm số liệu.
const SECTION_LINE = /^\s*(\d{1,2}(?:\.\d{1,2}){0,4})\.?\s+(\p{Lu}.*)$/u;

/** Văn bản có dòng "Điều N" thì tách theo điều, khoản; không thì theo mục đánh số. */
export function detectSplitStyle(pages: readonly { text: string }[]): SplitStyle {
  for (const page of pages) for (const line of page.text.split(/\r?\n/)) if (ARTICLE_LINE.test(line)) return 'DIEU_KHOAN';
  return 'MUC_SO';
}

/**
 * Tách chữ theo trang thành đoạn điều, khoản (hoặc mục). Điều khoản kéo sang trang sau thành đoạn mới cùng số để trích dẫn đúng trang.
 * Phần trước điều, mục đầu tiên (tên văn bản, lời nói đầu) là đoạn không có số điều.
 */
export function splitClauses(pages: readonly { pageNumber: number; text: string }[], style: SplitStyle = detectSplitStyle(pages)): ClausePiece[] {
  const out: ClausePiece[] = [];
  let article: string | null = null;
  let clause: string | null = null;
  let heading: string | null = null;
  const sorted = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  for (const page of sorted) {
    let buffer: string[] = [];
    const flush = () => {
      const text = buffer.join('\n').trim();
      buffer = [];
      if (!text) return;
      for (const part of chunkByLength(text)) out.push({ article, clause, heading, pageNumber: page.pageNumber, text: part });
    };
    for (const line of page.text.split(/\r?\n/)) {
      if (style === 'DIEU_KHOAN') {
        const a = ARTICLE_LINE.exec(line);
        if (a) {
          flush();
          article = a[1]!;
          clause = null;
          heading = a[2]!.trim() || null;
        } else if (article !== null) {
          const k = LEGAL_KHOAN_LINE.exec(line);
          if (k) {
            flush();
            clause = k[1]!;
          }
        }
      } else {
        const m = SECTION_LINE.exec(line);
        if (m && sectionNumberPlausible(m[1]!)) {
          flush();
          article = m[1]!;
          clause = null;
          heading = m[2]!.trim().slice(0, 300) || null;
        }
      }
      buffer.push(line);
    }
    flush();
  }
  return out;
}

function sectionNumberPlausible(number: string): boolean {
  const first = Number(number.split('.')[0]);
  return first >= 1 && first <= 99;
}

function chunkByLength(text: string): string[] {
  if (text.length <= MAX_CLAUSE_CHARS) return [text];
  const parts: string[] = [];
  let current = '';
  for (const line of text.split('\n')) {
    if (current && current.length + line.length + 1 > MAX_CLAUSE_CHARS) {
      parts.push(current);
      current = '';
    }
    // Một dòng quá dài (bảng dính liền): cắt cứng.
    let rest = line;
    while (rest.length > MAX_CLAUSE_CHARS) {
      if (current) {
        parts.push(current);
        current = '';
      }
      parts.push(rest.slice(0, MAX_CLAUSE_CHARS));
      rest = rest.slice(MAX_CLAUSE_CHARS);
    }
    current = current ? `${current}\n${rest}` : rest;
  }
  if (current.trim()) parts.push(current);
  return parts;
}

/** Từ không mang nghĩa tìm kiếm (đã bỏ dấu). */
const STOPWORDS = new Set([
  'la', 'gi', 'cua', 'cho', 'the', 'nao', 'bao', 'nhieu', 'va', 'co', 'khong', 'trong', 'theo', 'voi', 'duoc', 'cac', 'nhung', 'mot',
  'khi', 'phai', 'bang', 'hay', 'tu', 'den', 've', 'thi', 'ma', 'de', 'nhu', 'tai', 'sao', 'nay', 'o', 'a', 'oi', 'nhe',
  'hoi', 'xin', 'vui', 'long', 'quy', 'dinh', 'tieu', 'chuan', 'yeu', 'cau', 'muc', 'dieu', 'khoan', 'trang', 'van', 'ban', 'neu', 'thuc',
  'hien', 'ra', 'len', 'vao', 'la', 'cung', 'thi', 'da', 'se', 'dang', 'con', 'boi', 'vi', 'hoac', 'moi', 'tung',
]);

/** Từ khóa của câu hỏi: bỏ dấu, chữ thường, bỏ từ không mang nghĩa; giữ số (kể cả số thập phân "0,5", "5.2"). Không trùng, giữ thứ tự. */
export function questionTerms(question: string): string[] {
  const folded = foldVietnamese(question);
  const tokens = folded.match(/\d+(?:[.,]\d+)*|[a-z]+/g) ?? [];
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const token of tokens) {
    const isNumber = /^\d/.test(token);
    if (!isNumber && (token.length < 2 || STOPWORDS.has(token))) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    terms.push(token);
  }
  return terms.slice(0, 20);
}

/** Số từ khóa tối thiểu phải có trong đoạn: 1 từ → 1, 2 → 2, nhiều hơn → khoảng 60% (làm tròn lên). */
export function minimumMatches(termCount: number): number {
  if (termCount <= 2) return termCount;
  return Math.ceil(termCount * 0.6);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function termRegex(term: string): RegExp {
  return new RegExp(`(^|[^a-z0-9])${escapeRegex(term)}(?=$|[^a-z0-9])`);
}

export interface ClauseScore {
  score: number;
  matched: string[];
}

/** Độ khớp của một đoạn (chữ đã bỏ dấu, kèm tiêu đề): mỗi từ khớp cộng điểm theo độ dài; mỗi cặp từ liền nhau xuất hiện nguyên cụm cộng thêm. */
export function scoreClause(terms: readonly string[], foldedText: string): ClauseScore {
  const matched = terms.filter((term) => termRegex(term).test(foldedText));
  if (!matched.length) return { score: 0, matched };
  let score = matched.reduce((sum, term) => sum + 10 + Math.min(term.length, 10), 0);
  for (let i = 0; i + 1 < terms.length; i += 1) {
    if (termRegex(`${terms[i]} ${terms[i + 1]}`).test(foldedText)) score += 15;
  }
  return { score, matched };
}

/** Trích NGUYÊN VĂN: dòng khớp nhiều từ nhất cùng một dòng trước, một dòng sau; tối đa `maxChars` ký tự (cắt ở ranh giới dòng, thêm "…"). */
export function verbatimExcerpt(text: string, terms: readonly string[], maxChars = 700): string {
  if (text.length <= maxChars) return text;
  const lines = text.split('\n');
  let best = 0;
  let bestHits = -1;
  lines.forEach((line, index) => {
    const folded = foldVietnamese(line);
    const hits = terms.filter((term) => termRegex(term).test(folded)).length;
    if (hits > bestHits) {
      bestHits = hits;
      best = index;
    }
  });
  const from = Math.max(0, best - 1);
  const picked: string[] = [];
  let length = 0;
  for (let i = from; i < lines.length && i <= best + 1; i += 1) {
    const line = lines[i]!;
    if (length + line.length > maxChars) {
      if (!picked.length) picked.push(line.slice(0, maxChars));
      break;
    }
    picked.push(line);
    length += line.length + 1;
  }
  return `${from > 0 ? '… ' : ''}${picked.join('\n')}${from + picked.length < lines.length ? ' …' : ''}`;
}

/** Cách ghi vị trí trích dẫn: "Điều 5 khoản 2, trang 7" hoặc "mục 5.2.1, trang 7". */
export function citationLabel(style: string | null, article: string | null, clause: string | null, pageNumber: number): string {
  const parts: string[] = [];
  if (article) parts.push(style === 'DIEU_KHOAN' ? `Điều ${article}${clause ? ` khoản ${clause}` : ''}` : `mục ${article}`);
  parts.push(`trang ${pageNumber}`);
  return parts.join(', ');
}

export const NO_DOCUMENT_ANSWER = 'Chưa có văn bản trong kho cho câu hỏi này';
export const VERBATIM_PROVIDER = 'TRICH_NGUYEN_VAN';
