// SX-10 (docs/73): mô hình dữ liệu và hàm thuần phía giao diện cho Báo cáo tuần nhanh trên điện thoại.
// Mọi tính toán kế hoạch so với thực tế và dự báo ngày xong (ước tính) do máy chủ thực hiện; giao diện chỉ chuẩn hóa chuỗi số
// người dùng gõ (không đổi qua số thực) và hiển thị nhãn tiếng Việt.
import type { Tone } from '../components/ui';

export type WeeklyQuickStatus = 'CHUA_LAP' | 'NHAP' | 'DA_GUI' | 'DA_XAC_NHAN';
export type ForecastStatus = 'UOC_TINH' | 'DA_HOAN_THANH' | 'CHUA_DU_DU_LIEU' | 'CHUA_CO_KE_HOACH';
export type ProgressAlertLevel = 'DAT' | 'VANG' | 'DO' | null;
export type QuickLineSource = 'TIEN_DO' | 'KE_HOACH_TUAN' | 'BOQ' | 'HANG_MUC' | 'TU_NHAP';

export interface WeeklyQuickWbsOption {
  id: string;
  chaId: string | null;
  ma: string;
  ten: string;
}

export interface WeeklyQuickLineView {
  itemKey: string;
  hangMucId: string | null;
  maHangMuc: string | null;
  tenHangMuc: string;
  dongBoqKey: string | null;
  maBoq: string | null;
  noiDung: string;
  donVi: string | null;
  nguon: QuickLineSource;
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

export interface WeeklyQuickSummaryView {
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

export interface WeeklyQuickWeekView {
  id: string | null;
  duAnId: string;
  maDuAn: string;
  tenDuAn: string;
  tuan: { maKy: string; tuNgay: string; denNgay: string };
  trangThai: WeeklyQuickStatus;
  ghiChu: string | null;
  lyDoTraLai: string | null;
  nguoiLapId: string | null;
  nguoiLap: string | null;
  nguoiGuiId: string | null;
  nguoiGui: string | null;
  guiLuc: string | null;
  nguoiXacNhanId: string | null;
  nguoiXacNhan: string | null;
  xacNhanLuc: string | null;
  capNhatLuc: string | null;
  coTienDoDangDung: boolean;
  tenBanTienDo: string | null;
  coKeHoachTuan: boolean;
  tongHop: WeeklyQuickSummaryView;
  dong: WeeklyQuickLineView[];
  hangMuc: WeeklyQuickWbsOption[];
  thaoTac: {
    luu: boolean;
    gui: boolean;
    xacNhan: boolean;
    traLai: boolean;
  };
}

export interface WeeklyQuickHistoryRow {
  id: string;
  maTuan: string;
  tuNgay: string;
  denNgay: string;
  trangThai: WeeklyQuickStatus;
  soHangMuc: number;
  soHangMucDaDien: number;
  tyLeLuyKeThucTePhanVan: number | null;
  tyLeLuyKeKeHoachPhanVan: number | null;
  duBaoNgayXong: string | null;
  mucCanhBaoDuAn: ProgressAlertLevel;
  nguoiLap: string | null;
  nguoiGui: string | null;
  nguoiXacNhan: string | null;
  capNhatLuc: string;
}

export interface WeeklyQuickDraftLine {
  itemKey: string;
  hangMucId: string | null;
  dongBoqKey: string | null;
  noiDung: string;
  donVi: string;
  thucHienTuanNay: string;
  tongKeHoachNhapTay: string;
  ghiChu: string;
}

export const WEEKLY_QUICK_STATUS_LABELS: Record<WeeklyQuickStatus, string> = {
  CHUA_LAP: 'Chưa lập',
  NHAP: 'Nháp',
  DA_GUI: 'Đã gửi',
  DA_XAC_NHAN: 'Đã xác nhận',
};

export const FORECAST_STATUS_LABELS: Record<ForecastStatus, string> = {
  UOC_TINH: 'Ước tính',
  DA_HOAN_THANH: 'Đã đạt tổng KH',
  CHUA_DU_DU_LIEU: 'Chưa đủ dữ liệu',
  CHUA_CO_KE_HOACH: 'Chưa có kế hoạch',
};

export const SOURCE_LABELS: Record<QuickLineSource, string> = {
  TIEN_DO: 'Tiến độ đang dùng',
  KE_HOACH_TUAN: 'Kế hoạch tuần',
  BOQ: 'BOQ hợp đồng',
  HANG_MUC: 'Hạng mục',
  TU_NHAP: 'Thêm ngoài danh mục',
};

export function alertTone(level: ProgressAlertLevel): Tone {
  if (level === 'DO') return 'loi';
  if (level === 'VANG') return 'cho';
  if (level === 'DAT') return 'dat';
  return 'nhap';
}

export function alertLabel(level: ProgressAlertLevel): string {
  if (level === 'DO') return 'Nguy cơ chậm nặng';
  if (level === 'VANG') return 'Cần chú ý tiến độ';
  if (level === 'DAT') return 'Đạt / đúng kế hoạch';
  return 'Đang theo dõi';
}

export function varianceWorkdaysText(days: number | null): string {
  if (days === null) return 'Chưa có mốc kết thúc kế hoạch';
  if (days === 0) return 'Đúng ngày kết thúc kế hoạch';
  if (days > 0) return `Chậm ${days} ngày làm việc so với kế hoạch`;
  return `Sớm ${Math.abs(days)} ngày làm việc so với kế hoạch`;
}

export function progressBarWidthPct(bp: number | null): number {
  if (bp === null || bp <= 0) return 0;
  if (bp >= 10_000) return 100;
  return Math.round(bp / 100);
}

/** Chuẩn hóa chuỗi số thập phân kiểu Việt Nam (dấu phẩy lẻ, dấu chấm phân nghìn) sang chuẩn dấu chấm; không qua số thực. */
export function normalizeQuantityInput(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, '');
  if (!trimmed) return '0';
  if (trimmed.includes(',') && trimmed.includes('.')) {
    return trimmed.replace(/\./g, '').replace(',', '.');
  }
  if (trimmed.includes(',')) return trimmed.replace(',', '.');
  return trimmed;
}

const NON_NEG_DEC_RE = /^\d+(\.\d{1,4})?$/;

export function validateDraftLines(lines: readonly WeeklyQuickDraftLine[]): string[] {
  const errors: string[] = [];
  for (const line of lines) {
    if (!line.noiDung.trim()) {
      errors.push('Có dòng chưa ghi tên hạng mục hoặc nội dung công việc.');
      continue;
    }
    const qty = normalizeQuantityInput(line.thucHienTuanNay);
    if (!NON_NEG_DEC_RE.test(qty)) {
      errors.push(`"${line.noiDung}": khối lượng tuần này phải là số không âm, tối đa 4 chữ số lẻ.`);
    }
    if (line.tongKeHoachNhapTay.trim()) {
      const plan = normalizeQuantityInput(line.tongKeHoachNhapTay);
      if (!NON_NEG_DEC_RE.test(plan) || /^0+(\.0+)?$/.test(plan)) {
        errors.push(`"${line.noiDung}": tổng kế hoạch tham khảo phải lớn hơn 0, tối đa 4 chữ số lẻ.`);
      }
    }
  }
  return errors;
}

export function draftFromView(view: WeeklyQuickWeekView): WeeklyQuickDraftLine[] {
  return view.dong.map((row) => ({
    itemKey: row.itemKey,
    hangMucId: row.hangMucId,
    dongBoqKey: row.dongBoqKey,
    noiDung: row.noiDung,
    donVi: row.donVi ?? '',
    thucHienTuanNay: row.thucHienTuanNay === '0' || row.thucHienTuanNay === '0.0000' ? '0' : row.thucHienTuanNay.replace(/\.?0+$/, ''),
    tongKeHoachNhapTay: row.tongKeHoachNhapTay ? row.tongKeHoachNhapTay.replace(/\.?0+$/, '') : '',
    ghiChu: row.ghiChu ?? '',
  }));
}

export function toSaveWeekPayload(
  weekKey: string,
  note: string,
  lines: readonly WeeklyQuickDraftLine[],
) {
  return {
    tuan: weekKey,
    ghiChu: note.trim() || null,
    dong: lines.map((line) => ({
      itemKey: line.itemKey || undefined,
      hangMucId: line.hangMucId || null,
      dongBoqKey: line.dongBoqKey || null,
      noiDung: line.noiDung.trim(),
      donVi: line.donVi.trim() || null,
      thucHienTuanNay: normalizeQuantityInput(line.thucHienTuanNay),
      tongKeHoachNhapTay: line.tongKeHoachNhapTay.trim() ? normalizeQuantityInput(line.tongKeHoachNhapTay) : null,
      ghiChu: line.ghiChu.trim() || null,
    })),
  };
}

/** Dịch ngày thứ Hai ISO (YYYY-MM-DD) sang trước hoặc sau `deltaWeeks` tuần để gửi cho tham số `?tuan=` của máy chủ. */
export function shiftMondayIso(mondayIso: string, deltaWeeks: number): string {
  const dt = new Date(`${mondayIso}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return mondayIso;
  dt.setUTCDate(dt.getUTCDate() + deltaWeeks * 7);
  return dt.toISOString().slice(0, 10);
}

/**
 * GY-0036 (mở lại lần 4, 29/12): tuần sau cũng đã gửi hoặc đã xác nhận (người thử, bài kiểm tự động chạy nhiều lượt) nên nút "Mở báo cáo
 * tuần sau" lại vào một tuần khóa. Tìm tuần gần nhất SAU `fromMondayIso` còn nhập được: chưa lập, hoặc đang nháp. Dựa vào danh sách lịch
 * sử máy chủ trả (52 tuần mới nhất); tuần không có trong danh sách là chưa lập. Chỉ để chọn tuần, không đổi quyền hay trạng thái.
 */
export function nextOpenWeekMonday(fromMondayIso: string, history: readonly Pick<WeeklyQuickHistoryRow, 'tuNgay' | 'trangThai'>[], maxWeeks = 104): string {
  const locked = new Set(history.filter((row) => row.trangThai === 'DA_GUI' || row.trangThai === 'DA_XAC_NHAN').map((row) => row.tuNgay.slice(0, 10)));
  let monday = shiftMondayIso(fromMondayIso, 1);
  for (let i = 0; i < maxWeeks && locked.has(monday); i += 1) monday = shiftMondayIso(monday, 1);
  return monday;
}

/** Khối lượng có > 0 không (so chuỗi, không qua số thực). */
export function isPositiveQtyText(value: string | null | undefined): boolean {
  if (!value) return false;
  const norm = normalizeQuantityInput(value);
  return NON_NEG_DEC_RE.test(norm) && !/^0+(\.0+)?$/.test(norm);
}
