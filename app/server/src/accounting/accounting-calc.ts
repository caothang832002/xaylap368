// M15-1 (docs/51 mục M15.3, M15.4; FIN-01, INT-01): hàm thuần của hộp thư đi chứng từ kế toán — khóa nghiệp vụ, chọn ánh xạ hiệu lực,
// tìm lỗi thiếu ánh xạ, quyết định cách đồng bộ một chứng từ gốc với hộp thư đi. Không truy cập cơ sở dữ liệu.
//
// Quy ước:
// - Phần mềm KHÔNG hạch toán: chỉ chụp nội dung chứng từ gốc + mã bên kế toán đã ánh xạ để phần mềm kế toán của 368 nhập.
// - Khóa nghiệp vụ = `<loại nguồn>:<mã nguồn>:<số lần thay đổi>` — duy nhất; bên kế toán dùng khóa này để bỏ qua bản trùng.
// - Tiền là chuỗi số nguyên đồng trong nội dung chụp (không qua số thực).
// - Tài khoản kế toán mặc định theo loại chứng từ: kế toán trưởng nhập; phần mềm KHÔNG có giá trị mặc định (phụ thuộc chế độ kế toán 368
//   áp dụng — docs/51 mục 7.2). Chưa nhập thì để trống, không coi là lỗi.

export const SOURCE_TYPES = ['HOA_DON_RA', 'HOA_DON_VAO', 'THU', 'CHI', 'CHI_NCC', 'NHAP_KHO', 'XUAT_KHO', 'KY_THAU_PHU', 'CHI_PHI_GHI_TAY'] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const SOURCE_NAMES: Record<SourceType, string> = {
  HOA_DON_RA: 'Hóa đơn bán ra',
  HOA_DON_VAO: 'Hóa đơn mua vào (nhà cung cấp)',
  THU: 'Phiếu thu',
  CHI: 'Phiếu chi',
  CHI_NCC: 'Chi trả nhà cung cấp',
  NHAP_KHO: 'Phiếu nhập kho',
  XUAT_KHO: 'Phiếu xuất kho',
  KY_THAU_PHU: 'Kỳ thanh toán thầu phụ',
  CHI_PHI_GHI_TAY: 'Chi phí ghi tay',
};

export const MAPPING_KINDS = ['DOI_TUONG', 'CONG_TRINH', 'KHOAN_MUC', 'VAT_TU', 'KHO', 'LOAI_CHUNG_TU'] as const;
export type MappingKind = (typeof MAPPING_KINDS)[number];

export const MAPPING_NAMES: Record<MappingKind, string> = {
  DOI_TUONG: 'Đối tượng (đối tác)',
  CONG_TRINH: 'Công trình (dự án)',
  KHOAN_MUC: 'Khoản mục chi phí',
  VAT_TU: 'Vật tư',
  KHO: 'Kho',
  LOAI_CHUNG_TU: 'Loại chứng từ',
};

/** Tên dùng trong câu báo lỗi: "Đối tác X chưa có mã đối tượng bên kế toán". */
const MISSING_TEXT: Record<MappingKind, (name: string) => string> = {
  DOI_TUONG: (n) => `Đối tác "${n}" chưa có mã đối tượng bên kế toán.`,
  CONG_TRINH: (n) => `Dự án "${n}" chưa có mã công trình bên kế toán.`,
  KHOAN_MUC: (n) => `Khoản mục "${n}" chưa có mã khoản mục bên kế toán.`,
  VAT_TU: (n) => `Vật tư "${n}" chưa có mã vật tư bên kế toán.`,
  KHO: (n) => `Kho "${n}" chưa có mã kho bên kế toán.`,
  LOAI_CHUNG_TU: (n) => `Loại chứng từ "${n}" chưa có mã loại chứng từ bên kế toán.`,
};

export const ACTIVE_STATUSES = ['CHO_XUAT', 'LOI', 'DA_XUAT', 'DA_HACH_TOAN'] as const;
export const EXPORTED_STATUSES = ['DA_XUAT', 'DA_HACH_TOAN'] as const;
export type OutboxStatus = 'CHO_XUAT' | 'LOI' | 'DA_XUAT' | 'DA_HACH_TOAN' | 'CAN_HUY' | 'DA_HUY';

/** Một mã nội bộ cần ánh xạ (kèm tên để báo lỗi dễ hiểu). */
export interface MappingRef {
  loai: MappingKind;
  maNoiBo: string;
  ten: string;
}

/** Nội dung chụp của một chứng từ xuất (phần chung; mỗi loại nguồn thêm trường riêng). */
export interface VoucherContent {
  loai: SourceType;
  ngay: string;
  so: string;
  dienGiai: string;
  /** Các mã nội bộ cần ánh xạ (không gồm loại chứng từ — luôn thêm theo `loai`). */
  canAnhXa: MappingRef[];
  [field: string]: unknown;
}

export interface MappingRow {
  kind: MappingKind;
  internalId: string;
  externalCode: string;
  externalName: string | null;
  effectiveFrom: Date;
}

export interface AccountDefaults {
  no: string | null;
  co: string | null;
  thue: string | null;
}

export function businessKey(type: SourceType, sourceId: string, revision: number): string {
  return `${type}:${sourceId}:${revision}`;
}

/** Khóa tra một ánh xạ trong `mapped.ma`: `<loại>:<mã nội bộ>`. */
export const mappingKey = (kind: MappingKind, internalId: string) => `${kind}:${internalId}`;

/** Dòng ánh xạ hiệu lực muộn nhất có ngày ≤ ngày chứng từ (cùng cách chọn phiên bản hiệu lực như M1). */
export function effectiveMapping(rows: readonly MappingRow[], kind: MappingKind, internalId: string, at: Date): MappingRow | null {
  let best: MappingRow | null = null;
  for (const r of rows) {
    if (r.kind !== kind || r.internalId !== internalId || r.effectiveFrom.getTime() > at.getTime()) continue;
    if (!best || r.effectiveFrom.getTime() > best.effectiveFrom.getTime()) best = r;
  }
  return best;
}

/** Mọi mã cần ánh xạ của một chứng từ: các mã của nội dung + loại chứng từ; bỏ trùng, giữ thứ tự. */
export function requiredRefs(content: Pick<VoucherContent, 'loai' | 'canAnhXa'>): MappingRef[] {
  const all: MappingRef[] = [...content.canAnhXa, { loai: 'LOAI_CHUNG_TU', maNoiBo: content.loai, ten: SOURCE_NAMES[content.loai] }];
  const seen = new Set<string>();
  return all.filter((r) => {
    const k = mappingKey(r.loai, r.maNoiBo);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export interface ResolvedMapping {
  /** `<loại>:<mã nội bộ>` → mã, tên bên kế toán. */
  ma: Record<string, { ma: string; ten: string | null }>;
  taiKhoan: AccountDefaults | null;
}

/** Tra ánh xạ cho chứng từ tại ngày chứng từ; thiếu mã nào thì một dòng lỗi tiếng Việt. */
export function resolveMappings(content: Pick<VoucherContent, 'loai' | 'canAnhXa' | 'ngay'>, rows: readonly MappingRow[], accounts: Partial<Record<SourceType, AccountDefaults>>): { mapped: ResolvedMapping; errors: string[] } {
  const at = new Date(`${content.ngay}T00:00:00.000Z`);
  const ma: ResolvedMapping['ma'] = {};
  const errors: string[] = [];
  for (const ref of requiredRefs(content)) {
    const row = effectiveMapping(rows, ref.loai, ref.maNoiBo, at);
    if (row) ma[mappingKey(ref.loai, ref.maNoiBo)] = { ma: row.externalCode, ten: row.externalName };
    else errors.push(MISSING_TEXT[ref.loai](ref.ten));
  }
  return { mapped: { ma, taiKhoan: accounts[content.loai] ?? null }, errors };
}

/** So nội dung hai lần chụp (không tính thứ tự khóa của đối tượng). */
export function sameContent(a: unknown, b: unknown): boolean {
  return stableJson(a) === stableJson(b);
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

export interface ActiveRecord {
  id: string;
  status: OutboxStatus;
  revision: number;
  content: unknown;
}

export type SyncPlan =
  | { kind: 'NONE' }
  | { kind: 'CREATE'; revision: number }
  /** Chưa xuất: thay nội dung tại chỗ (cùng khóa nghiệp vụ). */
  | { kind: 'UPDATE'; id: string }
  /** Đã xuất mà chứng từ gốc đổi: bản cũ CAN_HUY, sinh bản mới số lần thay đổi + 1. */
  | { kind: 'REPLACE'; cancelId: string; revision: number }
  /** Chứng từ gốc hết đủ điều kiện (hủy, hủy chốt…): đã xuất → CAN_HUY (kế toán hủy bên mình); chưa xuất → DA_HUY. */
  | { kind: 'CANCEL'; id: string; status: 'CAN_HUY' | 'DA_HUY' };

/**
 * Cách đồng bộ hộp thư đi với trạng thái hiện tại của chứng từ gốc.
 * `expected` = nội dung lẽ ra phải xuất (null nếu chứng từ chưa đủ điều kiện hoặc đã hủy); `active` = bản ghi còn hiệu lực
 * (CHO_XUAT, LOI, DA_XUAT, DA_HACH_TOAN); `maxRevision` = số lần thay đổi lớn nhất đã dùng (0 nếu chưa có).
 */
export function planSync(active: ActiveRecord | null, maxRevision: number, expected: VoucherContent | null): SyncPlan {
  const exported = active !== null && (EXPORTED_STATUSES as readonly string[]).includes(active.status);
  if (!expected) return active ? { kind: 'CANCEL', id: active.id, status: exported ? 'CAN_HUY' : 'DA_HUY' } : { kind: 'NONE' };
  if (!active) return { kind: 'CREATE', revision: maxRevision + 1 };
  if (sameContent(active.content, expected)) return { kind: 'NONE' };
  return exported ? { kind: 'REPLACE', cancelId: active.id, revision: maxRevision + 1 } : { kind: 'UPDATE', id: active.id };
}

/** Đọc tài khoản mặc định theo loại chứng từ từ cấu hình (AppSetting `keToanTaiKhoan`); giá trị lạ bỏ qua. */
export function accountDefaultsOf(value: unknown): Partial<Record<SourceType, AccountDefaults>> {
  const out: Partial<Record<SourceType, AccountDefaults>> = {};
  if (!value || typeof value !== 'object') return out;
  for (const type of SOURCE_TYPES) {
    const v = (value as Record<string, unknown>)[type];
    if (!v || typeof v !== 'object') continue;
    const pick = (k: string) => {
      const x = (v as Record<string, unknown>)[k];
      return typeof x === 'string' && x.trim() ? x.trim() : null;
    };
    const row = { no: pick('no'), co: pick('co'), thue: pick('thue') };
    if (row.no || row.co || row.thue) out[type] = row;
  }
  return out;
}

export const ACCOUNT_SETTING_KEY = 'keToanTaiKhoan';
