// PL-50 (đề xuất), docs/40 mục 4.11 — bộ quy tắc pháp lý tối thiểu (hàm thuần).
// - Tra quy tắc theo mã, ngày và điều kiện (nguồn vốn, chiều hợp đồng, loại công trình).
// - Cách xử lý CHAN chỉ có hiệu lực khi trạng thái pháp lý là PHAP_CHE_XAC_NHAN; ngược lại hạ xuống CANH_BAO
//   (phòng thủ thêm, CSDL đã có ràng buộc CHECK). Không bao giờ tự bật CHAN.
// - Ngưỡng, tỷ lệ, mốc pháp lý nằm trong `params` của quy tắc, không viết cứng trong mã.

export type RuleActionValue = 'CANH_BAO' | 'CAN_DUYET' | 'CHAN';
export type LegalStatusValue = 'CHUA_DOI_CHIEU' | 'GPT_DE_XUAT' | 'DA_DOI_CHIEU' | 'PHAP_CHE_XAC_NHAN';
/** Chữ hiện cho người dùng trong câu cảnh báo (rà soát 23/12: trước đây hiện thẳng mã). Mã trong cơ sở dữ liệu giữ nguyên. */
export const LEGAL_STATUS_TEXT: Readonly<Record<LegalStatusValue, string>> = {
  CHUA_DOI_CHIEU: 'chưa đối chiếu văn bản gốc',
  GPT_DE_XUAT: 'đề xuất, chưa đối chiếu văn bản gốc',
  DA_DOI_CHIEU: 'đã đối chiếu văn bản gốc',
  PHAP_CHE_XAC_NHAN: 'pháp chế đã xác nhận',
};
export type FundingSourceValue = 'DAU_TU_CONG' | 'PPP' | 'TU_NHAN' | 'HON_HOP';
export type DirectionValue = 'NHAN_THAU' | 'GIAO_THAU';

export interface LegalRuleRow {
  id: string;
  code: string;
  version: number;
  description: string;
  basisDocument: string;
  basisArticle: string | null;
  basisClause: string | null;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  fundingSources: FundingSourceValue[];
  directions: DirectionValue[];
  workTypes: string[];
  params: unknown;
  action: RuleActionValue;
  legalStatus: LegalStatusValue;
  supersededAt: Date | null;
}

export interface RuleContext {
  date: Date;
  fundingSource: FundingSourceValue | null;
  direction?: DirectionValue | null;
  workType?: string | null;
}

/** Quy tắc có áp cho ngữ cảnh không: còn hiện hành, trong hiệu lực, khớp điều kiện. */
export function ruleApplies(rule: LegalRuleRow, ctx: RuleContext): boolean {
  if (rule.supersededAt) return false;
  if (rule.effectiveFrom > ctx.date) return false;
  if (rule.effectiveTo && rule.effectiveTo < ctx.date) return false;
  if (rule.fundingSources.length > 0 && (!ctx.fundingSource || !rule.fundingSources.includes(ctx.fundingSource))) {
    return false;
  }
  if (rule.directions.length > 0 && (!ctx.direction || !rule.directions.includes(ctx.direction))) return false;
  if (rule.workTypes.length > 0 && (!ctx.workType || !rule.workTypes.includes(ctx.workType))) return false;
  return true;
}

/** Quy tắc áp dụng theo mã; nhiều bản khớp thì lấy bản có hiệu lực từ muộn nhất, rồi số phiên bản lớn nhất. */
export function pickRule<T extends LegalRuleRow>(rules: readonly T[], code: string, ctx: RuleContext): T | null {
  let best: T | null = null;
  for (const rule of rules) {
    if (rule.code !== code || !ruleApplies(rule, ctx)) continue;
    if (
      !best ||
      rule.effectiveFrom > best.effectiveFrom ||
      (rule.effectiveFrom.getTime() === best.effectiveFrom.getTime() && rule.version > best.version)
    ) {
      best = rule;
    }
  }
  return best;
}

/** Cách xử lý thực tế: CHAN chỉ khi pháp chế đã xác nhận, ngược lại chỉ cảnh báo. */
export function effectiveAction(rule: Pick<LegalRuleRow, 'action' | 'legalStatus'>): RuleActionValue {
  if (rule.action === 'CHAN' && rule.legalStatus !== 'PHAP_CHE_XAC_NHAN') return 'CANH_BAO';
  return rule.action;
}

/** Kiểm tra dữ liệu quy tắc trước khi lưu: không cho đặt CHAN khi chưa PHAP_CHE_XAC_NHAN. */
export function validateRuleAction(action: RuleActionValue, legalStatus: LegalStatusValue): string | null {
  if (action === 'CHAN' && legalStatus !== 'PHAP_CHE_XAC_NHAN') {
    return 'Quy tắc chỉ được dùng cách xử lý CHAN khi trạng thái pháp lý là PHAP_CHE_XAC_NHAN.';
  }
  return null;
}

export type CheckOutcome = 'DAT' | RuleActionValue | 'KHONG_AP_DUNG';

export interface RuleCheck {
  ruleCode: string;
  /** null khi không có quy tắc áp dụng (ví dụ vốn tư nhân với ngưỡng tạm ứng). */
  rule: Pick<LegalRuleRow, 'id' | 'code' | 'version' | 'action' | 'legalStatus' | 'basisDocument' | 'basisArticle' | 'basisClause'> | null;
  outcome: CheckOutcome;
  message: string;
  details?: Record<string, unknown>;
}

/** Ghép kết quả: vi phạm thì lấy cách xử lý thực tế của quy tắc, không vi phạm thì DAT. */
export function checkResult(
  ruleCode: string,
  rule: LegalRuleRow | null,
  violated: boolean,
  message: string,
  details?: Record<string, unknown>,
): RuleCheck {
  if (!rule) return { ruleCode, rule: null, outcome: 'KHONG_AP_DUNG', message, details };
  const basis = [rule.basisDocument, rule.basisArticle, rule.basisClause].filter(Boolean).join(', ');
  return {
    ruleCode,
    rule,
    outcome: violated ? effectiveAction(rule) : 'DAT',
    message: violated ? `${message} (căn cứ: ${basis}; trạng thái pháp lý: ${LEGAL_STATUS_TEXT[rule.legalStatus]})` : message,
    details,
  };
}

/** Kết quả có chặn nghiệp vụ không (chỉ CHAN của quy tắc đã được pháp chế xác nhận). */
export function blocks(checks: readonly RuleCheck[]): boolean {
  return checks.some((c) => c.outcome === 'CHAN');
}
