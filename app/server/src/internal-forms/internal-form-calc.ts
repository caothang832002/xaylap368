// SX-7 (docs/73): trình tạo biểu mẫu và sổ theo dõi nội bộ của 368 không cần lập trình — hàm thuần (không truy cập cơ sở dữ liệu).
// - Định nghĩa biểu mẫu là CẤU HÌNH của 368 (CLAUDE.md: biểu mẫu riêng của 368 không viết cứng). Biểu mẫu pháp định vẫn theo docs/10,
//   không dựng bằng trình này và không cho tự sửa.
// - Mỗi lần đổi danh sách trường hoặc vai trò nhập là một PHIÊN BẢN mới; bản ghi đã lập giữ phiên bản lúc lập (không đổi nghĩa lùi).
// - Trường: VAN_BAN, SO (khối lượng 4 chữ số lẻ, lưu chuỗi, không dùng số thực), NGAY (YYYY-MM-DD), CO_KHONG, CHON (một trong danh sách),
//   DANH_MUC (trỏ danh mục gốc có sẵn: hạng mục WBS của dự án, tổ đội, đối tác) — kiểm tồn tại ở máy chủ, không cho gõ tên tự do.
// - Không có trường tiền: biểu mẫu nội bộ không thay chứng từ tiền (thanh toán, tạm ứng... có phân hệ riêng).
import { z } from 'zod';
import { ROLE_PERMISSIONS } from '../access/permissions.js';
import type { Role } from '../generated/prisma/enums.js';
import { formatQuantity, parseQuantity } from '../money/money.js';

export const FIELD_KINDS = ['VAN_BAN', 'SO', 'NGAY', 'CO_KHONG', 'CHON', 'DANH_MUC'] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

/** Danh mục gốc dùng lại được. HANG_MUC theo dự án của bản ghi; TO_DOI, DOI_TAC dùng chung toàn công ty. */
export const CATALOGS = ['HANG_MUC', 'TO_DOI', 'DOI_TAC'] as const;
export type Catalog = (typeof CATALOGS)[number];

export const FORM_KINDS = ['BIEU_MAU', 'SO_THEO_DOI'] as const;

export const MAX_FIELDS = 60;
export const MAX_OPTIONS = 100;
export const MAX_TEXT = 4000;

const ALL_ROLES = Object.keys(ROLE_PERMISSIONS) as Role[];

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

export const FieldDefInput = z
  .object({
    ma: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{0,39}$/, 'Mã trường chỉ gồm chữ thường không dấu, số, gạch dưới, bắt đầu bằng chữ, tối đa 40 ký tự.'),
    nhan: z.string().trim().min(1, 'Phải ghi tên trường.').max(200),
    loai: z.enum(FIELD_KINDS),
    batBuoc: z.boolean().default(false),
    donVi: z.string().trim().max(50).nullable().optional(),
    luaChon: z.array(z.string().trim().min(1).max(200)).max(MAX_OPTIONS).optional(),
    danhMuc: z.enum(CATALOGS).nullable().optional(),
    goiY: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const VersionInput = z
  .object({
    truong: z.array(FieldDefInput).min(1, 'Biểu mẫu phải có ít nhất một trường.').max(MAX_FIELDS),
    vaiTroNhap: z.array(z.string()).min(1, 'Phải chọn ít nhất một vai trò được nhập.').max(ALL_ROLES.length),
  })
  .strict();

/** Lỗi cấu trúc của bộ trường (trùng mã, CHON thiếu lựa chọn, DANH_MUC thiếu danh mục, vai trò lạ). Rỗng = hợp lệ. */
export function definitionErrors(fields: FieldDef[], roles: string[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const f of fields) {
    if (seen.has(f.ma)) errors.push(`Mã trường "${f.ma}" bị trùng.`);
    seen.add(f.ma);
    if (f.loai === 'CHON') {
      const opts = f.luaChon ?? [];
      if (opts.length === 0) errors.push(`Trường "${f.nhan}" loại chọn phải có ít nhất một lựa chọn.`);
      if (new Set(opts).size !== opts.length) errors.push(`Trường "${f.nhan}" có lựa chọn trùng nhau.`);
    } else if (f.luaChon && f.luaChon.length > 0) {
      errors.push(`Trường "${f.nhan}" không phải loại chọn nên không có danh sách lựa chọn.`);
    }
    if (f.loai === 'DANH_MUC' && !f.danhMuc) errors.push(`Trường "${f.nhan}" loại danh mục phải chọn danh mục gốc.`);
    if (f.loai !== 'DANH_MUC' && f.danhMuc) errors.push(`Trường "${f.nhan}" không phải loại danh mục.`);
    if (f.donVi && f.loai !== 'SO') errors.push(`Trường "${f.nhan}" chỉ loại số mới có đơn vị.`);
  }
  for (const r of roles) if (!(ALL_ROLES as string[]).includes(r)) errors.push(`Vai trò "${r}" không có trong phần mềm.`);
  if (new Set(roles).size !== roles.length) errors.push('Vai trò được nhập bị trùng.');
  return errors;
}

/** Chuẩn hóa định nghĩa trường để lưu (bỏ thuộc tính không dùng theo loại). */
export function normalizeFields(fields: FieldDef[]): FieldDef[] {
  return fields.map((f) => ({
    ma: f.ma,
    nhan: f.nhan,
    loai: f.loai,
    batBuoc: f.batBuoc,
    ...(f.loai === 'SO' && f.donVi ? { donVi: f.donVi } : {}),
    ...(f.loai === 'CHON' ? { luaChon: f.luaChon ?? [] } : {}),
    ...(f.loai === 'DANH_MUC' ? { danhMuc: f.danhMuc ?? null } : {}),
    ...(f.goiY ? { goiY: f.goiY } : {}),
  }));
}

/** Chuỗi so sánh không phụ thuộc thứ tự khóa (cột JSONB của PostgreSQL tự sắp lại khóa khi lưu). */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Hai bộ trường/vai trò giống nhau (không cần lập phiên bản mới). Thứ tự trường có nghĩa; thứ tự vai trò không. */
export function sameDefinition(a: { truong: unknown; vaiTroNhap: unknown }, b: { truong: unknown; vaiTroNhap: unknown }): boolean {
  return canonical(a.truong) === canonical(b.truong) && canonical([...(a.vaiTroNhap as string[])].sort()) === canonical([...(b.vaiTroNhap as string[])].sort());
}

export type StoredValue = string | boolean | null;

/** Một tham chiếu danh mục cần máy chủ kiểm tồn tại. */
export interface CatalogRef {
  ma: string;
  danhMuc: Catalog;
  id: string;
}

export interface ValueCheck {
  values: Record<string, StoredValue>;
  errors: string[];
  refs: CatalogRef[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const isEmpty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/**
 * Kiểm và chuẩn hóa giá trị nhập theo bộ trường của phiên bản. Trường lạ bị báo lỗi (không âm thầm bỏ).
 * SO: chuỗi hoặc số nguyên/thập phân → chuỗi 4 chữ số lẻ ("12.5000"), làm tròn nửa lên như khối lượng (money.ts), cho số âm.
 */
export function checkValues(fields: FieldDef[], input: Record<string, unknown>): ValueCheck {
  const errors: string[] = [];
  const values: Record<string, StoredValue> = {};
  const refs: CatalogRef[] = [];
  const known = new Set(fields.map((f) => f.ma));
  for (const key of Object.keys(input)) if (!known.has(key)) errors.push(`Trường "${key}" không có trong biểu mẫu.`);
  for (const f of fields) {
    const raw = input[f.ma];
    if (isEmpty(raw) || (f.loai === 'CO_KHONG' && raw === undefined)) {
      if (f.batBuoc) errors.push(`Phải nhập "${f.nhan}".`);
      values[f.ma] = null;
      continue;
    }
    switch (f.loai) {
      case 'VAN_BAN': {
        const s = String(raw).trim();
        if (s.length > MAX_TEXT) errors.push(`"${f.nhan}" dài quá ${MAX_TEXT} ký tự.`);
        values[f.ma] = s;
        break;
      }
      case 'SO': {
        const q = typeof raw === 'number' || typeof raw === 'string' ? parseQuantity(String(raw)) : null;
        if (q === null) errors.push(`"${f.nhan}" phải là số.`);
        values[f.ma] = q === null ? null : formatQuantity(q);
        break;
      }
      case 'NGAY': {
        const s = String(raw).trim();
        const d = new Date(`${s}T00:00:00.000Z`);
        const ok = DATE.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
        if (!ok) errors.push(`"${f.nhan}" phải là ngày dạng YYYY-MM-DD.`);
        values[f.ma] = ok ? s : null;
        break;
      }
      case 'CO_KHONG': {
        if (typeof raw !== 'boolean') errors.push(`"${f.nhan}" chỉ nhận có hoặc không.`);
        values[f.ma] = typeof raw === 'boolean' ? raw : null;
        break;
      }
      case 'CHON': {
        const s = String(raw).trim();
        if (!(f.luaChon ?? []).includes(s)) errors.push(`"${f.nhan}" phải là một trong các lựa chọn của biểu mẫu.`);
        values[f.ma] = (f.luaChon ?? []).includes(s) ? s : null;
        break;
      }
      case 'DANH_MUC': {
        const s = String(raw).trim();
        if (!UUID.test(s) || !f.danhMuc) {
          errors.push(`"${f.nhan}" phải chọn từ danh mục.`);
          values[f.ma] = null;
        } else {
          values[f.ma] = s.toLowerCase();
          refs.push({ ma: f.ma, danhMuc: f.danhMuc, id: s.toLowerCase() });
        }
        break;
      }
    }
  }
  return { values, errors, refs };
}

/** Người dùng giữ một trong các vai trò được nhập, ở dự án này hoặc toàn công ty. Tài khoản ngoài không nhập. */
export function canEnter(roles: { role: Role; projectId: string | null }[], allowed: string[], projectId: string, external?: boolean): boolean {
  if (external) return false;
  return roles.some((r) => (r.role === 'QUAN_TRI' || allowed.includes(r.role)) && (r.projectId === null || r.projectId === projectId));
}

/** Số bản ghi theo mã biểu mẫu: <MÃ>-0001. */
export function entryNumberOf(formCode: string, seq: number): string {
  return `${formCode}-${String(seq).padStart(4, '0')}`;
}

// ---------------------------------------------------------------- SX-7d: xuất Excel sổ theo dõi

export const ENTRY_STATUS_LABELS: Record<string, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', HUY: 'Đã hủy' };

/**
 * Cột trường của bảng xuất: trường của phiên bản hiện hành trước (đúng thứ tự), sau đó các trường chỉ có ở phiên bản cũ mà bản ghi
 * còn dùng (theo thứ tự xuất hiện). Gộp theo mã trường; tên cột lấy theo phiên bản mới nhất có trường đó.
 */
export function exportFields(current: FieldDef[], older: FieldDef[][]): FieldDef[] {
  const out: FieldDef[] = [...current];
  const seen = new Set(current.map((f) => f.ma));
  for (const fields of older) {
    for (const f of fields) {
      if (seen.has(f.ma)) continue;
      seen.add(f.ma);
      out.push(f);
    }
  }
  return out;
}

/**
 * Chữ của một ô khi xuất: số giữ nguyên chuỗi 4 chữ số lẻ (không đổi sang số thực), có/không thành chữ, danh mục thành tên.
 * Trường không có ở phiên bản của bản ghi thì để trống.
 */
export function exportCell(field: FieldDef | undefined, value: StoredValue | undefined, catalogName: string | null | undefined): string {
  if (!field || value === null || value === undefined) return '';
  if (field.loai === 'CO_KHONG') return value === true ? 'Có' : 'Không';
  if (field.loai === 'DANH_MUC') return catalogName ?? '(mục đã xóa khỏi danh mục)';
  if (field.loai === 'NGAY' && typeof value === 'string' && DATE.test(value)) return value.split('-').reverse().join('/');
  return String(value);
}

/** Ngày giờ theo giờ Việt Nam (UTC+7) dạng dd/mm/yyyy hh:mm, để ghi vào tệp xuất. */
export function vnDateTimeText(at: Date): string {
  const s = new Date(at.getTime() + 7 * 3600_000).toISOString();
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}`;
}

/** Tên tệp xuất: chỉ chữ không dấu, số, gạch ngang. */
export function exportFileName(projectCode: string, formCode: string): string {
  const safe = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return `so-noi-bo-${safe(projectCode) || 'du-an'}-${safe(formCode) || 'bieu-mau'}.xlsx`;
}
