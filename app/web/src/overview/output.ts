// M21-11b (docs/54 mục 6.4): kiểu dữ liệu và hàm thuần của phần sản lượng, lãi gộp trên tổng quan lãnh đạo (GET /tong-quan/san-luong).
// Mọi số do máy chủ tính; giao diện không cộng, không chia. Số `null` là số người xem không được xem: hiện "không được xem", không hiện 0.
export interface OverviewOutputRow {
  duAnId: string;
  ma: string;
  ten: string;
  sanLuongThang: string | null;
  keHoachThang: string | null;
  hoanThanhThangPhanVan: number | null;
  laiGopLuyKe: string | null;
  tySuatLaiGopLuyKePhanVan: number | null;
}

export interface OverviewOutput {
  ngay: string;
  nam: number;
  thang: number;
  nhanThuocDo: string;
  duAn: OverviewOutputRow[];
  /** Chỉ vai trò toàn công ty có quyền xem sản lượng; người khác là null. */
  /** M32-16e: `soDauKy` — số dự án đã cộng sản lượng năm của số đầu kỳ (trước thuế), tổng phần cộng, số dự án không quy được về trước thuế. */
  congTyNam: { mucTieu: string | null; keHoach: string; thucHien: string; hoanThanhPhanVan: number | null; soDuAn: number; soDauKy?: { soDuAn: number; sanLuong: string; soDuAnKhongQuyDuoc: number } } | null;
  ghiChu: string[];
}

/** Màu của % hoàn thành kế hoạch tháng: dưới 50% đỏ, dưới 90% vàng, còn lại xanh; chưa có kế hoạch thì không tô. Chỉ để nhìn nhanh. */
export function completionTone(bp: number | null): 'loi' | 'cho' | 'dat' | undefined {
  if (bp === null) return undefined;
  if (bp < 5000) return 'loi';
  if (bp < 9000) return 'cho';
  return 'dat';
}

/** Lãi gộp âm (chuỗi số nguyên đồng bắt đầu bằng dấu trừ). */
export const isNegativeMoney = (value: string | null) => value !== null && value.startsWith('-');

/** M32-16e: chú thích ô "Thực hiện từ đầu năm" khi có dự án cộng số đầu kỳ (nguồn "số đầu kỳ"). */
export function openingNote(measureLabel: string, opening: { soDuAn: number; soDuAnKhongQuyDuoc: number } | undefined): string {
  const parts = [measureLabel];
  if (opening && opening.soDuAn > 0) parts.push(`gồm số đầu kỳ của ${opening.soDuAn} dự án`);
  if (opening && opening.soDuAnKhongQuyDuoc > 0) parts.push(`${opening.soDuAnKhongQuyDuoc} dự án chưa cộng số đầu kỳ (các hợp đồng khác thuế suất)`);
  return parts.filter(Boolean).join(' · ');
}
