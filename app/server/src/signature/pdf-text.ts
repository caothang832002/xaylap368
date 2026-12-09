// PL-16: PDF chữ để mang đi ký. Không phải mẫu nhà nước (CHUA-DOI-CHIEU). Không ghi đơn giá.
import { readFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

const FONT_CANDIDATES = [process.env.PDF_FONT, '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'].filter((path): path is string => Boolean(path));

/** Số nguyên đồng, phân cách hàng nghìn bằng dấu chấm. Không dùng số thực. */
export function formatDong(value: bigint): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}${grouped} đồng`;
}

function withoutMarks(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

/** Một trang PDF. Có phông Unicode thì giữ tiếng Việt; không có thì chữ không dấu và ghi chú trên trang. */
export async function renderTextPdf(title: string, lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  let font = await doc.embedFont(StandardFonts.Helvetica);
  let ascii = true;
  for (const path of FONT_CANDIDATES) {
    try {
      const bytes = await readFile(path);
      doc.registerFontkit(fontkit);
      font = await doc.embedFont(bytes, { subset: true });
      ascii = false;
      break;
    } catch {
      // Thử phông kế tiếp. Helvetica vẫn vẽ được chữ không dấu.
    }
  }
  const page = doc.addPage([595, 842]);
  const draw = (text: string, y: number, size: number) => {
    page.drawText(ascii ? withoutMarks(text) : text, { x: 48, y, size, font, color: rgb(0.12, 0.14, 0.18) });
  };
  draw(title, 800, 16);
  let y = 770;
  const body = ascii ? ['Máy không có phông Unicode: chữ trên bản này không dấu.', ...lines] : lines;
  for (const line of body) {
    const chunks = line.length ? line.match(/.{1,90}/g) ?? [line] : [''];
    for (const chunk of chunks) {
      if (y < 56) break;
      draw(chunk, y, 11);
      y -= 16;
    }
  }
  draw('PL-16: bản để ký. Kết quả kiểm kỹ thuật không phải kết luận pháp lý.', 36, 8);
  return doc.save();
}
