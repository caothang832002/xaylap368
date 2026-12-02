// M24-2 (docs/57 mục 4.1; kiểm thử số 2): nhận dạng định dạng THẬT của ảnh bằng dấu hiệu đầu và cuối tệp,
// không tin đuôi tệp hay tiêu đề Content-Type.
export type ImageKind = { mime: 'image/jpeg'; ext: 'jpg' } | { mime: 'image/png'; ext: 'png' };

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_IEND = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

export function detectImage(buffer: Buffer): ImageKind | null {
  if (buffer.length < 16) return null;
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return buffer.subarray(buffer.length - 12).equals(PNG_IEND) ? { mime: 'image/png', ext: 'png' } : null;
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    let end = buffer.length;
    while (end > 2 && buffer[end - 1] === 0x00) end -= 1; // một số máy chụp đệm thêm byte 0 cuối tệp
    return buffer[end - 2] === 0xff && buffer[end - 1] === 0xd9 ? { mime: 'image/jpeg', ext: 'jpg' } : null;
  }
  return null;
}
