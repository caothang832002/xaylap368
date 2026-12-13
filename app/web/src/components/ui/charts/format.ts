// GD-6 (docs/60 mục 15): định dạng số nguyên đồng cho trục biểu đồ (rút gọn tỷ/triệu/nghìn) và gợi ý (đủ số đồng),
// tính tỷ trọng bằng số nguyên (BigInt), chia vạch trục đẹp và ánh xạ màu biểu đồ sang biến chủ đề.
import { formatMoney } from '../../../format';

export type ChartValue = string | number | bigint;
export type ChartValueFormat = 'money' | 'count' | 'percent';
export type ChartColor = 'chinh' | 'dat' | 'cho' | 'loi' | 'nhap' | 'tin' | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const CHART_PALETTE_SIZE = 8;

const THOUSAND = 1_000n;
const MILLION = 1_000_000n;
const BILLION = 1_000_000_000n;

/** Chuyển giá trị đầu vào về số nguyên BigInt (đồng hoặc đếm). Chuỗi không hợp lệ trả 0n. */
export function toBigIntValue(value: ChartValue | null | undefined): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0n;
    return BigInt(Math.trunc(value));
  }
  const trimmed = value.trim();
  if (/^-?\d+$/.test(trimmed)) return BigInt(trimmed);
  if (/^-?\d+\.\d+$/.test(trimmed)) return BigInt(trimmed.split('.')[0]);
  return 0n;
}

/** Chuyển về số để tính tỷ lệ hình học SVG (KHÔNG dùng để hiển thị tiền). */
export function toChartNumber(value: ChartValue | null | undefined): number {
  const big = toBigIntValue(value);
  return Number(big);
}

function formatScaledUnit(sign: string, abs: bigint, divisor: bigint, unit: string): string {
  // Làm tròn HALF_UP đến 2 chữ số thập phân bằng số nguyên BigInt.
  const scaled = (abs * 100n + divisor / 2n) / divisor;
  const whole = scaled / 100n;
  const frac = Number(scaled % 100n);
  const wholeText = formatMoney(whole);
  if (frac === 0) return `${sign}${wholeText} ${unit}`;
  const fracText = String(frac).padStart(2, '0').replace(/0+$/, '');
  return `${sign}${wholeText},${fracText} ${unit}`;
}

/**
 * Rút gọn tiền đồng cho trục biểu đồ (docs/60 mục 15): "tỷ", "triệu", "nghìn", "đ".
 * Dùng hoàn toàn số nguyên BigInt, không qua số thực.
 */
export function formatCompactMoney(value: ChartValue): string {
  const amount = toBigIntValue(value);
  if (amount === 0n) return '0 đ';
  const sign = amount < 0n ? '-' : '';
  const abs = amount < 0n ? -amount : amount;
  if (abs >= BILLION) return formatScaledUnit(sign, abs, BILLION, 'tỷ');
  if (abs >= MILLION) {
    if ((abs * 100n + MILLION / 2n) / MILLION >= 100_000n) {
      return formatScaledUnit(sign, abs, BILLION, 'tỷ');
    }
    return formatScaledUnit(sign, abs, MILLION, 'triệu');
  }
  if (abs >= THOUSAND) {
    if ((abs * 100n + THOUSAND / 2n) / THOUSAND >= 100_000n) {
      return formatScaledUnit(sign, abs, MILLION, 'triệu');
    }
    return formatScaledUnit(sign, abs, THOUSAND, 'nghìn');
  }
  return `${sign}${formatMoney(abs)} đ`;
}

/** Định dạng đủ số tiền đồng khi rê chuột / bảng số thay thế: "1.234.567.890 đ". */
export function formatFullMoney(value: ChartValue): string {
  return `${formatMoney(toBigIntValue(value))} đ`;
}

/** Định dạng giá trị biểu đồ theo kiểu (tiền đồng, số đếm, phần trăm) ở dạng rút gọn (trục) hoặc đầy đủ (gợi ý/bảng). */
export function formatChartValue(value: ChartValue, format: ChartValueFormat, compact = false, unit?: string): string {
  if (format === 'money') {
    return compact ? formatCompactMoney(value) : formatFullMoney(value);
  }
  const intVal = toBigIntValue(value);
  if (format === 'percent') {
    return `${formatMoney(intVal)}%`;
  }
  const base = formatMoney(intVal);
  return unit ? `${base} ${unit}` : base;
}

/** Tính tỷ trọng phần trăm (1 chữ số thập phân, bỏ ,0) bằng số nguyên BigInt. */
export function formatPercentShare(part: bigint, total: bigint): string {
  if (total <= 0n || part <= 0n) return '0%';
  const scaled = (part * 1000n + total / 2n) / total;
  const whole = scaled / 10n;
  const frac = Number(scaled % 10n);
  return frac === 0 ? `${whole}%` : `${whole},${frac}%`;
}

/**
 * Chia vạch trục đẹp từ 0 đến trần >= maxValue (bước nguyên 1 / 2 / 2,5 / 5 × 10^k).
 * Đảm bảo trục tiền đồng và số đếm không có vạch lẻ thập phân.
 */
export function niceAxisScale(maxValue: number, tickCount = 4): { max: number; ticks: number[] } {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return { max: 1, ticks: [0] };
  }
  const count = Math.max(2, tickCount);
  const rawStep = maxValue / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  let niceFactor: number;
  if (normalized <= 1) niceFactor = 1;
  else if (normalized <= 2) niceFactor = 2;
  else if (normalized <= 2.5 && magnitude >= 10) niceFactor = 2.5;
  else if (normalized <= 5) niceFactor = 5;
  else niceFactor = 10;

  const step = Math.max(1, Math.round(niceFactor * magnitude));
  const steps = Math.max(1, Math.ceil(maxValue / step));
  const ticks: number[] = [];
  for (let i = 0; i <= steps; i++) {
    ticks.push(i * step);
  }
  return { max: steps * step, ticks };
}

/** Ánh xạ tên màu ngữ nghĩa hoặc chỉ số màu (0..7) sang biến CSS trong theme.css. */
export function chartColorVar(color: ChartColor | undefined, index: number): string {
  if (color === 'chinh') return 'var(--mau-chinh)';
  if (color === 'dat') return 'var(--dat)';
  if (color === 'cho') return 'var(--bd-cho, var(--cho))';
  if (color === 'loi') return 'var(--loi)';
  if (color === 'nhap') return 'var(--nhap)';
  if (color === 'tin') return 'var(--tin)';
  if (typeof color === 'number') {
    const idx = ((Math.trunc(color) % CHART_PALETTE_SIZE) + CHART_PALETTE_SIZE) % CHART_PALETTE_SIZE;
    return `var(--bd-mau-${idx})`;
  }
  const idx = ((index % CHART_PALETTE_SIZE) + CHART_PALETTE_SIZE) % CHART_PALETTE_SIZE;
  return `var(--bd-mau-${idx})`;
}

/** Rút gọn nhãn trục dài tránh chồng chữ trong SVG, giữ đủ chữ trong gợi ý và bảng số. */
export function truncateChartLabel(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}
