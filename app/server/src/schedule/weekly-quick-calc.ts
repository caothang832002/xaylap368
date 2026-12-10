// SX-10 (docs/73): hàm thuần cho báo cáo tuần nhanh trên điện thoại — ghép khóa hạng mục/BOQ, cộng kế hoạch so với thực tế
// và ước tính ngày hoàn thành theo tốc độ thực hiện các tuần gần nhất.
// - Mọi khối lượng dùng số nguyên bigint × 10.000 (4 chữ số lẻ), tỷ lệ dùng phần vạn (10.000 = 100%) — không qua số thực.
// - Dự báo ngày xong luôn được đánh dấu là ƯỚC TÍNH THAM KHẢO, dùng đúng lịch làm việc M12 (shiftWorkdays, workdaysBetween).
import { DEFAULT_ROUNDING, formatQuantity, roundMoney } from '../money/money.js';
import { achievementPercentBp, addDays } from './period-plan-calc.js';
import { shiftWorkdays, workdaysBetween, type WorkCalendar } from './schedule-calc.js';
import { FULL_BP, quantityPercentBp, weightedPercentBp } from './schedule-progress.js';

export const WEEKLY_QUICK_STATUSES = ['NHAP', 'DA_GUI', 'DA_XAC_NHAN'] as const;
export type WeeklyQuickStatus = (typeof WEEKLY_QUICK_STATUSES)[number];

export type ForecastStatus = 'UOC_TINH' | 'DA_HOAN_THANH' | 'CHUA_DU_DU_LIEU' | 'CHUA_CO_KE_HOACH';
export type ProgressAlertLevel = 'DAT' | 'VANG' | 'DO' | null;

export const FORECAST_WINDOW_WEEKS = 4;
export const MAX_FORECAST_WORKDAYS = 3650;
export const DELAY_RED_WORKDAYS = 10;

export const FORECAST_DISCLAIMER =
  'Dự báo ngày xong chỉ là ước tính tham khảo dựa trên tốc độ thực hiện gần đây, không thay thế tiến độ đã duyệt.';

const iso = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

function normKeyPart(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

/**
 * Khóa ổn định để ghép cùng một hạng mục / dòng BOQ qua các tuần (và nối với nhật ký, kế hoạch tuần, tiến độ).
 */
export function buildQuickItemKey(input: {
  wbsNodeId: string | null;
  boqLineKey: string | null;
  description: string;
  unit: string | null;
}): string {
  if (input.boqLineKey) return `BOQ:${input.boqLineKey}`;
  const unitPart = normKeyPart(input.unit) || 'none';
  if (input.wbsNodeId) return `WBS:${input.wbsNodeId}:${unitPart}`;
  const descPart = normKeyPart(input.description) || 'muc';
  return `MUC:${descPart}:${unitPart}`;
}

export interface RecentWeekActual {
  from: Date;
  to: Date;
  /** Khối lượng thực hiện trong tuần (× 10.000). */
  quantity: bigint;
}

export interface ForecastItemInput {
  totalPlanned: bigint | null;
  cumulativeActual: bigint;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  weekToDate: Date;
  /** Các tuần trong cửa sổ tốc độ gần đây (tối đa 4 tuần kết thúc tại tuần đang báo cáo). */
  recentWeeks: readonly RecentWeekActual[];
}

export interface ItemForecastResult {
  trangThaiDuBao: ForecastStatus;
  duBaoNgayXong: Date | null;
  soNgayLamViecCanThem: number | null;
  /** Khối lượng bình quân mỗi tuần có thi công trong cửa sổ tốc độ (× 10.000). */
  tocDoTuanUocTinh: bigint | null;
  soTuanTinhTocDo: number;
  /** Chênh lệch ngày làm việc so với ngày kết thúc kế hoạch (dương = chậm, âm = sớm, 0 = đúng hạn). */
  chenhLechNgayDuBao: number | null;
  mucCanhBao: ProgressAlertLevel;
  ghiChuDuBao: string;
}

/** Chênh lệch ngày làm việc giữa ngày dự báo và ngày kết thúc kế hoạch: dương = chậm, âm = sớm, 0 = đúng hạn. */
export function forecastVarianceWorkdays(calendar: WorkCalendar, plannedEnd: Date, forecastDate: Date): number {
  const f = forecastDate.getTime();
  const p = plannedEnd.getTime();
  if (f === p) return 0;
  if (f > p) return workdaysBetween(calendar, addDays(plannedEnd, 1), forecastDate);
  return -workdaysBetween(calendar, addDays(forecastDate, 1), plannedEnd);
}

/**
 * Ước tính ngày hoàn thành cho một hạng mục / dòng công việc (chỉ là ước tính tham khảo):
 * - Lấy các tuần có khối lượng > 0 trong tối đa 4 tuần gần nhất (gồm cả tuần đang báo cáo).
 * - Số ngày làm việc cần thêm = ceil(khối lượng còn lại × tổng ngày làm việc các tuần hoạt động ÷ tổng khối lượng các tuần hoạt động).
 * - Ngày dự báo = ngày cuối tuần báo cáo dời thêm số ngày làm việc cần thêm theo lịch làm việc M12.
 */
export function forecastItemFinish(calendar: WorkCalendar, input: ForecastItemInput): ItemForecastResult {
  const { totalPlanned, cumulativeActual, plannedStart, plannedEnd, weekToDate, recentWeeks } = input;
  if (totalPlanned === null || totalPlanned <= 0n) {
    return {
      trangThaiDuBao: 'CHUA_CO_KE_HOACH',
      duBaoNgayXong: null,
      soNgayLamViecCanThem: null,
      tocDoTuanUocTinh: null,
      soTuanTinhTocDo: 0,
      chenhLechNgayDuBao: null,
      mucCanhBao: null,
      ghiChuDuBao: 'Chưa có tổng khối lượng kế hoạch để ước tính ngày xong.',
    };
  }

  const remaining = totalPlanned > cumulativeActual ? totalPlanned - cumulativeActual : 0n;
  const activeWeeks = recentWeeks.filter((w) => w.quantity > 0n);
  const activeCount = activeWeeks.length;
  const recentQty = activeWeeks.reduce((sum, w) => sum + w.quantity, 0n);
  const recentWorkdays = activeWeeks.reduce((sum, w) => {
    const wd = workdaysBetween(calendar, w.from, w.to);
    return sum + (wd > 0 ? wd : 7);
  }, 0);
  const avgWeeklyRate = activeCount > 0 ? roundMoney(recentQty, BigInt(activeCount), DEFAULT_ROUNDING) : null;

  if (remaining === 0n) {
    return {
      trangThaiDuBao: 'DA_HOAN_THANH',
      duBaoNgayXong: null,
      soNgayLamViecCanThem: 0,
      tocDoTuanUocTinh: avgWeeklyRate,
      soTuanTinhTocDo: activeCount,
      chenhLechNgayDuBao: plannedEnd ? 0 : null,
      mucCanhBao: 'DAT',
      ghiChuDuBao: 'Khối lượng lũy kế đã đạt tổng kế hoạch.',
    };
  }

  const overdueNow = plannedEnd !== null && weekToDate.getTime() > plannedEnd.getTime();
  if (recentQty <= 0n || recentWorkdays <= 0) {
    const started = plannedStart !== null && weekToDate.getTime() >= plannedStart.getTime();
    return {
      trangThaiDuBao: 'CHUA_DU_DU_LIEU',
      duBaoNgayXong: null,
      soNgayLamViecCanThem: null,
      tocDoTuanUocTinh: null,
      soTuanTinhTocDo: 0,
      chenhLechNgayDuBao: null,
      mucCanhBao: overdueNow ? 'DO' : started ? 'VANG' : null,
      ghiChuDuBao: 'Chưa có khối lượng thực hiện trong 4 tuần gần nhất để ước tính tốc độ.',
    };
  }

  // ceil(remaining * recentWorkdays / recentQty) — phép chia nguyên, không qua số thực.
  const numerator = remaining * BigInt(recentWorkdays);
  const neededBig = (numerator + recentQty - 1n) / recentQty;
  if (neededBig > BigInt(MAX_FORECAST_WORKDAYS)) {
    return {
      trangThaiDuBao: 'CHUA_DU_DU_LIEU',
      duBaoNgayXong: null,
      soNgayLamViecCanThem: null,
      tocDoTuanUocTinh: avgWeeklyRate,
      soTuanTinhTocDo: activeCount,
      chenhLechNgayDuBao: null,
      mucCanhBao: overdueNow ? 'DO' : 'VANG',
      ghiChuDuBao: 'Tốc độ thực hiện hiện tại quá nhỏ so với khối lượng còn lại, chưa ước tính được ngày xong.',
    };
  }

  const needed = Number(neededBig);
  const forecastDate = shiftWorkdays(calendar, weekToDate, needed);
  const variance = plannedEnd ? forecastVarianceWorkdays(calendar, plannedEnd, forecastDate) : null;
  let alert: ProgressAlertLevel = null;
  if (plannedEnd !== null && variance !== null) {
    if (overdueNow || variance > DELAY_RED_WORKDAYS) alert = 'DO';
    else if (variance >= 1) alert = 'VANG';
    else alert = 'DAT';
  }

  const speedLabel = avgWeeklyRate !== null ? formatQuantity(avgWeeklyRate) : '0';
  return {
    trangThaiDuBao: 'UOC_TINH',
    duBaoNgayXong: forecastDate,
    soNgayLamViecCanThem: needed,
    tocDoTuanUocTinh: avgWeeklyRate,
    soTuanTinhTocDo: activeCount,
    chenhLechNgayDuBao: variance,
    mucCanhBao: alert,
    ghiChuDuBao: `Ước tính tham khảo theo tốc độ TB ${speedLabel}/tuần (${activeCount} tuần có thi công gần nhất), cần thêm khoảng ${needed} ngày làm việc.`,
  };
}

export interface WeeklyQuickCalcItem {
  itemKey: string;
  wbsNodeId: string | null;
  wbsCode: string | null;
  wbsName: string;
  boqLineKey: string | null;
  boqCode: string | null;
  description: string;
  unit: string | null;
  source: 'TIEN_DO' | 'KE_HOACH_TUAN' | 'BOQ' | 'HANG_MUC' | 'TU_NHAP';
  /** Kế hoạch riêng tuần này (× 10.000), null nếu chưa có. */
  weekPlan: bigint | null;
  /** Kế hoạch lũy kế đến hết tuần này (× 10.000), null nếu chưa có. */
  cumulativePlanToWeek: bigint | null;
  /** Tổng khối lượng kế hoạch toàn bộ hạng mục/dòng (× 10.000), null nếu chưa có. */
  totalPlan: bigint | null;
  /** Khối lượng kế hoạch nhập tay (khi chưa có từ tiến độ/BOQ), để trả lại cho form sửa. */
  manualTotalPlan: bigint | null;
  /** Khối lượng thực hiện trước tuần này (× 10.000). */
  actualBeforeWeek: bigint;
  /** Khối lượng từ nhật ký thi công đã xác nhận trong tuần này (× 10.000). */
  diaryThisWeek: bigint;
  /** Khối lượng thực hiện tuần này kỹ sư báo cáo (× 10.000). */
  reportedThisWeek: bigint;
  /** Đã được lưu trong bản ghi báo cáo tuần này hay mới là dòng gợi ý. */
  hasSavedLine: boolean;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  /** Thời lượng kế hoạch (ngày làm việc) dùng làm trọng số tổng hợp % (như M12). */
  durationWorkdays: number;
  /** Các tuần trước trong cửa sổ 3 tuần liền trước (không gồm tuần hiện tại). */
  priorRecentWeeks: readonly RecentWeekActual[];
  note: string | null;
}

export interface ComputedWeeklyQuickLine {
  itemKey: string;
  hangMucId: string | null;
  maHangMuc: string | null;
  tenHangMuc: string;
  dongBoqKey: string | null;
  maBoq: string | null;
  noiDung: string;
  donVi: string | null;
  nguon: WeeklyQuickCalcItem['source'];
  keHoachTuan: string | null;
  nhatKyTuanNay: string;
  thucHienTuanNay: string;
  tyLeTuanPhanVan: number | null;
  thucHienTruocTuan: string;
  luyKeThucHien: string;
  keHoachLuyKeDenTuan: string | null;
  tongKeHoach: string | null;
  tongKeHoachNhapTay: string | null;
  conLai: string | null;
  tyLeLuyKeThucTePhanVan: number | null;
  tyLeLuyKeKeHoachPhanVan: number | null;
  chenhLechPhanVan: number | null;
  ngayBatDauKeHoach: string | null;
  ngayKetThucKeHoach: string | null;
  trangThaiDuBao: ForecastStatus;
  duBaoNgayXong: string | null;
  soNgayLamViecCanThem: number | null;
  tocDoTuanUocTinh: string | null;
  soTuanTinhTocDo: number;
  chenhLechNgayDuBao: number | null;
  mucCanhBao: ProgressAlertLevel;
  ghiChuDuBao: string;
  ghiChu: string | null;
}

export interface WeeklyQuickBoardSummary {
  soHangMuc: number;
  soHangMucDaDien: number;
  soHangMucDatKeHoachTuan: number;
  soHangMucCham: number;
  soHangMucHoanThanh: number;
  tyLeLuyKeThucTePhanVan: number | null;
  tyLeLuyKeKeHoachPhanVan: number | null;
  chenhLechPhanVan: number | null;
  ngayKetThucKeHoach: string | null;
  duBaoNgayXong: string | null;
  chenhLechNgayDuBao: number | null;
  mucCanhBaoDuAn: ProgressAlertLevel;
  soHangMucChuaDuBaoDuoc: number;
  tuyenBoUocTinh: string;
}

export interface WeeklyQuickBoardResult {
  dong: ComputedWeeklyQuickLine[];
  tongHop: WeeklyQuickBoardSummary;
}

/**
 * Tính toàn bộ bảng Kế hoạch so với Thực tế và Dự báo ngày xong (ước tính) cho một tuần.
 */
export function computeWeeklyQuickBoard(
  calendar: WorkCalendar,
  week: { from: Date; to: Date },
  items: readonly WeeklyQuickCalcItem[],
): WeeklyQuickBoardResult {
  const actualWeightItems: { percentBp: number; weight: number }[] = [];
  const plannedWeightItems: { percentBp: number; weight: number }[] = [];
  let maxPlannedEnd: Date | null = null;
  let maxForecastEnd: Date | null = null;
  let completedCount = 0;
  let filledCount = 0;
  let weekAchievedCount = 0;
  let delayedCount = 0;
  let unforecastableCount = 0;

  const dong: ComputedWeeklyQuickLine[] = items.map((item) => {
    const cumulativeActual = item.actualBeforeWeek + item.reportedThisWeek;
    const totalPlan = item.totalPlan;
    const remaining = totalPlan !== null ? (totalPlan > cumulativeActual ? totalPlan - cumulativeActual : 0n) : null;
    const weekRateBp = item.weekPlan !== null ? achievementPercentBp(item.reportedThisWeek, item.weekPlan) : null;
    const cumActualBp = totalPlan !== null ? achievementPercentBp(cumulativeActual, totalPlan) : null;
    const cumPlanBp =
      totalPlan !== null && item.cumulativePlanToWeek !== null
        ? achievementPercentBp(item.cumulativePlanToWeek, totalPlan)
        : null;
    const varianceBp = cumActualBp !== null && cumPlanBp !== null ? cumActualBp - cumPlanBp : null;

    const recentWeeks: RecentWeekActual[] = [
      ...item.priorRecentWeeks.slice(-(FORECAST_WINDOW_WEEKS - 1)),
      { from: week.from, to: week.to, quantity: item.reportedThisWeek },
    ];
    const forecast = forecastItemFinish(calendar, {
      totalPlanned: totalPlan,
      cumulativeActual,
      plannedStart: item.plannedStart,
      plannedEnd: item.plannedEnd,
      weekToDate: week.to,
      recentWeeks,
    });

    // Nếu không có ngày kết thúc kế hoạch nhưng có kế hoạch tuần mà tuần này dưới 80%, nhắc màu vàng.
    let alert: ProgressAlertLevel = forecast.mucCanhBao;
    if (alert === null && weekRateBp !== null) {
      if (weekRateBp >= FULL_BP) alert = 'DAT';
      else if (weekRateBp < 8000) alert = 'VANG';
    }

    if (item.reportedThisWeek > 0n) filledCount += 1;
    if (weekRateBp !== null && weekRateBp >= FULL_BP) weekAchievedCount += 1;
    if (forecast.trangThaiDuBao === 'DA_HOAN_THANH') completedCount += 1;
    if (alert === 'VANG' || alert === 'DO') delayedCount += 1;
    if (forecast.trangThaiDuBao === 'CHUA_DU_DU_LIEU' || forecast.trangThaiDuBao === 'CHUA_CO_KE_HOACH') {
      unforecastableCount += 1;
    }

    const weight = item.durationWorkdays > 0 ? item.durationWorkdays : 1;
    if (totalPlan !== null && totalPlan > 0n) {
      const cappedActualBp = quantityPercentBp(cumulativeActual, totalPlan);
      if (cappedActualBp !== null) actualWeightItems.push({ percentBp: cappedActualBp, weight });
      if (item.cumulativePlanToWeek !== null) {
        const cappedPlanBp = quantityPercentBp(item.cumulativePlanToWeek, totalPlan);
        if (cappedPlanBp !== null) plannedWeightItems.push({ percentBp: cappedPlanBp, weight });
      }
    }

    if (item.plannedEnd && (!maxPlannedEnd || item.plannedEnd.getTime() > maxPlannedEnd.getTime())) {
      maxPlannedEnd = item.plannedEnd;
    }
    if (forecast.duBaoNgayXong && (!maxForecastEnd || forecast.duBaoNgayXong.getTime() > maxForecastEnd.getTime())) {
      maxForecastEnd = forecast.duBaoNgayXong;
    }

    return {
      itemKey: item.itemKey,
      hangMucId: item.wbsNodeId,
      maHangMuc: item.wbsCode,
      tenHangMuc: item.wbsName,
      dongBoqKey: item.boqLineKey,
      maBoq: item.boqCode,
      noiDung: item.description,
      donVi: item.unit,
      nguon: item.source,
      keHoachTuan: item.weekPlan !== null ? formatQuantity(item.weekPlan) : null,
      nhatKyTuanNay: formatQuantity(item.diaryThisWeek),
      thucHienTuanNay: formatQuantity(item.reportedThisWeek),
      tyLeTuanPhanVan: weekRateBp,
      thucHienTruocTuan: formatQuantity(item.actualBeforeWeek),
      luyKeThucHien: formatQuantity(cumulativeActual),
      keHoachLuyKeDenTuan: item.cumulativePlanToWeek !== null ? formatQuantity(item.cumulativePlanToWeek) : null,
      tongKeHoach: totalPlan !== null ? formatQuantity(totalPlan) : null,
      tongKeHoachNhapTay: item.manualTotalPlan !== null ? formatQuantity(item.manualTotalPlan) : null,
      conLai: remaining !== null ? formatQuantity(remaining) : null,
      tyLeLuyKeThucTePhanVan: cumActualBp,
      tyLeLuyKeKeHoachPhanVan: cumPlanBp,
      chenhLechPhanVan: varianceBp,
      ngayBatDauKeHoach: iso(item.plannedStart),
      ngayKetThucKeHoach: iso(item.plannedEnd),
      trangThaiDuBao: forecast.trangThaiDuBao,
      duBaoNgayXong: iso(forecast.duBaoNgayXong),
      soNgayLamViecCanThem: forecast.soNgayLamViecCanThem,
      tocDoTuanUocTinh: forecast.tocDoTuanUocTinh !== null ? formatQuantity(forecast.tocDoTuanUocTinh) : null,
      soTuanTinhTocDo: forecast.soTuanTinhTocDo,
      chenhLechNgayDuBao: forecast.chenhLechNgayDuBao,
      mucCanhBao: alert,
      ghiChuDuBao: forecast.ghiChuDuBao,
      ghiChu: item.note,
    };
  });

  const overallActualBp = weightedPercentBp(actualWeightItems);
  const overallPlannedBp = weightedPercentBp(plannedWeightItems);
  const overallVarianceBp =
    overallActualBp !== null && overallPlannedBp !== null ? overallActualBp - overallPlannedBp : null;

  const projectForecastVariance =
    maxPlannedEnd !== null && maxForecastEnd !== null
      ? forecastVarianceWorkdays(calendar, maxPlannedEnd, maxForecastEnd)
      : null;

  let projectAlert: ProgressAlertLevel = null;
  if (dong.some((d) => d.mucCanhBao === 'DO')) projectAlert = 'DO';
  else if (dong.some((d) => d.mucCanhBao === 'VANG')) projectAlert = 'VANG';
  else if (dong.length > 0 && dong.some((d) => d.mucCanhBao === 'DAT')) projectAlert = 'DAT';

  return {
    dong,
    tongHop: {
      soHangMuc: dong.length,
      soHangMucDaDien: filledCount,
      soHangMucDatKeHoachTuan: weekAchievedCount,
      soHangMucCham: delayedCount,
      soHangMucHoanThanh: completedCount,
      tyLeLuyKeThucTePhanVan: overallActualBp,
      tyLeLuyKeKeHoachPhanVan: overallPlannedBp,
      chenhLechPhanVan: overallVarianceBp,
      ngayKetThucKeHoach: iso(maxPlannedEnd),
      duBaoNgayXong: iso(maxForecastEnd),
      chenhLechNgayDuBao: projectForecastVariance,
      mucCanhBaoDuAn: projectAlert,
      soHangMucChuaDuBaoDuoc: unforecastableCount,
      tuyenBoUocTinh: FORECAST_DISCLAIMER,
    },
  };
}
