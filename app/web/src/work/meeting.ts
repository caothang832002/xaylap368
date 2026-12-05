// M30-10 (docs/63 mục 6.6, 6.10, kiểm thử số 15 phần cuộc họp): kiểu và hàm thuần của màn hình cuộc họp.
// Máy chủ (M30-8, M30-9) quyết định quyền, cảnh báo trùng và việc sinh ra khi phát hành. Tiền không thuộc việc này.

import { TASK_PRIORITY_LABELS } from './model';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const MEETING_STATUS_LABELS: Record<string, string> = {
  DU_KIEN: 'Dự kiến',
  DA_HOP: 'Đã họp',
  HUY: 'Đã hủy',
};

export const RESPONSE_LABELS: Record<string, string> = {
  CHUA_TRA_LOI: 'Chưa trả lời',
  THAM_DU: 'Tham dự',
  KHONG_THAM_DU: 'Không tham dự',
  CHUA_CHAC: 'Chưa chắc',
};

export const ATTENDANCE_LABELS: Record<string, string> = {
  CO_MAT: 'Có mặt',
  VANG: 'Vắng',
  UY_QUYEN: 'Ủy quyền',
};

export const PRIVACY_LABELS: Record<string, string> = {
  THUONG: 'Bình thường',
  HAN_CHE: 'Hạn chế',
};

export const SERIES_RULE_LABELS: Record<string, string> = {
  HANG_TUAN: 'Hằng tuần',
  HANG_THANG: 'Hằng tháng',
};

export const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Thứ hai',
  2: 'Thứ ba',
  3: 'Thứ tư',
  4: 'Thứ năm',
  5: 'Thứ sáu',
  6: 'Thứ bảy',
  7: 'Chủ nhật',
};

export { TASK_PRIORITY_LABELS as PRIORITY_LABELS };

export type MeetingTab = 'sap-toi' | 'da-hop' | 'toi-chu-tri';

export const MEETING_TABS: { id: MeetingTab; label: string }[] = [
  { id: 'sap-toi', label: 'Sắp tới' },
  { id: 'da-hop', label: 'Đã họp' },
  { id: 'toi-chu-tri', label: 'Tôi chủ trì' },
];

export interface PersonWarning {
  nguoiDungId: string;
  hoTen: string;
  noiDung: string;
}

export interface MeetingAttendee {
  id: string;
  nguoiDungId: string | null;
  hoTen: string | null;
  donVi: string | null;
  batBuoc: boolean;
  phanHoi: string;
  lyDo: string | null;
  lucPhanHoi: string | null;
  coMat: string | null;
  tenNguoiDuThay: string | null;
}

export interface MeetingLink {
  loai: string;
  nhan: string;
  moDuoc: boolean;
  ma?: string;
  duongDan?: string;
}

export interface MeetingView {
  id: string;
  so: string;
  tieuDe: string;
  loai: string;
  chuongTrinh: string | null;
  chuTriId: string;
  thuKyId: string | null;
  batDau: string;
  ketThuc: string;
  diaDiem: string | null;
  trucTuyen: boolean;
  duongDanNgoai: string | null;
  nhacDuongDanNgoai: string | null;
  duAnId: string | null;
  donViId: string | null;
  doRiengTu: string;
  trangThai: string;
  lyDoHuy: string | null;
  mauId: string | null;
  ngayBuoi: string | null;
  suaRieng: boolean;
  nguoiTaoId: string;
  biMat: false;
  nguoiDu: MeetingAttendee[];
  lienKet: MeetingLink[];
  vaoHop: { hien: boolean; trongKhung: boolean; goiM29: false; nhac: string | null };
}

export interface MeetingBusy {
  id: string;
  tieuDe: string;
  batDau: string;
  ketThuc: string;
  biMat: true;
}

export type MeetingRow = MeetingView | MeetingBusy;

export function isBusy(row: MeetingRow): row is MeetingBusy {
  return row.biMat === true;
}

export interface MinutesLineView {
  id: string;
  thuTu: number;
  noiDung: string;
  nguoiThucHienId: string | null;
  tenNguoiNgoai: string | null;
  han: string | null;
  uuTien: string;
  duAnId: string | null;
  viecId: string | null;
  ghiChu: string | null;
}

export interface MinutesVersion {
  id: string;
  phienBan: number;
  trangThai: string;
  chuongTrinh: string | null;
  yKien: string | null;
  ketLuan: string | null;
  nguoiSoanId: string | null;
  nguoiPhatHanhId: string | null;
  lucPhatHanh: string | null;
  daCoBanThayThe: boolean;
  taiLieuKhoId: string | null;
  dong: MinutesLineView[];
}

export interface MinutesView {
  cuocHopId: string;
  nguoiPhatHanhId: string | null;
  coTheSoan: boolean;
  coThePhatHanh: boolean;
  viecKhongConTrongBienBan: string[];
  phienBan: MinutesVersion[];
}

export interface PublishPreview {
  phienBan: number;
  dongSinhViec: { dongId: string; noiDung: string; nguoiThucHienId: string | null; han: string }[];
  dongChuaGiao: { dongId: string; noiDung: string; ghiChu: string }[];
  viecKhongConTrongBienBan: string[];
  canhBaoQuaTai: { dongId: string; nguoiThucHienId: string; canhBao: { mucTai: string; ngayQuaTai: { ngay: string; taiPhanVan: number }[]; soViecMo: number; nguongTaiPhanVan: number | null; nguongSoViecMo: number | null } }[];
}

export interface PreviousTasks {
  buoiTruoc: { id: string; so: string; tieuDe: string; batDau: string } | null;
  viec: { id: string; so: string; tieuDe: string; trangThai: string; nguoiThucHienId: string; hanHieuLuc: string | null; phanTram: number | null }[];
}

export interface AttendeeDraft {
  key: string;
  nguoiDungId: string;
  hoTen: string;
  donVi: string;
  batBuoc: boolean;
  ngoai: boolean;
}

export interface LinkDraft {
  key: string;
  loai: string;
  ma: string;
  nhan: string;
}

export interface MeetingFormState {
  tieuDe: string;
  loai: string;
  batDau: string;
  ketThuc: string;
  diaDiem: string;
  trucTuyen: boolean;
  duongDanNgoai: string;
  duAnId: string;
  donViId: string;
  chuTriId: string;
  chuTriTen: string;
  thuKyId: string;
  thuKyTen: string;
  chuongTrinh: string;
  doRiengTu: 'THUONG' | 'HAN_CHE';
  nguoiDu: AttendeeDraft[];
  lienKet: LinkDraft[];
  lapLai: boolean;
  quyLuat: 'HANG_TUAN' | 'HANG_THANG';
  thu: string;
  ngayTrongThang: string;
  thuThu: string;
  cachThang: 'NGAY' | 'THU';
  tuNgay: string;
  denNgay: string;
}

export interface MinutesLineInput {
  key: string;
  id?: string;
  noiDung: string;
  nguoiThucHienId: string;
  tenNguoi: string;
  tenNguoiNgoai: string;
  han: string;
  uuTien: string;
  duAnId: string;
}

export interface MinutesFormState {
  chuongTrinh: string;
  yKien: string;
  ketLuan: string;
  dong: MinutesLineInput[];
}

export interface MinutesApiBody {
  chuongTrinh: string | null;
  yKien: string | null;
  ketLuan: string | null;
  dong: {
    id?: string;
    noiDung: string;
    nguoiThucHienId: string | null;
    tenNguoiNgoai: string | null;
    han: string | null;
    uuTien: string;
    duAnId?: string | null;
  }[];
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Ngày hôm nay theo giờ Việt Nam (UTC+7), dạng YYYY-MM-DD. */
export function vnToday(now = new Date()): string {
  const shifted = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

/** ISO → giá trị ô datetime-local theo giờ Việt Nam (số trên ô là giờ Việt Nam, không theo múi giờ máy). */
export function vnLocalInput(value: string | Date | null | undefined): string {
  if (!value) return '';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

/** Ô datetime-local (giờ Việt Nam) → ISO có múi +07:00. Sai dạng thì null. */
export function vnInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  return `${value}:00+07:00`;
}

function prettyDate(isoDay: string): string {
  const [y, m, d] = isoDay.split('-');
  return y && m && d ? `${d}/${m}/${y}` : isoDay;
}

/** "06/12/2026 09:00–10:30" theo giờ Việt Nam. Khác ngày thì ghi đủ cả hai mốc. */
export function formatMeetingWhen(start: string | null | undefined, end: string | null | undefined): string {
  const a = start ? vnLocalInput(start) : '';
  const b = end ? vnLocalInput(end) : '';
  if (!a || !b) return '—';
  const [da, ta] = a.split('T');
  const [db, tb] = b.split('T');
  if (da === db) return `${prettyDate(da)} ${ta}–${tb}`;
  return `${prettyDate(da)} ${ta} – ${prettyDate(db)} ${tb}`;
}

/** 1 = thứ hai … 7 = chủ nhật, theo lịch. */
export function weekdayOf(isoDay: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) return null;
  const [y, m, d] = isoDay.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(utc.getTime()) || utc.getUTCDate() !== d) return null;
  const day = utc.getUTCDay();
  return day === 0 ? 7 : day;
}

function clampMonthDay(year: number, month: number, day: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clamped = Math.min(Math.max(day, 1), last);
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(clamped)}`;
}

function addCalendarMonths(iso: string, months: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const index = year * 12 + (month - 1) + months;
  return clampMonthDay(Math.floor(index / 12), (index % 12) + 1, day);
}

export function hashParam(hash: string, name: string): string | null {
  const value = new URLSearchParams(hash.split('?')[1] ?? '').get(name) ?? '';
  return UUID.test(value) ? value : null;
}

export function meetingListPath(filter: { tab: MeetingTab; duAnId: string; loai: string }): string {
  const params = new URLSearchParams();
  if (filter.tab === 'sap-toi') params.set('trangThai', 'DU_KIEN');
  if (filter.tab === 'da-hop') params.set('trangThai', 'DA_HOP');
  if (filter.tab === 'toi-chu-tri') params.set('toiChuTri', 'true');
  if (filter.duAnId) params.set('duAnId', filter.duAnId);
  if (filter.loai) params.set('loai', filter.loai);
  const query = params.toString();
  return query ? `/cuoc-hop?${query}` : '/cuoc-hop';
}

export function todayMeetingsPath(day = vnToday()): string {
  return `/cuoc-hop?tu=${day}&den=${day}`;
}

export function emptyMeetingForm(preset: { duAnId?: string; loai?: string } = {}): MeetingFormState {
  return {
    tieuDe: '',
    loai: preset.loai ?? '',
    batDau: '',
    ketThuc: '',
    diaDiem: '',
    trucTuyen: false,
    duongDanNgoai: '',
    duAnId: preset.duAnId ?? '',
    donViId: '',
    chuTriId: '',
    chuTriTen: '',
    thuKyId: '',
    thuKyTen: '',
    chuongTrinh: '',
    doRiengTu: 'THUONG',
    nguoiDu: [],
    lienKet: [],
    lapLai: false,
    quyLuat: 'HANG_TUAN',
    thu: '1',
    ngayTrongThang: '1',
    thuThu: '1',
    cachThang: 'NGAY',
    tuNgay: '',
    denNgay: '',
  };
}

export function formFromMeeting(row: MeetingView): MeetingFormState {
  const base = emptyMeetingForm();
  return {
    ...base,
    tieuDe: row.tieuDe,
    loai: row.loai,
    batDau: vnLocalInput(row.batDau),
    ketThuc: vnLocalInput(row.ketThuc),
    diaDiem: row.diaDiem ?? '',
    trucTuyen: row.trucTuyen,
    duongDanNgoai: row.duongDanNgoai ?? '',
    duAnId: row.duAnId ?? '',
    donViId: row.donViId ?? '',
    chuTriId: row.chuTriId,
    thuKyId: row.thuKyId ?? '',
    chuongTrinh: row.chuongTrinh ?? '',
    doRiengTu: row.doRiengTu === 'HAN_CHE' ? 'HAN_CHE' : 'THUONG',
    nguoiDu: row.nguoiDu.map((item) => ({
      key: item.id,
      nguoiDungId: item.nguoiDungId ?? '',
      hoTen: item.hoTen ?? '',
      donVi: item.donVi ?? '',
      batBuoc: item.batBuoc,
      ngoai: item.nguoiDungId == null,
    })),
    lienKet: row.lienKet.map((item, index) => ({
      key: `${item.loai}-${index}`,
      loai: item.loai,
      ma: item.ma ?? '',
      nhan: item.nhan,
    })),
  };
}

function attendeePayload(rows: AttendeeDraft[]): { nguoiDu: { nguoiDungId?: string; hoTen?: string; donVi?: string; batBuoc: boolean }[] } | { error: string } {
  const nguoiDu: { nguoiDungId?: string; hoTen?: string; donVi?: string; batBuoc: boolean }[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.ngoai) {
      if (!UUID.test(row.nguoiDungId)) return { error: 'Người dự nội bộ không hợp lệ.' };
      if (seen.has(row.nguoiDungId)) return { error: 'Người dự bị trùng.' };
      seen.add(row.nguoiDungId);
      nguoiDu.push({ nguoiDungId: row.nguoiDungId, batBuoc: row.batBuoc });
    } else {
      const hoTen = row.hoTen.trim();
      if (!hoTen) return { error: 'Người ngoài phải có họ tên.' };
      const donVi = row.donVi.trim();
      nguoiDu.push({ hoTen, ...(donVi ? { donVi } : {}), batBuoc: row.batBuoc });
    }
  }
  return { nguoiDu };
}

function linkPayload(rows: LinkDraft[]): { lienKet: { loai: string; ma: string; nhan: string }[] } | { error: string } {
  const lienKet: { loai: string; ma: string; nhan: string }[] = [];
  for (const row of rows) {
    const nhan = row.nhan.trim();
    const ma = row.ma.trim();
    if (!row.loai && !ma && !nhan) continue;
    if (!row.loai || !ma || !nhan) return { error: 'Đối tượng gắn phải có loại, mã và nhãn.' };
    lienKet.push({ loai: row.loai, ma, nhan });
  }
  return { lienKet };
}

/** Cùng câu lỗi với máy chủ (seriesSpecError). */
export function seriesError(form: Pick<MeetingFormState, 'quyLuat' | 'thu' | 'ngayTrongThang' | 'thuThu' | 'cachThang' | 'tuNgay' | 'denNgay'>): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.tuNgay) || !/^\d{4}-\d{2}-\d{2}$/.test(form.denNgay)) return 'Phải chọn ngày bắt đầu và ngày kết thúc của mẫu lặp.';
  if (form.denNgay < form.tuNgay) return 'Ngày kết thúc mẫu phải sau hoặc bằng ngày bắt đầu.';
  if (form.denNgay > addCalendarMonths(form.tuNgay, 12)) return 'Mẫu lặp dài tối đa 12 tháng.';
  if (form.quyLuat === 'HANG_TUAN') {
    const thu = Number(form.thu);
    if (!Number.isInteger(thu) || thu < 1 || thu > 7) return 'Mẫu lặp theo tuần chỉ chọn một thứ.';
    return null;
  }
  const byDay = form.cachThang === 'NGAY';
  if (byDay) {
    const day = Number(form.ngayTrongThang);
    if (!Number.isInteger(day) || day < 1 || day > 31) return 'Ngày trong tháng phải từ 1 đến 31.';
    return null;
  }
  const thu = Number(form.thu);
  const thuThu = Number(form.thuThu);
  if (!Number.isInteger(thu) || thu < 1 || thu > 7 || !Number.isInteger(thuThu) || thuThu < 1 || thuThu > 5) {
    return 'Mẫu lặp theo thứ N của tháng phải chọn thứ.';
  }
  return null;
}

function clockOf(form: Pick<MeetingFormState, 'batDau' | 'ketThuc'>): { batDau: string; ketThuc: string } | { error: string } {
  const batDau = vnInputToIso(form.batDau);
  const ketThuc = vnInputToIso(form.ketThuc);
  if (!batDau || !ketThuc) return { error: 'Phải chọn giờ bắt đầu và giờ kết thúc (giờ Việt Nam).' };
  if (new Date(ketThuc).getTime() <= new Date(batDau).getTime()) return { error: 'Giờ kết thúc phải sau giờ bắt đầu.' };
  return { batDau, ketThuc };
}

export function meetingBody(form: MeetingFormState, mode: 'tao' | 'sua'): { body: Record<string, unknown> } | { error: string } {
  const tieuDe = form.tieuDe.trim();
  if (!tieuDe) return { error: 'Phải ghi tiêu đề cuộc họp.' };
  if (!form.loai) return { error: 'Phải chọn loại cuộc họp.' };
  if (!UUID.test(form.chuTriId)) return { error: 'Phải chọn chủ trì.' };
  const clock = clockOf(form);
  if ('error' in clock) return clock;
  const people = attendeePayload(form.nguoiDu);
  if ('error' in people) return people;
  const links = linkPayload(form.lienKet);
  if ('error' in links) return links;
  const body: Record<string, unknown> = {
    tieuDe,
    loai: form.loai,
    chuongTrinh: form.chuongTrinh.trim() || null,
    chuTriId: form.chuTriId,
    thuKyId: UUID.test(form.thuKyId) ? form.thuKyId : null,
    batDau: clock.batDau,
    ketThuc: clock.ketThuc,
    diaDiem: form.diaDiem.trim() || null,
    trucTuyen: form.trucTuyen,
    duongDanNgoai: form.trucTuyen ? form.duongDanNgoai.trim() || null : null,
    duAnId: UUID.test(form.duAnId) ? form.duAnId : null,
    donViId: UUID.test(form.donViId) ? form.donViId : null,
    doRiengTu: form.doRiengTu,
    nguoiDu: people.nguoiDu,
    lienKet: links.lienKet,
  };
  if (mode === 'tao' && form.lapLai) {
    const spec = seriesError(form);
    if (spec) return { error: spec };
    const lap: Record<string, unknown> = { quyLuat: form.quyLuat, tuNgay: form.tuNgay, denNgay: form.denNgay };
    if (form.quyLuat === 'HANG_TUAN') lap.thu = Number(form.thu);
    else if (form.cachThang === 'NGAY') lap.ngayTrongThang = Number(form.ngayTrongThang);
    else {
      lap.thu = Number(form.thu);
      lap.thuThu = Number(form.thuThu);
    }
    body.lap = lap;
  }
  // Lập mới: Zod không nhận null cho trường optional. Sửa: gửi null để xóa trường đã có.
  if (mode === 'tao') {
    const created: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(body)) {
      if (value !== null) created[key] = value;
    }
    return { body: created };
  }
  return { body };
}

export function warnBody(form: MeetingFormState, ignoreId?: string | null): { body: Record<string, unknown> } | { error: string } {
  const clock = clockOf(form);
  if ('error' in clock) return clock;
  const people = attendeePayload(form.nguoiDu);
  if ('error' in people) return people;
  return {
    body: {
      ...clock,
      ...(UUID.test(form.duAnId) ? { duAnId: form.duAnId } : {}),
      ...(ignoreId && UUID.test(ignoreId) ? { boQuaId: ignoreId } : {}),
      nguoiDu: people.nguoiDu,
    },
  };
}

export function createdMeetingId(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const row = result as { id?: unknown; cacBuoi?: { id?: unknown }[] };
  if (typeof row.id === 'string') return row.id;
  const first = row.cacBuoi?.find((item) => typeof item.id === 'string');
  return first && typeof first.id === 'string' ? first.id : null;
}

export function emptyMinutesForm(): MinutesFormState {
  return { chuongTrinh: '', yKien: '', ketLuan: '', dong: [] };
}

export function minutesFromVersion(version: Pick<MinutesVersion, 'chuongTrinh' | 'yKien' | 'ketLuan' | 'dong'> | null | undefined): MinutesFormState {
  if (!version) return emptyMinutesForm();
  return {
    chuongTrinh: version.chuongTrinh ?? '',
    yKien: version.yKien ?? '',
    ketLuan: version.ketLuan ?? '',
    dong: version.dong.map((line) => ({
      key: line.id,
      id: line.id,
      noiDung: line.noiDung,
      nguoiThucHienId: line.nguoiThucHienId ?? '',
      tenNguoi: '',
      tenNguoiNgoai: line.tenNguoiNgoai ?? '',
      han: line.han ?? '',
      uuTien: line.uuTien || 'BINH_THUONG',
      duAnId: line.duAnId ?? '',
    })),
  };
}

export function minutesFromBody(body: MinutesApiBody): MinutesFormState {
  return {
    chuongTrinh: body.chuongTrinh ?? '',
    yKien: body.yKien ?? '',
    ketLuan: body.ketLuan ?? '',
    dong: body.dong.map((line, index) => ({
      key: line.id ?? `dong-${index}`,
      id: line.id,
      noiDung: line.noiDung,
      nguoiThucHienId: line.nguoiThucHienId ?? '',
      tenNguoi: '',
      tenNguoiNgoai: line.tenNguoiNgoai ?? '',
      han: line.han ?? '',
      uuTien: line.uuTien || 'BINH_THUONG',
      duAnId: line.duAnId ?? '',
    })),
  };
}

export function minutesBody(form: MinutesFormState): { body: MinutesApiBody } | { error: string } {
  const dong: MinutesApiBody['dong'] = [];
  for (const line of form.dong) {
    const noiDung = line.noiDung.trim();
    const tenNgoai = line.tenNguoiNgoai.trim();
    if (!noiDung && !line.nguoiThucHienId && !tenNgoai && !line.han) continue;
    if (!noiDung) return { error: 'Phải ghi nội dung dòng kết luận.' };
    if (line.nguoiThucHienId && tenNgoai) return { error: 'Dòng kết luận chỉ ghi một người: người dùng nội bộ hoặc tên người ngoài.' };
    if (line.nguoiThucHienId && !UUID.test(line.nguoiThucHienId)) return { error: 'Người thực hiện không hợp lệ.' };
    if (line.han && !/^\d{4}-\d{2}-\d{2}$/.test(line.han)) return { error: 'Hạn của dòng kết luận phải là ngày.' };
    dong.push({
      ...(line.id && UUID.test(line.id) ? { id: line.id } : {}),
      noiDung,
      nguoiThucHienId: line.nguoiThucHienId || null,
      tenNguoiNgoai: line.nguoiThucHienId ? null : tenNgoai || null,
      han: line.han || null,
      uuTien: line.uuTien || 'BINH_THUONG',
      ...(line.duAnId && UUID.test(line.duAnId) ? { duAnId: line.duAnId } : {}),
    });
  }
  return {
    body: {
      chuongTrinh: form.chuongTrinh.trim() || null,
      yKien: form.yKien.trim() || null,
      ketLuan: form.ketLuan.trim() || null,
      dong,
    },
  };
}

export function newLine(): MinutesLineInput {
  return {
    key: `moi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    noiDung: '',
    nguoiThucHienId: '',
    tenNguoi: '',
    tenNguoiNgoai: '',
    han: '',
    uuTien: 'BINH_THUONG',
    duAnId: '',
  };
}

/** Bản nháp đang mở, hoặc bản đã phát hành gần nhất để soạn phiên bản mới. */
export function seedMinutes(view: MinutesView | null): MinutesVersion | null {
  if (!view) return null;
  return view.phienBan.find((row) => row.trangThai === 'NHAP') ?? view.phienBan.find((row) => row.trangThai === 'DA_PHAT_HANH') ?? null;
}
