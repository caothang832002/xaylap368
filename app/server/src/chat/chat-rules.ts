// M29-1 (docs/62 mục 4.2, 4.3, 4.5): quy tắc thuần của nhắn tin.
// Giờ yên lặng, đang mở cuộc trò chuyện và gửi đẩy thật là việc M29-5 — hàm dưới đây chưa xét giờ yên lặng.

export const RECALLED_LABEL = 'Tin nhắn đã được thu hồi';
export const SNAPSHOT_MAX = 200;
export const BODY_MAX = 4000;
/** Trần an toàn cho một nhóm tự lập. Không ghi trong đặc tả. */
export const MAX_GROUP_MEMBERS = 200;
export const DEFAULT_NOTIFY_SCOPE = 'MAC_DINH';

export type NotifyLevel = 'TAT_CA' | 'CHI_NHAC_TEN' | 'TAT';

/** Khóa duy nhất cặp 1–1: hai mã người dùng sắp xếp, không phụ thuộc ai mở trước. */
export function directKey(a: string, b: string): string {
  return [a, b].sort().join('|');
}

export interface RecallFact {
  kind: string;
  senderId: string | null;
  createdAt: Date;
  recalledAt: Date | null;
  evidenceLocked: boolean;
}

/** Đúng hạn (bằng thời hạn) vẫn thu hồi được. Quá hạn, tin hệ thống, tin đã gắn căn cứ thì không. */
export function recallAllowed(message: RecallFact, actorId: string, now: Date, hours: number): { ok: true } | { ok: false; message: string } {
  if (message.recalledAt) return { ok: false, message: 'Tin này đã được thu hồi.' };
  if (message.kind === 'HE_THONG') return { ok: false, message: 'Tin hệ thống không thu hồi được.' };
  if (message.evidenceLocked) return { ok: false, message: 'Tin đã gắn căn cứ nên không thu hồi được.' };
  if (message.senderId !== actorId) return { ok: false, message: 'Chỉ người gửi thu hồi được tin của mình.' };
  if (now.getTime() - message.createdAt.getTime() > hours * 60 * 60 * 1000) return { ok: false, message: 'Đã quá thời hạn thu hồi.' };
  return { ok: true };
}

/**
 * Có ghi ý định gửi đẩy cho người này không.
 * Người gửi không nhận. Mức TAT không đẩy, kể cả khi được nhắc.
 * Được nhắc thì đẩy kể cả khi tắt tiếng hoặc mức CHI_NHAC_TEN.
 */
export function shouldPush(input: { isSender: boolean; level: NotifyLevel; mentioned: boolean; muted: boolean }): boolean {
  if (input.isSender || input.level === 'TAT') return false;
  if (input.mentioned) return true;
  if (input.muted || input.level === 'CHI_NHAC_TEN') return false;
  return input.level === 'TAT_CA';
}
