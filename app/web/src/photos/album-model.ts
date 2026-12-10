// SX-5b (docs/73 mục SX-5): kiểu dữ liệu và hàm thuần của màn hình album ảnh chia sẻ cho chủ đầu tư, tư vấn giám sát.
// Máy chủ (src/photos/photo-album.controller.ts) quyết mọi thứ: ảnh nào vào được album, ai nhận được chia sẻ, hạn tối đa, ghi lượt xem.
// Giao diện chỉ hiện và gửi lựa chọn; không tự kiểm quyền riêng tư.

export type AlbumSourceType = 'ANH_360' | 'ANH_HIEN_TRUONG';

export interface AlbumSummary {
  id: string;
  duAnId: string;
  ten: string;
  tuNgay: string | null;
  denNgay: string | null;
  ghiChu: string | null;
  luc: string;
  soAnh: number;
  soChiaSeConHieuLuc: number;
}

export interface AlbumList {
  duocQuanLy: boolean;
  album: AlbumSummary[];
}

export interface AlbumItem {
  id: string;
  loai: AlbumSourceType;
  nguonId: string;
  chuThich: string | null;
  thuTu: number;
  conTep: boolean;
  tenTep: string | null;
  ngayChup: string | null;
  moTa: string | null;
}

export interface AlbumShare {
  id: string;
  albumId: string;
  nguoiDungId: string;
  nguoiDung: string | null;
  choTai: boolean;
  lyDo: string;
  hetHan: string;
  thuHoiLuc: string | null;
  soLanMo: number;
  moLanCuoi: string | null;
  luc: string;
  conHieuLuc: boolean;
}

export interface AlbumDetail {
  id: string;
  duAnId: string;
  ten: string;
  tuNgay: string | null;
  denNgay: string | null;
  ghiChu: string | null;
  duocQuanLy: boolean;
  anh: AlbumItem[];
  chiaSe: AlbumShare[];
}

export interface AlbumCandidate {
  loai: AlbumSourceType;
  id: string;
  tenTep: string;
  ngayChup: string | null;
  moTa?: string;
  nguon?: string;
}

export interface AlbumView {
  luc: string;
  nguoiDungId: string | null;
  nguoiDung: string | null;
  thaoTac: 'MO_ALBUM' | 'XEM_ANH' | 'TAI_ANH' | null;
  anhId: string | null;
  chiaSeId: string | null;
}

export interface Recipient {
  id: string;
  hoTen: string;
  vaiTro: string[];
}

/** Album được chia sẻ cho tài khoản ngoài (danh sách). */
export interface SharedAlbumSummary {
  id: string;
  ten: string;
  tuNgay: string | null;
  denNgay: string | null;
  soAnh: number;
  choTai: boolean;
  hetHan: string;
}

/** Album được chia sẻ (mở ra): không có mã ảnh gốc, tọa độ, người chụp. */
export interface SharedAlbum {
  id: string;
  ten: string;
  tuNgay: string | null;
  denNgay: string | null;
  ghiChu: string | null;
  choTai: boolean;
  hetHan: string;
  anh: { id: string; loai: AlbumSourceType; tenTep: string; ngayChup: string | null; chuThich: string | null; moTa: string | null }[];
}

export const SOURCE_LABELS: Record<AlbumSourceType, string> = { ANH_360: 'Ảnh 360', ANH_HIEN_TRUONG: 'Ảnh hiện trường' };

export const VIEW_ACTION_LABELS: Record<string, string> = { MO_ALBUM: 'Mở album', XEM_ANH: 'Xem ảnh', TAI_ANH: 'Tải ảnh' };

/** Nguồn ảnh hiện trường (bảng đính kèm) → chữ dễ hiểu. */
export const FIELD_SOURCE_LABELS: Record<string, string> = {
  SiteDiary: 'Nhật ký thi công',
  AcceptanceRecord: 'Nghiệm thu',
  SiteIssue: 'Tồn tại hiện trường',
  SiteIssueFix: 'Ảnh khắc phục',
};

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Thời điểm theo giờ Việt Nam: "dd/mm/yyyy hh:mm". */
export function vnDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const d = new Date(t + VN_OFFSET_MS);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Ngày "YYYY-MM-DD" theo giờ Việt Nam, cộng thêm `days` ngày kể từ `now`. */
export function vnDayPlus(now: Date, days: number): string {
  return new Date(now.getTime() + VN_OFFSET_MS + days * DAY_MS).toISOString().slice(0, 10);
}

/** Hạn chia sẻ chọn theo ngày → hết ngày đó theo giờ Việt Nam (23:59:59 +07:00), gửi máy chủ dạng ISO. */
export function expiryFromDay(day: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const t = new Date(`${day}T23:59:59+07:00`).getTime();
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** "01/12/2026 – 07/12/2026", "từ 01/12/2026", "" khi không có đợt. */
export function periodText(from: string | null, to: string | null, fmt: (v: string) => string): string {
  if (from && to) return `${fmt(from)} – ${fmt(to)}`;
  if (from) return `từ ${fmt(from)}`;
  if (to) return `đến ${fmt(to)}`;
  return '';
}

/** Khóa chọn của ảnh ứng viên (cùng một mã có thể là ảnh 360 hoặc ảnh hiện trường). */
export function candidateKey(c: { loai: AlbumSourceType; id: string }): string {
  return `${c.loai}:${c.id}`;
}

/** Ảnh ứng viên chưa có trong album (máy chủ cũng bỏ qua ảnh trùng; lọc ở đây cho đỡ rối). */
export function freshCandidates(candidates: AlbumCandidate[], items: AlbumItem[]): AlbumCandidate[] {
  const have = new Set(items.map((item) => `${item.loai}:${item.nguonId}`));
  return candidates.filter((c) => !have.has(candidateKey(c)));
}

/** Trạng thái chia sẻ để hiện chữ (không chỉ màu). */
export function shareStateText(share: Pick<AlbumShare, 'thuHoiLuc' | 'conHieuLuc'>): { text: string; tone: 'dat' | 'nhap' | 'loi' } {
  if (share.thuHoiLuc) return { text: 'Đã thu hồi', tone: 'nhap' };
  if (!share.conHieuLuc) return { text: 'Hết hạn', tone: 'loi' };
  return { text: 'Còn hiệu lực', tone: 'dat' };
}
