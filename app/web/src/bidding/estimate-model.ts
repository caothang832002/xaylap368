// M17-4b (docs/51 mục M17.6 "giá dự thầu", M17.4; BID-02): kiểu dữ liệu và hàm thuần của màn hình giá dự thầu — bảng dòng, phân tích đơn
// giá, bảng giá phương án, tỷ lệ, so sánh phương án. Giao diện KHÔNG tự tính tiền: đơn giá dòng, thành tiền, tổng, phần chênh đều do máy chủ
// tính (estimate-calc.ts, số nguyên đồng, làm tròn theo dòng). Giao diện chỉ dựng lại nội dung gửi đi (chuỗi số) khi người lập sửa.
// Cách cộng là cấu trúc nội bộ đơn giản do phần mềm chọn, không phải cấu trúc dự toán của nhà nước (PL-51 — đề xuất, CHUA-DOI-CHIEU).
import type { Tone } from '../components/ui';
import { parseMoneyInput } from '../payments/model';

export type CostKind = 'VAT_LIEU' | 'NHAN_CONG' | 'MAY' | 'VAN_CHUYEN' | 'THAU_PHU' | 'KHAC';
export const COST_KINDS: CostKind[] = ['VAT_LIEU', 'NHAN_CONG', 'MAY', 'VAN_CHUYEN', 'THAU_PHU', 'KHAC'];
export const COST_KIND_LABELS: Record<CostKind, string> = { VAT_LIEU: 'Vật liệu', NHAN_CONG: 'Nhân công', MAY: 'Máy', VAN_CHUYEN: 'Vận chuyển', THAU_PHU: 'Thầu phụ', KHAC: 'Khác' };

export type PriceSource = 'NHAP_TAY' | 'GIA_MUA_GAN_NHAT' | 'THUC_TE_CONG_TRINH' | 'BANG_GIA_PHUONG_AN';
export const PRICE_SOURCE_LABELS: Record<PriceSource, string> = { NHAP_TAY: 'Nhập tay', GIA_MUA_GAN_NHAT: 'Giá mua gần nhất', THUC_TE_CONG_TRINH: 'Thực tế công trình', BANG_GIA_PHUONG_AN: 'Bảng giá phương án' };

export type EstimateStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET';
export const ESTIMATE_STATUS: Record<EstimateStatus, { text: string; tone: Tone }> = {
  NHAP: { text: 'Nháp', tone: 'nhap' },
  CHO_DUYET: { text: 'Chờ duyệt', tone: 'cho' },
  DA_DUYET: { text: 'Đã duyệt', tone: 'dat' },
};
export const estimateStatusText = (s: string) => ESTIMATE_STATUS[s as EstimateStatus]?.text ?? s;
export const estimateStatusTone = (s: string): Tone => ESTIMATE_STATUS[s as EstimateStatus]?.tone ?? 'nhap';

/** Số chữ số lẻ của hao phí (khớp NORM_DECIMALS ở máy chủ) và khối lượng. */
export const NORM_DECIMALS = 6;
export const QTY_DECIMALS = 4;

export interface CostRow {
  id?: string;
  loai: CostKind;
  ma: string;
  ten: string;
  vatTuId: string | null;
  haoPhi: string;
  /** Đơn giá nhập ở thành phần (null khi lấy theo bảng giá phương án). */
  donGia: string | null;
  /** Đơn giá thực dùng (bảng giá phương án hoặc đơn giá nhập) — máy chủ trả, chỉ để hiện. */
  donGiaDung?: string | null;
  nguon: PriceSource;
  maNguon: string | null;
}

export interface EstimateLine {
  id: string;
  ma: string;
  noiDung: string;
  donVi: string;
  khoiLuong: string;
  hangMuc: string | null;
  donGia: string | null;
  thanhTien: string | null;
  phanTich: CostRow[] | null;
}

export interface PriceRow {
  id?: string;
  loai: CostKind;
  ma: string;
  ten: string;
  donVi: string | null;
  donGia: string;
}

export interface EstimateTotals {
  tongTrucTiep: string;
  chiPhiChung: string;
  duPhong: string;
  loiNhuan: string;
  tongTruocThue: string;
  thueGtgt: string;
  tongGia: string;
  theoLoai: { loai: CostKind; ten: string; giaTri: string }[];
  thanhPhanThieuGia: number;
}

export interface EstimateDetail {
  ghiChuCachTinh: string;
  id: string;
  coHoiId: string;
  phuongAn: string;
  phienBan: number;
  trangThai: EstimateStatus;
  ghiChu: string | null;
  tyLeChiPhiChung: number | null;
  tyLeDuPhong: number | null;
  tyLeLoiNhuan: number | null;
  tinhThue: boolean;
  thueSuat: number | null;
  chepTuId: string | null;
  trinhLuc: string | null;
  duyetLuc: string | null;
  tong: EstimateTotals | null;
  dong: EstimateLine[];
  bangGia: PriceRow[] | null;
  canhBao?: string[];
}

export interface EstimateSummary {
  id: string;
  phuongAn: string;
  phienBan: number;
  trangThai: EstimateStatus;
  ghiChu: string | null;
  soDong: number;
  tong: { tongGia: string } | null;
}

export interface Comparison {
  ghiChuCachTinh: string;
  a: { id: string; phuongAn: string; phienBan: number };
  b: { id: string; phuongAn: string; phienBan: number };
  tong: Record<'tongTrucTiep' | 'chiPhiChung' | 'duPhong' | 'loiNhuan' | 'tongTruocThue' | 'thueGtgt' | 'tongGia', { a: string; b: string; chenhLech: string }>;
  theoLoai: { loai: CostKind; ten: string; a: string; b: string; chenhLech: string }[];
  dongChenh: { ma: string; co: 'CA_HAI' | 'CHI_A' | 'CHI_B'; noiDung?: string; donVi?: string; donGiaA: string | null; donGiaB: string | null; thanhTienA: string | null; thanhTienB: string | null; chenhLech: string }[];
}

export interface PurchaseReference {
  donMuaId: string;
  soDon: string;
  ngay: string;
  nhaCungCap: string | null;
  donGia: string;
  donVi: string;
  dungSoNay: { nguon: PriceSource; maNguon: string; donGia: string };
}

export interface ReferenceResult {
  thucTe: { coSoLieu: boolean; thongBao: string; ghiNhac: string; bo: unknown[] };
  giaMuaGanNhat: { duocXem: boolean; thongBao: string | null; vatTu?: { ma: string; ten: string; donVi: string }; dong: PurchaseReference[] | null } | null;
}

export const TOTAL_ROWS: [keyof Comparison['tong'], string][] = [
  ['tongTrucTiep', 'Chi phí trực tiếp'],
  ['chiPhiChung', 'Chi phí chung'],
  ['duPhong', 'Dự phòng'],
  ['loiNhuan', 'Lợi nhuận'],
  ['tongTruocThue', 'Tổng trước thuế'],
  ['thueGtgt', 'Thuế GTGT'],
  ['tongGia', 'Tổng giá'],
];

// ---------------------------------------------------------------- Số thập phân (chuỗi, không qua số thực)

/**
 * Số người dùng gõ ("1,5", "0.125", "2") → chuỗi số thập phân dấu chấm, tối đa `decimals` chữ số lẻ, không âm (khối lượng, hao phí).
 * Sai dạng thì ném lỗi tiếng Việt.
 */
export function parseDecimalInput(text: string, decimals: number, fieldName: string): string {
  const value = text.trim().replace(',', '.');
  const re = new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`);
  if (!re.test(value)) throw new Error(`${fieldName} phải là số không âm, tối đa ${decimals} chữ số lẻ.`);
  return value.replace(/^0+(?=\d)/, '');
}

/** "1.500000" → "1,5" (bỏ số 0 thừa, dấu phẩy thập phân) — hiện hao phí. */
export function formatDecimal(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const [i, f = ''] = value.split('.');
  const frac = f.replace(/0+$/, '');
  return frac ? `${i},${frac}` : i!;
}

/** Chênh lệch có dấu: "+1.000", "-500", "0". */
export function signedMoney(value: string, format: (v: string) => string): string {
  if (value === '0') return '0';
  return value.startsWith('-') ? `−${format(value.slice(1))}` : `+${format(value)}`;
}

/** Tô chênh: B cao hơn A → vàng (giá lên), thấp hơn → xanh (giá xuống), bằng nhau → không tô. */
export function diffTone(value: string): Tone | null {
  if (value === '0') return null;
  return value.startsWith('-') ? 'dat' : 'cho';
}

// ---------------------------------------------------------------- Dựng nội dung gửi

/** Một thành phần phân tích → mục gửi PUT /dong (thành phần theo bảng giá không gửi đơn giá). */
export function costInput(c: CostRow) {
  return {
    loai: c.loai,
    ma: c.ma,
    ten: c.ten,
    vatTuId: c.vatTuId ?? null,
    haoPhi: c.haoPhi,
    donGia: c.nguon === 'BANG_GIA_PHUONG_AN' ? null : c.donGia,
    nguon: c.nguon,
    maNguon: c.maNguon ?? null,
  };
}

/**
 * Toàn bộ dòng (PUT /dau-thau/gia-du-thau/:id/dong thay cả danh sách): giữ nguyên các dòng khác, thay phân tích của dòng `lineId` bằng
 * `costs` (khi có), thêm `added` vào cuối, bỏ dòng `removedId`. Dùng khi người lập chỉ có quyền thấy giá (phanTich khác null).
 */
export function linesPayload(lines: readonly EstimateLine[], change: { lineId?: string; costs?: CostRow[]; added?: Omit<EstimateLine, 'id' | 'donGia' | 'thanhTien' | 'phanTich'>; removedId?: string } = {}) {
  const dong = lines
    .filter((l) => l.id !== change.removedId)
    .map((l) => ({
      ma: l.ma,
      noiDung: l.noiDung,
      donVi: l.donVi,
      khoiLuong: l.khoiLuong,
      hangMuc: l.hangMuc ?? null,
      phanTich: (l.id === change.lineId && change.costs ? change.costs : (l.phanTich ?? [])).map(costInput),
    }));
  if (change.added) {
    if (dong.some((d) => d.ma === change.added!.ma.trim())) throw new Error(`Mã dòng "${change.added.ma.trim()}" đã có.`);
    dong.push({ ma: change.added.ma.trim(), noiDung: change.added.noiDung.trim(), donVi: change.added.donVi.trim(), khoiLuong: change.added.khoiLuong, hangMuc: change.added.hangMuc?.trim() || null, phanTich: [] });
  }
  return { dong };
}

/** Ô nhập một thành phần (chuỗi người dùng gõ) → CostRow đã kiểm dạng. */
export interface CostDraft {
  loai: CostKind;
  ma: string;
  ten: string;
  vatTuId: string;
  haoPhi: string;
  donGia: string;
  nguon: PriceSource;
  maNguon: string;
}

export const draftOf = (c: CostRow): CostDraft => ({ loai: c.loai, ma: c.ma, ten: c.ten, vatTuId: c.vatTuId ?? '', haoPhi: formatDecimal(c.haoPhi), donGia: c.donGia ?? '', nguon: c.nguon, maNguon: c.maNguon ?? '' });

export const EMPTY_COST_DRAFT: CostDraft = { loai: 'VAT_LIEU', ma: '', ten: '', vatTuId: '', haoPhi: '', donGia: '', nguon: 'NHAP_TAY', maNguon: '' };

export function costOfDraft(d: CostDraft, index: number): CostRow {
  const n = index + 1;
  if (!d.ma.trim()) throw new Error(`Thành phần ${n}: phải ghi mã (mã vật tư, nghề, loại máy…).`);
  if (!d.ten.trim()) throw new Error(`Thành phần ${n}: phải ghi tên.`);
  const haoPhi = parseDecimalInput(d.haoPhi, NORM_DECIMALS, `Thành phần ${n}: hao phí`);
  const fromSheet = d.nguon === 'BANG_GIA_PHUONG_AN';
  if (!fromSheet && d.donGia.trim() === '') throw new Error(`Thành phần ${n}: phải có đơn giá (hoặc chọn nguồn "Bảng giá phương án").`);
  return {
    loai: d.loai,
    ma: d.ma.trim(),
    ten: d.ten.trim(),
    vatTuId: d.vatTuId || null,
    haoPhi,
    donGia: fromSheet ? null : parseMoneyInput(d.donGia, `Thành phần ${n}: đơn giá`),
    nguon: d.nguon,
    maNguon: d.maNguon.trim() || null,
  };
}

/** "Dùng số này": điền đơn giá và GHI NGUỒN từ gói máy chủ trả (không tự điền khi người lập chưa bấm). */
export function applyReference(d: CostDraft, use: PurchaseReference['dungSoNay']): CostDraft {
  return { ...d, donGia: use.donGia, nguon: use.nguon, maNguon: use.maNguon };
}

export interface PriceDraft {
  loai: CostKind;
  ma: string;
  ten: string;
  donVi: string;
  donGia: string;
}

export const priceDraftOf = (p: PriceRow): PriceDraft => ({ loai: p.loai, ma: p.ma, ten: p.ten, donVi: p.donVi ?? '', donGia: p.donGia });

/** Bảng giá phương án (PUT /bang-gia thay cả bảng): kiểm dạng, báo trùng (cùng loại, cùng mã). */
export function pricesPayload(drafts: readonly PriceDraft[]) {
  const seen = new Set<string>();
  const bangGia = drafts.map((d, i) => {
    const n = i + 1;
    if (!d.ma.trim() || !d.ten.trim()) throw new Error(`Dòng ${n} của bảng giá: phải ghi mã và tên.`);
    const key = `${d.loai}:${d.ma.trim()}`;
    if (seen.has(key)) throw new Error(`Bảng giá có mục trùng: ${COST_KIND_LABELS[d.loai]} mã ${d.ma.trim()}.`);
    seen.add(key);
    return { loai: d.loai, ma: d.ma.trim(), ten: d.ten.trim(), donVi: d.donVi.trim() || null, donGia: parseMoneyInput(d.donGia, `Dòng ${n} của bảng giá: đơn giá`) };
  });
  return { bangGia };
}

/** Các nút theo trạng thái phiên bản (chỉ để ẩn bớt nút; máy chủ kiểm lại). `laBanMoiNhat`: phiên bản lớn nhất của phương án. */
export function estimateActions(status: EstimateStatus, can: { sua: boolean; xemGia: boolean }, laBanMoiNhat: boolean) {
  return {
    sua: can.sua && status === 'NHAP',
    trinh: can.sua && status === 'NHAP',
    rutLai: can.sua && status === 'CHO_DUYET',
    duyet: status === 'CHO_DUYET',
    phienBanMoi: can.sua && status !== 'NHAP' && laBanMoiNhat,
    xuat: can.xemGia,
    soSanh: can.xemGia,
  };
}
