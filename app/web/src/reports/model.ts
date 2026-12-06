// M25-5 (docs/58 mục B.3, B.5, B.6, B.7): kiểu dữ liệu và hàm thuần cho màn hình Báo cáo dựng sẵn
// và trang Ghép nhận – giao trong mục Hợp đồng.
// Giao diện KHÔNG tự tính tiền hay tổng cộng: mọi số liệu, cột che, dòng tổng và chứng từ nguồn đều nhận từ máy chủ.

import { formatDate, formatMoney, formatQuantity, formatRateBp } from '../format';

export type ReportGroupCode =
  | 'TIEN_DO'
  | 'KHOI_LUONG_SAN_LUONG'
  | 'VAT_TU'
  | 'NHAN_CONG_MAY'
  | 'TIEN'
  | 'DE_XUAT_MUA_SAM'
  | 'MAU_CONG_TY';

export interface ReportGroupItem {
  ma: ReportGroupCode;
  ten: string;
  thuTu: number;
  soBaoCao: number;
}

export type ReportParamType = 'duAn' | 'kho' | 'ngay' | 'thang' | 'tuan' | 'hopDong' | 'vatTu' | 'chuoi' | 'luaChon';

export interface ReportParamDef {
  ma: string;
  ten: string;
  loai: ReportParamType;
  batBuoc: boolean;
  macDinh?: string | null;
  moTa?: string;
  luaChon?: readonly { giaTri: string; nhan: string }[];
}

export type ReportColumnType = 'chu' | 'tien' | 'khoiLuong' | 'phanVan' | 'ngay' | 'so';

export interface ReportColumnDef {
  ma: string;
  ten: string;
  kieu: ReportColumnType;
  donVi?: string;
  quyenXem?: string;
  coTong?: boolean;
  coNguon?: boolean;
  doRong?: number;
}

export interface ReportCatalogItem {
  ma: string;
  ten: string;
  nhom: ReportGroupCode;
  tenNhom: string;
  moTa: string;
  cachTinh: string;
  thamSo: ReportParamDef[];
  quyenCan: string[];
  coDuLieuNhayCam: boolean;
  nhomNhayCam: string | null;
}

export interface ReportCatalogView {
  nhom: ReportGroupItem[];
  baoCao: ReportCatalogItem[];
}

export interface ReportCellSourceLink {
  dongKey: string;
  cot: string;
  duongDanApi: string;
}

export interface ReportOutputRow {
  key: string;
  nhom: string | null;
  o: Record<string, string | number | null>;
  nguon: Record<string, ReportCellSourceLink>;
}

export interface ReportRunOutput {
  maBaoCao: string;
  tenBaoCao: string;
  nhom: ReportGroupCode;
  tenNhom: string;
  cachTinh: string;
  thamSo: Record<string, unknown>;
  nhanThamSo: string;
  projectId: string | null;
  chayLuc: string;
  nguoiChay: { id: string; tenDangNhap: string; hoTen: string };
  cot: ReportColumnDef[];
  daCheCot: boolean;
  quyenCotDaMo: string[];
  dong: ReportOutputRow[];
  tong: Record<string, string | number | null>;
  ghiChu: string[];
  khoi?: Record<string, unknown>;
}

export interface ReportSourceRecord {
  id: string | null;
  loai: string;
  loaiChiTiet: string | null;
  soHieu: string;
  ngay: string;
  dienGiai: string;
  soLuong: string | null;
  giaTri: string | number | null;
  duocMo: boolean;
  duongDan: string | null;
  ghiChu: string | null;
}

export interface ReportSourceResult {
  maBaoCao: string;
  dongKey: string;
  cot: string;
  tenCot: string;
  tongSoBanGhi: number;
  tongSoLuong: string | null;
  tongGiaTri: string | number | null;
  banGhi: ReportSourceRecord[];
}

export interface SavedReportRunView {
  id: string;
  maBaoCao: string;
  tenBaoCao: string;
  projectId: string | null;
  thamSo: Record<string, unknown>;
  soDong: number;
  daCheCot: boolean;
  quyenCotDaMo: string[];
  tepId: string | null;
  tenTep: string;
  loaiTep: string;
  kichThuoc: number;
  sha256: string;
  ghiChu: string | null;
  nguoiLuuId: string;
  nguoiLuu: { tenDangNhap: string; hoTen: string } | null;
  luuLuc: string;
  duongDanTai: string;
}

export const WIDE_REPORT_COLUMN_THRESHOLD = 6;

/** Báo cáo có trên 6 cột: trên điện thoại hiện dạng thẻ theo nhóm dòng và khuyên xem đầy đủ trên máy tính (docs/58 mục B.7). */
export function isWideReport(columns: readonly ReportColumnDef[]): boolean {
  return columns.length > WIDE_REPORT_COLUMN_THRESHOLD;
}

/** Ngày hôm nay theo giờ Việt Nam (UTC+7), dạng YYYY-MM-DD. */
export function vnTodayIso(now: Date = new Date()): string {
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return vn.toISOString().slice(0, 10);
}

/** Mã tuần ISO (YYYY-Www) của một ngày YYYY-MM-DD. */
export function isoWeekOfDate(isoDay: string): string {
  const [y, m, d] = isoDay.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Lọc danh mục báo cáo theo nhóm đang chọn và từ khóa tìm kiếm (không phân biệt hoa thường). */
export function filterCatalogReports(
  reports: readonly ReportCatalogItem[],
  group: ReportGroupCode | 'TAT_CA',
  query: string,
): ReportCatalogItem[] {
  const q = query.trim().toLowerCase();
  return reports.filter((r) => {
    if (group !== 'TAT_CA' && r.nhom !== group) return false;
    if (!q) return true;
    const hay = `${r.ma} ${r.ten} ${r.moTa} ${r.tenNhom}`.toLowerCase();
    return hay.includes(q);
  });
}

/** Giá trị mặc định ban đầu cho bộ tham số của một báo cáo. */
export function defaultReportParams(
  report: ReportCatalogItem,
  workingProjectId: string | null,
  todayIso: string = vnTodayIso(),
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of report.thamSo) {
    if (p.macDinh !== undefined && p.macDinh !== null && p.macDinh !== '') {
      out[p.ma] = String(p.macDinh);
      continue;
    }
    if (p.loai === 'duAn') {
      out[p.ma] = p.batBuoc && workingProjectId ? workingProjectId : '';
    } else if (p.loai === 'ngay') {
      if (p.batBuoc && p.ma === 'tuNgay') out[p.ma] = `${todayIso.slice(0, 7)}-01`;
      else if (p.batBuoc && p.ma === 'denNgay') out[p.ma] = todayIso;
      else out[p.ma] = '';
    } else if (p.loai === 'tuan') {
      out[p.ma] = isoWeekOfDate(todayIso);
    } else if (p.loai === 'thang') {
      out[p.ma] = todayIso.slice(0, 7);
    } else {
      out[p.ma] = '';
    }
  }
  return out;
}

/** Kiểm tra sơ bộ tham số bắt buộc và khoảng ngày trước khi gửi máy chủ (máy chủ vẫn kiểm tra lại). */
export function validateReportParams(report: ReportCatalogItem, values: Record<string, string>): string | null {
  for (const p of report.thamSo) {
    if (p.batBuoc && !(values[p.ma] ?? '').trim()) {
      return `Cần nhập hoặc chọn "${p.ten}".`;
    }
  }
  const from = (values.tuNgay ?? '').trim();
  const to = (values.denNgay ?? '').trim();
  if (from && to && to < from) {
    return 'Đến ngày phải lớn hơn hoặc bằng từ ngày.';
  }
  return null;
}

/** Dựng chuỗi tham số truy vấn cho API chạy báo cáo / xuất Excel. */
export function buildReportQuery(report: ReportCatalogItem, values: Record<string, string>): string {
  const qs = new URLSearchParams();
  for (const p of report.thamSo) {
    const val = (values[p.ma] ?? '').trim();
    if (val) qs.set(p.ma, val);
  }
  return qs.toString();
}

/** Định dạng giá trị một ô báo cáo theo kiểu cột; không đổi số tiền sang số thực. */
export function formatReportCell(
  col: Pick<ReportColumnDef, 'kieu' | 'quyenXem'>,
  value: string | number | null | undefined,
  redacted?: boolean,
): string {
  if (value === null || value === undefined || value === '') {
    if (redacted && col.quyenXem) return 'Không có quyền xem';
    return '—';
  }
  if (col.kieu === 'tien') return formatMoney(value);
  if (col.kieu === 'khoiLuong') return formatQuantity(String(value));
  if (col.kieu === 'phanVan') {
    const num = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(num) ? formatRateBp(num) : String(value);
  }
  if (col.kieu === 'ngay') return formatDate(String(value));
  if (col.kieu === 'so') return formatMoney(value);
  return String(value);
}

/** Cột có căn phải (số, tiền, khối lượng, tỷ lệ) hay không. */
export function isNumericColumn(col: Pick<ReportColumnDef, 'kieu'>): boolean {
  return col.kieu === 'tien' || col.kieu === 'khoiLuong' || col.kieu === 'phanVan' || col.kieu === 'so';
}

/** Có ít nhất một cột tổng cộng có giá trị trong `output.tong` không. */
export function hasReportTotals(output: Pick<ReportRunOutput, 'cot' | 'tong'>): boolean {
  return output.cot.some((c) => c.coTong && output.tong[c.ma] !== undefined && output.tong[c.ma] !== null && output.tong[c.ma] !== '');
}

export interface ReportRowGroup {
  tenNhom: string;
  dong: ReportOutputRow[];
}

/** Gom các dòng báo cáo theo `row.nhom` (giữ nguyên thứ tự xuất hiện) cho dạng thẻ trên điện thoại. */
export function groupReportRows(rows: readonly ReportOutputRow[]): ReportRowGroup[] {
  const map = new Map<string, ReportOutputRow[]>();
  for (const row of rows) {
    const name = row.nhom?.trim() || 'Chung';
    const list = map.get(name);
    if (list) list.push(row);
    else map.set(name, [row]);
  }
  return [...map.entries()].map(([tenNhom, dong]) => ({ tenNhom, dong }));
}

export const SOURCE_TYPE_LABELS: Record<string, string> = {
  PHIEU_KHO: 'Phiếu kho',
  NHAT_KY: 'Nhật ký thi công',
  BIEN_BAN_NGHIEM_THU: 'Biên bản nghiệm thu',
  KY_THANH_TOAN: 'Kỳ thanh toán',
  DE_TRINH: 'Đề trình hồ sơ',
  HOI_DAP: 'Hỏi đáp kỹ thuật',
  TON_TAI: 'Tồn tại hiện trường',
  CONG_VIEC_TIEN_DO: 'Công việc tiến độ',
  SU_VIEC: 'Sự việc hiện trường',
  LENH_DUNG: 'Lệnh dừng thi công',
  ANH_NHAT_KY: 'Ảnh nhật ký',
  KE_HOACH_TUAN: 'Kế hoạch tuần',
  THAY_DOI_HOP_DONG: 'Thay đổi hợp đồng',
  PHU_LUC: 'Phụ lục hợp đồng',
};

export function sourceTypeLabel(loai: string): string {
  return SOURCE_TYPE_LABELS[loai] ?? loai;
}

export function formatDateTimeVn(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN');
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

// ------------------------------------------------------------ Ghép nhận – giao (docs/58 mục B.5, B.7)

export interface ProjectContractItem {
  id: string;
  number: string;
  title: string | null;
  direction: string;
  parentContractId?: string | null;
  partyB?: { name: string } | null;
}

export interface BoqLineItem {
  id: string;
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  quantity: string | null;
  section?: string | null;
}

export interface SubcontractMappingRecord {
  id: string;
  subcontractId: string;
  subcontractLineKey: string;
  mainContractId: string;
  mainLineKey: string;
  heSoQuyDoi: string;
  ghiChu?: string | null;
}

export interface SubcontractMappingSuggestion {
  subcontractLineKey: string;
  mainLineKey: string;
  heSoQuyDoi: string;
  lyDo: string;
  doTuongDong: number;
}

/** Quyền sửa bảng ghép nhận – giao theo docs/58 mục B.5, B.6. */
export const SUBCONTRACT_MAPPING_PERMISSION = 'GHEP_GIAO_NHAN_SUA';

function normalizeText(raw: string | null | undefined): string {
  return (raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenSet(raw: string | null | undefined): Set<string> {
  const norm = normalizeText(raw);
  return new Set(norm ? norm.split(/\s+/).filter((t) => t.length >= 2) : []);
}

/**
 * Gợi ý ghép dòng BOQ giao thầu với dòng BOQ nhận thầu theo mã hiệu hoặc tên gần đúng (docs/58 mục B.5).
 * CHỈ tạo gợi ý để người dùng xem và bấm "Xác nhận" — không bao giờ tự lưu vào máy chủ (B.9 số 5).
 */
export function suggestLineMappings(
  subLines: readonly BoqLineItem[],
  mainLines: readonly BoqLineItem[],
  mappedSubKeys: ReadonlySet<string>,
): SubcontractMappingSuggestion[] {
  if (!subLines.length || !mainLines.length) return [];
  const suggestions: SubcontractMappingSuggestion[] = [];

  for (const sub of subLines) {
    if (mappedSubKeys.has(sub.lineKey)) continue;
    const subCode = normalizeText(sub.code);
    const subDesc = normalizeText(sub.description);
    const subTokens = tokenSet(sub.description);

    let best: { main: BoqLineItem; score: number; reason: string } | null = null;
    for (const main of mainLines) {
      const mainCode = normalizeText(main.code);
      if (subCode && mainCode && subCode === mainCode) {
        best = { main, score: 100, reason: `Trùng mã hiệu ${sub.code}` };
        break;
      }
      const mainDesc = normalizeText(main.description);
      if (subDesc && mainDesc && subDesc === mainDesc) {
        if (!best || 95 > best.score) {
          best = { main, score: 95, reason: 'Trùng tên công việc' };
        }
        continue;
      }
      const mainTokens = tokenSet(main.description);
      if (subTokens.size > 0 && mainTokens.size > 0) {
        let overlap = 0;
        for (const t of subTokens) {
          if (mainTokens.has(t)) overlap += 1;
        }
        const union = subTokens.size + mainTokens.size - overlap;
        const score = union > 0 ? Math.round((overlap * 100) / union) : 0;
        if (score >= 40 && (!best || score > best.score)) {
          best = { main, score, reason: `Gần giống nội dung (${score}%)` };
        }
      }
    }

    if (best) {
      suggestions.push({
        subcontractLineKey: sub.lineKey,
        mainLineKey: best.main.lineKey,
        heSoQuyDoi: '1',
        lyDo: best.reason,
        doTuongDong: best.score,
      });
    }
  }
  return suggestions;
}

/** Kiểm tra hệ số quy đổi khối lượng (số dương, tối đa 4 chữ số thập phân; mặc định 1). */
export function parseConversionFactor(raw: string): { value: string | null; error: string | null } {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) return { value: '1', error: null };
  if (!/^\d+(?:\.\d{1,4})?$/.test(trimmed)) {
    return { value: null, error: 'Hệ số quy đổi phải là số dương, tối đa 4 chữ số lẻ (ví dụ 1 hoặc 0.5).' };
  }
  const [iPart, fPart = ''] = trimmed.split('.');
  const scaled = BigInt(iPart) * 10_000n + BigInt(fPart.padEnd(4, '0'));
  if (scaled <= 0n) {
    return { value: null, error: 'Hệ số quy đổi phải lớn hơn 0.' };
  }
  return { value: trimmed, error: null };
}
