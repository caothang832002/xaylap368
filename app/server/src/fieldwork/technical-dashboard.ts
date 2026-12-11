// VC-5 (docs/74): bảng điều hành hồ sơ kỹ thuật — hàm thuần tính toàn bộ số liệu ở máy chủ:
// tồn tại hiện trường, hỏi đáp kỹ thuật (RFI), đề trình hồ sơ theo trạng thái, theo đơn vị chịu trách nhiệm,
// theo hạng mục hoặc lý trình, danh sách quá hạn, và xu hướng theo tuần. Giao diện chỉ hiển thị, không tính lại.
// Ý tưởng rút từ mục bảng điều hành ở docs/74; không chép chữ, hình, giao diện của bên ngoài.
import { formatChainage, parseChainage } from '../wbs/chainage.js';
import { overdueDays } from './fieldwork-calc.js';

export const DEFAULT_TREND_WEEKS = 8;
export const MIN_TREND_WEEKS = 4;
export const MAX_TREND_WEEKS = 26;
export const MAX_OVERDUE_ITEMS = 200;

export const TECHNICAL_ITEM_TYPES = ['TON_TAI', 'HOI_DAP', 'DE_TRINH'] as const;
export type TechnicalItemType = (typeof TECHNICAL_ITEM_TYPES)[number];

export const TECHNICAL_TYPE_LABELS: Record<TechnicalItemType, string> = {
  TON_TAI: 'Tồn tại',
  HOI_DAP: 'Hỏi đáp kỹ thuật',
  DE_TRINH: 'Đề trình',
};

export const ISSUE_STATUS_ORDER = ['MO', 'DA_SUA', 'DONG', 'HUY'] as const;
export const RFI_STATUS_ORDER = ['CHO_TRA_LOI', 'DA_TRA_LOI', 'DONG', 'HUY'] as const;
export const SUBMITTAL_STATUS_ORDER = [
  'NHAP',
  'CHO_TRA_LOI',
  'TRINH_LAI',
  'KHONG_CHAP_THUAN',
  'CHAP_THUAN_CO_Y_KIEN',
  'CHAP_THUAN',
  'HUY',
] as const;

export const ISSUE_STATUS_TEXT: Record<string, string> = {
  MO: 'Đang mở',
  DA_SUA: 'Đã sửa, chờ kiểm tra',
  DONG: 'Đã đóng',
  HUY: 'Đã hủy',
};

export const RFI_STATUS_TEXT: Record<string, string> = {
  CHO_TRA_LOI: 'Chờ trả lời',
  DA_TRA_LOI: 'Đã trả lời',
  DONG: 'Đã đóng',
  HUY: 'Đã hủy',
};

export const SUBMITTAL_STATUS_TEXT: Record<string, string> = {
  NHAP: 'Nháp',
  CHO_TRA_LOI: 'Chờ trả lời',
  TRINH_LAI: 'Yêu cầu trình lại',
  KHONG_CHAP_THUAN: 'Không chấp thuận',
  CHAP_THUAN_CO_Y_KIEN: 'Chấp thuận có ý kiến',
  CHAP_THUAN: 'Chấp thuận',
  HUY: 'Đã hủy',
};

export interface DashboardProjectInput {
  id: string;
  code: string;
  name: string;
}

export interface DashboardWbsInput {
  id: string;
  projectId: string;
  code: string;
  name: string;
  chainageFromM: number | null;
  chainageToM: number | null;
}

export interface DashboardIssueInput {
  id: string;
  projectId: string;
  number: string;
  title: string;
  kind: string;
  severity: string;
  status: string;
  location: string;
  wbsNodeId: string | null;
  responsibleName: string;
  responsiblePartnerId: string | null;
  dueDate: Date;
  createdAt: Date;
  closedAt: Date | null;
}

export interface DashboardRfiInput {
  id: string;
  projectId: string;
  number: string;
  subject: string;
  status: string;
  location: string | null;
  wbsNodeId: string | null;
  assigneeName: string;
  dueDate: Date;
  costImpact: boolean | null;
  scheduleImpact: boolean | null;
  createdAt: Date;
  closedAt: Date | null;
}

export interface DashboardSubmittalInput {
  id: string;
  projectId: string;
  number: string;
  title: string;
  kind: string;
  status: string;
  recipientName: string;
  recipientPartnerId: string | null;
  wbsNodeId: string | null;
  createdAt: Date;
  latestRoundDueDate: Date | null;
  latestRoundRespondedAt: Date | null;
}

export interface StatusCountRow {
  trangThai: string;
  nhan: string;
  soLuong: number;
  quaHan: number;
}

export interface IssueSummary {
  tong: number;
  dangMo: number;
  choXuLy: number;
  quaHan: number;
  daXong: number;
  daHuy: number;
  nghiemTrongDangMo: number;
}

export interface RfiSummary {
  tong: number;
  dangMo: number;
  choXuLy: number;
  quaHan: number;
  daXong: number;
  daHuy: number;
  coAnhHuongChiPhi: number;
  coAnhHuongTienDo: number;
}

export interface SubmittalSummary {
  tong: number;
  dangMo: number;
  choXuLy: number;
  quaHan: number;
  daXong: number;
  daHuy: number;
  canTrinhLai: number;
}

export interface ResponsibleRow {
  khoa: string;
  ten: string;
  doiTacId: string | null;
  tonTaiMo: number;
  hoiDapMo: number;
  deTrinhMo: number;
  dangMo: number;
  quaHan: number;
  quaHanMaxNgay: number;
  daXong: number;
  tong: number;
}

export type LocationGroupKind = 'HANG_MUC' | 'LY_TRINH' | 'VI_TRI' | 'CHUA_GAN';

export interface LocationRow {
  khoa: string;
  loaiNhom: LocationGroupKind;
  hangMucId: string | null;
  maHangMuc: string | null;
  ten: string;
  lyTrinh: string | null;
  duAnId: string | null;
  duAnMa: string | null;
  tonTaiMo: number;
  hoiDapMo: number;
  deTrinhMo: number;
  dangMo: number;
  quaHan: number;
  daXong: number;
  tong: number;
}

export interface OverdueItemRow {
  loai: TechnicalItemType;
  loaiNhan: string;
  id: string;
  so: string;
  tieuDe: string;
  duAnId: string;
  duAnMa: string | null;
  duAnTen: string | null;
  trangThai: string;
  trangThaiNhan: string;
  mucDo: string | null;
  donViChiuTrachNhiem: string;
  hangMucLyTrinh: string;
  han: string;
  soNgayQuaHan: number;
  duongDan: string;
}

export interface WeeklyTrendRow {
  maTuan: string;
  nhan: string;
  tuNgay: string;
  denNgay: string;
  moMoi: number;
  daDong: number;
  tonDongCuoiTuan: number;
  tonTaiMoMoi: number;
  hoiDapMoMoi: number;
  deTrinhMoMoi: number;
  tonTaiDaDong: number;
  hoiDapDaDong: number;
  deTrinhDaDong: number;
}

export interface ProjectBreakdownRow {
  duAnId: string;
  ma: string;
  ten: string;
  tonTaiMo: number;
  hoiDapMo: number;
  deTrinhMo: number;
  dangMo: number;
  quaHan: number;
  daXong: number;
  tong: number;
}

export interface TechnicalDashboardResult {
  ngayTinh: string;
  duAnId: string | null;
  soTuan: number;
  tongHop: {
    tongTatCa: number;
    tongDangMo: number;
    tongQuaHan: number;
    tongDaXong: number;
    tongDaHuy: number;
    tonTai: IssueSummary;
    hoiDap: RfiSummary;
    deTrinh: SubmittalSummary;
  };
  theoTrangThai: {
    tonTai: StatusCountRow[];
    hoiDap: StatusCountRow[];
    deTrinh: StatusCountRow[];
  };
  theoDonVi: ResponsibleRow[];
  theoHangMucLyTrinh: LocationRow[];
  quaHan: OverdueItemRow[];
  xuHuongTuan: WeeklyTrendRow[];
  theoDuAn: ProjectBreakdownRow[];
}

export interface TechnicalDashboardInput {
  at: Date;
  duAnId: string | null;
  weekCount: number;
  projects: readonly DashboardProjectInput[];
  wbsNodes: readonly DashboardWbsInput[];
  partnerNames: ReadonlyMap<string, string>;
  issues: readonly DashboardIssueInput[];
  rfis: readonly DashboardRfiInput[];
  submittals: readonly DashboardSubmittalInput[];
}

const DAY_MS = 86_400_000;
const CHAINAGE_FINDER = /km\s*\d+\s*\+\s*\d{1,3}/gi;
const TYPE_PRIORITY: Record<TechnicalItemType, number> = { TON_TAI: 0, HOI_DAP: 1, DE_TRINH: 2 };

export const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

export function clampWeekCount(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return DEFAULT_TREND_WEEKS;
  return Math.max(MIN_TREND_WEEKS, Math.min(MAX_TREND_WEEKS, value));
}

export function normalizeNameKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function cleanText(text: string | null | undefined): string {
  return (text ?? '').trim().replace(/\s+/g, ' ');
}

/** Hiển thị một điểm hoặc đoạn lý trình từ số mét nguyên (dùng chung formatChainage của ORG-03). */
export function formatChainageRange(fromM: number | null, toM: number | null): string | null {
  if (fromM === null) return null;
  if (toM === null || toM === fromM) return formatChainage(fromM);
  const start = Math.min(fromM, toM);
  const end = Math.max(fromM, toM);
  return `${formatChainage(start)} – ${formatChainage(end)}`;
}

/**
 * Đọc lý trình dạng "Km1+250" hoặc đoạn "Km1+000 - Km1+500" từ ô vị trí văn bản tự do (khi chưa gắn WBS).
 * Trả null nếu không có chuỗi lý trình hợp lệ.
 */
export function extractChainageFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  const matches = text.match(CHAINAGE_FINDER);
  if (!matches || matches.length === 0) return null;
  const metres = matches
    .map((m) => parseChainage(m))
    .filter((v): v is number => v !== null);
  if (metres.length === 0) return null;
  if (metres.length === 1) return formatChainage(metres[0]!);
  return formatChainageRange(metres[0]!, metres[1]!);
}

/** Thứ Hai (00:00 UTC) của tuần ISO chứa ngày `d`. */
export function isoWeekMonday(d: Date): Date {
  const utc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const day = new Date(utc).getUTCDay(); // 0 = CN, 1 = T2 ... 6 = T7
  const diff = day === 0 ? -6 : 1 - day;
  return new Date(utc + diff * DAY_MS);
}

/** Mã tuần ISO "YYYY-Www" và nhãn ngày bắt đầu tuần "dd/mm". */
export function isoWeekMeta(monday: Date): { maTuan: string; nhan: string; tuNgay: string; denNgay: string } {
  const thursday = new Date(monday.getTime() + 3 * DAY_MS);
  const isoYear = thursday.getUTCFullYear();
  const jan4 = Date.UTC(isoYear, 0, 4);
  const jan4Monday = isoWeekMonday(new Date(jan4)).getTime();
  const weekNo = Math.floor((monday.getTime() - jan4Monday) / (7 * DAY_MS)) + 1;
  const sunday = new Date(monday.getTime() + 6 * DAY_MS);
  const dd = String(monday.getUTCDate()).padStart(2, '0');
  const mm = String(monday.getUTCMonth() + 1).padStart(2, '0');
  return {
    maTuan: `${isoYear}-W${String(weekNo).padStart(2, '0')}`,
    nhan: `${dd}/${mm}`,
    tuNgay: isoDay(monday),
    denNgay: isoDay(sunday),
  };
}

/** Danh sách `weekCount` tuần liên tiếp kết thúc bằng tuần chứa `at`. */
export function buildWeekBuckets(at: Date, weekCount: number): Array<{ maTuan: string; nhan: string; tuNgay: string; denNgay: string }> {
  const count = clampWeekCount(weekCount);
  const lastMonday = isoWeekMonday(at);
  const buckets: Array<{ maTuan: string; nhan: string; tuNgay: string; denNgay: string }> = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const monday = new Date(lastMonday.getTime() - i * 7 * DAY_MS);
    buckets.push(isoWeekMeta(monday));
  }
  return buckets;
}

interface NormalizedRecord {
  loai: TechnicalItemType;
  id: string;
  projectId: string;
  so: string;
  tieuDe: string;
  trangThai: string;
  trangThaiNhan: string;
  mucDo: string | null;
  open: boolean;
  done: boolean;
  cancelled: boolean;
  overdue: boolean;
  overdueDays: number;
  dueDate: Date | null;
  responsibleName: string;
  responsiblePartnerId: string | null;
  wbsNodeId: string | null;
  locationText: string | null;
  createdDay: string;
  completedDay: string | null;
  duongDan: string;
}

function resolveUnit(name: string, partnerId: string | null, partnerNames: ReadonlyMap<string, string>): { khoa: string; ten: string; doiTacId: string | null } {
  const partnerName = partnerId ? cleanText(partnerNames.get(partnerId)) : '';
  const display = partnerName || cleanText(name) || 'Chưa rõ đơn vị';
  return {
    khoa: `DON_VI:${normalizeNameKey(display)}`,
    ten: display,
    doiTacId: partnerId ?? null,
  };
}

function resolveLocation(
  projectId: string,
  wbsNodeId: string | null,
  locationText: string | null,
  wbsById: ReadonlyMap<string, DashboardWbsInput>,
  projectById: ReadonlyMap<string, DashboardProjectInput>,
): {
  khoa: string;
  loaiNhom: LocationGroupKind;
  hangMucId: string | null;
  maHangMuc: string | null;
  ten: string;
  lyTrinh: string | null;
  duAnId: string | null;
  duAnMa: string | null;
  displayText: string;
} {
  const project = projectById.get(projectId) ?? null;
  const wbs = wbsNodeId ? (wbsById.get(wbsNodeId) ?? null) : null;
  if (wbs) {
    const span = formatChainageRange(wbs.chainageFromM, wbs.chainageToM);
    const label = `${wbs.code} — ${wbs.name}`;
    return {
      khoa: `WBS:${wbs.id}`,
      loaiNhom: 'HANG_MUC',
      hangMucId: wbs.id,
      maHangMuc: wbs.code,
      ten: label,
      lyTrinh: span,
      duAnId: wbs.projectId,
      duAnMa: project?.code ?? null,
      displayText: span ? `${label} (${span})` : label,
    };
  }
  const chainage = extractChainageFromText(locationText);
  if (chainage) {
    return {
      khoa: `LY_TRINH:${normalizeNameKey(chainage)}`,
      loaiNhom: 'LY_TRINH',
      hangMucId: null,
      maHangMuc: null,
      ten: chainage,
      lyTrinh: chainage,
      duAnId: null,
      duAnMa: null,
      displayText: chainage,
    };
  }
  const loc = cleanText(locationText);
  if (loc) {
    return {
      khoa: `VI_TRI:${normalizeNameKey(loc)}`,
      loaiNhom: 'VI_TRI',
      hangMucId: null,
      maHangMuc: null,
      ten: loc,
      lyTrinh: null,
      duAnId: null,
      duAnMa: null,
      displayText: loc,
    };
  }
  return {
    khoa: 'CHUA_GAN',
    loaiNhom: 'CHUA_GAN',
    hangMucId: null,
    maHangMuc: null,
    ten: 'Chưa gắn hạng mục / lý trình',
    lyTrinh: null,
    duAnId: null,
    duAnMa: null,
    displayText: 'Chưa gắn',
  };
}

function compareBottleneck(a: { quaHan: number; dangMo: number; tong: number; ten: string }, b: { quaHan: number; dangMo: number; tong: number; ten: string }): number {
  if (b.quaHan !== a.quaHan) return b.quaHan - a.quaHan;
  if (b.dangMo !== a.dangMo) return b.dangMo - a.dangMo;
  if (b.tong !== a.tong) return b.tong - a.tong;
  return a.ten.localeCompare(b.ten, 'vi');
}

function buildStatusRows(
  order: readonly string[],
  labels: Readonly<Record<string, string>>,
  items: ReadonlyArray<{ status: string; overdue: boolean }>,
): StatusCountRow[] {
  const counts = new Map<string, { soLuong: number; quaHan: number }>();
  for (const code of order) counts.set(code, { soLuong: 0, quaHan: 0 });
  for (const item of items) {
    const slot = counts.get(item.status) ?? { soLuong: 0, quaHan: 0 };
    slot.soLuong += 1;
    if (item.overdue) slot.quaHan += 1;
    counts.set(item.status, slot);
  }
  return [...counts.entries()].map(([trangThai, c]) => ({
    trangThai,
    nhan: labels[trangThai] ?? trangThai,
    soLuong: c.soLuong,
    quaHan: c.quaHan,
  }));
}

/** Tính toàn bộ số liệu của bảng điều hành hồ sơ kỹ thuật (VC-5). */
export function buildTechnicalDashboard(input: TechnicalDashboardInput): TechnicalDashboardResult {
  const atIso = isoDay(input.at);
  const weekCount = clampWeekCount(input.weekCount);
  const projectById = new Map(input.projects.map((p) => [p.id, p]));
  const wbsById = new Map(input.wbsNodes.map((w) => [w.id, w]));

  const records: NormalizedRecord[] = [];

  const issueStatusInput: Array<{ status: string; overdue: boolean }> = [];
  const issueSummary: IssueSummary = { tong: 0, dangMo: 0, choXuLy: 0, quaHan: 0, daXong: 0, daHuy: 0, nghiemTrongDangMo: 0 };
  for (const item of input.issues) {
    const open = item.status === 'MO' || item.status === 'DA_SUA';
    const waiting = item.status === 'MO';
    const done = item.status === 'DONG';
    const cancelled = item.status === 'HUY';
    const days = waiting ? overdueDays(item.dueDate, input.at) : 0;
    const overdue = days > 0;
    issueSummary.tong += 1;
    if (open) issueSummary.dangMo += 1;
    if (waiting) issueSummary.choXuLy += 1;
    if (overdue) issueSummary.quaHan += 1;
    if (done) issueSummary.daXong += 1;
    if (cancelled) issueSummary.daHuy += 1;
    if (open && item.severity === 'NGHIEM_TRONG') issueSummary.nghiemTrongDangMo += 1;
    issueStatusInput.push({ status: item.status, overdue });
    records.push({
      loai: 'TON_TAI',
      id: item.id,
      projectId: item.projectId,
      so: item.number,
      tieuDe: item.title,
      trangThai: item.status,
      trangThaiNhan: ISSUE_STATUS_TEXT[item.status] ?? item.status,
      mucDo: item.severity,
      open,
      done,
      cancelled,
      overdue,
      overdueDays: days,
      dueDate: item.dueDate,
      responsibleName: item.responsibleName,
      responsiblePartnerId: item.responsiblePartnerId,
      wbsNodeId: item.wbsNodeId,
      locationText: item.location,
      createdDay: isoDay(item.createdAt),
      completedDay: done && item.closedAt ? isoDay(item.closedAt) : null,
      duongDan: `du-an/${item.projectId}/hien-truong/ton-tai/${item.id}`,
    });
  }

  const rfiStatusInput: Array<{ status: string; overdue: boolean }> = [];
  const rfiSummary: RfiSummary = { tong: 0, dangMo: 0, choXuLy: 0, quaHan: 0, daXong: 0, daHuy: 0, coAnhHuongChiPhi: 0, coAnhHuongTienDo: 0 };
  for (const item of input.rfis) {
    const open = item.status === 'CHO_TRA_LOI' || item.status === 'DA_TRA_LOI';
    const waiting = item.status === 'CHO_TRA_LOI';
    const done = item.status === 'DONG';
    const cancelled = item.status === 'HUY';
    const days = waiting ? overdueDays(item.dueDate, input.at) : 0;
    const overdue = days > 0;
    rfiSummary.tong += 1;
    if (open) rfiSummary.dangMo += 1;
    if (waiting) rfiSummary.choXuLy += 1;
    if (overdue) rfiSummary.quaHan += 1;
    if (done) rfiSummary.daXong += 1;
    if (cancelled) rfiSummary.daHuy += 1;
    if (!cancelled && item.costImpact === true) rfiSummary.coAnhHuongChiPhi += 1;
    if (!cancelled && item.scheduleImpact === true) rfiSummary.coAnhHuongTienDo += 1;
    rfiStatusInput.push({ status: item.status, overdue });
    records.push({
      loai: 'HOI_DAP',
      id: item.id,
      projectId: item.projectId,
      so: item.number,
      tieuDe: item.subject,
      trangThai: item.status,
      trangThaiNhan: RFI_STATUS_TEXT[item.status] ?? item.status,
      mucDo: null,
      open,
      done,
      cancelled,
      overdue,
      overdueDays: days,
      dueDate: item.dueDate,
      responsibleName: item.assigneeName,
      responsiblePartnerId: null,
      wbsNodeId: item.wbsNodeId,
      locationText: item.location,
      createdDay: isoDay(item.createdAt),
      completedDay: done && item.closedAt ? isoDay(item.closedAt) : null,
      duongDan: `du-an/${item.projectId}/hien-truong/hoi-dap/${item.id}`,
    });
  }

  const submittalStatusInput: Array<{ status: string; overdue: boolean }> = [];
  const submittalSummary: SubmittalSummary = { tong: 0, dangMo: 0, choXuLy: 0, quaHan: 0, daXong: 0, daHuy: 0, canTrinhLai: 0 };
  for (const item of input.submittals) {
    const done = item.status === 'CHAP_THUAN' || item.status === 'CHAP_THUAN_CO_Y_KIEN';
    const cancelled = item.status === 'HUY';
    const open = !done && !cancelled;
    const waiting = item.status === 'CHO_TRA_LOI';
    const days = waiting && item.latestRoundDueDate ? overdueDays(item.latestRoundDueDate, input.at) : 0;
    const overdue = days > 0;
    submittalSummary.tong += 1;
    if (open) submittalSummary.dangMo += 1;
    if (waiting) submittalSummary.choXuLy += 1;
    if (overdue) submittalSummary.quaHan += 1;
    if (done) submittalSummary.daXong += 1;
    if (cancelled) submittalSummary.daHuy += 1;
    if (item.status === 'TRINH_LAI' || item.status === 'KHONG_CHAP_THUAN') submittalSummary.canTrinhLai += 1;
    submittalStatusInput.push({ status: item.status, overdue });
    records.push({
      loai: 'DE_TRINH',
      id: item.id,
      projectId: item.projectId,
      so: item.number,
      tieuDe: item.title,
      trangThai: item.status,
      trangThaiNhan: SUBMITTAL_STATUS_TEXT[item.status] ?? item.status,
      mucDo: null,
      open,
      done,
      cancelled,
      overdue,
      overdueDays: days,
      dueDate: item.latestRoundDueDate,
      responsibleName: item.recipientName,
      responsiblePartnerId: item.recipientPartnerId,
      wbsNodeId: item.wbsNodeId,
      locationText: null,
      createdDay: isoDay(item.createdAt),
      completedDay: done && item.latestRoundRespondedAt ? isoDay(item.latestRoundRespondedAt) : null,
      duongDan: `du-an/${item.projectId}/hien-truong/de-trinh/${item.id}`,
    });
  }

  // Tổng hợp theo đơn vị, theo hạng mục / lý trình, theo dự án và danh sách quá hạn (bỏ phiếu đã hủy khỏi bảng tắc nghẽn).
  const units = new Map<string, ResponsibleRow>();
  const locations = new Map<string, LocationRow>();
  const projects = new Map<string, ProjectBreakdownRow>();
  const overdueItems: OverdueItemRow[] = [];

  for (const r of records) {
    if (r.cancelled) continue;

    const unit = resolveUnit(r.responsibleName, r.responsiblePartnerId, input.partnerNames);
    const uRow = units.get(unit.khoa) ?? {
      khoa: unit.khoa,
      ten: unit.ten,
      doiTacId: unit.doiTacId,
      tonTaiMo: 0,
      hoiDapMo: 0,
      deTrinhMo: 0,
      dangMo: 0,
      quaHan: 0,
      quaHanMaxNgay: 0,
      daXong: 0,
      tong: 0,
    };
    if (!uRow.doiTacId && unit.doiTacId) {
      uRow.doiTacId = unit.doiTacId;
      uRow.ten = unit.ten;
    }
    uRow.tong += 1;
    if (r.open) {
      uRow.dangMo += 1;
      if (r.loai === 'TON_TAI') uRow.tonTaiMo += 1;
      else if (r.loai === 'HOI_DAP') uRow.hoiDapMo += 1;
      else uRow.deTrinhMo += 1;
    }
    if (r.done) uRow.daXong += 1;
    if (r.overdue) {
      uRow.quaHan += 1;
      if (r.overdueDays > uRow.quaHanMaxNgay) uRow.quaHanMaxNgay = r.overdueDays;
    }
    units.set(unit.khoa, uRow);

    const loc = resolveLocation(r.projectId, r.wbsNodeId, r.locationText, wbsById, projectById);
    const lRow = locations.get(loc.khoa) ?? {
      khoa: loc.khoa,
      loaiNhom: loc.loaiNhom,
      hangMucId: loc.hangMucId,
      maHangMuc: loc.maHangMuc,
      ten: loc.ten,
      lyTrinh: loc.lyTrinh,
      duAnId: loc.duAnId,
      duAnMa: loc.duAnMa,
      tonTaiMo: 0,
      hoiDapMo: 0,
      deTrinhMo: 0,
      dangMo: 0,
      quaHan: 0,
      daXong: 0,
      tong: 0,
    };
    lRow.tong += 1;
    if (r.open) {
      lRow.dangMo += 1;
      if (r.loai === 'TON_TAI') lRow.tonTaiMo += 1;
      else if (r.loai === 'HOI_DAP') lRow.hoiDapMo += 1;
      else lRow.deTrinhMo += 1;
    }
    if (r.done) lRow.daXong += 1;
    if (r.overdue) lRow.quaHan += 1;
    locations.set(loc.khoa, lRow);

    const proj = projectById.get(r.projectId);
    const pRow = projects.get(r.projectId) ?? {
      duAnId: r.projectId,
      ma: proj?.code ?? '—',
      ten: proj?.name ?? 'Dự án',
      tonTaiMo: 0,
      hoiDapMo: 0,
      deTrinhMo: 0,
      dangMo: 0,
      quaHan: 0,
      daXong: 0,
      tong: 0,
    };
    pRow.tong += 1;
    if (r.open) {
      pRow.dangMo += 1;
      if (r.loai === 'TON_TAI') pRow.tonTaiMo += 1;
      else if (r.loai === 'HOI_DAP') pRow.hoiDapMo += 1;
      else pRow.deTrinhMo += 1;
    }
    if (r.done) pRow.daXong += 1;
    if (r.overdue) pRow.quaHan += 1;
    projects.set(r.projectId, pRow);

    if (r.overdue && r.dueDate) {
      overdueItems.push({
        loai: r.loai,
        loaiNhan: TECHNICAL_TYPE_LABELS[r.loai],
        id: r.id,
        so: r.so,
        tieuDe: r.tieuDe,
        duAnId: r.projectId,
        duAnMa: proj?.code ?? null,
        duAnTen: proj?.name ?? null,
        trangThai: r.trangThai,
        trangThaiNhan: r.trangThaiNhan,
        mucDo: r.mucDo,
        donViChiuTrachNhiem: unit.ten,
        hangMucLyTrinh: loc.displayText,
        han: isoDay(r.dueDate),
        soNgayQuaHan: r.overdueDays,
        duongDan: r.duongDan,
      });
    }
  }

  overdueItems.sort((a, b) => {
    if (b.soNgayQuaHan !== a.soNgayQuaHan) return b.soNgayQuaHan - a.soNgayQuaHan;
    if (TYPE_PRIORITY[a.loai] !== TYPE_PRIORITY[b.loai]) return TYPE_PRIORITY[a.loai] - TYPE_PRIORITY[b.loai];
    if (a.han !== b.han) return a.han.localeCompare(b.han);
    return a.so.localeCompare(b.so, 'vi');
  });

  // Xu hướng theo tuần (chỉ xét hồ sơ không hủy; tuần hiện tại cắt tại ngayTinh để ảnh lịch sử không lọt dữ liệu tương lai).
  const activeRecords = records.filter((r) => !r.cancelled);
  const xuHuongTuan: WeeklyTrendRow[] = buildWeekBuckets(input.at, weekCount).map((bucket) => {
    const endCap = bucket.denNgay < atIso ? bucket.denNgay : atIso;
    const row: WeeklyTrendRow = {
      maTuan: bucket.maTuan,
      nhan: bucket.nhan,
      tuNgay: bucket.tuNgay,
      denNgay: bucket.denNgay,
      moMoi: 0,
      daDong: 0,
      tonDongCuoiTuan: 0,
      tonTaiMoMoi: 0,
      hoiDapMoMoi: 0,
      deTrinhMoMoi: 0,
      tonTaiDaDong: 0,
      hoiDapDaDong: 0,
      deTrinhDaDong: 0,
    };
    for (const r of activeRecords) {
      if (r.createdDay >= bucket.tuNgay && r.createdDay <= endCap) {
        row.moMoi += 1;
        if (r.loai === 'TON_TAI') row.tonTaiMoMoi += 1;
        else if (r.loai === 'HOI_DAP') row.hoiDapMoMoi += 1;
        else row.deTrinhMoMoi += 1;
      }
      if (r.completedDay !== null && r.completedDay >= bucket.tuNgay && r.completedDay <= endCap) {
        row.daDong += 1;
        if (r.loai === 'TON_TAI') row.tonTaiDaDong += 1;
        else if (r.loai === 'HOI_DAP') row.hoiDapDaDong += 1;
        else row.deTrinhDaDong += 1;
      }
      if (r.createdDay <= endCap && (r.completedDay === null || r.completedDay > endCap)) {
        row.tonDongCuoiTuan += 1;
      }
    }
    return row;
  });

  return {
    ngayTinh: atIso,
    duAnId: input.duAnId,
    soTuan: weekCount,
    tongHop: {
      tongTatCa: issueSummary.tong + rfiSummary.tong + submittalSummary.tong,
      tongDangMo: issueSummary.dangMo + rfiSummary.dangMo + submittalSummary.dangMo,
      tongQuaHan: issueSummary.quaHan + rfiSummary.quaHan + submittalSummary.quaHan,
      tongDaXong: issueSummary.daXong + rfiSummary.daXong + submittalSummary.daXong,
      tongDaHuy: issueSummary.daHuy + rfiSummary.daHuy + submittalSummary.daHuy,
      tonTai: issueSummary,
      hoiDap: rfiSummary,
      deTrinh: submittalSummary,
    },
    theoTrangThai: {
      tonTai: buildStatusRows(ISSUE_STATUS_ORDER, ISSUE_STATUS_TEXT, issueStatusInput),
      hoiDap: buildStatusRows(RFI_STATUS_ORDER, RFI_STATUS_TEXT, rfiStatusInput),
      deTrinh: buildStatusRows(SUBMITTAL_STATUS_ORDER, SUBMITTAL_STATUS_TEXT, submittalStatusInput),
    },
    theoDonVi: [...units.values()].sort(compareBottleneck),
    theoHangMucLyTrinh: [...locations.values()].sort(compareBottleneck),
    quaHan: overdueItems.slice(0, MAX_OVERDUE_ITEMS),
    xuHuongTuan,
    theoDuAn: [...projects.values()].sort(compareBottleneck),
  };
}
