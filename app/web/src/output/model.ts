// M21-9 (docs/54 mục 6.1, ba thẻ đầu): kiểu dữ liệu, tên thẻ và hàm thuần của màn hình SẢN LƯỢNG dự án.
// Giao diện không tự tính tiền: giá trị kế hoạch, thực hiện theo ba thước đo, % hoàn thành, giá thành ngày, mức lệch đều do máy chủ trả
// (M21-2, M21-3, M21-5). Số tiền người không được xem là null → hiện "không được xem". Ở đây chỉ có:
// - chuyển dữ liệu dòng kế hoạch thành lưới hạng mục/dòng BOQ × tháng và ngược lại (để gửi lại máy chủ, máy chủ tự tính giá trị);
// - đọc ô nhập khối lượng kiểu Việt Nam ("1.250,5") thành chuỗi số máy chủ nhận ("1250.5") — không đổi sang số thực;
// - hình học biểu đồ cột (chiều cao cột tính bằng BigInt rồi mới ra pixel; số tiền không qua số thực).
import type { Tone } from '../components/ui';

export const OUTPUT_TABS = [
  ['ke-hoach-thuc-hien', 'Kế hoạch – thực hiện'],
  ['ke-hoach', 'Kế hoạch'],
  ['gia-thanh-ngay', 'Giá thành ngày'],
] as const;
export type OutputTab = (typeof OUTPUT_TABS)[number][0];
export const isOutputTab = (value: string | undefined): value is OutputTab => OUTPUT_TABS.some(([code]) => code === value);

export type Measure = 'NHAT_KY' | 'NGHIEM_THU' | 'THANH_TOAN_CHOT';
export const MEASURES: [Measure, string][] = [
  ['NHAT_KY', 'Theo nhật ký đã xác nhận'],
  ['NGHIEM_THU', 'Theo nghiệm thu đã ký'],
  ['THANH_TOAN_CHOT', 'Theo thanh toán đã chốt'],
];
export const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

// ---------------------------------------------------------------- Kế hoạch – thực hiện (GET du-an/:id/san-luong/thuc-hien)

export interface ValueRow {
  keHoach: string | null;
  nhatKy: string | null;
  nghiemThu: string | null;
  thanhToan: string | null;
  tyLeHoanThanhPhanVan: number | null;
}
export interface OutputReport {
  nam: number;
  thuocDoTinhPhanTram: Measure;
  nhanThuocDo: string;
  duocXemGiaTri: boolean;
  hopDong: { id: string; so: string; coLienDanh: boolean; dangSoVoi: { id: string; phienBan: number; ngayHieuLuc: string; nhan: string } | null }[];
  thang: (ValueRow & { thang: number })[];
  quy: (ValueRow & { quy: number })[];
  tongNam: ValueRow;
  luyKeTuDauNam: ValueRow & { denThang: number };
  luyKeTuDauDuAn: ValueRow & { denNgay: string };
  bangHangMuc: {
    thang: number | null;
    tuNgay: string;
    denNgay: string;
    dong: (ValueRow & { hangMucId: string | null; ma: string | null; ten: string; dongBoq: (Omit<ValueRow, 'tyLeHoanThanhPhanVan'> & { dongBoqKey: string; ma: string | null; noiDung: string | null })[] })[];
  };
  nhatKyChuaGanDongBoq: number;
  nhatKyChuaCoDonGia: number;
  ghiChu: string[];
}
export interface SourceList {
  thuocDo: Measure;
  tuNgay: string;
  denNgay: string;
  duocXemGiaTri: boolean;
  tong: string | null;
  ghiChu: string;
  banGhi: { loai: 'NHAT_KY' | 'BIEN_BAN_NGHIEM_THU' | 'KY_THANH_TOAN'; id: string; nhan: string; ngay: string; hopDongId: string; soHopDong: string; giaTri: string | null }[];
}

/** Giá trị theo thước đo của một dòng báo cáo. */
export function measureValue(row: Omit<ValueRow, 'tyLeHoanThanhPhanVan'>, measure: Measure): string | null {
  return measure === 'NHAT_KY' ? row.nhatKy : measure === 'NGHIEM_THU' ? row.nghiemThu : row.thanhToan;
}

/** Bảng tháng có dòng cộng quý sau mỗi quý (thứ tự hiển thị). */
export type MonthTableRow = (ValueRow & { kind: 'thang'; thang: number }) | (ValueRow & { kind: 'quy'; quy: number });
export function monthTableRows(report: Pick<OutputReport, 'thang' | 'quy'>): MonthTableRow[] {
  const out: MonthTableRow[] = [];
  for (const q of report.quy) {
    for (const t of report.thang.filter((m) => Math.ceil(m.thang / 3) === q.quy)) out.push({ ...t, kind: 'thang' });
    out.push({ ...q, kind: 'quy' });
  }
  return out;
}

/** Khoảng ngày của một tháng (bấm ô ra bản ghi gốc). */
export function monthRange(year: number, month: number): { tuNgay: string; denNgay: string } {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return { tuNgay: `${year}-${mm}-01`, denNgay: `${year}-${mm}-${String(last).padStart(2, '0')}` };
}

/** Đường dẫn bản ghi gốc của một ô thực hiện. */
export function sourceHref(row: SourceList['banGhi'][number]): string {
  if (row.loai === 'NHAT_KY') return `nhat-ky/${row.id}`;
  if (row.loai === 'BIEN_BAN_NGHIEM_THU') return `nghiem-thu/${row.id}`;
  return `thanh-toan/${row.id}`;
}

/** Biểu đồ cột kế hoạch – thực hiện theo tháng: chiều cao cột so với giá trị lớn nhất, tính bằng BigInt (phần nghìn). */
export interface Bar {
  thang: number;
  keHoach: number;
  thucHien: number;
}
const big = (v: string | null) => (v === null || !/^-?\d+$/.test(v) ? 0n : BigInt(v) < 0n ? 0n : BigInt(v));
export function barChart(rows: readonly (Omit<ValueRow, 'tyLeHoanThanhPhanVan'> & { thang: number })[], measure: Measure): { bars: Bar[]; coSo: boolean } {
  const max = rows.reduce((m, r) => [big(r.keHoach), big(measureValue(r, measure))].reduce((a, b) => (b > a ? b : a), m), 0n);
  const ratio = (v: bigint) => (max === 0n ? 0 : Number((v * 1000n) / max) / 1000);
  return { bars: rows.map((r) => ({ thang: r.thang, keHoach: ratio(big(r.keHoach)), thucHien: ratio(big(measureValue(r, measure))) })), coSo: max > 0n };
}

// ---------------------------------------------------------------- Kế hoạch (phiên bản, lưới nhập)

export type PlanStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'HUY';
export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', HUY: 'Đã hủy' };
export const PLAN_STATUS_TONES: Record<PlanStatus, Tone> = { NHAP: 'nhap', CHO_DUYET: 'cho', DA_DUYET: 'dat', HUY: 'loi' };

export interface PlanHeader {
  id: string;
  hopDongId: string;
  nam: number;
  phienBan: number;
  trangThai: PlanStatus;
  ngayHieuLuc: string;
  lyDo: string | null;
  ghiChu: string | null;
  nguoiLapId: string | null;
  nguoiLap: string | null;
  nguoiDuyet: string | null;
  duyetLuc: string | null;
  lyDoTraLai: string | null;
  lyDoHuy: string | null;
}
export interface PlanList {
  duocXemGiaTri: boolean;
  phienBan: (PlanHeader & { soDong: number; tongGiaTri: string | null })[];
}
export interface PlanLine {
  id: string;
  thang: number;
  hangMucId: string | null;
  maHangMuc: string | null;
  tenHangMuc: string | null;
  dongBoqKey: string | null;
  maDongBoq: string | null;
  noiDungDongBoq: string | null;
  donVi: string | null;
  khoiLuong: string | null;
  giaTri: string | null;
  giaTriTuTinh: boolean;
  toDoiId: string | null;
  ghiChu: string | null;
}
export interface PlanDetail extends PlanHeader {
  soHopDong: string;
  duocXemGiaTri: boolean;
  dong: PlanLine[];
  theoThang: { thang: number; giaTri: string | null }[];
  tongNam: string | null;
  canhBao: string[];
  ghiChuCachTinh: string;
}
export interface PlanImportResult {
  trangTinh: string;
  soDongDoc: number;
  soDongHopLe: number;
  tongGiaTri: string | null;
  loi: string[];
  daGhi: boolean;
}
export interface BoqLineOption {
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  wbsNodeId: string | null;
}

/** Một hàng của lưới: hạng mục/dòng BOQ; ô theo tháng là khối lượng (dòng BOQ) hoặc giá trị đồng (dòng chỉ có hạng mục). */
export interface GridRow {
  key: string;
  hangMucId: string | null;
  dongBoqKey: string | null;
  nhan: string;
  donVi: string | null;
  /** Ô nhập: tháng → chữ người gõ (định dạng Việt Nam). */
  o: Record<number, string>;
  /** Tổ đội, ghi chú của dòng cũ trong ô (giữ nguyên khi lưu lại). */
  them: Record<number, { toDoiId: string | null; ghiChu: string | null }>;
}
export interface PlanGrid {
  rows: GridRow[];
  /** Có ô gồm nhiều dòng (ví dụ chia theo tổ đội) — lưới không thể hiện được, chỉ xem; sửa bằng Excel. */
  nhieuDongMotO: boolean;
}

const rowKeyOf = (hangMucId: string | null, dongBoqKey: string | null) => (dongBoqKey ? `boq:${dongBoqKey}` : `hm:${hangMucId ?? ''}`);
/** "1250.5000" → "1.250,5" để hiện trong ô nhập. */
export function quantityToInput(v: string | null): string {
  if (v === null || v === '') return '';
  const [i, f = ''] = v.split('.');
  const frac = f.replace(/0+$/, '');
  const grouped = (i ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return frac ? `${grouped},${frac}` : grouped;
}

export function buildPlanGrid(lines: readonly PlanLine[]): PlanGrid {
  const rows = new Map<string, GridRow>();
  let multi = false;
  for (const l of lines) {
    const key = rowKeyOf(l.hangMucId, l.dongBoqKey);
    let row = rows.get(key);
    if (!row) {
      const nhan = l.dongBoqKey
        ? `${l.maDongBoq ?? ''} ${l.noiDungDongBoq ?? ''}`.trim() || 'Dòng BOQ'
        : l.hangMucId ? `${l.maHangMuc ?? ''} ${l.tenHangMuc ?? ''}`.trim() : 'Chung toàn dự án';
      row = { key, hangMucId: l.dongBoqKey ? null : l.hangMucId, dongBoqKey: l.dongBoqKey, nhan, donVi: l.dongBoqKey ? l.donVi : 'đồng', o: {}, them: {} };
      rows.set(key, row);
    }
    if (row.o[l.thang] !== undefined) multi = true;
    row.o[l.thang] = l.dongBoqKey ? quantityToInput(l.khoiLuong) : quantityToInput(l.giaTri);
    row.them[l.thang] = { toDoiId: l.toDoiId, ghiChu: l.ghiChu };
  }
  return { rows: [...rows.values()], nhieuDongMotO: multi };
}

/** Thêm hàng dòng BOQ (hoặc hàng "Chung toàn dự án" nhập giá trị) vào lưới; trùng thì giữ nguyên. */
export function addGridRow(grid: GridRow[], boq: BoqLineOption | null): GridRow[] {
  const key = boq ? rowKeyOf(null, boq.lineKey) : rowKeyOf(null, null);
  if (grid.some((r) => r.key === key)) return grid;
  const nhan = boq ? `${boq.code ?? ''} ${boq.description}`.trim() : 'Chung toàn dự án';
  return [...grid, { key, hangMucId: null, dongBoqKey: boq?.lineKey ?? null, nhan, donVi: boq ? boq.unit : 'đồng', o: {}, them: {} }];
}

/**
 * Đọc ô nhập kiểu Việt Nam: dấu chấm phân nghìn, dấu phẩy thập phân ("1.250,5" → "1250.5"). Trả null khi trống, `{ loi }` khi sai.
 * Khối lượng tối đa 4 chữ số lẻ; giá trị (đồng) phải là số nguyên.
 */
export function parseCell(text: string, integer: boolean): string | null | { loi: string } {
  const t = text.trim().replace(/\s/g, '');
  if (t === '') return null;
  if (!/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/.test(t)) return { loi: `"${text}" không phải số (dùng dấu phẩy cho phần lẻ).` };
  const [i, f = ''] = t.replace(/\./g, '').split(',');
  if (integer && f.replace(/0+$/, '') !== '') return { loi: `"${text}": giá trị là số nguyên đồng.` };
  if (f.length > 4) return { loi: `"${text}": khối lượng tối đa 4 chữ số lẻ.` };
  const whole = (i ?? '0').replace(/^0+(?=\d)/, '');
  const frac = integer ? '' : f.replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole;
}

export interface LinePayload {
  thang: number;
  hangMucId: string | null;
  dongBoqKey: string | null;
  khoiLuong?: string;
  giaTri?: string;
  toDoiId: string | null;
  ghiChu: string | null;
}

/** Lưới → danh sách dòng gửi `PUT ke-hoach-san-luong/:id/dong` (ô trống bỏ qua). Lỗi ghi theo hàng × tháng bằng tiếng Việt. */
export function gridToLines(rows: readonly GridRow[]): { dong: LinePayload[]; loi: string[] } {
  const dong: LinePayload[] = [];
  const loi: string[] = [];
  for (const r of rows) {
    for (const m of MONTHS) {
      const text = r.o[m];
      if (text === undefined) continue;
      const v = parseCell(text, !r.dongBoqKey);
      if (v === null) continue;
      if (typeof v === 'object') {
        loi.push(`${r.nhan}, tháng ${m}: ${v.loi}`);
        continue;
      }
      const extra = r.them[m] ?? { toDoiId: null, ghiChu: null };
      dong.push({ thang: m, hangMucId: r.hangMucId, dongBoqKey: r.dongBoqKey, ...(r.dongBoqKey ? { khoiLuong: v } : { giaTri: v }), toDoiId: extra.toDoiId, ghiChu: extra.ghiChu });
    }
  }
  return { dong, loi };
}

// ---------------------------------------------------------------- Giá thành ngày (GET du-an/:id/gia-thanh-ngay)

export type Level = 'XANH' | 'VANG' | 'DO';
export type DailyFlag = 'THIEU_KHOI_LUONG' | 'THIEU_GIO' | 'DUOI_KHOI_LUONG_TOI_THIEU';
export const FLAG_LABELS: Record<DailyFlag, string> = {
  THIEU_KHOI_LUONG: 'Thiếu khối lượng',
  THIEU_GIO: 'Thiếu giờ công, giờ máy',
  DUOI_KHOI_LUONG_TOI_THIEU: 'Khối lượng dưới ngưỡng tối thiểu',
};
export const LEVEL_LABELS: Record<Level, string> = { XANH: 'Trong định mức', VANG: 'Lệch cần chú ý', DO: 'Vượt định mức' };
export function levelTone(level: Level | null): Tone | undefined {
  return level === 'DO' ? 'loi' : level === 'VANG' ? 'cho' : level === 'XANH' ? 'dat' : undefined;
}

export interface Evaluation {
  nguonDinhMuc: 'DONG_BOQ' | 'LOAI_CONG_VIEC' | null;
  danhGia: boolean;
  nhanCong: { thucTe: string | null; dinhMuc: string | null; lechPhanVan: number | null; muc: Level | null };
  may: { loaiMay: string; thucTe: string | null; dinhMuc: string | null; donViDinhMuc: 'GIO_MAY' | 'CA' | null; lechPhanVan: number | null; muc: Level | null; ghiChu: string | null }[];
  vatTu: { vatTuId: string; soLuong: string; thucTe: string | null; dinhMuc: string | null; lechPhanVan: number | null; muc: Level | null }[];
  donGia: { thucTe: string | null; duToan: string | null; lechPhanVan: number | null; lechTien: string | null; muc: Level | null };
}
export interface DailyRow {
  ngay: string;
  dongBoq: { lineKey: string; ma: string | null; noiDung: string | null; donVi: string | null };
  donViChuan: string | null;
  khoiLuong: string;
  gioCong: string;
  cong: string;
  gioMay: { loaiMay: string; gio: string }[];
  vatTu: { vatTuId: string; ten: string | null; soLuong: string }[];
  tongTien: string | null;
  co: DailyFlag[];
  danhGia: Evaluation;
  mucHaoPhi: Level | null;
  mucDonGia: Level | null;
}
export interface DailyReport {
  ngay: string;
  nhan: string;
  duocXemTien: boolean;
  tinhLuc: string | null;
  nguong: { vangPhanVan: number; doPhanVan: number };
  dong: (DailyRow & { luyKe: { tuNgay: string; soNgay: number; khoiLuong: string; gioCong: string; tongTien: string | null; co: DailyFlag[]; danhGia: Evaluation; mucHaoPhi: Level | null; mucDonGia: Level | null } })[];
}
export interface DailySeries {
  tuNgay: string;
  denNgay: string;
  duocXemTien: boolean;
  ngay: DailyRow[];
}
export interface DailySources {
  nhatKy: { id: string; ngay: string; ca: string | null; dinhChinh: boolean }[];
  theChamCong: { id: string; ngay: string; ca: string | null }[];
  phieuKho: { id: string; so: string | null; loai: string }[];
}

/** Mức chung của một dòng (thẻ điện thoại đỏ/vàng/xanh): lấy mức tệ hơn của hao phí và đơn giá; có cờ thiếu số liệu thì không xếp mức. */
export function rowLevel(row: Pick<DailyRow, 'co' | 'mucHaoPhi' | 'mucDonGia'>): Level | null {
  if (row.co.length) return null;
  const rank = { XANH: 0, VANG: 1, DO: 2 } as const;
  const levels = [row.mucHaoPhi, row.mucDonGia].filter((l): l is Level => l !== null);
  return levels.length ? levels.reduce((a, b) => (rank[b] > rank[a] ? b : a)) : null;
}

/** Vật tư chính của một dòng: vật tư có lệch lớn nhất (hoặc lượng lớn nhất khi chưa so được). */
export function mainMaterial(e: Evaluation): Evaluation['vatTu'][number] | null {
  if (!e.vatTu.length) return null;
  return [...e.vatTu].sort((a, b) => (b.lechPhanVan ?? -Infinity) - (a.lechPhanVan ?? -Infinity))[0] ?? null;
}

/** Đường hao phí theo ngày (giờ công trên một đơn vị) cho biểu đồ: điểm chỉ ở ngày có số; tỉ lệ theo giá trị lớn nhất (cả định mức). */
export function consumptionPoints(days: readonly DailyRow[]): { points: { ngay: string; tiLe: number | null; giaTri: string | null }[]; dinhMucTiLe: number | null; max: number } {
  const num = (v: string | null) => (v === null ? null : Number(v));
  const values = days.map((d) => num(d.danhGia.nhanCong.thucTe));
  const norm = num(days.map((d) => d.danhGia.nhanCong.dinhMuc).find((v) => v !== null) ?? null);
  const max = Math.max(0, ...values.filter((v): v is number => v !== null), norm ?? 0);
  return {
    points: days.map((d, i) => ({ ngay: d.ngay, tiLe: values[i] === null || max === 0 ? null : values[i]! / max, giaTri: d.danhGia.nhanCong.thucTe })),
    dinhMucTiLe: norm === null || max === 0 ? null : norm / max,
    max,
  };
}
