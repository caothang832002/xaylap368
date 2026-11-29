// TQ-3 (docs/58 mục D.2): hàm thuần của tổng quan bổ sung. Không đọc cơ sở dữ liệu.
// Tiền là số nguyên đồng (bigint). Tỷ lệ đề nghị / sản lượng là số nguyên phần vạn, làm tròn một lần qua roundMoney
// (nửa lên đến 1 — cùng hàm làm tròn của module tiền; đây là tỷ lệ hiển thị, không phải số tiền trả ra).
import type { AttentionFlag, OverviewConfig } from './overview-config.js';
import { ATTENTION_FLAGS } from './overview-config.js';
import { roundMoney, type Money } from '../money/money.js';

export const DIARY_CELL_STATUSES = ['DA_XAC_NHAN', 'CHO_XAC_NHAN', 'NHAP', 'KHONG_CO', 'NGAY_NGHI'] as const;
export type DiaryCellStatus = (typeof DIARY_CELL_STATUSES)[number];

export const NO_OUTPUT_LABEL = 'chưa có sản lượng';
export const RATIO_MEANING = 'dưới 100% là còn khối lượng đã nghiệm thu chưa đề nghị thanh toán';

const DAY_MS = 86_400_000;

/** Ưu tiên ô nhật ký trong một ngày: đã xác nhận, rồi chờ xác nhận, rồi nháp (kể cả từ chối). Không có bản gốc thì không có. */
const DIARY_RANK: Record<string, number> = { DA_XAC_NHAN: 3, CHO_XAC_NHAN: 2, NHAP: 1, TU_CHOI: 1 };

/**
 * Trạng thái một ô lưới. `ngayNghi` do lịch làm việc của dự án hoặc lệnh dừng toàn dự án quyết định trước.
 * `trangThaiGoc` chỉ gồm nhật ký gốc (bản đính chính không tính thêm).
 */
export function diaryCellStatus(input: { ngayNghi: boolean; trangThaiGoc: readonly string[] }): DiaryCellStatus {
  if (input.ngayNghi) return 'NGAY_NGHI';
  let best = 0;
  for (const status of input.trangThaiGoc) best = Math.max(best, DIARY_RANK[status] ?? 0);
  if (best >= 3) return 'DA_XAC_NHAN';
  if (best === 2) return 'CHO_XAC_NHAN';
  if (best === 1) return 'NHAP';
  return 'KHONG_CO';
}

/**
 * Chuỗi ngày làm việc KHONG_CO dài nhất. Ngày nghỉ không cắt chuỗi và không đếm. Cảnh báo khi chuỗi bất kỳ đạt ngưỡng
 * (ngày sau đó có nhật ký không xóa cảnh báo của chuỗi trước).
 */
export function missingDiaryStreak(cells: readonly DiaryCellStatus[], threshold: number): { daiNhat: number; canhBao: boolean } {
  let current = 0;
  let daiNhat = 0;
  for (const cell of cells) {
    if (cell === 'NGAY_NGHI') continue;
    if (cell === 'KHONG_CO') {
      current += 1;
      if (current > daiNhat) daiNhat = current;
    } else current = 0;
  }
  return { daiNhat, canhBao: daiNhat >= threshold };
}

/**
 * Điểm chú ý = tổng trọng số của các cờ đang bật VÀ nằm trong tập phân hệ đang dùng. Cờ bật nhưng phân hệ không có
 * (hoặc người xem không được tính cờ đó) thì bỏ, không cộng.
 */
export function attentionScore(flags: Partial<Record<AttentionFlag, boolean>>, weights: OverviewConfig['chuY'], available: readonly AttentionFlag[]): { diem: number; co: AttentionFlag[] } {
  const allow = new Set(available);
  const co: AttentionFlag[] = [];
  let diem = 0;
  for (const flag of ATTENTION_FLAGS) {
    if (!allow.has(flag) || !flags[flag]) continue;
    co.push(flag);
    diem += weights[flag];
  }
  return { diem, co };
}

/** Tỷ lệ phần vạn = tử / mẫu. Mẫu bằng 0 thì không có tỷ lệ. */
export function requestToOutputRatio(tuSo: Money, mauSo: Money): { tyLePhanVan: number | null; nhan: string | null } {
  if (mauSo === 0n) return { tyLePhanVan: null, nhan: NO_OUTPUT_LABEL };
  return { tyLePhanVan: Number(roundMoney(tuSo * 10_000n, mauSo)), nhan: null };
}

export function rankByAmount<T extends { ma: string }>(rows: readonly T[], amount: (row: T) => Money | null, limit: number): T[] {
  return [...rows]
    .filter((row) => amount(row) !== null)
    .sort((a, b) => {
      const av = amount(a)!;
      const bv = amount(b)!;
      if (av !== bv) return av > bv ? -1 : 1;
      return a.ma.localeCompare(b.ma);
    })
    .slice(0, limit);
}

export interface CashMonth {
  thang: string;
  thu: Money;
  chi: Money;
  thuan: Money;
  luyKe: Money;
}

/** Ghép các tháng theo thứ tự; tháng không có phát sinh thì thu và chi bằng 0. Lũy kế chạy tiếp từ `opening`. */
export function buildCashSeries(months: readonly string[], byMonth: ReadonlyMap<string, { thu: Money; chi: Money }>, opening: Money = 0n): CashMonth[] {
  let luyKe = opening;
  return months.map((thang) => {
    const cell = byMonth.get(thang) ?? { thu: 0n, chi: 0n };
    const thuan = cell.thu - cell.chi;
    luyKe += thuan;
    return { thang, thu: cell.thu, chi: cell.chi, thuan, luyKe };
  });
}

/** `count` tháng lịch, tháng đầu lệch `fromOffset` so với tháng của `anchor` (0 = chính tháng đó). */
export function monthRange(anchor: Date, fromOffset: number, count: number): string[] {
  const first = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + fromOffset, 1));
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1)).toISOString().slice(0, 7));
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function monthKeyOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** Ngày dương lịch UTC (bỏ giờ) — lệnh dừng lưu cả giờ. */
export function utcDay(date: Date): Date {
  return new Date(`${date.toISOString().slice(0, 10)}T00:00:00.000Z`);
}

/**
 * Lệnh dừng toàn dự án phủ một ngày khi đã ban hành trong ngày đó hoặc trước, và chưa cho thi công lại vào chính ngày đó
 * (ngày cho thi công lại là ngày làm việc trở lại).
 */
export function fullStopCovers(stops: readonly { issuedAt: Date; resumedAt: Date | null }[], day: Date): boolean {
  return stops.some((stop) => utcDay(stop.issuedAt).getTime() <= day.getTime() && (stop.resumedAt === null || utcDay(stop.resumedAt).getTime() > day.getTime()));
}
