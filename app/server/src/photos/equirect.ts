// docs/71: nhận ảnh equirectangular (JPEG, PNG) và cảnh báo nếu tỷ lệ không gần 2:1. Vẫn nhận, không chặn.

export function imageSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 8 < buf.length) {
    if (buf[offset] !== 0xff) return null;
    const marker = buf[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const length = buf.readUInt16BE(offset + 2);
    if (length < 2) return null;
    if (marker >= 0xc0 && marker <= 0xc3) return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
    offset += 2 + length;
  }
  return null;
}

/** Câu cảnh báo khi tỷ lệ ngang/dọc không gần 2:1. null nếu gần đúng hoặc chưa đo được. */
export function ratioNote(width: number | null, height: number | null): string | null {
  if (!width || !height) return 'Không đọc được kích thước ảnh nên chưa đối chiếu tỷ lệ 2:1.';
  const ratio = width / height;
  if (ratio >= 1.8 && ratio <= 2.2) return null;
  return `Tỷ lệ ${width}×${height} không gần 2:1. Ảnh equirectangular thường rộng gấp đôi cao. Vẫn lưu.`;
}

export function spotKeyOf(value: string): string {
  return value.trim().replace(/\s+/g, ' ').slice(0, 80);
}
