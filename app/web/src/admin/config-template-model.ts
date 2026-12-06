// M32-6 (docs/67 mục 3.3, 3.3.1, 4.3, 6.6, 6.7, 6.8; mục 11 trả lời của 368 ngày 04/12/2026): hàm thuần cho màn hình Cấu hình mẫu,
// Mã công trình và cảnh báo mã ở form dự án. Giao diện chỉ hiển thị và gửi yêu cầu; máy chủ (config-templates.controller.ts,
// project-code.ts) mới là nơi quyết định nạp gì, ghi đè gì, mã có theo quy ước không.
import type { Tone } from '../components/ui';

/** Việc sẽ làm (xem trước) — trùng mã máy chủ `PlanAction`. */
export type PlanAction = 'TAO' | 'GHI' | 'GHI_DE' | 'BO_QUA_DA_CO' | 'CAN_GHI_DE' | 'CHUA_HO_TRO' | 'LOI';
/** Kết quả đã nạp (nhật ký) — DA_TAO, GHI_DE, BO_QUA_DA_CO, LOI. */
export type LoadResult = 'DA_TAO' | 'GHI_DE' | 'BO_QUA_DA_CO' | 'LOI';

export interface TemplatePartView {
  ma: string;
  ten: string;
}

export interface TemplateView {
  ma: string;
  ten: string;
  phienBan: string | number;
  nguon: string;
  ghiChu?: string | null;
  phan: TemplatePartView[];
  napLanCuoi: string | null;
  loiNhac: string;
}

export interface PlanItem {
  phan: string;
  ma: string;
  ten: string;
  viec: PlanAction;
  lyDo: string | null;
  cu?: unknown;
  moi?: unknown;
}

export interface PreviewView {
  mau: { ma: string; ten: string; phienBan: string | number; nguon: string };
  phan: string[];
  ghiDe: boolean;
  canhBao: string | null;
  viec: PlanItem[];
}

export interface ResultItem {
  phan: string;
  ma: string;
  ten: string;
  ketQua: LoadResult;
  lyDo: string | null;
}

export interface LoadView {
  id: string;
  napLuc: string;
  canhBao: string | null;
  phan: string[];
  ketQua: ResultItem[];
  bangHanMucNhap: string[];
  loiNhac: string;
}

export interface HistoryRow {
  id: string;
  mau: string;
  phienBanMau: string | number;
  nguoiNap: { id: string; hoTen: string | null };
  napLuc: string;
  phan: string[];
  ghiDe: boolean;
  ketQua: ResultItem[];
  bangHanMucNhap: string[];
}

export const ACTION_LABELS: Record<PlanAction, string> = {
  TAO: 'Tạo mới',
  GHI: 'Sẽ ghi',
  GHI_DE: 'Sẽ ghi đè',
  BO_QUA_DA_CO: 'Đã có, bỏ qua',
  CAN_GHI_DE: 'Đang có giá trị khác',
  CHUA_HO_TRO: 'Chưa hỗ trợ',
  LOI: 'Lỗi',
};

export const ACTION_TONES: Record<PlanAction, Tone> = {
  TAO: 'dat',
  GHI: 'dat',
  GHI_DE: 'cho',
  BO_QUA_DA_CO: 'nhap',
  CAN_GHI_DE: 'cho',
  CHUA_HO_TRO: 'nhap',
  LOI: 'loi',
};

export const RESULT_LABELS: Record<LoadResult, string> = { DA_TAO: 'Đã tạo', GHI_DE: 'Đã ghi đè', BO_QUA_DA_CO: 'Bỏ qua (đã có)', LOI: 'Lỗi' };
export const RESULT_TONES: Record<LoadResult, Tone> = { DA_TAO: 'dat', GHI_DE: 'cho', BO_QUA_DA_CO: 'nhap', LOI: 'loi' };

/** Nhóm việc theo phần, giữ đúng thứ tự phần của mẫu (phần không có việc nào không hiện). */
export function groupByPart<T extends { phan: string }>(items: readonly T[], parts: readonly TemplatePartView[]): { phan: TemplatePartView; items: T[] }[] {
  const known = parts.map((p) => ({ phan: p, items: items.filter((i) => i.phan === p.ma) }));
  const extra = [...new Set(items.map((i) => i.phan).filter((code) => !parts.some((p) => p.ma === code)))].map((code) => ({ phan: { ma: code, ten: code }, items: items.filter((i) => i.phan === code) }));
  return [...known, ...extra].filter((g) => g.items.length > 0);
}

/** Đếm việc để hiện tóm tắt "x tạo mới, y bỏ qua…". */
export function countActions(items: readonly PlanItem[]): { tao: number; boQua: number; canGhiDe: number; loi: number } {
  return {
    tao: items.filter((i) => i.viec === 'TAO' || i.viec === 'GHI' || i.viec === 'GHI_DE').length,
    boQua: items.filter((i) => i.viec === 'BO_QUA_DA_CO' || i.viec === 'CHUA_HO_TRO').length,
    canGhiDe: items.filter((i) => i.viec === 'CAN_GHI_DE').length,
    loi: items.filter((i) => i.viec === 'LOI').length,
  };
}

export function summaryText(items: readonly PlanItem[]): string {
  const c = countActions(items);
  const parts = [`${c.tao} mục sẽ tạo hoặc ghi`, `${c.boQua} mục bỏ qua`];
  if (c.canGhiDe) parts.push(`${c.canGhiDe} cấu hình đang có giá trị khác (chọn ghi đè nếu muốn thay)`);
  if (c.loi) parts.push(`${c.loi} mục lỗi (sẽ không nạp)`);
  return `${parts.join(', ')}.`;
}

/** Giá trị cấu hình cũ → mới hiển thị gọn một dòng. */
export function valueText(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value || '(trống)';
  if (Array.isArray(value)) return value.length ? value.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(', ') : '(trống)';
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if ('mauRegex' in v || 'moTa' in v) return [v.moTa || v.mauRegex || '(không có mẫu)', v.viDu ? `ví dụ ${v.viDu}` : '', v.batBuoc ? 'bắt buộc' : 'chỉ cảnh báo'].filter(Boolean).join(' · ');
    if ('phienBan' in v && 'bac' in v) return `Phiên bản ${String(v.phienBan)}, ${Array.isArray(v.bac) ? v.bac.length : 0} bậc, trạng thái nháp`;
    return JSON.stringify(value);
  }
  return String(value);
}

/** Chọn phần: bật/tắt một phần; luôn giữ thứ tự của mẫu. */
export function togglePart(selected: readonly string[], code: string, all: readonly TemplatePartView[]): string[] {
  const next = selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code];
  return all.map((p) => p.ma).filter((c) => next.includes(c));
}

// ---------------------------------------------------------------- Quy ước mã công trình (docs/67 mục 3.3.1, 4.3 điểm 5)

export interface ProjectCodeConvention {
  batBuoc: boolean;
  mauRegex: string | null;
  moTa: string;
  viDu: string;
}

export interface ProjectCodeAdminView extends ProjectCodeConvention {
  duAnChuaTheoQuyUoc: { id: string; ma: string; ten: string }[];
}

export const MAX_PATTERN_LENGTH = 200;

/** Như máy chủ: so trọn cả mã (tự thêm ^…$), cờ u. Biểu thức sai → null. */
export function compilePattern(pattern: string): RegExp | null {
  try {
    return new RegExp(`^(?:${pattern})$`, 'u');
  } catch {
    return null;
  }
}

/** Lỗi của biểu mẫu Mã công trình trước khi gửi (máy chủ vẫn kiểm lại). */
export function conventionProblem(c: ProjectCodeConvention): string | null {
  const pattern = (c.mauRegex ?? '').trim();
  if (!pattern) return c.batBuoc ? 'Chưa có mẫu mã thì không đặt bắt buộc được.' : null;
  if (pattern.length > MAX_PATTERN_LENGTH) return `Biểu thức tối đa ${MAX_PATTERN_LENGTH} ký tự.`;
  const re = compilePattern(pattern);
  if (!re) return 'Biểu thức mẫu mã không hợp lệ.';
  if (c.viDu.trim() && !re.test(c.viDu.trim())) return 'Mã ví dụ không khớp với mẫu.';
  return null;
}

/** Câu cảnh báo giống máy chủ (projectCodeWarning); null = theo quy ước hoặc không có quy ước, hoặc chưa gõ mã. */
export function projectCodeWarning(c: ProjectCodeConvention | null | undefined, code: string): string | null {
  const text = code.trim();
  if (!c || !c.mauRegex || !text) return null;
  const re = compilePattern(c.mauRegex);
  if (!re || re.test(text)) return null;
  return `Mã không theo quy ước: ${c.moTa || c.mauRegex}${c.viDu ? `, ví dụ ${c.viDu}` : ''}.`;
}

/** Dữ liệu gửi PUT /cau-hinh/ma-cong-trinh. */
export function conventionPayload(c: ProjectCodeConvention): ProjectCodeConvention {
  const pattern = (c.mauRegex ?? '').trim();
  return { batBuoc: pattern ? c.batBuoc : false, mauRegex: pattern || null, moTa: c.moTa.trim(), viDu: c.viDu.trim() };
}
