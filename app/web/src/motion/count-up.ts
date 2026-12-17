// GD-23b: phân tích và định dạng con số trong chuỗi đã định dạng kiểu Việt Nam để "con số chạy lên".
// Chỉ phục vụ hiển thị lúc chạy hiệu ứng: khi chạy xong luôn hiện lại NGUYÊN chuỗi gốc máy chủ / trang đã định dạng,
// nên hàm ở đây không quyết định con số nghiệp vụ nào (không làm tròn tiền, không đổi đơn vị).

export interface ParsedFigure {
  /** Phần chữ trước con số (không gồm dấu âm). */
  before: string;
  /** Dấu âm đúng như chuỗi gốc ("-" hoặc "−"); rỗng nếu số dương. */
  sign: string;
  /** Giá trị tuyệt đối của con số đầu tiên. */
  abs: number;
  /** Số chữ số sau dấu phẩy thập phân. */
  decimals: number;
  /** Có tách nghìn bằng dấu chấm không. */
  grouped: boolean;
  /** Phần chữ sau con số (đơn vị "tỷ", "đ", "%", " ngày"…). */
  after: string;
}

// Số đầu tiên: nhóm nghìn bằng dấu chấm (1.248 / 712.400.000.000) hoặc dãy chữ số liền; phần thập phân sau dấu phẩy.
const FIGURE = /(\d{1,3}(?:\.\d{3})+|\d+)(,\d+)?/;

/**
 * Tách con số ĐẦU TIÊN trong chuỗi. Trả null khi không có số ("—", "không được xem") hoặc khi chuỗi là ngày/giờ
 * (17/12/2026, 13:45) — những chuỗi đó hiện nguyên, không chạy số.
 */
export function parseFigure(text: string): ParsedFigure | null {
  const m = FIGURE.exec(text);
  if (!m) return null;
  const start = m.index;
  const end = start + m[0].length;
  const next = text.charAt(end);
  const prev = text.charAt(start - 1);
  if (next === '/' || next === ':' || prev === '/' || prev === ':') return null;
  // Dấu âm chỉ tính khi đứng ngay trước số và ở đầu chuỗi hoặc sau khoảng trắng (không nhầm gạch nối trong mã "DA-12").
  let before = text.slice(0, start);
  let sign = '';
  const last = before.charAt(before.length - 1);
  if ((last === '-' || last === '−') && (before.length === 1 || /\s/.test(before.charAt(before.length - 2)))) {
    sign = last;
    before = before.slice(0, -1);
  }
  const intDigits = m[1].replace(/\./g, '');
  const frac = m[2] ? m[2].slice(1) : '';
  const abs = Number(frac ? `${intDigits}.${frac}` : intDigits);
  if (!Number.isFinite(abs)) return null;
  return {
    before,
    sign,
    abs,
    decimals: frac.length,
    // Số dưới 1.000 không lộ cách viết; mặc định tách nghìn như định dạng tiếng Việt của phần mềm.
    grouped: m[1].includes('.') || abs < 1000,
    after: text.slice(end),
  };
}

/** Viết một số không âm theo kiểu Việt Nam: dấu chấm tách nghìn (nếu `grouped`), dấu phẩy thập phân. */
export function formatVnNumber(abs: number, decimals: number, grouped = true): string {
  const fixed = Math.max(0, abs).toFixed(decimals);
  const [intPart, fracPart] = fixed.split('.');
  const intText = grouped ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : intPart;
  return fracPart ? `${intText},${fracPart}` : intText;
}

/** Giá trị có dấu của con số đã tách. */
export function signedValue(figure: ParsedFigure): number {
  return figure.sign ? -figure.abs : figure.abs;
}

/** Chuỗi hiển thị khi con số đang ở giá trị `value` (có dấu), giữ nguyên chữ trước/sau và cách viết của chuỗi đích. */
export function formatFigureAt(figure: ParsedFigure, value: number): string {
  const body = formatVnNumber(Math.abs(value), figure.decimals, figure.grouped);
  const negative = value < 0 && Number(body.replace(/\./g, '').replace(',', '.')) !== 0;
  return `${figure.before}${negative ? figure.sign || '-' : ''}${body}${figure.after}`;
}

/** easeOutCubic: nhanh lúc đầu, chậm dần khi tới giá trị cuối. */
export function easeOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 3);
}
