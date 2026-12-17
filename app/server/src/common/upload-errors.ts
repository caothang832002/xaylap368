// GD-24c (Zalo nhóm Xây lắp 368, 17/12/2026 — mục 8d): lỗi của bộ đọc tệp gửi lên (multer/busboy) có câu tiếng Anh thô,
// ví dụ "Multipart: Unexpected end of form" hiện nguyên cho công nhân ở "Trong máy (1)". Đổi sang lời tiếng Việt dễ hiểu, giữ mã trạng thái.
// Busboy báo "Unexpected end of form" khi thân yêu cầu dừng trước dấu kết thúc biểu mẫu: thân rỗng (Safari/iOS 26.5 gửi tệp đọc lại
// từ IndexedDB với Content-Length: 0 — WebKit bug 319985), hoặc đường truyền bị cắt giữa chừng.
import { BadRequestException, HttpException, PayloadTooLargeException } from '@nestjs/common';

/** Mã lỗi trả kèm để giao diện nhận ra, không phải dò câu chữ. */
export const UPLOAD_INCOMPLETE_CODE = 'TEP_GUI_KHONG_TRON_VEN';
export const UPLOAD_TOO_LARGE_CODE = 'TEP_QUA_LON';

export const UPLOAD_INCOMPLETE_MESSAGE =
  'Tệp gửi lên bị thiếu dữ liệu (mạng chập chờn hoặc điện thoại không đọc được ảnh đã lưu). Bấm "Gửi lại"; nếu vẫn lỗi, chụp lại ảnh rồi gửi.';
export const UPLOAD_TOO_LARGE_MESSAGE = 'Tệp quá lớn, máy chủ không nhận. Hãy chụp lại ảnh nhỏ hơn hoặc nén tệp rồi gửi lại.';

/** Câu gốc của busboy khi biểu mẫu nhiều phần không trọn vẹn. */
const INCOMPLETE = ['Unexpected end of form', 'Unexpected end of file', 'Malformed part header', 'Boundary not found'];

function causeOf(exception: HttpException): { code?: unknown; message?: unknown } | null {
  const cause = (exception as { cause?: unknown }).cause;
  return cause && typeof cause === 'object' ? (cause as { code?: unknown; message?: unknown }) : null;
}

/**
 * Thân lỗi tiếng Việt cho lỗi đọc tệp gửi lên; không phải lỗi đọc tệp thì trả null (bộ lọc giữ nguyên thân cũ).
 * Chỉ nhận lỗi do bộ đọc tệp sinh ra (có `cause` là lỗi gốc của multer/busboy), không đụng lỗi nghiệp vụ cùng mã 400/413.
 */
export function uploadErrorBody(exception: HttpException): { statusCode: number; message: string; ma: string } | null {
  const cause = causeOf(exception);
  if (!cause) return null;
  const message = typeof cause.message === 'string' ? cause.message : '';
  if (exception instanceof BadRequestException && INCOMPLETE.some((m) => message.includes(m))) {
    return { statusCode: exception.getStatus(), message: UPLOAD_INCOMPLETE_MESSAGE, ma: UPLOAD_INCOMPLETE_CODE };
  }
  if (exception instanceof PayloadTooLargeException && cause.code === 'LIMIT_FILE_SIZE') {
    return { statusCode: exception.getStatus(), message: UPLOAD_TOO_LARGE_MESSAGE, ma: UPLOAD_TOO_LARGE_CODE };
  }
  return null;
}
