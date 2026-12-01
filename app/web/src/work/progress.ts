// M30-4 (docs/63 mục 6.2): quy tắc hiển thị tiến độ trên máy khách.
// Cùng công thức số nguyên với máy chủ. Không nhập số thực cho tỷ lệ.

import { formatDate, formatRateBp } from '../format';

export const NEW_PROGRESS_MODES = ['TU_NHAP', 'KHOI_LUONG', 'DANH_MUC_KIEM', 'VIEC_CON_TY_TRONG', 'THOI_GIAN'] as const;

/** Cách mới trước, cách cũ của M20 vẫn chọn được. */
export const PROGRESS_MODES = [...NEW_PROGRESS_MODES, 'NHAP_TAY', 'THEO_VIEC_CON', 'THEO_DANH_MUC'] as const;

export const QTY_REASON = 'Cách tính theo khối lượng cần khối lượng phải làm lớn hơn 0.';
export const CHECK_REASON = 'Chưa có danh mục kiểm.';
export const CHILD_REASON = 'Chưa có việc con.';
export const START_REASON = 'Cách tính theo thời gian cần ngày bắt đầu.';
export const WORKING_SPAN_REASON = 'Khoảng từ ngày bắt đầu đến hạn không có ngày làm việc.';

const QTY_TEXT = /^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/;
const PERCENT_TEXT = /^(\d{1,3})(?:[,.](\d{1,2}))?$/;
const HOUR_WHOLE = /^(\d{1,5})$/;
const HOUR_FRAC = /^(\d{1,5})[,.](\d{1,2})$/;
const HOUR_CLOCK = /^(\d{1,5}):([0-5]\d)$/;

const PERCENT_ERROR = 'Phần trăm là số từ 0 đến 100, tối đa 2 chữ số lẻ.';
const HOUR_FORMAT_ERROR = 'Giờ ước tính ghi theo số giờ, giờ lẻ (1,5) hoặc giờ:phút (1:30).';

export function isNewProgressMode(mode: string): boolean {
  return (NEW_PROGRESS_MODES as readonly string[]).includes(mode);
}

export interface ModeFacts {
  plannedScaled: bigint | null;
  countableChecks: number;
  validChildren: number;
  startDate: string | null;
  /** null: người dùng vừa đổi ngày bắt đầu, chưa biết lại khoảng ngày làm việc. */
  workingSpan: number | null;
}

/** Cùng câu với máy chủ. Cách cũ luôn chọn được. */
export function progressModeReason(mode: string, facts: ModeFacts): string | null {
  if (mode === 'KHOI_LUONG' && (facts.plannedScaled == null || facts.plannedScaled <= 0n)) return QTY_REASON;
  if (mode === 'DANH_MUC_KIEM' && facts.countableChecks < 1) return CHECK_REASON;
  if (mode === 'VIEC_CON_TY_TRONG' && facts.validChildren < 1) return CHILD_REASON;
  if (mode === 'THOI_GIAN') {
    if (!facts.startDate) return START_REASON;
    if (facts.workingSpan != null && facts.workingSpan <= 0) return WORKING_SPAN_REASON;
  }
  return null;
}

export interface ModeChoice {
  ma: string;
  lyDo: string | null;
}

/** Lý do trên bản nháp. Đổi ngày bắt đầu thì bỏ lý do khoảng ngày làm việc, để máy chủ kiểm khi lưu. */
export function modeChoicesForDraft(input: {
  server: readonly ModeChoice[] | undefined;
  savedStart: string | null;
  draftStart: string;
  draftQty: string;
  savedQty: string | null;
  countableChecks: number;
  validChildren: number;
}): ModeChoice[] {
  const typedStart = input.draftStart.trim();
  const start = typedStart || input.savedStart;
  const startChanged = typedStart !== '' && typedStart !== (input.savedStart ?? '');
  const typedQty = input.draftQty.trim();
  const qtyText = typedQty ? normalizeQty(typedQty) : (input.savedQty ?? '');
  const planned = qtyText ? decimalToScaled(qtyText) : null;
  const serverTime = input.server?.find((row) => row.ma === 'THOI_GIAN')?.lyDo ?? null;
  const workingSpan = startChanged ? null : serverTime === WORKING_SPAN_REASON ? 0 : start ? 1 : 0;
  return PROGRESS_MODES.map((ma) => ({
    ma,
    lyDo: progressModeReason(ma, {
      plannedScaled: planned,
      countableChecks: input.countableChecks,
      validChildren: input.validChildren,
      startDate: start,
      workingSpan,
    }),
  }));
}

export function normalizeQty(text: string): string {
  return text.trim().replace(',', '.');
}

/** Chuỗi khối lượng → số nguyên đã nhân 10.000. Sai định dạng thì null. */
export function decimalToScaled(text: string): bigint | null {
  const trimmed = normalizeQty(text);
  if (!QTY_TEXT.test(trimmed)) return null;
  const [whole, frac = ''] = trimmed.split('.');
  const digits = (frac + '0000').slice(0, 4);
  return BigInt(whole) * 10000n + BigInt(digits);
}

/** Cùng phép (tử * 10.000 + mẫu / 2) / mẫu với máy chủ. Vượt kế hoạch thì 10.000. */
export function previewQuantityBp(doneText: string, plannedText: string): number | null {
  const done = decimalToScaled(doneText);
  const planned = decimalToScaled(plannedText);
  if (done == null || planned == null || planned <= 0n) return null;
  if (done <= 0n) return 0;
  if (done >= planned) return 10000;
  return Number((done * 10000n + planned / 2n) / planned);
}

export function percentBpFromText(text: string): { bp: number } | { error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { error: 'Phải nhập phần trăm.' };
  const match = PERCENT_TEXT.exec(trimmed);
  if (!match) return { error: PERCENT_ERROR };
  const whole = Number(match[1]);
  const frac = Number(((match[2] ?? '') + '00').slice(0, 2));
  if (whole > 100 || (whole === 100 && frac > 0)) return { error: PERCENT_ERROR };
  return { bp: whole * 100 + frac };
}

/** 7050 → "70,5"; 3333 → "33,33"; 7000 → "70". */
export function percentTextFromBp(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = Math.abs(bp) % 100;
  if (frac === 0) return String(whole);
  const text = String(frac).padStart(2, '0').replace(/0$/, '');
  return `${whole},${text}`;
}

export function minutesFromHourText(text: string): { minutes: number | null } | { error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { minutes: null };
  let minutes: number | null = null;
  const whole = HOUR_WHOLE.exec(trimmed);
  const frac = HOUR_FRAC.exec(trimmed);
  const clock = HOUR_CLOCK.exec(trimmed);
  if (whole) minutes = Number(whole[1]) * 60;
  else if (frac) {
    const hours = Number(frac[1]);
    const part = Number((frac[2] + '00').slice(0, 2));
    minutes = hours * 60 + Math.floor((part * 60 + 50) / 100);
  } else if (clock) minutes = Number(clock[1]) * 60 + Number(clock[2]);
  else return { error: HOUR_FORMAT_ERROR };
  if (minutes < 1) return { error: 'Giờ ước tính phải lớn hơn 0.' };
  if (minutes > 1_000_000) return { error: 'Giờ ước tính quá lớn.' };
  return { minutes };
}

/** Ô nhập đi vòng: "8", "1:30", "0:40". */
export function hourTextFromMinutes(minutes: number | null | undefined): string {
  if (minutes == null || minutes < 1) return '';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (rest === 0) return String(hours);
  return `${hours}:${String(rest).padStart(2, '0')}`;
}

export function formatEstimatedMinutes(minutes: number | null | undefined): string {
  if (minutes == null || minutes < 1) return '';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} phút`;
  if (rest === 0) return `${hours} giờ`;
  return `${hours} giờ ${rest} phút`;
}

export function reportBody(input: {
  mode: string;
  percentText: string;
  qtyText: string;
  expected: string;
  note: string;
}): { body: Record<string, unknown> } | { error: string } {
  const body: Record<string, unknown> = {};
  if (input.mode === 'TU_NHAP') {
    const parsed = percentBpFromText(input.percentText);
    if ('error' in parsed) return parsed;
    body.phanTramPhanVan = parsed.bp;
  } else if (input.mode === 'KHOI_LUONG') {
    const qty = normalizeQty(input.qtyText);
    if (!qty) return { error: 'Phải nhập khối lượng đã làm.' };
    if (!QTY_TEXT.test(qty)) return { error: 'Khối lượng đã làm là số, tối đa 4 chữ số lẻ.' };
    body.khoiLuongDaLam = qty;
  }
  if (input.expected.trim()) body.ngayDuKienXong = input.expected.trim();
  if (input.note.trim()) body.ghiChu = input.note.trim();
  return { body };
}

export function assessBody(input: {
  percentText: string;
  expected: string;
  note: string;
  baoCaoId: string | null;
}): { body: Record<string, unknown> } | { error: string } {
  const parsed = percentBpFromText(input.percentText);
  if ('error' in parsed) return parsed;
  const body: Record<string, unknown> = { phanTramPhanVan: parsed.bp };
  if (input.baoCaoId) body.baoCaoId = input.baoCaoId;
  if (input.expected.trim()) body.ngayDuKienXong = input.expected.trim();
  if (input.note.trim()) body.nhanXet = input.note.trim();
  return { body };
}

export function setupBody(input: {
  mode: string;
  qty: string;
  unit: string;
  start: string;
}): { body: Record<string, unknown> } | { error: string } {
  const body: Record<string, unknown> = { cheDoTienDo: input.mode };
  if (input.mode === 'KHOI_LUONG') {
    const qty = normalizeQty(input.qty);
    const scaled = qty ? decimalToScaled(qty) : null;
    if (!qty || scaled == null || scaled <= 0n) return { error: QTY_REASON };
    body.khoiLuongPhaiLam = qty;
    body.donViKhoiLuong = input.unit.trim() ? input.unit.trim() : null;
  }
  if (input.start.trim()) body.ngayBatDau = input.start.trim();
  return { body };
}

export function vietnamDateTimeText(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return formatDate(value);
  const local = new Date(date.getTime() + 7 * 3600 * 1000).toISOString();
  return `${local.slice(8, 10)}/${local.slice(5, 7)}/${local.slice(0, 4)} ${local.slice(11, 16)}`;
}

export function vietnamDateText(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return formatDate(value);
  const local = new Date(date.getTime() + 7 * 3600 * 1000).toISOString();
  return `${local.slice(8, 10)}/${local.slice(5, 7)}/${local.slice(0, 4)}`;
}

export function reportedLine(bao: { phanTramPhanVan: number; luc: string } | null | undefined): string {
  if (!bao) return 'Người làm chưa báo';
  return `Người làm báo ${formatRateBp(bao.phanTramPhanVan)} (ngày ${vietnamDateText(bao.luc)})`;
}

export function assessedLine(cham: { phanTramPhanVan: number; luc: string } | null | undefined): string {
  if (!cham) return 'Người giao chưa chấm';
  return `Người giao chấm ${formatRateBp(cham.phanTramPhanVan)} (ngày ${vietnamDateText(cham.luc)})`;
}

export function effectiveLine(bp: number, source: string): string {
  const label = source === 'BAO' ? 'báo' : source === 'CHAM' ? 'chấm' : 'máy tính';
  return `Hiệu lực ${formatRateBp(bp)} · nguồn ${label}`;
}

export interface HistoryRow {
  id: string;
  luc: string;
  loai: 'Báo' | 'Chấm';
  phanTramPhanVan: number;
  khoiLuong: string | null;
  ngayDuKienXong: string | null;
  ghiChu: string | null;
}

export function progressHistory(
  reports: readonly { id: string; luc: string; phanTramPhanVan: number; khoiLuongDaLam: string | null; ngayDuKienXong: string | null; ghiChu: string | null }[],
  assessments: readonly { id: string; luc: string; phanTramPhanVan: number; ngayDuKienXong: string | null; nhanXet: string | null }[],
): HistoryRow[] {
  const rows: HistoryRow[] = [
    ...reports.map((row) => ({
      id: row.id,
      luc: row.luc,
      loai: 'Báo' as const,
      phanTramPhanVan: row.phanTramPhanVan,
      khoiLuong: row.khoiLuongDaLam,
      ngayDuKienXong: row.ngayDuKienXong,
      ghiChu: row.ghiChu,
    })),
    ...assessments.map((row) => ({
      id: row.id,
      luc: row.luc,
      loai: 'Chấm' as const,
      phanTramPhanVan: row.phanTramPhanVan,
      khoiLuong: null,
      ngayDuKienXong: row.ngayDuKienXong,
      ghiChu: row.nhanXet,
    })),
  ];
  rows.sort((a, b) => a.luc.localeCompare(b.luc) || a.id.localeCompare(b.id));
  return rows;
}

export function canUpdateProgress(input: { coQuyenGiao: boolean; meId: string; assigneeId: string; status: string; mode: string }): boolean {
  return input.coQuyenGiao && input.meId === input.assigneeId && (input.status === 'DA_NHAN' || input.status === 'DANG_LAM') && isNewProgressMode(input.mode);
}

export function canReassess(input: {
  coQuyenGiao: boolean;
  meId: string;
  assignerId: string;
  assigneeId: string;
  reviewerId: string | null;
  status: string;
}): boolean {
  if (!input.coQuyenGiao) return false;
  if (input.status === 'HUY' || input.status === 'TU_CHOI_NHAN') return false;
  if (input.assignerId === input.assigneeId) return false;
  if (input.meId === input.assigneeId) return false;
  const reviewerId = input.reviewerId ?? input.assignerId;
  return input.meId === input.assignerId || input.meId === reviewerId;
}

export function canEditEstimate(input: { coQuyenGiao: boolean; meId: string; assignerId: string; assigneeId: string; status: string }): boolean {
  if (!input.coQuyenGiao) return false;
  if (input.status === 'HOAN_THANH' || input.status === 'HUY') return false;
  return input.meId === input.assignerId || input.meId === input.assigneeId;
}

export function canEditProgressSetup(input: { coQuyenGiao: boolean; meId: string; assignerId: string; status: string }): boolean {
  if (!input.coQuyenGiao) return false;
  if (input.status === 'HOAN_THANH' || input.status === 'HUY') return false;
  return input.meId === input.assignerId;
}
