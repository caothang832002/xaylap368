// M31-12 (docs/64 mục 3.7, 4.7, 6.5; kiểm thử M31 số 15 phần công cụ; PL-79 — đề xuất, CHUA-DOI-CHIEU): kiểu dữ liệu, nhãn và hàm thuần của
// màn hình Công cụ dụng cụ. Mọi quy tắc (vị trí, cấp phát, hiệu chuẩn, giá trị) do máy chủ M31-10, M31-11 quyết; giao diện chỉ dựng
// câu hỏi, hiển thị điều máy chủ trả và lỗi nguyên văn. Không có phép tính tiền ở đây; giá trị là chuỗi số nguyên đồng máy chủ trả
// (null khi người xem không có CONG_CU_XEM_GIA — hiển thị "Không có quyền xem giá").
import { toolCodeFromScan } from '../quality/field-model';

export { toolCodeFromScan };

export const TOOL_TABS = ['dang-o-dau', 'phieu', 'kiem-ke', 'bien-ban', 'hieu-chuan', 'danh-muc', 'gia-tri'] as const;
export type ToolTab = (typeof TOOL_TABS)[number];
export const TOOL_TAB_LABELS: Record<ToolTab, string> = {
  'dang-o-dau': 'Đang ở đâu',
  phieu: 'Phiếu',
  'kiem-ke': 'Kiểm kê',
  'bien-ban': 'Biên bản hỏng – mất',
  'hieu-chuan': 'Hiệu chuẩn',
  'danh-muc': 'Danh mục',
  'gia-tri': 'Giá trị',
};
export function isToolTab(value: string | undefined): value is ToolTab {
  return (TOOL_TABS as readonly string[]).includes(value ?? '');
}

/** Quyền xem menu: máy chủ vẫn kiểm lại từng lệnh gọi (docs/64 mục 5). */
export const TOOL_MENU_PERMISSIONS = ['CONG_CU_XEM', 'CONG_CU_CAP_PHAT', 'CONG_CU_DANH_MUC', 'CONG_CU_KIEM_KE_DUYET', 'CONG_CU_XEM_GIA'];

export const CONDITION_LABELS: Record<string, string> = {
  TOT: 'Tốt', CAN_SUA: 'Cần sửa', DANG_SUA: 'Đang sửa', HONG: 'Hỏng', MAT: 'Mất', THANH_LY: 'Thanh lý',
};
export const LOCATION_LABELS: Record<string, string> = {
  KHO: 'Kho', DU_AN: 'Dự án (chưa giao ai)', NGUOI_DUNG: 'Người giữ', CONG_NHAN: 'Công nhân', TO_DOI: 'Tổ đội', DANG_CHUYEN: 'Đang điều chuyển',
};
export const TRACKING_LABELS: Record<string, string> = { THEO_CAI: 'Theo từng cái', THEO_LO: 'Theo lô' };
export const SLIP_KIND_LABELS: Record<string, string> = { CAP_PHAT: 'Cấp phát', THU_HOI: 'Thu hồi' };
export const SLIP_STATUS_LABELS: Record<string, string> = { NHAP: 'Nháp', CHO_KY_NHAN: 'Chờ ký nhận', HOAN_TAT: 'Hoàn tất', HUY: 'Đã hủy' };
export const SIGN_METHOD_LABELS: Record<string, string> = {
  XAC_NHAN_TREN_UNG_DUNG: 'Xác nhận trên ứng dụng (tài khoản người nhận)',
  ANH_CHU_KY: 'Ảnh chữ ký hoặc ảnh phiếu giấy',
  DOI_TRUONG_XAC_NHAN_HO: 'Đội trưởng xác nhận hộ',
};
export const STOCKTAKE_STATUS_LABELS: Record<string, string> = { DANG_DEM: 'Đang đếm', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', HUY: 'Đã hủy' };
export const INCIDENT_KIND_LABELS: Record<string, string> = { HONG: 'Hỏng', MAT: 'Mất' };
export const INCIDENT_STATUS_LABELS: Record<string, string> = { NHAP: 'Nháp', DA_XAC_NHAN: 'Đã xác nhận', HUY: 'Đã hủy' };
export const CALIBRATION_STATE_TONES: Record<string, 'dat' | 'cho' | 'loi' | 'nhap'> = {
  KHONG_CAN: 'nhap', CON_HAN: 'dat', SAP_DEN_HAN: 'cho', QUA_HAN: 'loi', CHUA_HIEU_CHUAN: 'loi',
};

/** Ghi chú cố định ở thẻ Giá trị: công cụ chỉ ghi nhận, không hạch toán (docs/64 mục 4.7). */
export const VALUE_NOTE = 'Giá trị ở đây chỉ để theo dõi, chưa hạch toán: phần mềm không sinh khoản chi phí hay dòng chờ kế toán nào từ công cụ dụng cụ.';
export const NO_PRICE_TEXT = 'Không có quyền xem giá';
export const COMPENSATION_NOTE = 'Đề nghị bồi thường chỉ là ghi nhận; phần mềm không trừ lương và không tạo khoản phải thu (PL-79 — đề xuất, CHUA-DOI-CHIEU).';

export interface CalibrationInfo {
  trangThai: string;
  nhan: string;
  chuaDuDieuKienDo: boolean;
  lanGanNhat: string | null;
  hanTiepTheo: string | null;
}
export interface ToolItemRow {
  id: string;
  loaiId: string;
  maLoai?: string;
  tenLoai?: string;
  nhom?: string;
  donVi?: string;
  ma: string;
  maQr: string | null;
  soSeri: string | null;
  hang: string | null;
  tinhTrang: string;
  viTri: string;
  khoId: string | null;
  duAnViTriId: string | null;
  nguoiGiuId: string | null;
  congNhanId: string | null;
  toDoiId: string | null;
  projectId: string | null;
  giaTriGhiNhan: string | null;
  hieuChuan?: CalibrationInfo;
  ghiChu: string | null;
}
export interface ToolLotRow {
  id: string;
  loaiId: string;
  maLoai?: string;
  tenLoai?: string;
  donVi?: string;
  khoaViTri: string;
  viTri: string;
  khoId: string | null;
  nguoiGiuId: string | null;
  congNhanId: string | null;
  toDoiId: string | null;
  projectId: string | null;
  soLuong: string;
  soLuongHongChoXuLy: string;
  giaTri: string | null;
}
export interface ToolTypeRow {
  id: string;
  ma: string;
  ten: string;
  nhom: string;
  donVi: string;
  theoDoi: 'THEO_CAI' | 'THEO_LO';
  canHieuChuan: boolean;
  chuKyHieuChuanThang: number | null;
  dangDung: boolean;
  giaTriThamKhao: string | null;
  soThangPhanBo: number | null;
}
export interface SlipLine {
  id: string;
  loaiId: string;
  maLoai?: string;
  tenLoai?: string;
  donVi?: string;
  theoDoi?: string;
  caiId: string | null;
  maCai?: string;
  maQr?: string | null;
  soLuong: string;
  tinhTrang: string | null;
  ghiChu: string | null;
}
export interface SlipRow {
  id: string;
  loai: 'CAP_PHAT' | 'THU_HOI';
  so: string;
  projectId: string | null;
  khoId: string | null;
  loaiNguoiNhan: string;
  nguoiNhanId: string | null;
  congNhanId: string | null;
  toDoiId: string | null;
  ngay: string;
  trangThai: string;
  phuongThucKy: string | null;
  quaHanKyNhan: boolean;
  lyDoHuy: string | null;
  ghiChu: string | null;
  dong?: SlipLine[];
}
export interface StocktakeRow {
  id: string;
  so: string;
  projectId: string | null;
  khoId: string | null;
  ngay: string;
  trangThai: string;
  lyDoHuy: string | null;
  ghiChu: string | null;
}
export interface IncidentRow {
  id: string;
  so: string;
  loai: 'HONG' | 'MAT';
  trangThai: string;
  maLoai?: string;
  tenLoai?: string;
  maCai?: string;
  soLuong: string;
  ngayPhatHien: string;
  moTa: string | null;
  huongXuLy: string | null;
  ghiChuBoiThuong?: string;
}
export interface ValueItemRow {
  caiId: string;
  maCai: string;
  maLoai?: string;
  tenLoai?: string;
  soThangPhanBo?: number | null;
  tinhTrang: string;
  giaTriGhiNhan: string | null;
}
export interface ValueLotRow {
  loaiId: string;
  maLoai?: string;
  tenLoai?: string;
  donVi?: string;
  soLuong: string;
  soLuongHongChoXuLy: string;
  giaTri: string | null;
}
export interface ValueView {
  ghiChu: string;
  hachToan: string;
  tongGiaTri: string | null;
  cai: ValueItemRow[];
  lo: ValueLotRow[];
}
export interface MyTools {
  cai: ToolItemRow[];
  lo: ToolLotRow[];
  phieuChoKy: SlipRow[];
  phieuDaKy: SlipRow[];
}
export interface Picker {
  id: string;
  ten: string;
}

/** Bộ lọc thẻ "Đang ở đâu" → chuỗi truy vấn; ô trống thì bỏ. */
export function itemQuery(projectId: string, f: { loaiId?: string; viTri?: string; tinhTrang?: string; tim?: string }): string {
  const p = new URLSearchParams({ projectId });
  if (f.loaiId) p.set('loaiId', f.loaiId);
  if (f.viTri) p.set('viTri', f.viTri);
  if (f.tinhTrang) p.set('tinhTrang', f.tinhTrang);
  if (f.tim?.trim()) p.set('tim', f.tim.trim());
  return p.toString();
}

/** Tên vị trí hiện tại của một cái hay một lô: lấy tên từ danh sách đã tải, không có thì nhãn loại vị trí. */
export function locationText(
  row: { viTri: string; nguoiGiuId: string | null; congNhanId: string | null; toDoiId: string | null },
  names: { nguoi?: ReadonlyMap<string, string>; congNhan?: ReadonlyMap<string, string>; toDoi?: ReadonlyMap<string, string> } = {},
): string {
  const base = LOCATION_LABELS[row.viTri] ?? row.viTri;
  const who =
    (row.nguoiGiuId && names.nguoi?.get(row.nguoiGiuId)) || (row.congNhanId && names.congNhan?.get(row.congNhanId)) || (row.toDoiId && names.toDoi?.get(row.toDoiId)) || null;
  return who ? `${base}: ${who}` : base;
}

/** Hiệu chuẩn: các cái cần theo dõi, quá hạn trước, rồi sắp đến hạn theo ngày; cái không cần hiệu chuẩn bị bỏ. */
export function calibrationQueue(items: readonly ToolItemRow[]): ToolItemRow[] {
  const rank = (i: ToolItemRow) => {
    const s = i.hieuChuan?.trangThai;
    if (s === 'QUA_HAN' || s === 'CHUA_HIEU_CHUAN') return 0;
    if (s === 'SAP_DEN_HAN') return 1;
    return 2;
  };
  return items
    .filter((i) => i.hieuChuan && i.hieuChuan.trangThai !== 'KHONG_CAN')
    .sort((a, b) => rank(a) - rank(b) || (a.hieuChuan?.hanTiepTheo ?? '9999').localeCompare(b.hieuChuan?.hanTiepTheo ?? '9999') || a.ma.localeCompare(b.ma));
}

/** Chia danh sách tem thành các trang in (mặc định 24 tem một trang A4: 3 cột × 8 hàng). */
export function stampPages<T>(items: readonly T[], perPage = 24): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += perPage) pages.push(items.slice(i, i + perPage));
  return pages;
}

/** Chuỗi mã hóa vào tem QR: chỉ mã cái (= mã tem), không kèm tên người hay giá trị. */
export function stampValue(item: Pick<ToolItemRow, 'ma' | 'maQr'>): string {
  return (item.maQr ?? item.ma).toUpperCase();
}

export interface SlipDraftLine {
  key: string;
  caiId: string | null;
  loaiId: string;
  ma: string;
  ten: string;
  theoDoi: 'THEO_CAI' | 'THEO_LO';
  soLuong: string;
  tinhTrang: 'TOT' | 'CAN_SUA' | 'HONG';
}
export interface SlipDraft {
  loai: 'CAP_PHAT' | 'THU_HOI';
  nguoiNhan: 'NGUOI_DUNG' | 'CONG_NHAN' | 'TO_DOI';
  nguoiNhanId: string;
  daiDienToDoiId: string;
  ngay: string;
  ghiChu: string;
  dong: SlipDraftLine[];
}

/** Vấn đề nhìn thấy ngay trước khi gửi (máy chủ vẫn kiểm lại tất cả). */
export function slipProblems(d: SlipDraft): string[] {
  const out: string[] = [];
  if (!d.nguoiNhanId) out.push(d.loai === 'CAP_PHAT' ? 'Chọn người nhận.' : 'Chọn người trả.');
  if (!d.ngay) out.push('Chọn ngày lập phiếu.');
  if (!d.dong.length) out.push('Thêm ít nhất một công cụ (quét tem hoặc gõ mã).');
  for (const l of d.dong) {
    if (l.theoDoi === 'THEO_LO' && !/^\d+([.,]\d{1,4})?$/.test(l.soLuong.trim())) out.push(`Dòng ${l.ma}: số lượng phải là số dương.`);
    if (l.theoDoi === 'THEO_LO' && Number(l.soLuong.replace(',', '.')) <= 0) out.push(`Dòng ${l.ma}: số lượng phải lớn hơn 0.`);
  }
  return out;
}

/** Thân gọi POST /cong-cu/phieu. Phiếu thuộc dự án đang chọn; kho do người dùng không chọn ở đây (máy chủ quyết theo quyền). */
export function slipBody(projectId: string, d: SlipDraft): Record<string, unknown> {
  return {
    loai: d.loai,
    projectId,
    nguoiNhanId: d.nguoiNhan === 'NGUOI_DUNG' ? d.nguoiNhanId : null,
    congNhanId: d.nguoiNhan === 'CONG_NHAN' ? d.nguoiNhanId : null,
    toDoiId: d.nguoiNhan === 'TO_DOI' ? d.nguoiNhanId : null,
    daiDienToDoiId: d.nguoiNhan === 'TO_DOI' && d.daiDienToDoiId ? d.daiDienToDoiId : null,
    ngay: d.ngay,
    ghiChu: d.ghiChu.trim() || null,
    dong: d.dong.map((l) => ({
      loaiId: l.loaiId,
      caiId: l.theoDoi === 'THEO_CAI' ? l.caiId : null,
      ...(l.theoDoi === 'THEO_LO' ? { soLuong: l.soLuong.trim().replace(',', '.') } : {}),
      ...(d.loai === 'THU_HOI' ? { tinhTrang: l.tinhTrang } : {}),
    })),
  };
}

/** Dòng giá trị: null → câu "Không có quyền xem giá", số → 1.234.567. */
export function valueText(value: string | null | undefined, format: (v: string) => string): string {
  return value === null || value === undefined ? NO_PRICE_TEXT : format(value);
}

// ------------------------------------------------------------ M31-12b: kiểm kê bằng quét, biên bản hỏng – mất, ký vẽ

export const COUNT_CONDITION_LABELS: Record<string, string> = { TOT: 'Tốt', CAN_SUA: 'Cần sửa', DANG_SUA: 'Đang sửa', HONG: 'Hỏng' };
export const DISPOSITION_LABELS: Record<string, string> = {
  SUA: 'Sửa', THANH_LY: 'Thanh lý', DE_NGHI_BOI_THUONG: 'Đề nghị bồi thường (chỉ ghi nhận)', KHONG_XU_LY: 'Không xử lý',
};

export interface StocktakeLineRow {
  id: string;
  loaiId: string;
  maLoai?: string;
  tenLoai?: string;
  donVi?: string;
  theoDoi?: string;
  caiId: string | null;
  maCai?: string;
  maQr?: string | null;
  thuaHoacSaiCho: boolean;
  viTriHeThong: string | null;
  soDuKien: string;
  tinhTrangDuKien: string | null;
  coMat: boolean | null;
  tinhTrangThucTe: string | null;
  soDem: string | null;
  chenhLech: string | null;
  ghiChu: string | null;
}
export interface StocktakeFull extends StocktakeRow {
  toKiemKe: string[];
  nguoiTrinhId: string | null;
  nguoiDuyetId: string | null;
  tongHop: { soDong: number; chuaDem: number; thieu: number; thua: number };
  dong: StocktakeLineRow[];
}

/** Ô đếm đang sửa trên màn hình, chưa gửi máy chủ. Cái: coMat + tình trạng; lô: soDem. */
export interface CountEdit {
  coMat?: boolean;
  tinhTrang?: string | null;
  soDem?: string;
}

/** Thân gọi POST /cong-cu/kiem-ke/:id/dem: chỉ gửi dòng đã sửa; mã quét giữ nguyên thứ tự, bỏ trùng. */
export function countBody(edits: Readonly<Record<string, CountEdit>>, scans: readonly string[]): { dong: Record<string, unknown>[]; quet: { maQr: string }[] } {
  const dong = Object.entries(edits)
    .filter(([, e]) => e.coMat !== undefined || e.tinhTrang !== undefined || (e.soDem !== undefined && e.soDem.trim() !== ''))
    .map(([dongId, e]) => ({
      dongId,
      ...(e.coMat !== undefined ? { coMat: e.coMat } : {}),
      ...(e.tinhTrang !== undefined ? { tinhTrang: e.tinhTrang || null } : {}),
      ...(e.soDem !== undefined && e.soDem.trim() !== '' ? { soDem: e.soDem.trim().replace(',', '.') } : {}),
    }));
  return { dong, quet: [...new Set(scans)].map((maQr) => ({ maQr })) };
}

/** Vấn đề thấy trước khi lưu số đếm: số đếm của lô phải là số không âm (máy chủ vẫn kiểm lại). */
export function countProblems(edits: Readonly<Record<string, CountEdit>>): string[] {
  return Object.entries(edits)
    .filter(([, e]) => e.soDem !== undefined && e.soDem.trim() !== '' && !/^\d+([.,]\d{1,4})?$/.test(e.soDem.trim()))
    .map(([id]) => `Dòng ${id}: số đếm phải là số không âm, tối đa 4 chữ số lẻ.`);
}

/** Chênh lệch hiển thị: "Thiếu 2", "Thừa 1", "Khớp", hoặc "Chưa đếm". */
export function diffText(diff: string | null): string {
  if (diff === null || diff === undefined) return 'Chưa đếm';
  const n = Number(diff);
  if (n === 0) return 'Khớp';
  return n < 0 ? `Thiếu ${Math.abs(n)}` : `Thừa ${n}`;
}

/** Người đếm một mình không tự duyệt được (docs/64 mục 4.7); máy chủ vẫn chặn, đây chỉ để nút hiện đúng lời nhắc. */
export function soleCounterBlocked(counters: readonly string[], meId: string | undefined): boolean {
  return !!meId && counters.length > 0 && counters.every((c) => c === meId);
}

export interface IncidentDraft {
  loai: 'HONG' | 'MAT';
  caiId: string;
  loaiId: string;
  khoaViTri: string;
  soLuong: string;
  ngayPhatHien: string;
  moTa: string;
  nguyenNhan: string;
  ghiChu: string;
}
export function incidentProblems(d: IncidentDraft): string[] {
  const out: string[] = [];
  if (!d.caiId && !d.loaiId) out.push('Chọn công cụ (quét tem hoặc gõ mã).');
  if (d.loaiId && !d.caiId) {
    if (!d.khoaViTri) out.push('Chọn lô đang có công cụ hỏng hoặc mất.');
    if (!/^\d+([.,]\d{1,4})?$/.test(d.soLuong.trim()) || Number(d.soLuong.replace(',', '.')) <= 0) out.push('Số lượng phải là số lớn hơn 0.');
  }
  if (!d.ngayPhatHien) out.push('Chọn ngày phát hiện.');
  if (!d.moTa.trim()) out.push('Mô tả không được để trống.');
  return out;
}
export function incidentBody(d: IncidentDraft): Record<string, unknown> {
  return {
    loai: d.loai,
    caiId: d.caiId || null,
    loaiId: d.caiId ? null : d.loaiId || null,
    ...(!d.caiId ? { soLuong: d.soLuong.trim().replace(',', '.'), khoaViTri: d.khoaViTri || null } : {}),
    ngayPhatHien: d.ngayPhatHien,
    moTa: d.moTa.trim(),
    nguyenNhan: d.nguyenNhan.trim() || null,
    ghiChu: d.ghiChu.trim() || null,
  };
}

/** Tên tệp ảnh chữ ký vẽ trên màn hình: gắn số phiếu để phân biệt trong hồ sơ đính kèm. */
export function signatureFileName(slipNumber: string): string {
  return `chu-ky-${slipNumber.replace(/[^A-Za-z0-9-]/g, '')}.png`;
}
