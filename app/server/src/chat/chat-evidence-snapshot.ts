// M29-8 (docs/62 mục 3.3, 4.6): bản chụp tin và mã băm. Hàm thuần, không đọc cơ sở dữ liệu.
// Giờ máy chủ là chứng cứ nội bộ, giá trị pháp lý CHUA-DOI-CHIEU (PL-16). Không bật quy tắc CHAN.

import { createHash } from 'node:crypto';

export const EVIDENCE_TARGETS = ['NHAT_KY', 'TON_TAI', 'HOI_DAP', 'DE_TRINH', 'THAY_DOI_HOP_DONG', 'CONG_VIEC', 'TAI_LIEU_KHO'] as const;
export type EvidenceTarget = (typeof EVIDENCE_TARGETS)[number];

export const CLOCK_LABEL = 'Giờ do máy chủ phần mềm ghi';
export const LEGAL_VALUE = 'CHUA-DOI-CHIEU';
export const MAX_EVIDENCE_MESSAGES = 20;

export const TARGET_LABEL: Record<EvidenceTarget, string> = {
  NHAT_KY: 'nhật ký',
  TON_TAI: 'tồn tại',
  HOI_DAP: 'hỏi đáp',
  DE_TRINH: 'đề trình',
  THAY_DOI_HOP_DONG: 'thay đổi hợp đồng',
  CONG_VIEC: 'việc',
  TAI_LIEU_KHO: 'tài liệu hồ sơ',
};

export function isEvidenceTarget(value: string): value is EvidenceTarget {
  return (EVIDENCE_TARGETS as readonly string[]).includes(value);
}

/** JSON ổn định: khóa sắp xếp, để mã băm không đổi khi đọc lại từ JSONB. */
export function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`;
}

export function hashEvidenceSnapshot(snapshot: unknown): string {
  return createHash('sha256').update(stableJson(snapshot)).digest('hex');
}

/** dd/mm/yyyy HH:mm theo giờ Việt Nam (UTC+7, không giờ mùa). */
export function formatServerTimeVn(date: Date): string {
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(shifted.getUTCFullYear());
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mi = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
}

export function evidenceTimelineNote(senderName: string, at: Date): string {
  return `Căn cứ từ tin nhắn của ${senderName} lúc ${formatServerTimeVn(at)}`;
}

/** Đường dẫn lập mới (không có dấu #). Người dùng tự lưu; phần mềm không tạo hồ sơ. */
export function evidenceCreatePath(loai: EvidenceTarget, projectId: string): string {
  switch (loai) {
    case 'NHAT_KY':
      return `du-an/${projectId}/nhat-ky/lap`;
    case 'TON_TAI':
      return `du-an/${projectId}/hien-truong/ton-tai`;
    case 'HOI_DAP':
      return `du-an/${projectId}/hien-truong/hoi-dap`;
    case 'DE_TRINH':
      return `du-an/${projectId}/hien-truong/de-trinh`;
    case 'THAY_DOI_HOP_DONG':
      return `du-an/${projectId}/thay-doi/lap`;
    case 'CONG_VIEC':
      return `cong-viec/giao?duAnId=${projectId}`;
    case 'TAI_LIEU_KHO':
      return `du-an/${projectId}/kho-ho-so`;
    default: {
      const _never: never = loai;
      return _never;
    }
  }
}
