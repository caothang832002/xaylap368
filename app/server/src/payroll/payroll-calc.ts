// M19-5 (docs/52 mục 3.5, 4.6; PL-59, PL-60 — CHUA-DOI-CHIEU): hàm thuần của bảng lương.
// - Tiền là số nguyên đồng (bigint); công là phần vạn. Mọi phép chia qua module tiền (roundMoney) hoặc phân số bigint, làm tròn MỘT lần
//   ở kết quả từng thành phần theo chế độ làm tròn của thành phần (mặc định đến đồng, nửa lên).
// - THEO_CONG: số tiền × công tính lương ÷ công chuẩn. Hợp đồng (hoặc phụ lục) đổi giữa tháng: chia theo công trước và sau ngày đổi —
//   cộng (số tiền đoạn i × công đoạn i) rồi chia công chuẩn, làm tròn một lần (cách chia do phần mềm chọn, ghi trên phiếu).
// - CO_DINH_THEO_HD: lấy giá trị của đoạn hợp đồng CUỐI trong tháng (không chia theo công).
// - Thành phần theo luật (THEO_QUY_TAC_PHAP_LY): phần mềm KHÔNG tự quyết số tiền khi quy tắc chưa PHAP_CHE_XAC_NHAN — nguồn NHAP_TAY,
//   có tham số thì kèm giá trị gợi ý; chỉ quy tắc PHAP_CHE_XAC_NHAN (và đủ tham số) mới tính tự động (nguồn TINH).
import { allowancesOf, termsAt, type AllowanceLine, type AmendmentForTerms, type ContractForTerms, type SalaryUnitValue } from '../personnel/labor-contract-calc.js';
import { FULL_BP, isoDay, monthDays, type SummaryDay } from '../personnel/attendance-calc.js';
import type { AttendanceSymbol, LaborContractType } from '../personnel/hr-config.js';
import { roundMoney, type RoundingRule } from '../money/money.js';
import { evaluate, ExpressionError, parseExpression, rat, ratAdd, ratMul, roundRational, type Rational } from './payroll-expression.js';

export const PL59_RULE_CODE = 'PL-59-BAO-HIEM-BAT-BUOC';
export const PL60_RULE_CODE = 'PL-60-THUE-TNCN';
export const PAYROLL_LEGAL_RULES = [PL59_RULE_CODE, PL60_RULE_CODE] as const;
export const LEGAL_BANNER = 'Các khoản bảo hiểm, thuế đang nhập tay hoặc theo gợi ý chưa được pháp chế xác nhận.';

export type ComponentKind = 'THU_NHAP' | 'KHAU_TRU' | 'DONG_GOP_CONG_TY';
export type CalcMethod = 'CO_DINH_THEO_HD' | 'THEO_CONG' | 'THEO_GIO' | 'NHAP_TAY' | 'NHAP_TEP' | 'CONG_THUC_NOI_BO' | 'THEO_QUY_TAC_PHAP_LY' | 'KPI';
export type ItemSource = 'TINH' | 'NHAP_TAY' | 'GOI_Y_CHUA_XAC_NHAN' | 'NHAP_TEP';
export type HourKind = 'THUONG' | 'NGAY_NGHI' | 'NGAY_LE' | 'TONG';
export const HOUR_KINDS: readonly HourKind[] = ['THUONG', 'NGAY_NGHI', 'NGAY_LE', 'TONG'];

/** Biến công dùng được trong biểu thức (ngoài mã thành phần tính trước). Mã thành phần không được trùng các tên này. */
export const EXPRESSION_VARIABLES = ['CONG', 'CONG_CHUAN', 'LUONG_HD'] as const;
export const RESERVED_CODES = new Set<string>([...EXPRESSION_VARIABLES, 'MIN', 'MAX']);
export const COMPONENT_CODE = /^[A-Z][A-Z0-9_]{0,39}$/;

export interface ComponentDef {
  id: string;
  code: string;
  name: string;
  kind: ComponentKind;
  method: CalcMethod;
  contractItem: string | null;
  amount: bigint | null;
  hourKind: string | null;
  expression: string | null;
  legalRuleCode: string | null;
  legalPart: string | null;
  taxable: boolean;
  insurable: boolean;
  seq: number;
  rounding: RoundingRule;
}

/** Kiểm cấu hình một thành phần so với các thành phần tính trước (thứ tự nhỏ hơn). Trả câu lỗi hoặc null. */
export function componentProblem(c: Omit<ComponentDef, 'id'>, earlierCodes: readonly string[]): string | null {
  if (!COMPONENT_CODE.test(c.code)) return 'Mã thành phần chỉ gồm chữ in hoa không dấu, số, gạch dưới, bắt đầu bằng chữ (tối đa 40 ký tự).';
  if (RESERVED_CODES.has(c.code)) return `Mã "${c.code}" trùng tên biến dành sẵn (${[...RESERVED_CODES].join(', ')}).`;
  if (c.rounding.unit <= 0n) return 'Đơn vị làm tròn phải lớn hơn 0.';
  switch (c.method) {
    case 'CO_DINH_THEO_HD':
      if (!contractItemValid(c.contractItem)) return 'Cần khoản lấy từ hợp đồng: LUONG hoặc PHU_CAP:<tên phụ cấp>.';
      break;
    case 'THEO_CONG':
      if (c.contractItem === null && (c.amount === null || c.amount < 0n)) return 'THEO_CONG cần khoản lấy từ hợp đồng hoặc số tiền một tháng.';
      if (c.contractItem !== null && !contractItemValid(c.contractItem)) return 'Khoản lấy từ hợp đồng phải là LUONG hoặc PHU_CAP:<tên phụ cấp>.';
      break;
    case 'THEO_GIO':
      if (c.amount === null || c.amount < 0n) return 'THEO_GIO cần đơn giá một giờ.';
      if (!c.hourKind || !(HOUR_KINDS as readonly string[]).includes(c.hourKind)) return `THEO_GIO cần loại giờ: ${HOUR_KINDS.join(', ')}.`;
      break;
    case 'CONG_THUC_NOI_BO':
      if (!c.expression) return 'Cần biểu thức.';
      try {
        parseExpression(c.expression, new Set([...earlierCodes, ...EXPRESSION_VARIABLES]));
      } catch (e) {
        return e instanceof ExpressionError ? `Biểu thức không hợp lệ: ${e.message}` : 'Biểu thức không hợp lệ.';
      }
      break;
    case 'THEO_QUY_TAC_PHAP_LY':
      if (!c.legalRuleCode || !(PAYROLL_LEGAL_RULES as readonly string[]).includes(c.legalRuleCode)) return `Cần mã quy tắc: ${PAYROLL_LEGAL_RULES.join(', ')}.`;
      if (c.legalRuleCode === PL59_RULE_CODE && !c.legalPart) return 'Thành phần theo PL-59 cần phần (khóa tỷ lệ trong tham số quy tắc, ví dụ NGUOI_LAO_DONG, CONG_TY).';
      if (c.legalRuleCode === PL60_RULE_CODE && c.kind !== 'KHAU_TRU') return 'Thuế thu nhập cá nhân (PL-60) phải là khoản khấu trừ.';
      break;
    case 'KPI':
      if (c.kind !== 'THU_NHAP') return 'Thưởng theo KPI (cách tính KPI) phải là khoản thu nhập.';
      break;
    default:
      break;
  }
  return null;
}

function contractItemValid(item: string | null): boolean {
  return item === 'LUONG' || (item !== null && /^PHU_CAP:.+/.test(item));
}

// ------------------------------------------------------------------ Đoạn hợp đồng trong tháng

export interface ContractWithAmendments extends ContractForTerms {
  id: string;
  number: string;
  contractType: string;
  status: string;
  insuranceSalary: bigint | null;
  amendments: readonly AmendmentForTerms[];
}

export interface ContractSegment {
  hopDongId: string;
  so: string;
  tu: string;
  den: string;
  luong: bigint;
  donViLuong: SalaryUnitValue;
  phuCap: AllowanceLine[];
  luongDongBaoHiem: bigint | null;
  tinhBaoHiem: boolean;
  phuLucDaAp: string[];
  /** Công tính lương trong đoạn, phần vạn. */
  cong: number;
}

/**
 * Chia tháng thành các đoạn liên tiếp có cùng hợp đồng và cùng nội dung lương (hợp đồng + phụ lục hiệu lực). Ngày không thuộc hợp đồng
 * nào thì không vào đoạn nào. Hợp đồng NHAP không tính.
 */
export function contractSegments(month: Date, contracts: readonly ContractWithAmendments[], types: readonly LaborContractType[]): ContractSegment[] {
  const out: ContractSegment[] = [];
  const live = contracts.filter((c) => c.status !== 'NHAP');
  for (const iso of monthDays(month)) {
    const at = new Date(`${iso}T00:00:00.000Z`);
    let hit: { c: ContractWithAmendments; terms: NonNullable<ReturnType<typeof termsAt>> } | null = null;
    for (const c of live) {
      const terms = termsAt(c, c.amendments, at);
      if (terms) { hit = { c, terms }; break; }
    }
    if (!hit) continue;
    const key = `${hit.c.id}|${hit.terms.luong}|${hit.terms.donViLuong}|${JSON.stringify(hit.terms.phuCap.map((p) => [p.thanhPhan, p.soTien.toString()]))}`;
    const last = out[out.length - 1];
    const lastKey = last ? `${last.hopDongId}|${last.luong}|${last.donViLuong}|${JSON.stringify(last.phuCap.map((p) => [p.thanhPhan, p.soTien.toString()]))}` : null;
    const prevDay = isoDay(new Date(at.getTime() - 86_400_000));
    if (last && lastKey === key && last.den === prevDay) {
      last.den = iso;
      last.phuLucDaAp = hit.terms.phuLucDaAp;
      continue;
    }
    const type = types.find((t) => t.ma === hit.c.contractType);
    out.push({
      hopDongId: hit.c.id,
      so: hit.c.number,
      tu: iso,
      den: iso,
      luong: hit.terms.luong,
      donViLuong: hit.terms.donViLuong,
      phuCap: hit.terms.phuCap,
      luongDongBaoHiem: hit.c.insuranceSalary,
      tinhBaoHiem: type?.tinhBaoHiemBatBuoc ?? false,
      phuLucDaAp: hit.terms.phuLucDaAp,
      cong: 0,
    });
  }
  return out;
}

/** Công tính lương từng ngày (phần vạn): công thực tế (đi làm, công tác, thẻ M13) và nghỉ có lương — cùng cách phân loại của bảng công. */
export function payableDays(days: readonly SummaryDay[], symbols: readonly AttendanceSymbol[]): Map<string, number> {
  const bySymbol = new Map(symbols.map((s) => [s.ma, s]));
  const out = new Map<string, number>();
  for (const d of days) {
    if (d.cong <= 0) continue;
    if (d.nguon === 'THE_CHAM_CONG') { out.set(d.ngay, (out.get(d.ngay) ?? 0) + d.cong); continue; }
    const s = d.kyHieu ? bySymbol.get(d.kyHieu) : undefined;
    if (!s || s.loai === 'NGHI_KHONG_LUONG') continue;
    if (s.loai === 'DI_LAM' || s.loai === 'CONG_TAC' || s.tinhLuong) out.set(d.ngay, (out.get(d.ngay) ?? 0) + d.cong);
  }
  return out;
}

/** Gán công tính lương vào từng đoạn; trả công ngoài mọi đoạn hợp đồng (có công mà không có hợp đồng hiệu lực ngày đó). */
export function assignUnits(segments: ContractSegment[], payable: ReadonlyMap<string, number>): { outsideBp: number; outsideDays: string[] } {
  let outsideBp = 0;
  const outsideDays: string[] = [];
  for (const [iso, bp] of payable) {
    const seg = segments.find((s) => s.tu <= iso && iso <= s.den);
    if (seg) seg.cong += bp;
    else { outsideBp += bp; outsideDays.push(iso); }
  }
  outsideDays.sort();
  return { outsideBp, outsideDays };
}

// ------------------------------------------------------------------ Thành phần theo luật (gợi ý)

export interface LegalRuleInput {
  code: string;
  version: number;
  legalStatus: string;
  params: unknown;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const intOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
const moneyOrNull = (v: unknown): bigint | null => {
  if (typeof v === 'string' && /^\d+$/.test(v)) return BigInt(v);
  if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) return BigInt(v);
  return null;
};

/**
 * PL-59: tham số { tyLePhanVanTheoPhan: { "<phần>": phần vạn }, mucTranCanCuDong: đồng | null }. Tham số trống (chưa có tỷ lệ của phần)
 * thì không gợi ý (null). Căn cứ đóng = lương đóng bảo hiểm của hợp đồng nếu có, không thì tổng các thành phần thu nhập có cờ "tính vào
 * lương đóng bảo hiểm"; có mức trần thì lấy nhỏ hơn. Không thuộc diện (cờ của loại hợp đồng) thì 0.
 */
export function pl59Suggestion(params: unknown, part: string | null, base: bigint, applicable: boolean, rule: RoundingRule): bigint | null {
  const p = obj(params);
  const rate = part ? intOrNull(obj(p.tyLePhanVanTheoPhan)[part]) : null;
  if (rate === null) return null;
  if (!applicable) return 0n;
  const cap = moneyOrNull(p.mucTranCanCuDong);
  const b = cap !== null && base > cap ? cap : base;
  return roundMoney(b * BigInt(rate), 10_000n, rule);
}

export interface TaxBracket {
  /** Thu nhập tính thuế đến (đồng); null = phần còn lại. */
  den: bigint | null;
  tyLePhanVan: number;
}

export function taxBracketsOf(value: unknown): TaxBracket[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const out: TaxBracket[] = [];
  for (const item of value) {
    const o = obj(item);
    const rate = intOrNull(o.tyLePhanVan);
    const den = o.den === null || o.den === undefined ? null : moneyOrNull(o.den);
    if (rate === null || (o.den !== null && o.den !== undefined && den === null)) return null;
    out.push({ den, tyLePhanVan: rate });
  }
  return out;
}

/**
 * PL-60: tham số { giamTruBanThan, giamTruMoiNguoiPhuThuoc (đồng), bieuThue: [{ den, tyLePhanVan }] }. Thiếu một trong ba thì không
 * gợi ý. Thu nhập tính thuế = thu nhập chịu thuế − khoản bảo hiểm người lao động (thành phần khấu trừ theo PL-59) − giảm trừ; âm thì 0.
 * Thuế lũy tiến từng phần, cộng phân số rồi làm tròn MỘT lần.
 */
export function pl60Suggestion(params: unknown, taxableIncome: bigint, insuranceDeduction: bigint, dependents: number, rule: RoundingRule): bigint | null {
  const p = obj(params);
  const self = moneyOrNull(p.giamTruBanThan);
  const perDependent = moneyOrNull(p.giamTruMoiNguoiPhuThuoc);
  const brackets = taxBracketsOf(p.bieuThue);
  if (self === null || perDependent === null || brackets === null) return null;
  let assessable = taxableIncome - insuranceDeduction - self - BigInt(Math.max(0, dependents)) * perDependent;
  if (assessable <= 0n) return 0n;
  let numerator = 0n;
  let lower = 0n;
  for (const b of brackets) {
    if (assessable <= 0n) break;
    const width = b.den === null ? assessable : b.den - lower;
    if (width <= 0n) continue;
    const portion = assessable < width ? assessable : width;
    numerator += portion * BigInt(b.tyLePhanVan);
    assessable -= portion;
    if (b.den !== null) lower = b.den;
  }
  return roundMoney(numerator, 10_000n, rule);
}

// ------------------------------------------------------------------ Tính một dòng lương

export interface WorkInput {
  payBp: number;
  standardBp: number;
  overtime: Record<'THUONG' | 'NGAY_NGHI' | 'NGAY_LE', number>;
  dependents: number;
}

export interface ExistingItem {
  amount: bigint | null;
  source: ItemSource;
  /** Đã có người sửa tay (nhập số, lấy gợi ý): giữ nguyên khi tính lại. */
  edited: boolean;
  /** M20-6c: gợi ý đã lưu (thành phần nguồn KPI giữ gợi ý thưởng đã lấy khi tính lại). */
  suggestedAmount?: bigint | null;
}

export interface ItemResult {
  componentId: string;
  code: string;
  amount: bigint | null;
  source: ItemSource;
  suggestedAmount: bigint | null;
  ruleCode: string | null;
  ruleVersion: number | null;
  /** Giải thích ngắn (in trên phiếu): cách chia theo công, quy tắc chưa xác nhận… */
  note: string | null;
}

export interface PayrollConfigLite {
  soGioMotCong: number;
}

function contractValue(seg: ContractSegment, item: string): bigint {
  if (item === 'LUONG') return seg.luong;
  const name = item.slice('PHU_CAP:'.length);
  return seg.phuCap.find((p) => p.thanhPhan === name)?.soTien ?? 0n;
}

/** Số tiền × công ÷ công chuẩn theo từng đoạn (lương ngày: × công; lương giờ: × công × giờ một công), cộng phân số, làm tròn một lần. */
function byWork(segments: readonly ContractSegment[], item: string | null, fixed: bigint | null, work: WorkInput, cfg: PayrollConfigLite, rule: RoundingRule): { amount: bigint; note: string | null } {
  if (item === null) {
    if (work.standardBp <= 0) return { amount: 0n, note: 'Công chuẩn bằng 0.' };
    return { amount: roundMoney((fixed ?? 0n) * BigInt(work.payBp), BigInt(work.standardBp), rule), note: null };
  }
  let sum: Rational = rat(0n);
  for (const s of segments) {
    const value = contractValue(s, item);
    if (s.donViLuong === 'THANG') {
      if (work.standardBp <= 0) continue;
      sum = ratAdd(sum, rat(value * BigInt(s.cong), BigInt(work.standardBp)));
    } else if (s.donViLuong === 'NGAY') {
      sum = ratAdd(sum, rat(value * BigInt(s.cong), BigInt(FULL_BP)));
    } else {
      sum = ratAdd(sum, ratMul(rat(value * BigInt(s.cong), BigInt(FULL_BP)), rat(BigInt(cfg.soGioMotCong))));
    }
  }
  const note = segments.length > 1 ? `Hợp đồng đổi trong tháng: chia theo công từng đoạn (${segments.map((s) => `${s.tu}…${s.den}: ${s.cong / FULL_BP} công`).join('; ')}), cộng rồi làm tròn một lần.` : null;
  return { amount: roundRational(sum, rule), note };
}

/**
 * Tính giá trị các thành phần (theo thứ tự) cho một dòng lương. Mục đã sửa tay (`edited`) giữ nguyên số. Biểu thức tham chiếu mục còn
 * trống thì coi là 0. Trả danh sách mục theo thứ tự thành phần.
 */
export function computeLine(
  components: readonly ComponentDef[],
  segments: readonly ContractSegment[],
  work: WorkInput,
  existing: ReadonlyMap<string, ExistingItem>,
  rules: ReadonlyMap<string, LegalRuleInput | null>,
  cfg: PayrollConfigLite,
): ItemResult[] {
  const sorted = [...components].sort((a, b) => a.seq - b.seq || a.code.localeCompare(b.code));
  const values = new Map<string, bigint>();
  const out: ItemResult[] = [];
  const last = segments[segments.length - 1] ?? null;
  for (const c of sorted) {
    const prev = existing.get(c.id);
    const res: ItemResult = { componentId: c.id, code: c.code, amount: null, source: 'TINH', suggestedAmount: null, ruleCode: null, ruleVersion: null, note: null };
    switch (c.method) {
      case 'CO_DINH_THEO_HD':
        res.amount = last && c.contractItem ? contractValue(last, c.contractItem) : 0n;
        if (segments.length > 1) res.note = `Hợp đồng đổi trong tháng: lấy theo đoạn cuối (${last!.tu}…${last!.den}).`;
        break;
      case 'THEO_CONG': {
        const r = byWork(segments, c.contractItem, c.amount, work, cfg, c.rounding);
        res.amount = r.amount;
        res.note = r.note;
        break;
      }
      case 'THEO_GIO': {
        const minutes = c.hourKind === 'TONG' ? work.overtime.THUONG + work.overtime.NGAY_NGHI + work.overtime.NGAY_LE : work.overtime[(c.hourKind ?? 'THUONG') as 'THUONG'] ?? 0;
        res.amount = roundMoney((c.amount ?? 0n) * BigInt(minutes), 60n, c.rounding);
        break;
      }
      case 'NHAP_TAY':
      case 'NHAP_TEP':
        res.source = c.method === 'NHAP_TEP' ? 'NHAP_TEP' : 'NHAP_TAY';
        res.amount = prev?.amount ?? null;
        break;
      case 'KPI':
        // M20-6c: giá trị do "lấy gợi ý thưởng từ KPI" ghi (nguồn GOI_Y_CHUA_XAC_NHAN hoặc TINH); tính lại giữ nguyên số, nguồn, gợi ý.
        res.amount = prev?.amount ?? null;
        res.source = prev && prev.amount !== null ? prev.source : 'NHAP_TAY';
        res.suggestedAmount = prev?.suggestedAmount ?? null;
        if (!prev || prev.amount === null) res.note = 'Chưa lấy gợi ý thưởng từ KPI.';
        break;
      case 'CONG_THUC_NOI_BO': {
        const env = new Map<string, Rational>(sorted.filter((x) => x.seq < c.seq || (x.seq === c.seq && x.code < c.code)).map((x) => [x.code, rat(values.get(x.code) ?? 0n)]));
        env.set('CONG', rat(BigInt(work.payBp), BigInt(FULL_BP)));
        env.set('CONG_CHUAN', rat(BigInt(work.standardBp), BigInt(FULL_BP)));
        env.set('LUONG_HD', rat(last?.luong ?? 0n));
        try {
          res.amount = roundRational(evaluate(parseExpression(c.expression ?? '', new Set(env.keys())).ast, env), c.rounding);
        } catch (e) {
          res.amount = null;
          res.source = 'NHAP_TAY';
          res.note = e instanceof ExpressionError ? `Không tính được biểu thức: ${e.message}` : 'Không tính được biểu thức.';
        }
        break;
      }
      case 'THEO_QUY_TAC_PHAP_LY': {
        const rule = c.legalRuleCode ? rules.get(c.legalRuleCode) ?? null : null;
        res.ruleCode = c.legalRuleCode;
        res.ruleVersion = rule?.version ?? null;
        let suggestion: bigint | null = null;
        if (rule && c.legalRuleCode === PL59_RULE_CODE) {
          const insurable = sorted.filter((x) => x.kind === 'THU_NHAP' && x.insurable && x.seq <= c.seq && x.id !== c.id).reduce((s, x) => s + (values.get(x.code) ?? 0n), 0n);
          const base = last?.luongDongBaoHiem ?? insurable;
          suggestion = pl59Suggestion(rule.params, c.legalPart, base, last?.tinhBaoHiem ?? false, c.rounding);
        } else if (rule && c.legalRuleCode === PL60_RULE_CODE) {
          const taxable = sorted.filter((x) => x.kind === 'THU_NHAP' && x.taxable && x.id !== c.id).reduce((s, x) => s + (values.get(x.code) ?? 0n), 0n);
          const insurance = sorted.filter((x) => x.kind === 'KHAU_TRU' && x.legalRuleCode === PL59_RULE_CODE && x.id !== c.id).reduce((s, x) => s + (values.get(x.code) ?? 0n), 0n);
          suggestion = pl60Suggestion(rule.params, taxable, insurance, work.dependents, c.rounding);
        }
        res.suggestedAmount = suggestion;
        if (rule && rule.legalStatus === 'PHAP_CHE_XAC_NHAN' && suggestion !== null) {
          res.amount = suggestion;
          res.source = 'TINH';
        } else {
          res.source = 'NHAP_TAY';
          res.amount = null;
          res.note = !rule ? 'Chưa có quy tắc pháp lý áp dụng — nhập tay.' : suggestion === null ? 'Quy tắc chưa có tham số — nhập tay.' : 'Quy tắc chưa được pháp chế xác nhận — nhập tay hoặc lấy gợi ý.';
        }
        break;
      }
    }
    // Mục đã sửa tay: giữ số và nguồn đã ghi (gợi ý vẫn cập nhật để người lập thấy).
    if (prev?.edited) {
      res.amount = prev.amount;
      res.source = prev.source;
    }
    if (res.amount !== null) values.set(c.code, res.amount);
    out.push(res);
  }
  return out;
}

export interface LineTotals {
  grossIncome: bigint;
  totalDeduction: bigint;
  advanceDeduction: bigint;
  netPay: bigint;
  employerContribution: bigint;
}

/** Tổng thu nhập, tổng khấu trừ (gồm tạm ứng lương trừ vào kỳ), thực lĩnh, phần công ty đóng. Mục trống tính 0. */
export function lineTotals(items: readonly { componentId: string; amount: bigint | null }[], kinds: ReadonlyMap<string, ComponentKind>, advance: bigint): LineTotals {
  let gross = 0n;
  let deduct = 0n;
  let employer = 0n;
  for (const it of items) {
    const v = it.amount ?? 0n;
    const k = kinds.get(it.componentId);
    if (k === 'THU_NHAP') gross += v;
    else if (k === 'KHAU_TRU') deduct += v;
    else if (k === 'DONG_GOP_CONG_TY') employer += v;
  }
  const totalDeduction = deduct + advance;
  return { grossIncome: gross, totalDeduction, advanceDeduction: advance, netPay: gross - totalDeduction, employerContribution: employer };
}

// ------------------------------------------------------------------ Kiểm tra trước khi trình

export interface CheckLine {
  employeeId: string;
  ma: string;
  hoTen: string;
  netPay: bigint;
  /** Mục theo luật còn trống. */
  legalEmpty: string[];
  noWork: boolean;
  outsideDays: string[];
}

export interface CheckResult {
  chan: { loai: string; nhanVienId: string | null; noiDung: string }[];
  canhBao: { loai: string; nhanVienId: string | null; noiDung: string }[];
}

/**
 * Chặn: thực lĩnh âm; có công mà không có hợp đồng hiệu lực. Cảnh báo: có hợp đồng mà không có dòng công; thành phần theo luật còn trống;
 * tạm ứng lương đã duyệt chưa trừ; công ngày ngoài thời hạn hợp đồng.
 */
export function preSubmitChecks(lines: readonly CheckLine[], workWithoutContract: readonly { employeeId: string; ma: string; hoTen: string; payBp: number }[], pendingAdvances: readonly { employeeId: string; ma: string; hoTen: string; amount: bigint }[]): CheckResult {
  const out: CheckResult = { chan: [], canhBao: [] };
  for (const l of lines) {
    if (l.netPay < 0n) out.chan.push({ loai: 'THUC_LINH_AM', nhanVienId: l.employeeId, noiDung: `${l.ma} — ${l.hoTen}: thực lĩnh âm.` });
    if (l.noWork) out.canhBao.push({ loai: 'KHONG_CO_CONG', nhanVienId: l.employeeId, noiDung: `${l.ma} — ${l.hoTen}: có hợp đồng nhưng không có dòng công trong bảng công đã chốt.` });
    if (l.legalEmpty.length) out.canhBao.push({ loai: 'THEO_LUAT_TRONG', nhanVienId: l.employeeId, noiDung: `${l.ma} — ${l.hoTen}: còn trống ${l.legalEmpty.join(', ')} (thành phần theo luật).` });
    if (l.outsideDays.length) out.canhBao.push({ loai: 'CONG_NGOAI_HOP_DONG', nhanVienId: l.employeeId, noiDung: `${l.ma} — ${l.hoTen}: có công ngày ngoài thời hạn hợp đồng (${l.outsideDays.join(', ')}), không tính lương.` });
  }
  for (const w of workWithoutContract) out.chan.push({ loai: 'CONG_KHONG_HOP_DONG', nhanVienId: w.employeeId, noiDung: `${w.ma} — ${w.hoTen}: có ${w.payBp / FULL_BP} công nhưng không có hợp đồng lao động hiệu lực trong tháng.` });
  for (const a of pendingAdvances) out.canhBao.push({ loai: 'TAM_UNG_CHUA_TRU', nhanVienId: a.employeeId, noiDung: `${a.ma} — ${a.hoTen}: tạm ứng lương đã duyệt ${a.amount.toString()} đồng chưa trừ vào kỳ này (bấm tính lại).` });
  return out;
}

/** Tháng gợi ý trừ tạm ứng: tháng của ngày tạm ứng nếu kỳ lương tháng đó chưa chốt, không thì tháng kế tiếp chưa chốt. */
export function suggestDeductMonth(date: Date, closedMonths: ReadonlySet<string>): Date {
  let m = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  for (let i = 0; i < 24 && closedMonths.has(m.toISOString().slice(0, 7)); i += 1) m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1));
  return m;
}

export { allowancesOf };
