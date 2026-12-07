/** Nội dung ô trả lời phiếu góp ý. Không phụ thuộc Firebase. */

export const FILE_ONLY_REPLY_BODY = 'Tệp đính kèm.';

export const REPLY_GRANT_MISSING =
  'Chưa bật dịch vụ cấp quyền tải tệp. Tin nhắn chưa được gửi. Hãy báo đội ngũ triển khai MIG.';

/** Mỗi lần tải dùng mã mới. Storage không cho ghi đè cùng đường dẫn. */
export function newReplyUploadId(randomUUID: () => string = () => crypto.randomUUID()): string {
  return randomUUID().replace(/-/g, '');
}

/**
 * null khi chưa đủ để gửi.
 * Ghi chú nội bộ chỉ gửi chữ, không tính tệp.
 * Chỉ có tệp thì dùng câu mặc định.
 */
export function replyDraftBody(text: string, fileCount: number, internal: boolean): string | null {
  const trimmed = text.trim();
  if (internal) return trimmed || null;
  if (!trimmed && fileCount <= 0) return null;
  return trimmed || FILE_ONLY_REPLY_BODY;
}

const KNOWN_REPLY_ERROR_PREFIXES = [
  'Tệp vượt',
  'Chưa cấu hình',
  'Phiên ',
  'Email chưa',
  'Tài khoản',
  'Không thấy phiếu',
  'Không cấp',
  'Bạn không',
  'Chỉ nhận',
  'Tên tệp',
  'Mỗi ',
  'Mã phiếu',
  'Cần đăng nhập',
  'Đường dẫn',
  'Phiếu đã đóng',
];

const CLOSED_TICKET_UPLOAD_ERROR = 'Phiếu đã đóng. Chỉ đội hỗ trợ mới đính kèm thêm tệp.';

/** Giữ nguyên lỗi đã có (kể cả phiếu đóng). Lỗi lạ thì câu tiếng Việt. */
export function replySendError(error: unknown): string {
  const raw = error instanceof Error ? error.message.trim() : '';
  if (raw.includes('Phiếu đã đóng')) return CLOSED_TICKET_UPLOAD_ERROR;
  if (raw.includes('Phiếu vẫn được lưu') || raw.startsWith('Chưa bật dịch vụ cấp quyền')) return REPLY_GRANT_MISSING;
  if (raw && KNOWN_REPLY_ERROR_PREFIXES.some((prefix) => raw.startsWith(prefix))) return raw;
  return 'Không gửi được tin nhắn hoặc tệp đính kèm. Hãy thử lại.';
}
