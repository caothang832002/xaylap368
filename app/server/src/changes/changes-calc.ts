// M11-1 (docs/47 mục 3, 4.1–4.3, 4.9; PL-25, PL-27 — CHUA-DOI-CHIEU): phần tính của thay đổi hợp đồng (hàm thuần).
// - Hạn mức duyệt nội bộ, tiền tố số hiệu là CẤU HÌNH của 368 (bảng AppSetting, khóa `thayDoi`), có giá trị mặc định do
//   phiên tự động chọn (docs/47 mục 9, chờ 368 xác nhận) — không viết cứng vào luồng.
// - Tiền là số nguyên đồng; thành tiền mỗi dòng = khối lượng × đơn giá, làm tròn THEO TỪNG DÒNG bằng quy tắc làm tròn của
//   hợp đồng (roundMoney qua lineAmount), rồi cộng các dòng.
// - Quy tắc pháp lý của M11 chỉ CẢNH BÁO; phần mềm không tự chọn, không tự tính đơn giá.
import { z } from 'zod';
import { checkResult, pickRule, type LegalRuleRow, type RuleCheck, type RuleContext } from '../legal/rules.js';
import { lineAmount, RATE_SCALE, sumMoney, type Money, type RoundingRule } from '../money/money.js';

export const CHANGE_SETTING_KEY = 'thayDoi';

export const CHANGE_KINDS = ['PHAT_SINH', 'DIEU_CHINH_GIA', 'GIA_HAN'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
export const CHANGE_STATUSES = ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_GUI', 'CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'KHONG_CHAP_THUAN', 'DA_VAO_PHU_LUC', 'HUY'] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];
export const APPROVER_ROLES = ['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC', 'QUAN_TRI', 'PHONG_HOP_DONG', 'KE_TOAN_TRUONG'] as const;

const zMoneyText = z.string().regex(/^\d+$/, 'Số tiền phải là số nguyên đồng không âm.');

/** Một cấp duyệt: luôn cần (`luonCan`), hoặc chỉ cần khi vượt MỘT trong các ngưỡng đã khai (ngưỡng trống = không xét). */
const LevelConfig = z.object({
  cap: z.number().int().min(1).max(9),
  vaiTro: z.enum(APPROVER_ROLES),
  luonCan: z.boolean(),
  /** |giá trị đề nghị| lớn hơn tỷ lệ này (phần vạn) của giá hợp đồng hiện hành. */
  vuotTyLeGiaHopDongPhanVan: z.number().int().min(0).max(1_000_000).nullable(),
  /** |giá trị đề nghị| lớn hơn số tiền này (đồng). */
  vuotGiaTri: zMoneyText.nullable(),
  /** Tổng số ngày gia hạn đề nghị lớn hơn số này. */
  vuotSoNgayGiaHan: z.number().int().min(0).max(100_000).nullable(),
});

export const ChangeConfigInput = z
  .object({
    tienTo: z.object({ PHAT_SINH: z.string().trim().min(1).max(10), DIEU_CHINH_GIA: z.string().trim().min(1).max(10), GIA_HAN: z.string().trim().min(1).max(10) }),
    capDuyet: z.array(LevelConfig).min(1, 'Phải có ít nhất một cấp duyệt.').max(9),
    nhacTruocHanThongBaoNgay: z.array(z.number().int().min(0).max(365)).max(10),
    choPhanHoiNgay: z.number().int().min(1).max(3650),
    thanhToanTruocPhuLuc: z.boolean(),
  })
  .superRefine((value, ctx) => {
    const levels = value.capDuyet.map((l) => l.cap);
    if (new Set(levels).size !== levels.length) ctx.addIssue({ code: 'custom', message: 'Số cấp duyệt không được trùng nhau.' });
    if (!value.capDuyet.some((l) => l.luonCan)) ctx.addIssue({ code: 'custom', message: 'Phải có ít nhất một cấp duyệt áp cho mọi thay đổi.' });
  });

export type ChangeConfig = z.infer<typeof ChangeConfigInput>;

/** Mặc định (docs/47 mục 3, 4.2): giám đốc dự án duyệt mọi thay đổi; thêm ban giám đốc khi vượt 5% giá hợp đồng, 2 tỷ đồng, hoặc gia hạn quá 30 ngày. */
export const DEFAULT_CHANGE_CONFIG: ChangeConfig = {
  tienTo: { PHAT_SINH: 'PS-', DIEU_CHINH_GIA: 'DCG-', GIA_HAN: 'GH-' },
  capDuyet: [
    { cap: 1, vaiTro: 'GIAM_DOC_DU_AN', luonCan: true, vuotTyLeGiaHopDongPhanVan: null, vuotGiaTri: null, vuotSoNgayGiaHan: null },
    { cap: 2, vaiTro: 'BAN_GIAM_DOC', luonCan: false, vuotTyLeGiaHopDongPhanVan: 500, vuotGiaTri: '2000000000', vuotSoNgayGiaHan: 30 },
  ],
  nhacTruocHanThongBaoNgay: [7, 3, 1],
  choPhanHoiNgay: 30,
  thanhToanTruocPhuLuc: false,
};

/** Đọc cấu hình đã lưu; thiếu hoặc hỏng thì dùng mặc định. */
export function changeConfigOf(stored: unknown): ChangeConfig {
  const parsed = ChangeConfigInput.safeParse({ ...DEFAULT_CHANGE_CONFIG, ...(stored && typeof stored === 'object' ? stored : {}) });
  return parsed.success ? parsed.data : DEFAULT_CHANGE_CONFIG;
}

export function changeNumber(config: ChangeConfig, kind: ChangeKind, seq: number): string {
  return `${config.tienTo[kind]}${String(seq).padStart(3, '0')}`;
}

export interface ApprovalStep {
  cap: number;
  vaiTro: string;
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/**
 * Các cấp duyệt nội bộ cần cho một thay đổi (docs/47 mục 4.2), theo thứ tự cấp tăng dần. So sánh là "lớn hơn" (bằng ngưỡng
 * chưa cần cấp trên); tỷ lệ so bằng phép nhân số nguyên, không chia, không làm tròn.
 */
export function requiredApprovalLevels(config: ChangeConfig, input: { proposedAmount: Money; proposedDays: number; contractValue: Money }): ApprovalStep[] {
  const amount = abs(input.proposedAmount);
  return [...config.capDuyet]
    .sort((a, b) => a.cap - b.cap)
    .filter((level) => {
      if (level.luonCan) return true;
      if (level.vuotTyLeGiaHopDongPhanVan !== null && amount * RATE_SCALE > input.contractValue * BigInt(level.vuotTyLeGiaHopDongPhanVan)) return true;
      if (level.vuotGiaTri !== null && amount > BigInt(level.vuotGiaTri)) return true;
      if (level.vuotSoNgayGiaHan !== null && input.proposedDays > level.vuotSoNgayGiaHan) return true;
      return false;
    })
    .map((level) => ({ cap: level.cap, vaiTro: level.vaiTro }));
}

/** Cấp kế tiếp phải duyệt trong lần trình hiện tại; null khi đã đủ. */
export function nextApprovalStep(plan: readonly ApprovalStep[], approvedLevels: readonly number[]): ApprovalStep | null {
  return plan.find((step) => !approvedLevels.includes(step.cap)) ?? null;
}

/** TC-PL-018 (PL-25, docs/47 mục 4.3): chỉ thay đổi đã được chấp thuận mới được đưa vào giá trị đề nghị của kỳ thanh toán. */
export const PAYABLE_CHANGE_STATUSES: readonly ChangeStatus[] = ['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'DA_VAO_PHU_LUC'];
/** M11-7: "chờ chấp thuận" = đã trình mà chưa có quyết định (chờ duyệt nội bộ, đã duyệt nội bộ, đã gửi bên giao thầu); nháp chưa tính. */
export const AWAITING_DECISION_STATUSES: readonly ChangeStatus[] = ['CHO_DUYET', 'DA_DUYET', 'DA_GUI'];

export function isPayableChangeStatus(status: string): boolean {
  return (PAYABLE_CHANGE_STATUSES as readonly string[]).includes(status);
}

// ---------------------------------------------------------------------------
// Dòng phát sinh (PL-25)
// ---------------------------------------------------------------------------

export interface VariationLineDraft {
  /** Khóa dòng BOQ có sẵn; null = công việc mới. */
  boqLineKey: string | null;
  description: string;
  unit: string | null;
  partPriceType: string;
  /** Khối lượng tăng giảm (× 10.000), có thể âm. */
  quantity: bigint;
  unitPrice: Money;
  priceBasis: 'DON_GIA_HOP_DONG' | 'DON_GIA_TUONG_TU' | 'DON_GIA_MOI' | null;
}

export interface CurrentBoqLine {
  quantity: bigint;
  unitPrice: Money;
}

/** PL-25: thành tiền từng dòng làm tròn theo dòng (quy tắc làm tròn của hợp đồng), giá trị thay đổi = tổng các dòng. */
export function variationAmounts(lines: readonly { quantity: bigint; unitPrice: Money }[], rule: RoundingRule): { amounts: Money[]; total: Money } {
  const amounts = lines.map((l) => lineAmount(l.quantity, l.unitPrice, rule));
  return { amounts, total: sumMoney(amounts) };
}

/**
 * Kiểm tra dòng phát sinh (docs/47 mục 4.3). `forSubmit` = kiểm tra đầy đủ khi trình duyệt; khi còn nháp cho thiếu căn cứ đơn giá.
 * - Dòng có sẵn: khối lượng hiện hành + tổng tăng giảm của thay đổi này trên dòng đó không được âm (chặn).
 * - Dòng có sẵn với căn cứ "đơn giá hợp đồng": đơn giá phải đúng đơn giá hợp đồng.
 * - Công việc mới: bắt buộc nội dung, đơn vị, căn cứ đơn giá (căn cứ không thể là "đơn giá hợp đồng").
 */
export function validateVariationLines(lines: readonly VariationLineDraft[], current: ReadonlyMap<string, CurrentBoqLine>, forSubmit: boolean): string[] {
  const problems: string[] = [];
  const delta = new Map<string, bigint>();
  lines.forEach((line, i) => {
    const label = `Dòng ${i + 1} ("${line.description}")`;
    if (line.quantity === 0n) problems.push(`${label}: khối lượng tăng giảm phải khác 0.`);
    if (line.unitPrice < 0n) problems.push(`${label}: đơn giá không được âm.`);
    if (line.boqLineKey) {
      const boq = current.get(line.boqLineKey);
      if (!boq) {
        problems.push(`${label}: không tìm thấy dòng BOQ trong phiên bản hợp đồng hiện hành.`);
        return;
      }
      delta.set(line.boqLineKey, (delta.get(line.boqLineKey) ?? 0n) + line.quantity);
      if (line.priceBasis === 'DON_GIA_HOP_DONG' && line.unitPrice !== boq.unitPrice) problems.push(`${label}: căn cứ là đơn giá hợp đồng thì đơn giá phải bằng đơn giá hợp đồng.`);
    } else {
      if (!line.unit) problems.push(`${label}: công việc mới phải có đơn vị.`);
      if (line.priceBasis === 'DON_GIA_HOP_DONG') problems.push(`${label}: công việc mới chưa có trong hợp đồng nên căn cứ đơn giá không thể là đơn giá hợp đồng.`);
      if (line.quantity < 0n) problems.push(`${label}: công việc mới không thể có khối lượng âm.`);
    }
    if (forSubmit && !line.priceBasis) problems.push(`${label}: phải ghi căn cứ đơn giá trước khi trình duyệt.`);
  });
  for (const [key, change] of delta) {
    const boq = current.get(key)!;
    if (boq.quantity + change < 0n) {
      const line = lines.find((l) => l.boqLineKey === key)!;
      problems.push(`"${line.description}": khối lượng sau thay đổi bị âm (hiện hành cộng tăng giảm nhỏ hơn 0).`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Quy tắc pháp lý (docs/47 mục 4.9) — tất cả chỉ cảnh báo.
// ---------------------------------------------------------------------------

export const M11_RULE_CODES = {
  priceBasis: 'PL-25-CAN-CU-DON-GIA',
  lumpSum: 'PL-25-TRON-GOI',
  priceType: 'PL-26-LOAI-GIA',
  extensionBasis: 'PL-27-CAN-CU-GIA-HAN',
  noticeDue: 'PL-30-HAN-THONG-BAO',
} as const;

export interface ChangeRuleInput {
  kind: ChangeKind;
  lines: readonly Pick<VariationLineDraft, 'boqLineKey' | 'partPriceType' | 'priceBasis'>[];
  /** PL-26 (M11-4): loại giá của phần hợp đồng mà từng dòng điều chỉnh giá thuộc về. */
  priceLines?: readonly { partPriceType: string }[];
  sourceCount: number;
  /** PL-30 (M11-3): hạn thông báo theo hợp đồng (null = hợp đồng chưa khai, không xét), ngày đã thông báo, ngày kiểm tra. */
  notice?: { dueDate: Date | null; notifiedDate: Date | null; today: Date };
}

/** Kiểm tra khi trình duyệt và khi gửi. */
export function checkChangeRules(rules: readonly LegalRuleRow[], ctx: RuleContext, input: ChangeRuleInput): RuleCheck[] {
  const checks: RuleCheck[] = [];
  if (input.kind === 'PHAT_SINH') {
    const newPrice = input.lines.filter((l) => !l.boqLineKey || l.priceBasis !== 'DON_GIA_HOP_DONG').length;
    const basisRule = pickRule(rules, M11_RULE_CODES.priceBasis, ctx);
    checks.push(
      checkResult(M11_RULE_CODES.priceBasis, basisRule, newPrice > 0, newPrice > 0 ? `Có ${newPrice} dòng là công việc mới hoặc không dùng đơn giá hợp đồng: kiểm tra căn cứ xác định đơn giá theo hợp đồng và quy định.` : 'Các dòng phát sinh dùng đơn giá hợp đồng.', { soDong: newPrice }),
    );
    const lump = input.lines.filter((l) => l.partPriceType === 'TRON_GOI').length;
    const lumpRule = pickRule(rules, M11_RULE_CODES.lumpSum, ctx);
    checks.push(checkResult(M11_RULE_CODES.lumpSum, lumpRule, lump > 0, lump > 0 ? `Có ${lump} dòng thuộc phần trọn gói: kiểm tra điều khoản hợp đồng về phát sinh.` : 'Không có dòng phát sinh thuộc phần trọn gói.', { soDong: lump }));
  }
  // PL-26 (docs/47 mục 4.9): điều chỉnh giá cho phần KHÔNG theo đơn giá điều chỉnh → cảnh báo kiểm tra điều khoản hợp đồng. Không chặn.
  if (input.kind === 'DIEU_CHINH_GIA' && input.priceLines) {
    const other = input.priceLines.filter((l) => l.partPriceType !== 'DON_GIA_DIEU_CHINH').length;
    checks.push(checkResult(M11_RULE_CODES.priceType, pickRule(rules, M11_RULE_CODES.priceType, ctx), other > 0, other > 0 ? `Có ${other} dòng điều chỉnh giá cho phần không theo đơn giá điều chỉnh: kiểm tra điều khoản điều chỉnh giá của hợp đồng.` : 'Các dòng điều chỉnh giá thuộc phần theo đơn giá điều chỉnh.', { soDong: other }));
  }
  if (input.kind === 'GIA_HAN') {
    const rule = pickRule(rules, M11_RULE_CODES.extensionBasis, ctx);
    checks.push(checkResult(M11_RULE_CODES.extensionBasis, rule, input.sourceCount === 0, input.sourceCount === 0 ? 'Đề nghị gia hạn chưa gắn căn cứ nào (lệnh dừng, sự việc nhật ký, phiếu hỏi đáp…).' : `Đề nghị gia hạn có ${input.sourceCount} căn cứ.`, { soCanCu: input.sourceCount }));
  }
  // PL-30 (docs/47 mục 4.6): hạn thông báo lấy theo HỢP ĐỒNG (không lấy số ngày từ quy định khi chưa đối chiếu). Quá hạn chỉ cảnh báo.
  if (input.notice?.dueDate) {
    const { dueDate, notifiedDate, today } = input.notice;
    const late = notifiedDate ? notifiedDate > dueDate : today > dueDate;
    const due = dueDate.toISOString().slice(0, 10).split('-').reverse().join('/');
    const message = notifiedDate ? (late ? `Đã thông báo cho bên giao thầu sau hạn thông báo ${due}.` : `Đã thông báo cho bên giao thầu trong hạn ${due}.`) : late ? `Quá hạn thông báo ${due} mà chưa ghi đã thông báo cho bên giao thầu.` : `Chưa ghi đã thông báo cho bên giao thầu; hạn thông báo ${due}.`;
    checks.push(checkResult(M11_RULE_CODES.noticeDue, pickRule(rules, M11_RULE_CODES.noticeDue, ctx), late, message, { hanThongBao: dueDate.toISOString().slice(0, 10) }));
  }
  return checks;
}

// ---------------------------------------------------------------------------
// M11-3 (docs/47 mục 4.6, 4.7; PL-27, PL-30): mốc hợp đồng, gia hạn, hạn thông báo — hàm thuần, ngày tính theo ngày (không giờ).
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;

function dayOf(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function addDays(date: Date, days: number): Date {
  return new Date(dayOf(date) + days * DAY_MS);
}

/** Số ngày từ `from` đến `to` (âm nếu `to` trước `from`). */
export function dayDiff(from: Date, to: Date): number {
  return Math.round((dayOf(to) - dayOf(from)) / DAY_MS);
}

export const EXTENSION_EFFECTIVE_STATUSES: readonly ChangeStatus[] = ['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'DA_VAO_PHU_LUC'];

/**
 * PL-27 (docs/47 mục 4.7): ngày hiện hành của một mốc tại ngày `at` = ngày gốc + tổng số ngày CHẤP THUẬN của các lần gia hạn có
 * ngày quyết định ≤ `at`. Truy được tại bất kỳ ngày nào (như trần thanh toán). Số ngày âm = rút ngắn.
 */
export function milestoneDateAt(baseDate: Date, extensions: readonly { decisionDate: Date; days: number }[], at: Date): { date: Date; extendedDays: number } {
  const extendedDays = extensions.filter((e) => dayOf(e.decisionDate) <= dayOf(at)).reduce((sum, e) => sum + e.days, 0);
  return { date: addDays(baseDate, extendedDays), extendedDays };
}

/** Số ngày chậm của mốc = ngày thực tế đạt (chưa đạt thì ngày `at`) − ngày hiện hành, nếu dương. Chỉ để hiện, không tính phạt (PL-32 ngoài phạm vi). */
export function milestoneDelayDays(currentDate: Date, actualDate: Date | null, at: Date): number {
  return Math.max(0, dayDiff(currentDate, actualDate ?? at));
}

/** Số ngày dừng của một lệnh dừng thi công: ngày cho thi công lại − ngày dừng; đang dừng thì tính đến ngày `at`. Chỉ để tham khảo. */
export function stopOrderDays(issuedAt: Date, resumedAt: Date | null, at: Date): number {
  return Math.max(0, dayDiff(issuedAt, resumedAt ?? at));
}

/** PL-30 (docs/47 mục 4.6): hạn thông báo = ngày xảy ra sự việc + số ngày theo hợp đồng; hợp đồng chưa khai thì không tính hạn. */
export function noticeDueDate(eventDate: Date, noticeDays: number | null): Date | null {
  return noticeDays === null ? null : addDays(eventDate, noticeDays);
}

/** Trạng thái còn phải thông báo, còn nhắc hạn thông báo. */
export const NOTICE_OPEN_STATUSES: readonly ChangeStatus[] = ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_GUI'];

// ---------------------------------------------------------------------------
// M11-4 (docs/47 mục 3, 4.5; PL-26 — CHUA-DOI-CHIEU): dòng điều chỉnh giá — hàm thuần.
// Phần mềm KHÔNG có công thức điều chỉnh giá theo chỉ số (chờ văn bản gốc, Issue #35): chỉ ghi đơn giá điều chỉnh hoặc số tiền do
// người lập đề nghị và bên giao thầu chấp thuận.
// ---------------------------------------------------------------------------

export const PRICE_LINE_MODES = ['DON_GIA', 'SO_TIEN'] as const;
export type PriceLineMode = (typeof PRICE_LINE_MODES)[number];

export interface PriceLineDraft {
  mode: PriceLineMode;
  boqLineKey: string | null;
  description: string;
  fromDate: Date | null;
  toDate: Date | null;
  /** DON_GIA: đơn giá điều chỉnh. */
  unitPrice: Money | null;
  /** SO_TIEN: số tiền điều chỉnh (có thể âm). */
  amount: Money | null;
}

/** Hai khoảng ngày giao nhau (tính cả hai đầu). */
export function dateRangesOverlap(a: { fromDate: Date; toDate: Date }, b: { fromDate: Date; toDate: Date }): boolean {
  return dayOf(a.fromDate) <= dayOf(b.toDate) && dayOf(b.fromDate) <= dayOf(a.toDate);
}

/**
 * Kiểm tra dòng điều chỉnh giá (docs/47 mục 3).
 * - Cách ĐƠN GIÁ: phải trỏ dòng BOQ của phiên bản hiện hành, có khoảng ngày áp dụng (từ ≤ đến), đơn giá điều chỉnh không âm và khác
 *   đơn giá hợp đồng; trong một thay đổi, một dòng BOQ không có hai khoảng ngày giao nhau.
 * - Cách SỐ TIỀN: số tiền khác 0, có diễn giải.
 */
export function validatePriceLines(lines: readonly PriceLineDraft[], current: ReadonlyMap<string, CurrentBoqLine>): string[] {
  const problems: string[] = [];
  lines.forEach((line, i) => {
    const label = `Dòng ${i + 1}${line.description ? ` ("${line.description}")` : ''}`;
    if (line.mode === 'SO_TIEN') {
      if (line.amount === null || line.amount === 0n) problems.push(`${label}: số tiền điều chỉnh phải khác 0.`);
      if (!line.description) problems.push(`${label}: phải ghi diễn giải cho khoản điều chỉnh.`);
      return;
    }
    const boq = line.boqLineKey ? current.get(line.boqLineKey) : undefined;
    if (!boq) {
      problems.push(`${label}: đơn giá điều chỉnh phải chọn một dòng BOQ của phiên bản hợp đồng hiện hành.`);
      return;
    }
    if (!line.fromDate || !line.toDate) problems.push(`${label}: phải ghi khoảng ngày áp dụng (từ ngày, đến ngày).`);
    else if (line.fromDate > line.toDate) problems.push(`${label}: ngày bắt đầu áp dụng không được sau ngày kết thúc.`);
    if (line.unitPrice === null) problems.push(`${label}: phải ghi đơn giá điều chỉnh (phần mềm không tự tính đơn giá).`);
    else if (line.unitPrice < 0n) problems.push(`${label}: đơn giá điều chỉnh không được âm.`);
    else if (line.unitPrice === boq.unitPrice) problems.push(`${label}: đơn giá điều chỉnh đang bằng đơn giá hợp đồng.`);
    const range = line.fromDate && line.toDate && line.fromDate <= line.toDate ? { fromDate: line.fromDate, toDate: line.toDate } : null;
    const clash = range && lines.slice(0, i).some((o) => o.mode === 'DON_GIA' && o.boqLineKey === line.boqLineKey && o.fromDate && o.toDate && dateRangesOverlap({ fromDate: o.fromDate, toDate: o.toDate }, range));
    if (clash) problems.push(`${label}: một dòng BOQ không được có hai đơn giá điều chỉnh với khoảng ngày giao nhau.`);
  });
  return problems;
}

/** Giá trị đề nghị của thay đổi điều chỉnh giá = tổng các dòng cách SỐ TIỀN (dòng cách đơn giá chưa biết số tiền: tùy khối lượng các kỳ). */
export function priceLinesAmount(lines: readonly Pick<PriceLineDraft, 'mode' | 'amount'>[]): Money {
  return sumMoney(lines.filter((l) => l.mode === 'SO_TIEN').map((l) => l.amount ?? 0n));
}

/**
 * Giá trị ƯỚC TÍNH để xét hạn mức duyệt nội bộ của thay đổi điều chỉnh giá (quyết định của phiên tự động, chờ 368 xác nhận):
 * |chênh đơn giá| × TOÀN BỘ khối lượng hợp đồng hiện hành của dòng (làm tròn theo dòng) + |số tiền| của các dòng cách số tiền.
 * Ước tính theo hướng thận trọng (lớn nhất có thể) để thay đổi lớn không lọt cấp duyệt; KHÔNG dùng làm giá trị thanh toán.
 */
export function priceChangeEstimate(lines: readonly PriceLineDraft[], current: ReadonlyMap<string, CurrentBoqLine>, rule: RoundingRule): Money {
  return sumMoney(
    lines.map((line) => {
      if (line.mode === 'SO_TIEN') return abs(line.amount ?? 0n);
      const boq = line.boqLineKey ? current.get(line.boqLineKey) : undefined;
      return boq && line.unitPrice !== null ? abs(lineAmount(boq.quantity, line.unitPrice - boq.unitPrice, rule)) : 0n;
    }),
  );
}
