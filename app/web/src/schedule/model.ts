// M12-4 (docs/48 mục 6.1–6.3): kiểu dữ liệu và hàm thuần của màn hình Tiến độ.
// - Mọi con số (% thực tế, % kế hoạch, chênh lệch, mức chậm, dự kiến kết thúc, nguy cơ trễ mốc hợp đồng — liên quan PL-27 qua M11)
//   đều do máy chủ trả (M12-3). Ở đây chỉ có phép đổi ngày ra tọa độ để vẽ Gantt và cách ghép chữ hiển thị.
// - Tiến độ không có số tiền (docs/48 mục 4.8): không có kiểu tiền nào trong tệp này.
import { parseQuantityInput, quantityToInput } from '../diary/model';
import { formatDate, formatRateBp, parsePercentBp } from '../format';
import type { Tone } from '../components/ui';

export type ScheduleStatus = 'NHAP' | 'DANG_DUNG' | 'LUU_TRU';
export type TaskKind = 'TOM_TAT' | 'CONG_VIEC' | 'MOC';
export type ProgressMode = 'THEO_KHOI_LUONG' | 'NHAP_TAY' | 'THEO_VIEC_CON';
export type DelayLevel = 'VANG' | 'DO' | null;

export interface ScheduleRow {
  id: string;
  ten: string;
  trangThai: ScheduleStatus;
  hopDongId: string | null;
  soHopDong: string | null;
  soCongViec: number;
  batDau: string | null;
  ketThuc: string | null;
  soBaseline: number;
  baselineDaDuyetMoiNhat: { id: string; so: number; ten: string } | null;
  lapLuc: string;
}

export interface BaselineView {
  id: string;
  so: number;
  ten: string;
  ngayChup: string;
  nguoiChupId: string | null;
  nguoiChup: string | null;
  nguoiDuyetId: string | null;
  nguoiDuyet: string | null;
  duyetLuc: string | null;
  lyDo: string | null;
  thayDoiCanCuId: string | null;
  trangThai: 'NHAP' | 'DA_DUYET';
}

export interface DependencyView {
  id: string;
  viecTruocId: string;
  viecSauId: string;
  kieu: 'FS' | 'SS' | 'FF' | 'SF';
  doTre: number;
  ngaySomNhat: string | null;
  viPham: boolean;
}

export interface ScheduleTaskView {
  id: string;
  ma: string;
  /** Mã WBS người dùng ghi; trống thì `ma` là số thứ tự theo cây. */
  maWbs: string | null;
  ten: string;
  chaId: string | null;
  cap: number;
  loai: TaskKind;
  cachTinh: ProgressMode;
  batDau: string;
  ketThuc: string;
  hangMucId: string | null;
  gang: boolean;
  mocHopDongId: string | null;
  batDauThucTe: string | null;
  ketThucThucTe: string | null;
  khoiLuong: { dongBoqKey: string; maDong: string | null; noiDung: string | null; donVi: string | null; khoiLuong: string; conTrongBoq: boolean }[];
}

export interface ScheduleDetail {
  id: string;
  duAnId: string;
  hopDongId: string | null;
  ten: string;
  trangThai: ScheduleStatus;
  lich: { ngayLamViec: number[]; ngayNghi: string[]; nguonNgayNghi: 'DU_AN' | 'CHUNG' };
  congViec: ScheduleTaskView[];
  phuThuoc: DependencyView[];
  baseline: BaselineView[];
  canhBao: string[];
  ghiChu: string;
}

export interface QuantityLine {
  dongBoqKey: string;
  maDong: string | null;
  noiDung: string | null;
  donVi: string | null;
  keHoach: string;
  daXacNhan: string;
  khongPhanDinh: string;
  tyLePhanVan: number | null;
}

export interface ProgressTask {
  id: string;
  taskKey: string;
  ma: string;
  ten: string;
  chaId: string | null;
  cap: number;
  loai: TaskKind;
  gang: boolean;
  /** Đường găng do CPM tính. Thiếu thì không tô (máy chủ cũ). */
  gangTinh?: boolean;
  duThoiGianNgay?: number | null;
  hangMucId: string | null;
  batDau: string;
  ketThuc: string;
  thoiLuongNgay: number;
  baselineBatDau: string | null;
  baselineKetThuc: string | null;
  coTrongBaseline: boolean | null;
  lechKetThucNgay: number | null;
  cachTinh: ProgressMode;
  tyLeThucTePhanVan: number;
  tyLeKeHoachPhanVan: number;
  chenhLechPhanVan: number;
  mucCham: DelayLevel;
  quaHan: boolean;
  duKienKetThuc: string | null;
  batDauThucTe: string | null;
  ketThucThucTe: string | null;
  ngayThucTeTuNhatKy: boolean;
  mocHopDong: { id: string; ma: string | null; ten: string; ngayHienHanh: string; soNgayDaGiaHan: number; daDat: boolean; nguyCoTre: boolean } | null;
  khoiLuong: QuantityLine[];
  canhBao: string[];
  // M12-10 (docs/58 mục A.4.2): cột mới tại ngày xem — máy chủ tính, màn hình chỉ hiện (thiếu thì hiện "—").
  lechBatDauNgay?: number | null;
  soNgayDaQua?: number;
  soNgayDat?: number;
  chenhLechNgay?: number;
  khoiLuongKeHoach?: string | null;
  khoiLuongCanDat?: string | null;
  khoiLuongThucTe?: string | null;
  chenhLechKhoiLuong?: string | null;
  /** Tiền: `null` khi người xem không xem được đơn giá (che như BOQ). */
  thanhTienKeHoach?: string | number | null;
  thanhTienThucTe?: string | number | null;
  thanhTienConLai?: string | number | null;
}

export interface Progress {
  id: string;
  duAnId: string;
  hopDongId: string | null;
  ten: string;
  trangThai: ScheduleStatus;
  ngay: string;
  soVoi: { loai: 'BASELINE'; baseline: BaselineView } | { loai: 'KE_HOACH_HIEN_TAI'; baseline: null };
  /** M12-10: kiểu so đang dùng và câu mô tả (gồm tên baseline); có xem được cột tiền không. */
  kieuSo?: CompareKind;
  moTaKieuSo?: string;
  xemDuocTien?: boolean;
  nguong: { chamVangDiem: number; chamDoDiem: number };
  tongHop: { tyLeThucTePhanVan: number; tyLeKeHoachPhanVan: number; chenhLechPhanVan: number; soViecCham: number; soViecChamDo: number; soMocNguyCoTre: number; soViecDuongGang?: number };
  congViec: ProgressTask[];
  phuThuocViPham: { id: string; viecTruocId: string; viecTruoc: string; viecSauId: string; viecSau: string }[];
  canhBao: string[];
  ghiChu: string;
}

export interface ManualPercentRow {
  id: string;
  tyLePhanVan: number;
  ngay: string;
  ghiChu: string | null;
  nguoiGhiId: string | null;
  ghiLuc: string;
}

export const STATUS_LABELS: Record<ScheduleStatus, string> = { NHAP: 'Nháp', DANG_DUNG: 'Đang dùng', LUU_TRU: 'Lưu trữ' };
export const STATUS_TONE: Record<ScheduleStatus, Tone> = { NHAP: 'nhap', DANG_DUNG: 'dat', LUU_TRU: 'nhap' };
export const KIND_LABELS: Record<TaskKind, string> = { TOM_TAT: 'Việc tóm tắt', CONG_VIEC: 'Công việc', MOC: 'Mốc' };
export const MODE_LABELS: Record<ProgressMode, string> = {
  THEO_KHOI_LUONG: 'Theo khối lượng nhật ký đã xác nhận',
  NHAP_TAY: 'Nhập tay',
  THEO_VIEC_CON: 'Bình quân việc con theo thời lượng',
};
export const DEPENDENCY_LABELS: Record<DependencyView['kieu'], string> = {
  FS: 'xong rồi mới bắt đầu', SS: 'bắt đầu rồi mới bắt đầu', FF: 'xong rồi mới xong', SF: 'bắt đầu rồi mới xong',
};

/** Cách lấy % mà một loại việc được chọn (máy chủ là nơi quyết định; đây chỉ để hiện ô chọn). */
export function modesOf(kind: TaskKind): ProgressMode[] {
  if (kind === 'MOC') return ['NHAP_TAY'];
  return kind === 'TOM_TAT' ? ['THEO_VIEC_CON', 'NHAP_TAY'] : ['THEO_KHOI_LUONG', 'NHAP_TAY'];
}

/** Bản tiến độ mở sẵn khi vào trang: bản đang dùng đầu tiên; chưa có thì bản lập gần nhất. */
export function defaultSchedule(rows: readonly ScheduleRow[]): ScheduleRow | null {
  return rows.find((r) => r.trangThai === 'DANG_DUNG') ?? rows.at(-1) ?? null;
}

export function scheduleOption(row: ScheduleRow): string {
  return `${row.ten}${row.soHopDong ? ` — ${row.soHopDong}` : ''} (${STATUS_LABELS[row.trangThai]})`;
}

export function baselineOption(b: BaselineView): string {
  return `${b.ten}${b.trangThai === 'NHAP' ? ' (nháp, chưa duyệt)' : ''} — chụp ${formatDate(b.ngayChup)}`;
}

/** Câu nói rõ đang so với gì (docs/48 mục 4.4: so sánh luôn chỉ rõ đang so với baseline nào). */
export function comparedText(progress: Pick<Progress, 'soVoi'>): string {
  if (progress.soVoi.loai === 'KE_HOACH_HIEN_TAI') return 'Đang so với kế hoạch hiện tại (chưa có baseline đã duyệt).';
  const b = progress.soVoi.baseline;
  return `Đang so với ${b.ten}${b.trangThai === 'NHAP' ? ' (nháp, chưa duyệt)' : ''}, chụp ngày ${formatDate(b.ngayChup)}.`;
}

/** Chênh lệch phần vạn → "+21,67" / "−12,5" / "0" (điểm %). Chỉ ghép chữ, không tính lại. */
export function varianceText(bp: number): string {
  const text = formatRateBp(Math.abs(bp)).replace('%', '');
  return bp > 0 ? `+${text}` : bp < 0 ? `−${text}` : '0';
}

export function delayTone(task: Pick<ProgressTask, 'mucCham'>): 'loi' | 'cho' | undefined {
  return task.mucCham === 'DO' ? 'loi' : task.mucCham === 'VANG' ? 'cho' : undefined;
}

export function delayLabel(task: Pick<ProgressTask, 'mucCham' | 'quaHan'>): string | null {
  if (task.quaHan) return 'Quá ngày';
  return task.mucCham === 'DO' ? 'Chậm nhiều' : task.mucCham === 'VANG' ? 'Chậm' : null;
}

/** Các việc đang hiện: việc nằm dưới một việc tóm tắt đã thu gọn thì ẩn. Danh sách máy chủ trả đã xếp theo cây. */
export function visibleTasks<T extends { id: string; chaId: string | null }>(tasks: readonly T[], collapsed: ReadonlySet<string>): T[] {
  const hidden = new Set<string>();
  const out: T[] = [];
  for (const t of tasks) {
    if (t.chaId && (hidden.has(t.chaId) || collapsed.has(t.chaId))) hidden.add(t.id);
    else out.push(t);
  }
  return out;
}

// ---------------------------------------------------------------- Gantt (chỉ đổi ngày ra tọa độ)

export type GanttScale = 'ngay' | 'tuan' | 'thang';
export const SCALE_LABELS: Record<GanttScale, string> = { ngay: 'Ngày', tuan: 'Tuần', thang: 'Tháng' };
/** Số điểm ảnh của một ngày theo từng tỷ lệ. */
export const SCALE_PX: Record<GanttScale, number> = { ngay: 22, tuan: 7, thang: 2.4 };
export const GANTT_ROW = 40;
export const GANTT_HEAD = 44;

const DAY_MS = 86_400_000;
/** Ngày ISO → số ngày tính từ 01/01/1970 (số nguyên, theo UTC — máy chủ lưu ngày ở 00:00 UTC). */
export function dayNumber(iso: string): number {
  return Math.floor(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / DAY_MS);
}
const isoOf = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

export interface GanttRange {
  /** Ngày đầu và ngày cuối của trục (số ngày), đã nới mỗi bên vài ngày. */
  start: number;
  end: number;
}

/** Khoảng ngày của trục: phủ ngày kế hoạch, baseline, dự kiến kết thúc và ngày đang xem. */
export function ganttRange(tasks: readonly ProgressTask[], at: string): GanttRange {
  const days = [dayNumber(at)];
  for (const t of tasks) {
    days.push(dayNumber(t.batDau), dayNumber(t.ketThuc));
    if (t.baselineBatDau) days.push(dayNumber(t.baselineBatDau));
    if (t.baselineKetThuc) days.push(dayNumber(t.baselineKetThuc));
    if (t.duKienKetThuc) days.push(dayNumber(t.duKienKetThuc));
  }
  return { start: Math.min(...days) - 3, end: Math.max(...days) + 4 };
}

export interface GanttBar {
  id: string;
  row: number;
  kind: TaskKind;
  /** Thanh kế hoạch (ngày kết thúc tính trọn ngày). */
  x: number;
  width: number;
  /** Phần đã làm, theo % thực tế máy chủ trả. */
  doneWidth: number;
  /** Thanh baseline mảnh bên dưới (nếu việc có trong baseline đang so). */
  baseline: { x: number; width: number } | null;
  tone: 'loi' | 'cho' | undefined;
  critical: boolean;
  title: string;
}

export function ganttBars(tasks: readonly ProgressTask[], range: GanttRange, scale: GanttScale): GanttBar[] {
  const px = SCALE_PX[scale];
  const x = (iso: string) => (dayNumber(iso) - range.start) * px;
  const span = (from: string, to: string) => Math.max(px, (dayNumber(to) - dayNumber(from) + 1) * px);
  return tasks.map((t, row) => {
    const width = t.loai === 'MOC' ? 0 : span(t.batDau, t.ketThuc);
    const delay = delayLabel(t);
    return {
      id: t.id, row, kind: t.loai, x: x(t.batDau), width, doneWidth: Math.round((width * t.tyLeThucTePhanVan) / 100) / 100,
      baseline: t.baselineBatDau && t.baselineKetThuc ? { x: x(t.baselineBatDau), width: t.loai === 'MOC' ? 0 : span(t.baselineBatDau, t.baselineKetThuc) } : null,
      tone: delayTone(t), critical: t.gangTinh ?? t.gang,
      title: `${t.ma} ${t.ten}: ${t.loai === 'MOC' ? formatDate(t.batDau) : `${formatDate(t.batDau)} – ${formatDate(t.ketThuc)}`}, thực tế ${formatRateBp(t.tyLeThucTePhanVan)}, kế hoạch ${formatRateBp(t.tyLeKeHoachPhanVan)}${t.gangTinh ? ', đường găng' : ''}${t.gang && t.gangTinh === false ? ', cờ găng trong tệp' : ''}${delay ? `, ${delay.toLowerCase()}` : ''}`,
    };
  });
}

export interface GanttTick {
  x: number;
  label: string;
}

/** Vạch đầu tháng (nhãn "tháng/năm") trên trục. */
export function monthTicks(range: GanttRange, scale: GanttScale): GanttTick[] {
  const px = SCALE_PX[scale];
  const ticks: GanttTick[] = [];
  const first = new Date(range.start * DAY_MS);
  let y = first.getUTCFullYear();
  let m = first.getUTCMonth();
  for (;;) {
    const day = Math.floor(Date.UTC(y, m, 1) / DAY_MS);
    if (day > range.end) break;
    ticks.push({ x: Math.max(0, (day - range.start) * px), label: `${String(m + 1).padStart(2, '0')}/${y}` });
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  return ticks;
}

/** Vạch nhỏ: từng ngày (tỷ lệ Ngày), mỗi thứ Hai (tỷ lệ Tuần); tỷ lệ Tháng không có vạch nhỏ. */
export function minorTicks(range: GanttRange, scale: GanttScale): GanttTick[] {
  if (scale === 'thang') return [];
  const px = SCALE_PX[scale];
  const ticks: GanttTick[] = [];
  for (let day = range.start; day <= range.end; day += 1) {
    // 01/01/1970 là thứ Năm: (day + 3) % 7 === 0 là thứ Hai.
    if (scale === 'tuan' && (day + 3) % 7 !== 0) continue;
    ticks.push({ x: (day - range.start) * px, label: isoOf(day).slice(8, 10) });
  }
  return ticks;
}

export function ganttWidth(range: GanttRange, scale: GanttScale): number {
  return Math.ceil((range.end - range.start + 1) * SCALE_PX[scale]);
}

// ---------------------------------------------------------------- Ghi % tay, chụp baseline

/** Nội dung gửi khi ghi % bằng tay; ô % trống hoặc sai dạng thì ném lỗi tiếng Việt. */
export function toManualPercentPayload(form: { tyLe: string; ngay: string; ghiChu: string }): { tyLePhanVan: number; ngay?: string; ghiChu?: string } {
  const bp = parsePercentBp(form.tyLe, '% thực tế');
  if (bp === null) throw new Error('Phải ghi % thực tế.');
  return { tyLePhanVan: bp, ...(form.ngay ? { ngay: form.ngay } : {}), ...(form.ghiChu.trim() ? { ghiChu: form.ghiChu.trim() } : {}) };
}

/** Nội dung gửi khi chụp baseline. Từ baseline thứ hai phải có lý do (docs/48 mục 4.4) — báo ngay ở ô, máy chủ vẫn kiểm lại. */
export function toBaselinePayload(form: { ten: string; lyDo: string }, existingCount: number): { ten?: string; lyDo?: string } {
  if (existingCount > 0 && !form.lyDo.trim()) throw new Error('Từ baseline thứ hai trở đi phải ghi lý do chụp lại.');
  return { ...(form.ten.trim() ? { ten: form.ten.trim() } : {}), ...(form.lyDo.trim() ? { lyDo: form.lyDo.trim() } : {}) };
}

/** Đổi cách lấy % thực tế: máy chủ nhận cả công việc, nên gửi lại tên và ngày kế hoạch đang có (các phần khác giữ nguyên). */
export function toModePayload(task: Pick<ProgressTask, 'ten' | 'batDau' | 'ketThuc' | 'loai'>, mode: ProgressMode) {
  return { ten: task.ten, batDau: task.batDau.slice(0, 10), ...(task.loai === 'MOC' ? {} : { ketThuc: task.ketThuc.slice(0, 10) }), cachTinh: mode };
}

// ---------------------------------------------------------------- Nhập tệp

export type ImportField = 'stt' | 'wbs' | 'name' | 'level' | 'start' | 'end' | 'predecessors' | 'boq' | 'wbsNode' | 'key';
/** Các cột của tệp Excel theo mẫu: [trường, tên hiển thị, bắt buộc]. */
export const IMPORT_FIELDS: [ImportField, string, boolean][] = [
  ['stt', 'STT', false],
  ['wbs', 'Mã WBS', false],
  ['name', 'Tên công việc', true],
  ['level', 'Cấp', false],
  ['start', 'Bắt đầu', true],
  ['end', 'Kết thúc', false],
  ['predecessors', 'Việc trước', false],
  ['boq', 'Mã dòng BOQ', false],
  ['wbsNode', 'Mã hạng mục', false],
  ['key', 'Khóa (không sửa)', false],
];

export interface ImportPreview {
  tep: string;
  loai: 'MSP_XML' | 'EXCEL' | 'XER';
  trangTinh?: string;
  cacTrangTinh?: string[];
  dongTieuDe?: number;
  banGhep?: Partial<Record<ImportField, number>>;
  tieuDeCot?: (string | null)[];
  soViecTrongTep: number;
  soThem: number;
  soSua: number;
  soKhongDoi: number;
  viecVang: { id: string; ma: string | null; ten: string }[];
  xoaViecVang: boolean;
  loi: string[];
  canhBao: string[];
  boQua: string[];
  baseline0: { coTrongTep: boolean; seGhi: boolean; soDong: number };
  congViec: {
    dong: number;
    maNgoai: string | null;
    ma: string | null;
    ten: string;
    cap: number;
    loai: TaskKind;
    batDau: string;
    ketThuc: string;
    gang: boolean | null;
    hanhDong: 'THEM' | 'SUA' | 'GIU_NGUYEN';
    congViecId: string | null;
    baseline: { batDau: string; ketThuc: string } | null;
    viecTruoc: { dong: number; ten: string; kieu: string; doTre: number }[];
    goiY: { hangMuc: { id: string; ma: string; ten: string } | null; dongBoq: { dongBoqKey: string; ma: string | null; noiDung: string } | null };
  }[];
}

export interface ImportResult {
  lanNhapId: string;
  daThem: number;
  daSua: number;
  khongDoi: number;
  daXoa: number;
  giuVaDanhDau: number;
  daGhiBaseline0: boolean;
  canhBao: string[];
  boQua: string[];
}

export interface ImportRecord {
  id: string;
  loai: 'MSP_XML' | 'EXCEL' | 'XER';
  tep: string;
  tepId: string | null;
  soThem: number;
  soSua: number;
  soXoa: number;
  soGiuVaDanhDau: number;
  canhBao: string[];
  nguoiNhap: string | null;
  nhapLuc: string;
}

export const ACTION_LABELS: Record<ImportPreview['congViec'][number]['hanhDong'], string> = { THEM: 'Thêm mới', SUA: 'Sửa', GIU_NGUYEN: 'Không đổi' };
export const ACTION_TONE: Record<ImportPreview['congViec'][number]['hanhDong'], Tone> = { THEM: 'dat', SUA: 'cho', GIU_NGUYEN: 'nhap' };
export const FILE_KIND_LABELS: Record<ImportPreview['loai'], string> = { MSP_XML: 'Microsoft Project (XML)', EXCEL: 'Excel theo mẫu', XER: 'Primavera (.xer)' };

/** Việc trước dạng "3FS+2" như trong tệp mẫu (số dòng của việc trước, kiểu, độ trễ ngày làm việc). */
export function predecessorText(links: ImportPreview['congViec'][number]['viecTruoc']): string {
  return links.map((l) => `${l.dong}${l.kieu}${l.doTre > 0 ? `+${l.doTre}` : l.doTre < 0 ? l.doTre : ''}`).join('; ');
}

/** Chữ cột Excel theo chỉ số (0 → A, 26 → AA). */
export function columnName(index: number): string {
  let n = index + 1;
  let name = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    name = String.fromCharCode(65 + r) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

/** Câu kết quả sau khi ghi tệp. */
export function importResultText(r: ImportResult): string {
  const parts = [`thêm ${r.daThem}`, `sửa ${r.daSua}`, `không đổi ${r.khongDoi}`];
  if (r.daXoa) parts.push(`xóa ${r.daXoa} công việc không còn trong tệp`);
  if (r.giuVaDanhDau) parts.push(`giữ và đánh dấu ${r.giuVaDanhDau} công việc không còn trong tệp`);
  return `Đã ghi tệp vào bản tiến độ: ${parts.join(', ')}.${r.daGhiBaseline0 ? ' Baseline trong tệp đã ghi thành baseline nháp, cần người có quyền duyệt.' : ''}`;
}

// ---------------------------------------------------------------- M12-4b: sửa tay trên màn hình (docs/48 mục 5, ghi chú mục 11)
// Máy chủ là nơi kiểm (vòng lặp, việc cha hợp lệ, ngày thực tế…); ở đây chỉ kiểm điền đủ để báo ngay dưới ô.

export interface TaskForm {
  ten: string;
  ma: string;
  chaId: string;
  loai: 'CONG_VIEC' | 'MOC';
  batDau: string;
  ketThuc: string;
  hangMucId: string;
  gang: boolean;
  mocHopDongId: string;
  batDauThucTe: string;
  ketThucThucTe: string;
}

export const EMPTY_TASK_FORM: TaskForm = { ten: '', ma: '', chaId: '', loai: 'CONG_VIEC', batDau: '', ketThuc: '', hangMucId: '', gang: false, mocHopDongId: '', batDauThucTe: '', ketThucThucTe: '' };
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '');

export function taskToForm(t: ScheduleTaskView): TaskForm {
  return {
    ten: t.ten, ma: t.maWbs ?? '', chaId: t.chaId ?? '', loai: t.loai === 'MOC' ? 'MOC' : 'CONG_VIEC', batDau: day(t.batDau), ketThuc: t.loai === 'MOC' ? '' : day(t.ketThuc), hangMucId: t.hangMucId ?? '', gang: t.gang,
    mocHopDongId: t.mocHopDongId ?? '', batDauThucTe: day(t.batDauThucTe), ketThucThucTe: day(t.ketThucThucTe),
  };
}

/**
 * Nội dung gửi khi thêm hoặc sửa một công việc. `summary`: việc đang có việc con — loại và ngày do việc con quyết định nên
 * không gửi loại (máy chủ tự giữ là việc tóm tắt và lấy ngày theo việc con).
 */
export function toTaskPayload(form: TaskForm, summary = false) {
  if (!form.ten.trim()) throw new Error('Phải ghi tên công việc.');
  if (!form.batDau) throw new Error('Phải ghi ngày bắt đầu kế hoạch.');
  const milestone = !summary && form.loai === 'MOC';
  if (!milestone && !form.ketThuc) throw new Error('Phải ghi ngày kết thúc kế hoạch (mốc thì chọn loại Mốc).');
  if (!milestone && form.ketThuc < form.batDau) throw new Error('Ngày kết thúc kế hoạch không được trước ngày bắt đầu.');
  if (form.ketThucThucTe && !form.batDauThucTe) throw new Error('Có ngày kết thúc thực tế thì phải có ngày bắt đầu thực tế.');
  if (form.batDauThucTe && form.ketThucThucTe && form.ketThucThucTe < form.batDauThucTe) throw new Error('Ngày kết thúc thực tế không được trước ngày bắt đầu thực tế.');
  return {
    ten: form.ten.trim(), ma: form.ma.trim() || null, chaId: form.chaId || null, ...(summary ? {} : { loai: form.loai }), batDau: form.batDau, ...(milestone ? {} : { ketThuc: form.ketThuc }),
    hangMucId: form.hangMucId || null, gang: form.gang, mocHopDongId: form.mocHopDongId || null, batDauThucTe: form.batDauThucTe || null, ketThucThucTe: form.ketThucThucTe || null,
  };
}

/** Việc chọn làm việc cha được: không phải chính nó, không phải việc bên dưới nó, không phải mốc, không phải việc đang gắn dòng khối lượng. */
export function parentOptions(tasks: readonly ScheduleTaskView[], selfId: string | null): ScheduleTaskView[] {
  const below = new Set<string>(selfId ? [selfId] : []);
  // Danh sách đã xếp theo cây (cha đứng trước con) nên duyệt một lượt là đủ.
  for (const t of tasks) if (t.chaId && below.has(t.chaId)) below.add(t.id);
  return tasks.filter((t) => !below.has(t.id) && t.loai !== 'MOC' && t.khoiLuong.length === 0);
}

/** Độ trễ người dùng gõ ("2", "-1", trống = 0) → số ngày làm việc. */
export function parseLag(text: string): number {
  const value = text.trim();
  if (value === '') return 0;
  if (!/^[-+]?\d{1,4}$/.test(value)) throw new Error('Độ trễ phải là số nguyên ngày làm việc (âm là cho bắt đầu sớm hơn), ví dụ 2 hoặc -1.');
  return Number(value);
}

export function toDependencyPayload(form: { viecTruocId: string; kieu: DependencyView['kieu']; doTre: string }, taskId: string) {
  if (!form.viecTruocId) throw new Error('Phải chọn việc trước.');
  return { viecTruocId: form.viecTruocId, viecSauId: taskId, kieu: form.kieu, doTre: parseLag(form.doTre) };
}

export interface QuantityRow {
  dongBoqKey: string;
  khoiLuong: string;
}

export function quantityRows(task: Pick<ScheduleTaskView, 'khoiLuong'>): QuantityRow[] {
  return task.khoiLuong.map((q) => ({ dongBoqKey: q.dongBoqKey, khoiLuong: quantityToInput(q.khoiLuong) }));
}

/** Nội dung gửi khi ghi lại dòng khối lượng của công việc; ô khối lượng trống thì máy chủ lấy khối lượng BOQ (nếu dòng chỉ gắn một việc). */
export function toQuantitiesPayload(rows: readonly QuantityRow[]) {
  const seen = new Set<string>();
  return {
    dong: rows.map((r, i) => {
      if (!r.dongBoqKey) throw new Error(`Dòng ${i + 1}: phải chọn dòng BOQ.`);
      if (seen.has(r.dongBoqKey)) throw new Error(`Dòng ${i + 1}: dòng BOQ bị lặp.`);
      seen.add(r.dongBoqKey);
      const quantity = parseQuantityInput(r.khoiLuong, `Dòng ${i + 1}: khối lượng kế hoạch`);
      if (quantity !== null && /^0+(\.0+)?$/.test(quantity)) throw new Error(`Dòng ${i + 1}: khối lượng kế hoạch phải lớn hơn 0.`);
      return quantity === null ? { dongBoqKey: r.dongBoqKey } : { dongBoqKey: r.dongBoqKey, khoiLuong: quantity };
    }),
  };
}

export interface CalendarView {
  ngayLamViec: number[];
  ngayNghi: string[];
  nguonNgayNghi: 'DU_AN' | 'CHUNG';
}

const WEEKDAYS = ['Chủ nhật', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy'];
export function weekdaysText(days: readonly number[]): string {
  return [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAYS[d] ?? String(d)).join(', ');
}

/** Thêm một ngày nghỉ vào danh sách (không trùng, xếp tăng dần). */
export function addHoliday(days: readonly string[], date: string): string[] {
  if (!date) throw new Error('Phải chọn ngày nghỉ.');
  return [...new Set([...days, date])].sort();
}

export function toBaselineEditPayload(form: { ten: string; lyDo: string; thayDoiCanCuId: string }, seq: number) {
  if (!form.ten.trim()) throw new Error('Phải ghi tên baseline.');
  if (seq > 0 && !form.lyDo.trim()) throw new Error('Từ baseline thứ hai trở đi phải ghi lý do chụp lại.');
  return { ten: form.ten.trim(), lyDo: form.lyDo.trim(), thayDoiCanCuId: form.thayDoiCanCuId || null };
}


// ---------------------------------------------------------------- M12-11: cột tùy chỉnh, kiểu so, kéo thả, lịch sử chỉnh (docs/58 mục A.4.2, A.4.3, A.6 số 1)
// Mọi số trong cột do máy chủ tính (M12-10). Kéo thả ở đây chỉ đổi số điểm ảnh ra số ngày lịch; máy chủ làm tròn về ngày làm việc,
// tính cảnh báo (phụ thuộc, trễ mốc hợp đồng M11 — PL-27, CHUA-DOI-CHIEU), và chỉ ghi khi người dùng bấm Lưu trong hộp xác nhận.

export const COMPARE_KINDS = ['HIEN_TAI_THUC_TE', 'HIEN_TAI_BASELINE', 'BASELINE_THUC_TE'] as const;
export type CompareKind = (typeof COMPARE_KINDS)[number];
export const COMPARE_KIND_LABELS: Record<CompareKind, string> = {
  HIEN_TAI_THUC_TE: 'Kế hoạch hiện tại so với thực tế',
  HIEN_TAI_BASELINE: 'Kế hoạch hiện tại so với baseline',
  BASELINE_THUC_TE: 'Baseline so với thực tế',
};

/** Mã cột của bảng tiến độ — trùng với danh sách của máy chủ (`SCHEDULE_COLUMNS`, mã bảng `tien-do`). */
export const SCHEDULE_TABLE_CODE = 'tien-do';
export const SCHEDULE_COLUMN_LABELS = {
  ma: 'Mã',
  ten: 'Công việc',
  batDau: 'Bắt đầu',
  ketThuc: 'Kết thúc',
  thoiLuong: 'Thời lượng (ngày)',
  baselineBatDau: 'Bắt đầu baseline',
  baselineKetThuc: 'Kết thúc baseline',
  lechBatDau: 'Lệch bắt đầu (ngày)',
  lechKetThuc: 'Lệch kết thúc (ngày)',
  tyLeKeHoach: 'Kế hoạch %',
  tyLeThucTe: 'Thực tế %',
  chenhLech: 'Chênh (điểm %)',
  soNgayDaQua: 'Số ngày đã qua',
  khoiLuongKeHoach: 'KL kế hoạch',
  khoiLuongCanDat: 'KL cần đạt đến ngày xem',
  khoiLuongThucTe: 'KL thực tế',
  chenhLechKhoiLuong: 'Chênh lệch KL',
  soNgayDat: 'Số ngày đạt theo KL',
  chenhLechNgay: 'Chênh lệch ngày',
  thanhTienKeHoach: 'Thành tiền kế hoạch',
  thanhTienThucTe: 'Thành tiền thực tế',
  thanhTienConLai: 'Thành tiền còn lại',
  duKienKetThuc: 'Dự kiến kết thúc',
  mocHopDong: 'Mốc hợp đồng',
} as const;
export type ScheduleColumn = keyof typeof SCHEDULE_COLUMN_LABELS;
export const SCHEDULE_COLUMNS = Object.keys(SCHEDULE_COLUMN_LABELS) as ScheduleColumn[];
/** Cột tiền: chỉ hiện khi máy chủ báo người xem được đơn giá (`xemDuocTien`). */
export const MONEY_COLUMNS: readonly ScheduleColumn[] = ['thanhTienKeHoach', 'thanhTienThucTe', 'thanhTienConLai'];
/** Dùng khi chưa đọc được tùy chỉnh cột (máy chủ trả cột mặc định của cấu hình `tienDo.cotMacDinh`). */
export const FALLBACK_COLUMNS: readonly ScheduleColumn[] = ['ma', 'ten', 'batDau', 'ketThuc', 'thoiLuong', 'tyLeKeHoach', 'tyLeThucTe', 'chenhLech', 'khoiLuongCanDat', 'chenhLechKhoiLuong', 'chenhLechNgay'];

export interface ColumnPreference {
  maBang: string;
  cot: string[];
  macDinh: boolean;
  cotMacDinh: string[];
  cotCoThe: string[];
}

const isColumn = (c: string): c is ScheduleColumn => Object.prototype.hasOwnProperty.call(SCHEDULE_COLUMN_LABELS, c);

/** Cột sẽ hiện: theo thứ tự người dùng chọn, bỏ mã lạ; "Công việc" luôn có (chỗ mở/thu gọn cây); cột tiền bỏ khi không xem được. */
export function shownColumns(chosen: readonly string[] | null | undefined, canSeeMoney: boolean): ScheduleColumn[] {
  const base = (chosen && chosen.length ? chosen : FALLBACK_COLUMNS).filter(isColumn);
  const cols = [...new Set(base.includes('ten') ? base : ['ten' as ScheduleColumn, ...base])];
  return cols.filter((c) => canSeeMoney || !MONEY_COLUMNS.includes(c));
}

/** Đưa cột ở vị trí `index` lên (-1) hoặc xuống (+1); ra ngoài danh sách thì giữ nguyên. */
export function moveColumn<T>(cols: readonly T[], index: number, step: -1 | 1): T[] {
  const target = index + step;
  if (index < 0 || index >= cols.length || target < 0 || target >= cols.length) return [...cols];
  const next = [...cols];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Danh sách gửi khi lưu cột: giữ thứ tự đang sắp, chỉ các cột được đánh dấu; phải còn ít nhất một cột ngoài "Công việc". */
export function toColumnsPayload(order: readonly ScheduleColumn[], checked: ReadonlySet<string>): { cot: ScheduleColumn[] } {
  const cot = order.filter((c) => c === 'ten' || checked.has(c));
  if (cot.length < 2) throw new Error('Chọn ít nhất một cột ngoài cột Công việc.');
  return { cot };
}

/** Số ngày có dấu: "+2", "−3", "0"; thiếu thì "—". */
export function signedDays(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : '0';
}

export type DragMode = 'move' | 'end';
const isoDay = (iso: string) => iso.slice(0, 10);
const shiftDay = (iso: string, days: number) => isoOf(dayNumber(iso) + days);

/** Số ngày lịch ứng với quãng kéo theo tỷ lệ Gantt (làm tròn đến ngày gần nhất). */
export function dragDays(dx: number, scale: GanttScale): number {
  const days = Math.round(dx / SCALE_PX[scale]);
  return Object.is(days, -0) ? 0 : days;
}

/**
 * Ngày mới khi thả: dời cả thanh (`move`) thì dời cả hai ngày; kéo mép phải (`end`) thì chỉ đổi ngày kết thúc, không trước ngày bắt
 * đầu. Mốc chỉ dời được. Việc tóm tắt không kéo được (trả `null`). Máy chủ còn làm tròn về ngày làm việc.
 */
export function dragDates(task: Pick<ProgressTask, 'loai' | 'batDau' | 'ketThuc'>, mode: DragMode, days: number): { batDau: string; ketThuc?: string } | null {
  if (task.loai === 'TOM_TAT' || days === 0) return null;
  if (task.loai === 'MOC') return mode === 'move' ? { batDau: shiftDay(task.batDau, days) } : null;
  if (mode === 'move') return { batDau: shiftDay(task.batDau, days), ketThuc: shiftDay(task.ketThuc, days) };
  const end = shiftDay(task.ketThuc, days);
  return { batDau: isoDay(task.batDau), ketThuc: end < isoDay(task.batDau) ? isoDay(task.batDau) : end };
}

export interface ChangeWarning {
  loai: 'PHU_THUOC' | 'TRE_MOC' | 'NGOAI_THOI_HAN';
  noiDung: string;
  doiTuongId: string | null;
}

/** Hộp xác nhận kéo thả máy chủ trả (`POST /cong-viec-tien-do/:id/keo-tha`). */
export interface DragBox {
  congViecId: string;
  taskKey: string;
  ten: string;
  loai: TaskKind;
  daLamTronNgayLamViec: boolean;
  canLyDo: boolean;
  cu: { batDau: string; ketThuc: string; thoiLuongNgay: number };
  moi: { batDau: string; ketThuc: string; thoiLuongNgay: number };
  canhBao: ChangeWarning[];
  xemTruoc: boolean;
  daLuu: boolean;
  lichSuId: string | null;
}

export interface ScheduleChangeRow {
  id: string;
  taskKey: string;
  tenCongViec: string;
  kieu: 'KEO_THA' | 'SUA_FORM' | 'NHAP_TEP' | 'DE_XUAT_DICH';
  cu: { batDau: string; ketThuc: string; thoiLuongNgay: number | null };
  moi: { batDau: string; ketThuc: string; thoiLuongNgay: number | null };
  lyDo: string | null;
  canhBao: ChangeWarning[];
  nguoiChinhId: string | null;
  nguoiChinh: string | null;
  luc: string;
}

export const CHANGE_KIND_LABELS: Record<ScheduleChangeRow['kieu'], string> = { KEO_THA: 'Kéo thả trên Gantt', SUA_FORM: 'Sửa bằng form', NHAP_TEP: 'Nhập tệp', DE_XUAT_DICH: 'Duyệt đề xuất dời việc kế tiếp' };

/** "02/11/2026 – 14/11/2026 (12 ngày)"; mốc chỉ một ngày. */
export function rangeText(r: { batDau: string; ketThuc: string; thoiLuongNgay?: number | null }, kind?: TaskKind): string {
  const dates = kind === 'MOC' || isoDay(r.batDau) === isoDay(r.ketThuc) ? formatDate(r.batDau) : `${formatDate(r.batDau)} – ${formatDate(r.ketThuc)}`;
  return r.thoiLuongNgay === null || r.thoiLuongNgay === undefined || kind === 'MOC' ? dates : `${dates} (${r.thoiLuongNgay} ngày làm việc)`;
}

/** Nội dung gửi khi lưu kéo thả; bản cần lý do mà chưa ghi thì báo ngay (máy chủ vẫn kiểm lại). */
export function toDragPayload(dates: { batDau: string; ketThuc?: string }, lyDo: string, required: boolean) {
  const reason = lyDo.trim();
  if (required && !reason) throw new Error('Bản tiến độ đang dùng: phải ghi lý do khi đổi ngày kế hoạch.');
  return { ...dates, ...(reason ? { lyDo: reason } : {}) };
}

/** Ngày kế hoạch trong form khác ngày đang có (mốc chỉ so ngày bắt đầu). */
export function datesChanged(task: Pick<ScheduleTaskView, 'loai' | 'batDau' | 'ketThuc'>, form: Pick<TaskForm, 'loai' | 'batDau' | 'ketThuc'>): boolean {
  if (task.loai === 'TOM_TAT') return false;
  if (form.batDau !== isoDay(task.batDau)) return true;
  return form.loai !== 'MOC' && form.ketThuc !== isoDay(task.ketThuc);
}
