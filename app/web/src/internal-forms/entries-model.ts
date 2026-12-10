// SX-7d (docs/73 mục SX-7): mô hình dữ liệu màn hình sổ theo dõi nội bộ theo dự án — hàm thuần.
// - Bộ trường lấy từ phiên bản của bản ghi (máy chủ trả); bản ghi mới theo phiên bản hiện hành. Máy chủ là nơi kiểm cuối cùng
//   (app/server/src/internal-forms/internal-form-calc.ts); kiểm ở đây chỉ để báo sớm, cùng câu chữ với máy chủ.
// - Số (khối lượng) gửi dạng chuỗi, không đổi sang số thực; máy chủ làm tròn 4 chữ số lẻ.
// - Không có trường tiền. Biểu mẫu pháp định (docs/10) không dựng bằng trình này.
import type { Catalog, FieldDef, InternalFormView } from '../admin/internal-forms-model';

export type EntryStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'HUY';
export type StoredValue = string | boolean | null;

export const ENTRY_STATUS_LABELS: Record<EntryStatus, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', HUY: 'Đã hủy' };
export const ENTRY_STATUS_TONE: Record<EntryStatus, 'nhap' | 'cho' | 'dat' | 'loi'> = { NHAP: 'nhap', CHO_DUYET: 'cho', DA_DUYET: 'dat', HUY: 'loi' };

/** Một bản ghi như máy chủ trả (entryView). */
export interface EntryView {
  id: string;
  so: string;
  bieuMauId: string;
  maBieuMau: string;
  tenBieuMau: string;
  phienBan: number;
  trangThai: EntryStatus;
  lyDoHuy: string | null;
  canDuyet: boolean;
  lyDoTraLai: string | null;
  trinhLuc: string | null;
  duyetLuc: string | null;
  truong: FieldDef[];
  giaTri: Record<string, StoredValue>;
  tenDanhMuc: Record<string, string | null>;
  ngayLap: string;
  ngaySua: string;
  thaoTac: { sua: boolean; huy: boolean; trinh: boolean; rutTrinh: boolean };
}

/** GET du-an/:id/bieu-mau-noi-bo/:formId/ban-ghi */
export interface EntryBook {
  bieuMau: InternalFormView;
  coTheLap: boolean;
  banGhi: EntryView[];
}

/** Một lựa chọn danh mục gốc cho ô chọn. */
export interface CatalogOption {
  id: string;
  label: string;
}
export type CatalogOptions = Record<Catalog, CatalogOption[]>;

/** Giá trị đang nhập: mọi ô là chuỗi; có/không là '' | 'co' | 'khong'. */
export type EntryDraft = Record<string, string>;

export function emptyEntryDraft(fields: readonly FieldDef[]): EntryDraft {
  return Object.fromEntries(fields.map((f) => [f.ma, '']));
}

export function draftFromEntry(entry: Pick<EntryView, 'truong' | 'giaTri'>): EntryDraft {
  return Object.fromEntries(
    entry.truong.map((f) => {
      const v = entry.giaTri[f.ma];
      if (v === null || v === undefined) return [f.ma, ''];
      if (f.loai === 'CO_KHONG') return [f.ma, v === true ? 'co' : 'khong'];
      return [f.ma, String(v)];
    }),
  );
}

const QUANTITY = /^-?\d{1,15}([.,]\d+)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Lỗi nhập trước khi gửi (bắt buộc, số, ngày). Rỗng = gửi được. */
export function entryProblems(fields: readonly FieldDef[], draft: EntryDraft): string[] {
  const errors: string[] = [];
  for (const f of fields) {
    const v = (draft[f.ma] ?? '').trim();
    if (!v) {
      if (f.batBuoc) errors.push(`Phải nhập "${f.nhan}".`);
      continue;
    }
    if (f.loai === 'SO' && !QUANTITY.test(v.replace(/\s/g, ''))) errors.push(`"${f.nhan}" phải là số.`);
    if (f.loai === 'NGAY' && !DATE.test(v)) errors.push(`"${f.nhan}" phải là ngày dạng YYYY-MM-DD.`);
  }
  return errors;
}

/** Thân gửi lên máy chủ: ô trống thành null, có/không thành true/false, số giữ chuỗi (bỏ khoảng trắng). */
export function entryPayload(fields: readonly FieldDef[], draft: EntryDraft): { giaTri: Record<string, StoredValue> } {
  const giaTri: Record<string, StoredValue> = {};
  for (const f of fields) {
    const v = (draft[f.ma] ?? '').trim();
    if (!v) giaTri[f.ma] = null;
    else if (f.loai === 'CO_KHONG') giaTri[f.ma] = v === 'co';
    else if (f.loai === 'SO') giaTri[f.ma] = v.replace(/\s/g, '');
    else giaTri[f.ma] = v;
  }
  return { giaTri };
}

/** Số dạng chuỗi "1234.5000" → "1.234,5" (bỏ số 0 thừa sau dấu phẩy), không qua số thực. */
export function quantityText(s: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return s;
  const int = m[2]!.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const frac = (m[3] ?? '').replace(/0+$/, '');
  return `${m[1]}${int}${frac ? `,${frac}` : ''}`;
}

/** Chữ hiển thị một ô của bản ghi. */
export function valueText(field: FieldDef, value: StoredValue | undefined, catalogName?: string | null): string {
  if (value === null || value === undefined || value === '') return '—';
  switch (field.loai) {
    case 'CO_KHONG':
      return value === true ? 'Có' : 'Không';
    case 'SO':
      return `${quantityText(String(value))}${field.donVi ? ` ${field.donVi}` : ''}`;
    case 'NGAY':
      return DATE.test(String(value)) ? String(value).split('-').reverse().join('/') : String(value);
    case 'DANH_MUC':
      return catalogName ?? '(mục đã xóa khỏi danh mục)';
    default:
      return String(value);
  }
}

/** Các trường hiện thành cột trong bảng sổ (tối đa `n` trường đầu, để vừa màn hình điện thoại). */
export function summaryFields(fields: readonly FieldDef[], n = 3): FieldDef[] {
  return fields.slice(0, n);
}

/** Danh mục gốc mà bộ trường cần tải. */
export function catalogsNeeded(fields: readonly FieldDef[]): Catalog[] {
  return [...new Set(fields.filter((f) => f.loai === 'DANH_MUC' && f.danhMuc).map((f) => f.danhMuc as Catalog))];
}

/** Tên tệp xuất Excel (máy chủ cũng đặt tên; đây là tên lưu khi tải). */
export function exportFileName(formCode: string): string {
  return `so-noi-bo-${formCode.replace(/[^A-Za-z0-9-]+/g, '-')}.xlsx`;
}

/** Đường dẫn API xuất Excel. */
export function exportPath(projectId: string, formId: string, withCancelled: boolean): string {
  return `/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi/xuat-excel${withCancelled ? '?huy=1' : ''}`;
}
