// M22-3 (docs/55 mục 6.1, 6.6, 4.1, 4.2, 4.4, 4.8): kiểu dữ liệu và hàm thuần của màn hình ĐIỀU HÀNH và BẢN TIN SÁNG.
// Mọi con số (mức, trễ, dự báo, tiền) do máy chủ tính và che theo quyền; giao diện chỉ đổi sang chữ, đếm để vẽ xu hướng. null → "không được xem".
import { formatDate, formatMoney } from '../format';
import type { ReminderKind } from '../reminders/model';

export type ForecastLevel = 'DO' | 'VANG' | null;

export interface AttentionView {
  khoa: string;
  loai: ReminderKind;
  tenLoai: string;
  nguonId: string;
  khoaNhac: string;
  duAnId: string | null;
  muc: 'DO' | 'VANG';
  tieuDe: string;
  lyDo: string;
  hetHan: string;
  soNgayQuaHan: number;
  soTien: string | null;
  deXuat: string;
  soCanhBao: number;
  trangThai: string | null;
  daXem: boolean;
  daGiaoViec: { id: string; so: string | null; duongDan: string } | null;
  giaoViec: { tieuDe: string; han: string; duAnId: string | null; duongDan: string };
}

export interface AttentionList {
  ngay: string;
  quyTacXepHang: string;
  tongHop: { tong: number; do: number; vang: number; dangAn: number; hienToiDa: number };
  viec: AttentionView[];
}

export type ScheduleStatus = 'DU_BAO' | 'XONG' | 'KHONG_DU_BAO' | 'KHONG_THEO_KHOI_LUONG';

export interface ScheduleRow {
  loai: 'CONG_VIEC' | 'MOC_HOP_DONG';
  doiTuongId: string;
  banTienDoId: string | null;
  banTienDo: string | null;
  ma: string | null;
  ten: string;
  loaiViec: string | null;
  chaId: string | null;
  cap: number;
  keHoachBatDau: string | null;
  keHoachKetThuc: string | null;
  duKienM12: string | null;
  trangThai: ScheduleStatus;
  ngayDuBao: string | null;
  treNgayLamViec: number;
  mocHopDong: { id: string; ma: string | null; ten: string; ngayHienHanh: string; daDat: boolean } | null;
  treMocHopDong: boolean;
  muc: ForecastLevel;
  dauVao: {
    keHoach: string | null;
    daXacNhan: string | null;
    conLai: string | null;
    khoiLuongGanDay: string | null;
    soNgayHoatDong: number | null;
    nangSuatNgay: string | null;
    tuNgay: string | null;
    soNgayCanThem: number | null;
    soViecKhongDuBao: number | null;
  };
}

export interface CostRow {
  hangMucId: string | null;
  hangMuc: string;
  khoanMucId: string;
  khoanMuc: string;
  duToan: string | null;
  thucTe: string | null;
  camKet: string | null;
  duBaoM12: string | null;
  duBaoDonGia: string | null;
  duBaoChon: string | null;
  nguonChon: 'M12' | 'DON_GIA' | null;
  vuotPhanVan: number | null;
  muc: ForecastLevel;
  biChe: boolean;
  dauVao: { dong: unknown[]; soDongThieuSoLieu: number; tuNgay: string; denNgay: string };
}

export interface ProjectForecastView {
  duAnId: string;
  tenDuAn: string;
  tienDo: ScheduleRow[];
  chiPhi: { coDuToan: boolean; o: CostRow[] } | null;
  chiPhiKhongDuocXem: boolean;
}

export interface ForecastView {
  ngay: string;
  nhan: string;
  quyTac: { tienDo: string; chiPhi: string; soNgayDonGia: number };
  nguong: { treDoNgayLamViec: number; soNgayNangSuat: number; vuotDoPhanVan: number };
  tongHop: { mocNguyCoTre: number; tienDoDo: number; tienDoVang: number; chiPhiDo: number | null; chiPhiVang: number | null };
  duAn: ProjectForecastView[];
}

export interface TrendSnapshot {
  duAnId: string;
  loai: 'TIEN_DO' | 'CHI_PHI';
  doiTuong: string;
  khoa: string;
  ten: string;
  ngayChup: string;
  ngayDuBao: string | null;
  duBao: string | null;
  muc: ForecastLevel;
  biChe: boolean;
}

export interface TrendView {
  ngay: string;
  soTuan: number;
  chup: TrendSnapshot[];
}

export interface BriefContent {
  ngay: string;
  nhan: string;
  viec: { tieuDe: string; duAnId: string | null; muc: string; loai: string; lyDo: string; soTien: string | null; duongDan: string }[];
  tongViec: { tong: number; do: number; vang: number };
  doiMuc: { duAnId: string; loai: string; ten: string; mucTuanTruoc: string | null; mucNay: string | null; ngayChup: string }[];
  homQua: { ngay: string; duAn: { duAnId: string; tenDuAn: string; soNhatKyXacNhan: number; daThu: string | null; chiPhiGhiSo: string | null }[] };
}

export interface BriefRow {
  id: string;
  ngay: string;
  noiDung: BriefContent;
  taoLuc: string;
  daDocLuc: string | null;
}

export interface BriefSetting {
  nhan: boolean;
  duocNhan: boolean;
  gioBanTinSang: string;
}

export const HIDDEN = 'không được xem';

export const LEVEL_TEXT: Record<'DO' | 'VANG' | 'NONE', string> = { DO: 'Đỏ', VANG: 'Vàng', NONE: 'Không cảnh báo' };

/** Mức → màu nhãn của bộ thành phần (đỏ = lỗi, vàng = chờ, không cảnh báo = đạt). */
export function levelTone(level: string | null | undefined): 'loi' | 'cho' | 'dat' {
  return level === 'DO' ? 'loi' : level === 'VANG' ? 'cho' : 'dat';
}

export function levelText(level: string | null | undefined): string {
  return level === 'DO' ? LEVEL_TEXT.DO : level === 'VANG' ? LEVEL_TEXT.VANG : LEVEL_TEXT.NONE;
}

/** Hạn của một việc cần xử lý: "Quá hạn N ngày (dd/mm/yyyy)" hoặc "Hạn dd/mm/yyyy". */
export function dueText(item: Pick<AttentionView, 'hetHan' | 'soNgayQuaHan'>): string {
  return item.soNgayQuaHan > 0 ? `Quá hạn ${item.soNgayQuaHan} ngày (hạn ${formatDate(item.hetHan)})` : `Hạn ${formatDate(item.hetHan)}`;
}

/** Số tiền đã che: null → không hiện gì (việc không có số tiền hoặc người xem không được xem tiền — máy chủ đã quyết). */
export function moneyOrNull(value: string | null): string | null {
  return value === null ? null : `${formatMoney(value)} đ`;
}

export function moneyText(value: string | null, emptyText = HIDDEN): string {
  return value === null ? emptyText : `${formatMoney(value)} đ`;
}

export const SCHEDULE_STATUS_TEXT: Record<ScheduleStatus, string> = {
  DU_BAO: '',
  XONG: 'Đã xong',
  KHONG_DU_BAO: 'Không dự báo được — chưa có năng suất gần đây',
  KHONG_THEO_KHOI_LUONG: 'Nhập % tay — không dự báo theo năng suất',
};

/** Ô "Dự báo kết thúc": ngày dự báo hoặc lý do không có ngày. */
export function forecastDateText(r: Pick<ScheduleRow, 'trangThai' | 'ngayDuBao'>): string {
  if (r.trangThai === 'DU_BAO' || (r.trangThai === 'XONG' && r.ngayDuBao)) return r.ngayDuBao ? formatDate(r.ngayDuBao) : '—';
  return SCHEDULE_STATUS_TEXT[r.trangThai];
}

/** Ô "Trễ": số ngày làm việc trễ so kế hoạch, kèm "trễ mốc hợp đồng" khi có. */
export function delayText(r: Pick<ScheduleRow, 'treNgayLamViec' | 'treMocHopDong'>): string {
  const parts: string[] = [];
  if (r.treNgayLamViec > 0) parts.push(`${r.treNgayLamViec} ngày làm việc`);
  if (r.treMocHopDong) parts.push('trễ mốc hợp đồng');
  return parts.length ? parts.join(', ') : 'Không trễ';
}

/** Đầu vào của dự báo tiến độ (năng suất gần đây, khối lượng còn lại, số ngày có hoạt động) — hiện để người xem tự kiểm. */
export function scheduleInputsText(r: Pick<ScheduleRow, 'dauVao' | 'loai'>): string {
  const d = r.dauVao;
  const parts: string[] = [];
  if (d.conLai !== null) parts.push(`còn lại ${d.conLai}`);
  if (d.nangSuatNgay !== null) parts.push(`năng suất ${d.nangSuatNgay}/ngày`);
  if (d.soNgayHoatDong !== null) parts.push(`${d.soNgayHoatDong} ngày có hoạt động${d.tuNgay ? ` từ ${formatDate(d.tuNgay)}` : ''}`);
  if (d.soNgayCanThem !== null) parts.push(`cần thêm ${d.soNgayCanThem} ngày làm việc`);
  if (d.soViecKhongDuBao) parts.push(`${d.soViecKhongDuBao} việc con không dự báo được`);
  return parts.length ? parts.join(' · ') : '—';
}

/** Phần vạn → "x,yy%" (vượt dự toán). */
export function overrunText(phanVan: number | null): string {
  if (phanVan === null) return '—';
  const pct = phanVan / 100;
  return `${pct.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`;
}

/** Đường dẫn bấm từ dòng dự báo tiến độ sang màn hình gốc: công việc M12 hoặc thẻ Mốc của hợp đồng (M11). */
export function schedulePath(duAnId: string, r: Pick<ScheduleRow, 'loai' | 'doiTuongId'>): string {
  return r.loai === 'MOC_HOP_DONG' ? `moc/${r.doiTuongId}` : `du-an/${duAnId}/tien-do/viec/${r.doiTuongId}`;
}

const DAY_MS = 86_400_000;

/** Thứ Hai của tuần chứa ngày `iso` (YYYY-MM-DD, theo lịch — như máy chủ chụp dự báo). */
export function mondayOf(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - dow * DAY_MS).toISOString().slice(0, 10);
}

/** `weeks` ngày thứ Hai liên tiếp, cũ trước, kết thúc ở tuần chứa `iso`. */
export function weekStarts(iso: string, weeks: number): string[] {
  const last = new Date(`${mondayOf(iso)}T00:00:00.000Z`).getTime();
  return Array.from({ length: weeks }, (_, i) => new Date(last - (weeks - 1 - i) * 7 * DAY_MS).toISOString().slice(0, 10));
}

export interface TrendSeriesData {
  categories: string[];
  /** null = tuần chưa có bản chụp (Issue #52 mục 06c): đường ngắt, bảng hiện "—"; tuần đã chụp mà không có cảnh báo là 0. */
  tienDoDo: (number | null)[];
  tienDoVang: (number | null)[];
  chiPhiNguyCo: (number | null)[];
  /** Có bản chụp chi phí nào người xem thấy không (không thì không vẽ đường chi phí). */
  coChiPhi: boolean;
  /** Issue #52 X11: số ô chi phí bị che mỗi tuần (0 khi không có). */
  chiPhiBiChe: number[];
  /** Số tuần có bản chụp. */
  soTuanCoChup: number;
}

/** Gom bản chụp dự báo theo tuần: số đối tượng tiến độ đỏ, vàng và số ô chi phí nguy cơ vượt (đỏ + vàng) mỗi tuần. Ô bị che không đếm. */
export function trendSeries(view: TrendView): TrendSeriesData {
  const weeks = weekStarts(view.ngay, view.soTuan);
  const idx = new Map(weeks.map((w, i) => [w, i]));
  const zero = (): (number | null)[] => weeks.map(() => null);
  const out: TrendSeriesData = { categories: weeks.map((w) => formatDate(w).slice(0, 5)), tienDoDo: zero(), tienDoVang: zero(), chiPhiNguyCo: zero(), coChiPhi: false, chiPhiBiChe: weeks.map(() => 0), soTuanCoChup: 0 };
  const seen = new Set<number>();
  const hiddenCost = new Map<number, number>();
  const visibleCost = new Set<number>();
  for (const s of view.chup) {
    const i = idx.get(mondayOf(s.ngayChup));
    if (i === undefined) continue;
    if (!seen.has(i)) {
      seen.add(i);
      out.tienDoDo[i] = 0;
      out.tienDoVang[i] = 0;
      out.chiPhiNguyCo[i] = 0;
    }
    if (s.loai === 'TIEN_DO') {
      if (s.muc === 'DO') out.tienDoDo[i] = (out.tienDoDo[i] ?? 0) + 1;
      else if (s.muc === 'VANG') out.tienDoVang[i] = (out.tienDoVang[i] ?? 0) + 1;
    } else {
      // Issue #52 mục 06a: chỉ bản chụp chi phí người xem THẤY mới bật đường chi phí; ô bị che không đếm và không bật.
      if (!s.biChe) out.coChiPhi = true;
      if (s.biChe) hiddenCost.set(i, (hiddenCost.get(i) ?? 0) + 1);
      else visibleCost.add(i);
      if (!s.biChe && (s.muc === 'DO' || s.muc === 'VANG')) out.chiPhiNguyCo[i] = (out.chiPhiNguyCo[i] ?? 0) + 1;
    }
  }
  out.soTuanCoChup = seen.size;
  // Issue #52 ca X11: tuần không có ô chi phí nào người xem thấy (mọi ô chi phí của tuần bị che, hoặc tuần chỉ có bản chụp tiến độ)
  // thì để trống (null), không quy thành 0 — 0 nghĩa là "đã xem, không có ô nguy cơ". Tuần có cả ô thấy và ô bị che vẫn đếm ô thấy
  // (mục 06b); số ô bị che ghi ở `chiPhiBiChe` để giao diện báo rõ.
  for (const i of seen) {
    if (!visibleCost.has(i)) out.chiPhiNguyCo[i] = null;
    out.chiPhiBiChe[i] = hiddenCost.get(i) ?? 0;
  }
  return out;
}

/** Truy vấn lọc dự án (trống = mọi dự án trong phạm vi điều hành của người xem). */
export function projectQuery(duAnId: string): string {
  return duAnId ? `?duAnId=${encodeURIComponent(duAnId)}` : '';
}

/** Ngày mai theo giờ Việt Nam — ngày sớm nhất được chọn khi "Ẩn đến ngày" (máy chủ yêu cầu sau hôm nay). */
export function tomorrowVn(now: Date = new Date()): string {
  const vn = new Date(now.getTime() + 7 * 3_600_000);
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) + DAY_MS).toISOString().slice(0, 10);
}

/** Dòng "đổi mức" của bản tin: "Tiến độ — <tên>: vàng → đỏ". */
export function levelChangeText(c: BriefContent['doiMuc'][number]): string {
  const kind = c.loai === 'CHI_PHI' ? 'Chi phí' : 'Tiến độ';
  const from = c.mucTuanTruoc ? levelText(c.mucTuanTruoc).toLowerCase() : 'không cảnh báo';
  const to = c.mucNay ? levelText(c.mucNay).toLowerCase() : 'không cảnh báo';
  return `${kind} — ${c.ten}: ${from} → ${to}`;
}
