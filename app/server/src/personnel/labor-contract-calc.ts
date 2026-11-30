// M19-2 (docs/52 mục 3.2, 4.2; PL-57, PL-61 — CHUA-DOI-CHIEU): hàm thuần của hợp đồng lao động.
// - Giá trị hiệu lực tại một ngày = hợp đồng + các phụ lục HIEU_LUC có hiệu lực từ ≤ ngày đó, áp theo thứ tự (hiệu lực từ, rồi
//   thời điểm lập) — cùng cách chọn phiên bản hiệu lực như effectiveVersionAt của M1.
// - Mỗi nhân viên tại một ngày chỉ một hợp đồng hiệu lực: khoảng [hiệu lực từ, ngày kết thúc thực tế] không được chồng nhau.
// - PL-57, PL-61: tham số để trống thì KHÔNG đánh giá (ghi "chưa có tham số — chờ pháp chế nhập"); có tham số thì cảnh báo,
//   không bao giờ chặn (quy tắc CHUA_DOI_CHIEU nên checkResult luôn hạ về CANH_BAO).
// Tiền là số nguyên đồng (bigint); quy đổi lương ngày, lương giờ ra tháng là phép nhân số nguyên, không làm tròn.
import { checkResult, type LegalRuleRow, type RuleCheck } from '../legal/rules.js';
import { daysBetween } from '../reminders/reminders.js';

export const PL57_RULE_CODE = 'PL-57-HOP-DONG-LAO-DONG';
export const PL61_RULE_CODE = 'PL-61-LUONG-TOI-THIEU-VUNG';
export const PL57_NO_PARAMS = 'Chưa có tham số — chờ pháp chế nhập (PL-57, CHUA-DOI-CHIEU).';
export const PL61_NO_PARAMS = 'Chưa có tham số — chờ pháp chế nhập (PL-61, CHUA-DOI-CHIEU).';
export const PRINT_TEMPLATE_NOTE = 'Mẫu hợp đồng do pháp chế 368 cung cấp — CHUA-DOI-CHIEU. Bản in mặc định chỉ là trang tóm tắt thông tin hợp đồng.';

export type SalaryUnitValue = 'THANG' | 'NGAY' | 'GIO';
export type ContractStatusValue = 'NHAP' | 'HIEU_LUC' | 'HET_HAN' | 'CHAM_DUT';
export type JobGroupValue = 'QUAN_LY' | 'KY_THUAT' | 'NGHIEP_VU' | 'CONG_NHAN';
export const JOB_GROUPS: readonly JobGroupValue[] = ['QUAN_LY', 'KY_THUAT', 'NGHIEP_VU', 'CONG_NHAN'];

export interface AllowanceLine {
  thanhPhan: string;
  soTien: bigint;
}

/** Nội dung thay đổi có cấu trúc của phụ lục. Trường không có = không đổi. */
export interface AmendmentChanges {
  luong?: bigint;
  donViLuong?: SalaryUnitValue;
  phuCap?: AllowanceLine[];
  chucDanhId?: string | null;
  noiLamViec?: string | null;
  duAnNoiLamViecId?: string | null;
  giaHanDen?: Date | null;
}

export interface ContractForTerms {
  effectiveFrom: Date;
  effectiveTo: Date | null;
  terminatedOn: Date | null;
  salaryAmount: bigint;
  salaryUnit: SalaryUnitValue;
  allowances: unknown;
  jobTitleId: string | null;
  workplaceText: string | null;
  workplaceProjectId: string | null;
}

export interface AmendmentForTerms {
  id: string;
  number: string;
  effectiveFrom: Date;
  createdAt: Date;
  status: 'NHAP' | 'HIEU_LUC';
  changes: unknown;
}

export interface ContractTerms {
  luong: bigint;
  donViLuong: SalaryUnitValue;
  phuCap: AllowanceLine[];
  chucDanhId: string | null;
  noiLamViec: string | null;
  duAnNoiLamViecId: string | null;
  /** Ngày kết thúc theo hợp đồng và phụ lục gia hạn (chưa tính chấm dứt); null = không thời hạn. */
  denNgay: Date | null;
  /** Số phụ lục đã áp, theo thứ tự. */
  phuLucDaAp: string[];
}

const UNITS: readonly SalaryUnitValue[] = ['THANG', 'NGAY', 'GIO'];
const MONEY = /^\d+$/;

function moneyOf(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value >= 0n ? value : null;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && MONEY.test(value)) return BigInt(value);
  return null;
}

/** Dòng phụ cấp lưu dạng JSON [{ thanhPhan, soTien: "chuỗi số nguyên đồng" }]; dòng hỏng bị bỏ. */
export function allowancesOf(value: unknown): AllowanceLine[] {
  if (!Array.isArray(value)) return [];
  const out: AllowanceLine[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { thanhPhan, soTien } = item as Record<string, unknown>;
    const amount = moneyOf(soTien);
    if (typeof thanhPhan !== 'string' || !thanhPhan.trim() || amount === null) continue;
    out.push({ thanhPhan: thanhPhan.trim(), soTien: amount });
  }
  return out;
}

export function allowancesJson(lines: readonly AllowanceLine[]): { thanhPhan: string; soTien: string }[] {
  return lines.map((l) => ({ thanhPhan: l.thanhPhan, soTien: l.soTien.toString() }));
}

function dateOf(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Đọc nội dung thay đổi của phụ lục từ JSON đã lưu. */
export function changesOf(value: unknown): AmendmentChanges {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const out: AmendmentChanges = {};
  if ('luong' in raw) {
    const amount = moneyOf(raw.luong);
    if (amount !== null) out.luong = amount;
  }
  if (typeof raw.donViLuong === 'string' && (UNITS as readonly string[]).includes(raw.donViLuong)) out.donViLuong = raw.donViLuong as SalaryUnitValue;
  if ('phuCap' in raw) out.phuCap = allowancesOf(raw.phuCap);
  if ('chucDanhId' in raw) out.chucDanhId = typeof raw.chucDanhId === 'string' ? raw.chucDanhId : null;
  if ('noiLamViec' in raw) out.noiLamViec = typeof raw.noiLamViec === 'string' ? raw.noiLamViec : null;
  if ('duAnNoiLamViecId' in raw) out.duAnNoiLamViecId = typeof raw.duAnNoiLamViecId === 'string' ? raw.duAnNoiLamViecId : null;
  if ('giaHanDen' in raw) out.giaHanDen = dateOf(raw.giaHanDen);
  return out;
}

export function changesJson(c: AmendmentChanges): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (c.luong !== undefined) out.luong = c.luong.toString();
  if (c.donViLuong !== undefined) out.donViLuong = c.donViLuong;
  if (c.phuCap !== undefined) out.phuCap = allowancesJson(c.phuCap);
  if (c.chucDanhId !== undefined) out.chucDanhId = c.chucDanhId;
  if (c.noiLamViec !== undefined) out.noiLamViec = c.noiLamViec;
  if (c.duAnNoiLamViecId !== undefined) out.duAnNoiLamViecId = c.duAnNoiLamViecId;
  if (c.giaHanDen !== undefined) out.giaHanDen = c.giaHanDen ? c.giaHanDen.toISOString().slice(0, 10) : null;
  return out;
}

/** Phụ lục đã hiệu lực, theo thứ tự áp. */
export function orderedAmendments<T extends AmendmentForTerms>(amendments: readonly T[]): T[] {
  return amendments
    .filter((a) => a.status === 'HIEU_LUC')
    .sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime() || a.createdAt.getTime() - b.createdAt.getTime() || a.number.localeCompare(b.number));
}

function applyChanges(terms: ContractTerms, number: string, c: AmendmentChanges): ContractTerms {
  return {
    luong: c.luong ?? terms.luong,
    donViLuong: c.donViLuong ?? terms.donViLuong,
    phuCap: c.phuCap ?? terms.phuCap,
    chucDanhId: c.chucDanhId !== undefined ? c.chucDanhId : terms.chucDanhId,
    noiLamViec: c.noiLamViec !== undefined ? c.noiLamViec : terms.noiLamViec,
    duAnNoiLamViecId: c.duAnNoiLamViecId !== undefined ? c.duAnNoiLamViecId : terms.duAnNoiLamViecId,
    denNgay: c.giaHanDen !== undefined ? c.giaHanDen : terms.denNgay,
    phuLucDaAp: [...terms.phuLucDaAp, number],
  };
}

function baseTerms(contract: ContractForTerms): ContractTerms {
  return {
    luong: contract.salaryAmount,
    donViLuong: contract.salaryUnit,
    phuCap: allowancesOf(contract.allowances),
    chucDanhId: contract.jobTitleId,
    noiLamViec: contract.workplaceText,
    duAnNoiLamViecId: contract.workplaceProjectId,
    denNgay: contract.effectiveTo,
    phuLucDaAp: [],
  };
}

/** Nội dung hợp đồng sau khi áp mọi phụ lục HIEU_LUC có hiệu lực từ ≤ ngày (không xét ngày có nằm trong thời hạn không). */
export function termsAsOf(contract: ContractForTerms, amendments: readonly AmendmentForTerms[], at: Date): ContractTerms {
  let terms = baseTerms(contract);
  for (const a of orderedAmendments(amendments)) {
    if (a.effectiveFrom.getTime() > at.getTime()) break;
    terms = applyChanges(terms, a.number, changesOf(a.changes));
  }
  return terms;
}

/** Ngày kết thúc thực tế: ngày chấm dứt nếu có, không thì ngày kết thúc sau phụ lục gia hạn cuối cùng; null = không thời hạn. */
export function contractEnd(contract: ContractForTerms, amendments: readonly AmendmentForTerms[]): Date | null {
  if (contract.terminatedOn) return contract.terminatedOn;
  let end = contract.effectiveTo;
  for (const a of orderedAmendments(amendments)) {
    const c = changesOf(a.changes);
    if (c.giaHanDen !== undefined) end = c.giaHanDen;
  }
  return end;
}

/** Giá trị hiệu lực tại ngày; null khi ngày nằm ngoài thời hạn của hợp đồng (trước hiệu lực, sau kết thúc hoặc chấm dứt). */
export function termsAt(contract: ContractForTerms, amendments: readonly AmendmentForTerms[], at: Date): ContractTerms | null {
  if (at.getTime() < contract.effectiveFrom.getTime()) return null;
  const terms = termsAsOf(contract, amendments, at);
  const end = contract.terminatedOn && (!terms.denNgay || contract.terminatedOn < terms.denNgay) ? contract.terminatedOn : terms.denNgay;
  if (end && at.getTime() > end.getTime()) return null;
  return terms;
}

export interface DateRange {
  from: Date;
  to: Date | null;
}

export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  const aEnd = a.to?.getTime() ?? Number.POSITIVE_INFINITY;
  const bEnd = b.to?.getTime() ?? Number.POSITIVE_INFINITY;
  return a.from.getTime() <= bEnd && b.from.getTime() <= aEnd;
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : 'không thời hạn');

/** Hợp đồng nào (đã hiệu lực, hết hạn hoặc chấm dứt) chồng ngày với khoảng mới; trả câu báo lỗi hoặc null. */
export function overlapProblem(range: DateRange, others: readonly { number: string; range: DateRange }[]): string | null {
  const hit = others.find((o) => rangesOverlap(range, o.range));
  if (!hit) return null;
  return `Nhân viên đã có hợp đồng ${hit.number} hiệu lực từ ${day(hit.range.from)} đến ${day(hit.range.to)}, chồng ngày với hợp đồng này (${day(range.from)} – ${day(range.to)}). Phải chấm dứt hoặc hết hạn hợp đồng cũ trước ngày hiệu lực của hợp đồng mới.`;
}

/** Cộng tháng theo lịch (UTC), ngày vượt cuối tháng thì lấy ngày cuối tháng. */
export function addMonths(date: Date, months: number): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(date.getUTCDate(), last)));
}

// ------------------------------------------------------------------ PL-57

export interface Pl57Params {
  soLanCoThoiHanLienTiepToiDa: number | null;
  thoiHanToiDaThang: number | null;
  thuViecToiDaNgayTheoNhom: Partial<Record<JobGroupValue, number>> | null;
}

const positiveInt = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null);

export function pl57ParamsOf(params: unknown): Pl57Params {
  const raw = params && typeof params === 'object' && !Array.isArray(params) ? (params as Record<string, unknown>) : {};
  let probation: Partial<Record<JobGroupValue, number>> | null = null;
  const byGroup = raw.thuViecToiDaNgayTheoNhom;
  if (byGroup && typeof byGroup === 'object' && !Array.isArray(byGroup)) {
    for (const g of JOB_GROUPS) {
      const v = positiveInt((byGroup as Record<string, unknown>)[g]);
      if (v !== null) (probation ??= {})[g] = v;
    }
  }
  return { soLanCoThoiHanLienTiepToiDa: positiveInt(raw.soLanCoThoiHanLienTiepToiDa), thoiHanToiDaThang: positiveInt(raw.thoiHanToiDaThang), thuViecToiDaNgayTheoNhom: probation };
}

export function hasPl57Params(p: Pl57Params): boolean {
  return p.soLanCoThoiHanLienTiepToiDa !== null || p.thoiHanToiDaThang !== null || p.thuViecToiDaNgayTheoNhom !== null;
}

export interface Pl57Input {
  coThoiHan: boolean;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  probation: boolean;
  probationFrom: Date | null;
  probationTo: Date | null;
  nhomChucDanh: JobGroupValue | null;
  /** Số hợp đồng có thời hạn liên tiếp tính cả hợp đồng này (consecutiveFixedTerm). */
  soLanCoThoiHanLienTiep: number;
}

/**
 * Số hợp đồng có thời hạn liên tiếp của một nhân viên tính đến hợp đồng đang xét (kể cả nó): đếm lùi từ hợp đồng đang xét qua các
 * hợp đồng đã ký trước đó (đã hiệu lực, hết hạn, chấm dứt) cho đến khi gặp hợp đồng không thời hạn. Hợp đồng đang xét không thời hạn → 0.
 */
export function consecutiveFixedTerm(current: { effectiveFrom: Date; coThoiHan: boolean }, earlier: readonly { effectiveFrom: Date; coThoiHan: boolean }[]): number {
  if (!current.coThoiHan) return 0;
  const before = earlier.filter((c) => c.effectiveFrom.getTime() < current.effectiveFrom.getTime()).sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
  let count = 1;
  for (const c of before) {
    if (!c.coThoiHan) break;
    count += 1;
  }
  return count;
}

/** Các trường hợp vượt tham số PL-57 (câu tiếng Việt). Tham số nào trống thì bỏ qua điều đó. */
export function pl57Breaches(input: Pl57Input, p: Pl57Params): string[] {
  const out: string[] = [];
  if (p.soLanCoThoiHanLienTiepToiDa !== null && input.coThoiHan && input.soLanCoThoiHanLienTiep > p.soLanCoThoiHanLienTiepToiDa) {
    out.push(`Đây là hợp đồng có thời hạn thứ ${input.soLanCoThoiHanLienTiep} liên tiếp, vượt số lần tối đa ${p.soLanCoThoiHanLienTiepToiDa} theo tham số.`);
  }
  if (p.thoiHanToiDaThang !== null && input.coThoiHan && input.effectiveTo) {
    const limit = addMonths(input.effectiveFrom, p.thoiHanToiDaThang);
    if (input.effectiveTo.getTime() >= limit.getTime()) out.push(`Thời hạn hợp đồng từ ${day(input.effectiveFrom)} đến ${day(input.effectiveTo)} vượt tối đa ${p.thoiHanToiDaThang} tháng theo tham số.`);
  }
  if (p.thuViecToiDaNgayTheoNhom && input.probation && input.probationFrom && input.probationTo && input.nhomChucDanh) {
    const max = p.thuViecToiDaNgayTheoNhom[input.nhomChucDanh];
    const days = daysBetween(input.probationFrom, input.probationTo) + 1;
    if (max !== undefined && days > max) out.push(`Thử việc ${days} ngày, vượt tối đa ${max} ngày của nhóm chức danh ${input.nhomChucDanh} theo tham số.`);
  }
  return out;
}

// ------------------------------------------------------------------ PL-61

export interface Pl61Params {
  mucTheoVung: Map<string, bigint> | null;
  apDungTuNgay: Date | null;
  vungTruSo: string | null;
  vungTheoDuAn: Map<string, string>;
  soNgayCongThang: number | null;
  soGioCongThang: number | null;
}

export function pl61ParamsOf(params: unknown): Pl61Params {
  const raw = params && typeof params === 'object' && !Array.isArray(params) ? (params as Record<string, unknown>) : {};
  let levels: Map<string, bigint> | null = null;
  if (raw.mucTheoVung && typeof raw.mucTheoVung === 'object' && !Array.isArray(raw.mucTheoVung)) {
    for (const [region, amount] of Object.entries(raw.mucTheoVung as Record<string, unknown>)) {
      const v = moneyOf(amount);
      if (v !== null && v > 0n) (levels ??= new Map()).set(region, v);
    }
  }
  const regions = new Map<string, string>();
  if (raw.vungTheoDuAn && typeof raw.vungTheoDuAn === 'object' && !Array.isArray(raw.vungTheoDuAn)) {
    for (const [projectId, region] of Object.entries(raw.vungTheoDuAn as Record<string, unknown>)) if (typeof region === 'string' && region) regions.set(projectId, region);
  }
  return {
    mucTheoVung: levels,
    apDungTuNgay: dateOf(raw.apDungTuNgay),
    vungTruSo: typeof raw.vungTruSo === 'string' && raw.vungTruSo ? raw.vungTruSo : null,
    vungTheoDuAn: regions,
    soNgayCongThang: positiveInt(raw.soNgayCongThang),
    soGioCongThang: positiveInt(raw.soGioCongThang),
  };
}

export type Pl61Result =
  | { kind: 'KHONG_THAM_SO'; message: string }
  | { kind: 'KHONG_DANH_GIA'; message: string }
  | { kind: 'DANH_GIA'; vung: string; luongThang: bigint; mucToiThieu: bigint; vuot: boolean; message: string };

/** Lương theo hợp đồng quy ra tháng so với mức tối thiểu của vùng nơi làm việc tại ngày `at`. */
export function pl61Evaluate(terms: { luong: bigint; donViLuong: SalaryUnitValue; duAnNoiLamViecId: string | null }, at: Date, p: Pl61Params): Pl61Result {
  if (!p.mucTheoVung) return { kind: 'KHONG_THAM_SO', message: PL61_NO_PARAMS };
  if (p.apDungTuNgay && at.getTime() < p.apDungTuNgay.getTime()) return { kind: 'KHONG_DANH_GIA', message: `Mức lương tối thiểu đã nhập áp dụng từ ${day(p.apDungTuNgay)}, sau ngày ${day(at)}.` };
  const region = terms.duAnNoiLamViecId ? p.vungTheoDuAn.get(terms.duAnNoiLamViecId) ?? null : p.vungTruSo;
  if (!region) return { kind: 'KHONG_DANH_GIA', message: terms.duAnNoiLamViecId ? 'Chưa nhập vùng của dự án nơi làm việc — chờ pháp chế, nhân sự nhập (PL-61).' : 'Chưa nhập vùng của trụ sở — chờ pháp chế, nhân sự nhập (PL-61).' };
  const level = p.mucTheoVung.get(region);
  if (level === undefined) return { kind: 'KHONG_DANH_GIA', message: `Chưa nhập mức lương tối thiểu của vùng ${region} (PL-61).` };
  let monthly: bigint;
  if (terms.donViLuong === 'THANG') monthly = terms.luong;
  else if (terms.donViLuong === 'NGAY') {
    if (p.soNgayCongThang === null) return { kind: 'KHONG_DANH_GIA', message: 'Chưa có số ngày công tháng để quy lương ngày ra tháng (PL-61).' };
    monthly = terms.luong * BigInt(p.soNgayCongThang);
  } else {
    if (p.soGioCongThang === null) return { kind: 'KHONG_DANH_GIA', message: 'Chưa có số giờ công tháng để quy lương giờ ra tháng (PL-61).' };
    monthly = terms.luong * BigInt(p.soGioCongThang);
  }
  const below = monthly < level;
  return {
    kind: 'DANH_GIA',
    vung: region,
    luongThang: monthly,
    mucToiThieu: level,
    vuot: below,
    // Câu báo không ghi số tiền (người không có LUONG_XEM vẫn thấy cảnh báo, không thấy lương).
    message: below ? `Lương theo hợp đồng quy ra tháng thấp hơn mức tối thiểu của vùng ${region}.` : `Lương quy ra tháng không thấp hơn mức tối thiểu của vùng ${region}.`,
  };
}

// ------------------------------------------------------------------ Gói kết quả cho màn hình

export interface RuleEvaluation {
  ma: 'PL-57' | 'PL-61';
  maQuyTac: string;
  coThamSo: boolean;
  thongBao: string | null;
  checks: RuleCheck[];
}

export function pl57Evaluation(rule: LegalRuleRow | null, input: Pl57Input): RuleEvaluation {
  const params = pl57ParamsOf(rule?.params);
  if (!rule || !hasPl57Params(params)) return { ma: 'PL-57', maQuyTac: PL57_RULE_CODE, coThamSo: false, thongBao: PL57_NO_PARAMS, checks: [] };
  const breaches = pl57Breaches(input, params);
  const checks = breaches.length
    ? breaches.map((b) => checkResult(PL57_RULE_CODE, rule, true, b))
    : [checkResult(PL57_RULE_CODE, rule, false, 'Hợp đồng không vượt các tham số đã nhập.')];
  return { ma: 'PL-57', maQuyTac: PL57_RULE_CODE, coThamSo: true, thongBao: null, checks };
}

export function pl61Evaluation(rule: LegalRuleRow | null, terms: { luong: bigint; donViLuong: SalaryUnitValue; duAnNoiLamViecId: string | null }, at: Date): RuleEvaluation {
  const result = pl61Evaluate(terms, at, pl61ParamsOf(rule?.params));
  if (!rule || result.kind === 'KHONG_THAM_SO') return { ma: 'PL-61', maQuyTac: PL61_RULE_CODE, coThamSo: false, thongBao: PL61_NO_PARAMS, checks: [] };
  if (result.kind === 'KHONG_DANH_GIA') return { ma: 'PL-61', maQuyTac: PL61_RULE_CODE, coThamSo: true, thongBao: result.message, checks: [] };
  return { ma: 'PL-61', maQuyTac: PL61_RULE_CODE, coThamSo: true, thongBao: null, checks: [checkResult(PL61_RULE_CODE, rule, result.vuot, result.message, { vung: result.vung })] };
}
