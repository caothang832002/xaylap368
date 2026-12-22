// VC-3b (docs/74): phiếu chuyển giao tài liệu — kiểu dữ liệu và hàm thuần cho màn hình. Máy chủ (VC-3, transmittal.controller.ts)
// mới là nơi quyết định quyền, số phiếu, phiên bản, mã băm; giao diện chỉ hiện và kiểm sơ bộ trước khi gửi.
import type { Tone } from '../components/ui/Card';

export type TransmittalPurpose = 'DE_THI_CONG' | 'DE_DUYET' | 'DE_BIET';
export type TransmittalStatus = 'DA_GUI' | 'DA_NHAN' | 'HUY';

export const PURPOSE_OPTIONS: { value: TransmittalPurpose; label: string }[] = [
  { value: 'DE_THI_CONG', label: 'Để thi công' },
  { value: 'DE_DUYET', label: 'Để duyệt' },
  { value: 'DE_BIET', label: 'Để biết' },
];

export const TRANSMITTAL_STATUS_TEXT: Record<TransmittalStatus, string> = {
  DA_GUI: 'Đã gửi, chờ xác nhận',
  DA_NHAN: 'Bên nhận đã xác nhận',
  HUY: 'Đã hủy',
};

export const TRANSMITTAL_STATUS_TONE: Record<TransmittalStatus, Tone> = { DA_GUI: 'cho', DA_NHAN: 'dat', HUY: 'nhap' };

export const TRANSMITTAL_PATH = 'kho-ho-so/phieu-chuyen-giao';
export const INCOMING_PATH = 'phieu-chuyen-giao-den';

/** Một dòng danh sách phiếu (GET kho-ho-so/phieu-chuyen-giao, phieu-chuyen-giao-den). */
export interface TransmittalHeader {
  id: string;
  so: string;
  phamVi: string;
  duAnId: string | null;
  mucDich: TransmittalPurpose;
  mucDichNhan: string;
  nguoiNhanId: string;
  nguoiNhan: string | null;
  ghiChu: string | null;
  choTai: boolean;
  hetHan: string;
  trangThai: TransmittalStatus;
  trangThaiNhan: string;
  nguoiLapId: string;
  nguoiLap: string | null;
  luc: string;
  daNhanLuc: string | null;
  ghiChuNhan: string | null;
  huyLuc: string | null;
  lyDoHuy: string | null;
  soTaiLieu: number;
}

export interface TransmittalItem {
  stt: number;
  taiLieuId: string;
  ten: string;
  soVanBan: string | null;
  phienBanId: string;
  phienBan: number;
  tenTep: string | null;
  sha256: string | null;
  chiaSeId: string;
  conHieuLuc: boolean;
  /** Chỉ phía nội bộ. */
  soLanMo?: number;
  moLanCuoi?: string | null;
  thuHoiLuc?: string | null;
}

export interface TransmittalDetail extends TransmittalHeader {
  nguoiHuyId?: string | null;
  nguoiHuy?: string | null;
  danhMuc: TransmittalItem[];
}

/** Tài liệu đã chọn đưa vào phiếu (ở hộp lập phiếu). */
export interface PickedDocument {
  id: string;
  ten: string;
  soVanBan: string | null;
  doMat: string;
  /** Khóa kho: dự án hoặc kho công ty / đơn vị — một phiếu chỉ gồm tài liệu cùng một kho. */
  kho: string;
  /** GY-0032: tên kho để hiện cho người lập biết tài liệu thuộc dự án nào. */
  tenKho?: string;
}

/** GY-0032: danh sách người nhận trống thường do chọn nhầm tài liệu của dự án khác; nói rõ tài liệu đang thuộc kho nào. */
export function noRecipientHint(doc: PickedDocument): string {
  return doc.kho.startsWith('DU_AN:')
    ? `Tài liệu đã chọn thuộc dự án${doc.tenKho ? ` ${doc.tenKho}` : ' riêng'}: chỉ gửi được cho tài khoản ngoài của dự án đó. Kiểm tra lại tài liệu có đúng dự án không.`
    : 'Chưa có tài khoản ngoài nào nhận được tài liệu này.';
}

/** Khóa kho của tài liệu: dự án hoặc phạm vi công ty / đơn vị (máy chủ kiểm lại đúng đơn vị). */
export function transmittalStoreKey(doc: { phamVi: string; duAnId?: string | null }): string {
  return doc.duAnId ? `DU_AN:${doc.duAnId}` : doc.phamVi;
}

/** Trạng thái chia sẻ của một dòng danh mục, bằng chữ (không chỉ bằng màu). */
export function itemShareState(item: Pick<TransmittalItem, 'conHieuLuc' | 'thuHoiLuc'>): { text: string; tone: Tone } {
  if (item.thuHoiLuc) return { text: 'Đã thu hồi', tone: 'nhap' };
  if (!item.conHieuLuc) return { text: 'Hết hạn', tone: 'loi' };
  return { text: 'Còn hiệu lực', tone: 'dat' };
}

/** Mã băm rút gọn 12 ký tự đầu để hiện trong bảng (đủ đối chiếu bằng mắt; bản đầy đủ ở thuộc tính title). */
export function shortHash(sha256: string | null): string {
  return sha256 ? sha256.slice(0, 12) : '—';
}

/** Thêm tài liệu vào danh sách đã chọn: bỏ trùng, không nhận tài liệu mật, không lẫn kho. Trả danh sách mới hoặc câu báo lỗi. */
export function addPicked(list: readonly PickedDocument[], doc: PickedDocument): PickedDocument[] | string {
  if (list.some((item) => item.id === doc.id)) return 'Tài liệu này đã có trong phiếu.';
  if (doc.doMat === 'MAT') return 'Tài liệu mật không chuyển giao ra ngoài được.';
  if (list.length && list[0]!.kho !== doc.kho) return 'Một phiếu chỉ gồm tài liệu của cùng một dự án (hoặc cùng kho công ty, cùng kho đơn vị).';
  return [...list, doc];
}

export interface TransmittalForm {
  nguoiNhanId: string;
  mucDich: TransmittalPurpose;
  choTai: boolean;
  hetHanNgay: string;
  ghiChu: string;
}

/** Kiểm sơ bộ trước khi gửi (máy chủ kiểm lại đủ). */
export function transmittalFormProblem(picked: readonly PickedDocument[], form: TransmittalForm): string | null {
  if (!picked.length) return 'Phiếu phải có ít nhất một tài liệu.';
  if (!form.nguoiNhanId) return 'Cần chọn tài khoản ngoài nhận phiếu.';
  if (!form.hetHanNgay) return 'Phải ghi hạn xem tài liệu.';
  return null;
}

/** Thân yêu cầu lập phiếu (POST kho-ho-so/phieu-chuyen-giao). Hạn là cuối ngày đã chọn theo giờ Việt Nam. */
export function transmittalBody(picked: readonly PickedDocument[], form: TransmittalForm) {
  const note = form.ghiChu.trim();
  return {
    nguoiNhanId: form.nguoiNhanId,
    mucDich: form.mucDich,
    taiLieuIds: picked.map((item) => item.id),
    choTai: form.choTai,
    hetHan: `${form.hetHanNgay}T23:59:59+07:00`,
    ...(note ? { ghiChu: note } : {}),
  };
}

/** Đường dẫn lọc danh sách phiếu phía nội bộ. */
export function transmittalListQuery(filter: { duAnId: string; trangThai: string; taiLieuId?: string }): string {
  const params = new URLSearchParams();
  if (filter.duAnId) params.set('duAnId', filter.duAnId);
  if (filter.trangThai) params.set('trangThai', filter.trangThai);
  if (filter.taiLieuId) params.set('taiLieuId', filter.taiLieuId);
  const text = params.toString();
  return `/kho-ho-so/phieu-chuyen-giao${text ? `?${text}` : ''}`;
}

/** Đường dẫn tệp của một dòng phiếu qua chia sẻ M28-8 (bên nhận): xem trực tuyến hoặc tải. */
export function incomingFilePath(item: Pick<TransmittalItem, 'chiaSeId' | 'phienBanId'>, inline: boolean): string {
  return `/kho-ho-so/duoc-chia-se/${item.chiaSeId}/phien-ban/${item.phienBanId}/tep${inline ? '?xem=1' : ''}`;
}
