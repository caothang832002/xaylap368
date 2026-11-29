// TQ-4 (docs/58 D.3): tham số và kiểm tra phía trình duyệt của thư viện ảnh hiện trường.
// Nhãn trùng với máy chủ vì giao diện không nhập mã máy chủ.

export interface FieldPhotoFilters {
  duAnId: string;
  tuNgay: string;
  denNgay: string;
  nguon: string;
  hangMucId: string;
}

export const EMPTY_FIELD_PHOTO_FILTERS: FieldPhotoFilters = { duAnId: '', tuNgay: '', denNgay: '', nguon: '', hangMucId: '' };

export const FIELD_PHOTO_SOURCE_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Mọi nguồn' },
  { value: 'NHAT_KY', label: 'Nhật ký' },
  { value: 'NGHIEM_THU', label: 'Nghiệm thu' },
  { value: 'TON_TAI', label: 'Tồn tại' },
  { value: 'PHIEU_KHO', label: 'Phiếu kho' },
  { value: 'HOP_AN_TOAN', label: 'Họp an toàn' },
  { value: 'CAMERA', label: 'Camera' },
];

export const FIELD_PHOTO_ZIP_MAX = 200;

export interface FieldPhotoItem {
  id: string;
  tenTep: string;
  loaiMime: string;
  nguon: string;
  tenNguon: string;
  duAnId: string;
  maDuAn: string;
  tenDuAn: string;
  hangMuc: { id: string; ma: string; ten: string }[];
  thoiDiemChup: string | null;
  lucTai: string;
  thuNho: string;
  anh: string;
  chungTu: { loai: string; id: string; duongDan: string | null; nhan: string };
  nhomCamera: 'TIEN_DO' | 'ANH_CAMERA' | null;
}

export interface FieldPhotoPageData {
  soNgay: number;
  truoc: string | null;
  trangSau: string | null;
  ghiChu: string;
  ngay: { ngay: string; anh: FieldPhotoItem[] }[];
}

export function fieldPhotoQuery(filters: FieldPhotoFilters, truoc: string | null): string {
  const params = new URLSearchParams();
  if (filters.duAnId) params.set('duAnId', filters.duAnId);
  if (filters.tuNgay) params.set('tuNgay', filters.tuNgay);
  if (filters.denNgay) params.set('denNgay', filters.denNgay);
  if (filters.nguon) params.set('nguon', filters.nguon);
  if (filters.hangMucId) params.set('hangMucId', filters.hangMucId);
  if (truoc) params.set('truoc', truoc);
  const text = params.toString();
  return `/anh-hien-truong${text ? `?${text}` : ''}`;
}

export function zipSelectionError(count: number): string | null {
  if (count <= 0) return 'Chưa chọn ảnh.';
  if (count > FIELD_PHOTO_ZIP_MAX) return 'Chỉ tải được tối đa 200 ảnh một lần.';
  return null;
}
