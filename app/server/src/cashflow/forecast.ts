// M5-3 (docs/44 mục 5): dự báo dòng tiền từ HẠN THANH TOÁN của các khoản còn phải thu, phải trả — hàm thuần.
// Chia theo tuần (7 ngày) từ ngày xem, mặc định 90 ngày. Khoản đã quá hạn, khoản đến hạn sau kỳ dự báo và khoản chưa có hạn
// (kỳ chưa gửi hồ sơ) để riêng, không tự đoán ngày tiền về. Tiền là số nguyên đồng.
import { daysBetween } from '../reminders/reminders.js';

export const DEFAULT_FORECAST_DAYS = 90;
export const FORECAST_BUCKET_DAYS = 7;

export interface ForecastInput {
  loai: 'THU' | 'CHI';
  hanThanhToan: Date | null;
  soTien: bigint;
}

export interface ForecastBucket {
  tuNgay: Date;
  denNgay: Date;
  thu: bigint;
  chi: bigint;
  /** thu − chi của khoảng này. */
  rong: bigint;
  /** Cộng dồn thu − chi từ ngày xem (chưa tính khoản quá hạn). */
  luyKe: bigint;
}

const DAY_MS = 86_400_000;
const pair = () => ({ thu: 0n, chi: 0n });

export function forecast(items: readonly ForecastInput[], from: Date, days = DEFAULT_FORECAST_DAYS, bucketDays = FORECAST_BUCKET_DAYS) {
  const count = Math.ceil(days / bucketDays);
  const buckets: ForecastBucket[] = Array.from({ length: count }, (_, i) => ({
    tuNgay: new Date(from.getTime() + i * bucketDays * DAY_MS),
    denNgay: new Date(from.getTime() + (Math.min((i + 1) * bucketDays, days) - 1) * DAY_MS),
    thu: 0n, chi: 0n, rong: 0n, luyKe: 0n,
  }));
  const overdue = pair();
  const later = pair();
  const undated = pair();
  for (const item of items) {
    if (item.soTien <= 0n) continue;
    const key = item.loai === 'THU' ? 'thu' : 'chi';
    if (!item.hanThanhToan) {
      undated[key] += item.soTien;
      continue;
    }
    const offset = daysBetween(from, item.hanThanhToan);
    if (offset < 0) overdue[key] += item.soTien;
    else if (offset >= days) later[key] += item.soTien;
    else buckets[Math.floor(offset / bucketDays)][key] += item.soTien;
  }
  let running = 0n;
  for (const b of buckets) {
    b.rong = b.thu - b.chi;
    running += b.rong;
    b.luyKe = running;
  }
  const total = buckets.reduce((sum, b) => ({ thu: sum.thu + b.thu, chi: sum.chi + b.chi }), pair());
  return { tuNgay: from, soNgay: days, quaHan: overdue, khoang: buckets, trongKy: { ...total, rong: total.thu - total.chi }, sauKy: later, chuaCoHan: undated };
}
