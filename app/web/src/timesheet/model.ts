// M13-3 (docs/49 mục 6.1): kiểu dữ liệu, nhãn và hàm thuần của màn hình chấm công.
// Giao diện KHÔNG tự quyết lỗi chặn, cảnh báo, PL-52 hay quy đổi công: những thứ đó máy chủ trả về (M13-2). Ở đây chỉ đổi giữa
// "giờ" người dùng bấm (bước 0,5 giờ) và "phút" máy chủ nhận, gộp/tách dòng phân bổ, và hiện số giờ còn chưa phân bổ để người lập
// thấy ngay trước khi gửi (máy chủ vẫn kiểm lại và chặn).
import type { Tone } from '../components/ui';
import { parseQuantityInput, quantityToInput, type Shift } from '../diary/model';

export const TIMESHEET_TABS = [
  ['the', 'Thẻ chấm công'],
  ['vi-tri', 'Vào / ra'],
  ['bang-cong', 'Bảng công tháng'],
  ['theo-cong-viec', 'Theo dòng công việc'],
] as const;
export type TimesheetTab = (typeof TIMESHEET_TABS)[number][0];
export const isTimesheetTab = (value: string | undefined): value is TimesheetTab => TIMESHEET_TABS.some(([code]) => code === value);

export type Attendance = 'CO_MAT' | 'VANG_CO_PHEP' | 'VANG_KHONG_PHEP' | 'NGHI_OM' | 'DIEU_DI';
export const ATTENDANCE_LABELS: Record<Attendance, string> = { CO_MAT: 'Có mặt', VANG_CO_PHEP: 'Vắng có phép', VANG_KHONG_PHEP: 'Vắng không phép', NGHI_OM: 'Nghỉ ốm', DIEU_DI: 'Điều đi nơi khác' };
/** Tên ca của giá trị cũ; GL-2b: thẻ mới hiện tên ca theo danh mục (`tenCa`, xem ../shifts). */
export const SHIFT_LABELS: Record<string, string> = { CA_NGAY: 'Ca ngày', CA_DEM: 'Ca đêm', CA_1: 'Ca 1', CA_2: 'Ca 2', CA_3: 'Ca 3' };
/** Tên ca của một thẻ: tên theo danh mục do máy chủ trả, không có thì theo giá trị ca. */
export const sheetShiftName = (s: { ca: string; tenCa?: string }) => s.tenCa ?? SHIFT_LABELS[s.ca] ?? s.ca;
export const SHEET_STATUS_LABELS: Record<string, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', TU_CHOI: 'Bị từ chối' };
export const SHEET_STATUS_TONE: Record<string, Tone> = { NHAP: 'nhap', CHO_DUYET: 'cho', DA_DUYET: 'dat', TU_CHOI: 'loi' };

/** Bước tăng giảm giờ trên điện thoại (docs/49 mục 6.1): 0,5 giờ. */
export const STEP_MINUTES = 30;

export interface WorkerEntry {
  congNhanId: string;
  ma: string | null;
  hoTen: string | null;
  coMat: Attendance;
  gioVao: string;
  gioRa: string;
  phutThuong: number;
  phutLamThem: number;
  ghiChu: string;
}

/** Một dòng phân bổ trên màn hình: một dòng công việc, một nhóm người, cùng số giờ cho mỗi người. Gửi lên tách thành từng người. */
export interface AllocationRow {
  hangMucId: string;
  dongBoqKey: string;
  congViecTienDoId: string;
  moTa: string;
  congNhanIds: string[];
  phutThuong: number;
  phutLamThem: number;
}

export interface QuantityRow {
  hangMucId: string;
  dongBoqKey: string;
  moTa: string;
  khoiLuong: string;
  donVi: string;
}

/** M13-4b (docs/49 mục 3.2, 6.1): một dòng giờ máy — máy, người vận hành, dòng công việc (tùy chọn), giờ chạy, giờ chờ có lý do, số đồng hồ. */
export interface MachineLineRow {
  mayId: string;
  nguoiVanHanhId: string;
  hangMucId: string;
  dongBoqKey: string;
  /** Giữ nguyên khi sửa thẻ đã có (màn hình chưa chọn được công việc tiến độ). */
  congViecTienDoId: string;
  moTa: string;
  dongHoDau: string;
  dongHoCuoi: string;
  phutChay: number;
  phutCho: number;
  lyDoCho: string;
}

export interface TimesheetContent {
  congNhan: WorkerEntry[];
  phanBo: AllocationRow[];
  khoiLuong: QuantityRow[];
  /** Nháp lưu trong máy trước M13-4b không có trường này: đọc bằng `machinesOf`. */
  may?: MachineLineRow[];
  ghiChu: string;
}

export const emptyTimesheetContent = (): TimesheetContent => ({ congNhan: [], phanBo: [], khoiLuong: [], may: [], ghiChu: '' });
export const emptyMachineLine = (): MachineLineRow => ({ mayId: '', nguoiVanHanhId: '', hangMucId: '', dongBoqKey: '', congViecTienDoId: '', moTa: '', dongHoDau: '', dongHoCuoi: '', phutChay: 0, phutCho: 0, lyDoCho: '' });
export const machinesOf = (content: TimesheetContent): MachineLineRow[] => content.may ?? [];

/** Máy chọn được trên thẻ: máy còn dùng (chưa ngừng dùng, chưa trả) — máy chủ cũng chặn. Danh sách do máy chủ trả. */
export interface MachineOption {
  id: string;
  ma: string;
  ten: string;
  loaiMay: string;
  cachDo: 'GIO_MAY' | 'CA' | 'KM';
  trangThai: string;
  dieuKienSuDung?: { duDieuKienSuDung: boolean; nhan: string; lyDo: string[] } | null;
}
export const usableMachines = (list: readonly MachineOption[]) => list.filter((m) => m.trangThai !== 'NGUNG_DUNG' && m.trangThai !== 'DA_TRA');
export const MACHINE_STATUS_LABELS: Record<string, string> = { SAN_SANG: 'Sẵn sàng', DANG_LAM: 'Đang làm', HONG: 'Hỏng', DANG_SUA: 'Đang sửa', NGUNG_DUNG: 'Ngừng dùng', DA_TRA: 'Đã trả' };
export const emptyQuantity = (): QuantityRow => ({ hangMucId: '', dongBoqKey: '', moTa: '', khoiLuong: '', donVi: '' });

/** Phút → chữ giờ kiểu Việt Nam: 480 → "8", 510 → "8,5", 495 → "8,25". */
export function hoursText(minutes: number): string {
  const sign = minutes < 0 ? '-' : '';
  const abs = Math.abs(minutes);
  const whole = Math.floor(abs / 60);
  const rest = abs % 60;
  if (rest === 0) return `${sign}${whole}`;
  return `${sign}${whole},${String(Math.round((rest / 60) * 100)).padStart(2, '0').replace(/0+$/, '')}`;
}

/** Chữ giờ người dùng gõ ("8", "8,5", "8.25") → phút nguyên. Trống là 0. Sai dạng thì báo lỗi tiếng Việt. */
export function parseHours(text: string, fieldName: string): number {
  const t = text.trim().replace(',', '.');
  if (t === '') return 0;
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) throw new Error(`${fieldName}: ghi số giờ, ví dụ 8 hoặc 8,5.`);
  const minutes = Math.round(Number(t) * 60);
  if (minutes > 1440) throw new Error(`${fieldName}: không quá 24 giờ.`);
  return minutes;
}

/** Tăng giảm 0,5 giờ, không âm, không quá 24 giờ. */
export const stepMinutes = (value: number, delta: number) => Math.min(1440, Math.max(0, value + delta));

/** Công nhân của tổ → dòng chấm công mặc định: có mặt, giờ thường = số giờ một công của cấu hình. */
export function workerEntryOf(w: { id: string; ma: string | null; hoTen: string | null }, minutesPerWorkday: number): WorkerEntry {
  return { congNhanId: w.id, ma: w.ma, hoTen: w.hoTen, coMat: 'CO_MAT', gioVao: '', gioRa: '', phutThuong: minutesPerWorkday, phutLamThem: 0, ghiChu: '' };
}

/** Đổi có mặt/vắng bằng một chạm: vắng thì giờ về 0 (máy chủ chặn "vắng mà có giờ"), có mặt lại thì lấy giờ mặc định. */
export function toggleAttendance(entry: WorkerEntry, minutesPerWorkday: number): WorkerEntry {
  return entry.coMat === 'CO_MAT' ? { ...entry, coMat: 'VANG_KHONG_PHEP', phutThuong: 0, phutLamThem: 0, gioVao: '', gioRa: '' } : { ...entry, coMat: 'CO_MAT', phutThuong: minutesPerWorkday };
}

export interface Unallocated {
  congNhanId: string;
  hoTen: string;
  /** Giờ chấm trừ giờ đã phân bổ (dương: còn thiếu; âm: phân bổ quá). */
  phutThuong: number;
  phutLamThem: number;
}

/**
 * Giờ còn chưa phân bổ của từng người có giờ hoặc có dòng phân bổ. Chỉ để hiện cho người lập (đỏ khi lệch); máy chủ mới là nơi chặn
 * (M13-2: tổng phân bổ phải bằng đúng giờ thường và giờ làm thêm đã chấm của từng người, sai lệch 0).
 */
export function unallocated(content: TimesheetContent): Unallocated[] {
  return content.congNhan
    .map((w) => {
      const rows = content.phanBo.filter((r) => r.congNhanIds.includes(w.congNhanId));
      return {
        congNhanId: w.congNhanId,
        hoTen: w.hoTen ?? w.ma ?? 'Công nhân',
        phutThuong: w.phutThuong - rows.reduce((s, r) => s + r.phutThuong, 0),
        phutLamThem: w.phutLamThem - rows.reduce((s, r) => s + r.phutLamThem, 0),
      };
    })
    .filter((u, i) => u.phutThuong !== 0 || u.phutLamThem !== 0 || content.congNhan[i].phutThuong + content.congNhan[i].phutLamThem > 0);
}

export const isBalanced = (u: Unallocated) => u.phutThuong === 0 && u.phutLamThem === 0;

/** Dòng phân bổ mới: cả tổ đang có mặt; giờ lấy số giờ thường chung của tổ nếu mọi người như nhau, không thì để 0. */
export function newAllocation(content: TimesheetContent): AllocationRow {
  const present = content.congNhan.filter((w) => w.coMat === 'CO_MAT');
  const used = (id: string) => content.phanBo.filter((r) => r.congNhanIds.includes(id)).reduce((s, r) => s + r.phutThuong, 0);
  const left = [...new Set(present.map((w) => w.phutThuong - used(w.congNhanId)))];
  return { hangMucId: '', dongBoqKey: '', congViecTienDoId: '', moTa: '', congNhanIds: present.map((w) => w.congNhanId), phutThuong: left.length === 1 && left[0] > 0 ? left[0] : 0, phutLamThem: 0 };
}

const nul = (v: string) => (v.trim() === '' ? null : v.trim());

/** Nội dung form → dữ liệu gửi máy chủ (đúng lược đồ của M13-2). Thiếu, sai dạng thì báo lỗi tiếng Việt, không gửi. */
export function toTimesheetPayload(content: TimesheetContent): Record<string, unknown> {
  if (content.congNhan.length === 0) throw new Error('Thẻ chưa có công nhân nào. Hãy chọn tổ có công nhân.');
  const phanBo = content.phanBo.flatMap((r, i) => {
    if (!r.hangMucId && !r.dongBoqKey && !r.congViecTienDoId) throw new Error(`Dòng phân bổ ${i + 1}: chọn hạng mục hoặc dòng BOQ.`);
    if (r.congNhanIds.length === 0) throw new Error(`Dòng phân bổ ${i + 1}: chọn ít nhất một người.`);
    if (r.phutThuong + r.phutLamThem === 0) throw new Error(`Dòng phân bổ ${i + 1}: chưa có giờ.`);
    return r.congNhanIds.map((id) => ({ congNhanId: id, hangMucId: nul(r.hangMucId), dongBoqKey: nul(r.dongBoqKey), congViecTienDoId: nul(r.congViecTienDoId), moTa: nul(r.moTa), phutThuong: r.phutThuong, phutLamThem: r.phutLamThem }));
  });
  const khoiLuong = content.khoiLuong.map((q, i) => {
    if (!q.hangMucId && !q.dongBoqKey) throw new Error(`Dòng khối lượng ${i + 1}: chọn hạng mục hoặc dòng BOQ.`);
    const value = parseQuantityInput(q.khoiLuong, `Khối lượng dòng ${i + 1}`);
    if (value === null) throw new Error(`Dòng khối lượng ${i + 1}: chưa ghi khối lượng.`);
    return { hangMucId: nul(q.hangMucId), dongBoqKey: nul(q.dongBoqKey), moTa: nul(q.moTa), khoiLuong: value, donVi: nul(q.donVi) };
  });
  const may = machinesOf(content).map((m, i) => {
    if (!m.mayId) throw new Error(`Dòng máy ${i + 1}: chọn máy.`);
    if (m.phutChay + m.phutCho === 0) throw new Error(`Dòng máy ${i + 1}: chưa có giờ chạy hoặc giờ chờ.`);
    if (m.phutCho > 0 && !m.lyDoCho.trim()) throw new Error(`Dòng máy ${i + 1}: có giờ chờ thì phải chọn lý do chờ.`);
    return {
      mayId: m.mayId, nguoiVanHanhId: nul(m.nguoiVanHanhId), hangMucId: nul(m.hangMucId), dongBoqKey: nul(m.dongBoqKey), congViecTienDoId: nul(m.congViecTienDoId), moTa: nul(m.moTa),
      dongHoDau: parseQuantityInput(m.dongHoDau, `Đồng hồ đầu ca dòng máy ${i + 1}`), dongHoCuoi: parseQuantityInput(m.dongHoCuoi, `Đồng hồ cuối ca dòng máy ${i + 1}`),
      phutChay: m.phutChay, phutCho: m.phutCho, lyDoCho: m.phutCho > 0 ? m.lyDoCho.trim() : null,
    };
  });
  return {
    ghiChu: nul(content.ghiChu),
    may,
    congNhan: content.congNhan.map((w) => ({ congNhanId: w.congNhanId, coMat: w.coMat, gioVao: nul(w.gioVao), gioRa: nul(w.gioRa), phutThuong: w.phutThuong, phutLamThem: w.phutLamThem, ghiChu: nul(w.ghiChu) })),
    phanBo,
    khoiLuong,
  };
}

// ---------------------------------------------------------------- Dữ liệu máy chủ trả về

export interface SheetSummary {
  id: string;
  ngay: string;
  ca: Shift;
  /** GL-2: mã ca, tên ca theo danh mục cấu hình (máy chủ cũ có thể chưa trả). */
  maCa?: string;
  tenCa?: string;
  toDoiId: string;
  tenToDoi: string | null;
  trangThai: string;
  nguoiLapId: string;
  nguoiLap: string | null;
  soCongNhan: number;
  tongPhutThuong: number;
  tongPhutLamThem: number;
  laDinhChinh: boolean;
  conHieuLuc: boolean;
}

export interface SheetDetail {
  id: string;
  duAnId: string;
  ngay: string;
  ca: Shift;
  /** GL-2: mã ca, tên ca theo danh mục cấu hình (máy chủ cũ có thể chưa trả). */
  maCa?: string;
  tenCa?: string;
  toDoiId: string;
  tenToDoi: string | null;
  trangThai: string;
  nguoiLapId: string;
  nguoiLap: string | null;
  nguoiDuyet: string | null;
  duyetLuc: string | null;
  nguoiTuChoi: string | null;
  lyDoTuChoi: string | null;
  dinhChinhChoId: string | null;
  lyDoDinhChinh: string | null;
  conHieuLuc: boolean;
  dinhChinhBoi: { id: string; status: string; correctionReason: string | null }[];
  ghiChu: string | null;
  khoaDongBo: string;
  phutMotCong: number;
  congNhan: { congNhanId: string; ma: string | null; hoTen: string | null; nghe: string | null; coMat: Attendance; gioVao: string | null; gioRa: string | null; phutThuong: number; phutLamThem: number; ghiChu: string | null; congThuong: string; congLamThem: string }[];
  phanBo: { congNhanId: string; hoTen: string | null; hangMucId: string | null; dongBoqKey: string | null; congViecTienDoId: string | null; moTa: string | null; phutThuong: number; phutLamThem: number }[];
  khoiLuong: { hangMucId: string | null; dongBoqKey: string | null; congViecTienDoId: string | null; moTa: string | null; khoiLuong: string; donVi: string | null }[];
  /** M13-4: giờ máy (thẻ cũ có thể không có). */
  may?: { mayId: string; maMay: string | null; tenMay: string | null; cachDo: string | null; nguoiVanHanhId: string | null; nguoiVanHanh: string | null; hangMucId: string | null; dongBoqKey: string | null; congViecTienDoId: string | null; moTa: string | null; dongHoDau: string | null; dongHoCuoi: string | null; phutChay: number; phutCho: number; lyDoCho: string | null }[];
  loi: string[];
  canhBao: string[];
  gioLamThem: { coNguong: boolean; thongBao: string | null };
  /** GY-0053: cách ghi chi phí của tổ (THEO_CONG, KHONG_GHI); thẻ cũ có thể không có. */
  cheDoChiPhiToDoi?: string | null;
  kiemTraPhapLy: { maQuyTac: string; ketQua: string; noiDung: string }[];
}

/** Thẻ trên máy chủ → nội dung form (sửa nháp, đính chính). Dòng phân bổ cùng dòng công việc, cùng giờ thì gộp lại một dòng. */
export function contentFromSheet(sheet: SheetDetail): TimesheetContent {
  const rows: AllocationRow[] = [];
  for (const l of sheet.phanBo) {
    const found = rows.find((r) => r.hangMucId === (l.hangMucId ?? '') && r.dongBoqKey === (l.dongBoqKey ?? '') && r.congViecTienDoId === (l.congViecTienDoId ?? '') && r.moTa === (l.moTa ?? '') && r.phutThuong === l.phutThuong && r.phutLamThem === l.phutLamThem);
    if (found) found.congNhanIds.push(l.congNhanId);
    else rows.push({ hangMucId: l.hangMucId ?? '', dongBoqKey: l.dongBoqKey ?? '', congViecTienDoId: l.congViecTienDoId ?? '', moTa: l.moTa ?? '', congNhanIds: [l.congNhanId], phutThuong: l.phutThuong, phutLamThem: l.phutLamThem });
  }
  return {
    ghiChu: sheet.ghiChu ?? '',
    congNhan: sheet.congNhan.map((w) => ({ congNhanId: w.congNhanId, ma: w.ma, hoTen: w.hoTen, coMat: w.coMat, gioVao: w.gioVao ?? '', gioRa: w.gioRa ?? '', phutThuong: w.phutThuong, phutLamThem: w.phutLamThem, ghiChu: w.ghiChu ?? '' })),
    phanBo: rows,
    khoiLuong: sheet.khoiLuong.map((q) => ({ hangMucId: q.hangMucId ?? '', dongBoqKey: q.dongBoqKey ?? '', moTa: q.moTa ?? '', khoiLuong: quantityToInput(q.khoiLuong), donVi: q.donVi ?? '' })),
    may: (sheet.may ?? []).map((m) => ({
      mayId: m.mayId, nguoiVanHanhId: m.nguoiVanHanhId ?? '', hangMucId: m.hangMucId ?? '', dongBoqKey: m.dongBoqKey ?? '', congViecTienDoId: m.congViecTienDoId ?? '', moTa: m.moTa ?? '', dongHoDau: quantityToInput(m.dongHoDau), dongHoCuoi: quantityToInput(m.dongHoCuoi),
      phutChay: m.phutChay, phutCho: m.phutCho, lyDoCho: m.lyDoCho ?? '',
    })),
  };
}

export interface MonthReport {
  duAn: string;
  thang: string;
  ngay: string[];
  soThe: number;
  congNhan: { congNhanId: string; ma: string | null; hoTen: string | null; toDoiId: string; tenToDoi: string | null; theoNgay: Record<string, string>; tongCong: string; tongCongLamThem: string; tongPhutThuong: number; tongPhutLamThem: number; vuotPL52: string[] }[];
  theoDongCongViec: { hangMucId: string | null; hangMuc: string | null; dongBoqKey: string | null; dongBoq: string | null; congViecTienDoId: string | null; congViecTienDo: string | null; moTa: string | null; phutThuong: number; phutLamThem: number; cong: string }[];
  tong: { cong: string; congLamThem: string; phutLamThem: number; congTheoDong: string };
  gioLamThem: { coNguong: boolean; thongBao: string | null; soNguoiVuot: number };
  gioMay: string;
}

/** Công dạng "1.0000" → "1"; "0.5000" → "0,5" (chỉ để hiện, không tính). */
export function workdayText(value: string | null | undefined): string {
  if (!value) return '';
  const [whole, frac = ''] = value.split('.');
  const f = frac.replace(/0+$/, '');
  return f ? `${whole},${f}` : whole;
}

/** Tháng hiện tại theo giờ Việt Nam, dạng YYYY-MM. */
export function currentMonth(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 7);
}

/** Thẻ chấm công nhóm theo tổ (bảng công tháng hiện từng tổ một khối). */
export function groupByCrew<T extends { toDoiId: string; tenToDoi: string | null }>(rows: readonly T[]): { toDoiId: string; tenToDoi: string; rows: T[] }[] {
  const out: { toDoiId: string; tenToDoi: string; rows: T[] }[] = [];
  for (const r of rows) {
    let g = out.find((x) => x.toDoiId === r.toDoiId);
    if (!g) {
      g = { toDoiId: r.toDoiId, tenToDoi: r.tenToDoi ?? 'Tổ đội', rows: [] };
      out.push(g);
    }
    g.rows.push(r);
  }
  return out;
}

/**
 * GY-0053 (M13-9, docs/49 mục 4.9): tổ không ghi chi phí theo công (tổ khoán, tổ thầu phụ) thì thẻ duyệt xong không vào Sổ chi phí
 * phần nhân công và không vào mục "Chưa có đơn giá" — chi phí đi qua hợp đồng khoán, hợp đồng giao thầu. Giờ máy của 368 vẫn ghi.
 * Trả câu báo cho trang thẻ chấm công; tổ ghi theo công hoặc chưa biết thì không báo.
 */
export function crewCostNotice(costMode: string | null | undefined): string | null {
  if (costMode !== 'KHONG_GHI') return null;
  return 'Tổ này không ghi chi phí nhân công theo công (tổ khoán, tổ thầu phụ): chi phí của tổ đi qua hợp đồng khoán hoặc hợp đồng giao thầu. Thẻ duyệt xong không thêm bút toán nhân công vào Sổ chi phí và không vào mục "Chưa có đơn giá". Giờ máy của 368 trên thẻ (nếu có) vẫn ghi ca máy.';
}
