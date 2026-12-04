// M22-4 (docs/55 mục 4.3): chuẩn hóa câu hỏi và nhận khoảng thời gian theo GIỜ VIỆT NAM (UTC+7) cho nhà cung cấp MAU_CAU.
import type { TimeRange } from './types.js';

/** Bỏ dấu tiếng Việt, chữ thường, gộp khoảng trắng — so khớp không phụ thuộc người gõ có dấu hay không. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Cụm `phrase` (đã chuẩn hóa) đứng riêng trong `text` (đã chuẩn hóa). */
export function containsPhrase(text: string, phrase: string): boolean {
  const p = normalize(phrase);
  if (!p) return false;
  return ` ${text} `.includes(` ${p} `);
}

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Ngày hôm nay theo giờ Việt Nam (dạng YYYY-MM-DD). */
export function vietnamToday(now: Date = new Date()): string {
  return iso(new Date(now.getTime() + VN_OFFSET_MS));
}

const addDays = (day: string, n: number) => iso(new Date(new Date(`${day}T00:00:00.000Z`).getTime() + n * DAY_MS));

/**
 * Khoảng thời gian trong câu hỏi, tính theo ngày Việt Nam `todayIso`:
 * hôm nay; hôm qua; tuần này (thứ Hai → hôm nay); tháng này; quý này; năm nay. Không nói thì "hôm nay" (số liệu tính đến hôm nay).
 */
export function parseTimeRange(question: string, todayIso: string): TimeRange {
  const q = normalize(question);
  if (containsPhrase(q, 'hom qua')) {
    const y = addDays(todayIso, -1);
    return { nhan: 'hôm qua', tuNgay: y, denNgay: y };
  }
  if (containsPhrase(q, 'tuan nay')) {
    const weekday = new Date(`${todayIso}T00:00:00.000Z`).getUTCDay(); // 0 = Chủ nhật
    return { nhan: 'tuần này', tuNgay: addDays(todayIso, -((weekday + 6) % 7)), denNgay: todayIso };
  }
  if (containsPhrase(q, 'thang nay')) return { nhan: 'tháng này', tuNgay: `${todayIso.slice(0, 7)}-01`, denNgay: todayIso };
  if (containsPhrase(q, 'quy nay')) {
    const month = Number(todayIso.slice(5, 7));
    const first = Math.floor((month - 1) / 3) * 3 + 1;
    return { nhan: 'quý này', tuNgay: `${todayIso.slice(0, 4)}-${String(first).padStart(2, '0')}-01`, denNgay: todayIso };
  }
  if (containsPhrase(q, 'nam nay')) return { nhan: 'năm nay', tuNgay: `${todayIso.slice(0, 4)}-01-01`, denNgay: todayIso };
  return { nhan: 'hôm nay', tuNgay: todayIso, denNgay: todayIso };
}
