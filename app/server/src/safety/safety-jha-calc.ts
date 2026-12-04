// M23-3 (docs/56 mục 3.3, 4.2): hàm thuần của phân tích rủi ro công việc.
// - Điểm rủi ro = khả năng × hậu quả theo ma trận cấu hình `anToan` (riskScore) — CÔNG CỤ NỘI BỘ, không phải quy định.
// - Mức rủi ro còn lại của một bước = điểm SAU biện pháp (chưa nhập thì lấy điểm trước biện pháp). Mức còn lại của phân tích = cao nhất.
// - Kiểm khi gửi duyệt là kiểm tra nghiệp vụ nội bộ (không phải quy tắc pháp lý): báo lỗi theo dòng bằng tiếng Việt.
import type { UserContext } from '../access/user-context.js';
import type { Role } from '../generated/prisma/enums.js';
import { RISK_LEVELS, riskAtLeast, riskScore, type RiskLevel, type SafetyConfig } from './safety-config.js';

export interface JhaStepLike {
  step: string;
  hazardIds: readonly string[];
  hazardText: string | null;
  likelihoodBefore: number;
  consequenceBefore: number;
  controls: readonly string[];
  likelihoodAfter: number | null;
  consequenceAfter: number | null;
}

export const numberOfJha = (seq: number) => `PTR-${String(seq).padStart(4, '0')}`;

/** Điểm, mức trước và sau biện pháp; `null` khi bậc nằm ngoài ma trận hiện hành (cấu hình đã đổi). */
export function stepRisk(config: SafetyConfig, s: JhaStepLike) {
  const safe = (l: number | null, c: number | null) => {
    if (l === null || c === null) return null;
    try {
      return riskScore(config, l, c);
    } catch {
      return null;
    }
  };
  const truoc = safe(s.likelihoodBefore, s.consequenceBefore);
  const sau = safe(s.likelihoodAfter, s.consequenceAfter);
  return { truoc, sau, conLai: sau ?? truoc };
}

/** Mức rủi ro còn lại cao nhất của các bước; không có bước thì null. */
export function residualMax(config: SafetyConfig, steps: readonly JhaStepLike[]): RiskLevel | null {
  let max: RiskLevel | null = null;
  for (const s of steps) {
    const r = stepRisk(config, s).conLai;
    if (r && (max === null || RISK_LEVELS.indexOf(r.muc) > RISK_LEVELS.indexOf(max))) max = r.muc;
  }
  return max;
}

/** Bậc của một bước có nằm trong ma trận không — báo lỗi theo dòng (dùng khi lưu). */
export function stepScoreProblems(config: SafetyConfig, steps: readonly JhaStepLike[]): string[] {
  const out: string[] = [];
  steps.forEach((s, i) => {
    const pairs: [number | null, number | null, string][] = [
      [s.likelihoodBefore, s.consequenceBefore, 'trước biện pháp'],
      [s.likelihoodAfter, s.consequenceAfter, 'sau biện pháp'],
    ];
    if ((s.likelihoodAfter === null) !== (s.consequenceAfter === null)) out.push(`Bước ${i + 1}: phải nhập đủ cả khả năng và hậu quả sau biện pháp.`);
    for (const [l, c, label] of pairs) {
      if (l === null || c === null) continue;
      try {
        riskScore(config, l, c);
      } catch (error) {
        out.push(`Bước ${i + 1} (${label}): ${(error as Error).message}`);
      }
    }
  });
  return out;
}

/**
 * Kiểm khi gửi duyệt (docs/56 mục 4.2; kiểm thử M23 số 4): phải có ít nhất một bước; bước có mối nguy mà thiếu biện pháp kiểm soát
 * thì không gửi được; có biện pháp thì phải chấm lại khả năng và hậu quả sau biện pháp.
 */
export function submitProblems(config: SafetyConfig, steps: readonly JhaStepLike[]): string[] {
  if (!steps.length) return ['Phân tích chưa có bước công việc nào.'];
  const out = [...stepScoreProblems(config, steps)];
  steps.forEach((s, i) => {
    const hasHazard = s.hazardIds.length > 0 || Boolean(s.hazardText?.trim());
    const hasControls = s.controls.some((c) => c.trim().length > 0);
    if (!hasHazard) out.push(`Bước ${i + 1}: chưa ghi mối nguy.`);
    if (hasHazard && !hasControls) out.push(`Bước ${i + 1}: có mối nguy nhưng chưa có biện pháp kiểm soát.`);
    if (hasControls && (s.likelihoodAfter === null || s.consequenceAfter === null)) out.push(`Bước ${i + 1}: chưa chấm khả năng và hậu quả sau biện pháp.`);
  });
  return [...new Set(out)];
}

/** Rủi ro còn lại từ ngưỡng cấu hình trở lên thì cần người duyệt có vai trò cấp cao hơn. */
export function needsSeniorApproval(config: SafetyConfig, residual: RiskLevel | null): boolean {
  return residual !== null && riskAtLeast(residual, config.mucCanDuyetCapCao);
}

/** Người dùng có một trong các vai trò `roles` ở dự án (vai trò toàn công ty cũng tính). */
export function hasRoleAt(me: UserContext, roles: readonly Role[], projectId: string): boolean {
  return me.roles.some((r) => roles.includes(r.role) && (r.projectId === null || r.projectId === projectId));
}

/** Phân tích còn dùng được cho ngày `at` (dùng khi chọn cho giấy phép — M23-3b): đã duyệt và ngày nằm trong khoảng áp dụng. */
export function jhaUsableOn(j: { status: string; fromDate: Date; toDate: Date }, at: Date): boolean {
  const day = at.toISOString().slice(0, 10);
  return j.status === 'DA_DUYET' && j.fromDate.toISOString().slice(0, 10) <= day && j.toDate.toISOString().slice(0, 10) >= day;
}
