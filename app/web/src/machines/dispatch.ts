// M13-8b (docs/49 mục 4.10, 6.4, 6.5): hàm thuần của bảng điều phối và khối "Sắp về – sắp đi". Giao diện KHÔNG tự quyết trùng lịch,
// nơi đang ở hay quyền: trùng lịch do máy chủ trả (`trungLich`), ở đây chỉ dựng lưới ngày, xếp điều động vào ô, chọn màu theo dự án.

// M19-3 (docs/52 mục 3.3, 6.9): NHAN_VIEN — điều động nhân viên dùng chung bảng; khối "Sắp về – sắp đi" hiện cả nhân viên.
export type ResourceKind = 'MAY' | 'TO_DOI' | 'CONG_NHAN' | 'NHAN_VIEN';
export type AssignmentStatus = 'KE_HOACH' | 'XAC_NHAN' | 'DANG_O' | 'KET_THUC' | 'HUY';

export interface Assignment {
  id: string;
  loai: ResourceKind;
  doiTuongId: string;
  tenDoiTuong: string;
  /** Khóa nơi đến: mã dự án, hoặc `DON_VI:<mã>` khi điều động nhân viên về đơn vị (M19-3c — dựng bởi withDestinationKey). */
  duAnId: string;
  maDuAn: string | null;
  tenDuAn: string | null;
  /** M19-3c: điều động nhân viên về đơn vị (trụ sở, phòng ban) — dự án trống. */
  donViId?: string | null;
  maDonVi?: string | null;
  tenDonVi?: string | null;
  tuNgay: string;
  denNgay: string | null;
  trangThai: AssignmentStatus;
  nhanTrangThai: string;
  ghiChu: string | null;
  chiPhiVanChuyen: string | null;
  duocXemTien: boolean;
  trungLich: { dieuDongId: string | null; duAn: string; tuNgay: string; denNgay: string | null; trangThai: string; nhanTrangThai: string }[];
}

export interface Movement {
  huong: 'DEN' | 'DI';
  ngay: string;
  dieuDongId: string;
  loai: ResourceKind;
  doiTuongId: string;
  tenDoiTuong: string;
  trangThai: AssignmentStatus;
  nhanTrangThai: string;
  duAnDen: { id: string | null; ma: string; ten: string | null } | null;
  ghiChu: string | null;
}

/**
 * M19-3c: máy chủ trả `duAnId: null` cho điều động về đơn vị. Bảng điều phối dùng `duAnId` làm khóa màu và nhãn ô, nên đổi thành khóa
 * `DON_VI:<mã>` và nhãn là mã đơn vị.
 */
export function withDestinationKey(a: Omit<Assignment, 'duAnId'> & { duAnId: string | null }): Assignment {
  if (a.duAnId) return a as Assignment;
  return { ...a, duAnId: `DON_VI:${a.donViId ?? ''}`, maDuAn: a.maDonVi ?? 'Đơn vị', tenDuAn: a.tenDonVi ?? null };
}

export const KIND_LABELS: Record<ResourceKind, string> = { MAY: 'Máy', TO_DOI: 'Tổ đội', CONG_NHAN: 'Công nhân', NHAN_VIEN: 'Nhân viên' };
/** Số màu dự án trong theme (lớp ui-dp-mau-0 … ui-dp-mau-7). */
export const PROJECT_COLORS = 8;
/** Bước chuyển hiện thành nút — bản sao để ẩn nút; máy chủ (dispatch-calc.ts) vẫn là nơi kiểm. */
export const ASSIGNMENT_NEXT: Record<AssignmentStatus, AssignmentStatus[]> = {
  KE_HOACH: ['XAC_NHAN', 'HUY'],
  XAC_NHAN: ['DANG_O', 'KE_HOACH', 'KET_THUC', 'HUY'],
  DANG_O: ['KET_THUC'],
  KET_THUC: [],
  HUY: [],
};
export const ASSIGNMENT_ACTION_LABELS: Record<AssignmentStatus, string> = { KE_HOACH: 'Trả về kế hoạch', XAC_NHAN: 'Xác nhận', DANG_O: 'Đã đến', KET_THUC: 'Kết thúc', HUY: 'Hủy điều động' };

const DAY_MS = 86_400_000;
const toDay = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const toIso = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

/** Thứ Hai của tuần chứa ngày `iso`. */
export function weekStart(iso: string): string {
  const n = toDay(iso);
  const weekday = (new Date(n * DAY_MS).getUTCDay() + 6) % 7; // 0 = thứ Hai
  return toIso(n - weekday);
}

export function addDays(iso: string, days: number): string {
  return toIso(toDay(iso) + days);
}

/** Các ngày của tầm nhìn: `weeks` tuần từ `start`. */
export function visibleDays(start: string, weeks: number): string[] {
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

export const WEEKDAY_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
export function weekdayOf(iso: string): string {
  return WEEKDAY_SHORT[new Date(`${iso}T00:00:00Z`).getUTCDay()];
}

/** Điều động (không hủy) của một đối tượng phủ ngày `iso`. */
export function assignmentsOn(list: readonly Assignment[], targetId: string, iso: string): Assignment[] {
  const n = toDay(iso);
  return list.filter((a) => a.doiTuongId === targetId && a.trangThai !== 'HUY' && toDay(a.tuNgay) <= n && (a.denNgay === null || toDay(a.denNgay) >= n));
}

/** Màu theo dự án: cố định theo thứ tự mã dự án trong danh sách (để cùng dự án cùng màu trên mọi hàng). */
export function projectColors(projectIds: readonly string[]): Map<string, number> {
  const sorted = [...new Set(projectIds)].sort();
  return new Map(sorted.map((id, i) => [id, i % PROJECT_COLORS]));
}

/** Đối tượng rảnh trong tầm nhìn: không có điều động nào (trừ hủy, kết thúc) chồng lên khoảng [start, end]. */
export function isFree(list: readonly Assignment[], targetId: string, start: string, end: string): boolean {
  const s = toDay(start);
  const e = toDay(end);
  return !list.some((a) => a.doiTuongId === targetId && a.trangThai !== 'HUY' && a.trangThai !== 'KET_THUC' && toDay(a.tuNgay) <= e && (a.denNgay === null || toDay(a.denNgay) >= s));
}

/** Gom các ngày liền nhau có cùng điều động thành đoạn (để vẽ thanh trên điện thoại và đọc cho trình đọc màn hình). */
export function segmentsOf(list: readonly Assignment[], targetId: string, days: readonly string[]): { assignment: Assignment; from: string; to: string }[] {
  const out: { assignment: Assignment; from: string; to: string }[] = [];
  for (const day of days) {
    for (const a of assignmentsOn(list, targetId, day)) {
      const last = out.find((s) => s.assignment.id === a.id && s.to === addDays(day, -1));
      if (last) last.to = day;
      else if (!out.some((s) => s.assignment.id === a.id && s.to === day)) out.push({ assignment: a, from: day, to: day });
    }
  }
  return out;
}

/** Đầu vào lập điều động gửi máy chủ. */
export function newAssignmentPayload(v: { loai: ResourceKind; doiTuongId: string; duAnId: string; tuNgay: string; denNgay: string; xacNhan: boolean; ghiChu: string; chiPhi?: string | null }): Record<string, unknown> {
  if (!v.duAnId) throw new Error('Chưa chọn dự án đến.');
  if (!v.tuNgay) throw new Error('Chưa chọn từ ngày.');
  if (v.denNgay && v.denNgay < v.tuNgay) throw new Error('Đến ngày không được trước từ ngày.');
  const key = v.loai === 'MAY' ? 'mayId' : v.loai === 'TO_DOI' ? 'toDoiId' : v.loai === 'NHAN_VIEN' ? 'nhanVienId' : 'congNhanId';
  return { loai: v.loai, [key]: v.doiTuongId, duAnId: v.duAnId, tuNgay: v.tuNgay, denNgay: v.denNgay || null, trangThai: v.xacNhan ? 'XAC_NHAN' : 'KE_HOACH', ghiChu: v.ghiChu || null, ...(v.chiPhi ? { chiPhiVanChuyen: v.chiPhi } : {}) };
}

// ---------------------------------------------------------------- M21-8b: hàng "nhu cầu" (docs/54 mục 4.9 gạch cuối)

export interface DemandCell {
  tuNgay: string;
  nhuCau: string;
  coThe: string;
  thieu: string;
  coThieu: boolean;
  thieuTheoDuAn: { duAnId: string; maDuAn: string | null; thieu: string }[];
}
export interface BoardDemand {
  tuNgay: string;
  soTuan: number;
  tuan: string[];
  nhan: string;
  duAnDaTinh: { id: string; ma: string; ten: string }[];
  vuotGioiHan: boolean;
  may: { loaiMay: string; donVi: 'GIO'; tuan: DemandCell[] }[];
  nhanCong: { donVi: 'CONG'; tuan: DemandCell[] };
}

/** Chữ của một ô nhu cầu tuần: "Cần 40 giờ · có 32 · thiếu 8 (DA-01 8)". Số do máy chủ tính; giao diện chỉ định dạng. */
export function demandCellText(c: DemandCell, unit: string, fmt: (v: string) => string): string {
  const base = `Cần ${fmt(c.nhuCau)} ${unit} · có ${fmt(c.coThe)}`;
  if (!c.coThieu) return base;
  const where = c.thieuTheoDuAn.map((p) => `${p.maDuAn ?? 'dự án khác'} ${fmt(p.thieu)}`).join(', ');
  return `${base} · thiếu ${fmt(c.thieu)}${where ? ` (${where})` : ''}`;
}

/** Ô nhu cầu có số (không phải tuần trống: không cần, không có). */
export const demandCellHasData = (c: DemandCell) => c.coThieu || c.nhuCau !== c.coThe || !/^0(\.0+)?$/.test(c.nhuCau);
