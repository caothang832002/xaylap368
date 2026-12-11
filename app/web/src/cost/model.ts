// M12-7 (docs/48 mục 6.4): kiểu dữ liệu, tên thẻ, nhãn và hàm thuần của màn hình CHI PHÍ dự án.
// Giao diện không tự tính tiền: dự toán, cam kết, thực tế, đã trả, còn lại, dự báo cuối, % thực hiện và mức cảnh báo đều do máy chủ
// trả (M12-6). Số tiền người không được xem là null → hiện "không được xem".
import type { EstimatePriceFlag } from '../stock/PriceFlag';
import type { Tone } from '../components/ui';

export const COST_TABS = [
  ['du-toan-thuc-te', 'Dự toán – thực tế'],
  ['so', 'Sổ chi phí'],
  ['du-toan', 'Dự toán'],
] as const;
export type CostTab = (typeof COST_TABS)[number][0];
export const isCostTab = (value: string | undefined): value is CostTab => COST_TABS.some(([code]) => code === value);

export type CostLevel = 'VANG' | 'DO' | null;

export interface Figures {
  duToan: string | null;
  camKet: string | null;
  thucTe: string | null;
  daTra: string | null;
  conLai: string | null;
  duBaoCuoi: string | null;
  tyLeThucHienPhanVan: number | null;
  ngoaiDuToan: boolean;
  muc: CostLevel;
}

export interface CostReport {
  ngay: string;
  duocXemSoTien: boolean;
  duToan: { id: string; phienBan: number; ngayHieuLuc: string } | null;
  nguong: { sapVuotPhanVan: number; vuotPhanVan: number };
  tongHop: Figures;
  hangMuc: ({ id: string | null; ma: string | null; ten: string; chaId: string | null; cap: number } & Figures)[];
  khoanMuc: ({ id: string; ma: string; ten: string; chaId: string | null; cap: number } & Figures)[];
  o: ({ hangMucId: string | null; khoanMucId: string } & Figures)[];
  ghiChu: string;
}

// M13-9: CHAM_CONG (nhân công), CA_MAY (ca máy) tự gom khi duyệt thẻ chấm công.
export type CostSource = 'KHO_XUAT' | 'THAU_PHU' | 'HOA_DON_NCC' | 'NHAP_TAY' | 'CHAM_CONG' | 'CA_MAY' | 'TRAM_TRON' | 'BANG_LUONG';

export interface LedgerRow {
  id: string;
  ngay: string;
  hangMucId: string | null;
  maHangMuc: string | null;
  tenHangMuc: string | null;
  khoanMucId: string;
  maKhoanMuc: string | null;
  tenKhoanMuc: string | null;
  soTien: string | null;
  nguon: CostSource;
  maNguon: string | null;
  chungTu: string | null;
  moTa: string;
  daoButToanId: string | null;
  biDaoBoiId: string | null;
  nguoiGhi: string | null;
}

export interface Ledger {
  duocXemSoTien: boolean;
  soButToan: number;
  tongSoTien: string | null;
  conNua: boolean;
  dong: LedgerRow[];
}

export interface CostCodeRow {
  id: string;
  ma: string;
  ten: string;
  chaId: string | null;
  cap: number;
  dangDung: boolean;
}

export interface BudgetHeader {
  id: string;
  phienBan: number;
  trangThai: 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'HUY';
  ngayHieuLuc: string;
  lyDo: string | null;
  nguoiLapId: string | null;
  nguoiLap: string | null;
  nguoiDuyet: string | null;
  duyetLuc: string | null;
  lyDoTraLai: string | null;
  soDong: number;
  tongSoTien: string | null;
  dangHieuLuc: boolean;
}

export interface BudgetList {
  duocXemSoTien: boolean;
  phienBanHieuLucId: string | null;
  phienBan: BudgetHeader[];
}

export const SOURCE_LABELS: Record<CostSource, string> = { KHO_XUAT: 'Kho xuất', THAU_PHU: 'Thầu phụ', HOA_DON_NCC: 'Hóa đơn giao thẳng', NHAP_TAY: 'Ghi tay', CHAM_CONG: 'Chấm công', CA_MAY: 'Ca máy', TRAM_TRON: 'Trạm trộn', BANG_LUONG: 'Bảng lương' };
export const BUDGET_STATUS: Record<BudgetHeader['trangThai'], [string, Tone]> = { NHAP: ['Nháp', 'nhap'], CHO_DUYET: ['Chờ duyệt', 'cho'], DA_DUYET: ['Đã duyệt', 'dat'], HUY: ['Đã hủy', 'nhap'] };

/** Màu và chữ của mức cảnh báo (máy chủ quyết định mức theo ngưỡng cấu hình). */
export function levelTone(f: Pick<Figures, 'muc' | 'ngoaiDuToan'>): Tone | null {
  if (f.muc === 'DO') return 'loi';
  if (f.muc === 'VANG') return 'cho';
  if (f.ngoaiDuToan) return 'tin';
  return null;
}
export function levelLabel(f: Pick<Figures, 'muc' | 'ngoaiDuToan'>): string | null {
  if (f.muc === 'DO') return 'Vượt';
  if (f.muc === 'VANG') return 'Sắp vượt';
  if (f.ngoaiDuToan) return 'Ngoài dự toán';
  return null;
}

/** Tham số lọc sổ chi phí cho một ô của báo cáo (bấm ô ra danh sách bút toán gốc đến ngày xem). */
export function cellLedgerQuery(cell: { hangMucId: string | null; khoanMucId: string }, ngay: string): string {
  const q = new URLSearchParams({ khoanMucId: cell.khoanMucId, denNgay: ngay.slice(0, 10) });
  if (cell.hangMucId) q.set('hangMucId', cell.hangMucId);
  else q.set('chung', '1');
  return `?${q.toString()}`;
}

/** Tham số lọc của thẻ Sổ chi phí. */
export function ledgerQuery(filter: { nguon: string; khoanMucId: string; tuNgay: string; denNgay: string }): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v) q.set(k, v);
  const text = q.toString();
  return text ? `?${text}` : '';
}

export interface EntryForm {
  ngay: string;
  khoanMucId: string;
  hangMucId: string;
  soTien: string;
  chungTu: string;
  moTa: string;
}

/** Kiểm tra nhanh trước khi gửi bút toán ghi tay (máy chủ vẫn kiểm lại); số tiền là số nguyên đồng, bỏ dấu chấm phân cách. */
export function toEntryPayload(form: EntryForm): { payload: Record<string, unknown> | null; error: string | null } {
  const amount = form.soTien.replace(/[.\s]/g, '');
  if (!form.ngay) return { payload: null, error: 'Chưa chọn ngày.' };
  if (!form.khoanMucId) return { payload: null, error: 'Chưa chọn khoản mục.' };
  if (!/^\d+$/.test(amount) || BigInt(amount) <= 0n) return { payload: null, error: 'Số tiền phải là số nguyên đồng lớn hơn 0.' };
  if (!form.chungTu.trim()) return { payload: null, error: 'Phải ghi chứng từ tham chiếu.' };
  if (!form.moTa.trim()) return { payload: null, error: 'Phải ghi mô tả.' };
  return { payload: { ngay: form.ngay, khoanMucId: form.khoanMucId, hangMucId: form.hangMucId || null, soTien: amount, chungTu: form.chungTu.trim(), moTa: form.moTa.trim() }, error: null };
}

// ---------------------------------------------------------------- M12-7b (docs/48 mục 4.7, 6.4)

/** Chứng từ gốc của một bút toán tự gom (mã nguồn dạng `<mã chứng từ>/<mã dòng>` — cost-posting.ts): phiếu kho M9, kỳ thanh toán
 *  giao thầu M4, hóa đơn nhà cung cấp M9-4. Bút toán ghi tay không có trang gốc (chỉ có chứng từ tham chiếu). */
export function sourceHref(row: Pick<LedgerRow, 'nguon' | 'maNguon'>, projectId: string): string | null {
  const id = row.maNguon ? row.maNguon.split('/')[0] : '';
  if (!id) return null;
  if (row.nguon === 'KHO_XUAT') return `phieu-kho/${id}`;
  if (row.nguon === 'THAU_PHU') return `thanh-toan/${id}`;
  if (row.nguon === 'HOA_DON_NCC') return `du-an/${projectId}/kho/hoa-don/${id}`;
  if (row.nguon === 'CHAM_CONG' || row.nguon === 'CA_MAY') return `cham-cong/${id}`; // M13-9: thẻ chấm công đã duyệt
  // M16-2: vé giao của trạm trộn — chưa có trang riêng (màn hình Trạm trộn là việc M16-4).
  return null;
}

/** M13-9b (docs/49 mục 4.9, 21): công nhân, máy của 368 có giờ trên thẻ đã duyệt mà chưa có đơn giá nội bộ (`GET du-an/:id/chi-phi/thieu-don-gia`). */
export interface MissingRateRow {
  loai: 'CONG_NHAN' | 'MAY';
  theChamCongId: string;
  ngay: string;
  doiTuongId: string;
  ma: string;
  ten: string;
  nhom: string;
  gio: number;
}

/** Gộp theo đối tượng (một người, một máy) để kế toán biết cần bổ sung đơn giá cho ai: số thẻ, tổng giờ, ngày sớm nhất. */
export function groupMissingRates(rows: readonly MissingRateRow[]) {
  const map = new Map<string, { loai: MissingRateRow['loai']; doiTuongId: string; ma: string; ten: string; nhom: string; soThe: number; gio: number; tuNgay: string; theDau: string }>();
  for (const r of rows) {
    const key = `${r.loai}|${r.doiTuongId}`;
    const g = map.get(key);
    if (!g) map.set(key, { loai: r.loai, doiTuongId: r.doiTuongId, ma: r.ma, ten: r.ten, nhom: r.nhom, soThe: 1, gio: r.gio, tuNgay: r.ngay.slice(0, 10), theDau: r.theChamCongId });
    else {
      g.soThe += 1;
      g.gio = Math.round((g.gio + r.gio) * 100) / 100;
      if (r.ngay.slice(0, 10) < g.tuNgay) {
        g.tuNgay = r.ngay.slice(0, 10);
        g.theDau = r.theChamCongId;
      }
    }
  }
  return [...map.values()].sort((a, b) => (a.loai === b.loai ? a.ma.localeCompare(b.ma, 'vi') : a.loai === 'CONG_NHAN' ? -1 : 1));
}

export interface BudgetLineRow {
  id: string;
  hangMucId: string | null;
  maHangMuc: string | null;
  tenHangMuc: string | null;
  khoanMucId: string;
  maKhoanMuc: string | null;
  tenKhoanMuc: string | null;
  soTien: string | null;
  ghiChu: string | null;
  dongBoqKey: string | null;
  maDongBoq: string | null;
  khoiLuong: string | null;
  donGiaNoiBo: string | null;
  /** AI-4b: cờ đơn giá nội bộ so dòng BOQ đã gắn (chỉ người xem được số tiền). */
  canhBaoGia?: EstimatePriceFlag | null;
}

export interface BudgetDetail extends BudgetHeader {
  duocXemSoTien: boolean;
  ghiChu: string | null;
  lyDoHuy: string | null;
  thayDoiCanCu: { so: string; tieuDe: string | null } | null;
  dong: BudgetLineRow[];
  theoKhoanMuc: { khoanMucId: string; ma: string | null; ten: string | null; soTien: string | null }[];
}

/** Một dòng đang sửa trên màn hình (chuỗi nhập của người dùng). `goc` giữ dòng máy chủ trả để không mất khối lượng, dòng BOQ. */
export interface BudgetLineDraft {
  key: string;
  hangMucId: string;
  khoanMucId: string;
  soTien: string;
  ghiChu: string;
  goc: BudgetLineRow | null;
}

export const toLineDraft = (l: BudgetLineRow, i: number): BudgetLineDraft => ({ key: l.id || `d${i}`, hangMucId: l.hangMucId ?? '', khoanMucId: l.khoanMucId, soTien: l.soTien ?? '', ghiChu: l.ghiChu ?? '', goc: l });

/**
 * Dòng dự toán gửi lên `PUT du-toan-chi-phi/:id/dong` (ghi lại cả bảng). Số tiền là số nguyên đồng, bỏ dấu chấm phân cách, không tự làm
 * tròn. Dòng có khối lượng và đơn giá nội bộ: giữ đơn giá khi số tiền không đổi; người dùng sửa số tiền thì bỏ đơn giá nội bộ (giữ
 * khối lượng), để máy chủ không báo "số tiền không bằng khối lượng × đơn giá". Máy chủ vẫn kiểm lại toàn bộ.
 */
export function toBudgetLinesPayload(rows: BudgetLineDraft[]): { payload: { dong: Record<string, unknown>[] } | null; errors: string[] } {
  const errors: string[] = [];
  const dong = rows.map((r, i) => {
    const at = `Dòng ${i + 1}`;
    const amount = r.soTien.replace(/[.\s]/g, '');
    if (!r.khoanMucId) errors.push(`${at}: chưa chọn khoản mục.`);
    if (!/^\d+$/.test(amount)) errors.push(`${at}: số tiền phải là số nguyên đồng không âm.`);
    const g = r.goc;
    const keepUnitPrice = g !== null && g.donGiaNoiBo !== null && g.soTien !== null && g.soTien === amount;
    return {
      hangMucId: r.hangMucId || null, khoanMucId: r.khoanMucId, soTien: amount, ghiChu: r.ghiChu.trim() || null,
      dongBoqKey: g?.dongBoqKey ?? null, khoiLuong: g?.khoiLuong ?? null, donGiaNoiBo: keepUnitPrice ? g.donGiaNoiBo : null,
    };
  });
  return errors.length ? { payload: null, errors } : { payload: { dong }, errors };
}

/** Tổng số tiền các dòng đang sửa (chỉ để hiện; dòng chưa hợp lệ bỏ qua). */
export function draftTotal(rows: BudgetLineDraft[]): bigint {
  return rows.reduce((s, r) => {
    const amount = r.soTien.replace(/[.\s]/g, '');
    return /^\d+$/.test(amount) ? s + BigInt(amount) : s;
  }, 0n);
}

/** Tỷ lệ chi phí mục tiêu nhập dạng "70" hoặc "70,5" (%) → phần vạn (7050); ngoài 0,01%–100% hoặc quá 2 chữ số lẻ là lỗi. */
export function percentToBp(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  const bp = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return bp >= 1 && bp <= 10_000 ? bp : null;
}

export interface RebuildResult {
  khop: boolean;
  soChungTu: number;
  soButToanTuGom: number;
  tongSoTuGom: string | null;
  tongDungLai: string | null;
  soButToanGhiBu: number;
  khoanMucThieu: string[];
  chenhLech: { nguon: CostSource; maNguon: string; hangMucId: string | null; khoanMucId: string; trenSo: string | null; dungLai: string | null }[];
}

export interface BudgetImportResult {
  trangTinh: string;
  soDongDoc: number;
  soDongHopLe: number;
  tongSoTien: string | null;
  loi: string[];
  daGhi: boolean;
}

// ---------------------------------------------------------------- M12-7d (docs/48 mục 4.6 dòng cuối)

/** So tiến độ – chi phí theo hạng mục (GET du-an/:id/chi-phi/so-tien-do): chỉ hiện cạnh nhau, không kết luận. % là phần vạn. */
export interface ProgressVsCost {
  ngay: string;
  duocXemSoTien: boolean;
  banTienDo: { id: string; ten: string; soVoi: 'BASELINE' | 'KE_HOACH_HIEN_TAI' } | null;
  toanDuAn: { tienDoThucTePhanVan: number | null; tienDoKeHoachPhanVan: number | null; chiPhiThucHienPhanVan: number | null; muc: CostLevel };
  hangMuc: { hangMucId: string; ma: string; ten: string; cap: number; soCongViec: number; tienDoThucTePhanVan: number | null; tienDoKeHoachPhanVan: number | null; chiPhiThucHienPhanVan: number | null; ngoaiDuToan: boolean; muc: CostLevel }[];
  ghiChu: string;
}
