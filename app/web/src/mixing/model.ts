// M16-4 (docs/51 mục M16.6): kiểu dữ liệu, nhãn và hàm thuần của màn hình Trạm trộn, Nhận vé giao (điện thoại công trường) và Chuyến
// xe. Số lượng máy chủ trả dạng "6.0000" (4 chữ số lẻ); giao diện chỉ hiển thị, mọi phép tính tiền, sai số, bảng kê do máy chủ làm.

export const MIXING_TABS = ['hom-nay', 'me-tron', 've-giao', 'cap-phoi', 'doi-chieu'] as const;
export type MixingTab = (typeof MIXING_TABS)[number];
export const isMixingTab = (v: string | undefined): v is MixingTab => (MIXING_TABS as readonly string[]).includes(v ?? '');
export const MIXING_TAB_LABELS: Record<MixingTab, string> = { 'hom-nay': 'Hôm nay', 'me-tron': 'Mẻ trộn', 've-giao': 'Vé giao', 'cap-phoi': 'Cấp phối', 'doi-chieu': 'Đối chiếu' };

export const HAUL_TABS = ['chuyen', 'bang-ke', 'dia-diem', 'nhien-lieu'] as const;
export type HaulTab = (typeof HAUL_TABS)[number];
export const isHaulTab = (v: string | undefined): v is HaulTab => (HAUL_TABS as readonly string[]).includes(v ?? '');
export const HAUL_TAB_LABELS: Record<HaulTab, string> = { chuyen: 'Chuyến xe', 'bang-ke': 'Bảng kê xe thuê', 'dia-diem': 'Địa điểm – tuyến', 'nhien-lieu': 'Nhiên liệu' };

/** Quyền hiện mục menu (máy chủ vẫn kiểm từng thao tác). */
export const MIXING_MENU_PERMISSIONS = ['TRAM_TRON_XEM', 'TRAM_TRON_GHI', 'CAP_PHOI_SUA'];
export const HAUL_MENU_PERMISSIONS = ['CHUYEN_XE_GHI', 'CHUYEN_XE_XAC_NHAN'];

export interface Plant {
  id: string;
  ma: string;
  ten: string;
  loaiSanPham: string;
  diaDiem?: string | null;
  khoId?: string;
  canMayId?: string | null;
  truongTramId?: string | null;
  dangDung: boolean;
  soMeCanXuLy?: number;
}

// TT-UI-1: lập, sửa trạm. Danh mục chọn lấy từ GET /tram-tron/lua-chon (máy chủ chỉ trả kho công ty đang dùng).
export interface PlantOptions {
  loaiSanPham: { ma: string; ten: string }[];
  kho: { id: string; ma: string; ten: string }[];
  may: { id: string; ma: string; ten: string }[];
  nguoi: { id: string; hoTen: string }[];
}

export interface PlantForm {
  ma: string;
  ten: string;
  loaiSanPham: string;
  diaDiem: string;
  khoId: string;
  canMayId: string;
  truongTramId: string;
  dangDung: boolean;
}

export const plantFormOf = (p?: Plant | null): PlantForm => ({
  ma: p?.ma ?? '',
  ten: p?.ten ?? '',
  loaiSanPham: p?.loaiSanPham ?? '',
  diaDiem: p?.diaDiem ?? '',
  khoId: p?.khoId ?? '',
  canMayId: p?.canMayId ?? '',
  truongTramId: p?.truongTramId ?? '',
  dangDung: p?.dangDung ?? true,
});

/** Kiểm sơ trước khi gửi (máy chủ vẫn kiểm lại: loại sản phẩm theo cấu hình, kho phải là kho công ty). */
export function plantFormProblem(f: PlantForm, isNew: boolean): string | null {
  if (isNew && !f.ma.trim()) return 'Phải ghi mã trạm.';
  if (!f.ten.trim()) return 'Phải ghi tên trạm.';
  if (!f.loaiSanPham) return 'Phải chọn loại sản phẩm.';
  if (!f.khoId) return 'Phải chọn kho nguyên liệu (kho công ty).';
  return null;
}

/** Thân gửi máy chủ: lập mới gửi mã; sửa thì không gửi mã (mã trạm không đổi) mà gửi thêm trạng thái đang dùng. */
export function plantPayload(f: PlantForm, isNew: boolean) {
  const common = { ten: f.ten.trim(), loaiSanPham: f.loaiSanPham, diaDiem: f.diaDiem.trim() || null, khoId: f.khoId, canMayId: f.canMayId || null, truongTramId: f.truongTramId || null };
  return isNew ? { ma: f.ma.trim(), ...common } : { ...common, dangDung: f.dangDung };
}

export interface BatchComponent {
  vatTuId: string;
  dat: string;
  thucCan: string;
  soLo: string | null;
  saiSoChoPhep: number | null;
  lech: number | null;
  vuot: boolean;
}
export interface Batch {
  id: string;
  so: string;
  thoiDiemTron: string;
  ngay: string;
  capPhoi: { id: string; ma: string; phienBan: number; tenSanPham: string; donVi: 'M3' | 'TAN' };
  khoiLuong: string;
  nguon: 'NHAP_TAY' | 'TEP_TRAM';
  trangThai: 'BINH_THUONG' | 'CAN_XU_LY' | 'DA_XU_LY';
  xuLy: { cachXuLy: string } | null;
  thanhPhan: BatchComponent[];
}

export interface Design {
  id: string;
  ma: string;
  tenSanPham: string;
  phienBan: number;
  donVi: 'M3' | 'TAN';
  trangThai: 'NHAP' | 'DA_DUYET' | 'HET_HIEU_LUC';
  hieuLucTu: string | null;
  hieuLucDen: string | null;
  canCuDuyet: { soVanBan: string; ngayVanBan: string | null; benDuyet: string | null } | null;
  thanhPhan: { vatTuId: string; khoiLuong: string; saiSoChoPhep: number | null }[];
}

export type TicketStatus = 'DA_XUAT' | 'DA_NHAN' | 'NHAN_THIEU' | 'HUY';
export interface Ticket {
  id: string;
  tramId: string;
  maTram: string;
  so: string;
  maCapPhoi: string;
  donVi: 'M3' | 'TAN';
  me: { meId: string; soMe: string; khoiLuong: string }[];
  xeMayId: string | null;
  bienSoXe: string | null;
  tenTaiXe: string | null;
  gioDi: string;
  ngay: string;
  gioDen: string | null;
  duAnId: string;
  viTri: string | null;
  khoiLuongXuat: string;
  khoiLuongNhan: string | null;
  khoiLuongLoai: string | null;
  tenLyDoLoai: string | null;
  trangThai: TicketStatus;
  maMauThiNghiem: string | null;
  donGia: string | null;
  thanhTien: string | null;
  canhBao: string[];
}

export interface ReconRow {
  ngay: string;
  maTram: string | null;
  maCapPhoi: string;
  sanXuat: string;
  xuat: string;
  chuaLenVe: string;
  duAn: { duAnId: string; maDuAn: string | null; soVe: number; xuat: string; nhan: string; loai: string; chuaXacNhan: string; chenh: string; soVeNhanThieu: number }[];
}
export interface Recon {
  dong: ReconRow[];
  veNhanThieu: { id: string; so: string; ngay: string; xuat: string; nhan: string; loai: string; thieu: string }[];
  ghiChu: string;
}

export const TICKET_STATUS: Record<TicketStatus, [string, 'dat' | 'cho' | 'loi' | 'nhap']> = {
  DA_XUAT: ['Đang đến', 'cho'],
  DA_NHAN: ['Đã nhận', 'dat'],
  NHAN_THIEU: ['Nhận thiếu', 'loi'],
  HUY: ['Đã hủy', 'nhap'],
};
export const BATCH_STATUS: Record<Batch['trangThai'], [string, 'dat' | 'cho' | 'loi' | 'nhap']> = {
  BINH_THUONG: ['Bình thường', 'dat'],
  CAN_XU_LY: ['Cần xử lý', 'loi'],
  DA_XU_LY: ['Đã xử lý', 'nhap'],
};
export const DESIGN_STATUS: Record<Design['trangThai'], [string, 'dat' | 'cho' | 'loi' | 'nhap']> = {
  NHAP: ['Nháp', 'nhap'],
  DA_DUYET: ['Đã duyệt', 'dat'],
  HET_HIEU_LUC: ['Hết hiệu lực', 'nhap'],
};
export const REJECT_REASONS: { code: string; label: string }[] = [
  { code: 'TRA_VE', label: 'Trả về' },
  { code: 'HONG', label: 'Hỏng' },
  { code: 'QUA_GIO', label: 'Quá giờ' },
  { code: 'KHAC', label: 'Khác' },
];
export const unitLabel = (u: string) => (u === 'M3' ? 'm3' : u === 'TAN' ? 'tấn' : u);

/** "6.0000" → "6"; "3.2500" → "3,25" (dấu phẩy thập phân kiểu Việt Nam). */
export function qty(text: string | null | undefined): string {
  if (text == null || text === '') return '—';
  const [whole, frac = ''] = text.split('.');
  const f = frac.replace(/0+$/, '');
  const w = (whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return f ? `${w},${f}` : w;
}

/** Ô nhập số kiểu Việt Nam ("3,25") → chuỗi gửi máy chủ ("3.25"); trống → null. */
export function qtyInput(text: string): string | null {
  const t = text.trim().replace(/\s/g, '');
  if (!t) return null;
  return t.replace(/\./g, '').replace(',', '.');
}

/** Lệch sai số (phần vạn) → "+1,25%"; null khi thành phần chưa có sai số cho phép (không đánh giá). */
export function deviationText(bp: number | null): string {
  if (bp === null) return '—';
  const pct = (bp / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
  return `${bp > 0 ? '+' : ''}${pct}%`;
}

/** Tô màu thành phần mẻ: vượt sai số → lỗi; có sai số cho phép mà trong giới hạn → đạt; chưa có sai số → không đánh giá. */
export function componentTone(c: Pick<BatchComponent, 'saiSoChoPhep' | 'vuot'>): 'loi' | 'dat' | 'nhap' {
  if (c.vuot) return 'loi';
  return c.saiSoChoPhep === null ? 'nhap' : 'dat';
}

/** KPI thẻ Hôm nay từ mẻ và vé của ngày (cộng số 4 chữ số lẻ bằng số nguyên để khỏi sai số dấu phẩy động). */
export function todayKpis(batches: readonly Pick<Batch, 'khoiLuong' | 'trangThai'>[], tickets: readonly Pick<Ticket, 'khoiLuongXuat' | 'khoiLuongNhan' | 'trangThai'>[]) {
  const scaled = (t: string | null) => (t ? BigInt(t.replace('.', '')) : 0n);
  const fmt = (v: bigint) => `${v / 10_000n}.${(v % 10_000n).toString().padStart(4, '0')}`;
  const live = tickets.filter((t) => t.trangThai !== 'HUY');
  return {
    soMe: batches.length,
    sanXuat: fmt(batches.reduce((a, b) => a + scaled(b.khoiLuong), 0n)),
    daXuat: fmt(live.reduce((a, t) => a + scaled(t.khoiLuongXuat), 0n)),
    daNhan: fmt(live.reduce((a, t) => a + scaled(t.khoiLuongNhan), 0n)),
    canXuLy: batches.filter((b) => b.trangThai === 'CAN_XU_LY').length,
  };
}

/** Vé trong ngày gom theo xe (máy hoặc biển số xe ngoài), xe nhiều vé lên trước. */
export function ticketsByVehicle<T extends Pick<Ticket, 'xeMayId' | 'bienSoXe'>>(tickets: readonly T[], vehicleName: (id: string) => string): { xe: string; ve: T[] }[] {
  const map = new Map<string, T[]>();
  for (const t of tickets) {
    const key = t.xeMayId ? vehicleName(t.xeMayId) : t.bienSoXe || 'Xe chưa ghi';
    map.set(key, [...(map.get(key) ?? []), t]);
  }
  return [...map].map(([xe, ve]) => ({ xe, ve })).sort((a, b) => b.ve.length - a.ve.length || a.xe.localeCompare(b.xe, 'vi'));
}

/** Kiểm form xác nhận nhận vé trên điện thoại trước khi gửi (máy chủ vẫn kiểm lại). Trả câu lỗi hoặc null. */
export function receiveProblem(exported: string, received: string, rejected: string, reason: string): string | null {
  const r = qtyInput(received);
  const x = qtyInput(rejected);
  if (r === null || !/^\d+(\.\d{1,4})?$/.test(r)) return 'Ghi khối lượng nhận (số không âm, tối đa 4 chữ số lẻ).';
  if (x !== null && !/^\d+(\.\d{1,4})?$/.test(x)) return 'Khối lượng loại phải là số không âm.';
  if (x !== null && Number(x) > 0 && !reason) return 'Có khối lượng loại thì chọn lý do.';
  const toScaled = (s: string) => BigInt((s.includes('.') ? s : `${s}.`).replace(/\.(\d*)$/, (_m, d: string) => d.padEnd(4, '0')));
  if (toScaled(r) + (x ? toScaled(x) : 0n) > toScaled(exported)) return 'Khối lượng nhận cộng khối lượng loại vượt khối lượng xuất của vé.';
  return null;
}

// ---------------------------------------------------------------- Chuyến xe

export type HaulLocationKind = 'TRAM' | 'MO' | 'BAI_THAI' | 'KHO' | 'CONG_TRUONG';
export const LOCATION_KIND_LABELS: Record<HaulLocationKind, string> = { TRAM: 'Trạm', MO: 'Mỏ', BAI_THAI: 'Bãi thải', KHO: 'Kho', CONG_TRUONG: 'Công trường' };
export interface HaulLocation {
  id: string;
  ma: string;
  ten: string;
  loai: HaulLocationKind;
  duAnId: string | null;
  lyTrinh: string | null;
  dangDung: boolean;
}
export interface HaulRoute {
  id: string;
  diemDiId: string;
  diemDenId: string;
  diemDi?: string;
  diemDen?: string;
  cuLyKm: string;
  hieuLucTu: string;
  coChieuVe: boolean;
}
export type TripStatus = 'NHAP' | 'DA_XAC_NHAN' | 'HUY';
export interface Trip {
  id: string;
  xeMayId: string;
  tenTaiXe: string | null;
  ngay: string;
  diemNhanId: string;
  diemDoId: string;
  cuLyKm: string | null;
  cachTinh: 'PHIEU_CAN' | 'THUNG_XE';
  soPhieuCan: string | null;
  heSoDay: string | null;
  khoiLuong: string;
  donVi: 'M3' | 'TAN';
  duAnId: string | null;
  trangThai: TripStatus;
  nguoiGhiId: string | null;
  canhBao?: string[];
}
export const TRIP_STATUS: Record<TripStatus, [string, 'dat' | 'cho' | 'loi' | 'nhap']> = {
  NHAP: ['Chờ xác nhận', 'cho'],
  DA_XAC_NHAN: ['Đã xác nhận', 'dat'],
  HUY: ['Đã hủy', 'nhap'],
};

export interface TripForm {
  xeMayId: string;
  ngay: string;
  diemNhanId: string;
  diemDoId: string;
  tenTaiXe: string;
  cachTinh: 'PHIEU_CAN' | 'THUNG_XE';
  phieuCanId: string;
  heSoDay: string;
  ghiChu: string;
}

/** Gói dữ liệu gửi khi ghi chuyến; `maYeuCau` để điện thoại gửi lại khi mạng chập chờn không sinh chuyến thứ hai. */
export function tripPayload(f: TripForm, requestKey: string) {
  return {
    maYeuCau: requestKey,
    xeMayId: f.xeMayId,
    ngay: f.ngay,
    diemNhanId: f.diemNhanId,
    diemDoId: f.diemDoId,
    tenTaiXe: f.tenTaiXe.trim() || null,
    cachTinh: f.cachTinh,
    ...(f.cachTinh === 'PHIEU_CAN' ? { phieuCanId: f.phieuCanId || null } : { heSoDay: qtyInput(f.heSoDay) }),
    ghiChu: f.ghiChu.trim() || null,
  };
}

/** Câu lỗi phía giao diện trước khi gửi (máy chủ vẫn kiểm): thùng xe phải có hệ số đầy, phiếu cân phải chọn phiếu. */
export function tripFormProblem(f: TripForm): string | null {
  if (!f.xeMayId || !f.diemNhanId || !f.diemDoId || !f.ngay) return 'Chọn xe, ngày, điểm nhận và điểm đổ.';
  if (f.diemNhanId === f.diemDoId) return 'Điểm nhận và điểm đổ phải khác nhau.';
  if (f.cachTinh === 'PHIEU_CAN' && !f.phieuCanId) return 'Chuyến tính theo phiếu cân phải chọn phiếu cân.';
  if (f.cachTinh === 'THUNG_XE' && !qtyInput(f.heSoDay)) return 'Chuyến tính theo thùng xe phải nhập hệ số đầy.';
  return null;
}

export const HAUL_RENTAL_UNITS = ['CHUYEN', 'M3', 'TAN', 'TAN_KM'];

export interface Statement {
  thang: string;
  donViTinh: string;
  soChuyen: number;
  soLuongTinhTien: string;
  giaTri: string | null;
  duocXemTien: boolean;
  dienGiai: string[];
  hoaDon: { hoaDonId: string; so: string; kyHieu: string; ngay: string; kyThueTu: string; kyThueDen: string; trangThai: string; truocThue: string | null; giaTriBangKe: string | null; chenh: string | null; giaiTrinh: string | null }[];
}

export interface FuelCheck {
  soChuyen: number;
  soChuyenThieuCuLy: number;
  tongKm: string;
  tongLit: string;
  thucTe: string | null;
  dinhMuc: string | null;
  donVi: string;
  batThuong: boolean;
  nguongPhanTram: number;
  ghiChu: string;
  cachTinh: string;
}

/** Mã yêu cầu cho một lần ghi (giữ nguyên khi người dùng bấm gửi lại). */
export function newRequestKey(): string {
  const c = globalThis.crypto as Crypto | undefined;
  return `cx-${c?.randomUUID ? c.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`}`;
}
