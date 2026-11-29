// TQ-5 (docs/58 mục D.5): kiểu dữ liệu và hàm thuần của bốn thẻ tổng quan.
// Mọi số tiền là chuỗi số nguyên đồng do máy chủ trả. Giao diện không cộng, không trừ, không chia các số đó.
// Chiều cao cột và bề rộng thanh chỉ là tỷ lệ hiển thị, lấy bằng phép chia số nguyên rồi mới đổi sang số điểm ảnh.

export interface SupplementRatio {
  tuSo: string;
  mauSo: string | null;
  tyLePhanVan: number | null;
  nhan: string | null;
}

export interface SupplementFlag {
  ma: string;
  ten: string;
  trongSo?: number;
}

export interface DiaryCell {
  ngay: string;
  trangThai: string;
}

export interface DiaryProjectRow {
  duAnId: string;
  ma: string;
  ten: string;
  canhBao: boolean;
  soNgayThieuLienTiep: number;
  o: DiaryCell[];
}

export interface AttentionRow {
  duAnId: string;
  ma: string;
  ten: string;
  diem: number;
  co: SupplementFlag[];
}

export interface RankRow {
  duAnId: string;
  ma: string;
  ten: string;
  soTien: string;
}

export interface CashMonthView {
  thang: string;
  thu: string;
  chi: string;
  thuan: string;
  luyKe: string;
}

export interface ChainStep {
  ma: string;
  ten: string;
  soTien: string | null;
}

export interface PartnerChain {
  doiTacId: string;
  ten: string;
  giaTri: string;
  daThucHien: string;
  daTra: string | null;
  duAnIds: string[];
}

export interface CostProjectRow {
  duAnId: string;
  ma: string;
  ten: string;
  du: boolean | null;
  nhan: string | null;
  khoanMucThieu: { ma: string; ten: string }[];
  lai: string | null;
}

export interface OverviewSupplement {
  ngay: string;
  soNgay: number;
  thang: string;
  cauHinh: { coDangDung: { ma: string; ten: string }[]; nguongThieuNhatKy: number };
  oSo: {
    phatSinh: string;
    sanLuongThucHienThang: string;
    sanLuongNghiemThuThang: string | null;
    tyLeDeNghiTrenSanLuong: SupplementRatio;
    soDuAnChamTienDo: number;
    soDuAnRuiRo: number;
  };
  nhatKy: { tuNgay: string; denNgay: string; duAn: DiaryProjectRow[] };
  chuY: AttentionRow[];
  xepHang: { giaTriHopDong: RankRow[]; phatSinh: RankRow[]; phaiThu: RankRow[] };
  tyLeDeNghi: { yNghia: string; thuocDo: string };
  dongTien: { thucTe: CashMonthView[]; duBao: CashMonthView[] } | null;
  chuoiGiaTri: {
    thu: ChainStep[];
    tamUngChuaThuHoi: string;
    chi: { thauPhu: PartnerChain[] | null; nhaCungCap: PartnerChain[] | null };
    phaiThu: { quaHan: string; trongHan: string } | null;
    phaiTra: { quaHan: string; trongHan: string } | null;
  };
  duLieuChiPhi: {
    duAn: CostProjectRow[];
    tong: { laiGop: string | null; chuaGom: number; ghiChu: string | null };
  };
}

export interface MaterialOverview {
  ngay: string;
  khoanMuc: string;
  coKhoanMuc: boolean;
  nganSach: {
    duToan: string | null;
    daMua: string | null;
    conLai: string | null;
    soDuAnKhongXemDuToan: number;
    soDuAnKhongXemMua: number;
    soDuAnKhongTinhConLai: number;
  };
  duAn: { duAnId: string; ma: string; ten: string; duToan: string | null; daMua: string | null; conLai: string | null }[];
  vatTuLonNhat: { vatTuId: string; ma: string; ten: string; donVi: string; soTien: string }[] | null;
  nhaCungCap: { doiTacId: string; ten: string; soTien: string; duAnIds: string[] }[] | null;
  ghiChu: string[];
}

export const DIARY_STATUS_LABEL: Record<string, string> = {
  DA_XAC_NHAN: 'Đã xác nhận',
  CHO_XAC_NHAN: 'Chờ xác nhận',
  NHAP: 'Nháp',
  KHONG_CO: 'Không có',
  NGAY_NGHI: 'Ngày nghỉ',
};

export type DiaryTone = 'dat' | 'cho' | 'loi' | 'nhap';

export function diaryStatusLabel(status: string): string {
  return DIARY_STATUS_LABEL[status] ?? status;
}

export function diaryStatusTone(status: string): DiaryTone {
  if (status === 'DA_XAC_NHAN') return 'dat';
  if (status === 'CHO_XAC_NHAN') return 'cho';
  if (status === 'KHONG_CO') return 'loi';
  return 'nhap';
}

/** "2026-12" → "12/26". */
export function monthLabel(key: string): string {
  const [year, month] = key.split('-');
  return year && month ? `${month}/${year.slice(2)}` : key;
}

/** Phần vạn → bề rộng thanh, không vượt 100%. Null hoặc âm thì thanh rỗng. */
export function progressBarPercent(basisPoints: number | null | undefined): string {
  if (basisPoints === null || basisPoints === undefined || basisPoints <= 0) return '0%';
  const percent = basisPoints / 100;
  return `${percent > 100 ? 100 : percent}%`;
}

export const CASH_PLOT_HEIGHT = 120;

export interface CashBarView extends CashMonthView {
  duBao: boolean;
  thuCao: number;
  chiCao: number;
}

/** Chiều cao cột theo tỷ lệ với tháng lớn nhất. Phép chia là số nguyên đồng trước khi ra số điểm ảnh. */
export function cashBars(actual: readonly CashMonthView[], forecast: readonly CashMonthView[], plot = CASH_PLOT_HEIGHT): CashBarView[] {
  const rows = [...actual.map((month) => ({ ...month, duBao: false })), ...forecast.map((month) => ({ ...month, duBao: true }))];
  let max = 0n;
  const amounts = rows.map((month) => {
    const thu = BigInt(month.thu);
    const chi = BigInt(month.chi);
    if (thu > max) max = thu;
    if (chi > max) max = chi;
    return { thu, chi };
  });
  const height = (value: bigint) => (max <= 0n || value <= 0n ? 0 : Number((value * BigInt(plot)) / max));
  return rows.map((month, index) => ({ ...month, thuCao: height(amounts[index]!.thu), chiCao: height(amounts[index]!.chi) }));
}

/** Bề rộng thanh chuỗi giá trị so với mức lớn nhất đang hiện. Null thì không vẽ. */
export function chainWidthPercent(amount: string | null, maxAmount: string): string {
  if (amount === null) return '0%';
  const value = BigInt(amount);
  const top = BigInt(maxAmount);
  if (value <= 0n || top <= 0n) return '0%';
  const percent = (value * 100n) / top;
  return `${percent > 100n ? 100n : percent}%`;
}

/** Mức lớn nhất trong các số đang hiện (bỏ số bị che và số âm). */
export function chainMax(amounts: readonly (string | null)[]): string {
  let max = 0n;
  for (const amount of amounts) {
    if (amount === null) continue;
    const value = BigInt(amount);
    if (value > max) max = value;
  }
  return max.toString();
}

/** Đối tác chỉ thuộc một dự án thì mở đúng sổ công nợ. Nhiều dự án thì không có một địa chỉ. */
export function partnerDebtPath(kind: 'thau-phu' | 'nha-cung-cap', projectIds: readonly string[]): string | null {
  if (projectIds.length !== 1) return null;
  const id = projectIds[0];
  return kind === 'thau-phu' ? `du-an/${id}/dong-tien/cong-no` : `du-an/${id}/kho/cong-no`;
}

export function hiddenProjectNote(count: number): string | null {
  return count > 0 ? `chưa gồm ${count} dự án bạn không được xem số này` : null;
}

export const DIARY_WINDOWS = [7, 14, 30] as const;
export type DiaryWindow = (typeof DIARY_WINDOWS)[number];

/** Ô chọn trả chuỗi "7" | "14" | "30". Giá trị khác thì bỏ, không đổi số ngày đang xem. */
export function parseDiaryWindow(value: string): DiaryWindow | null {
  if (value === '7') return 7;
  if (value === '14') return 14;
  if (value === '30') return 30;
  return null;
}

export function isDiaryWindow(value: string): boolean {
  return parseDiaryWindow(value) !== null;
}
