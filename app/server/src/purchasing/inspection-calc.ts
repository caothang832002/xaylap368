// M9-10 (docs/58 mục E.2, E.3; PL-06): hàm thuần cho biên bản kiểm nhận hàng về trên phiếu nhập nháp.
// - Số lượng là số nguyên × 10.000 (bigint), không qua số thực.
// - Số lượng đạt + số lượng không đạt = số lượng theo phiếu giao; phần không đạt bắt buộc có lý do.
// - Cảnh báo thiếu biên bản kiểm nhận (vật tư thuộc diện hợp quy PL-06 hoặc nhóm cấu hình) và cảnh báo chờ thí nghiệm
//   (CHUA_KIEM) CHỈ CẢNH BÁO, không chặn ghi sổ (docs/58 mục E.2, E.3, E.6 số 5).
import { formatQuantity } from '../money/money.js';
import type { MandatoryInspectionConfig } from './quotation-calc.js';

export const INSPECTION_OVERALL_RESULTS = ['DAT', 'DAT_MOT_PHAN', 'KHONG_DAT'] as const;
export type InspectionOverallResultValue = (typeof INSPECTION_OVERALL_RESULTS)[number];

export const INSPECTION_REJECT_REASONS = ['SAI_QUY_CACH', 'HU_HONG', 'THIEU_CHUNG_TU', 'KHAC'] as const;
export type InspectionRejectReasonValue = (typeof INSPECTION_REJECT_REASONS)[number];

export const INSPECTION_REJECT_REASON_LABELS: Record<InspectionRejectReasonValue, string> = {
  SAI_QUY_CACH: 'Sai quy cách',
  HU_HONG: 'Hư hỏng',
  THIEU_CHUNG_TU: 'Thiếu chứng từ',
  KHAC: 'Lý do khác',
};

export const INSPECTION_QUALITY_STATUSES = ['DAT', 'KHONG_DAT', 'CHUA_KIEM'] as const;
export type InspectionQualityStatusValue = (typeof INSPECTION_QUALITY_STATUSES)[number];

export interface InspectionLineCheckInput {
  voucherLineId: string;
  materialName: string;
  deliveredQuantity: bigint;
  acceptedQuantity: bigint;
  rejectedQuantity: bigint;
  rejectReason: InspectionRejectReasonValue | null;
  qualityStatus: InspectionQualityStatusValue;
}

export interface InspectionValidationResult {
  overallResult: InspectionOverallResultValue;
  problems: string[];
}

/**
 * Kiểm tra các dòng biên bản kiểm nhận và xác định kết quả chung (DAT / DAT_MOT_PHAN / KHONG_DAT).
 */
export function validateInspectionLines(lines: readonly InspectionLineCheckInput[]): InspectionValidationResult {
  const problems: string[] = [];
  if (lines.length === 0) {
    return { overallResult: 'KHONG_DAT', problems: ['Biên bản kiểm nhận phải có ít nhất một dòng.'] };
  }

  let anyAccepted = false;
  let anyRejected = false;
  let anyFailedQuality = false;

  lines.forEach((line, idx) => {
    const label = `Dòng ${idx + 1} (${line.materialName})`;
    if (line.deliveredQuantity <= 0n) {
      problems.push(`${label}: số lượng theo phiếu giao phải lớn hơn 0.`);
    }
    if (line.acceptedQuantity < 0n) {
      problems.push(`${label}: số lượng đạt không được âm.`);
    }
    if (line.rejectedQuantity < 0n) {
      problems.push(`${label}: số lượng không đạt không được âm.`);
    }
    if (line.acceptedQuantity + line.rejectedQuantity !== line.deliveredQuantity) {
      problems.push(
        `${label}: số lượng đạt (${formatQuantity(line.acceptedQuantity)}) + không đạt (${formatQuantity(line.rejectedQuantity)}) phải bằng số lượng giao (${formatQuantity(line.deliveredQuantity)}).`,
      );
    }
    if (line.rejectedQuantity > 0n && !line.rejectReason) {
      problems.push(`${label}: có số lượng không đạt (${formatQuantity(line.rejectedQuantity)}) nên bắt buộc chọn lý do không đạt.`);
    }
    if (line.qualityStatus === 'KHONG_DAT' && line.acceptedQuantity > 0n) {
      problems.push(`${label}: chất lượng KHÔNG ĐẠT thì số lượng đạt phải bằng 0 (không đưa vào kho).`);
    }
    if (line.acceptedQuantity > 0n) anyAccepted = true;
    if (line.rejectedQuantity > 0n) anyRejected = true;
    if (line.qualityStatus === 'KHONG_DAT') anyFailedQuality = true;
  });

  let overallResult: InspectionOverallResultValue = 'DAT';
  if (!anyAccepted) overallResult = 'KHONG_DAT';
  else if (anyRejected || anyFailedQuality) overallResult = 'DAT_MOT_PHAN';

  return { overallResult, problems };
}

/**
 * PL-06 / docs/58 mục E.2, E.6 số 5: cảnh báo khi ghi sổ phiếu nhập CHƯA có biên bản kiểm nhận
 * đối với vật tư thuộc diện hợp quy hoặc thuộc nhóm vật tư cấu hình trong `muaSam.kiemNhanBatBuoc`.
 * Chỉ cảnh báo, KHÔNG chặn ghi sổ.
 */
export function missingInspectionWarnings(
  config: MandatoryInspectionConfig,
  materials: readonly { id: string; code: string; name: string; group: string | null; conformityRequired: boolean }[],
): string[] {
  const seen = new Set<string>();
  const warnings: string[] = [];
  const configuredGroups = new Set(config.nhomVatTu.map((g) => g.trim().toLowerCase()));
  for (const m of materials) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    const byConformity = config.vatTuHopQuy && m.conformityRequired;
    const byGroup = Boolean(m.group && configuredGroups.has(m.group.trim().toLowerCase()));
    if (!byConformity && !byGroup) continue;
    const reasons: string[] = [];
    if (byConformity) reasons.push('vật tư thuộc diện hợp quy (PL-06)');
    if (byGroup && m.group) reasons.push(`nhóm "${m.group}" theo cấu hình mua sắm`);
    warnings.push(
      `Vật tư "${m.name}" (${m.code}) thuộc diện cần biên bản kiểm nhận (${reasons.join(', ')}) nhưng phiếu nhập chưa có biên bản kiểm nhận. Chỉ cảnh báo, không chặn ghi sổ.`,
    );
  }
  return warnings;
}

/**
 * PL-06 / docs/58 mục E.3: cảnh báo khi phiếu nhập có dòng kiểm nhận chất lượng CHUA_KIEM (chờ thí nghiệm).
 * Vẫn ghi sổ được, và cảnh báo tiếp khi xuất dùng cho nghiệm thu.
 */
export function pendingTestInspectionWarnings(
  lines: readonly { materialName: string; materialCode: string; qualityStatus: InspectionQualityStatusValue; acceptedQuantity: bigint; inspectionNumber?: string }[],
): string[] {
  const warnings: string[] = [];
  for (const l of lines) {
    if (l.qualityStatus === 'CHUA_KIEM' && l.acceptedQuantity > 0n) {
      const ref = l.inspectionNumber ? ` (${l.inspectionNumber})` : '';
      warnings.push(
        `Vật tư "${l.materialName}" (${l.materialCode}) đang ở trạng thái CHUA_KIEM (chờ thí nghiệm) theo biên bản kiểm nhận${ref} — vẫn ghi sổ kèm cảnh báo và sẽ cảnh báo khi dùng cho nghiệm thu (PL-06).`,
      );
    }
  }
  return warnings;
}
