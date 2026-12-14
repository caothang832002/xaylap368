// M28-11 (docs/61 mục 4.6, 6 số 3; PL-07): kiểu dữ liệu, nhãn và hàm thuần của màn hình Bản vẽ số (danh mục theo hạng mục, bản bị thay thế,
// người theo dõi, chưa xác nhận đã xem). Giao diện KHÔNG tự suy ra trạng thái sử dụng: nhãn, bản đang thi công, cờ "đã bị thay thế"
// đều do máy chủ trả (M28-5); ở đây chỉ ánh xạ mã sang màu và dựng đường dẫn.
import type { Tone } from '../components/ui';

export type UseStatus = 'NHAP' | 'DANG_THI_CONG' | 'BI_THAY_THE' | 'HOAN_CONG' | 'HUY';

/** Màu nhãn: Đang thi công xanh lá, Bị thay thế xám (kèm gạch ngang ở nơi hiển thị), Hoàn công xanh đậm, Nháp vàng, Hủy xám. */
export const USE_STATUS_TONE: Record<string, Tone> = { DANG_THI_CONG: 'dat', BI_THAY_THE: 'nhap', HOAN_CONG: 'tin', NHAP: 'cho', HUY: 'nhap' };
export const USE_STATUS_FALLBACK_LABELS: Record<string, string> = { NHAP: 'Nháp', DANG_THI_CONG: 'Đang thi công', BI_THAY_THE: 'Bị thay thế', HOAN_CONG: 'Hoàn công', HUY: 'Đã hủy' };
export const useStatusLabel = (code: string, serverLabel?: string | null) => serverLabel || USE_STATUS_FALLBACK_LABELS[code] || code;

export interface CatalogDrawing {
  id: string;
  soHieu: string;
  ten: string;
  trangThaiSuDung: string;
  nhanTrangThai: string;
  banDangThiCong: { id: string; kyHieu: string; loai: string; ngayDuyet: string | null; vanBanDuyet: string | null } | null;
  banHoanCong: { id: string; kyHieu: string; ngayDuyet: string | null; vanBanDuyet: string | null } | null;
  soBanBiThayThe: number;
  soBanChoDuyet: number;
}
export interface CatalogDiscipline {
  ten: string;
  banVe: CatalogDrawing[];
}
export interface CatalogNode {
  hangMucId: string | null;
  ma: string | null;
  ten: string;
  boMon: CatalogDiscipline[];
}
export interface Catalog {
  soBanVe: number;
  hangMuc: CatalogNode[];
}

/** Số bản vẽ của một hạng mục (cộng các bộ môn) — chữ ở đầu nhóm gập. */
export const nodeDrawingCount = (node: CatalogNode) => node.boMon.reduce((sum, d) => sum + d.banVe.length, 0);
/** Khóa gập/mở của hạng mục (hạng mục chưa gắn dùng khóa cố định). */
export const nodeKey = (node: CatalogNode) => node.hangMucId ?? 'chua-gan';

export interface FileFlags {
  phienBanId: string;
  kyHieu: string;
  trangThaiSuDung: string;
  nhanTrangThai: string;
  daBiThayThe: boolean;
  thayBoi: { id: string; kyHieu: string; ngayDuyet: string | null } | null;
  canhBaoThayThe: string;
  tep: { id: string; tenTep: string; loaiTep: string; kichThuoc: number; maBam: string; xemTrucTuyen: boolean; lapLuc: string }[];
  canhBao: string[];
  /** BV-PDF-1: phiên bản chưa có PDF (hoặc ảnh) theo cấu hình kèm PDF khi phát hành; null khi không cần báo. */
  phatHanhThieuBanXem?: { chan: boolean; canhBao: string } | null;
}

export interface Watchers {
  nguoiTheoDoi: { id: string; nguoiDung: string | null; nguoiDungId: string; phamVi: 'DU_AN' | 'BAN_VE' | 'HANG_MUC'; banVeId: string | null; hangMucId: string | null; nguon: string; luc: string }[];
  macDinhTheoVaiTro: { nguoiDung: string | null; nguoiDungId: string; vaiTro: string; nguon: string }[];
}
export const WATCH_SOURCE_LABELS: Record<string, string> = { TU_THEO_DOI: 'Tự theo dõi', DA_TAI_BAN_CU: 'Đã mở hoặc tải bản cũ', MAC_DINH_VAI_TRO: 'Mặc định theo vai trò' };
export const WATCH_SCOPE_LABELS: Record<string, string> = { DU_AN: 'Cả dự án', HANG_MUC: 'Một hạng mục', BAN_VE: 'Một bản vẽ' };

export interface MyAck {
  phienBanId: string;
  banVeId: string;
  soHieu: string;
  ten: string;
  kyHieu: string;
  duAnId: string;
  thongBaoLuc: string;
}
export interface PendingAcks {
  soNgayNhac: number;
  phienBan: { phienBanId: string; banVeId: string; soHieu: string; ten: string; kyHieu: string; ngayDuyet: string | null; thongBaoLuc: string; quaHan: boolean; chuaXacNhan: { nguoiDungId: string; nguoiDung: string | null; thongBaoLuc: string }[] }[];
}

export type FollowScope = { phamVi: 'DU_AN' } | { phamVi: 'BAN_VE'; banVeId: string } | { phamVi: 'HANG_MUC'; hangMucId: string };

/** Người dùng đang theo dõi phạm vi này chưa (theo danh sách máy chủ trả; chỉ xét dòng của chính mình). */
export function isFollowing(watchers: Watchers | null, myId: string | null, scope: FollowScope): boolean {
  if (!watchers || !myId) return false;
  return watchers.nguoiTheoDoi.some((w) => {
    if (w.nguoiDungId !== myId || w.phamVi !== scope.phamVi) return false;
    if (scope.phamVi === 'BAN_VE') return w.banVeId === scope.banVeId;
    if (scope.phamVi === 'HANG_MUC') return w.hangMucId === scope.hangMucId;
    return true;
  });
}

export const viewPath = (revisionId: string, fileId: string) => `/ban-ve/phien-ban/${revisionId}/tep/${fileId}/xem`;
export const downloadPath = (revisionId: string, fileId: string, confirmed: boolean) => `/ban-ve/phien-ban/${revisionId}/tep/${fileId}/tai${confirmed ? '?xacNhan=1' : ''}`;

/** Loại tệp hiện được trong khung xem: ảnh hiện bằng thẻ ảnh, PDF bằng khung nhúng; còn lại chỉ tải về. */
export const viewerKind = (mime: string): 'anh' | 'pdf' | null => (mime.startsWith('image/') ? 'anh' : mime === 'application/pdf' ? 'pdf' : null);

/** Hai phiên bản để đặt cạnh nhau: bản mới nhất đã duyệt và bản duyệt ngay trước nó; chưa đủ hai bản đã duyệt thì để trống ô còn lại. */
export function defaultComparePair(revisions: { id: string; thuTu: number; trangThai: string }[]): [string | null, string | null] {
  const approved = revisions.filter((r) => r.trangThai === 'DA_DUYET').sort((a, b) => b.thuTu - a.thuTu);
  return [approved[1]?.id ?? null, approved[0]?.id ?? null];
}
