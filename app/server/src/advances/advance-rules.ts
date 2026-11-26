// PL-21 (đề xuất), docs/40 mục 4.6: kiểm tra tạm ứng với bộ quy tắc pháp lý (hàm thuần).
// - Chỉ áp khi nguồn vốn là đầu tư công hoặc PPP: điều kiện nằm trong quy tắc (fundingSources), không viết cứng.
// - Ngưỡng lấy từ tham số quy tắc. Khi quy tắc chưa PHAP_CHE_XAC_NHAN thì vi phạm chỉ CẢNH BÁO.
import { applyRate, type Money } from '../money/money.js';
import { checkResult, pickRule, type LegalRuleRow, type RuleCheck, type RuleContext } from '../legal/rules.js';

export const PL21_CODES = {
  max: 'PL-21-TAM-UNG-TOI-DA',
  min: 'PL-21-TAM-UNG-TOI-THIEU',
  guarantee: 'PL-21-BAO-LANH-TAM-UNG',
  fullRecovery: 'PL-21-THU-HOI-HET',
} as const;

export interface AdvanceCheckInput {
  agreedAmount: Money;
  contractValue: Money;
  hasAdvanceGuarantee: boolean;
  exceptionDecision: string | null;
}

function pct(numerator: Money, denominator: Money): string {
  if (denominator === 0n) return '0';
  const bp = (numerator * 10_000n) / denominator; // phần vạn, chỉ để hiển thị
  return `${bp / 100n},${String(bp % 100n).padStart(2, '0')}%`;
}

/** Kiểm tra khi lập hoặc sửa tạm ứng. */
export function checkAdvance(rules: readonly LegalRuleRow[], ctx: RuleContext, input: AdvanceCheckInput): RuleCheck[] {
  const checks: RuleCheck[] = [];
  const ratio = pct(input.agreedAmount, input.contractValue);

  const max = pickRule(rules, PL21_CODES.max, ctx);
  if (max) {
    const limit = applyRate(input.contractValue, (max.params as { tyLeToiDaPhanVan: number }).tyLeToiDaPhanVan);
    const over = input.agreedAmount > limit;
    const excused = over && !!input.exceptionDecision;
    checks.push(
      checkResult(
        PL21_CODES.max,
        max,
        over && !excused,
        over
          ? excused
            ? `Tạm ứng ${ratio} vượt mức thông thường, có quyết định cho phép: ${input.exceptionDecision}.`
            : `Tạm ứng ${ratio} giá hợp đồng vượt mức thông thường tối đa; cần quyết định cho phép của người có thẩm quyền.`
          : `Tạm ứng ${ratio} giá hợp đồng, trong mức thông thường.`,
        { tyLe: ratio, gioiHan: limit.toString() },
      ),
    );
  } else {
    checks.push(checkResult(PL21_CODES.max, null, false, 'Không áp ngưỡng tạm ứng tối đa (nguồn vốn hoặc thời điểm không thuộc phạm vi quy tắc).'));
  }

  const min = pickRule(rules, PL21_CODES.min, ctx);
  if (min) {
    const tiers = (min.params as { bac: { giaTriHopDongDuoi: string | null; tyLeToiThieuPhanVan: number }[] }).bac;
    const tier = tiers.find((t) => t.giaTriHopDongDuoi === null || input.contractValue < BigInt(t.giaTriHopDongDuoi));
    if (tier) {
      const floor = applyRate(input.contractValue, tier.tyLeToiThieuPhanVan);
      checks.push(
        checkResult(
          PL21_CODES.min,
          min,
          input.agreedAmount < floor,
          input.agreedAmount < floor
            ? `Tạm ứng ${ratio} thấp hơn mức tối thiểu ${tier.tyLeToiThieuPhanVan / 100}% theo giá hợp đồng.`
            : `Tạm ứng đạt mức tối thiểu ${tier.tyLeToiThieuPhanVan / 100}%.`,
          { toiThieu: floor.toString() },
        ),
      );
    }
  }

  const guarantee = pickRule(rules, PL21_CODES.guarantee, ctx);
  if (guarantee) {
    const threshold = BigInt((guarantee.params as { nguongPhaiBaoLanh: string }).nguongPhaiBaoLanh);
    const needs = input.agreedAmount > threshold;
    checks.push(
      checkResult(
        PL21_CODES.guarantee,
        guarantee,
        needs && !input.hasAdvanceGuarantee,
        needs
          ? input.hasAdvanceGuarantee
            ? 'Tạm ứng trên ngưỡng, đã có bảo lãnh tạm ứng.'
            : 'Tạm ứng trên ngưỡng nhưng chưa có bảo lãnh tạm ứng (trừ trường hợp được miễn).'
          : 'Tạm ứng không vượt ngưỡng phải có bảo lãnh.',
        { nguong: threshold.toString() },
      ),
    );
  }
  return checks;
}

/** TC-PL-007: đến mốc thu hồi hết mà vẫn còn dư tạm ứng. */
export function checkFullRecovery(
  rules: readonly LegalRuleRow[],
  ctx: RuleContext,
  input: { cumulativeAfterInclAdvance: Money; contractValue: Money; balanceAfter: Money },
): RuleCheck[] {
  const rule = pickRule(rules, PL21_CODES.fullRecovery, ctx);
  if (!rule) return [];
  const mark = applyRate(input.contractValue, (rule.params as { tyLeThanhToanThuHoiHetPhanVan: number }).tyLeThanhToanThuHoiHetPhanVan);
  const reached = input.cumulativeAfterInclAdvance >= mark;
  return [
    checkResult(
      PL21_CODES.fullRecovery,
      rule,
      reached && input.balanceAfter > 0n,
      reached
        ? input.balanceAfter > 0n
          ? `Lũy kế thanh toán đã đạt mốc thu hồi hết nhưng còn dư tạm ứng ${input.balanceAfter.toString()} đồng.`
          : 'Đã thu hồi hết tạm ứng tại mốc.'
        : 'Chưa đến mốc thu hồi hết tạm ứng.',
      { moc: mark.toString() },
    ),
  ];
}
