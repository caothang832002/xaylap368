// M30-12 (docs/63 mục 6.5, 6.7, 6.9; PL-17, PL-45 — CHUA-DOI-CHIEU): kiểu và hàm thuần của màn hình Lịch.
// Máy chủ (M30-11) quyết định ai xem được lịch nào và che mục "Bận"; giao diện chỉ vẽ lại. Ngày tính theo giờ Việt Nam (UTC+7).
// Không có tiền trong việc này.

export type CalendarMode = 'THANG' | 'TUAN' | 'NGAY';
export type CalendarScope = 'CA_NHAN' | 'DON_VI' | 'DU_AN';
export type CalendarSource = 'CUOC_HOP' | 'HAN_VIEC' | 'NGHI' | 'VANG' | 'NGAY_LE' | 'MOC_HOP_DONG';

export const CALENDAR_MODES: { id: CalendarMode; label: string }[] = [
  { id: 'THANG', label: 'Tháng' },
  { id: 'TUAN', label: 'Tuần' },
  { id: 'NGAY', label: 'Ngày' },
];

export const CALENDAR_SCOPES: { id: CalendarScope; label: string }[] = [
  { id: 'CA_NHAN', label: 'Cá nhân' },
  { id: 'DON_VI', label: 'Đơn vị' },
  { id: 'DU_AN', label: 'Dự án' },
];

/** Màu theo nguồn đi kèm biểu tượng và chữ để không chỉ dựa vào màu. `mau` là tên biến màu của theme.css. */
export const SOURCE_INFO: Record<CalendarSource, { label: string; mau: string; bieuTuong: string }> = {
  CUOC_HOP: { label: 'Họp', mau: 'var(--mau-chinh)', bieuTuong: 'hop' },
  HAN_VIEC: { label: 'Hạn việc', mau: 'var(--warn)', bieuTuong: 'viec' },
  NGHI: { label: 'Nghỉ', mau: 'var(--ok)', bieuTuong: 'nghi' },
  VANG: { label: 'Vắng', mau: 'var(--chu-phu)', bieuTuong: 'vang' },
  NGAY_LE: { label: 'Ngày lễ', mau: 'var(--bad)', bieuTuong: 'le' },
  MOC_HOP_DONG: { label: 'Mốc hợp đồng', mau: 'var(--chu-phu)', bieuTuong: 'moc' },
};

export interface CalendarItem {
  khoa: string;
  nguon: CalendarSource;
  doiTuongId: string | null;
  tieuDe: string;
  caNgay: boolean;
  batDau: string | null;
  ketThuc: string | null;
  tuNgay: string | null;
  denNgay: string | null;
  diaDiem: string | null;
  duongDan: string | null;
  ban: boolean;
  mo: boolean;
  rieng: boolean;
  capNhat: string;
}

export interface CalendarView {
  phamVi: CalendarScope;
  ma: string | null;
  tu: string;
  den: string;
  muc: CalendarItem[];
}

export interface CalendarScopes {
  donVi: { id: string; ten: string }[];
  duAn: { id: string; ten: string }[];
}

export interface CalendarFilter {
  phamVi: CalendarScope;
  ma: string;
  hop: boolean;
  hanViec: boolean;
  nghi: boolean;
  ngayLe: boolean;
  viecToiGiao: boolean;
  mocHopDong: boolean;
}

export const DEFAULT_CALENDAR_FILTER: CalendarFilter = {
  phamVi: 'CA_NHAN', ma: '', hop: true, hanViec: true, nghi: true, ngayLe: true, viecToiGiao: false, mocHopDong: false,
};

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function ymdOfUtc(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function parseYmd(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function isYmd(value: string | null | undefined): value is string {
  if (!value || !YMD.test(value)) return false;
  return ymdOfUtc(parseYmd(value)) === value;
}

export function addDays(value: string, days: number): string {
  return ymdOfUtc(new Date(parseYmd(value).getTime() + days * DAY_MS));
}

/** Ngày hôm nay theo giờ Việt Nam. */
export function todayVn(now: Date = new Date()): string {
  return ymdOfUtc(new Date(now.getTime() + VN_OFFSET_MS));
}

/** Ngày (giờ Việt Nam) của một thời điểm ISO. */
export function vnYmd(iso: string): string {
  return ymdOfUtc(new Date(new Date(iso).getTime() + VN_OFFSET_MS));
}

/** "HH:mm" giờ Việt Nam. */
export function vnTime(iso: string): string {
  const shifted = new Date(new Date(iso).getTime() + VN_OFFSET_MS);
  return `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

/** 1 = thứ hai … 7 = chủ nhật. */
export function isoWeekday(value: string): number {
  const day = parseYmd(value).getUTCDay();
  return day === 0 ? 7 : day;
}

export function mondayOf(value: string): string {
  return addDays(value, 1 - isoWeekday(value));
}

export const WEEKDAY_SHORT: Record<number, string> = { 1: 'T2', 2: 'T3', 3: 'T4', 4: 'T5', 5: 'T6', 6: 'T7', 7: 'CN' };

export function prettyDay(value: string): string {
  const [y, m, d] = value.split('-');
  return `${d}/${m}/${y}`;
}

/** Khoảng ngày cần tải cho chế độ xem. Tháng: từ thứ hai đầu tuần chứa ngày 1 đến chủ nhật cuối tuần chứa ngày cuối tháng. */
export function calendarRange(mode: CalendarMode, anchor: string): { tu: string; den: string } {
  if (mode === 'NGAY') return { tu: anchor, den: anchor };
  if (mode === 'TUAN') {
    const monday = mondayOf(anchor);
    return { tu: monday, den: addDays(monday, 6) };
  }
  const [y, m] = anchor.split('-').map(Number);
  const first = `${y}-${pad(m)}-01`;
  const last = ymdOfUtc(new Date(Date.UTC(y, m, 0)));
  return { tu: mondayOf(first), den: addDays(mondayOf(last), 6) };
}

/** Tất cả ngày từ `tu` đến `den`. */
export function daysBetween(tu: string, den: string): string[] {
  const out: string[] = [];
  for (let day = tu; day <= den && out.length < 400; day = addDays(day, 1)) out.push(day);
  return out;
}

/** Bước trước/sau theo chế độ (tháng: giữ ngày 1 để không nhảy tháng). */
export function shiftAnchor(mode: CalendarMode, anchor: string, direction: -1 | 1): string {
  if (mode === 'NGAY') return addDays(anchor, direction);
  if (mode === 'TUAN') return addDays(anchor, 7 * direction);
  const [y, m] = anchor.split('-').map(Number);
  const index = y * 12 + (m - 1) + direction;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}-01`;
}

export function rangeTitle(mode: CalendarMode, anchor: string): string {
  if (mode === 'THANG') {
    const [y, m] = anchor.split('-');
    return `Tháng ${Number(m)}/${y}`;
  }
  if (mode === 'NGAY') return `${WEEKDAY_SHORT[isoWeekday(anchor)]}, ${prettyDay(anchor)}`;
  const { tu, den } = calendarRange('TUAN', anchor);
  return `${prettyDay(tu)} – ${prettyDay(den)}`;
}

/** Ngày đầu và ngày cuối (giờ Việt Nam) mà mục chiếm. Mục không có mốc thì null. */
export function itemSpan(item: CalendarItem): { tu: string; den: string } | null {
  if (item.caNgay || (!item.batDau && item.tuNgay)) {
    if (!item.tuNgay) return null;
    return { tu: item.tuNgay, den: item.denNgay ?? item.tuNgay };
  }
  if (!item.batDau) return null;
  const start = vnYmd(item.batDau);
  const end = item.ketThuc ? vnYmd(item.ketThuc) : start;
  return { tu: start, den: end < start ? start : end };
}

export function itemsOnDay(items: readonly CalendarItem[], day: string): CalendarItem[] {
  return items.filter((item) => {
    const span = itemSpan(item);
    return span !== null && span.tu <= day && day <= span.den;
  });
}

/** Dòng giờ ngắn của một mục: "Cả ngày" hoặc "09:00–10:30" (hạn việc có giờ chỉ ghi giờ hạn). */
export function itemTimeText(item: CalendarItem): string {
  if (item.caNgay || !item.batDau) return 'Cả ngày';
  const start = vnTime(item.batDau);
  const end = item.ketThuc ? vnTime(item.ketThuc) : start;
  return start === end ? start : `${start}–${end}`;
}

/** Đường dẫn mở đối tượng gốc; mục "Bận" hoặc không có đường dẫn thì null. */
export function itemHref(item: CalendarItem): string | null {
  if (item.ban || !item.duongDan) return null;
  return `#/${item.duongDan.replace(/^[#/]+/, '')}`;
}

/** Tên đọc cho người dùng đọc màn hình: nguồn + tiêu đề + giờ. */
export function itemLabel(item: CalendarItem): string {
  const source = item.ban ? 'Bận' : SOURCE_INFO[item.nguon].label;
  return item.ban ? `Bận, ${itemTimeText(item)}` : `${source}: ${item.tieuDe}, ${itemTimeText(item)}`;
}

/** Đường dẫn API lịch. Phạm vi cá nhân không gửi mã. */
export function calendarQuery(filter: CalendarFilter, range: { tu: string; den: string }): string {
  const params = new URLSearchParams({ phamVi: filter.phamVi, tu: range.tu, den: range.den });
  if (filter.phamVi !== 'CA_NHAN' && filter.ma) params.set('ma', filter.ma);
  const flag = (name: string, on: boolean) => params.set(name, on ? '1' : '0');
  flag('hop', filter.hop);
  flag('hanViec', filter.hanViec);
  flag('nghi', filter.nghi);
  flag('ngayLe', filter.ngayLe);
  if (filter.phamVi === 'CA_NHAN') flag('viecToiGiao', filter.viecToiGiao);
  if (filter.phamVi === 'DU_AN') flag('mocHopDong', filter.mocHopDong);
  return `/lich?${params.toString()}`;
}

/** Phạm vi đơn vị/dự án phải chọn mã trước khi tải. */
export function needsScopeChoice(filter: CalendarFilter): boolean {
  return filter.phamVi !== 'CA_NHAN' && !filter.ma;
}

/** Bấm ô giờ trống → mở form lập cuộc họp, điền sẵn giờ bắt đầu (1 giờ). Dạng `YYYY-MM-DDTHH:mm`, giờ Việt Nam. */
export function newMeetingHash(day: string, hour: number, duAnId = ''): string {
  const h = Math.min(Math.max(Math.trunc(hour), 0), 22);
  const params = new URLSearchParams({ batDau: `${day}T${pad(h)}:00`, ketThuc: `${day}T${pad(h + 1)}:00` });
  if (duAnId) params.set('duAnId', duAnId);
  return `#/cuoc-hop/lap?${params.toString()}`;
}

/** Đọc `batDau`/`ketThuc` (datetime-local) từ phần query của hash. Sai dạng thì rỗng. */
export function hashDateTime(hash: string, name: 'batDau' | 'ketThuc'): string {
  const value = new URLSearchParams(hash.split('?')[1] ?? '').get(name) ?? '';
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) && isYmd(value.slice(0, 10)) ? value : '';
}

/** Giờ hiển thị của chế độ Tuần/Ngày: 7 giờ đến 20 giờ. */
export const HOUR_SLOTS: number[] = Array.from({ length: 14 }, (_, index) => index + 7);

/** Mục có giờ rơi vào ô giờ `hour` của ngày `day` (theo giờ bắt đầu). */
export function itemsInHour(items: readonly CalendarItem[], day: string, hour: number): CalendarItem[] {
  return items.filter((item) => {
    if (item.caNgay || !item.batDau || vnYmd(item.batDau) !== day) return false;
    const start = Number(vnTime(item.batDau).slice(0, 2));
    // Trước 7 giờ gộp vào ô 7 giờ; sau 20 giờ gộp vào ô 20 giờ.
    return Math.min(Math.max(start, HOUR_SLOTS[0]), HOUR_SLOTS[HOUR_SLOTS.length - 1]) === hour;
  });
}

export function allDayItems(items: readonly CalendarItem[], day: string): CalendarItem[] {
  return itemsOnDay(items, day).filter((item) => item.caNgay || !item.batDau);
}

// ---- Đường dẫn lịch ra ngoài (trang cá nhân, mục 6.7) -----------------------------------------------------------------

export interface FeedState {
  id: string;
  hop: boolean;
  hanViec: boolean;
  nghi: boolean;
  cheDo: 'DAY_DU' | 'CHI_BAN';
  taoLuc: string;
  docGanNhat: string | null;
  soLanDoc: number;
}

export interface FeedStatus {
  batDongBo: boolean;
  nhac: string;
  duongDan: FeedState | null;
}

export interface FeedCreated extends FeedState {
  maBiMat: string;
  duongDan: string;
  nhac: string;
}

export const FEED_SHARE_WARNING = 'Ai có đường dẫn này đều xem được lịch của anh/chị. Đừng gửi hay đăng đường dẫn ở nơi người khác thấy.';
export const FEED_OFF_TEXT = 'Công ty chưa bật đồng bộ lịch ra ngoài.';

export const FEED_GUIDES: { ten: string; buoc: string }[] = [
  { ten: 'Google Calendar', buoc: 'Mở Google Calendar trên máy tính → "Lịch khác" → "Thêm lịch từ URL" → dán đường dẫn → "Thêm lịch".' },
  { ten: 'Outlook', buoc: 'Mở Outlook → "Thêm lịch" → "Đăng ký từ web" → dán đường dẫn → "Nhập".' },
];

/** Địa chỉ đầy đủ của đường dẫn lịch (máy chủ trả đường dẫn gốc `/api/lich/ics/<mã>.ics`). */
export function feedFullUrl(path: string, origin: string): string {
  return `${origin.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

export const FEED_MODE_LABELS: Record<'DAY_DU' | 'CHI_BAN', string> = {
  DAY_DU: 'Đầy đủ (tiêu đề, giờ, địa điểm)',
  CHI_BAN: 'Chỉ báo bận (không tiêu đề)',
};

// ---- Quản trị (mục 6.9) --------------------------------------------------------------------------------------------

export interface LichConfigView {
  dongBoRaNgoai: boolean;
  ngayTruoc: number;
  ngaySau: number;
  thanhVienXemLichDonVi: boolean;
  nhac: string;
}

export interface AdminFeedRow extends FeedState {
  hoTen: string;
}

export function lichConfigProblem(config: { ngayTruoc: number; ngaySau: number }): string | null {
  if (!Number.isInteger(config.ngayTruoc) || config.ngayTruoc < 0 || config.ngayTruoc > 366) return 'Số ngày đưa vào trước hôm nay phải là số nguyên từ 0 đến 366.';
  if (!Number.isInteger(config.ngaySau) || config.ngaySau < 1 || config.ngaySau > 731) return 'Số ngày đưa vào sau hôm nay phải là số nguyên từ 1 đến 731.';
  return null;
}
