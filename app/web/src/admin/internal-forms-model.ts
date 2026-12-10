// SX-7c (docs/73 mục SX-7): mô hình dữ liệu của màn hình thiết kế biểu mẫu nội bộ (Quản trị → Biểu mẫu nội bộ) — hàm thuần.
// - Định nghĩa biểu mẫu là CẤU HÌNH của 368 (CLAUDE.md): màn hình chỉ soạn bộ trường, vai trò được nhập, cờ cần duyệt; máy chủ là nơi kiểm
//   cuối cùng (app/server/src/internal-forms/internal-form-calc.ts). Các kiểm ở đây chỉ để báo sớm cho người soạn, cùng câu chữ với máy chủ.
// - Không có trường tiền (chứng từ tiền đi qua phân hệ riêng). Biểu mẫu pháp định (docs/10) không dựng bằng trình này.
// - Đổi bộ trường hoặc vai trò được nhập thì máy chủ lập phiên bản mới; bản ghi cũ giữ phiên bản lúc lập.
import { EXTERNAL_ROLE_CODES } from './model';
import { ROLE_LABELS } from '../layout/menu';

export const FIELD_KINDS = ['VAN_BAN', 'SO', 'NGAY', 'CO_KHONG', 'CHON', 'DANH_MUC'] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];
export const FIELD_KIND_LABELS: Record<FieldKind, string> = {
  VAN_BAN: 'Chữ',
  SO: 'Số (khối lượng)',
  NGAY: 'Ngày',
  CO_KHONG: 'Có / không',
  CHON: 'Chọn một trong danh sách',
  DANH_MUC: 'Danh mục gốc',
};

export const CATALOGS = ['HANG_MUC', 'TO_DOI', 'DOI_TAC'] as const;
export type Catalog = (typeof CATALOGS)[number];
export const CATALOG_LABELS: Record<Catalog, string> = {
  HANG_MUC: 'Hạng mục (WBS của dự án)',
  TO_DOI: 'Tổ đội',
  DOI_TAC: 'Đối tác',
};

export const FORM_KINDS = ['BIEU_MAU', 'SO_THEO_DOI'] as const;
export type FormKind = (typeof FORM_KINDS)[number];
export const FORM_KIND_LABELS: Record<FormKind, string> = { BIEU_MAU: 'Biểu mẫu', SO_THEO_DOI: 'Sổ theo dõi' };

/** Giới hạn giống máy chủ (internal-form-calc.ts). */
export const MAX_FIELDS = 60;
export const MAX_OPTIONS = 100;

export interface FieldDef {
  ma: string;
  nhan: string;
  loai: FieldKind;
  batBuoc: boolean;
  donVi?: string | null;
  luaChon?: string[];
  danhMuc?: Catalog | null;
  goiY?: string | null;
}

/** Một biểu mẫu như máy chủ trả ở GET /bieu-mau-noi-bo. */
export interface InternalFormView {
  id: string;
  ma: string;
  ten: string;
  loai: FormKind;
  moTa: string | null;
  dangDung: boolean;
  canDuyet: boolean;
  phienBan: number;
  truong: FieldDef[];
  vaiTroNhap: string[];
  cacPhienBan: { phienBan: number; ngayLap: string; soTruong: number }[];
}

/** Một trường đang soạn: lựa chọn gõ mỗi dòng một mục; `key` chỉ để React giữ ô nhập khi sắp xếp. */
export interface FieldDraft {
  key: string;
  ma: string;
  nhan: string;
  loai: FieldKind;
  batBuoc: boolean;
  donVi: string;
  luaChon: string;
  danhMuc: Catalog | '';
  goiY: string;
}

export interface FormDraft {
  ma: string;
  ten: string;
  loai: FormKind;
  moTa: string;
  canDuyet: boolean;
  dangDung: boolean;
  vaiTroNhap: string[];
  truong: FieldDraft[];
}

let keySeq = 0;
const nextKey = () => `t${++keySeq}`;

export function emptyField(): FieldDraft {
  return { key: nextKey(), ma: '', nhan: '', loai: 'VAN_BAN', batBuoc: false, donVi: '', luaChon: '', danhMuc: '', goiY: '' };
}

export function emptyDraft(): FormDraft {
  return { ma: '', ten: '', loai: 'SO_THEO_DOI', moTa: '', canDuyet: false, dangDung: true, vaiTroNhap: [], truong: [emptyField()] };
}

export function draftFromForm(f: InternalFormView): FormDraft {
  return {
    ma: f.ma,
    ten: f.ten,
    loai: f.loai,
    moTa: f.moTa ?? '',
    canDuyet: f.canDuyet,
    dangDung: f.dangDung,
    vaiTroNhap: [...f.vaiTroNhap],
    truong: f.truong.map((t) => ({
      key: nextKey(),
      ma: t.ma,
      nhan: t.nhan,
      loai: t.loai,
      batBuoc: t.batBuoc,
      donVi: t.donVi ?? '',
      luaChon: (t.luaChon ?? []).join('\n'),
      danhMuc: t.danhMuc ?? '',
      goiY: t.goiY ?? '',
    })),
  };
}

/** Vai trò nội bộ chọn được làm "vai trò được nhập" (tài khoản ngoài không dùng biểu mẫu nội bộ). */
export function roleOptions(): { code: string; label: string }[] {
  return Object.entries(ROLE_LABELS)
    .filter(([code]) => !EXTERNAL_ROLE_CODES.includes(code))
    .map(([code, label]) => ({ code, label }));
}

/** Gợi ý mã trường từ tên: bỏ dấu tiếng Việt, chữ thường, gạch dưới (ví dụ "Khối lượng đổ" → "khoi_luong_do"). */
export function fieldCodeFromLabel(label: string): string {
  const plain = label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const code = /^[a-z]/.test(plain) ? plain : plain ? `t_${plain}` : '';
  return code.slice(0, 40).replace(/_+$/, '');
}

/** Lựa chọn gõ mỗi dòng một mục; bỏ dòng trống. */
export function parseOptions(text: string): string[] {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

/** Đổi chỗ trường thứ `index` lên (-1) hoặc xuống (+1); ra ngoài biên thì giữ nguyên. */
export function moveField<T>(list: readonly T[], index: number, dir: -1 | 1): T[] {
  const j = index + dir;
  if (index < 0 || index >= list.length || j < 0 || j >= list.length) return [...list];
  const out = [...list];
  [out[index], out[j]] = [out[j]!, out[index]!];
  return out;
}

const FORM_CODE = /^[A-Z][A-Z0-9-]{1,19}$/;
const FIELD_CODE = /^[a-z][a-z0-9_]{0,39}$/;

/** Lỗi của bản soạn trước khi gửi (rỗng = gửi được). `isNew`: lập mới thì kiểm cả mã biểu mẫu. */
export function draftProblems(d: FormDraft, isNew: boolean): string[] {
  const errors: string[] = [];
  if (isNew && !FORM_CODE.test(d.ma.trim())) errors.push('Mã biểu mẫu gồm chữ in hoa không dấu, số, gạch ngang, 2–20 ký tự, bắt đầu bằng chữ.');
  if (d.ten.trim() === '') errors.push('Phải ghi tên biểu mẫu.');
  if (d.vaiTroNhap.length === 0) errors.push('Phải chọn ít nhất một vai trò được nhập.');
  if (d.truong.length === 0) errors.push('Biểu mẫu phải có ít nhất một trường.');
  if (d.truong.length > MAX_FIELDS) errors.push(`Biểu mẫu có tối đa ${MAX_FIELDS} trường.`);
  const seen = new Set<string>();
  d.truong.forEach((t, i) => {
    const name = t.nhan.trim() || `thứ ${i + 1}`;
    if (t.nhan.trim() === '') errors.push(`Trường thứ ${i + 1}: phải ghi tên trường.`);
    const ma = t.ma.trim();
    if (!FIELD_CODE.test(ma)) errors.push(`Trường "${name}": mã trường chỉ gồm chữ thường không dấu, số, gạch dưới, bắt đầu bằng chữ, tối đa 40 ký tự.`);
    else if (seen.has(ma)) errors.push(`Mã trường "${ma}" bị trùng.`);
    seen.add(ma);
    if (t.loai === 'CHON') {
      const opts = parseOptions(t.luaChon);
      if (opts.length === 0) errors.push(`Trường "${name}" loại chọn phải có ít nhất một lựa chọn.`);
      if (new Set(opts).size !== opts.length) errors.push(`Trường "${name}" có lựa chọn trùng nhau.`);
      if (opts.length > MAX_OPTIONS) errors.push(`Trường "${name}" có tối đa ${MAX_OPTIONS} lựa chọn.`);
    }
    if (t.loai === 'DANH_MUC' && !t.danhMuc) errors.push(`Trường "${name}" loại danh mục phải chọn danh mục gốc.`);
  });
  return errors;
}

/** Bộ trường gửi máy chủ: chỉ giữ thuộc tính hợp với loại trường (đơn vị chỉ loại số, lựa chọn chỉ loại chọn...). */
export function fieldsPayload(fields: readonly FieldDraft[]): FieldDef[] {
  return fields.map((t) => ({
    ma: t.ma.trim(),
    nhan: t.nhan.trim(),
    loai: t.loai,
    batBuoc: t.batBuoc,
    ...(t.loai === 'SO' && t.donVi.trim() ? { donVi: t.donVi.trim() } : {}),
    ...(t.loai === 'CHON' ? { luaChon: parseOptions(t.luaChon) } : {}),
    ...(t.loai === 'DANH_MUC' ? { danhMuc: t.danhMuc || null } : {}),
    ...(t.goiY.trim() ? { goiY: t.goiY.trim() } : {}),
  }));
}

/** Thân POST /bieu-mau-noi-bo. */
export function createPayload(d: FormDraft) {
  return {
    ma: d.ma.trim(),
    ten: d.ten.trim(),
    loai: d.loai,
    moTa: d.moTa.trim() || null,
    canDuyet: d.canDuyet,
    truong: fieldsPayload(d.truong),
    vaiTroNhap: d.vaiTroNhap,
  };
}

/** Thân PUT /bieu-mau-noi-bo/:id (mã và loại không đổi sau khi lập). */
export function updatePayload(d: FormDraft) {
  return {
    ten: d.ten.trim(),
    moTa: d.moTa.trim() || null,
    dangDung: d.dangDung,
    canDuyet: d.canDuyet,
    truong: fieldsPayload(d.truong),
    vaiTroNhap: d.vaiTroNhap,
  };
}

/** Thân PUT để ngừng dùng / dùng lại: giữ nguyên bộ trường, vai trò (không lập phiên bản mới). */
export function toggleActivePayload(f: InternalFormView) {
  return { ten: f.ten, moTa: f.moTa, dangDung: !f.dangDung, canDuyet: f.canDuyet, truong: f.truong, vaiTroNhap: f.vaiTroNhap };
}

/** Bộ trường hoặc vai trò khác bản đang dùng: lưu sẽ lập phiên bản mới (để báo trước người soạn). */
export function changesDefinition(f: InternalFormView, d: FormDraft): boolean {
  const canon = (x: unknown) => JSON.stringify(x, (_k, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : v));
  const sameFields = canon(f.truong) === canon(fieldsPayload(d.truong));
  const sameRoles = canon([...f.vaiTroNhap].sort()) === canon([...d.vaiTroNhap].sort());
  return !(sameFields && sameRoles);
}
