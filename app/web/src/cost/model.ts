// M12-7 (docs/48 mục 6.4): kiểu dữ liệu, tên thẻ, nhãn và hàm thuần của màn hình CHI PHÍ dự án.
// Giao diện không tự tính tiền: dự toán, cam kết, thực tế, đã trả, còn lại, dự báo cuối, % thực hiện và mức cảnh báo đều do máy chủ
// trả (M12-6). Số tiền người không được xem là null → hiện "không được xem".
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

export type CostSource = 'KHO_XUAT' | 'THAU_PHU' | 'HOA_DON_NCC' | 'NHAP_TAY';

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

export const SOURCE_LABELS: Record<CostSource, string> = { KHO_XUAT: 'Kho xuất', THAU_PHU: 'Thầu phụ', HOA_DON_NCC: 'Hóa đơn giao thẳng', NHAP_TAY: 'Ghi tay' };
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
