// M28-6 (docs/61 mục 4.7): lấy chữ từ tệp — PDF có lớp chữ (pdfjs-dist, Apache-2.0), Word .docx (đọc XML trong gói ZIP bằng jszip,
// không thêm thư viện), Excel (exceljs đã có), ảnh và PDF quét qua DocumentReader của M22-7 (cùng tiến trình PaddleOCR, cùng bộ giả lập).
// Word đời cũ (.doc), Excel đời cũ (.xls), DWG, tệp nén: không trích (KHONG_AP_DUNG). Không gửi gì ra ngoài hệ thống của 368.
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import type { DocumentReader } from '../../ai/document-reader.js';
import type { TextExtractionMethod } from '../../generated/prisma/enums.js';
import { extensionOf } from '../file-check.js';

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  /** 0–10000, chỉ với OCR. */
  confidence: number | null;
  blocks: { text: string; confidence: number; box: { x: number; y: number; w: number; h: number } | null }[] | null;
}

const MAX_PAGE_CHARS = 500_000;
const MAX_FILE_CHARS = 5_000_000;
const IMAGE_MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', tif: 'image/tiff', tiff: 'image/tiff' };

/** Chữ thường, bỏ dấu tiếng Việt (đ → d) — dạng dùng cho cột tìm kiếm không dấu (docs/61 mục 4.8). */
export function foldVietnamese(text: string): string {
  return text.normalize('NFD').replace(/\p{M}+/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().normalize('NFC');
}

/** Cách trích theo đuôi tệp; null = không trích (KHONG_AP_DUNG). Với PDF: bắt đầu bằng lớp chữ, không có chữ thì chuyển OCR. */
export function methodForFile(fileName: string): TextExtractionMethod | null {
  const ext = extensionOf(fileName);
  if (ext === 'pdf') return 'LOP_CHU_PDF';
  if (ext === 'docx') return 'WORD';
  if (ext === 'xlsx') return 'EXCEL';
  if (ext in IMAGE_MIME) return 'OCR';
  return null;
}

export function mimeOfImage(fileName: string): string | null {
  return IMAGE_MIME[extensionOf(fileName)] ?? null;
}

const clip = (text: string) => (text.length > MAX_PAGE_CHARS ? text.slice(0, MAX_PAGE_CHARS) : text);
const tidy = (text: string) => text.replace(/[ \t ]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// ------------------------------------------------------------------ PDF

type PdfDocument = {
  numPages: number;
  getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }>;
  destroy(): Promise<void>;
};

async function openPdf(content: Buffer): Promise<PdfDocument> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(content), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  return (await task.promise) as unknown as PdfDocument;
}

/** Số trang PDF (đọc cấu trúc, không lấy chữ). Lỗi → ném. */
export async function pdfPageCount(content: Buffer): Promise<number> {
  const doc = await openPdf(content);
  try {
    return doc.numPages;
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}

/** Lấy lớp chữ của PDF, mỗi trang một phần tử. Trang không có chữ cho chuỗi rỗng. */
export async function extractPdfTextLayer(content: Buffer): Promise<ExtractedPage[]> {
  const doc = await openPdf(content);
  try {
    const pages: ExtractedPage[] = [];
    let total = 0;
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      const items = (await page.getTextContent()).items as { str?: string; hasEOL?: boolean }[];
      let text = '';
      for (const item of items) {
        if (typeof item.str !== 'string') continue;
        text += item.str + (item.hasEOL ? '\n' : ' ');
      }
      const cleaned = clip(tidy(text));
      total += cleaned.length;
      if (total > MAX_FILE_CHARS) throw new Error('Chữ trong tệp quá lớn.');
      pages.push({ pageNumber: n, text: cleaned, confidence: null, blocks: null });
    }
    return pages;
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}

// ------------------------------------------------------------------ Word

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (text: string) =>
  text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, entity: string) => {
    if (entity.startsWith('#x')) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return XML_ENTITIES[entity] ?? '';
  });

/** Chữ của tệp .docx: nội dung chính (word/document.xml), mỗi đoạn một dòng, bảng dùng dấu tab giữa ô. Một "trang" duy nhất. */
export async function extractDocxText(content: Buffer): Promise<ExtractedPage[]> {
  const zip = await JSZip.loadAsync(content);
  const entry = zip.file('word/document.xml');
  if (!entry) throw new Error('Tệp Word không có phần nội dung (không đúng định dạng .docx).');
  const xml = await entry.async('string');
  if (xml.length > MAX_FILE_CHARS * 4) throw new Error('Nội dung Word quá lớn.');
  const paragraphs: string[] = [];
  for (const paragraph of xml.split(/<\/w:p>/)) {
    let line = '';
    const token = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>|<\/w:tc>/g;
    for (let m = token.exec(paragraph); m; m = token.exec(paragraph)) {
      if (m[1] !== undefined) line += decodeXml(m[1]);
      else if (m[0].startsWith('<w:tab') || m[0] === '</w:tc>') line += '\t';
      else line += '\n';
    }
    if (line.trim()) paragraphs.push(line.replace(/\t+$/g, ''));
  }
  const text = clip(tidy(paragraphs.join('\n')));
  return [{ pageNumber: 1, text, confidence: null, blocks: null }];
}

// ------------------------------------------------------------------ Excel

/** Chữ các ô của tệp .xlsx: mỗi trang tính là một "trang"; ô cách nhau bằng " | ". */
export async function extractExcelText(content: Buffer): Promise<ExtractedPage[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(content as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const pages: ExtractedPage[] = [];
  let total = 0;
  workbook.eachSheet((sheet) => {
    const lines: string[] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: false }, (cell) => {
        const value = cell.text?.trim();
        if (value) cells.push(value);
      });
      if (cells.length) lines.push(cells.join(' | '));
    });
    const text = clip(lines.join('\n'));
    total += text.length;
    if (total > MAX_FILE_CHARS) throw new Error('Chữ trong tệp quá lớn.');
    pages.push({ pageNumber: pages.length + 1, text, confidence: null, blocks: null });
  });
  return pages;
}

// ------------------------------------------------------------------ OCR

export interface OcrOutcome {
  pages: ExtractedPage[];
  /** Số trang bị bỏ vì vượt số trang OCR tối đa của cấu hình. */
  skippedPages: number;
}

/**
 * Nhận dạng chữ qua DocumentReader (không gọi nơi nào khác). Ảnh = một trang; PDF quét gửi cả tệp, trang theo kết quả trả về.
 * Chỉ giữ các trang ≤ `maxPages`.
 */
export async function extractByOcr(reader: DocumentReader, file: { fileName: string; mimeType: string; content: Buffer }, maxPages: number): Promise<OcrOutcome> {
  const result = await reader.readImage({ fileName: file.fileName, mimeType: file.mimeType, content: file.content, page: 1 });
  const byPage = new Map<number, OcrBlockLite[]>();
  for (const block of result.blocks) {
    const text = block.text.trim();
    if (!text) continue;
    const list = byPage.get(block.page) ?? [];
    list.push({ text, confidence: block.confidence, box: block.box });
    byPage.set(block.page, list);
  }
  if (byPage.size === 0 && result.text.trim()) byPage.set(1, [{ text: result.text.trim(), confidence: 0, box: null }]);
  const numbers = [...byPage.keys()].sort((a, b) => a - b);
  const kept = numbers.filter((n) => n <= maxPages);
  const pages: ExtractedPage[] = kept.map((n) => {
    const blocks = byPage.get(n)!.slice(0, 5000);
    const average = Math.round(blocks.reduce((sum, b) => sum + b.confidence, 0) / blocks.length);
    return { pageNumber: n, text: clip(blocks.map((b) => b.text).join('\n')), confidence: Math.max(0, Math.min(10_000, average)), blocks };
  });
  return { pages, skippedPages: numbers.length - kept.length };
}
interface OcrBlockLite {
  text: string;
  confidence: number;
  box: { x: number; y: number; w: number; h: number } | null;
}
