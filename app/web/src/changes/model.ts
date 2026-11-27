// M11-5 (docs/47 mục 6.1, 6.2, 6.3, 6.5; PL-25, PL-26, PL-27, PL-30 — CHUA-DOI-CHIEU; TC-PL-018): kiểu dữ liệu, nhãn và hàm thuần
// của màn hình thay đổi hợp đồng. Giao diện KHÔNG tự tính thành tiền, không tự chọn đơn giá, không tự quyết quyền hay luồng: gửi khối
// lượng, đơn giá người dùng nhập rồi hiện lại số máy chủ tính (làm tròn theo dòng theo quy tắc của hợp đồng). Tiền là chuỗi số nguyên
// đồng; chỗ phải cộng (ô số liệu của sổ) thì cộng bằng BigInt, không qua số thực (docs/40 mục 4.2).
import type { Tone } from '../components/ui';
import { parseQuantityInput, quantityToInput } from '../diary/model';
import { parseMoneyInput } from '../payments/model';

export const HIDDEN_TEXT = '(không có quyền xem)';

export type ChangeKind = 'PHAT_SINH' | 'DIEU_CHINH_GIA' | 'GIA_HAN';
export type ChangeStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'DA_GUI' | 'CHAP_THUAN' | 'CHAP_THUAN_MOT_PHAN' | 'KHONG_CHAP_THUAN' | 'DA_VAO_PHU_LUC' | 'HUY';
export type SourceKind = 'RFI' | 'SU_VIEC_NHAT_KY' | 'LENH_DUNG' | 'BAN_VE' | 'DE_TRINH' | 'TON_TAI';
export type PriceBasis = 'DON_GIA_HOP_DONG' | 'DON_GIA_TUONG_TU' | 'DON_GIA_MOI';

export const KIND_LABELS: Record<ChangeKind, string> = { PHAT_SINH: 'Phát sinh', DIEU_CHINH_GIA: 'Điều chỉnh giá', GIA_HAN: 'Gia hạn' };
export const STATUS_LABELS: Record<ChangeStatus, string> = {
  NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt nội bộ', DA_DUYET: 'Đã duyệt nội bộ', DA_GUI: 'Đã gửi bên giao thầu', CHAP_THUAN: 'Chấp thuận', CHAP_THUAN_MOT_PHAN: 'Chấp thuận một phần',
  KHONG_CHAP_THUAN: 'Không chấp thuận', DA_VAO_PHU_LUC: 'Đã vào phụ lục', HUY: 'Đã hủy',
};
export const STATUS_TONE: Record<ChangeStatus, Tone> = { NHAP: 'nhap', CHO_DUYET: 'cho', DA_DUYET: 'tin', DA_GUI: 'cho', CHAP_THUAN: 'dat', CHAP_THUAN_MOT_PHAN: 'dat', KHONG_CHAP_THUAN: 'loi', DA_VAO_PHU_LUC: 'dat', HUY: 'nhap' };
export const ORIGIN_LABELS: Record<string, string> = {
  CDT_YEU_CAU: 'Chủ đầu tư yêu cầu', THAY_DOI_THIET_KE: 'Thay đổi thiết kế', DIEU_KIEN_HIEN_TRUONG: 'Điều kiện hiện trường', NHA_THAU_DE_XUAT: 'Nhà thầu đề xuất', BIEN_DONG_GIA: 'Biến động giá', BAT_KHA_KHANG: 'Bất khả kháng', KHAC: 'Khác',
};
export const PRICE_BASIS_LABELS: Record<PriceBasis, string> = { DON_GIA_HOP_DONG: 'Đơn giá hợp đồng', DON_GIA_TUONG_TU: 'Đơn giá tương tự', DON_GIA_MOI: 'Đơn giá mới' };
export const SOURCE_KIND_LABELS: Record<SourceKind, string> = { RFI: 'Phiếu hỏi đáp', SU_VIEC_NHAT_KY: 'Sự việc nhật ký', LENH_DUNG: 'Lệnh dừng thi công', BAN_VE: 'Bản vẽ', DE_TRINH: 'Đề trình', TON_TAI: 'Tồn tại' };
export const PRICE_MODE_LABELS: Record<string, string> = { DON_GIA: 'Theo đơn giá', SO_TIEN: 'Theo số tiền' };
export const HISTORY_LABELS: Record<string, string> = {
  LAP: 'Lập', SUA: 'Sửa nội dung', TRINH_DUYET: 'Trình duyệt', DUYET_CAP: 'Duyệt một cấp', DUYET: 'Duyệt đủ các cấp', TRA_LAI: 'Trả lại', GUI: 'Gửi bên giao thầu', GHI_KET_QUA: 'Ghi quyết định của bên giao thầu',
  HUY: 'Hủy', GHI_DA_THONG_BAO: 'Ghi đã thông báo', GAN_PHU_LUC: 'Đưa vào phụ lục', DINH_KEM_TEP: 'Đính kèm tệp',
};
export const CHANGE_TABS = [
  ['noi-dung', 'Nội dung'],
  ['dong', 'Dòng'],
  ['duyet', 'Duyệt'],
  ['tep', 'Tệp'],
  ['lich-su', 'Lịch sử'],
] as const;
export type ChangeTab = (typeof CHANGE_TABS)[number][0];
export const isChangeTab = (value: string | undefined): value is ChangeTab => CHANGE_TABS.some(([code]) => code === value);

/** Phần đầu của một thay đổi (GET /du-an/:id/thay-doi). Giá trị của hợp đồng giao thầu bị máy chủ che: `null` kèm `daCheDonGia`. */
export interface ChangeHeader {
  id: string;
  projectId: string;
  hopDongId: string;
  soHopDong: string | null;
  chieuHopDong: string | null;
  so: string;
  loai: ChangeKind;
  tieuDe: string;
  moTa: string | null;
  nguonGoc: string;
  ngaySuViec: string;
  hanThongBao: string | null;
  ngayThongBao: string | null;
  vanBanThongBao: string | null;
  trangThai: ChangeStatus;
  quaHanThongBao: boolean;
  hopDongChuaKhaiHanThongBao: boolean | null;
  giaTriDeNghi: string | null;
  soNgayDeNghi: number;
  giaTriChapThuan: string | null;
  soNgayChapThuan: number | null;
  daCheDonGia?: boolean;
  ngayQuyetDinh: string | null;
  soVanBanQuyetDinh: string | null;
  ghiChuQuyetDinh: string | null;
  phuLucId: string | null;
  thayDoiChaId: string | null;
  nguoiLapId: string | null;
  lapLuc: string;
  trinhLuc: string | null;
  guiLuc: string | null;
  lyDoHuy: string | null;
  huyLuc: string | null;
  duocThanhToan: boolean;
}

export interface ChangeLine {
  id: string;
  phanId: string;
  maPhan: string | null;
  loaiGia: string | null;
  dongBoqKey: string | null;
  congViecMoi: boolean;
  ma: string | null;
  noiDung: string;
  donVi: string | null;
  hangMucId: string | null;
  muc: string | null;
  khoiLuong: string;
  unitPrice: string | null;
  canCuDonGia: PriceBasis | null;
  ghiChuCanCu: string | null;
  amount: string | null;
  khoiLuongChapThuan: string | null;
  approvedUnitPrice: string | null;
  approvedAmount: string | null;
  dongMoiKey: string | null;
  daCheDonGia?: boolean;
}

export interface ChangePriceLine {
  id: string;
  cach: 'DON_GIA' | 'SO_TIEN';
  maPhan: string | null;
  loaiGia: string | null;
  dongBoqKey: string | null;
  dienGiai: string;
  tuNgay: string | null;
  denNgay: string | null;
  kyThanhToanId: string | null;
  donGiaHopDong: string | null;
  donGia: string | null;
  donGiaChapThuan: string | null;
  soTien: string | null;
  soTienChapThuan: string | null;
  daCheDonGia?: boolean;
}

export interface ChangeTimeLine {
  id: string;
  mocId: string;
  maMoc: string;
  tenMoc: string;
  soNgay: number;
  soNgayChapThuan: number | null;
}

export interface ChangeSource {
  loai: SourceKind;
  banGhiId: string;
  nhan: string;
}

/** Một thay đổi đầy đủ (GET /thay-doi/:id). */
export interface ChangeDetail extends ChangeHeader {
  nguoiLap: string | null;
  nguoiTrinh: string | null;
  nguoiGui: string | null;
  nguoiGhiQuyetDinh: string | null;
  capDuyet: { cap: number; vaiTro: string; daDuyet: boolean; nguoi: string | null; luc: string | null; yKien: string | null }[];
  lichSuDuyet: { lanTrinh: number; cap: number; vaiTro: string; quyetDinh: 'DUYET' | 'TRA_LAI'; nguoi: string | null; luc: string; yKien: string | null }[];
  canCu: ChangeSource[];
  dong: ChangeLine[];
  dieuChinhGia: ChangePriceLine[];
  canDieuChinhKyThanhToan: { id: string; kyBiAnhHuongId: string | null; lyDo: string; soTien: string | null; daDuaVaoKyId: string | null }[];
  giaHan: ChangeTimeLine[];
  phuLuc: { id: string; seq: number; so: string | null; trangThai: string } | null;
  thayDoiThauPhu: { id: string; so: string; hopDongId: string; trangThai: ChangeStatus }[];
  soTepDinhKem: number;
  kiemTraPhapLy: { maQuyTac: string; phienBanQuyTac: number; ketQua: string; noiDung: string; luc: string }[];
  canhBao: string[];
}

/** Đầu mối chưa xử lý của dự án (GET /du-an/:id/thay-doi/dau-moi). */
export interface OpenLeads {
  hoiDap: { loai: 'RFI'; banGhiId: string; so: string; tieuDe: string; anhHuongChiPhi: boolean; anhHuongTienDo: boolean; ghiChuAnhHuong: string | null }[];
  lenhDung: { loai: 'LENH_DUNG'; banGhiId: string; lyDo: string; ngayDung: string; dangDung: boolean; soNgayDung: number }[];
}

/** Sự kiện căn cứ gợi ý (GET /hop-dong/:id/thay-doi/su-kien-can-cu). Tổng ngày dừng chỉ để tham khảo (PL-27). */
export interface BasisEvents {
  lenhDung: { loai: 'LENH_DUNG'; banGhiId: string; lyDo: string; ngayDung: string; ngayChoThiCongLai: string | null; dangDung: boolean; soNgayDung: number }[];
  tongNgayDungThamKhao: number;
  suViec: { loai: 'SU_VIEC_NHAT_KY'; banGhiId: string; loaiSuViec: string; ngay: string; noiDung: string }[];
  hoiDap: { loai: 'RFI'; banGhiId: string; so: string; tieuDe: string; ghiChuAnhHuong: string | null }[];
  phatSinh: { thayDoiId: string; so: string; tieuDe: string; trangThai: ChangeStatus }[];
}

export interface BoqOption {
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  quantity: string;
  unitPrice: string | null;
  daCheDonGia?: boolean;
}

// ---------------------------------------------------------------- Ô số liệu của sổ

const WAITING: readonly ChangeStatus[] = ['CHO_DUYET', 'DA_DUYET', 'DA_GUI'];
const APPROVED_OPEN: readonly ChangeStatus[] = ['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN'];

export interface MoneyTotal {
  /** Tổng các giá trị xem được, chuỗi số nguyên đồng. */
  tong: string;
  /** Số thay đổi thuộc ô này mà giá trị bị máy chủ che. */
  biChe: number;
  soThayDoi: number;
}

function sumOf(values: (string | null)[]): MoneyTotal {
  const seen = values.filter((v): v is string => v !== null);
  return { tong: seen.reduce((sum, v) => sum + BigInt(v), 0n).toString(), biChe: values.length - seen.length, soThayDoi: values.length };
}

/**
 * Bốn ô số liệu của sổ thay đổi (docs/47 mục 6.1). "Chờ chấp thuận" = đã trình mà chưa có quyết định (chờ duyệt nội bộ, đã duyệt, đã
 * gửi); nháp chưa tính. "Đã chấp thuận chưa vào phụ lục" = chấp thuận, chấp thuận một phần (kể cả đang nằm trong phụ lục còn nháp).
 * TC-PL-018: hai ô tiền tách riêng để thấy phần chưa được chấp thuận thì chưa thanh toán được.
 */
export function registerKpis(rows: readonly ChangeHeader[]) {
  return {
    phatSinhChoChapThuan: sumOf(rows.filter((r) => r.loai === 'PHAT_SINH' && WAITING.includes(r.trangThai)).map((r) => r.giaTriDeNghi)),
    daChapThuanChuaVaoPhuLuc: sumOf(rows.filter((r) => r.loai !== 'GIA_HAN' && APPROVED_OPEN.includes(r.trangThai)).map((r) => r.giaTriChapThuan)),
    ngayGiaHanChoChapThuan: rows.filter((r) => r.loai === 'GIA_HAN' && WAITING.includes(r.trangThai)).reduce((sum, r) => sum + r.soNgayDeNghi, 0),
    quaHanThongBao: rows.filter((r) => r.quaHanThongBao).length,
  };
}

/** Tham số lọc của sổ; ô để trống thì không gửi. */
export function registerQuery(filters: { hopDongId: string; loai: string; trangThai: string }): string {
  const params = Object.entries(filters).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  return params.length ? `?${params.join('&')}` : '';
}

// ---------------------------------------------------------------- Nút theo trạng thái và quyền

export type ChangeAction = 'TRINH_DUYET' | 'DUYET' | 'TRA_LAI' | 'GUI' | 'GHI_KET_QUA' | 'HUY' | 'DA_THONG_BAO' | 'SUA_NHAP';

export interface ChangeRights {
  lap: boolean;
  /** Chỉ huy trưởng: chỉ lập và sửa nháp của chính mình, loại phát sinh, gia hạn. */
  lapNhap: boolean;
  duyet: boolean;
  ghiKetQua: boolean;
  /** Người đang xem có phải người lập thay đổi này không. */
  laNguoiLap: boolean;
}

/**
 * Thao tác hiện trên màn hình ở trạng thái hiện tại, theo quyền (docs/47 mục 4.1, 5). Chỉ để ẩn bớt nút cho gọn — máy chủ vẫn là nơi
 * quyết định (người lập không tự duyệt, vai trò của từng cấp, IAM-02). Hợp đồng giao thầu không có bước gửi.
 */
export function availableActions(change: Pick<ChangeHeader, 'trangThai' | 'loai' | 'chieuHopDong'>, can: ChangeRights): ChangeAction[] {
  const actions: ChangeAction[] = [];
  const status = change.trangThai;
  const ownDraft = can.lapNhap && can.laNguoiLap && change.loai !== 'DIEU_CHINH_GIA';
  if (status === 'NHAP') {
    if (can.lap || ownDraft) actions.push('SUA_NHAP');
    if (can.lap) actions.push('TRINH_DUYET');
    if (can.lap || ownDraft) actions.push('HUY');
  }
  if (status === 'CHO_DUYET') {
    if (can.duyet) actions.push('DUYET', 'TRA_LAI');
    if (can.lap) actions.push('HUY');
  }
  if (status === 'DA_DUYET' && can.lap) {
    if (change.chieuHopDong !== 'GIAO_THAU') actions.push('GUI');
    actions.push('HUY');
  }
  if (status === 'DA_GUI') {
    if (can.ghiKetQua) actions.push('GHI_KET_QUA');
    if (can.lap) actions.push('HUY');
  }
  // PL-30: ghi đã thông báo ở mọi trạng thái trừ đã hủy.
  if (status !== 'HUY' && can.lap) actions.push('DA_THONG_BAO');
  return actions;
}

/** Cảnh báo của máy chủ có mã quy tắc pháp lý ở cuối ("… [PL-25-TRON-GOI]") → tách mã để ghi rõ là quy tắc CHUA-DOI-CHIEU. */
export function splitWarning(text: string): { noiDung: string; maQuyTac: string | null } {
  const match = /^(.*?)\s*\[((?:PL|LG)-[\w-]+)\]$/.exec(text);
  return match ? { noiDung: match[1], maQuyTac: match[2] } : { noiDung: text, maQuyTac: null };
}

// ---------------------------------------------------------------- Dòng phát sinh (PL-25)

/** Một dòng phát sinh đang nhập. `dongBoqKey` rỗng = công việc mới chưa có trong BOQ. */
export interface LineDraft {
  moi: boolean;
  dongBoqKey: string;
  phanId: string;
  ma: string;
  noiDung: string;
  donVi: string;
  muc: string;
  hangMucId: string | null;
  khoiLuong: string;
  donGia: string;
  canCuDonGia: PriceBasis | '';
  ghiChuCanCu: string;
}

export const emptyLine = (moi: boolean): LineDraft => ({ moi, dongBoqKey: '', phanId: '', ma: '', noiDung: '', donVi: '', muc: '', hangMucId: null, khoiLuong: '', donGia: '', canCuDonGia: moi ? '' : 'DON_GIA_HOP_DONG', ghiChuCanCu: '' });

/** Dòng máy chủ trả về → ô nhập. Đơn giá bị che thì để trống (người không được xem đơn giá giao thầu không sửa được dòng). */
export function toLineDrafts(lines: readonly ChangeLine[]): LineDraft[] {
  return lines.map((l) => ({
    moi: l.congViecMoi, dongBoqKey: l.dongBoqKey ?? '', phanId: l.phanId, ma: l.ma ?? '', noiDung: l.noiDung, donVi: l.donVi ?? '', muc: l.muc ?? '', hangMucId: l.hangMucId,
    khoiLuong: signedQuantityToInput(l.khoiLuong), donGia: l.unitPrice ?? '', canCuDonGia: l.canCuDonGia ?? '', ghiChuCanCu: l.ghiChuCanCu ?? '',
  }));
}

export function signedQuantityToInput(value: string | null | undefined): string {
  if (!value) return '';
  return value.startsWith('-') ? `-${quantityToInput(value.slice(1))}` : quantityToInput(value);
}

/** Khối lượng tăng (+) giảm (−) người dùng gõ kiểu Việt Nam ("-12,5") → chuỗi thập phân gửi máy chủ ("-12.5"). */
export function parseSignedQuantity(text: string, fieldName: string): string | null {
  const value = text.trim();
  const negative = value.startsWith('-');
  const parsed = parseQuantityInput(negative ? value.slice(1) : value.replace(/^\+/, ''), fieldName);
  if (parsed === null) return null;
  return negative && /[1-9]/.test(parsed) ? `-${parsed}` : parsed;
}

const orNull = (text: string) => text.trim() || null;

/**
 * Ô nhập → `dong` gửi máy chủ (POST, PUT thay đổi). PL-25: phần mềm không tự chọn đơn giá — dòng BOQ có sẵn để trống đơn giá thì máy
 * chủ lấy đơn giá hợp đồng; công việc mới bắt buộc người lập ghi đơn giá đề nghị và căn cứ. Thành tiền do máy chủ tính.
 */
export function toLinesPayload(drafts: readonly LineDraft[]): Record<string, unknown>[] {
  return drafts.map((d, i) => {
    const name = `dòng ${i + 1}`;
    const quantity = parseSignedQuantity(d.khoiLuong, `Khối lượng tăng giảm (${name})`);
    if (quantity === null || !/[1-9]/.test(quantity)) throw new Error(`Cần nhập khối lượng tăng giảm khác 0 cho ${name}.`);
    const price = d.donGia.trim() === '' ? null : parseMoneyInput(d.donGia, `Đơn giá đề nghị (${name})`);
    if (!d.moi) {
      if (!d.dongBoqKey) throw new Error(`Cần chọn dòng BOQ cho ${name}.`);
      if (price !== null && !d.canCuDonGia) throw new Error(`Cần chọn căn cứ đơn giá cho ${name} (đã ghi đơn giá riêng).`);
      return { dongBoqKey: d.dongBoqKey, khoiLuong: quantity, donGia: price, canCuDonGia: price === null ? null : d.canCuDonGia || null, ghiChuCanCu: orNull(d.ghiChuCanCu) };
    }
    if (!d.phanId) throw new Error(`Cần chọn phần hợp đồng cho ${name} (công việc mới).`);
    if (!d.noiDung.trim()) throw new Error(`Cần ghi nội dung công việc cho ${name}.`);
    if (!d.donVi.trim()) throw new Error(`Cần ghi đơn vị cho ${name}.`);
    if (price === null) throw new Error(`Cần ghi đơn giá đề nghị cho ${name}: phần mềm không tự chọn đơn giá cho công việc mới.`);
    if (!d.canCuDonGia) throw new Error(`Cần chọn căn cứ đơn giá cho ${name}.`);
    return { dongBoqKey: null, phanId: d.phanId, ma: orNull(d.ma), noiDung: d.noiDung.trim(), donVi: d.donVi.trim(), muc: orNull(d.muc), hangMucId: d.hangMucId, khoiLuong: quantity, donGia: price, canCuDonGia: d.canCuDonGia, ghiChuCanCu: orNull(d.ghiChuCanCu) };
  });
}

// ---------------------------------------------------------------- Phần đầu, căn cứ

export interface HeaderForm {
  tieuDe: string;
  moTa: string;
  nguonGoc: string;
  ngaySuViec: string;
}

export const sourceKey = (s: { loai: string; banGhiId: string }) => `${s.loai}:${s.banGhiId}`;

/** Phần đầu → dữ liệu gửi máy chủ; kiểm ngay trên máy những ô bắt buộc để báo lỗi tiếng Việt trước khi gửi. */
export function toHeaderPayload(form: HeaderForm, sources: readonly string[]): Record<string, unknown> {
  if (!form.tieuDe.trim()) throw new Error('Cần ghi tiêu đề.');
  if (!form.ngaySuViec) throw new Error('Cần ghi ngày xảy ra sự việc.');
  return {
    tieuDe: form.tieuDe.trim(), moTa: orNull(form.moTa), nguonGoc: form.nguonGoc, ngaySuViec: form.ngaySuViec,
    canCu: sources.map((key) => {
      const at = key.indexOf(':');
      return { loai: key.slice(0, at), banGhiId: key.slice(at + 1) };
    }),
  };
}

/** Bản ghi nguồn có thể chọn làm căn cứ: phiếu hỏi đáp, sự việc nhật ký, lệnh dừng (gộp gợi ý của hợp đồng và đầu mối của dự án). */
export function basisOptions(events: BasisEvents | null, leads: OpenLeads | null, chosen: readonly ChangeSource[] = []): BasisOption[] {
  const options = new Map<string, { key: string; loai: SourceKind; nhan: string }>();
  const add = (loai: SourceKind, banGhiId: string, nhan: string) => {
    const key = sourceKey({ loai, banGhiId });
    if (!options.has(key)) options.set(key, { key, loai, nhan });
  };
  // Căn cứ đã gắn (kể cả bản vẽ, đề trình, tồn tại gắn từ nơi khác) luôn có trong danh sách để không bị mất khi lưu lại.
  for (const s of chosen) add(s.loai, s.banGhiId, s.nhan);
  for (const r of [...(events?.hoiDap ?? []), ...(leads?.hoiDap ?? [])]) add('RFI', r.banGhiId, `Phiếu hỏi đáp ${r.so}: ${r.tieuDe}`);
  for (const i of events?.suViec ?? []) add('SU_VIEC_NHAT_KY', i.banGhiId, `Sự việc nhật ký ${i.ngay.slice(8, 10)}/${i.ngay.slice(5, 7)}/${i.ngay.slice(0, 4)}: ${i.noiDung}`);
  for (const o of [...(events?.lenhDung ?? []), ...(leads?.lenhDung ?? [])]) add('LENH_DUNG', o.banGhiId, `Lệnh dừng thi công: ${o.lyDo} (${o.dangDung ? 'đang dừng' : 'đã cho thi công lại'}, ${o.soNgayDung} ngày)`);
  return [...options.values()];
}

/** Danh sách của dự án dùng làm căn cứ loại bản vẽ, đề trình, tồn tại (M11-5b): chỉ lấy mã và tên, không chép nội dung nguồn. */
export interface DrawingOption {
  soHieu: string;
  ten: string;
  banHienHanh: { id: string; kyHieu: string } | null;
  banHoanCong: { id: string; kyHieu: string } | null;
}
export interface NumberedOption {
  id: string;
  so: string;
  tieuDe: string;
}
export interface BasisOption {
  key: string;
  loai: SourceKind;
  nhan: string;
}

/**
 * Căn cứ loại bản vẽ, đề trình, tồn tại (docs/47 mục 3, 6.2). Bản vẽ trỏ tới PHIÊN BẢN bản vẽ: chỉ chọn được bản hiện hành để thi
 * công (đã ghi nhận duyệt — PL-07) và bản hoàn công mà danh sách bản vẽ trả về. Nhãn viết giống nhãn máy chủ trả ở `canCu`.
 */
export function extraBasisOptions(drawings: readonly DrawingOption[] | null, submittals: readonly NumberedOption[] | null, issues: readonly NumberedOption[] | null): BasisOption[] {
  const options: BasisOption[] = [];
  for (const d of drawings ?? []) {
    for (const r of [d.banHienHanh, d.banHoanCong]) {
      if (r && !options.some((o) => o.key === sourceKey({ loai: 'BAN_VE', banGhiId: r.id }))) options.push({ key: sourceKey({ loai: 'BAN_VE', banGhiId: r.id }), loai: 'BAN_VE', nhan: `Bản vẽ ${d.soHieu} (${r.kyHieu}): ${d.ten}` });
    }
  }
  for (const s of submittals ?? []) options.push({ key: sourceKey({ loai: 'DE_TRINH', banGhiId: s.id }), loai: 'DE_TRINH', nhan: `Đề trình ${s.so}: ${s.tieuDe}` });
  for (const i of issues ?? []) options.push({ key: sourceKey({ loai: 'TON_TAI', banGhiId: i.id }), loai: 'TON_TAI', nhan: `Tồn tại ${i.so}: ${i.tieuDe}` });
  return options;
}

/** Lọc căn cứ theo chữ gõ (không phân biệt hoa thường); căn cứ đang chọn luôn hiện. Trả tối đa `limit` dòng và số dòng bị ẩn. */
export function filterBasisOptions(options: readonly BasisOption[], chosen: readonly string[], text: string, limit = 30): { hien: BasisOption[]; an: number } {
  const needle = text.trim().toLocaleLowerCase('vi');
  const picked = options.filter((o) => chosen.includes(o.key));
  const rest = options.filter((o) => !chosen.includes(o.key) && (!needle || o.nhan.toLocaleLowerCase('vi').includes(needle)));
  const room = Math.max(0, limit - picked.length);
  return { hien: [...picked, ...rest.slice(0, room)], an: Math.max(0, rest.length - room) };
}

/** Một hàng của bảng sự kiện căn cứ gợi ý ở thẻ Dòng (docs/47 mục 4.7, 6.2). Chỉ để tham khảo: không đề xuất số ngày, số tiền. */
export interface BasisEventRow {
  key: string;
  loai: string;
  ngay: string | null;
  noiDung: string;
  ghiChu: string;
  /** Đã gắn làm căn cứ của thay đổi đang xem. */
  daGan: boolean;
  thayDoiId?: string;
}

export function basisEventRows(events: BasisEvents, attached: readonly ChangeSource[]): BasisEventRow[] {
  const has = (loai: SourceKind, id: string) => attached.some((s) => s.loai === loai && s.banGhiId === id);
  return [
    ...events.lenhDung.map((o) => ({
      key: sourceKey(o), loai: SOURCE_KIND_LABELS.LENH_DUNG, ngay: o.ngayDung, noiDung: o.lyDo,
      ghiChu: `${o.dangDung ? 'Đang dừng' : 'Đã cho thi công lại'} — ${o.soNgayDung} ngày dừng`, daGan: has('LENH_DUNG', o.banGhiId),
    })),
    ...events.suViec.map((i) => ({ key: sourceKey(i), loai: SOURCE_KIND_LABELS.SU_VIEC_NHAT_KY, ngay: i.ngay, noiDung: i.noiDung, ghiChu: '', daGan: has('SU_VIEC_NHAT_KY', i.banGhiId) })),
    ...events.hoiDap.map((r) => ({ key: sourceKey(r), loai: SOURCE_KIND_LABELS.RFI, ngay: null, noiDung: `${r.so}: ${r.tieuDe}`, ghiChu: r.ghiChuAnhHuong ?? '', daGan: has('RFI', r.banGhiId) })),
    ...events.phatSinh.map((p) => ({ key: `PHAT_SINH:${p.thayDoiId}`, loai: 'Phát sinh của hợp đồng', ngay: null, noiDung: `${p.so}: ${p.tieuDe}`, ghiChu: STATUS_LABELS[p.trangThai] ?? p.trangThai, daGan: false, thayDoiId: p.thayDoiId })),
  ];
}

/** Thân yêu cầu duyệt một cấp: ý kiến để trống thì không gửi `ghiChu`. */
export const approvePayload = (note: string): Record<string, unknown> => (note.trim() ? { ghiChu: note.trim() } : {});

/** Hợp đồng giao thầu, cấp duyệt cuối: có dòng để ghi số được chấp thuận một phần không (gia hạn không phụ thuộc quyền xem đơn giá). */
export function canPartialApprove(change: Pick<ChangeDetail, 'loai' | 'daCheDonGia' | 'dong' | 'giaHan' | 'dieuChinhGia'>): boolean {
  if (change.loai === 'GIA_HAN') return change.giaHan.length > 0;
  if (change.daCheDonGia) return false;
  return change.loai === 'DIEU_CHINH_GIA' ? change.dieuChinhGia.length > 0 : change.dong.length > 0;
}

// ---------------------------------------------------------------- Ghi quyết định

export interface DecisionForm {
  ketQua: 'CHAP_THUAN' | 'CHAP_THUAN_MOT_PHAN' | 'KHONG_CHAP_THUAN';
  ngay: string;
  soVanBan: string;
  ghiChu: string;
  /** Số được chấp thuận từng dòng phát sinh (theo mã dòng). */
  dong: Record<string, { khoiLuong: string; donGia: string }>;
  /** Số ngày được chấp thuận từng mốc (theo mã mốc). */
  giaHan: Record<string, string>;
  /** Đơn giá hoặc số tiền được chấp thuận từng dòng điều chỉnh giá (theo mã dòng). */
  dieuChinhGia: Record<string, string>;
}

/** Ô nhập ban đầu của "chấp thuận một phần": điền sẵn số đề nghị để người ghi chỉ sửa dòng bị cắt giảm. */
export function initialDecision(change: ChangeDetail): DecisionForm {
  return {
    ketQua: 'CHAP_THUAN', ngay: '', soVanBan: '', ghiChu: '',
    dong: Object.fromEntries(change.dong.map((l) => [l.id, { khoiLuong: signedQuantityToInput(l.khoiLuong), donGia: l.unitPrice ?? '' }])),
    giaHan: Object.fromEntries(change.giaHan.map((l) => [l.mocId, String(l.soNgay)])),
    dieuChinhGia: Object.fromEntries(change.dieuChinhGia.map((l) => [l.id, (l.cach === 'DON_GIA' ? l.donGia : l.soTien) ?? ''])),
  };
}

/** Số được chấp thuận từng dòng (chỉ gửi khi chấp thuận một phần — docs/47 mục 4.1). */
export function approvedLinesPayload(change: ChangeDetail, form: Pick<DecisionForm, 'dong' | 'giaHan' | 'dieuChinhGia'>): Record<string, unknown> {
  if (change.loai === 'GIA_HAN') {
    return {
      giaHan: change.giaHan.map((l) => {
        const text = (form.giaHan[l.mocId] ?? '').trim();
        if (!/^-?\d{1,4}$/.test(text)) throw new Error(`Số ngày được chấp thuận của mốc "${l.tenMoc}" phải là số nguyên.`);
        return { mocId: l.mocId, soNgay: Number(text) };
      }),
    };
  }
  if (change.loai === 'DIEU_CHINH_GIA') {
    return {
      dieuChinhGia: change.dieuChinhGia.map((l) => {
        const text = (form.dieuChinhGia[l.id] ?? '').trim();
        if (l.cach === 'DON_GIA') return { id: l.id, donGia: text === '' ? null : parseMoneyInput(text, `Đơn giá điều chỉnh được chấp thuận của "${l.dienGiai}"`) };
        return { id: l.id, soTien: parseMoneyInput(text, `Số tiền được chấp thuận của "${l.dienGiai}"`, true) };
      }),
    };
  }
  return {
    dong: change.dong.map((l) => {
      const input = form.dong[l.id] ?? { khoiLuong: '', donGia: '' };
      const quantity = parseSignedQuantity(input.khoiLuong, `Khối lượng được chấp thuận của "${l.noiDung}"`);
      if (quantity === null) throw new Error(`Cần ghi khối lượng được chấp thuận của "${l.noiDung}" (0 nếu không chấp thuận dòng này).`);
      if (input.donGia.trim() === '') throw new Error(`Cần ghi đơn giá được chấp thuận của "${l.noiDung}".`);
      return { id: l.id, khoiLuong: quantity, donGia: parseMoneyInput(input.donGia, `Đơn giá được chấp thuận của "${l.noiDung}"`) };
    }),
  };
}

/** Thân yêu cầu ghi quyết định của bên giao thầu (POST /thay-doi/:id/ket-qua): cần số văn bản và ngày. */
export function toDecisionPayload(change: ChangeDetail, form: DecisionForm): Record<string, unknown> {
  if (!form.ngay) throw new Error('Cần ghi ngày quyết định.');
  if (!form.soVanBan.trim()) throw new Error('Cần ghi số văn bản quyết định.');
  return { ketQua: form.ketQua, ngay: form.ngay, soVanBan: form.soVanBan.trim(), ghiChu: orNull(form.ghiChu), ...(form.ketQua === 'CHAP_THUAN_MOT_PHAN' ? approvedLinesPayload(change, form) : {}) };
}

/** Thân yêu cầu tạo phụ lục từ các thay đổi đã chấp thuận (POST /hop-dong/:id/thay-doi/tao-phu-luc). */
export function toAmendmentPayload(ids: readonly string[], form: { so: string; ngayKy: string; ngayHieuLuc: string; ghiChu: string }): Record<string, unknown> {
  if (ids.length === 0) throw new Error('Cần chọn ít nhất một thay đổi đã chấp thuận.');
  if (!form.so.trim()) throw new Error('Cần ghi số phụ lục.');
  return { thayDoiIds: [...ids], so: form.so.trim(), ngayKy: form.ngayKy || null, ngayHieuLuc: form.ngayHieuLuc || null, ghiChu: orNull(form.ghiChu) };
}

/** Thay đổi đưa được vào phụ lục: đã chấp thuận (cả một phần) và chưa thuộc phụ lục nào chưa hủy. */
export const amendable = (r: Pick<ChangeHeader, 'trangThai' | 'phuLucId'>) => APPROVED_OPEN.includes(r.trangThai) && !r.phuLucId;

/** Ngày hôm nay theo giờ máy, dạng YYYY-MM-DD cho ô ngày. */
export function todayInput(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- M11-6: mốc hợp đồng, dòng gia hạn, dòng điều chỉnh giá

/** Một mốc của hợp đồng (GET /hop-dong/:id/moc). Ngày hiện hành, số ngày đã gia hạn, số ngày chậm đều do máy chủ tính (PL-27). */
export interface Milestone {
  id: string;
  hopDongId: string;
  ma: string;
  ten: string;
  loai: 'KHOI_CONG' | 'TRUNG_GIAN' | 'HOAN_THANH';
  thuTu: number;
  ngayGoc: string;
  ngayHienHanh: string;
  soNgayDaGiaHan: number;
  ngayThucTe: string | null;
  daDat: boolean;
  soNgayCham: number;
  giaHan: { thayDoiId: string; so: string; ngayQuyetDinh: string; soNgay: number; daTinh: boolean }[];
}
export interface MilestoneBoard {
  ngay: string;
  soNgayThongBao: number | null;
  thanhToanTruocPhuLuc: boolean | null;
  moc: Milestone[];
}
export const MILESTONE_KIND_LABELS: Record<Milestone['loai'], string> = { KHOI_CONG: 'Khởi công', TRUNG_GIAN: 'Mốc trung gian', HOAN_THANH: 'Hoàn thành' };

export interface MilestoneForm {
  ma: string;
  ten: string;
  loai: string;
  ngayGoc: string;
  thuTu: string;
}
export const emptyMilestone = (): MilestoneForm => ({ ma: '', ten: '', loai: 'TRUNG_GIAN', ngayGoc: '', thuTu: '' });
export const milestoneToForm = (m: Milestone): MilestoneForm => ({ ma: m.ma, ten: m.ten, loai: m.loai, ngayGoc: m.ngayGoc.slice(0, 10), thuTu: String(m.thuTu) });

export function toMilestonePayload(form: MilestoneForm): Record<string, unknown> {
  if (!form.ma.trim()) throw new Error('Cần ghi mã mốc.');
  if (!form.ten.trim()) throw new Error('Cần ghi tên mốc.');
  if (!form.ngayGoc) throw new Error('Cần ghi ngày gốc của mốc theo hợp đồng.');
  const order = form.thuTu.trim();
  if (order && !/^\d{1,5}$/.test(order)) throw new Error('Thứ tự phải là số nguyên không âm.');
  return { ma: form.ma.trim(), ten: form.ten.trim(), loai: form.loai, ngayGoc: form.ngayGoc, ...(order ? { thuTu: Number(order) } : {}) };
}

/** Mục cấu hình thay đổi của từng hợp đồng. Số ngày để trống = chưa khai (không tính hạn thông báo, PL-30). Cờ '' = theo mặc định của công ty. */
export function toContractSettingPayload(form: { soNgayThongBao: string; thanhToanTruocPhuLuc: string }): Record<string, unknown> {
  const days = form.soNgayThongBao.trim();
  if (days && (!/^\d{1,4}$/.test(days) || Number(days) < 1)) throw new Error('Số ngày phải thông báo phải là số nguyên từ 1 trở lên (để trống nếu hợp đồng không quy định).');
  return { soNgayThongBao: days ? Number(days) : null, thanhToanTruocPhuLuc: form.thanhToanTruocPhuLuc === '' ? null : form.thanhToanTruocPhuLuc === 'BAT' };
}

/** Câu chữ số ngày chậm của một mốc — chỉ để hiện, phần mềm không tính phạt chậm tiến độ. */
export function delayText(m: Pick<Milestone, 'soNgayCham' | 'daDat'>): string {
  if (m.soNgayCham > 0) return m.daDat ? `Đạt chậm ${m.soNgayCham} ngày` : `Đang chậm ${m.soNgayCham} ngày`;
  return m.daDat ? 'Đạt đúng hạn' : 'Chưa đến hạn';
}

/** Dòng gia hạn đang nhập: mốc và số ngày (âm = rút ngắn). PL-27: số ngày do người lập ghi, phần mềm không đề xuất. */
export interface TimeDraft {
  mocId: string;
  soNgay: string;
}
export const toTimeDrafts = (lines: readonly ChangeTimeLine[]): TimeDraft[] => lines.map((l) => ({ mocId: l.mocId, soNgay: String(l.soNgay) }));

export function toTimeLinesPayload(drafts: readonly TimeDraft[]): { mocId: string; soNgay: number }[] {
  const seen = new Set<string>();
  return drafts.map((d, i) => {
    if (!d.mocId) throw new Error(`Cần chọn mốc hợp đồng cho dòng ${i + 1}.`);
    if (seen.has(d.mocId)) throw new Error(`Dòng ${i + 1}: mỗi mốc chỉ ghi một dòng gia hạn trong một thay đổi.`);
    seen.add(d.mocId);
    const text = d.soNgay.trim();
    if (!/^-?\d{1,4}$/.test(text) || Number(text) === 0) throw new Error(`Số ngày gia hạn của dòng ${i + 1} phải là số nguyên khác 0 (âm nếu rút ngắn).`);
    return { mocId: d.mocId, soNgay: Number(text) };
  });
}

/** Dòng điều chỉnh giá đang nhập. PL-26: phần mềm không có công thức theo chỉ số giá — người lập ghi đơn giá hoặc số tiền. */
export interface PriceDraft {
  cach: 'DON_GIA' | 'SO_TIEN';
  dongBoqKey: string;
  tuNgay: string;
  denNgay: string;
  donGia: string;
  soTien: string;
  dienGiai: string;
}
export const emptyPriceDraft = (cach: PriceDraft['cach']): PriceDraft => ({ cach, dongBoqKey: '', tuNgay: '', denNgay: '', donGia: '', soTien: '', dienGiai: '' });
export const toPriceDrafts = (lines: readonly ChangePriceLine[]): PriceDraft[] =>
  lines.map((l) => ({ cach: l.cach, dongBoqKey: l.dongBoqKey ?? '', tuNgay: l.tuNgay?.slice(0, 10) ?? '', denNgay: l.denNgay?.slice(0, 10) ?? '', donGia: l.donGia ?? '', soTien: l.soTien ?? '', dienGiai: l.cach === 'SO_TIEN' ? l.dienGiai : '' }));

export function toPriceLinesPayload(drafts: readonly PriceDraft[]): Record<string, unknown>[] {
  return drafts.map((d, i) => {
    const name = `dòng ${i + 1}`;
    if (d.cach === 'SO_TIEN') {
      if (!d.dienGiai.trim()) throw new Error(`Cần ghi diễn giải cho ${name}.`);
      const amount = parseMoneyInput(d.soTien, `Số tiền điều chỉnh (${name})`, true);
      if (!/[1-9]/.test(amount)) throw new Error(`Số tiền điều chỉnh của ${name} phải khác 0.`);
      return { cach: 'SO_TIEN', soTien: amount, dienGiai: d.dienGiai.trim() };
    }
    if (!d.dongBoqKey) throw new Error(`Cần chọn dòng BOQ cho ${name}.`);
    if (!d.tuNgay || !d.denNgay) throw new Error(`Cần ghi khoảng ngày áp dụng (từ ngày, đến ngày) cho ${name}.`);
    if (d.tuNgay > d.denNgay) throw new Error(`Ngày bắt đầu áp dụng của ${name} không được sau ngày kết thúc.`);
    if (d.donGia.trim() === '') throw new Error(`Cần ghi đơn giá điều chỉnh cho ${name}: phần mềm không tự tính đơn giá.`);
    return { cach: 'DON_GIA', dongBoqKey: d.dongBoqKey, tuNgay: d.tuNgay, denNgay: d.denNgay, donGia: parseMoneyInput(d.donGia, `Đơn giá điều chỉnh (${name})`), dienGiai: d.dienGiai.trim() || null };
  });
}
