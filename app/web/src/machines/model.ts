// M13-7 (docs/49 mục 6.2, 6.3, 6.6): kiểu dữ liệu, nhãn và hàm thuần cho màn hình máy thi công.
// Giao diện KHÔNG tự tính trạng thái máy, đến hạn bảo dưỡng, tiêu hao, nằm không hay quyền: đều do máy chủ (M13-4, M13-5, M13-6, M13-7)
// trả. Ở đây chỉ đổi đơn vị để hiện (phút → giờ), xếp cột, lọc trên danh sách đã tải và dựng đường dẫn.

export type MachineStatus = 'SAN_SANG' | 'DANG_LAM' | 'HONG' | 'DANG_SUA' | 'NGUNG_DUNG' | 'DA_TRA';
export type WorkOrderStatus = 'MOI' | 'DA_DUYET' | 'DANG_SUA' | 'CHO_PHU_TUNG' | 'XONG' | 'DONG' | 'HUY';
export type Tone = 'dat' | 'cho' | 'loi' | 'nhap' | 'tin';

/**
 * Các quyền được xem danh mục máy (khớp VIEW_PERMISSIONS của máy chủ M13-4) và quyền cấu hình (MAY_CAU_HINH — quản trị mở phần Cấu hình
 * từ mục này) — chỉ để ẩn, hiện mục menu.
 */
export const MACHINE_MENU_PERMISSIONS = ['CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM', 'NHAN_CONG_DANH_MUC_SUA', 'DON_GIA_NOI_BO_XEM', 'MAY_SUA', 'MAY_BAO_HONG', 'MAY_SUA_CHUA_XU_LY', 'DIEU_PHOI_SUA', 'MAY_CAU_HINH'];

export const MACHINE_STATUS: Record<MachineStatus, [string, Tone]> = {
  SAN_SANG: ['Sẵn sàng', 'tin'],
  DANG_LAM: ['Đang làm', 'dat'],
  HONG: ['Hỏng', 'loi'],
  DANG_SUA: ['Đang sửa', 'cho'],
  NGUNG_DUNG: ['Ngừng dùng', 'nhap'],
  DA_TRA: ['Đã trả', 'nhap'],
};
export const OWNERSHIP_LABELS: Record<string, string> = { CUA_368: 'Của 368', THUE: 'Thuê' };
export const MEASURE_LABELS: Record<string, string> = { GIO_MAY: 'Giờ máy (đồng hồ)', CA: 'Theo ca', KM: 'Km (xe)' };
export const METER_SOURCE_LABELS: Record<string, string> = { THE_CHAM_CONG: 'Thẻ chấm công', NHIEN_LIEU: 'Đổ nhiên liệu', SUA_CHUA: 'Sửa chữa', NHAP_TAY: 'Ghi tay', THIET_BI: 'Thiết bị' };
export const PLAN_STATE: Record<string, [string, Tone]> = { DEN_HAN: ['Đến hạn', 'loi'], SAP_DEN_HAN: ['Sắp đến hạn', 'cho'], CHUA_DEN_HAN: ['Chưa đến hạn', 'nhap'] };
export const RENTAL_STATE: Record<string, [string, Tone]> = { DANG_THUE: ['Đang thuê', 'dat'], QUA_HAN_TRA: ['Quá ngày trả', 'loi'], DA_TRA: ['Đã trả', 'nhap'] };
// M16-3 (docs/51 mục M16.4): xe thuê tính theo chuyến xe đã xác nhận — chuyến, m3, tấn, tấn × km (không có mức tối thiểu).
export const RENTAL_UNIT_LABELS: Record<string, string> = { GIO: 'giờ', CA: 'ca', NGAY: 'ngày', THANG: 'tháng', CHUYEN: 'chuyến', M3: 'm3', TAN: 'tấn', TAN_KM: 'tấn.km' };
export const NO_MINIMUM_UNITS: readonly string[] = ['THANG', 'CHUYEN', 'M3', 'TAN', 'TAN_KM'];

export const WORK_ORDER_STATUS: Record<WorkOrderStatus, [string, Tone]> = {
  MOI: ['Mới báo', 'cho'],
  DA_DUYET: ['Đã duyệt', 'tin'],
  DANG_SUA: ['Đang sửa', 'cho'],
  CHO_PHU_TUNG: ['Chờ phụ tùng', 'cho'],
  XONG: ['Xong', 'dat'],
  DONG: ['Đã đóng', 'nhap'],
  HUY: ['Đã hủy', 'nhap'],
};
/** Cột của bảng lệnh trên máy tính (dạng cột theo trạng thái); lệnh đã hủy không có cột riêng (lọc mới thấy). */
export const WORK_ORDER_COLUMNS: WorkOrderStatus[] = ['MOI', 'DA_DUYET', 'DANG_SUA', 'CHO_PHU_TUNG', 'XONG', 'DONG'];
/** Bước chuyển hợp lệ — bản sao để hiện nút; máy chủ (maintenance-calc.ts) vẫn là nơi kiểm. */
export const WORK_ORDER_NEXT: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  MOI: ['DA_DUYET', 'HUY'],
  DA_DUYET: ['DANG_SUA', 'HUY'],
  DANG_SUA: ['CHO_PHU_TUNG', 'XONG', 'HUY'],
  CHO_PHU_TUNG: ['DANG_SUA', 'HUY'],
  XONG: ['DONG'],
  DONG: [],
  HUY: [],
};
export const TRANSITION_LABELS: Record<WorkOrderStatus, string> = {
  MOI: 'Mới báo',
  DA_DUYET: 'Duyệt lệnh',
  DANG_SUA: 'Bắt đầu sửa',
  CHO_PHU_TUNG: 'Chờ phụ tùng',
  XONG: 'Ghi xong',
  DONG: 'Đóng lệnh',
  HUY: 'Hủy lệnh',
};
export const SEVERITY_LABELS: Record<string, string> = { DUNG_MAY: 'Dừng máy', VAN_CHAY: 'Máy vẫn chạy được' };
export const KIND_LABELS: Record<string, string> = { SUA_CHUA: 'Sửa chữa', BAO_DUONG: 'Bảo dưỡng' };

// ---------------------------------------------------------------- Kiểu dữ liệu máy chủ trả

export interface MachineRow {
  id: string;
  ma: string;
  ten: string;
  loaiMay: string;
  hang: string | null;
  doi: number | null;
  bienSo: string | null;
  soKhungSoMay: string | null;
  soHuu: 'CUA_368' | 'THUE';
  cachDo: 'GIO_MAY' | 'CA' | 'KM';
  dinhMucNhienLieu: string | null;
  nhienLieuVatTuId: string | null;
  canKiemDinh: boolean;
  trangThai: MachineStatus;
  ghiChu: string | null;
  dongHoHienTai: string | null;
  dongHoLuc: string | null;
  kiemDinhConHanDen: string | null;
  dieuKienSuDung: { tinhTrang: string; duDieuKienSuDung: boolean; nhan: string; lyDo: string[] } | null;
  duocXemDonGia: boolean;
  donGiaHienHanh: string | null;
  donViDonGia: string | null;
  donGiaGomNhienLieu: boolean | null;
}

export interface MachineBoardRow {
  mayId: string;
  duAnDangO: { id: string; ma: string; ten: string } | null;
  ngayNamKhong: number | null;
  baoDuongKeTiep: { keHoachId: string; ten: string; trangThai: string; conGio: string | null; conNgay: number | null; lyDo: string | null } | null;
}

export interface MachineBoard {
  kpi: { tongMay: number; dangLam: number; hongDangSua: number; mayThueNamKhong: number; baoDuongDenHan: number; nguongNamKhong: number };
  may: MachineBoardRow[];
  ghiChu: string;
}

export interface MachineDetail extends MachineRow {
  dongHo: { id: string; thoiDiem: string; soDongHo: string; nguon: string; thayDongHo: boolean; lyDo: string | null; canhBao: string | null }[];
  kiemDinh: { id: string; duAnId: string; loaiKiemDinh: string; soGiayChungNhan: string; toChucKiemDinh: string; ngayKiemDinh: string; hanKiemDinh: string; ketQua: string; ghiChu: string | null }[];
  donGia: MachineRateRow[] | null;
}

export interface MachineRateRow {
  id: string;
  tuNgay: string;
  soTien: string;
  donVi: string;
  daGomNhienLieu: boolean;
  ghiChu: string | null;
}

export interface HoursDay {
  ngay: string;
  phutChay: number;
  phutCho: number;
}
export interface HoursReport {
  tuNgay: string;
  denNgay: string;
  ngay: HoursDay[];
  tongPhutChay: number;
  tongPhutCho: number;
  ghiChu: string;
}

export interface WorkOrderRow {
  id: string;
  soLenh: string;
  duAnId: string | null;
  mayId: string;
  maMay: string;
  tenMay: string;
  loai: 'SUA_CHUA' | 'BAO_DUONG';
  moTa: string;
  mucDo: string | null;
  trangThai: WorkOrderStatus;
  nhanTrangThai: string;
  doiTrangThaiLuc: string;
  baoLuc: string;
  tenNguoiSua: string | null;
  xongLuc: string | null;
  ketQua: string | null;
  chiPhiNgoai: string | null;
  soChungTuChiPhi: string | null;
  duocXemTien: boolean;
  phutDungMay: number;
  dangDungMay: boolean;
}

export interface WorkOrderDetail extends WorkOrderRow {
  lichSu: { tuTrangThai: WorkOrderStatus | null; sangTrangThai: WorkOrderStatus; nguoiId: string; luc: string; ghiChu: string | null }[];
  phuTung: { phieuId: string; soPhieu: string; ngay: string; maVatTu: string; tenVatTu: string; donVi: string; soLuong: string; giaTri: string | null }[];
  canhBaoDongHo?: string | null;
}

// ---------------------------------------------------------------- Hàm thuần

/** Phút → chuỗi giờ (tối đa 2 chữ số lẻ, dấu phẩy thập phân). Chỉ để hiện; số gốc vẫn là phút nguyên. */
export function minutesText(minutes: number): string {
  const h = Math.floor(Math.abs(minutes) / 60);
  const rest = Math.abs(minutes) % 60;
  const frac = rest === 0 ? '' : `,${String(Math.round((rest * 100) / 60)).padStart(2, '0').replace(/0$/, '')}`;
  return `${minutes < 0 ? '−' : ''}${h}${frac}`;
}

/** Số có 4 chữ số lẻ của máy chủ (đồng hồ, lít) → bỏ số 0 thừa, dấu phẩy thập phân, chấm ngăn nghìn. */
export function scaledText(value: string | null | undefined): string {
  if (value == null || value === '') return '—';
  const [intPart, frac = ''] = value.split('.');
  const neg = intPart.startsWith('-');
  const digits = (neg ? intPart.slice(1) : intPart).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const f = frac.replace(/0+$/, '');
  return `${neg ? '−' : ''}${digits}${f ? `,${f}` : ''}`;
}

/** Cột của biểu đồ giờ máy: chiều cao theo phần nghìn của cột cao nhất (số nguyên, không dùng số thực để so). */
export function barHeights(days: readonly HoursDay[]): { ngay: string; chay: number; cho: number }[] {
  const max = Math.max(1, ...days.map((d) => d.phutChay + d.phutCho));
  return days.map((d) => ({ ngay: d.ngay, chay: Math.round((d.phutChay * 1000) / max), cho: Math.round((d.phutCho * 1000) / max) }));
}

export interface MachineFilter {
  tim: string;
  loai: string;
  trangThai: string;
  soHuu: string;
  duAnId: string;
}
export const EMPTY_FILTER: MachineFilter = { tim: '', loai: '', trangThai: '', soHuu: '', duAnId: '' };

/** Lọc danh sách máy đã tải (tìm theo mã, tên, biển số; loại; trạng thái; sở hữu; dự án đang ở). */
export function filterMachines(rows: readonly MachineRow[], board: ReadonlyMap<string, MachineBoardRow>, f: MachineFilter): MachineRow[] {
  const q = f.tim.trim().toLowerCase();
  return rows.filter(
    (m) =>
      (!q || m.ma.toLowerCase().includes(q) || m.ten.toLowerCase().includes(q) || (m.bienSo ?? '').toLowerCase().includes(q)) &&
      (!f.loai || m.loaiMay === f.loai) &&
      (!f.trangThai || m.trangThai === f.trangThai) &&
      (!f.soHuu || m.soHuu === f.soHuu) &&
      (!f.duAnId || board.get(m.id)?.duAnDangO?.id === f.duAnId),
  );
}

/** Xếp lệnh vào cột theo trạng thái (bảng trên máy tính). */
export function ordersByStatus(rows: readonly WorkOrderRow[]): Record<WorkOrderStatus, WorkOrderRow[]> {
  const result = { MOI: [], DA_DUYET: [], DANG_SUA: [], CHO_PHU_TUNG: [], XONG: [], DONG: [], HUY: [] } as Record<WorkOrderStatus, WorkOrderRow[]>;
  for (const o of rows) result[o.trangThai].push(o);
  return result;
}

/** Tab của chi tiết máy. Thẻ "Điều động" chờ M13-8; thẻ "Thuê" chỉ hiện với máy thuê. */
export const MACHINE_TABS = [
  ['thong-tin', 'Thông tin'],
  ['gio-may', 'Giờ máy'],
  ['nhien-lieu', 'Nhiên liệu'],
  ['bao-duong', 'Bảo dưỡng – sửa chữa'],
  ['kiem-dinh', 'Kiểm định'],
  ['nhan', 'Tem QR'],
  ['dieu-dong', 'Điều động'],
  ['thue', 'Thuê'],
] as const;
export type MachineTab = (typeof MACHINE_TABS)[number][0];
export function isMachineTab(value: string | undefined): value is MachineTab {
  return MACHINE_TABS.some(([code]) => code === value);
}
export function machineTabsFor(m: Pick<MachineRow, 'soHuu'>): (typeof MACHINE_TABS)[number][] {
  return MACHINE_TABS.filter(([code]) => code !== 'thue' || m.soHuu === 'THUE');
}

/** Trang chung của mục Máy thi công (không gồm chi tiết máy, chi tiết lệnh). */
export type MachineSection = 'danh-sach' | 'lenh-sua-chua' | 'bao-hong' | 'cau-hinh' | 'don-gia-noi-bo';
export function isMachineSection(value: string | undefined): value is MachineSection {
  return value === 'danh-sach' || value === 'lenh-sua-chua' || value === 'bao-hong' || value === 'cau-hinh' || value === 'don-gia-noi-bo';
}

/**
 * Dòng nhắc loại Máy thi công: mã của dòng là mã lệnh, mã kế hoạch, mã máy hoặc mã hợp đồng thuê tùy việc — phân biệt theo khóa nhắc
 * máy chủ dựng (`MAY_THI_CONG:<loại>:<mã>…`, machine-service.ts và machine-rentals.controller.ts).
 */
export function machineReminderPath(id: string, khoa: string | undefined): string {
  const parts = (khoa ?? '').split(':');
  const kind = parts[1] ?? '';
  if (kind === 'bao-duong' || kind === 'lenh-ton') return `lenh-sua-chua/${id}`;
  if (kind === 'sap-bao-duong' && parts[3]) return `may/${parts[3]}/bao-duong`;
  if (kind === 'tieu-hao') return `may/${id}/nhien-lieu`;
  if (kind === 'tra-may' || kind === 'nam-khong') return `thue-may/${id}`;
  return 'may-thi-cong';
}

/** Danh sách nhập dạng "mỗi dòng một mục" → mảng (bỏ dòng trống, bỏ trùng). */
export function linesToList(text: string): string[] {
  return [...new Set(text.split('\n').map((s) => s.trim()).filter(Boolean))];
}
