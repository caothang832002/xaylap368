// M29-1 (docs/62 mục 4.2, 4.3, 4.5): quy tắc thuần của nhắn tin.
// Giờ yên lặng, đang mở cuộc trò chuyện và gửi đẩy thật nằm ở chat-push.ts (M29-5). Hàm shouldPush giữ nguyên chữ ký.

export const RECALLED_LABEL = 'Tin nhắn đã được thu hồi';
export const SNAPSHOT_MAX = 200;
export const BODY_MAX = 4000;
/** docs/62 mục 4.5: tải tin cũ theo trang 30 tin. */
export const MESSAGE_PAGE_SIZE = 30;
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
 * Bỏ dấu tiếng Việt và viết thường để tìm trong cuộc trò chuyện (docs/62 mục 4.2).
 * "đ" không phải dấu tổ hợp nên đổi riêng. Không gọi dịch vụ ngoài.
 */
export function foldVietnamese(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Ghép các phần chữ của một tin thành khóa tìm. Rỗng thì không lưu. */
export function searchTextOf(parts: Array<string | null | undefined>): string | null {
  const folded = foldVietnamese(parts.filter((part): part is string => Boolean(part && part.trim())).join('\n'));
  return folded ? folded.slice(0, 4_500) : null;
}

/** Độ chính xác của vị trí là mét, làm tròn số nguyên gần nhất. */
export function roundAccuracyMeters(value: number): number {
  return Math.round(value);
}

/**
 * Vĩ độ hoặc kinh độ thành chuỗi thập phân để lưu (tối đa 6 chữ số sau dấu phẩy).
 * Chuỗi giữ đúng chữ số đã gửi. Số thực JSON được làm tròn về 6 chữ số nếu còn khớp.
 * Ngoài khoảng thì không hợp lệ.
 */
export function coordinateText(value: unknown, limit: number): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < -limit || value > limit) return null;
    const text = value.toFixed(6).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/^-0$/, '0');
    if (!/^-?\d+(\.\d{1,6})?$/.test(text)) return null;
    const parsed = Number(text);
    if (!Number.isFinite(parsed) || Math.abs(parsed - value) > 5e-7 || parsed < -limit || parsed > limit) return null;
    return text;
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!/^-?\d+(\.\d{1,6})?$/.test(text)) return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < -limit || parsed > limit) return null;
  return text;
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
