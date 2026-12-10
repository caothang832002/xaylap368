// SX-11 (docs/73): kiểu dữ liệu và hàm thuần cho màn hình ảnh flycam, ảnh toàn tuyến theo đợt, gắn lý trình và ngày, so hai đợt.

export type DronePhotoKind = 'FLYCAM' | 'TOAN_TUYEN';
export type DroneTab = 'dot' | 'so-sanh';
export type CompareStatus = 'KHOP' | 'CHI_DOT_TRUOC' | 'CHI_DOT_SAU';

export const DRONE_KIND_LABELS: Record<DronePhotoKind, string> = {
  FLYCAM: 'Ảnh flycam',
  TOAN_TUYEN: 'Ảnh toàn tuyến',
};

export const DRONE_KIND_TONE: Record<DronePhotoKind, 'tin' | 'dat'> = {
  FLYCAM: 'tin',
  TOAN_TUYEN: 'dat',
};

export const COMPARE_STATUS_LABELS: Record<CompareStatus, string> = {
  KHOP: 'Khớp lý trình hai đợt',
  CHI_DOT_TRUOC: 'Chỉ có ở đợt trước',
  CHI_DOT_SAU: 'Chỉ có ở đợt sau',
};

export const COMPARE_STATUS_TONE: Record<CompareStatus, 'dat' | 'cho' | 'tin'> = {
  KHOP: 'dat',
  CHI_DOT_TRUOC: 'cho',
  CHI_DOT_SAU: 'tin',
};

export const TOLERANCE_OPTIONS: readonly { value: string; label: string }[] = [
  { value: '0', label: '0 m (đúng lý trình / giao đoạn)' },
  { value: '50', label: '50 m (mặc định)' },
  { value: '100', label: '100 m' },
  { value: '250', label: '250 m' },
  { value: '500', label: '500 m' },
];

export interface DroneBatchSummary {
  id: string;
  duAnId: string;
  ten: string;
  ngayChup: string;
  lyTrinhTuM: number | null;
  lyTrinhDenM: number | null;
  lyTrinhTu: string | null;
  lyTrinhDen: string | null;
  lyTrinh: string | null;
  ghiChu: string | null;
  soAnh: number;
  soAnhFlycam: number;
  soAnhToanTuyen: number;
  phamViAnhTuM: number | null;
  phamViAnhDenM: number | null;
  phamViAnh: string | null;
  luc: string;
}

export interface DroneBatchList {
  duocSua: boolean;
  dot: DroneBatchSummary[];
}

export interface DronePhotoItem {
  id: string;
  duAnId: string;
  dotId: string;
  loai: DronePhotoKind;
  tenLoai: string;
  tieuDe: string | null;
  ngayChup: string;
  lyTrinhTuM: number;
  lyTrinhDenM: number | null;
  lyTrinhTu: string;
  lyTrinhDen: string | null;
  lyTrinh: string;
  hangMucId: string | null;
  tenHangMuc: string | null;
  doCaoMet: number | null;
  huongDo: number | null;
  tep: string;
  kichThuoc: number;
  rong: number | null;
  cao: number | null;
  ghiChu: string | null;
  luc: string;
}

export interface DroneBatchDetail {
  duocSua: boolean;
  dot: DroneBatchSummary;
  anh: DronePhotoItem[];
}

export interface DroneComparePair {
  khoa: string;
  loai: DronePhotoKind;
  tenLoai: string;
  trangThai: CompareStatus;
  lyTrinhM: number;
  lyTrinh: string;
  lechMet: number | null;
  trai: DronePhotoItem | null;
  phai: DronePhotoItem | null;
}

export interface DroneCompareResponse {
  dotTruoc: DroneBatchSummary;
  dotSau: DroneBatchSummary;
  thongKe: {
    tongDong: number;
    soCapKhop: number;
    chiDotTruoc: number;
    chiDotSau: number;
    dungSaiMet: number;
  };
  cap: DroneComparePair[];
}

export function isDroneTab(value: string | undefined): value is DroneTab {
  return value === 'dot' || value === 'so-sanh';
}

export function dronePhotoFilePath(photoId: string): string {
  return `/anh-tuyen/anh/${photoId}/tep`;
}

export function batchChainageText(batch: Pick<DroneBatchSummary, 'lyTrinh' | 'phamViAnh'>): string {
  return batch.lyTrinh ?? batch.phamViAnh ?? 'Chưa ghi lý trình';
}

export function buildBatchDetailQuery(filters: { loai: string; lyTrinhTu: string; lyTrinhDen: string }): string {
  const params = new URLSearchParams();
  if (filters.loai) params.set('loai', filters.loai);
  if (filters.lyTrinhTu.trim()) params.set('lyTrinhTu', filters.lyTrinhTu.trim());
  if (filters.lyTrinhDen.trim()) params.set('lyTrinhDen', filters.lyTrinhDen.trim());
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export function buildCompareQuery(params: {
  dotTruoc: string;
  dotSau: string;
  loai: string;
  lyTrinhTu: string;
  lyTrinhDen: string;
  dungSaiMet: string;
}): string {
  const q = new URLSearchParams({ dotTruoc: params.dotTruoc, dotSau: params.dotSau });
  if (params.loai) q.set('loai', params.loai);
  if (params.lyTrinhTu.trim()) q.set('lyTrinhTu', params.lyTrinhTu.trim());
  if (params.lyTrinhDen.trim()) q.set('lyTrinhDen', params.lyTrinhDen.trim());
  if (params.dungSaiMet !== '') q.set('dungSaiMet', params.dungSaiMet);
  return `?${q.toString()}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${Math.round(bytes / (1024 * 102.4)) / 10} MB`;
}

export function photoMetaText(photo: Pick<DronePhotoItem, 'ngayChup' | 'doCaoMet' | 'huongDo' | 'tenHangMuc'>): string {
  const parts = [`Ngày ${photo.ngayChup}`];
  if (photo.tenHangMuc) parts.push(`Hạng mục: ${photo.tenHangMuc}`);
  if (photo.doCaoMet !== null) parts.push(`Cao ${photo.doCaoMet} m`);
  if (photo.huongDo !== null) parts.push(`Hướng ${photo.huongDo}°`);
  return parts.join(' · ');
}
