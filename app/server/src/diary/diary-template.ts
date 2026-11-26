// PL-01 (docs/41 mục 2, 3): mẫu nhật ký thi công — danh sách trường bắt buộc là CẤU HÌNH theo dự án, vì hình thức
// nhật ký do chủ đầu tư và nhà thầu thống nhất trước khi thi công; không áp một mẫu duy nhất.
//
// CHUA-DOI-CHIEU: bộ mặc định dưới đây dựng theo mô tả Phụ lục IIa trong docs/10 (PL-01), CHƯA đối chiếu với
// văn bản gốc (chưa có trong docs/van-ban-goc/, xem Issue #17). Không khẳng định là đúng mẫu nhà nước; dự án sửa được.

/** Các trường có thể đặt bắt buộc. Thêm trường mới: bổ sung ở đây và ở missingRequiredFields(). */
export const DIARY_FIELDS = {
  thoiTiet: 'Thời tiết (ít nhất một buổi)',
  congViec: 'Ít nhất một dòng công việc',
  viTri: 'Vị trí của từng dòng công việc (hạng mục, cấu kiện hoặc lý trình)',
  khoiLuong: 'Khối lượng và đơn vị của từng dòng công việc',
  nhanLuc: 'Nhân lực trong ngày',
  thietBi: 'Thiết bị trong ngày',
  vatTu: 'Vật tư đưa vào sử dụng',
  hopDong: 'Hợp đồng của nhật ký',
  ghiChu: 'Ghi chú chung, diễn biến trong ngày',
} as const;

export type DiaryField = keyof typeof DIARY_FIELDS;

export const DIARY_TEMPLATE_STATUS = 'CHUA-DOI-CHIEU';

/** Bộ mặc định khi dự án chưa cấu hình (CHUA-DOI-CHIEU). */
export const DEFAULT_REQUIRED_FIELDS: readonly DiaryField[] = ['thoiTiet', 'congViec', 'viTri', 'nhanLuc', 'thietBi'];

export function isDiaryField(value: string): value is DiaryField {
  return Object.prototype.hasOwnProperty.call(DIARY_FIELDS, value);
}

/** Phần nội dung nhật ký cần để soát trường bắt buộc. */
export interface DiaryContent {
  contractId: string | null;
  weatherMorning: string | null;
  weatherAfternoon: string | null;
  weatherNight: string | null;
  generalNote: string | null;
  workLines: { wbsNodeId: string | null; location: string | null; chainageFromM: number | null; quantity: unknown; unit: string | null }[];
  resources: { kind: 'NHAN_LUC' | 'THIET_BI' }[];
  materials: unknown[];
}

const filled = (text: string | null | undefined) => Boolean(text && text.trim());

/** PL-01: các trường bắt buộc theo mẫu của dự án mà nhật ký còn thiếu (lời tiếng Việt). Rỗng = đủ. */
export function missingRequiredFields(required: readonly string[], diary: DiaryContent): string[] {
  const missing: string[] = [];
  const lines = diary.workLines;
  for (const field of required) {
    if (!isDiaryField(field)) continue;
    let ok = true;
    if (field === 'thoiTiet') ok = filled(diary.weatherMorning) || filled(diary.weatherAfternoon) || filled(diary.weatherNight);
    else if (field === 'congViec') ok = lines.length > 0;
    else if (field === 'viTri') ok = lines.every((l) => l.wbsNodeId !== null || filled(l.location) || l.chainageFromM !== null);
    else if (field === 'khoiLuong') ok = lines.every((l) => l.quantity !== null && l.quantity !== undefined && filled(l.unit));
    else if (field === 'nhanLuc') ok = diary.resources.some((r) => r.kind === 'NHAN_LUC');
    else if (field === 'thietBi') ok = diary.resources.some((r) => r.kind === 'THIET_BI');
    else if (field === 'vatTu') ok = diary.materials.length > 0;
    else if (field === 'hopDong') ok = diary.contractId !== null;
    else if (field === 'ghiChu') ok = filled(diary.generalNote);
    if (!ok) missing.push(`Thiếu: ${DIARY_FIELDS[field]}.`);
  }
  return missing;
}
