// GD-24c (Zalo nhóm Xây lắp 368, Phi Vt 17/12 — mục 8d): báo sự cố có ảnh trên iPhone "Không gửi được · Multipart: Unexpected end of form".
// Nguyên nhân: Safari/iOS 26.5.x gửi tệp "nằm trên đĩa" (File chọn từ máy ảnh, hoặc File lưu vào IndexedDB rồi đọc lại) bằng fetch/XHR
// với thân RỖNG (Content-Length: 0) khi trang có service worker (sw.js của ứng dụng) — WebKit bug 319985 (sửa 17/10/2026, máy chưa cập
// nhật vẫn dính). Máy chủ nhận phần đầu "multipart/form-data; boundary=…" mà không có thân → busboy báo "Unexpected end of form".
// Đọc tệp thành byte trong bộ nhớ (arrayBuffer) rồi dựng Blob mới thì Safari gửi đủ — cách lách người báo lỗi WebKit xác nhận.
// Đọc không được (ảnh đã bị xóa khỏi máy) thì báo lỗi tiếng Việt ngay ở máy, không gửi yêu cầu cụt lên máy chủ.

/** Tệp lớn hơn mức này giữ nguyên (tránh nhân đôi bộ nhớ điện thoại với tệp BIM, video…); ảnh hiện trường luôn nhỏ hơn nhiều. */
export const DETACH_MAX_BYTES = 64 * 1024 * 1024;

export const LOCAL_FILE_UNREADABLE_MESSAGE =
  'Không đọc được ảnh/tệp đã lưu trong máy (có thể đã bị xóa hoặc trình duyệt dọn bộ nhớ). Hãy bấm "Bỏ" rồi chụp lại ảnh.';

/** Đọc toàn bộ byte của tệp; trình duyệt cũ không có Blob.arrayBuffer thì dùng FileReader. */
export async function readBlobBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Không đọc được tệp.'));
    reader.readAsArrayBuffer(blob);
  });
}

/** Không đọc được (đủ byte) tệp trong máy. */
export class LocalFileUnreadableError extends Error {
  constructor() {
    super(LOCAL_FILE_UNREADABLE_MESSAGE);
    this.name = 'LocalFileUnreadableError';
  }
}

/**
 * Bản sao trong bộ nhớ của một tệp (Blob thường, không còn trỏ tới tệp trên đĩa). Giữ kiểu MIME.
 * Đọc lỗi hoặc thiếu byte (tệp báo kích thước > 0 mà đọc ra rỗng/ít hơn) thì ném LocalFileUnreadableError.
 */
export async function inMemoryBlob(blob: Blob): Promise<Blob> {
  if (blob.size > DETACH_MAX_BYTES) return blob;
  let bytes: ArrayBuffer;
  try {
    bytes = await readBlobBytes(blob);
  } catch {
    throw new LocalFileUnreadableError();
  }
  if (bytes.byteLength < blob.size) throw new LocalFileUnreadableError();
  return new Blob([bytes], { type: blob.type });
}

/** Dựng lại biểu mẫu với mọi tệp là bản sao trong bộ nhớ, giữ thứ tự trường và tên tệp. */
export async function detachFormFiles(form: FormData): Promise<FormData> {
  const next = new FormData();
  for (const [name, value] of form.entries()) {
    if (typeof value === 'string') next.append(name, value);
    else next.append(name, await inMemoryBlob(value), value.name);
  }
  return next;
}
