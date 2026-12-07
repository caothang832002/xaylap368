// M33-1 (docs/68 mục 3, 4): quy tắc thuần của phiếu góp ý — loại, trạng thái, mức ưu tiên, mã phiếu, kiểm tệp đính kèm.
// Lấy từ phần mềm MIG (src/support/model.ts, captureSupport.ts; cùng chủ dự án), đổi mã sang tiếng Việt không dấu như cả kho.
// Không phụ thuộc cơ sở dữ liệu: kiểm thử chạy không cần PostgreSQL.

export const FEEDBACK_KINDS = ['LOI', 'HOI', 'DE_XUAT', 'DU_LIEU'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_STATUSES = ['MOI', 'DA_TIEP_NHAN', 'DANG_XU_LY', 'CHO_XAC_NHAN', 'DA_DONG', 'MO_LAI'] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const IMPACTS = ['MINH_TOI', 'CA_BO_PHAN', 'NHIEU_BO_PHAN'] as const;
export type Impact = (typeof IMPACTS)[number];

export const KIND_LABELS: Record<FeedbackKind, string> = {
  LOI: 'Lỗi: phần mềm chạy sai',
  HOI: 'Câu hỏi: cần hướng dẫn',
  DE_XUAT: 'Đề xuất cải tiến',
  DU_LIEU: 'Dữ liệu sai cần chỉnh',
};

export const STATUS_LABELS: Record<FeedbackStatus, string> = {
  MOI: 'Mới',
  DA_TIEP_NHAN: 'Đã tiếp nhận',
  DANG_XU_LY: 'Đang xử lý',
  CHO_XAC_NHAN: 'Chờ người gửi xác nhận',
  DA_DONG: 'Đã đóng',
  MO_LAI: 'Mở lại',
};

/** Trạng thái còn mở (đội hỗ trợ còn phải làm). */
export const OPEN_STATUSES: readonly FeedbackStatus[] = ['MOI', 'DA_TIEP_NHAN', 'DANG_XU_LY', 'MO_LAI'];

/** M33-2: tài khoản đứng tên trả lời của trợ lý AI (luồng G). Người gửi thấy rõ là trợ lý AI trả lời, không phải người. */
export const AI_BOT_USERNAME = 'tro-ly-gop-y';
export const AI_BOT_NAME = 'Đội hỗ trợ (trợ lý AI)';

/** Mã phiếu hiển thị: GY-0001. */
export function formatFeedbackCode(sequence: number): string {
  return `GY-${String(sequence).padStart(4, '0')}`;
}

/**
 * Mức ưu tiên tự tính (như MIG): câu hỏi, đề xuất là P4; lỗi ảnh hưởng nhiều bộ phận mà không có cách làm khác là P1;
 * nhiều bộ phận có cách khác hoặc cả bộ phận không có cách khác là P2; còn lại P3. Đội hỗ trợ đổi tay được.
 */
export function computePriority(input: { kind: FeedbackKind; impact?: Impact | null; hasWorkaround?: boolean | null }): Priority {
  if (input.kind === 'HOI' || input.kind === 'DE_XUAT') return 'P4';
  if (input.impact === 'NHIEU_BO_PHAN' && input.hasWorkaround === false) return 'P1';
  if ((input.impact === 'NHIEU_BO_PHAN' && input.hasWorkaround === true) || (input.impact === 'CA_BO_PHAN' && input.hasWorkaround === false)) return 'P2';
  return 'P3';
}

/** Chuyển trạng thái do đội hỗ trợ đặt. Phiếu đã đóng chỉ mở lại được; không đặt lại về MOI. */
export function handlerMayMove(from: FeedbackStatus, to: FeedbackStatus): boolean {
  if (from === to) return true;
  if (to === 'MOI') return false;
  if (from === 'DA_DONG') return to === 'MO_LAI';
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Tệp đính kèm: ảnh chụp, video quay màn hình, tài liệu thường gặp. Kiểm đuôi VÀ chữ ký đầu tệp; tệp chạy được thì chặn.

export const MAX_FILES_PER_POST = 5;
export const MAX_FILE_BYTES = 30 * 1024 * 1024;
export const FILE_REJECTED = 'Chỉ nhận ảnh (PNG, JPG, WEBP, HEIC), video (MP4, WEBM, MOV), PDF, Word, Excel hoặc tệp chữ.';
export const FILE_TOO_LARGE = `Mỗi tệp tối đa ${MAX_FILE_BYTES / 1024 / 1024} MB.`;
export const TOO_MANY_FILES = `Mỗi lần gửi tối đa ${MAX_FILES_PER_POST} tệp.`;

const MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain',
  csv: 'text/csv',
};

export function extensionOf(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(name || '');
  return match ? match[1].toLowerCase() : '';
}

function startsWith(buffer: Buffer, bytes: number[], offset = 0): boolean {
  if (buffer.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buffer[offset + i] === b);
}

function ascii(buffer: Buffer, offset: number, length: number): string {
  return buffer.length < offset + length ? '' : buffer.subarray(offset, offset + length).toString('latin1');
}

/** Chữ ký đầu tệp khớp đuôi. Tệp chữ: không có byte 0 và không mở đầu bằng "#!" (kịch bản chạy được). */
function signatureMatches(ext: string, buffer: Buffer): boolean {
  switch (ext) {
    case 'png':
      return startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'jpg':
    case 'jpeg':
      return startsWith(buffer, [0xff, 0xd8, 0xff]);
    case 'webp':
      return ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 4) === 'WEBP';
    case 'heic':
    case 'heif':
    case 'mp4':
    case 'mov':
      return ascii(buffer, 4, 4) === 'ftyp';
    case 'webm':
      return startsWith(buffer, [0x1a, 0x45, 0xdf, 0xa3]);
    case 'pdf':
      return ascii(buffer, 0, 5) === '%PDF-';
    case 'docx':
    case 'xlsx':
      return startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]);
    case 'txt':
    case 'csv':
      return !buffer.includes(0) && ascii(buffer, 0, 2) !== '#!' && !startsWith(buffer, [0x4d, 0x5a]);
    default:
      return false;
  }
}

export type FileCheck = { ok: true; fileName: string; mimeType: string; image: boolean } | { ok: false; message: string };

export function inspectFeedbackFile(originalName: string, buffer: Buffer): FileCheck {
  const fileName = (originalName || 'tep').replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 200);
  if (buffer.length === 0) return { ok: false, message: 'Tệp rỗng.' };
  if (buffer.length > MAX_FILE_BYTES) return { ok: false, message: FILE_TOO_LARGE };
  const ext = extensionOf(fileName);
  const mimeType = MIME_BY_EXTENSION[ext];
  if (!mimeType || !signatureMatches(ext, buffer)) return { ok: false, message: FILE_REJECTED };
  return { ok: true, fileName, mimeType, image: mimeType.startsWith('image/') };
}

/** Nội dung tin: có chữ thì lấy chữ; chỉ có tệp thì dùng câu mặc định (như MIG replyDraft). Không có gì thì null. */
export const FILE_ONLY_BODY = 'Tệp đính kèm.';
export function messageBody(text: string | null | undefined, fileCount: number): string | null {
  const trimmed = (text ?? '').trim();
  if (!trimmed && fileCount <= 0) return null;
  return trimmed || FILE_ONLY_BODY;
}
