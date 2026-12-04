// M22-4 (docs/55 mục 4.3) — TC-PL-015: KIỂM SỐ bắt buộc trong câu trả lời của trợ lý.
// Mọi con số (tiền, khối lượng, phần trăm, ngày, số đếm) trong câu trả lời phải khớp một giá trị trong kết quả công cụ. Quy tắc hiển
// thị cố định trong mã:
// - Số viết thẳng (có hoặc không có dấu phân cách, kiểu Việt "1.234.567,5" hay kiểu Anh "1,234,567.5") phải BẰNG ĐÚNG một giá trị số
//   trong kết quả (tiền, số đếm, số ngày, số nằm trong ô chữ như mã dự án).
// - "tỷ", "triệu": làm tròn nửa lên tới số chữ số thập phân người viết dùng, tối đa 2 chữ số (1,25 tỷ khớp 1.248.000.000 đồng).
// - "%": so với tỷ lệ phần vạn của kết quả, làm tròn tới số chữ số thập phân đã viết, tối đa 2.
// - Ngày dd/mm/yyyy hoặc yyyy-mm-dd phải là một ngày có trong kết quả.
// Không khớp → câu trả lời bị thay bằng câu do mẫu sinh từ kết quả công cụ (src/assistant/assistant.service.ts).
import type { ToolResult } from './types.js';

export interface NumberCheck {
  hopLe: boolean;
  /** Các cụm số trong câu trả lời không có nguồn. */
  soKhongCoNguon: string[];
  soDaKiem: number;
}

const DATE_DMY = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g;
const DATE_ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const NUMBER = /\d+(?:[.,]\d+)*(?:\s*(tỷ|tỉ|triệu|%))?/giu;

const pad = (s: string) => s.padStart(2, '0');

/** Các cách đọc một cụm số (kiểu Việt và kiểu Anh), dạng thập phân chính xác (chuỗi). */
function readings(token: string): { value: string; decimals: number }[] {
  const out: { value: string; decimals: number }[] = [];
  const add = (intPart: string, frac: string) => {
    if (!/^\d+$/.test(intPart) || (frac && !/^\d+$/.test(frac))) return;
    const v = `${intPart.replace(/^0+(?=\d)/, '')}${frac ? `.${frac}` : ''}`;
    if (!out.some((o) => o.value === v)) out.push({ value: v, decimals: frac.length });
  };
  const vn = token.split(',');
  if (vn.length <= 2 && vn[0]!.split('.').slice(1).every((g) => g.length === 3)) add(vn[0]!.replace(/\./g, ''), vn[1] ?? '');
  const en = token.split('.');
  if (en.length <= 2 && en[0]!.split(',').slice(1).every((g) => g.length === 3)) add(en[0]!.replace(/,/g, ''), en[1] ?? '');
  // "12,5" hoặc "12.5" không có nhóm nghìn: cả hai cách đều là số thập phân.
  if (!out.length && /^\d+[.,]\d+$/.test(token)) {
    const [a, b] = token.split(/[.,]/);
    add(a!, b!);
  }
  return out;
}

/** Số thập phân (chuỗi) → bigint đã nhân 10^scale (làm tròn nửa lên). */
function scaled(value: string, scale: number): bigint {
  const [i, f = ''] = value.split('.');
  const digits = (f + '0'.repeat(scale + 1)).slice(0, scale + 1);
  const raw = BigInt(`${i}${digits}`);
  return (raw + 5n) / 10n;
}

interface Allowed {
  exact: Set<string>;
  money: bigint[];
  basisPoints: number[];
  dates: Set<string>;
}

const abs = (s: string) => s.replace(/^-/, '');

function collect(results: readonly ToolResult[]): Allowed {
  const allowed: Allowed = { exact: new Set(), money: [], basisPoints: [], dates: new Set() };
  const addText = (text: string) => {
    for (const m of text.matchAll(DATE_ISO)) allowed.dates.add(`${m[1]}-${m[2]}-${m[3]}`);
    for (const m of text.matchAll(DATE_DMY)) allowed.dates.add(`${m[3]}-${pad(m[2]!)}-${pad(m[1]!)}`);
    for (const m of text.replace(DATE_ISO, ' ').replace(DATE_DMY, ' ').matchAll(/\d+(?:[.,]\d+)*/g)) {
      for (const r of readings(m[0])) allowed.exact.add(r.value);
      // Số tiền viết trong câu mô tả ("Còn phải thu 1.200.000 đồng") cũng được đọc thành tỷ/triệu.
      const plain = m[0].replace(/\./g, '');
      if (/^\d+$/.test(plain)) allowed.money.push(BigInt(plain));
    }
  };
  for (const r of results) {
    for (const v of Object.values(r.tongHop)) allowed.exact.add(String(Math.abs(v)));
    for (const row of r.dong) {
      for (const c of r.cot) {
        const v = row[c.khoa];
        if (v === null || v === undefined) continue;
        if (c.kieu === 'TIEN') {
          allowed.exact.add(abs(String(v)));
          allowed.money.push(BigInt(abs(String(v))));
        } else if (c.kieu === 'PHAN_VAN') {
          allowed.basisPoints.push(Math.abs(Number(v)));
          allowed.exact.add(String(Math.abs(Number(v))));
        } else if (c.kieu === 'SO') {
          allowed.exact.add(abs(String(v)));
        } else if (c.kieu === 'NGAY') {
          allowed.dates.add(String(v));
        } else {
          addText(String(v));
        }
      }
    }
    addText(r.tieuDe);
  }
  return allowed;
}

function tokenOk(token: string, unit: string | undefined, allowed: Allowed): boolean {
  const options = readings(token);
  if (!unit) return options.some((o) => allowed.exact.has(o.value));
  const u = unit.toLowerCase();
  if (u === '%') {
    return options.some((o) => o.decimals <= 2 && allowed.basisPoints.some((bp) => scaled((bp / 100).toFixed(2), o.decimals) === scaled(o.value, o.decimals)));
  }
  const factor = u === 'triệu' ? 1_000_000n : 1_000_000_000n;
  return options.some(
    (o) =>
      o.decimals <= 2 &&
      allowed.money.some((m) => {
        // m / factor làm tròn nửa lên tới o.decimals chữ số.
        const p = 10n ** BigInt(o.decimals);
        const rounded = (m * p * 2n + factor) / (factor * 2n);
        return rounded === scaled(o.value, o.decimals);
      }),
  );
}

/** Kiểm mọi con số trong `answer` với kết quả công cụ. */
export function checkNumbers(answer: string, results: readonly ToolResult[]): NumberCheck {
  const allowed = collect(results);
  const bad: string[] = [];
  let count = 0;
  let rest = answer;
  for (const m of answer.matchAll(DATE_DMY)) {
    count++;
    const iso = `${m[3]}-${pad(m[2]!)}-${pad(m[1]!)}`;
    if (!allowed.dates.has(iso)) bad.push(m[0]);
  }
  for (const m of answer.matchAll(DATE_ISO)) {
    count++;
    if (!allowed.dates.has(m[0])) bad.push(m[0]);
  }
  rest = rest.replace(DATE_DMY, ' ').replace(DATE_ISO, ' ');
  for (const m of rest.matchAll(NUMBER)) {
    count++;
    const token = m[0].replace(/\s*(tỷ|tỉ|triệu|%)$/iu, '');
    if (!tokenOk(token, m[1]?.replace('tỉ', 'tỷ'), allowed)) bad.push(m[0]);
  }
  return { hopLe: bad.length === 0, soKhongCoNguon: bad, soDaKiem: count };
}
