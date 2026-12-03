// M21-11 (docs/54 mục 6.2): kiểu dữ liệu và hàm thuần cho màn hình HIỆU QUẢ (danh sách dự án, một dự án, cấu hình thuế của hợp đồng).
// Mọi con số do máy chủ tính và che (GET /hieu-qua, GET /du-an/:id/hieu-qua); giao diện chỉ định dạng, không tính lại doanh thu, chi phí, lãi.
// Số tiền là chuỗi số nguyên đồng; null = không được xem (hoặc tháng chưa đủ dữ liệu chi phí).
import { formatMoney } from '../format';

export const MANAGEMENT_LABEL = 'Số quản trị, không phải số kế toán';

export interface ProfitTotals {
  sanLuongNhatKy?: string | null;
  doanhThu: string | null;
  chiPhi: string | null;
  laiGop: string | null;
  tySuatLaiGopPhanVan: number | null;
  chuaTachThue?: boolean;
}

export interface ProfitListRow extends ProfitTotals {
  duAnId: string;
  ma: string;
  ten: string;
  denThang: string | null;
  duocXemChiPhi: boolean;
  duBaoLaiCuoi: { theoDuToanNoiBo: string | null; theoDuBaoM12: string | null } | null;
  chotGanNhat: { thang: string; trangThai: 'DA_CHOT' | 'HUY_CHOT' } | null;
  soCanhBao: number;
}

export interface ProfitList {
  nam: number;
  nhan: string;
  duAn: ProfitListRow[];
  tong: { doanhThu: string | null; chiPhi: string | null; laiGop: string | null; tySuatLaiGopPhanVan: number | null } | null;
}

export interface ProfitMonth {
  thang: number;
  sanLuongNhatKy: string | null;
  doanhThu: string | null;
  chuaTachThue: boolean;
  chiPhi: string | null;
  chiPhiTheoKhoanMuc: { khoanMucId: string; ma: string | null; ten: string | null; soTien: string }[] | null;
  laiGop: string | null;
  tySuatLaiGopPhanVan: number | null;
  duLieuChiPhi: { du: boolean; nhan: string | null; khoanMucThieu: { ma: string; ten?: string }[] } | null;
  chot: { trangThai: 'DA_CHOT' | 'HUY_CHOT'; luc: string | null; coSoDoanhThu: string; lyDoHuy: string | null; lucHuy: string | null; soGocDaDoi: boolean } | null;
}

export interface ProfitReport {
  nam: number;
  nhan: string;
  coSoDoanhThu: string;
  nhanCoSoDoanhThu: string;
  duocXemSoTien: boolean;
  duocXemChiPhi: boolean;
  thang: ProfitMonth[];
  luyKeNam: ProfitTotals;
  luyKeTuDauDuAn: ProfitTotals & { denThang: string | null };
  bangHangMuc: { thang: number | null; dong: (ProfitTotals & { hangMucId: string | null; ma: string | null; ten: string })[] };
  duBaoCuoi: {
    ngay: string;
    doanhThuDuKien: string;
    chuaTachThue: boolean;
    theoDuToanNoiBo: { chiPhiDuKien: string | null; laiDuKien: string | null; phienBanDuToan: number | null };
    theoDuBaoM12: { chiPhiDuKien: string | null; laiDuKien: string | null };
    cachTinh: string;
  } | null;
  canhBao: { ma: string; noiDung: string }[];
  ghiChu: string[];
  ghiChuChe?: string;
}

export interface VatSettingView {
  hopDongId: string;
  donGiaGomThue: boolean | null;
  thueSuatPhanVan: number | null;
  apDung: { donGiaGomThue: boolean; theoKyThanhToan: boolean; thueSuatPhanVan: number | null };
  nhan: string | null;
  capNhatLuc: string | null;
}

/** Tiền: null → "không được xem" (hoặc nhãn riêng khi tháng chưa đủ dữ liệu). */
export function moneyText(v: string | null | undefined, hidden = 'không được xem'): string {
  return v === null || v === undefined ? hidden : formatMoney(v);
}

/** Phần vạn → phần trăm có dấu phẩy, đúng cả số âm (1234 → "12,34%", -6667 → "-66,67%"). */
export function rateText(bp: number | null | undefined): string {
  if (bp === null || bp === undefined) return '—';
  const sign = bp < 0 ? '-' : '';
  const abs = Math.abs(bp);
  const whole = Math.trunc(abs / 100);
  const frac = String(abs % 100).padStart(2, '0').replace(/0+$/, '');
  return `${sign}${whole}${frac ? `,${frac}` : ''}%`;
}

/** Tô màu lãi: âm đỏ, dưới ngưỡng cấu hình vàng; ngưỡng trống (mặc định) thì không tô theo tỷ suất. */
export function profitTone(laiGop: string | null, rateBp: number | null, minBp: number | null): 'loi' | 'cho' | undefined {
  if (laiGop !== null && laiGop.startsWith('-')) return 'loi';
  if (minBp !== null && rateBp !== null && rateBp < minBp) return 'cho';
  return undefined;
}

/** "2026-03" → "Tháng 3/2026". */
export function monthLabel(key: string | null | undefined): string {
  if (!key) return '—';
  const [y, m] = key.split('-');
  return `Tháng ${Number(m)}/${y}`;
}

export const CLOSE_LABELS: Record<'DA_CHOT' | 'HUY_CHOT', string> = { DA_CHOT: 'Đã chốt', HUY_CHOT: 'Đã hủy chốt' };

/** Ô "chốt" của một tháng: đã chốt / đã hủy chốt / chưa chốt (tháng chưa chốt tính trực tiếp — docs/54 mục 4.3). */
export function closeText(chot: ProfitMonth['chot']): string {
  if (!chot) return 'Chưa chốt';
  return chot.trangThai === 'DA_CHOT' ? `Đã chốt${chot.soGocDaDoi ? ' — số gốc đã đổi sau khi chốt' : ''}` : 'Đã hủy chốt';
}

/** Tháng chốt được trên giao diện: đã kết thúc trước tháng hiện tại (máy chủ vẫn kiểm kỳ quản trị đã khóa). */
export function closableMonths(year: number, now: Date): number[] {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  if (year > y) return [];
  const last = year < y ? 12 : m - 1;
  return Array.from({ length: Math.max(0, last) }, (_, i) => i + 1);
}

/** Thuế suất nhập theo phần trăm ("10", "8", "5,5") → phần vạn; rỗng → null (chưa nhập, không có mặc định). Sai dạng → undefined. */
export function parseVatPercent(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return undefined;
  const [w, f = ''] = t.split('.');
  const bp = Number(w) * 100 + Number(f.padEnd(2, '0'));
  return bp > 10_000 ? undefined : bp;
}

/** Phần vạn → chữ để điền lại ô nhập ("1000" → "10", "550" → "5,5"). */
export function vatPercentText(bp: number | null): string {
  return bp === null ? '' : rateText(bp).replace('%', '');
}
