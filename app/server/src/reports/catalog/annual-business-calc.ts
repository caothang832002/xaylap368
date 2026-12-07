// M32-9 (docs/67 mục 4.5 điểm 1, mục 11 điểm 8, 9; kiểm thử mục 7 số 13–15): phần tính thuần của báo cáo
// "Tổng hợp sản xuất kinh doanh năm" (TONG_HOP_SXKD_NAM).
// - KHÔNG có công thức tiền mới ngoài các phép cộng trừ đặc tả đã định nghĩa (dở dang, nợ trên phiếu giá, còn lại); mọi khoản đầu vào lấy
//   đúng từ phân hệ gốc (dữ kiện sản lượng M21-3, giá trị kỳ thanh toán M4 theo số đã chụp, tạm ứng – hoàn ứng M4, thu tiền phân bổ M5).
// - Mọi cột tiền là giá trị SAU THUẾ (mục 11 điểm 9). Sản lượng M21-3 theo đơn giá hợp đồng (trước thuế) nên cộng thuế GTGT của hợp đồng
//   bằng đúng hàm `applyRate` và quy tắc làm tròn của hợp đồng như kỳ thanh toán M4 tính thuế; làm tròn MỘT lần trên từng ô
//   hợp đồng × tháng (như M21-3 chia liên danh theo tháng), rồi mới lấy phần 368. Hợp đồng chưa khai thuế suất: giữ nguyên, ghi chú.
// - Năm theo ngày Việt Nam của chứng từ (dữ kiện M21-3 đã theo ngày Việt Nam; kỳ thanh toán xếp năm theo ngày cuối kỳ).
import { BadRequestException } from '@nestjs/common';
import { applyRate, type Money, type RoundingRule } from '../../money/money.js';
import type { ActualMeasure, OutputFact } from '../../output/output-actual-calc.js';

export const ANNUAL_BUSINESS_REPORT_CODE = 'TONG_HOP_SXKD_NAM';

/** Nhóm dòng mặc định theo giai đoạn dự án (mục 4.5 điểm 1). Bố cục có thể đổi nhãn qua `nhomDong` (điều kiện là chính chuỗi này). */
export const GROUP_CONSTRUCTION = 'Các công trình đang thi công';
export const GROUP_OTHER = 'Công trình khác';

export interface AnnualParams {
  year: number;
  /** Ngày chốt số liệu (YYYY-MM-DD), trong năm `year`. */
  toIso: string;
  projectId: string | null;
  /** Mã đơn vị khu vực / đội thi công (lọc dự án theo `regionUnitId`, `teamUnitId` gồm cả đơn vị con). */
  khuVuc: string | null;
  doi: string | null;
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(raw: Record<string, unknown>, key: string): string | null {
  const v = raw[key];
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function validIso(iso: string): boolean {
  if (!ISO_RE.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/** Tham số: `nam` bắt buộc; `denNgay` mặc định hôm nay (kẹp vào trong năm), không quá 31/12 và không trước 01/01 của năm. */
export function parseAnnualParams(raw: Record<string, unknown>, todayIso: string): AnnualParams {
  const namRaw = str(raw, 'nam');
  const year = namRaw && /^\d{4}$/.test(namRaw) ? Number(namRaw) : NaN;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new BadRequestException('Năm báo cáo (nam) phải là số có 4 chữ số, ví dụ 2026.');
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const denNgay = str(raw, 'denNgay');
  let toIso: string;
  if (denNgay) {
    if (!validIso(denNgay)) throw new BadRequestException('Đến ngày (denNgay) phải có dạng YYYY-MM-DD.');
    if (denNgay > end) throw new BadRequestException(`Đến ngày không được quá 31/12/${year}.`);
    if (denNgay < start) throw new BadRequestException(`Đến ngày phải trong năm ${year}.`);
    toIso = denNgay;
  } else {
    toIso = todayIso < start ? start : todayIso > end ? end : todayIso;
  }
  const projectId = str(raw, 'projectId');
  if (projectId && !UUID_RE.test(projectId)) throw new BadRequestException('Mã dự án không hợp lệ.');
  const khuVuc = str(raw, 'khuVuc');
  const doi = str(raw, 'doi');
  if ((khuVuc && khuVuc.length > 50) || (doi && doi.length > 50)) throw new BadRequestException('Mã khu vực, mã đội tối đa 50 ký tự.');
  return { year, toIso, projectId, khuVuc, doi };
}

export function normalizedAnnualParams(p: AnnualParams): Record<string, unknown> {
  return {
    nam: p.year,
    denNgay: p.toIso,
    ...(p.projectId ? { projectId: p.projectId } : {}),
    ...(p.khuVuc ? { khuVuc: p.khuVuc } : {}),
    ...(p.doi ? { doi: p.doi } : {}),
  };
}

/** Giá trị sau thuế: cộng thuế GTGT của hợp đồng (làm tròn theo quy tắc hợp đồng, như kỳ thanh toán M4). Thuế suất trống = giữ nguyên. */
export function withVat(amount: Money, vatRateBp: number | null, rule: RoundingRule): Money {
  return vatRateBp === null ? amount : amount + applyRate(amount, vatRateBp, rule);
}

export interface YearSplit {
  before: Money;
  inYear: Money;
}

/**
 * Sản lượng của MỘT hợp đồng theo thước đo `measure`, ngày ≤ `toIso`: cộng theo tháng, cộng thuế trên từng ô tháng, lấy phần 368
 * của từng ô (như M21-3 chia liên danh theo tháng), rồi xếp vào "đến hết năm trước" hay "trong năm".
 */
export function outputSplit(facts: readonly OutputFact[], measure: ActualMeasure, yearStartIso: string, toIso: string, gross: (amount: Money) => Money, share: (amount: Money) => Money): YearSplit {
  const byMonth = new Map<string, Money>();
  for (const f of facts) {
    if (f.measure !== measure || f.date > toIso) continue;
    const key = f.date.slice(0, 7);
    byMonth.set(key, (byMonth.get(key) ?? 0n) + f.amount);
  }
  const out: YearSplit = { before: 0n, inYear: 0n };
  const yearMonth = yearStartIso.slice(0, 7);
  for (const [month, raw] of byMonth) {
    const own = share(gross(raw));
    if (month < yearMonth) out.before += own;
    else out.inYear += own;
  }
  return out;
}

/** Các khoản có ngày (kỳ thanh toán, tạm ứng, hoàn ứng): lấy phần 368 của từng khoản, xếp theo năm; ngày sau `toIso` bỏ qua. */
export function splitByYear(items: readonly { date: string; amount: Money }[], yearStartIso: string, toIso: string, share: (amount: Money) => Money): YearSplit {
  const out: YearSplit = { before: 0n, inYear: 0n };
  for (const item of items) {
    if (item.date > toIso) continue;
    const own = share(item.amount);
    if (item.date < yearStartIso) out.before += own;
    else out.inYear += own;
  }
  return out;
}

export const addSplit = (a: YearSplit, b: YearSplit): YearSplit => ({ before: a.before + b.before, inYear: a.inYear + b.inYear });
export const ZERO_SPLIT: YearSplit = { before: 0n, inYear: 0n };

/** Số đã cộng của một dự án (mọi hợp đồng nhận thầu, phần 368, sau thuế). */
export interface ProjectFigures {
  /** Giá hợp đồng theo phiên bản hiệu lực tại `denNgay`; null khi không hợp đồng nào có phiên bản hiệu lực. */
  contractValue: Money | null;
  output: YearSplit;
  revenue: YearSplit;
  advanceIn: YearSplit;
  advanceOut: YearSplit;
  /** Tiền đã thu (đến `denNgay`) phân bổ vào các kỳ đã tính doanh thu. */
  collected: Money;
}

export interface SummaryValues {
  giaTriHopDong: Money | null;
  slDenHetNamTruoc: Money;
  slTrongNam: Money;
  slTichLuy: Money;
  dtDenHetNamTruoc: Money;
  dtTrongNam: Money;
  dtTichLuy: Money;
  tuDauKy: Money;
  tuTrongNam: Money;
  huTrongNam: Money;
  tuConLai: Money;
  conLaiChuaThiCong: Money | null;
  doDang: Money;
  noPhieuGia: Money;
}

/** Các cột dẫn xuất theo đúng định nghĩa đặc tả (mục 4.5 điểm 1; mục 11 điểm 9 đã bỏ cột khấu trừ khác). */
export function summaryValues(f: ProjectFigures): SummaryValues {
  const slTichLuy = f.output.before + f.output.inYear;
  const dtTichLuy = f.revenue.before + f.revenue.inYear;
  const tuDauKy = f.advanceIn.before - f.advanceOut.before;
  return {
    giaTriHopDong: f.contractValue,
    slDenHetNamTruoc: f.output.before,
    slTrongNam: f.output.inYear,
    slTichLuy,
    dtDenHetNamTruoc: f.revenue.before,
    dtTrongNam: f.revenue.inYear,
    dtTichLuy,
    tuDauKy,
    tuTrongNam: f.advanceIn.inYear,
    huTrongNam: f.advanceOut.inYear,
    tuConLai: tuDauKy + f.advanceIn.inYear - f.advanceOut.inYear,
    conLaiChuaThiCong: f.contractValue === null ? null : f.contractValue - slTichLuy,
    doDang: slTichLuy - dtTichLuy,
    noPhieuGia: dtTichLuy - f.collected,
  };
}

/** Phần vạn → chữ phần trăm kiểu Việt Nam: 500 → "5%", 250 → "2,5%", 1234 → "12,34%". */
export function percentText(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = Math.abs(bp % 100);
  if (frac === 0) return `${whole}%`;
  return `${whole},${String(frac).padStart(2, '0').replace(/0$/, '')}%`;
}

/**
 * Cột BHQT (mục 11 điểm 8): tỷ lệ giữ lại của các hợp đồng nhận thầu. Hợp đồng không khai giữ lại tính 0%.
 * Một mức → "5%"; nhiều mức → "Nhiều mức (5%, 3%)" (bấm ô xem từng hợp đồng); không có hợp đồng → chuỗi rỗng.
 */
export function retentionText(rates: readonly (number | null)[]): string {
  if (!rates.length) return '';
  const distinct = [...new Set(rates.map((r) => r ?? 0))];
  if (distinct.length === 1) return percentText(distinct[0]!);
  return `Nhiều mức (${distinct.map(percentText).join(', ')})`;
}

/** Nhóm dòng theo giai đoạn dự án: `THI_CONG` → "Các công trình đang thi công", còn lại → "Công trình khác". */
export function groupOf(phaseCode: string | null, constructionCode: string): string {
  return phaseCode === constructionCode ? GROUP_CONSTRUCTION : GROUP_OTHER;
}

/** Dòng tổng = cộng đúng các ô của các dòng (ô trống vì che theo quyền không cộng) — bằng tổng Excel theo bố cục. */
export function totalsOf(rows: readonly { o: Record<string, unknown> }[], columns: readonly string[]): Record<string, Money> {
  const out: Record<string, Money> = {};
  for (const c of columns) {
    let sum = 0n;
    for (const r of rows) {
      const v = r.o[c];
      if (typeof v === 'bigint') sum += v;
    }
    out[c] = sum;
  }
  return out;
}
