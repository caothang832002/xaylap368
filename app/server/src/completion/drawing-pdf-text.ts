// SX-8 (docs/73): lấy hộp chữ của PDF bằng pdfjs-dist 4.10.38 (Apache-2.0, docs/33).
// Chỉ đọc lớp chữ (getTextContent). Không vẽ trang, không chạy mã trong PDF, không dùng @napi-rs/canvas.
import type { PdfPageBoxes, TextBox } from './drawing-overlay.js';

const MAX_ITEMS = 2_000;

type PdfTextItem = { str?: string; width?: number; height?: number; transform?: number[] };

type PdfViewport = {
  width: number;
  height: number;
  convertToViewportPoint?(x: number, y: number): [number, number];
};

type PdfPage = {
  getViewport(opts: { scale: number }): PdfViewport;
  getTextContent(): Promise<{ items: unknown[] }>;
};

type PdfDocument = {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  destroy(): Promise<void>;
};

async function openPdf(content: Buffer): Promise<PdfDocument> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(content), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  return (await task.promise) as unknown as PdfDocument;
}

function toInt(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value);
}

function clampBp(value: number): number {
  return Math.min(10_000, Math.max(0, toInt(value)));
}

/** Một trang PDF → các hộp chữ theo phần vạn, gốc trên-trái. */
export function boxesOnPage(pageWidth: number, pageHeight: number, items: PdfTextItem[], viewport: PdfViewport): TextBox[] {
  if (pageWidth < 1 || pageHeight < 1) return [];
  const point = (x: number, y: number): [number, number] => (viewport.convertToViewportPoint ? viewport.convertToViewportPoint(x, y) : [x, pageHeight - y]);
  const boxes: TextBox[] = [];
  for (const item of items) {
    if (typeof item.str !== 'string' || !item.str.trim()) continue;
    const transform = item.transform ?? [];
    const e = transform[4] ?? 0;
    const f = transform[5] ?? 0;
    const fontHeight = item.height && item.height > 0 ? item.height : Math.hypot(transform[2] ?? 0, transform[3] ?? 0) || 8;
    const width = item.width && item.width > 0 ? item.width : fontHeight;
    const [vx, baseline] = point(e, f);
    const [, topEdge] = point(e, f + fontHeight);
    const top = Math.min(baseline, topEdge);
    const xBp = clampBp((vx / pageWidth) * 10_000);
    const yBp = clampBp((top / pageHeight) * 10_000);
    const wBp = Math.min(Math.max(clampBp((width / pageWidth) * 10_000), 40), 10_000 - xBp);
    const hBp = Math.min(Math.max(clampBp((fontHeight / pageHeight) * 10_000), 40), 10_000 - yBp);
    boxes.push({ text: item.str, xBp, yBp, wBp, hBp });
    if (boxes.length >= MAX_ITEMS) break;
  }
  return boxes;
}

/** Đọc lớp chữ từng trang. PDF hỏng thì ném lỗi để người gọi báo, không trả "không khác gì". */
export async function extractPdfTextBoxes(content: Buffer): Promise<PdfPageBoxes[]> {
  const doc = await openPdf(content);
  try {
    const pages: PdfPageBoxes[] = [];
    // Đọc thêm vài trang sau ngưỡng so sánh để biết là còn trang, không đọc cả tệp rất dài.
    const count = Math.min(doc.numPages, 40);
    for (let n = 1; n <= count; n += 1) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const widthPt = Math.max(1, toInt(viewport.width));
      const heightPt = Math.max(1, toInt(viewport.height));
      const contentItems = (await page.getTextContent()).items as PdfTextItem[];
      const truncated = contentItems.filter((item) => typeof item.str === 'string' && item.str.trim()).length > MAX_ITEMS;
      pages.push({ page: n, widthPt, heightPt, boxes: boxesOnPage(widthPt, heightPt, contentItems, viewport), truncated });
    }
    if (doc.numPages > count) pages.push({ page: count + 1, widthPt: 0, heightPt: 0, boxes: [], truncated: true });
    return pages;
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}
