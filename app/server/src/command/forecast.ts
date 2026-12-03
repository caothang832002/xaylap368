// M22-2 (docs/55 mục 4.2; kiểm thử M22 số 3, 4): dự báo tiến độ và chi phí THEO QUY TẮC GHI RÕ (hàm thuần, không học máy).
// Đây là "dự báo tham khảo, tính theo quy tắc": màn hình hiện đầu vào, không viết lời kết luận.
//
// Dự báo tiến độ (mỗi công việc theo khối lượng của M12, mỗi việc tóm tắt, mỗi mốc hợp đồng M11):
// - khối lượng còn lại = khối lượng kế hoạch − khối lượng nhật ký ĐÃ XÁC NHẬN (theo dòng khối lượng của công việc M12);
// - năng suất gần đây = khối lượng đã xác nhận trong N ngày làm việc gần nhất (tính cả hôm nay; N cấu hình
//   `troLyAi.nguongDuBao.soNgayNangSuat`, mặc định 14; lịch làm việc M12) ÷ số NGÀY CÓ HOẠT ĐỘNG trong khoảng đó;
// - ngày làm việc cần thêm = khối lượng còn lại ÷ năng suất gần đây, làm tròn LÊN; ngày kết thúc dự báo = hôm nay dời đi chừng ấy
//   ngày làm việc (cùng cách dời của M12 `forecastEnd`); việc tóm tắt và mốc hợp đồng lấy ngày muộn nhất của các việc con / việc gắn mốc;
// - trễ = số ngày làm việc sau ngày kết thúc kế hoạch (baseline đang so) đến ngày dự báo; trễ ≥ 1 → VANG; trễ quá ngưỡng
//   (`treDoNgayLamViec`, mặc định 10) hoặc sau ngày HIỆN HÀNH của mốc hợp đồng (hàm M11) → DO;
// - không có hoạt động trong N ngày mà còn khối lượng → "không dự báo được — chưa có năng suất gần đây" (vẫn hiện; VANG nếu đã quá
//   ngày bắt đầu kế hoạch).
// Công việc nhập % tay không có khối lượng nên không dự báo theo năng suất (luồng A quyết, ghi trong kết quả).
//
// Dự báo chi phí (mỗi ô hạng mục × khoản mục của M12, chỉ người có CHI_PHI_XEM):
// - dự báo theo M12 = thực tế + cam kết (dùng nguyên số của báo cáo M12, đã che phần thầu phụ);
// - dự báo theo đơn giá thực tế (hạng mục có giá thành ngày M21) = thực tế đến nay + Σ theo dòng BOQ của ô (khối lượng còn lại ×
//   tiền trực tiếp 30 ngày gần nhất của khoản mục ÷ khối lượng 30 ngày gần nhất); cộng phân số rồi làm tròn MỘT lần mỗi ô đến đồng
//   (nửa lên — module tiền);
// - lấy số LỚN HƠN của hai dự báo so với dự toán đã duyệt: vượt đến 5% → VANG, trên 5% (cấu hình `vuotDoPhanVan`) → DO.
// Không có quy tắc pháp lý nào của M22 ở CHAN (docs/55 mục 4.10).
import { roundMoney, type Money } from '../money/money.js';
import { isWorkday, shiftWorkdays, workdaysBetween, type WorkCalendar } from '../schedule/schedule-calc.js';

export const FORECAST_LABEL = 'Dự báo tham khảo, tính theo quy tắc';
export const SCHEDULE_FORECAST_RULE =
  'Khối lượng còn lại (kế hoạch − nhật ký đã xác nhận) ÷ năng suất gần đây (khối lượng đã xác nhận trong N ngày làm việc gần nhất ÷ số ngày có hoạt động), làm tròn lên thành số ngày làm việc, cộng vào hôm nay theo lịch làm việc M12. Khác "dự kiến kết thúc" của M12 (tuyến tính theo % thực tế).';
export const COST_FORECAST_RULE =
  'Lấy số lớn hơn của: (1) dự báo cuối theo M12 = thực tế + cam kết; (2) dự báo theo đơn giá thực tế = thực tế + khối lượng còn lại × đơn giá trực tiếp thực tế (nhân công, máy, vật tư phần tự làm) của 30 ngày gần nhất. So với dự toán đã duyệt.';

const DAY_MS = 86_400_000;
export type ForecastLevel = 'VANG' | 'DO' | null;

export interface DatedQuantity {
  date: Date;
  /** Khối lượng × 10.000 (bigint). */
  quantity: bigint;
}

export interface RecentProductivity {
  /** Ngày đầu của khoảng N ngày làm việc gần nhất (tính cả hôm nay). */
  tuNgay: Date;
  /** Σ khối lượng đã xác nhận trong khoảng. */
  khoiLuong: bigint;
  /** Số ngày có hoạt động (ngày có khối lượng > 0) trong khoảng. */
  soNgayHoatDong: number;
}

/** Ngày đầu của khoảng `n` ngày làm việc gần nhất kết thúc ở `at` (tính cả `at` nếu là ngày làm việc). */
export function windowStart(calendar: WorkCalendar, at: Date, n: number): Date {
  const back = isWorkday(calendar, at) ? n - 1 : n;
  return back <= 0 ? at : shiftWorkdays(calendar, at, -back);
}

/** Năng suất gần đây: khối lượng và số ngày có hoạt động trong N ngày làm việc gần nhất (ngày nghỉ có nhật ký vẫn tính hoạt động). */
export function recentProductivity(calendar: WorkCalendar, entries: readonly DatedQuantity[], at: Date, n: number): RecentProductivity {
  const from = windowStart(calendar, at, n);
  const days = new Map<number, bigint>();
  for (const e of entries) {
    const t = e.date.getTime();
    if (t < from.getTime() || t > at.getTime()) continue;
    days.set(t, (days.get(t) ?? 0n) + e.quantity);
  }
  let total = 0n;
  let active = 0;
  for (const q of days.values()) {
    total += q;
    if (q > 0n) active += 1;
  }
  return { tuNgay: from, khoiLuong: total > 0n ? total : 0n, soNgayHoatDong: total > 0n ? active : 0 };
}

/** Số ngày làm việc d với `planned` < d ≤ `forecast` (0 nếu dự báo không sau kế hoạch). */
export function lateWorkdays(calendar: WorkCalendar, planned: Date, forecast: Date): number {
  if (forecast.getTime() <= planned.getTime()) return 0;
  return workdaysBetween(calendar, new Date(planned.getTime() + DAY_MS), forecast);
}

export type ScheduleForecastStatus = 'DU_BAO' | 'XONG' | 'KHONG_DU_BAO' | 'KHONG_THEO_KHOI_LUONG';

export interface LeafForecastInput {
  /** Ngày bắt đầu, kết thúc kế hoạch đang so (baseline được chọn, hoặc kế hoạch hiện tại). */
  start: Date;
  end: Date;
  planned: bigint;
  done: bigint;
  /** Các lần ghi nhận khối lượng nhật ký đã xác nhận của công việc (đến ngày xem). */
  entries: readonly DatedQuantity[];
}

export interface LeafForecast {
  trangThai: ScheduleForecastStatus;
  conLai: bigint;
  nangSuat: RecentProductivity;
  /** Ngày làm việc cần thêm (làm tròn lên). */
  soNgayCanThem: number | null;
  ngayDuBao: Date | null;
}

/** Dự báo một công việc theo khối lượng (chưa so ngưỡng). */
export function forecastLeaf(calendar: WorkCalendar, input: LeafForecastInput, at: Date, n: number): LeafForecast {
  const conLai = input.planned > input.done ? input.planned - input.done : 0n;
  const nangSuat = recentProductivity(calendar, input.entries, at, n);
  if (input.planned <= 0n) return { trangThai: 'KHONG_THEO_KHOI_LUONG', conLai: 0n, nangSuat, soNgayCanThem: null, ngayDuBao: null };
  if (conLai === 0n) return { trangThai: 'XONG', conLai, nangSuat, soNgayCanThem: 0, ngayDuBao: null };
  if (nangSuat.soNgayHoatDong === 0) return { trangThai: 'KHONG_DU_BAO', conLai, nangSuat, soNgayCanThem: null, ngayDuBao: null };
  // ceil(conLai ÷ (khoiLuong ÷ soNgay)) = ceil(conLai × soNgay ÷ khoiLuong) — tính nguyên, không qua số thực.
  const num = conLai * BigInt(nangSuat.soNgayHoatDong);
  const days = Number((num + nangSuat.khoiLuong - 1n) / nangSuat.khoiLuong);
  return { trangThai: 'DU_BAO', conLai, nangSuat, soNgayCanThem: days, ngayDuBao: shiftWorkdays(calendar, at, days) };
}

export interface ForecastJudgement {
  treNgayLamViec: number;
  treMocHopDong: boolean;
  muc: ForecastLevel;
}

/**
 * Mức của một dự báo tiến độ. `milestoneDate`: ngày hiện hành của mốc hợp đồng (null nếu không gắn mốc hoặc mốc đã đạt).
 * Không dự báo được: VANG nếu đã quá ngày bắt đầu kế hoạch.
 */
export function judgeSchedule(
  calendar: WorkCalendar,
  f: { trangThai: ScheduleForecastStatus; ngayDuBao: Date | null },
  plan: { start: Date; end: Date },
  milestoneDate: Date | null,
  at: Date,
  redDays: number,
): ForecastJudgement {
  if (f.trangThai === 'KHONG_DU_BAO') return { treNgayLamViec: 0, treMocHopDong: false, muc: at.getTime() > plan.start.getTime() ? 'VANG' : null };
  if (f.trangThai !== 'DU_BAO' || !f.ngayDuBao) return { treNgayLamViec: 0, treMocHopDong: false, muc: null };
  const tre = lateWorkdays(calendar, plan.end, f.ngayDuBao);
  const treMoc = milestoneDate !== null && f.ngayDuBao.getTime() > milestoneDate.getTime();
  const muc: ForecastLevel = treMoc || tre > redDays ? 'DO' : tre >= 1 ? 'VANG' : null;
  return { treNgayLamViec: tre, treMocHopDong: treMoc, muc };
}

/** Gộp dự báo các việc con (việc tóm tắt, mốc hợp đồng): lấy ngày muộn nhất; còn việc không dự báo được thì ghi rõ. */
export function combineForecasts(parts: readonly { trangThai: ScheduleForecastStatus; ngayDuBao: Date | null }[]): { trangThai: ScheduleForecastStatus; ngayDuBao: Date | null; soViecKhongDuBao: number } {
  const relevant = parts.filter((p) => p.trangThai !== 'KHONG_THEO_KHOI_LUONG');
  const unknown = relevant.filter((p) => p.trangThai === 'KHONG_DU_BAO').length;
  const dated = relevant.filter((p) => p.trangThai === 'DU_BAO' && p.ngayDuBao).map((p) => p.ngayDuBao!);
  if (!relevant.length) return { trangThai: 'KHONG_THEO_KHOI_LUONG', ngayDuBao: null, soViecKhongDuBao: 0 };
  if (dated.length) return { trangThai: 'DU_BAO', ngayDuBao: new Date(Math.max(...dated.map((d) => d.getTime()))), soViecKhongDuBao: unknown };
  return { trangThai: unknown ? 'KHONG_DU_BAO' : 'XONG', ngayDuBao: null, soViecKhongDuBao: unknown };
}

// ---------------------------------------------------------------- Chi phí

export interface UnitCostLine {
  boqLineKey: string;
  /** Khối lượng còn lại của dòng BOQ (× 10.000). */
  remaining: bigint;
  /** Tiền trực tiếp của khoản mục trong 30 ngày gần nhất (đồng). */
  amount30: Money;
  /** Khối lượng 30 ngày gần nhất của dòng (× 10.000). */
  quantity30: bigint;
}

/**
 * Phần "còn lại × đơn giá thực tế" của một ô: Σ remaining × amount30 ÷ quantity30, cộng phân số rồi làm tròn MỘT lần (nửa lên).
 * Dòng không có khối lượng 30 ngày thì không tính được (bỏ, đếm vào `soDongThieu`). Không dòng nào tính được: null.
 */
export function remainingAtUnitCost(lines: readonly UnitCostLine[]): { amount: Money | null; soDongThieu: number } {
  let num = 0n;
  let den = 1n;
  let used = 0;
  let missing = 0;
  for (const l of lines) {
    if (l.quantity30 <= 0n) {
      missing += 1;
      continue;
    }
    used += 1;
    if (l.remaining <= 0n || l.amount30 === 0n) continue;
    // num/den + (remaining × amount30)/quantity30
    num = num * l.quantity30 + l.remaining * l.amount30 * den;
    den = den * l.quantity30;
  }
  if (!used) return { amount: null, soDongThieu: missing };
  return { amount: roundMoney(num, den), soDongThieu: missing };
}

/** Mức vượt chi phí: dự báo chọn so với dự toán. Vượt (0, ngưỡng] → VANG; > ngưỡng → DO. Không có dự toán: không xét mức. */
export function costForecastLevel(budget: Money | null, chosen: Money | null, redBp: number): { vuotPhanVan: number | null; muc: ForecastLevel } {
  if (budget === null || chosen === null || budget <= 0n) return { vuotPhanVan: null, muc: null };
  const over = chosen - budget;
  const bp = Number(roundMoney(over * 10_000n, budget));
  if (over <= 0n) return { vuotPhanVan: bp, muc: null };
  return { vuotPhanVan: bp, muc: over * 10_000n > budget * BigInt(redBp) ? 'DO' : 'VANG' };
}

/** Số lớn hơn của hai dự báo; dự báo theo M12 bị che (null) thì không chọn được (không suy ngược phần thầu phụ). */
export function chooseCostForecast(m12: Money | null, unit: Money | null, m12Masked: boolean): Money | null {
  if (m12Masked) return null;
  if (m12 === null) return unit;
  if (unit === null) return m12;
  return unit > m12 ? unit : m12;
}

/** Thứ Hai gần nhất không sau `at` (ngày chụp dự báo hằng tuần). */
export function mondayOf(at: Date): Date {
  const dow = at.getUTCDay();
  return new Date(at.getTime() - ((dow + 6) % 7) * DAY_MS);
}
