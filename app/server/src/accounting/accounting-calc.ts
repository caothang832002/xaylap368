// M15-1 (docs/51 mục M15.3, M15.4; FIN-01, INT-01): hàm thuần của hộp thư đi chứng từ kế toán — khóa nghiệp vụ, chọn ánh xạ hiệu lực,
// tìm lỗi thiếu ánh xạ, quyết định cách đồng bộ một chứng từ gốc với hộp thư đi. Không truy cập cơ sở dữ liệu.
//
// Quy ước:
// - Phần mềm KHÔNG hạch toán: chỉ chụp nội dung chứng từ gốc + mã bên kế toán đã ánh xạ để phần mềm kế toán của 368 nhập.
// - Khóa nghiệp vụ = `<loại nguồn>:<mã nguồn>:<số lần thay đổi>` — duy nhất; bên kế toán dùng khóa này để bỏ qua bản trùng.
// - Tiền là chuỗi số nguyên đồng trong nội dung chụp (không qua số thực).
// - Tài khoản kế toán mặc định theo loại chứng từ: kế toán trưởng nhập; phần mềm KHÔNG có giá trị mặc định (phụ thuộc chế độ kế toán 368
//   áp dụng — docs/51 mục 7.2). Chưa nhập thì để trống, không coi là lỗi.

export const SOURCE_TYPES = ['HOA_DON_RA', 'HOA_DON_VAO', 'THU', 'CHI', 'CHI_NCC', 'NHAP_KHO', 'XUAT_KHO', 'KY_THAU_PHU', 'CHI_PHI_GHI_TAY', 'BANG_LUONG'] as const;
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
  BANG_LUONG: 'Bảng lương',
};

export const MAPPING_KINDS = ['DOI_TUONG', 'CONG_TRINH', 'KHOAN_MUC', 'VAT_TU', 'KHO', 'LOAI_CHUNG_TU', 'DON_VI', 'THANH_PHAN_LUONG'] as const;
export type MappingKind = (typeof MAPPING_KINDS)[number];

export const MAPPING_NAMES: Record<MappingKind, string> = {
  DOI_TUONG: 'Đối tượng (đối tác)',
  CONG_TRINH: 'Công trình (dự án)',
  KHOAN_MUC: 'Khoản mục chi phí',
  VAT_TU: 'Vật tư',
  KHO: 'Kho',
  LOAI_CHUNG_TU: 'Loại chứng từ',
  DON_VI: 'Đơn vị (bộ phận)',
  THANH_PHAN_LUONG: 'Thành phần lương',
};

/** Tên dùng trong câu báo lỗi: "Đối tác X chưa có mã đối tượng bên kế toán". */
const MISSING_TEXT: Record<MappingKind, (name: string) => string> = {
  DOI_TUONG: (n) => `Đối tác "${n}" chưa có mã đối tượng bên kế toán.`,
  CONG_TRINH: (n) => `Dự án "${n}" chưa có mã công trình bên kế toán.`,
  KHOAN_MUC: (n) => `Khoản mục "${n}" chưa có mã khoản mục bên kế toán.`,
  VAT_TU: (n) => `Vật tư "${n}" chưa có mã vật tư bên kế toán.`,
  KHO: (n) => `Kho "${n}" chưa có mã kho bên kế toán.`,
  LOAI_CHUNG_TU: (n) => `Loại chứng từ "${n}" chưa có mã loại chứng từ bên kế toán.`,
  DON_VI: (n) => `Đơn vị "${n}" chưa có mã bộ phận bên kế toán.`,
  THANH_PHAN_LUONG: (n) => `Thành phần lương "${n}" chưa có mã khoản lương bên kế toán.`,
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

/** M15-4 (docs/51 mục M15.6, thẻ Lỗi): mã còn thiếu ứng với một câu lỗi của chứng từ (để bấm "sửa ánh xạ" ngay); không thấy thì null. */
export function missingRefOf(content: Pick<VoucherContent, 'loai' | 'canAnhXa'> | null | undefined, error: string): MappingRef | null {
  if (!content || !Array.isArray(content.canAnhXa) || !(SOURCE_TYPES as readonly string[]).includes(content.loai)) return null;
  return requiredRefs(content).find((ref) => MISSING_TEXT[ref.loai]?.(ref.ten) === error) ?? null;
}

/**
 * M15-4 (docs/51 mục M15.6): trạng thái kế toán hiện ở trang chứng từ gốc — bản ghi đang hiệu lực (chờ xuất, lỗi, đã xuất, đã hạch toán),
 * không có thì bản ghi có số lần thay đổi lớn nhất (cần hủy, đã hủy). Chưa có bản ghi nào thì null (chứng từ chưa đủ điều kiện xuất).
 */
export function currentOutboxRecord<T extends { status: string; revision: number }>(records: readonly T[]): T | null {
  const sorted = [...records].sort((a, b) => b.revision - a.revision);
  return sorted.find((r) => (ACTIVE_STATUSES as readonly string[]).includes(r.status)) ?? sorted[0] ?? null;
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

// ---------------------------------------------------------------- M15-2: xuất tệp, nhập kết quả hạch toán (hàm thuần)

/** Bản ghi hộp thư đi cần để dựng dòng xuất (đúng các cột của bảng). */
export interface OutboxForExport {
  businessKey: string;
  sourceType: string;
  revision: number;
  voucherDate: Date;
  voucherNo: string;
  content: unknown;
  mapped: unknown;
  accountingRef: string | null;
}

const asText = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const asMoney = (v: unknown): bigint | null => (typeof v === 'string' && /^-?\d+$/.test(v) ? BigInt(v) : null);

/**
 * Một dòng của trang chứng từ: số tiền là tổng phải ghi của chứng từ — `tong` (hóa đơn, kỳ thầu phụ), `soTien` (thu chi, chi trả nhà
 * cung cấp, chi phí ghi tay), `tongGiaTri` (phiếu kho). Mã đối tượng, công trình, loại chứng từ lấy từ ánh xạ đã chụp lúc sinh chứng
 * từ (chứng từ đã xuất giữ mã đã gửi); các mã còn lại (vật tư, kho, khoản mục) gom vào cột "Mã khác".
 */
export function voucherExportRow(r: OutboxForExport, projectCode: string | null) {
  const c = (r.content ?? {}) as Record<string, unknown>;
  const m = ((r.mapped ?? {}) as { ma?: Record<string, { ma: string; ten: string | null }>; taiKhoan?: AccountDefaults | null });
  const ma = m.ma ?? {};
  const type = r.sourceType as SourceType;
  const idOf = (v: unknown) => (v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string' ? (v as { id: string }).id : null);
  const partnerId = idOf(c.doiTuong);
  const projectId = idOf(c.congTrinh);
  const partnerKey = partnerId ? mappingKey('DOI_TUONG', partnerId) : null;
  const projectKey = projectId ? mappingKey('CONG_TRINH', projectId) : null;
  const typeKey = mappingKey('LOAI_CHUNG_TU', type);
  const others = Object.entries(ma)
    .filter(([k]) => k !== partnerKey && k !== projectKey && k !== typeKey)
    .map(([k, v]) => `${MAPPING_NAMES[k.split(':')[0] as MappingKind] ?? k.split(':')[0]}: ${v.ma}`);
  const total = asMoney(c.tong) ?? asMoney(c.soTien) ?? asMoney(c.tongGiaTri) ?? 0n;
  return {
    khoaNghiepVu: r.businessKey,
    loai: type,
    tenLoai: SOURCE_NAMES[type] ?? type,
    lanThayDoi: r.revision,
    ngay: r.voucherDate.toISOString().slice(0, 10),
    so: r.voucherNo,
    dienGiai: asText(c.dienGiai) ?? '',
    duAn: projectCode,
    maLoaiChungTu: ma[typeKey]?.ma ?? null,
    maDoiTuong: partnerKey ? (ma[partnerKey]?.ma ?? null) : null,
    tenDoiTuong: c.doiTuong && typeof c.doiTuong === 'object' ? asText((c.doiTuong as { ten?: unknown }).ten) : null,
    maCongTrinh: projectKey ? (ma[projectKey]?.ma ?? null) : null,
    maKhac: others.length ? [...new Set(others)].join('; ') : null,
    truocThue: asMoney(c.truocThue) ?? asMoney(c.giaTriKy),
    thue: asMoney(c.thue),
    soTien: total,
    taiKhoanNo: m.taiKhoan?.no ?? null,
    taiKhoanCo: m.taiKhoan?.co ?? null,
    taiKhoanThue: m.taiKhoan?.thue ?? null,
    maHachToan: r.accountingRef,
  };
}

/** Dòng vật tư của chứng từ có dòng (phiếu kho, hóa đơn nhà cung cấp), kèm mã vật tư bên kế toán nếu đã ánh xạ. */
export function voucherExportLines(r: OutboxForExport) {
  const c = (r.content ?? {}) as { dong?: unknown };
  const ma = ((r.mapped ?? {}) as { ma?: Record<string, { ma: string }> }).ma ?? {};
  if (!Array.isArray(c.dong)) return [];
  return c.dong.map((raw, i) => {
    const l = (raw ?? {}) as Record<string, unknown>;
    const materialId = asText(l.vatTuId);
    return {
      khoaNghiepVu: r.businessKey,
      stt: i + 1,
      maVatTu: materialId ? (ma[mappingKey('VAT_TU', materialId)]?.ma ?? null) : null,
      tenVatTu: asText(l.tenVatTu),
      donVi: asText(l.donVi),
      soLuong: asText(l.soLuong) ?? '',
      giaTri: asMoney(l.giaTri) ?? asMoney(l.thanhTien),
    };
  });
}

export type ResultAction =
  | { kind: 'GHI'; id: string; ref: string; toPosted: boolean }
  | { kind: 'TRUNG'; id: string }
  | { kind: 'CHENH_MA'; id: string; current: string; imported: string }
  | { kind: 'LOI'; message: string };

/**
 * Quyết định cho một dòng kết quả nhập về (M15.4 "chống trùng"):
 * - khóa không có trong hộp thư đi (hoặc ngoài phạm vi người nhập) → lỗi;
 * - chứng từ chưa xuất (chờ xuất, lỗi ánh xạ) → lỗi: phải xuất trước mới có kết quả hạch toán;
 * - chưa có mã → ghi mã; đang `DA_XUAT` thì chuyển `DA_HACH_TOAN` (chứng từ cần hủy, đã hủy chỉ ghi mã, giữ trạng thái);
 * - đã có đúng mã đó → trùng, bỏ qua (nhập lại, phát lại không sinh gì thêm);
 * - đã có mã KHÁC → không ghi đè, đưa vào danh sách chênh mã.
 */
export function planResultRow(record: { id: string; status: string; accountingRef: string | null } | null, key: string, ref: string): ResultAction {
  if (!record) return { kind: 'LOI', message: `Khóa ${key} không có trong hộp thư đi (hoặc bạn không có quyền với dự án của chứng từ).` };
  if (record.status === 'CHO_XUAT' || record.status === 'LOI') return { kind: 'LOI', message: `Chứng từ ${key} chưa được xuất nên chưa nhận kết quả hạch toán.` };
  if (record.accountingRef === null) return { kind: 'GHI', id: record.id, ref, toPosted: record.status === 'DA_XUAT' };
  if (record.accountingRef === ref) return { kind: 'TRUNG', id: record.id };
  return { kind: 'CHENH_MA', id: record.id, current: record.accountingRef, imported: ref };
}

/** Kết quả một lần giao tiếp: không lỗi → THANH_CONG; có dòng lỗi nhưng vẫn ghi được phần còn lại → CO_LOI; không đọc được tệp → LOI. */
export function exchangeOutcome(readErrors: number, rowErrors: number): 'THANH_CONG' | 'CO_LOI' | 'LOI' {
  if (readErrors > 0) return 'LOI';
  return rowErrors > 0 ? 'CO_LOI' : 'THANH_CONG';
}
