// M13-6 (docs/49 mục 3.3, 4.7): hàm thuần của máy thuê — số lượng tính tiền theo chấm công đã duyệt (áp mức tối thiểu của hợp đồng
// thuê), máy thuê nằm không (số ngày làm việc liên tiếp không có giờ chạy đã duyệt), tiền thuê ước tính của những ngày không chạy.
// Số lượng là số nguyên nhân 10.000 (4 chữ số lẻ). Tiền: số nguyên đồng, làm tròn MỘT lần cho cả kết quả bằng roundMoney (nửa lên —
// quy tắc mặc định của module tiền; hợp đồng thuê máy không có quy tắc làm tròn riêng).
import { lineAmount, roundMoney, type Money } from '../money/money.js';

const SCALE = 10_000n;
const DAY_MS = 86_400_000;

export type RentalUnit = 'GIO' | 'CA' | 'NGAY' | 'THANG';
export type MinimumPer = 'NGAY' | 'THANG';

export const RENTAL_UNIT_LABELS: Record<RentalUnit, string> = { GIO: 'giờ', CA: 'ca', NGAY: 'ngày', THANG: 'tháng' };

export const dayNumber = (d: Date) => Math.floor(d.getTime() / DAY_MS);
export const dateOfDay = (n: number) => new Date(n * DAY_MS);
const monthKey = (n: number) => dateOfDay(n).toISOString().slice(0, 7);
const daysInMonth = (n: number) => {
  const d = dateOfDay(n);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
};
/** Ngày làm việc: thứ Hai đến thứ Bảy (Chủ nhật nghỉ) — mặc định do phiên tự động chọn, chưa đọc lịch làm việc của dự án. */
export const isWorkingDay = (n: number) => dateOfDay(n).getUTCDay() !== 0;

export interface DayUsage {
  /** Tổng phút chạy đã duyệt trong ngày. */
  minutes: number;
  /** Số ca có giờ chạy đã duyệt trong ngày. */
  shifts: number;
}

export interface RentalTerms {
  unit: RentalUnit;
  unitPrice: Money | null;
  /** Mức tối thiểu theo hợp đồng: `quantity` đơn vị tính trên mỗi `per` (ví dụ 8 giờ/ngày, 26 ngày/tháng). */
  minimum: { quantity: bigint; per: MinimumPer } | null;
  receivedDate: Date;
  /** Ngày trả thực tế (null = chưa trả). */
  returnedDate: Date | null;
}

export interface RentalValue {
  tuNgay: Date | null;
  denNgay: Date | null;
  /** Số lượng theo chấm công (chưa áp tối thiểu). */
  soLuongThucTe: bigint;
  /** Số lượng tính tiền (đã áp tối thiểu). */
  soLuongTinhTien: bigint;
  /** Giá trị theo chấm công = số lượng tính tiền × đơn giá (null khi chưa có đơn giá). */
  giaTri: Money | null;
  dienGiai: string[];
}

/**
 * Giá trị thuê máy theo chấm công trong kỳ [from, to] (cắt theo ngày nhận và ngày trả). GIO: giờ chạy đã duyệt; CA: số ca có giờ chạy;
 * NGAY: số ngày có giờ chạy; THANG: số ngày thuê trong tháng ÷ số ngày của tháng. Mức tối thiểu áp cho từng ngày (theo NGAY) hoặc
 * từng tháng trọn trong kỳ và trong thời gian thuê (theo THANG); tháng lẻ ở đầu, cuối kỳ không áp tối thiểu.
 */
export function rentalValue(terms: RentalTerms, from: Date, to: Date, usage: ReadonlyMap<number, DayUsage>): RentalValue {
  const start = Math.max(dayNumber(from), dayNumber(terms.receivedDate));
  const end = Math.min(dayNumber(to), terms.returnedDate ? dayNumber(terms.returnedDate) : dayNumber(to));
  if (start > end) return { tuNgay: null, denNgay: null, soLuongThucTe: 0n, soLuongTinhTien: 0n, giaTri: terms.unitPrice === null ? null : 0n, dienGiai: ['Kỳ đối chiếu nằm ngoài thời gian thuê.'] };
  const days: number[] = [];
  for (let n = start; n <= end; n++) days.push(n);
  const notes: string[] = [];
  const perDay = (n: number): bigint => {
    const u = usage.get(n) ?? { minutes: 0, shifts: 0 };
    if (terms.unit === 'GIO') return (BigInt(u.minutes) * SCALE + 30n) / 60n;
    if (terms.unit === 'CA') return BigInt(u.shifts) * SCALE;
    if (terms.unit === 'NGAY') return u.minutes > 0 || u.shifts > 0 ? SCALE : 0n;
    return 0n; // THANG: tính riêng bên dưới
  };
  let actual = 0n;
  let billed = 0n;
  if (terms.unit === 'THANG') {
    const months = new Map<string, number[]>();
    days.forEach((n) => months.set(monthKey(n), [...(months.get(monthKey(n)) ?? []), n]));
    for (const [key, list] of months) {
      const part = roundQuantity(BigInt(list.length) * SCALE, BigInt(daysInMonth(list[0])));
      actual += part;
      notes.push(`Tháng ${key.split('-').reverse().join('/')}: ${list.length}/${daysInMonth(list[0])} ngày.`);
    }
    billed = actual;
  } else {
    const minimum = terms.minimum && !(terms.unit === 'NGAY' && terms.minimum.per === 'NGAY') ? terms.minimum : null;
    if (minimum?.per === 'NGAY') {
      let raised = 0;
      for (const n of days) {
        const q = perDay(n);
        actual += q;
        billed += q < minimum.quantity ? minimum.quantity : q;
        if (q < minimum.quantity) raised += 1;
      }
      if (raised) notes.push(`Áp mức tối thiểu ${qty(minimum.quantity)} ${RENTAL_UNIT_LABELS[terms.unit]}/ngày cho ${raised} ngày.`);
    } else {
      const months = new Map<string, number[]>();
      days.forEach((n) => months.set(monthKey(n), [...(months.get(monthKey(n)) ?? []), n]));
      for (const [key, list] of months) {
        const sum = list.reduce((a, n) => a + perDay(n), 0n);
        actual += sum;
        const whole = list.length === daysInMonth(list[0]);
        if (minimum && whole && sum < minimum.quantity) {
          billed += minimum.quantity;
          notes.push(`Tháng ${key.split('-').reverse().join('/')}: theo chấm công ${qty(sum)} ${RENTAL_UNIT_LABELS[terms.unit]}, áp mức tối thiểu ${qty(minimum.quantity)}.`);
        } else billed += sum;
        if (minimum && !whole) notes.push(`Tháng ${key.split('-').reverse().join('/')} không trọn trong kỳ nên không áp mức tối thiểu.`);
      }
    }
  }
  return {
    tuNgay: dateOfDay(start),
    denNgay: dateOfDay(end),
    soLuongThucTe: actual,
    soLuongTinhTien: billed,
    giaTri: terms.unitPrice === null ? null : lineAmount(billed, terms.unitPrice),
    dienGiai: notes,
  };
}

function roundQuantity(numerator: bigint, denominator: bigint): bigint {
  return (numerator * 2n + denominator) / (2n * denominator);
}

const qty = (scaled: bigint) => {
  const whole = scaled / SCALE;
  const frac = (scaled % SCALE).toString().padStart(4, '0').replace(/0+$/, '');
  return frac ? `${whole},${frac}` : String(whole);
};

/** Lệch giữa số tiền hóa đơn (trước thuế) và giá trị theo chấm công: cảnh báo, không chặn. */
export function invoiceMismatch(invoiceAmount: Money, expected: Money | null): string | null {
  if (expected === null) return 'Hợp đồng thuê máy chưa có đơn giá nên chưa đối chiếu được số tiền hóa đơn.';
  if (invoiceAmount === expected) return null;
  const diff = invoiceAmount - expected;
  return `Số tiền hóa đơn trước thuế ${money(invoiceAmount)} đồng ${diff > 0n ? 'cao hơn' : 'thấp hơn'} giá trị theo chấm công ${money(expected)} đồng (lệch ${money(diff < 0n ? -diff : diff)} đồng). Chỉ cảnh báo, không chặn.`;
}

const money = (v: bigint) => v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export interface IdleResult {
  /** Số ngày làm việc liên tiếp không có giờ chạy đã duyệt, tính lùi từ hôm qua. */
  soNgay: number;
  tuNgay: Date | null;
}

/**
 * Máy thuê nằm không: đếm lùi từ hôm qua (hôm nay có thể chưa duyệt thẻ) các ngày làm việc liên tiếp không có giờ chạy đã duyệt, dừng
 * khi gặp ngày có giờ chạy hoặc trước ngày nhận máy. Chủ nhật bỏ qua (không đếm, không cắt chuỗi).
 */
export function idleWorkingDays(receivedDate: Date, at: Date, runDays: ReadonlySet<number>): IdleResult {
  const first = dayNumber(receivedDate);
  let count = 0;
  let earliest: number | null = null;
  for (let n = dayNumber(at) - 1; n >= first; n--) {
    if (runDays.has(n)) break;
    if (!isWorkingDay(n)) continue;
    count += 1;
    earliest = n;
  }
  return { soNgay: count, tuNgay: earliest === null ? null : dateOfDay(earliest) };
}

/** Tiền thuê ước tính đã trả cho những ngày không chạy: chỉ đơn vị NGAY (đơn giá × số ngày), THANG (đơn giá ÷ 30 × số ngày). */
export function idleCost(unit: RentalUnit, unitPrice: Money | null, days: number): Money | null {
  if (unitPrice === null) return null;
  if (unit === 'NGAY') return unitPrice * BigInt(days);
  if (unit === 'THANG') return roundMoney(unitPrice * BigInt(days), 30n);
  return null;
}
